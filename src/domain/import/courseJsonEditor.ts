import type {
  CourseInstance,
  ImportMapping,
  ModuleRecord,
  ResourceAssignment,
  TopicRecord,
  VideoAsset,
} from '../types';
import type { NormalizedImportPayload } from './strictImporter';
import {
  broadcastTabEvent,
  createId,
  db,
  ensureInitialized,
  type StudyOSDatabase,
} from '../../storage/db';

const VALID_EXT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;

function sanitizeExternalId(candidate: string | null | undefined, fallbackPrefix: string, index: number, used: Set<string>): string {
  const trimmed = (candidate ?? '').trim();
  let base = VALID_EXT_ID_RE.test(trimmed)
    ? trimmed
    : trimmed
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^[^a-zA-Z0-9]+/, '')
        .slice(0, 80);
  if (!base || !VALID_EXT_ID_RE.test(base)) {
    base = `${fallbackPrefix}-${index + 1}`;
  }
  let unique = base;
  let suffix = 2;
  while (used.has(unique)) {
    unique = `${base.slice(0, 90)}-${suffix}`;
    suffix += 1;
  }
  used.add(unique);
  return unique;
}

/**
 * Serializes a live CourseInstance and its active modules, topics (including subtopics),
 * and resource assignments into a clean, editable StudyOS Schema v1.1 JSON string.
 * Preserves leading-zero course codes, prerequisites, alternatives, and video targets.
 */
export function serializeCourseToSchemaV11Json(input: {
  course: CourseInstance;
  modules: ModuleRecord[];
  topics: TopicRecord[];
  assignments: ResourceAssignment[];
}): string {
  const { course } = input;
  const activeModules = [...input.modules]
    .filter((m) => !m.isArchived && m.courseInstanceId === course.id)
    .sort((a, b) => a.syllabusOrder - b.syllabusOrder || a.id.localeCompare(b.id));

  const activeTopics = [...input.topics]
    .filter((t) => !t.isArchived && t.courseInstanceId === course.id)
    .sort((a, b) => a.syllabusOrder - b.syllabusOrder || a.id.localeCompare(b.id));

  const activeAssignments = [...input.assignments]
    .filter((a) => !a.isArchived && a.courseInstanceId === course.id)
    .sort((a, b) => a.syllabusOrder - b.syllabusOrder || a.id.localeCompare(b.id));

  const usedCourseIds = new Set<string>();
  const courseExternalId = sanitizeExternalId(
    course.externalId ?? course.code ?? course.id,
    'course',
    0,
    usedCourseIds,
  );

  // Assign deterministic valid externalIds for all active modules, topics, and assignments
  const usedModIds = new Set<string>();
  const modIdToExt = new Map<string, string>();
  activeModules.forEach((m, idx) => {
    modIdToExt.set(m.id, sanitizeExternalId(m.externalId, 'mod', idx, usedModIds));
  });

  const usedTopicIds = new Set<string>();
  const topicIdToExt = new Map<string, string>();
  activeTopics.forEach((t, idx) => {
    topicIdToExt.set(t.id, sanitizeExternalId(t.externalId, 'topic', idx, usedTopicIds));
  });

  const usedResIds = new Set<string>();
  const resIdToExt = new Map<string, string>();
  activeAssignments.forEach((a, idx) => {
    resIdToExt.set(a.id, sanitizeExternalId(a.externalId, 'res', idx, usedResIds));
  });

  const assignmentsByTopic = new Map<string, ResourceAssignment[]>();
  for (const a of activeAssignments) {
    const list = assignmentsByTopic.get(a.topicId) ?? [];
    list.push(a);
    assignmentsByTopic.set(a.topicId, list);
  }

  const serializeResource = (a: ResourceAssignment, sameTopicAssignmentIds: Set<string>): Record<string, unknown> => {
    const target = a.currentTarget;
    const obj: Record<string, unknown> = {
      externalId: resIdToExt.get(a.id)!,
      title: a.title,
      kind: a.kind,
      priority: a.priority,
    };
    if (a.titleEn) obj.titleEn = a.titleEn;
    if (a.titleHe) obj.titleHe = a.titleHe;
    if (a.originalTitle) obj.originalTitle = a.originalTitle;
    if ((a.aliases?.length ?? 0) > 0) obj.aliases = a.aliases;
    if (a.descriptionEn) obj.descriptionEn = a.descriptionEn;
    if (a.descriptionHe) obj.descriptionHe = a.descriptionHe;
    if ((a.weeks?.length ?? 0) > 0) obj.weeks = a.weeks;
    if ((a.objectives?.length ?? 0) > 0) obj.objectives = a.objectives;
    if (
      a.alternativeToAssignmentId &&
      sameTopicAssignmentIds.has(a.alternativeToAssignmentId) &&
      resIdToExt.has(a.alternativeToAssignmentId)
    ) {
      obj.alternativeTo = resIdToExt.get(a.alternativeToAssignmentId)!;
    }
    if (target?.url) obj.url = target.url;
    if (
      target?.youtubeVideoId &&
      a.kind !== 'website' &&
      a.kind !== 'pdf' &&
      a.kind !== 'textbook'
    ) {
      obj.youtubeVideoId = target.youtubeVideoId;
    }
    if (target && target.durationSeconds !== null && target.durationSeconds !== undefined) {
      obj.durationSeconds = target.durationSeconds;
    }
    if (target && target.startSeconds !== null && target.startSeconds !== undefined) {
      obj.startSeconds = target.startSeconds;
    }
    if (target && target.endSeconds !== null && target.endSeconds !== undefined) {
      obj.endSeconds = target.endSeconds;
    }
    if (a.lecturer) obj.lecturer = a.lecturer;
    if (a.channel) obj.channel = a.channel;
    if (a.language) obj.language = a.language;
    if (a.source) obj.source = a.source;
    if (target?.verification && target.verification !== 'unknown') {
      obj.verification = target.verification;
    }
    if ((target?.chapters?.length ?? 0) > 0) {
      obj.chapters = target!.chapters.map((ch) => {
        const chObj: Record<string, unknown> = {
          timeSeconds: ch.timeSeconds,
          title: ch.title,
        };
        if (ch.titleEn) chObj.titleEn = ch.titleEn;
        if (ch.titleHe) chObj.titleHe = ch.titleHe;
        return chObj;
      });
    }
    if (a.recommendedOrder !== undefined) obj.recommendedOrder = a.recommendedOrder;
    return obj;
  };

  const serializeModule = (mod: ModuleRecord): Record<string, unknown> => {
    const modTopics = activeTopics.filter((t) => t.moduleId === mod.id);
    const modTopicIdSet = new Set(modTopics.map((t) => t.id));
    const childrenByParent = new Map<string | null, TopicRecord[]>();
    for (const tp of modTopics) {
      const parentKey = tp.parentTopicId && modTopicIdSet.has(tp.parentTopicId) ? tp.parentTopicId : null;
      const list = childrenByParent.get(parentKey) ?? [];
      list.push(tp);
      childrenByParent.set(parentKey, list);
    }

    const walkTopic = (tp: TopicRecord, depth: number): Record<string, unknown> => {
      const resList = assignmentsByTopic.get(tp.id) ?? [];
      const sameTopicIds = new Set(resList.map((r) => r.id));
      const prereqExtIds = (tp.prerequisiteTopicIds ?? [])
        .map((pid) => topicIdToExt.get(pid))
        .filter((ext): ext is string => Boolean(ext) && ext !== topicIdToExt.get(tp.id));

      const obj: Record<string, unknown> = {
        externalId: topicIdToExt.get(tp.id)!,
        title: tp.title,
      };
      if (tp.titleEn) obj.titleEn = tp.titleEn;
      if (tp.titleHe) obj.titleHe = tp.titleHe;
      if ((tp.aliases?.length ?? 0) > 0) obj.aliases = tp.aliases;
      if (tp.descriptionEn) obj.descriptionEn = tp.descriptionEn;
      if (tp.descriptionHe) obj.descriptionHe = tp.descriptionHe;
      if ((tp.weeks?.length ?? 0) > 0) obj.weeks = tp.weeks;
      if ((tp.objectives?.length ?? 0) > 0) obj.objectives = tp.objectives;
      if (prereqExtIds.length > 0) obj.prerequisiteTopicIds = prereqExtIds;
      if (tp.recommendedOrder !== undefined) obj.recommendedOrder = tp.recommendedOrder;
      obj.resources = resList.map((r) => serializeResource(r, sameTopicIds));

      const children = depth < 5 ? (childrenByParent.get(tp.id) ?? []) : [];
      if (children.length > 0) {
        obj.subtopics = children.map((child) => walkTopic(child, depth + 1));
      }
      return obj;
    };

    const topLevelTopics = childrenByParent.get(null) ?? [];
    const modObj: Record<string, unknown> = {
      externalId: modIdToExt.get(mod.id)!,
      title: mod.title,
    };
    if (mod.titleEn) modObj.titleEn = mod.titleEn;
    if (mod.titleHe) modObj.titleHe = mod.titleHe;
    if ((mod.aliases?.length ?? 0) > 0) modObj.aliases = mod.aliases;
    if (mod.descriptionEn) modObj.descriptionEn = mod.descriptionEn;
    if (mod.descriptionHe) modObj.descriptionHe = mod.descriptionHe;
    if ((mod.weeks?.length ?? 0) > 0) modObj.weeks = mod.weeks;
    if ((mod.objectives?.length ?? 0) > 0) modObj.objectives = mod.objectives;
    if (mod.recommendedOrder !== undefined) modObj.recommendedOrder = mod.recommendedOrder;
    modObj.topics = topLevelTopics.map((tp) => walkTopic(tp, 1));
    return modObj;
  };

  const courseObj: Record<string, unknown> = {
    externalId: courseExternalId,
    title: course.title,
  };
  if (course.code) courseObj.code = course.code;
  if (course.titleEn) courseObj.titleEn = course.titleEn;
  if (course.titleHe) courseObj.titleHe = course.titleHe;
  if ((course.aliases?.length ?? 0) > 0) courseObj.aliases = course.aliases;
  if (course.descriptionEn) courseObj.descriptionEn = course.descriptionEn;
  if (course.descriptionHe) courseObj.descriptionHe = course.descriptionHe;
  if (course.lecturer) courseObj.lecturer = course.lecturer;
  if (course.credits !== undefined) courseObj.credits = course.credits;
  if (course.moodleUrl) courseObj.moodleUrl = course.moodleUrl;
  if ((course.prerequisitesText?.length ?? 0) > 0) courseObj.prerequisites = course.prerequisitesText;
  courseObj.modules = activeModules.map(serializeModule);

  const doc = {
    schemaVersion: '1.1',
    kind: 'studyos-course',
    course: courseObj,
  };

  return JSON.stringify(doc, null, 2);
}

export interface CourseJsonUpdateDiff {
  modulesAdded: number;
  modulesUpdated: number;
  modulesArchived: number;
  topicsAdded: number;
  topicsUpdated: number;
  topicsArchived: number;
  resourcesAdded: number;
  resourcesUpdated: number;
  resourcesArchived: number;
  videoTargetsReplaced: number;
}

/**
 * Computes a deterministic, read-only diff summary between an existing course state
 * and a validated Schema v1.1 payload before committing an in-place JSON edit.
 */
export function previewCourseJsonUpdate(input: {
  payload: NormalizedImportPayload;
  existingModules: ModuleRecord[];
  existingTopics: TopicRecord[];
  existingAssignments: ResourceAssignment[];
}): CourseJsonUpdateDiff {
  const activeModsByExt = new Map<string, ModuleRecord>();
  for (const m of input.existingModules) {
    if (!m.isArchived) activeModsByExt.set(m.externalId, m);
  }
  const activeTopicsByExt = new Map<string, TopicRecord>();
  for (const t of input.existingTopics) {
    if (!t.isArchived) activeTopicsByExt.set(t.externalId, t);
  }
  const activeResByExt = new Map<string, ResourceAssignment>();
  for (const a of input.existingAssignments) {
    if (!a.isArchived) activeResByExt.set(a.externalId, a);
  }

  let modulesAdded = 0;
  let modulesUpdated = 0;
  let topicsAdded = 0;
  let topicsUpdated = 0;
  let resourcesAdded = 0;
  let resourcesUpdated = 0;
  let videoTargetsReplaced = 0;

  const incomingModExts = new Set<string>();
  const incomingTopicExts = new Set<string>();
  const incomingResExts = new Set<string>();

  for (const mod of input.payload.modules) {
    incomingModExts.add(mod.externalId);
    if (activeModsByExt.has(mod.externalId)) modulesUpdated += 1;
    else modulesAdded += 1;

    for (const tp of mod.topics) {
      incomingTopicExts.add(tp.externalId);
      if (activeTopicsByExt.has(tp.externalId)) topicsUpdated += 1;
      else topicsAdded += 1;

      for (const res of tp.resources) {
        incomingResExts.add(res.externalId);
        const existing = activeResByExt.get(res.externalId);
        if (existing) {
          resourcesUpdated += 1;
          const urlChanged = (existing.currentTarget.url ?? null) !== (res.url ?? null);
          const ytChanged =
            (existing.currentTarget.youtubeVideoId ?? null) !== (res.youtubeVideoId ?? null);
          if (urlChanged || ytChanged) {
            videoTargetsReplaced += 1;
          }
        } else {
          resourcesAdded += 1;
        }
      }
    }
  }

  let modulesArchived = 0;
  for (const ext of activeModsByExt.keys()) {
    if (!incomingModExts.has(ext)) modulesArchived += 1;
  }
  let topicsArchived = 0;
  for (const ext of activeTopicsByExt.keys()) {
    if (!incomingTopicExts.has(ext)) topicsArchived += 1;
  }
  let resourcesArchived = 0;
  for (const ext of activeResByExt.keys()) {
    if (!incomingResExts.has(ext)) resourcesArchived += 1;
  }

  return {
    modulesAdded,
    modulesUpdated,
    modulesArchived,
    topicsAdded,
    topicsUpdated,
    topicsArchived,
    resourcesAdded,
    resourcesUpdated,
    resourcesArchived,
    videoTargetsReplaced,
  };
}

/**
 * Atomically updates an existing course from a validated Schema v1.1 JSON payload.
 * Preserves internal IDs (matched by externalId) so Topic Mastery, Practice, Watched Video
 * Intervals, Timestamps, Bookmarks, Exams, and Revision Flags stay 100% intact.
 * Enforces Invariant L2: changing a resource's video URL/ID archives the prior target and
 * allocates a fresh immutable targetRevisionId.
 */
export async function commitValidatedCourseJsonUpdate(
  courseId: string,
  payload: NormalizedImportPayload,
  database: StudyOSDatabase = db,
): Promise<{ course: CourseInstance; diff: CourseJsonUpdateDiff }> {
  if (payload.kind !== 'studyos-course' || !payload.course) {
    throw new Error('Course JSON editor requires a full studyos-course payload.');
  }
  await ensureInitialized(database);
  const cData = payload.course;
  const now = new Date().toISOString();

  const result = await database.transaction(
    'rw',
    [
      database.meta,
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.videoAssets,
      database.importMappings,
      database.importReceipts,
    ],
    async () => {
      const existingCourse = await database.courses.get(courseId);
      if (!existingCourse || existingCourse.deletedAt !== null) {
        throw new Error('Course not found.');
      }

      const existingModules = await database.modules
        .where('courseInstanceId')
        .equals(courseId)
        .toArray();
      const existingTopics = await database.topics
        .where('courseInstanceId')
        .equals(courseId)
        .toArray();
      const existingAssignments = await database.assignments
        .where('courseInstanceId')
        .equals(courseId)
        .toArray();

      const diff = previewCourseJsonUpdate({
        payload,
        existingModules,
        existingTopics,
        existingAssignments,
      });

      const modByExt = new Map<string, ModuleRecord>();
      for (const m of existingModules) modByExt.set(m.externalId, m);
      const topicByExt = new Map<string, TopicRecord>();
      for (const t of existingTopics) topicByExt.set(t.externalId, t);
      const resByExt = new Map<string, ResourceAssignment>();
      for (const a of existingAssignments) resByExt.set(a.externalId, a);

      // Pass 1: allocate or reuse internal IDs for every module & topic
      const modExtToInternal = new Map<string, string>();
      const topicExtToInternal = new Map<string, string>();
      for (const mod of payload.modules) {
        modExtToInternal.set(mod.externalId, modByExt.get(mod.externalId)?.id ?? createId());
        for (const tp of mod.topics) {
          topicExtToInternal.set(tp.externalId, topicByExt.get(tp.externalId)?.id ?? createId());
        }
      }

      const updatedModules: ModuleRecord[] = [];
      const updatedTopics: TopicRecord[] = [];
      const updatedAssignments: ResourceAssignment[] = [];
      const mappings: ImportMapping[] = [];
      const videoAssetsMap = new Map<string, VideoAsset>();

      const seenModIds = new Set<string>();
      const seenTopicIds = new Set<string>();
      const seenResIds = new Set<string>();
      let needsLinkCount = 0;

      payload.modules.forEach((mod, mIdx) => {
        const prevMod = modByExt.get(mod.externalId);
        const modId = modExtToInternal.get(mod.externalId)!;
        seenModIds.add(modId);

        updatedModules.push({
          id: modId,
          courseInstanceId: courseId,
          externalId: mod.externalId,
          title: mod.title,
          titleEn: mod.titleEn,
          titleHe: mod.titleHe,
          aliases: mod.aliases,
          descriptionEn: mod.descriptionEn,
          descriptionHe: mod.descriptionHe,
          weeks: mod.weeks,
          objectives: mod.objectives,
          syllabusOrder: mIdx,
          recommendedOrder: mod.recommendedOrder,
          origin: prevMod?.origin ?? 'imported',
          isArchived: false,
          localOverrides: prevMod?.localOverrides ?? [],
        });

        mappings.push({
          id: `${courseId}::module::${mod.externalId}`,
          courseInstanceId: courseId,
          entityKind: 'module',
          externalId: mod.externalId,
          internalId: modId,
          lastAcceptedSource: { title: mod.title, syllabusOrder: mIdx },
          updatedAt: now,
        });

        mod.topics.forEach((tp, tIdx) => {
          const prevTopic = topicByExt.get(tp.externalId);
          const topicId = topicExtToInternal.get(tp.externalId)!;
          seenTopicIds.add(topicId);

          updatedTopics.push({
            id: topicId,
            courseInstanceId: courseId,
            moduleId: modId,
            parentTopicId: tp.parentExternalId
              ? (topicExtToInternal.get(tp.parentExternalId) ?? null)
              : null,
            externalId: tp.externalId,
            title: tp.title,
            titleEn: tp.titleEn,
            titleHe: tp.titleHe,
            aliases: tp.aliases,
            descriptionEn: tp.descriptionEn,
            descriptionHe: tp.descriptionHe,
            weeks: tp.weeks,
            objectives: tp.objectives,
            prerequisiteTopicIds: tp.prerequisiteTopicExternalIds
              .map((pid) => topicExtToInternal.get(pid))
              .filter((id): id is string => Boolean(id)),
            syllabusOrder: tIdx,
            recommendedOrder: tp.recommendedOrder,
            coverageStatus: prevTopic?.coverageStatus,
            difficulty: prevTopic?.difficulty,
            examImportance: prevTopic?.examImportance,
            origin: prevTopic?.origin ?? 'imported',
            isArchived: false,
            localOverrides: prevTopic?.localOverrides ?? [],
          });

          mappings.push({
            id: `${courseId}::topic::${tp.externalId}`,
            courseInstanceId: courseId,
            entityKind: 'topic',
            externalId: tp.externalId,
            internalId: topicId,
            lastAcceptedSource: { title: tp.title, syllabusOrder: tIdx },
            updatedAt: now,
          });

          const resExtToInternal = new Map<string, string>();
          for (const r of tp.resources) {
            resExtToInternal.set(r.externalId, resByExt.get(r.externalId)?.id ?? createId());
          }

          tp.resources.forEach((r, rIdx) => {
            const prevRes = resByExt.get(r.externalId);
            const resId = resExtToInternal.get(r.externalId)!;
            seenResIds.add(resId);

            let assetId: string | null = null;
            if (r.youtubeVideoId) {
              assetId = `youtube:${r.youtubeVideoId}`;
              if (!videoAssetsMap.has(assetId)) {
                videoAssetsMap.set(assetId, {
                  id: assetId,
                  provider: 'youtube',
                  videoId: r.youtubeVideoId,
                  canonicalUrl: `https://www.youtube.com/watch?v=${r.youtubeVideoId}`,
                  knownDurationSeconds: r.durationSeconds,
                  channel: r.channel,
                  updatedAt: now,
                });
              }
            }
            if (r.verification === 'needs_link') needsLinkCount += 1;

            // Invariant L2: preserve targetRevisionId unless video URL/videoId actually changed
            const targetChanged =
              !prevRes ||
              (prevRes.currentTarget.url ?? null) !== (r.url ?? null) ||
              (prevRes.currentTarget.youtubeVideoId ?? null) !== (r.youtubeVideoId ?? null);

            const archivedTargets = prevRes ? [...prevRes.archivedTargets] : [];
            if (prevRes && targetChanged) {
              archivedTargets.push({
                ...prevRes.currentTarget,
                archivedAt: now,
              });
            }

            const currentTarget = targetChanged
              ? {
                  targetRevisionId: createId(),
                  assetId,
                  url: r.url,
                  youtubeVideoId: r.youtubeVideoId,
                  durationSeconds: r.durationSeconds,
                  startSeconds: r.startSeconds,
                  endSeconds: r.endSeconds,
                  launchOffsetSeconds: r.launchOffsetSeconds,
                  chapters: r.chapters,
                  verification: r.verification,
                  createdAt: now,
                  archivedAt: null,
                }
              : {
                  ...prevRes.currentTarget,
                  assetId,
                  durationSeconds: r.durationSeconds,
                  startSeconds: r.startSeconds,
                  endSeconds: r.endSeconds,
                  launchOffsetSeconds: r.launchOffsetSeconds,
                  chapters: r.chapters,
                  verification: r.verification,
                };

            updatedAssignments.push({
              id: resId,
              courseInstanceId: courseId,
              moduleId: modId,
              topicId,
              externalId: r.externalId,
              title: r.title,
              titleEn: r.titleEn,
              titleHe: r.titleHe,
              originalTitle: r.originalTitle,
              aliases: r.aliases,
              descriptionEn: r.descriptionEn,
              descriptionHe: r.descriptionHe,
              weeks: r.weeks,
              objectives: r.objectives,
              kind: r.kind,
              priority: r.priority,
              alternativeToAssignmentId: r.alternativeToExternalId
                ? (resExtToInternal.get(r.alternativeToExternalId) ?? null)
                : null,
              lecturer: r.lecturer,
              channel: r.channel,
              language: r.language,
              source: r.source,
              syllabusOrder: rIdx,
              recommendedOrder: r.recommendedOrder,
              currentTarget,
              archivedTargets,
              origin: prevRes?.origin ?? 'imported',
              isArchived: false,
              localOverrides: prevRes?.localOverrides ?? [],
            });

            mappings.push({
              id: `${courseId}::assignment::${r.externalId}`,
              courseInstanceId: courseId,
              entityKind: 'assignment',
              externalId: r.externalId,
              internalId: resId,
              lastAcceptedSource: { title: r.title, url: r.url, youtubeVideoId: r.youtubeVideoId },
              updatedAt: now,
            });
          });
        });
      });

      // Non-destructively archive removed modules, topics, and assignments
      for (const m of existingModules) {
        if (!seenModIds.has(m.id) && !m.isArchived) {
          updatedModules.push({ ...m, isArchived: true });
        }
      }
      for (const t of existingTopics) {
        if (!seenTopicIds.has(t.id) && !t.isArchived) {
          updatedTopics.push({ ...t, isArchived: true });
        }
      }
      for (const a of existingAssignments) {
        if (!seenResIds.has(a.id) && !a.isArchived) {
          updatedAssignments.push({ ...a, isArchived: true });
        }
      }

      const updatedCourse: CourseInstance = {
        ...existingCourse,
        externalId: cData.externalId,
        code: cData.code,
        title: cData.title,
        titleEn: cData.titleEn,
        titleHe: cData.titleHe,
        aliases: cData.aliases,
        descriptionEn: cData.descriptionEn,
        descriptionHe: cData.descriptionHe,
        lecturer: cData.lecturer,
        credits: cData.credits,
        moodleUrl: cData.moodleUrl,
        prerequisitesText: cData.prerequisites,
        courseRevision: existingCourse.courseRevision + 1,
        activeContentVersionId: createId(),
        revision: existingCourse.revision + 1,
        updatedAt: now,
      };

      mappings.push({
        id: `${courseId}::course::${cData.externalId}`,
        courseInstanceId: courseId,
        entityKind: 'course',
        externalId: cData.externalId,
        internalId: courseId,
        lastAcceptedSource: { title: cData.title, code: cData.code },
        updatedAt: now,
      });

      await database.courses.put(updatedCourse);
      if (updatedModules.length) await database.modules.bulkPut(updatedModules);
      if (updatedTopics.length) await database.topics.bulkPut(updatedTopics);
      if (updatedAssignments.length) await database.assignments.bulkPut(updatedAssignments);
      if (videoAssetsMap.size) await database.videoAssets.bulkPut([...videoAssetsMap.values()]);
      if (mappings.length) await database.importMappings.bulkPut(mappings);

      await database.importReceipts.add({
        id: createId(),
        courseInstanceId: courseId,
        sourceMethod: 'json_paste',
        mode: 'update',
        counts: {
          modules: payload.modules.length,
          topics: payload.modules.reduce((acc, m) => acc + m.topics.length, 0),
          assignments: payload.modules.reduce(
            (acc, m) => acc + m.topics.reduce((tAcc, t) => tAcc + t.resources.length, 0),
            0,
          ),
          warnings: needsLinkCount,
          needsLink: needsLinkCount,
        },
        warnings: [],
        createdAt: now,
      });

      const meta = (await database.meta.get('singleton'))!;
      await database.meta.put({
        ...meta,
        libraryRevision: meta.libraryRevision + 1,
        changesSinceLastBackup: meta.changesSinceLastBackup + 1,
      });

      return { course: updatedCourse, diff };
    },
  );

  broadcastTabEvent('data-mutated');
  return result;
}
