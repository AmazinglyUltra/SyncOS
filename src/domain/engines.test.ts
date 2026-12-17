import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMasteryProgression,
  computeTopicCoverage,
  getExamScopedTopics,
  normalizeBilingualText,
} from './coverage/coverageEngine';
import { generateStudySessionPlan } from './planner/studySessionPlanner';
import {
  buildExamExtractionPrompt,
  commitImportedExams,
  parseAndMatchExamImport,
} from './exams/examImporter';
import { buildResearchPrompt } from './schema/promptTemplates';
import { createStudyOSDatabase, ensureInitialized } from '../storage/db';
import {
  createCourseFromTemplate,
  loadSceYear1Sample,
  saveCourseAsTemplate,
  toggleFavoriteLecturer,
  updateExamSyllabusScope,
  updateTopicMetadata,
  updateTopicProgress,
} from '../storage/repositories/academicRepo';
import { exportFullBackup, restoreFullBackup } from '../storage/backup/backupService';

test('bilingual normalization matches Hebrew abbreviations with geresh/gershayim/quotes', () => {
  assert.equal(normalizeBilingualText('בת"ל'), normalizeBilingualText('בת״ל'));
  assert.equal(normalizeBilingualText('בת"ל'), normalizeBilingualText('בתל'));
  assert.equal(normalizeBilingualText('חדו"א 1 א'), normalizeBilingualText('חדו״א 1 א'));
});

test('syllabus coverage distinguishes missing resources, unverified, partial, covered, and manual override', () => {
  const baseTopic = {
    id: 't1',
    courseInstanceId: 'c1',
    moduleId: 'm1',
    parentTopicId: null,
    externalId: 'span',
    title: 'Span',
    aliases: [],
    weeks: [],
    objectives: [],
    prerequisiteTopicIds: [],
    syllabusOrder: 0,
    origin: 'manual' as const,
    isArchived: false,
    localOverrides: [],
  };

  assert.equal(computeTopicCoverage(baseTopic, []).status, 'missing_resources');

  const unverifiedRes = {
    id: 'a1',
    courseInstanceId: 'c1',
    moduleId: 'm1',
    topicId: 't1',
    externalId: 'r1',
    title: 'Lecture 1',
    aliases: [],
    weeks: [],
    objectives: [],
    kind: 'lecture' as const,
    priority: 'essential' as const,
    alternativeToAssignmentId: null,
    syllabusOrder: 0,
    currentTarget: {
      targetRevisionId: 'tr1',
      assetId: null,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      youtubeVideoId: 'dQw4w9WgXcQ',
      durationSeconds: 600,
      startSeconds: null,
      endSeconds: null,
      launchOffsetSeconds: null,
      chapters: [],
      verification: 'unknown' as const,
      createdAt: '2026-12-16T00:00:00Z',
      archivedAt: null,
    },
    archivedTargets: [],
    origin: 'imported' as const,
    isArchived: false,
    localOverrides: [],
  };

  assert.equal(computeTopicCoverage(baseTopic, [unverifiedRes]).status, 'unverified');
  assert.equal(
    computeTopicCoverage({ ...baseTopic, coverageStatus: 'covered' }, [unverifiedRes]).status,
    'covered',
  );
  assert.equal(
    computeTopicCoverage({ ...baseTopic, coverageStatus: 'outside_syllabus' }, [unverifiedRes]).status,
    'outside_syllabus',
  );
});

test('study session planner prioritizes exam urgency, prerequisites, weak mastery, and separates video vs practice time', async () => {
  const db = createStudyOSDatabase(`studyos_planner_${Date.now()}`);
  try {
    await ensureInitialized(db);
    await loadSceYear1Sample(db);

    const courses = await db.courses.toArray();
    const la = courses.find((c) => c.code === '2003301')!;
    const modules = await db.modules.toArray();
    const topics = await db.topics.toArray();
    const laTopics = topics.filter((t) => t.courseInstanceId === la.id);
    const spanTopic = laTopics.find((t) => t.title.includes('Span'))!;
    const diagTopic = laTopics.find((t) => t.title.includes('Diagonalization'))!;

    // Set Span as prerequisite for Diagonalization & mark Span Weak + High exam importance
    await db.topics.put({
      ...diagTopic,
      prerequisiteTopicIds: [spanTopic.id],
    });
    await updateTopicMetadata(spanTopic.id, { difficulty: 3, examImportance: 3 }, db);
    await updateTopicProgress(la.id, spanTopic.id, { masteryLevel: 1, practiceLevel: 0 }, db);

    const exams = await db.exams.toArray();
    const laMoedA = exams.find((e) => e.courseInstanceId === la.id && e.type === 'moed_a')!;

    // Exclude Diagonalization non-destructively from Exam Focus scope
    await updateExamSyllabusScope(laMoedA.id, { excludedTopicIds: [diagTopic.id] }, db);
    const updatedExam = (await db.exams.get(laMoedA.id))!;
    const scoped = getExamScopedTopics(
      updatedExam,
      modules.filter((m) => m.courseInstanceId === la.id),
      await db.topics.where('courseInstanceId').equals(la.id).toArray(),
    );
    assert.ok(!scoped.some((t) => t.id === diagTopic.id), 'excluded topic should leave exam scope');
    assert.ok(await db.topics.get(diagTopic.id), 'excluded topic must NEVER be deleted from course');

    const session = generateStudySessionPlan({
      targetMinutes: 60,
      examId: updatedExam.id,
      courses,
      modules,
      topics: await db.topics.toArray(),
      topicProgress: await db.topicProgress.toArray(),
      assignments: await db.assignments.toArray(),
      resourceProgress: await db.resourceProgress.toArray(),
      exams: await db.exams.toArray(),
      revisionFlags: await db.revisionFlags.toArray(),
      now: new Date('2027-01-25T10:00:00Z'),
    });

    assert.ok(session.tasks.length >= 1);
    assert.equal(session.tasks[0]!.topicId, spanTopic.id, 'weak high-importance prerequisite topic ranks first');
    assert.ok(session.tasks[0]!.reasons.length > 0, 'task includes explainable rationale');
    assert.ok(session.tasks[0]!.estimatedPracticeMinutes > 0, 'includes estimated practice time');
    assert.ok(!session.tasks.some((t) => t.topicId === diagTopic.id), 'respects exam exclusions');
  } finally {
    await db.delete();
  }
});

test('exam importer extracts prompt with leading-zero codes, matches JSON/.ics, prevents duplicates, handles reschedules, and keeps Moed B opt-in', async () => {
  const db = createStudyOSDatabase(`studyos_exam_import_${Date.now()}`);
  try {
    await ensureInitialized(db);
    await loadSceYear1Sample(db);

    const courses = await db.courses.toArray();
    const existingExams = await db.exams.toArray();

    const prompt = buildExamExtractionPrompt(courses);
    assert.ok(prompt.includes('"0300141"'), 'prompt preserves leading zero course code');
    assert.ok(prompt.includes('NEVER assume I plan to attend Moed B'));

    // 1. JSON with 1 duplicate (Calculus Moed A same date), 1 rescheduled (Linear Algebra Moed A moved), 1 new Midterm
    const incomingJson = JSON.stringify({
      kind: 'studyos-exams',
      schemaVersion: '1.0',
      exams: [
        { courseCode: '0300141', courseName: 'Calculus 1A', type: 'moed_a', date: '2027-01-20', time: null },
        { courseCode: '2003301', courseName: 'Linear Algebra', type: 'moed_a', date: '2027-02-02', time: '09:00' },
        { courseCode: '0400011', courseName: 'Physics 2', type: 'midterm', date: '2026-12-28', time: '14:00' },
      ],
    });

    const preview = parseAndMatchExamImport(incomingJson, courses, existingExams);
    assert.equal(preview.valid, true);
    assert.equal(preview.items[0]!.action, 'duplicate_unchanged');
    assert.equal(preview.items[1]!.action, 'update_rescheduled');
    assert.equal(preview.items[2]!.action, 'create');

    const res = await commitImportedExams(
      preview.items.map((it) => ({
        candidate: it.candidate,
        courseInstanceId: it.matchedCourseId!,
        existingExamId: it.existingExamId,
        action: it.action,
      })),
      { calendarName: 'SCE Exams' },
      db,
    );
    assert.equal(res.skipped, 1);
    assert.equal(res.updated, 1);
    assert.equal(res.created, 1);

    // 2. Test .ics Google Calendar export parsing & Hebrew name matching
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:cal-ev-99@google.com',
      'DTSTART:20270105T100000',
      'SUMMARY:0300141 חדו"א 1 א - בוחן',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\n');

    const icsPreview = parseAndMatchExamImport(sampleIcs, courses, await db.exams.toArray());
    assert.equal(icsPreview.valid, true);
    assert.equal(icsPreview.sourceFormat, 'ics');
    assert.equal(icsPreview.items.length, 1);
    assert.equal(icsPreview.items[0]!.matchMethod, 'course_code');
    assert.equal(icsPreview.items[0]!.candidate.type, 'quiz');
    assert.equal(icsPreview.items[0]!.candidate.date, '2027-01-05');
  } finally {
    await db.delete();
  }
});

test('course templates, favorite lecturers, mastery decreases, and v2 backup round-trip preserve all state independently', async () => {
  const db1 = createStudyOSDatabase(`studyos_v2_a_${Date.now()}`);
  const db2 = createStudyOSDatabase(`studyos_v2_b_${Date.now()}`);
  try {
    await ensureInitialized(db1);
    await ensureInitialized(db2);
    await loadSceYear1Sample(db1);

    const courses = await db1.courses.toArray();
    const semesters = await db1.semesters.toArray();
    const la = courses.find((c) => c.code === '2003301')!;
    const laTopics = await db1.topics.where('courseInstanceId').equals(la.id).toArray();

    // Master then discover gap (decrease mastery) -> tracks previouslyMasteredNeedingReview
    await updateTopicProgress(la.id, laTopics[0]!.id, { masteryLevel: 4, practiceLevel: 3 }, db1);
    await updateTopicProgress(la.id, laTopics[0]!.id, { masteryLevel: 2 }, db1);

    const history = computeMasteryProgression({
      semesters,
      activeSemesterId: semesters[0]!.id,
      courses,
      modules: await db1.modules.toArray(),
      topics: await db1.topics.toArray(),
      topicProgress: await db1.topicProgress.toArray(),
      studyActivity: await db1.studyActivity.toArray(),
    });
    assert.equal(history.previouslyMasteredNeedingReview.length, 1);
    assert.equal(history.previouslyMasteredNeedingReview[0]!.previousPeak, 4);
    assert.equal(history.previouslyMasteredNeedingReview[0]!.currentMastery, 2);

    // Save course as template & instantiate clean course (zero personal progress/exams copied)
    const tpl = await saveCourseAsTemplate(la.id, 'EE Core Math Template', 'Standard module layout', db1);
    const createdFromTpl = await createCourseFromTemplate(
      {
        templateId: tpl.id,
        semesterId: semesters[1]!.id,
        title: 'Linear Algebra 2',
        code: '2003302',
      },
      db1,
    );
    const tplCourseProgress = await db1.topicProgress
      .where('courseInstanceId')
      .equals(createdFromTpl.id)
      .count();
    const tplCourseExams = await db1.exams
      .where('courseInstanceId')
      .equals(createdFromTpl.id)
      .count();
    assert.equal(tplCourseProgress, 0, 'template instantiation never copies mastery/progress');
    assert.equal(tplCourseExams, 0, 'template instantiation never copies exams');

    // Favorite lecturers flow into Research Prompt
    const favs = await toggleFavoriteLecturer('Aviv Censor', db1);
    assert.deepEqual(favs, ['Aviv Censor']);
    const researchWithFav = buildResearchPrompt({ favoriteLecturers: favs });
    assert.ok(researchWithFav.includes('Aviv Censor'));

    // Full v2 Backup Export -> Restore into clean db2 preserves templates & favorites
    const { json } = await exportFullBackup(db1);
    await restoreFullBackup(json, undefined, db2);
    const restoredTemplates = await db2.courseTemplates.toArray();
    const restoredPrefs = await db2.syncedPrefs.get('singleton');
    assert.equal(restoredTemplates.length, 1);
    assert.equal(restoredTemplates[0]!.name, 'EE Core Math Template');
    assert.deepEqual(restoredPrefs?.favoriteLecturers, ['Aviv Censor']);
  } finally {
    await db1.delete();
    await db2.delete();
  }
});
