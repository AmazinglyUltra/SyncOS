import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudyOSDatabase, ensureInitialized } from '../../storage/db';
import {
  createManualResource,
  loadSceYear1Sample,
  updateTopicProgress,
} from '../../storage/repositories/academicRepo';
import { parseAndValidateCourseJson } from './strictImporter';
import {
  commitValidatedCourseJsonUpdate,
  previewCourseJsonUpdate,
  serializeCourseToSchemaV11Json,
} from './courseJsonEditor';

test('serializeCourseToSchemaV11Json round-trips cleanly through strict Schema v1.1 validation and preserves leading zeros', async () => {
  const db = createStudyOSDatabase(`studyos_json_roundtrip_${Date.now()}`);
  try {
    await ensureInitialized(db);
    await loadSceYear1Sample(db);

    const calc = (await db.courses.toArray()).find((c) => c.code === '0300141')!;
    const modules = await db.modules.where('courseInstanceId').equals(calc.id).toArray();
    const topics = await db.topics.where('courseInstanceId').equals(calc.id).toArray();
    const assignments = await db.assignments.where('courseInstanceId').equals(calc.id).toArray();

    const json = serializeCourseToSchemaV11Json({
      course: calc,
      modules,
      topics,
      assignments,
    });

    const parsed = parseAndValidateCourseJson(json);
    assert.equal(parsed.valid, true, `Expected valid JSON, got errors: ${JSON.stringify(parsed.errors)}`);
    assert.equal(parsed.kind, 'studyos-course');
    assert.equal(parsed.summary?.courseCode, '0300141');
    assert.equal(parsed.summary?.moduleCount, modules.length);
    assert.equal(parsed.summary?.topicCount, topics.length);
  } finally {
    await db.delete();
  }
});

test('commitValidatedCourseJsonUpdate preserves mastery/practice, keeps targetRevisionId when video unchanged, archives prior target on URL swap (L2), and archives removed topics non-destructively', async () => {
  const db = createStudyOSDatabase(`studyos_json_update_${Date.now()}`);
  try {
    await ensureInitialized(db);
    await loadSceYear1Sample(db);

    const la = (await db.courses.toArray()).find((c) => c.code === '2003301')!;
    const initialTopics = await db.topics.where('courseInstanceId').equals(la.id).toArray();
    const spanTopic = initialTopics.find((t) => t.title.includes('Span'))!;
    const removedTopic = initialTopics.find((t) => t.title.includes('Linear Independence'))!;

    // Record mastery + practice on Span and add a video resource so we can verify L2
    await updateTopicProgress(la.id, spanTopic.id, { masteryLevel: 4, practiceLevel: 3 }, db);
    const addedRes = await createManualResource(
      {
        courseInstanceId: la.id,
        moduleId: spanTopic.moduleId,
        topicId: spanTopic.id,
        title: 'Span Lecture 1',
        kind: 'lecture',
        priority: 'essential',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      },
      db,
    );
    const originalTargetRevisionId = addedRes.currentTarget.targetRevisionId;

    const currentModules = await db.modules.where('courseInstanceId').equals(la.id).toArray();
    const currentTopics = await db.topics.where('courseInstanceId').equals(la.id).toArray();
    const currentAssignments = await db.assignments.where('courseInstanceId').equals(la.id).toArray();

    const jsonStr = serializeCourseToSchemaV11Json({
      course: la,
      modules: currentModules,
      topics: currentTopics,
      assignments: currentAssignments,
    });

    const doc = JSON.parse(jsonStr) as {
      schemaVersion: string;
      kind: string;
      course: {
        title: string;
        modules: Array<{
          externalId: string;
          title: string;
          topics: Array<{
            externalId: string;
            title: string;
            resources: Array<{
              externalId: string;
              title: string;
              kind: string;
              priority: string;
              url?: string;
              youtubeVideoId?: string;
            }>;
          }>;
        }>;
      };
    };

    // Edit course title, rename Span, remove Linear Independence, add Basis & Dimension, keep video URL unchanged first
    doc.course.title = 'Linear Algebra (Updated)';
    const mod0 = doc.course.modules[0]!;
    mod0.topics = mod0.topics.filter((t) => t.externalId !== removedTopic.externalId);
    const spanJson = mod0.topics.find((t) => t.externalId === spanTopic.externalId)!;
    spanJson.title = 'Span & Linear Combinations (Edited)';
    mod0.topics.push({
      externalId: 'basis-dimension',
      title: 'Basis & Dimension',
      resources: [],
    });

    const validated1 = parseAndValidateCourseJson(JSON.stringify(doc));
    assert.equal(validated1.valid, true, JSON.stringify(validated1.errors));

    const preview = previewCourseJsonUpdate({
      payload: validated1.normalizedPayload!,
      existingModules: currentModules,
      existingTopics: currentTopics,
      existingAssignments: currentAssignments,
    });
    assert.equal(preview.topicsAdded, 1);
    assert.equal(preview.topicsArchived, 1);
    assert.equal(preview.videoTargetsReplaced, 0);

    const { course: updatedCourse } = await commitValidatedCourseJsonUpdate(
      la.id,
      validated1.normalizedPayload!,
      db,
    );
    assert.equal(updatedCourse.title, 'Linear Algebra (Updated)');

    // Mastery & practice on Span must be 100% preserved
    const spanProg = await db.topicProgress.where('topicId').equals(spanTopic.id).first();
    assert.equal(spanProg?.masteryLevel, 4);
    assert.equal(spanProg?.practiceLevel, 3);

    // Removed topic is archived non-destructively (never deleted)
    const archivedTopic = await db.topics.get(removedTopic.id);
    assert.equal(archivedTopic?.isArchived, true);

    // Unchanged video URL keeps same targetRevisionId
    const resAfterEdit1 = await db.assignments.get(addedRes.id);
    assert.equal(resAfterEdit1?.currentTarget.targetRevisionId, originalTargetRevisionId);
    assert.equal(resAfterEdit1?.archivedTargets.length, 0);

    // Now swap the video URL -> Invariant L2 must allocate a new targetRevisionId and archive old target
    spanJson.resources[0]!.url = 'https://www.youtube.com/watch?v=9bZkp7q19f0';
    spanJson.resources[0]!.youtubeVideoId = '9bZkp7q19f0';
    const validated2 = parseAndValidateCourseJson(JSON.stringify(doc));
    assert.equal(validated2.valid, true, JSON.stringify(validated2.errors));

    await commitValidatedCourseJsonUpdate(la.id, validated2.normalizedPayload!, db);
    const resAfterSwap = await db.assignments.get(addedRes.id);
    assert.notEqual(resAfterSwap?.currentTarget.targetRevisionId, originalTargetRevisionId);
    assert.equal(resAfterSwap?.archivedTargets.length, 1);
    assert.equal(resAfterSwap?.archivedTargets[0]?.targetRevisionId, originalTargetRevisionId);
    assert.ok(resAfterSwap?.archivedTargets[0]?.archivedAt);
  } finally {
    await db.delete();
  }
});
