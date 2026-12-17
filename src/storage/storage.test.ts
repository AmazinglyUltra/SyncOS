import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudyOSDatabase, CURRENT_DB_SCHEMA_VERSION, ensureInitialized } from './db';
import {
  clearDemoData,
  createAcademicYear,
  createCourseManual,
  createExam,
  createManualModule,
  createManualTopic,
  createSemester,
  duplicateCourseForRetake,
  loadSceYear1Sample,
  moveCourseToSemester,
  RevisionConflictError,
  updateTopicProgress,
} from './repositories/academicRepo';
import { exportFullBackup, restoreFullBackup, verifyBackupJson } from './backup/backupService';

let counter = 0;
function freshDb() {
  counter += 1;
  return createStudyOSDatabase(`studyos_test_${Date.now()}_${counter}`);
}

test('L6: fresh database stays empty with zero auto-seeded demo courses', async () => {
  const db = freshDb();
  await ensureInitialized(db);
  assert.equal(await db.courses.count(), 0);
  assert.equal(await db.academicYears.count(), 0);
  await db.delete();
});

test('opt-in SCE sample preserves leading zeros and clearDemoData preserves real courses', async () => {
  const db = freshDb();
  await loadSceYear1Sample(db);

  const courses = await db.courses.toArray();
  assert.equal(courses.length, 3);
  const codes = courses.map((c) => c.code).sort();
  assert.deepEqual(codes, ['0300141', '0400011', '2003301']);

  const semA = (await db.semesters.toArray()).find((s) => s.kind === 'semester_a')!;
  const realCourse = await createCourseManual(
    { semesterId: semA.id, title: 'Digital Systems', code: '0300215' },
    db,
  );
  assert.equal(realCourse.code, '0300215');

  const removed = await clearDemoData(db);
  assert.equal(removed, 3);
  const remaining = await db.courses.toArray();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.id, realCourse.id);
  assert.equal(remaining[0]?.code, '0300215');

  const meta = await db.meta.get('singleton');
  assert.equal(meta?.demoDismissed, true);
  await db.delete();
});

test('moveCourseToSemester preserves IDs/progress while duplicateCourseForRetake isolates retake', async () => {
  const db = freshDb();
  const year = await createAcademicYear('Year 1', db);
  const semA = await createSemester({ academicYearId: year.id, name: 'Sem A', kind: 'semester_a' }, db);
  const semB = await createSemester({ academicYearId: year.id, name: 'Sem B', kind: 'semester_b' }, db);

  const course = await createCourseManual({ semesterId: semA.id, title: 'Linear Algebra', code: '2003301' }, db);
  const mod = await createManualModule(course.id, 'Vectors', undefined, db);
  const topic = await createManualTopic(
    { courseInstanceId: course.id, moduleId: mod.id, title: 'Linear Independence' },
    db,
  );
  await createExam({ courseInstanceId: course.id, type: 'moed_a', date: '2027-01-31' }, db);

  // Set mastery & practice independently without any video watched; repeated same-day toggle dedupes
  await updateTopicProgress(course.id, topic.id, { masteryLevel: 3, practiceLevel: 3 }, db);
  await updateTopicProgress(course.id, topic.id, { masteryLevel: 2 }, db);
  await updateTopicProgress(course.id, topic.id, { masteryLevel: 3 }, db);

  const activities = await db.studyActivity.toArray();
  const masteryUpCount = activities.filter((a) => a.eventType === 'mastery_up').length;
  assert.equal(masteryUpCount, 1);

  // Duplicate for retake into Sem B
  const retake = await duplicateCourseForRetake(course.id, semB.id, 'Linear Algebra (Retake)', db);
  assert.notEqual(retake.id, course.id);
  assert.equal(retake.semesterId, semB.id);
  assert.equal(retake.code, '2003301');

  const retakeTopics = await db.topics.where('courseInstanceId').equals(retake.id).toArray();
  assert.equal(retakeTopics.length, 1);
  assert.notEqual(retakeTopics[0]?.id, topic.id);

  // Retake has ZERO progress and ZERO exams; original retains progress and exam
  assert.equal(await db.topicProgress.where('courseInstanceId').equals(retake.id).count(), 0);
  assert.equal(await db.exams.where('courseInstanceId').equals(retake.id).count(), 0);
  assert.equal(await db.topicProgress.where('courseInstanceId').equals(course.id).count(), 1);
  assert.equal(await db.exams.where('courseInstanceId').equals(course.id).count(), 1);

  // Move original course to Sem B — preserves ID, topic, progress, exam
  await moveCourseToSemester(course.id, semB.id, db);
  const movedCourse = await db.courses.get(course.id);
  assert.equal(movedCourse?.semesterId, semB.id);
  assert.equal(await db.topicProgress.where('courseInstanceId').equals(course.id).count(), 1);
  await db.delete();
});

test('L1 & L3: atomic backup export, tamper detection, stale generation guard, and clean restore', async () => {
  const db = freshDb();
  await loadSceYear1Sample(db);
  const courses = await db.courses.toArray();
  const la = courses.find((c) => c.code === '2003301')!;
  const topics = await db.topics.where('courseInstanceId').equals(la.id).toArray();
  await updateTopicProgress(la.id, topics[0]!.id, { masteryLevel: 4, practiceLevel: 3 }, db);

  const exported = await exportFullBackup(db);
  const verified = await verifyBackupJson(exported.json);
  assert.equal(verified.valid, true);
  assert.equal(verified.counts?.courses, 3);
  assert.equal(verified.counts?.topicProgress, 1);

  // Tampered checksum is rejected read-only
  const tampered = exported.json.replace('Linear Algebra', 'Tampered Course');
  const tamperedCheck = await verifyBackupJson(tampered);
  assert.equal(tamperedCheck.valid, false);
  assert.ok(tamperedCheck.errors.some((e) => e.includes('SHA-256')));

  // Stale libraryRevision guard rejects write (L3)
  const metaBefore = (await db.meta.get('singleton'))!;
  const semA = (await db.semesters.toArray())[0]!;
  await assert.rejects(
    () =>
      createCourseManual(
        {
          semesterId: semA.id,
          title: 'Stale Write',
          expectedLibraryRevision: metaBefore.libraryRevision - 1,
        },
        db,
      ),
    RevisionConflictError,
  );

  // Restore into a completely fresh empty DB (fresh-device recovery)
  const freshDest = freshDb();
  await ensureInitialized(freshDest);
  const destMetaBefore = (await freshDest.meta.get('singleton'))!;
  const restored = await restoreFullBackup(
    exported.json,
    { expectedInstallationGeneration: destMetaBefore.installationGeneration },
    freshDest,
  );
  assert.equal(restored.counts.courses, 3);
  assert.notEqual(restored.newInstallationGeneration, destMetaBefore.installationGeneration);

  const restoredProgress = await freshDest.topicProgress.toArray();
  assert.equal(restoredProgress.length, 1);
  assert.equal(restoredProgress[0]?.masteryLevel, 4);
  assert.equal(restoredProgress[0]?.practiceLevel, 3);

  // Stale tab attempting restore with old installationGeneration is blocked (L3)
  await assert.rejects(
    () =>
      restoreFullBackup(
        exported.json,
        { expectedInstallationGeneration: destMetaBefore.installationGeneration },
        freshDest,
      ),
    RevisionConflictError,
  );

  // Corrupted backup fails without touching existing restored data (L1)
  await assert.rejects(() => restoreFullBackup(tampered, undefined, freshDest));
  assert.equal(await freshDest.courses.count(), 3);

  await db.delete();
  await freshDest.delete();
});

test('L7: refuses to open a database whose stored schemaVersion is newer than current code', async () => {
  const db = freshDb();
  await ensureInitialized(db);
  const meta = (await db.meta.get('singleton'))!;
  await db.meta.put({ ...meta, schemaVersion: CURRENT_DB_SCHEMA_VERSION + 5 });

  await assert.rejects(() => ensureInitialized(db), /newer than supported/);
  await db.delete();
});

test('Security PoC: backup with javascript: URL or __proto__ key is rejected even with valid SHA-256', async () => {
  const db = freshDb();
  await loadSceYear1Sample(db);
  const exported = await exportFullBackup(db);

  // Craft malicious backup with javascript: URI and recomputed valid SHA-256 checksum
  const evilEnvelope = JSON.parse(exported.json);
  evilEnvelope.data.courses[0].moodleUrl = 'javascript:alert(document.domain)';
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(evilEnvelope.data)),
  );
  evilEnvelope.manifest.sha256Checksum = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const evilJson = JSON.stringify(evilEnvelope);
  const check = await verifyBackupJson(evilJson);
  assert.equal(check.valid, false);
  assert.ok(check.errors.some((e) => e.includes('unsafe moodleUrl')));
  await assert.rejects(() => restoreFullBackup(evilJson, undefined, db));

  // Craft prototype-pollution JSON payload
  const protoJson = '{"kind":"studyos-backup","manifest":{"__proto__":{"polluted":true}},"data":{}}';
  const protoCheck = await verifyBackupJson(protoJson);
  assert.equal(protoCheck.valid, false);
  assert.ok(protoCheck.errors.some((e) => e.includes('forbidden object keys')));

  await db.delete();
});

test('Exam import handles rescheduling, idempotent cancellation, reinstatement, and rejects malicious JSON', async () => {
  const { commitImportedExams, parseAndMatchExamImport } = await import('../domain/exams/examImporter');
  const db = freshDb();
  const year = await createAcademicYear('Year 1', db);
  const sem = await createSemester({ academicYearId: year.id, name: 'Sem A', kind: 'semester_a' }, db);
  const course = await createCourseManual(
    { semesterId: sem.id, title: 'Calculus 1A', code: '0300141' },
    db,
  );

  // 1. Initial import
  const initialJson = JSON.stringify({
    exams: [{ courseCode: '0300141', type: 'moed_a', date: '2027-01-20', time: '09:00', status: 'scheduled' }],
  });
  const parsed1 = parseAndMatchExamImport(initialJson, [course], []);
  assert.equal(parsed1.valid, true);
  assert.equal(parsed1.items[0]?.action, 'create');

  await commitImportedExams(
    parsed1.items.map((it) => ({
      candidate: it.candidate,
      courseInstanceId: it.matchedCourseId!,
      existingExamId: it.existingExamId,
      action: it.action,
    })),
    { calendarName: 'SCE Exams' },
    db,
  );

  // 2. Cancel exam
  const cancelJson = JSON.stringify({
    exams: [{ courseCode: '0300141', type: 'moed_a', date: '2027-01-20', time: '09:00', status: 'cancelled' }],
  });
  const examsAfterCreate = await db.exams.toArray();
  const parsedCancel = parseAndMatchExamImport(cancelJson, [course], examsAfterCreate);
  assert.equal(parsedCancel.items[0]?.action, 'mark_cancelled');
  await commitImportedExams(
    parsedCancel.items.map((it) => ({
      candidate: it.candidate,
      courseInstanceId: it.matchedCourseId!,
      existingExamId: it.existingExamId,
      action: it.action,
    })),
    undefined,
    db,
  );

  // 3. Re-importing same cancelled exam must be idempotent (duplicate_unchanged)
  const examsAfterCancel = await db.exams.toArray();
  assert.equal(examsAfterCancel[0]?.syncStatus, 'cancelled');
  const parsedCancelAgain = parseAndMatchExamImport(cancelJson, [course], examsAfterCancel);
  assert.equal(parsedCancelAgain.items[0]?.action, 'duplicate_unchanged');

  // 4. Reinstating a cancelled exam back to scheduled must trigger update_rescheduled
  const parsedReinstate = parseAndMatchExamImport(initialJson, [course], examsAfterCancel);
  assert.equal(parsedReinstate.items[0]?.action, 'update_rescheduled');

  // 5. Security PoC: prototype-pollution key rejected
  const evilExamJson = '{"exams":[{"__proto__":{"polluted":true},"courseCode":"0300141","type":"moed_a","date":"2027-01-20"}]}';
  const parsedEvil = parseAndMatchExamImport(evilExamJson, [course], []);
  assert.equal(parsedEvil.valid, false);
  assert.ok(parsedEvil.errors.some((e) => e.includes('forbidden object keys')));

  await db.delete();
});

test('Backward compatibility: legacy schema v1 backup (without courseTemplates or mistakes) restores cleanly into schema v3', async () => {
  const srcDb = freshDb();
  const year = await createAcademicYear('Year 1', srcDb);
  const sem = await createSemester({ academicYearId: year.id, name: 'Semester A', kind: 'semester_a' }, srcDb);
  await createCourseManual({ semesterId: sem.id, code: '0400011', title: 'Physics 2' }, srcDb);

  const exported = await exportFullBackup(srcDb);
  // Simulate a schema v1 backup envelope lacking v2/v3 optional arrays
  const parsed = JSON.parse(exported.json);
  parsed.manifest.schemaVersion = 1;
  delete parsed.data.courseTemplates;
  delete parsed.data.mistakes;

  const canonical = JSON.stringify(parsed.data);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  parsed.manifest.sha256Checksum = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const legacyJson = JSON.stringify(parsed);
  const check = await verifyBackupJson(legacyJson);
  assert.equal(check.valid, true, check.errors.join('; '));

  const destDb = freshDb();
  await ensureInitialized(destDb);
  await restoreFullBackup(legacyJson, undefined, destDb);

  const restoredCourses = await destDb.courses.toArray();
  assert.equal(restoredCourses.length, 1);
  assert.equal(restoredCourses[0]?.code, '0400011');
  const meta = await destDb.meta.get('singleton');
  assert.equal(meta?.schemaVersion, 3);

  await srcDb.delete();
  await destDb.delete();
});
