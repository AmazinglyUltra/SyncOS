import {
  DEFAULT_ISRAEL_TIMEZONE,
  getTodayInTimeZone,
  isValidCalendarDate,
  isValidOptionalTime,
} from '../../domain/dates/israelCalendar';
import { normalizeResourceUrl } from '../../domain/import/strictImporter';
import { mergeIntervals, type Interval } from '../../domain/playback/watchedIntervals';
import type {
  AcademicYear,
  BookmarkRecord,
  CourseColorToken,
  CourseInstance,
  CourseTemplate,
  CourseTemplateModule,
  DeviceLocalPreferences,
  ExamImportance,
  ExamRecord,
  ExamType,
  FlagTargetKind,
  ManualCompletionOverride,
  MasteryLevel,
  MistakeRecord,
  ModuleRecord,
  PracticeLevel,
  ResourceAssignment,
  ResourceKind,
  ResourcePriority,
  ResourceProgress,
  RevisionFlag,
  Semester,
  SemesterKind,
  SyncedPreferences,
  TopicCoverageStatus,
  TopicDifficulty,
  TopicProgress,
  TopicRecord,
} from '../../domain/types';
import {
  broadcastTabEvent,
  createId,
  db,
  ensureInitialized,
  type StudyOSDatabase,
} from '../db';

export class RevisionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RevisionConflictError';
  }
}

async function bumpChangeCounter(
  database: StudyOSDatabase,
  options?: { bumpLibraryRevision?: boolean; expectedLibraryRevision?: number },
): Promise<string> {
  const meta = await database.meta.get('singleton');
  if (!meta) {
    throw new Error('StudyOS metadata is not initialized.');
  }
  if (
    options?.expectedLibraryRevision !== undefined &&
    meta.libraryRevision !== options.expectedLibraryRevision
  ) {
    throw new RevisionConflictError(
      'Library was modified in another tab or restore. Please refresh and retry.',
    );
  }
  const nextLibraryRevision = options?.bumpLibraryRevision
    ? meta.libraryRevision + 1
    : meta.libraryRevision;
  await database.meta.put({
    ...meta,
    libraryRevision: nextLibraryRevision,
    changesSinceLastBackup: meta.changesSinceLastBackup + 1,
  });
  return meta.installationGeneration;
}

// --- Academic Years ---

export async function createAcademicYear(
  name: string,
  database: StudyOSDatabase = db,
): Promise<AcademicYear> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Academic year name is required.');
  await ensureInitialized(database);
  const year = await database.transaction('rw', database.academicYears, database.meta, async () => {
    const existing = await database.academicYears.filter((y) => y.deletedAt === null).toArray();
    const maxOrder = existing.reduce((max, y) => Math.max(max, y.order), -1);
    const now = new Date().toISOString();
    const record: AcademicYear = {
      id: createId(),
      name: trimmed,
      order: maxOrder + 1,
      isArchived: false,
      revision: 1,
      updatedAt: now,
      deletedAt: null,
    };
    await database.academicYears.add(record);
    await bumpChangeCounter(database, { bumpLibraryRevision: true });
    return record;
  });
  broadcastTabEvent('data-mutated');
  return year;
}

export async function updateAcademicYear(
  id: string,
  patch: Partial<Pick<AcademicYear, 'name' | 'isArchived' | 'order'>>,
  database: StudyOSDatabase = db,
): Promise<AcademicYear> {
  const updated = await database.transaction('rw', database.academicYears, database.meta, async () => {
    const existing = await database.academicYears.get(id);
    if (!existing || existing.deletedAt !== null) throw new Error('Academic year not found.');
    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (!nextName) throw new Error('Academic year name cannot be empty.');
    const next: AcademicYear = {
      ...existing,
      ...patch,
      name: nextName,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    await database.academicYears.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function reorderAcademicYear(
  id: string,
  direction: 'up' | 'down',
  database: StudyOSDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.academicYears, database.meta, async () => {
    const years = (await database.academicYears.filter((y) => y.deletedAt === null).toArray()).sort(
      (a, b) => a.order - b.order,
    );
    const idx = years.findIndex((y) => y.id === id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= years.length) return;
    const current = years[idx]!;
    const neighbor = years[swapIdx]!;
    const now = new Date().toISOString();
    await database.academicYears.bulkPut([
      { ...current, order: neighbor.order, revision: current.revision + 1, updatedAt: now },
      { ...neighbor, order: current.order, revision: neighbor.revision + 1, updatedAt: now },
    ]);
    await bumpChangeCounter(database);
  });
  broadcastTabEvent('data-mutated');
}

// --- Semesters ---

export async function createSemester(
  input: { academicYearId: string; name: string; kind: SemesterKind; setActive?: boolean },
  database: StudyOSDatabase = db,
): Promise<Semester> {
  const trimmed = input.name.trim();
  if (!trimmed) throw new Error('Semester name is required.');
  await ensureInitialized(database);
  const semester = await database.transaction(
    'rw',
    database.academicYears,
    database.semesters,
    database.meta,
    async () => {
      const year = await database.academicYears.get(input.academicYearId);
      if (!year || year.deletedAt !== null) throw new Error('Target academic year not found.');
      const siblings = await database.semesters
        .where('academicYearId')
        .equals(input.academicYearId)
        .filter((s) => s.deletedAt === null)
        .toArray();
      const maxOrder = siblings.reduce((max, s) => Math.max(max, s.order), -1);
      const now = new Date().toISOString();
      const record: Semester = {
        id: createId(),
        academicYearId: input.academicYearId,
        name: trimmed,
        kind: input.kind,
        order: maxOrder + 1,
        isArchived: false,
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      };
      await database.semesters.add(record);
      const meta = await database.meta.get('singleton');
      if (meta && (input.setActive || !meta.activeSemesterId)) {
        await database.meta.put({
          ...meta,
          activeSemesterId: record.id,
          libraryRevision: meta.libraryRevision + 1,
          changesSinceLastBackup: meta.changesSinceLastBackup + 1,
        });
      } else {
        await bumpChangeCounter(database, { bumpLibraryRevision: true });
      }
      return record;
    },
  );
  broadcastTabEvent('data-mutated');
  return semester;
}

export async function updateSemester(
  id: string,
  patch: Partial<Pick<Semester, 'name' | 'kind' | 'isArchived' | 'order'>>,
  database: StudyOSDatabase = db,
): Promise<Semester> {
  const updated = await database.transaction('rw', database.semesters, database.meta, async () => {
    const existing = await database.semesters.get(id);
    if (!existing || existing.deletedAt !== null) throw new Error('Semester not found.');
    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (!nextName) throw new Error('Semester name cannot be empty.');
    const next: Semester = {
      ...existing,
      ...patch,
      name: nextName,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    await database.semesters.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function reorderSemester(
  id: string,
  direction: 'up' | 'down',
  database: StudyOSDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.semesters, database.meta, async () => {
    const target = await database.semesters.get(id);
    if (!target || target.deletedAt !== null) return;
    const siblings = (
      await database.semesters
        .where('academicYearId')
        .equals(target.academicYearId)
        .filter((s) => s.deletedAt === null)
        .toArray()
    ).sort((a, b) => a.order - b.order);
    const idx = siblings.findIndex((s) => s.id === id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
    const current = siblings[idx]!;
    const neighbor = siblings[swapIdx]!;
    const now = new Date().toISOString();
    await database.semesters.bulkPut([
      { ...current, order: neighbor.order, revision: current.revision + 1, updatedAt: now },
      { ...neighbor, order: current.order, revision: neighbor.revision + 1, updatedAt: now },
    ]);
    await bumpChangeCounter(database);
  });
  broadcastTabEvent('data-mutated');
}

export async function setActiveSemester(
  semesterId: string,
  database: StudyOSDatabase = db,
): Promise<void> {
  await ensureInitialized(database);
  await database.transaction('rw', database.semesters, database.meta, async () => {
    const sem = await database.semesters.get(semesterId);
    if (!sem || sem.deletedAt !== null) throw new Error('Semester not found.');
    const meta = await database.meta.get('singleton');
    if (meta) {
      await database.meta.put({ ...meta, activeSemesterId: semesterId });
    }
  });
  broadcastTabEvent('data-mutated');
}

// --- Courses ---

export interface CreateCourseManualInput {
  semesterId: string;
  title: string;
  titleHe?: string;
  code?: string; // Preserved verbatim as string (e.g., "0300141")
  lecturer?: string;
  credits?: number;
  colorToken?: CourseColorToken;
  moodleUrl?: string | null;
  prerequisitesText?: string[];
  expectedLibraryRevision?: number;
}

export function validateSafeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('URL must be a valid https:// address.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// URLs are permitted.');
  }
  return parsed.toString();
}

export async function createCourseManual(
  input: CreateCourseManualInput,
  database: StudyOSDatabase = db,
): Promise<CourseInstance> {
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) throw new Error('Course name is required.');
  const safeMoodle = validateSafeHttpsUrl(input.moodleUrl);
  const cleanCode = input.code && input.code.trim().length > 0 ? input.code.trim() : null;

  await ensureInitialized(database);
  const course = await database.transaction(
    'rw',
    database.semesters,
    database.courses,
    database.meta,
    async () => {
      const sem = await database.semesters.get(input.semesterId);
      if (!sem || sem.deletedAt !== null) throw new Error('Target semester not found.');
      const siblings = await database.courses
        .where('semesterId')
        .equals(input.semesterId)
        .filter((c) => c.deletedAt === null)
        .toArray();
      const maxOrder = siblings.reduce((max, c) => Math.max(max, c.order), -1);
      const now = new Date().toISOString();

      const record: CourseInstance = {
        id: createId(),
        semesterId: input.semesterId,
        externalId: null,
        code: cleanCode,
        title: trimmedTitle,
        titleHe: input.titleHe?.trim() || undefined,
        aliases: [],
        lecturer: input.lecturer?.trim() || undefined,
        credits:
          input.credits !== undefined && Number.isFinite(input.credits) && input.credits >= 0
            ? input.credits
            : undefined,
        colorToken: input.colorToken ?? 'steel',
        moodleUrl: safeMoodle,
        links: [],
        prerequisitesText: (input.prerequisitesText ?? []).map((p) => p.trim()).filter(Boolean),
        isDemo: false,
        isArchived: false,
        order: maxOrder + 1,
        courseRevision: 1,
        activeContentVersionId: createId(),
        localOverrides: [],
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      };

      await database.courses.add(record);
      await bumpChangeCounter(database, {
        bumpLibraryRevision: true,
        expectedLibraryRevision: input.expectedLibraryRevision,
      });
      return record;
    },
  );
  broadcastTabEvent('data-mutated');
  return course;
}

export async function updateCourseMetadata(
  courseId: string,
  patch: Partial<
    Pick<
      CourseInstance,
      | 'title'
      | 'titleHe'
      | 'code'
      | 'lecturer'
      | 'credits'
      | 'colorToken'
      | 'moodleUrl'
      | 'prerequisitesText'
      | 'isArchived'
    >
  >,
  expectedCourseRevision?: number,
  database: StudyOSDatabase = db,
): Promise<CourseInstance> {
  const safeMoodle =
    patch.moodleUrl !== undefined ? validateSafeHttpsUrl(patch.moodleUrl) : undefined;

  const updated = await database.transaction('rw', database.courses, database.meta, async () => {
    const existing = await database.courses.get(courseId);
    if (!existing || existing.deletedAt !== null) throw new Error('Course not found.');
    if (
      expectedCourseRevision !== undefined &&
      existing.courseRevision !== expectedCourseRevision
    ) {
      throw new RevisionConflictError(
        'Course was modified elsewhere. Refresh before saving changes.',
      );
    }
    const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
    if (!nextTitle) throw new Error('Course name cannot be empty.');
    const nextCode =
      patch.code !== undefined
        ? patch.code && patch.code.trim().length > 0
          ? patch.code.trim()
          : null
        : existing.code;

    const overrides = new Set(existing.localOverrides);
    for (const key of Object.keys(patch)) {
      if (key !== 'isArchived') overrides.add(key);
    }

    const next: CourseInstance = {
      ...existing,
      ...patch,
      title: nextTitle,
      code: nextCode,
      moodleUrl: safeMoodle !== undefined ? safeMoodle : existing.moodleUrl,
      localOverrides: [...overrides],
      courseRevision: existing.courseRevision + 1,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    await database.courses.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

/**
 * Moves a course instance between semesters while preserving ALL internal IDs,
 * modules, topics, progress, mastery, and exams intact.
 */
export async function moveCourseToSemester(
  courseId: string,
  targetSemesterId: string,
  database: StudyOSDatabase = db,
): Promise<CourseInstance> {
  const moved = await database.transaction(
    'rw',
    database.semesters,
    database.courses,
    database.meta,
    async () => {
      const targetSem = await database.semesters.get(targetSemesterId);
      if (!targetSem || targetSem.deletedAt !== null) {
        throw new Error('Target semester not found.');
      }
      const existing = await database.courses.get(courseId);
      if (!existing || existing.deletedAt !== null) throw new Error('Course not found.');
      const siblings = await database.courses
        .where('semesterId')
        .equals(targetSemesterId)
        .filter((c) => c.deletedAt === null)
        .toArray();
      const maxOrder = siblings.reduce((max, c) => Math.max(max, c.order), -1);
      const next: CourseInstance = {
        ...existing,
        semesterId: targetSemesterId,
        order: maxOrder + 1,
        courseRevision: existing.courseRevision + 1,
        revision: existing.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      await database.courses.put(next);
      await bumpChangeCounter(database, { bumpLibraryRevision: true });
      return next;
    },
  );
  broadcastTabEvent('data-mutated');
  return moved;
}

/**
 * Duplicates a course for an independent retake:
 * - Creates a new CourseInstance with fresh internal ID in the chosen semester
 * - Clones all active modules, topics, and assignments with fresh internal IDs
 * - Remaps parentTopicId, prerequisiteTopicIds, and alternativeToAssignmentId cleanly
 * - Generates fresh targetRevisionIds
 * - Resets exams, topicProgress, resourceProgress, revisionFlags, and bookmarks (zero transfer!)
 * - Leaves original course byte-for-byte untouched
 */
export async function duplicateCourseForRetake(
  sourceCourseId: string,
  targetSemesterId: string,
  newTitle?: string,
  database: StudyOSDatabase = db,
): Promise<CourseInstance> {
  const duplicated = await database.transaction(
    'rw',
    [
      database.semesters,
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.meta,
    ],
    async () => {
      const sourceCourse = await database.courses.get(sourceCourseId);
      if (!sourceCourse || sourceCourse.deletedAt !== null) {
        throw new Error('Source course not found.');
      }
      const targetSem = await database.semesters.get(targetSemesterId);
      if (!targetSem || targetSem.deletedAt !== null) {
        throw new Error('Target semester not found.');
      }

      const siblings = await database.courses
        .where('semesterId')
        .equals(targetSemesterId)
        .filter((c) => c.deletedAt === null)
        .toArray();
      const maxOrder = siblings.reduce((max, c) => Math.max(max, c.order), -1);
      const now = new Date().toISOString();
      const newCourseId = createId();

      const clonedCourse: CourseInstance = {
        ...sourceCourse,
        id: newCourseId,
        semesterId: targetSemesterId,
        title: newTitle?.trim() || sourceCourse.title,
        isDemo: false,
        isArchived: false,
        order: maxOrder + 1,
        courseRevision: 1,
        activeContentVersionId: createId(),
        localOverrides: [],
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      };

      const sourceModules = await database.modules
        .where('courseInstanceId')
        .equals(sourceCourseId)
        .filter((m) => !m.isArchived)
        .toArray();
      const sourceTopics = await database.topics
        .where('courseInstanceId')
        .equals(sourceCourseId)
        .filter((t) => !t.isArchived)
        .toArray();
      const sourceAssignments = await database.assignments
        .where('courseInstanceId')
        .equals(sourceCourseId)
        .filter((a) => !a.isArchived)
        .toArray();

      const moduleIdMap = new Map<string, string>();
      const topicIdMap = new Map<string, string>();
      const assignmentIdMap = new Map<string, string>();

      for (const m of sourceModules) moduleIdMap.set(m.id, createId());
      for (const t of sourceTopics) topicIdMap.set(t.id, createId());
      for (const a of sourceAssignments) assignmentIdMap.set(a.id, createId());

      const clonedModules: ModuleRecord[] = sourceModules.map((m) => ({
        ...m,
        id: moduleIdMap.get(m.id)!,
        courseInstanceId: newCourseId,
        localOverrides: [],
      }));

      const clonedTopics: TopicRecord[] = sourceTopics.map((t) => ({
        ...t,
        id: topicIdMap.get(t.id)!,
        courseInstanceId: newCourseId,
        moduleId: moduleIdMap.get(t.moduleId) ?? t.moduleId,
        parentTopicId: t.parentTopicId ? (topicIdMap.get(t.parentTopicId) ?? null) : null,
        prerequisiteTopicIds: t.prerequisiteTopicIds
          .map((pid) => topicIdMap.get(pid))
          .filter((mapped): mapped is string => Boolean(mapped)),
        localOverrides: [],
      }));

      const clonedAssignments: ResourceAssignment[] = sourceAssignments.map((a) => ({
        ...a,
        id: assignmentIdMap.get(a.id)!,
        courseInstanceId: newCourseId,
        moduleId: moduleIdMap.get(a.moduleId) ?? a.moduleId,
        topicId: topicIdMap.get(a.topicId) ?? a.topicId,
        alternativeToAssignmentId: a.alternativeToAssignmentId
          ? (assignmentIdMap.get(a.alternativeToAssignmentId) ?? null)
          : null,
        currentTarget: {
          ...a.currentTarget,
          targetRevisionId: createId(),
          createdAt: now,
          archivedAt: null,
        },
        archivedTargets: [],
        localOverrides: [],
      }));

      await database.courses.add(clonedCourse);
      if (clonedModules.length > 0) await database.modules.bulkAdd(clonedModules);
      if (clonedTopics.length > 0) await database.topics.bulkAdd(clonedTopics);
      if (clonedAssignments.length > 0) await database.assignments.bulkAdd(clonedAssignments);

      await bumpChangeCounter(database, { bumpLibraryRevision: true });
      return clonedCourse;
    },
  );
  broadcastTabEvent('data-mutated');
  return duplicated;
}

export async function softDeleteCourse(
  courseId: string,
  database: StudyOSDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.courses, database.meta, async () => {
    const existing = await database.courses.get(courseId);
    if (!existing || existing.deletedAt !== null) return;
    const now = new Date().toISOString();
    await database.courses.put({
      ...existing,
      deletedAt: now,
      revision: existing.revision + 1,
      updatedAt: now,
    });
    await bumpChangeCounter(database, { bumpLibraryRevision: true });
  });
  broadcastTabEvent('data-mutated');
}

// --- Manual Module, Topic & Resource Creation + Independent Mastery/Practice ---

export async function createManualModule(
  courseInstanceId: string,
  title: string,
  titleHe?: string,
  database: StudyOSDatabase = db,
): Promise<ModuleRecord> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('Module title is required.');
  const mod = await database.transaction('rw', database.modules, database.courses, database.meta, async () => {
    const course = await database.courses.get(courseInstanceId);
    if (!course || course.deletedAt !== null) throw new Error('Course not found.');
    const siblings = await database.modules
      .where('courseInstanceId')
      .equals(courseInstanceId)
      .toArray();
    const maxOrder = siblings.reduce((m, s) => Math.max(m, s.syllabusOrder), -1);
    const id = createId();
    const record: ModuleRecord = {
      id,
      courseInstanceId,
      externalId: `manual-mod-${id.slice(0, 8)}`,
      title: trimmed,
      titleHe: titleHe?.trim() || undefined,
      aliases: [],
      weeks: [],
      objectives: [],
      syllabusOrder: maxOrder + 1,
      origin: 'manual',
      isArchived: false,
      localOverrides: [],
    };
    await database.modules.add(record);
    await database.courses.put({
      ...course,
      courseRevision: course.courseRevision + 1,
      revision: course.revision + 1,
      updatedAt: new Date().toISOString(),
    });
    await bumpChangeCounter(database);
    return record;
  });
  broadcastTabEvent('data-mutated');
  return mod;
}

export async function createManualTopic(
  input: {
    courseInstanceId: string;
    moduleId: string;
    title: string;
    titleHe?: string;
    aliases?: string[];
  },
  database: StudyOSDatabase = db,
): Promise<TopicRecord> {
  const trimmed = input.title.trim();
  if (!trimmed) throw new Error('Topic title is required.');
  const topic = await database.transaction('rw', database.topics, database.courses, database.meta, async () => {
    const course = await database.courses.get(input.courseInstanceId);
    if (!course || course.deletedAt !== null) throw new Error('Course not found.');
    const siblings = await database.topics.where('moduleId').equals(input.moduleId).toArray();
    const maxOrder = siblings.reduce((m, s) => Math.max(m, s.syllabusOrder), -1);
    const id = createId();
    const record: TopicRecord = {
      id,
      courseInstanceId: input.courseInstanceId,
      moduleId: input.moduleId,
      parentTopicId: null,
      externalId: `manual-topic-${id.slice(0, 8)}`,
      title: trimmed,
      titleHe: input.titleHe?.trim() || undefined,
      aliases: (input.aliases ?? []).map((a) => a.trim()).filter(Boolean),
      weeks: [],
      objectives: [],
      prerequisiteTopicIds: [],
      syllabusOrder: maxOrder + 1,
      origin: 'manual',
      isArchived: false,
      localOverrides: [],
    };
    await database.topics.add(record);
    await database.courses.put({
      ...course,
      courseRevision: course.courseRevision + 1,
      revision: course.revision + 1,
      updatedAt: new Date().toISOString(),
    });
    await bumpChangeCounter(database);
    return record;
  });
  broadcastTabEvent('data-mutated');
  return topic;
}

export async function createManualResource(
  input: {
    courseInstanceId: string;
    moduleId: string;
    topicId: string;
    title: string;
    kind: ResourceKind;
    priority: ResourcePriority;
    url?: string | null;
    lecturer?: string;
  },
  database: StudyOSDatabase = db,
): Promise<ResourceAssignment> {
  const trimmed = input.title.trim();
  if (!trimmed) throw new Error('Resource title is required.');
  const rawUrl = input.url?.trim() || null;
  const normalized = rawUrl ? normalizeResourceUrl(rawUrl, null, input.kind) : null;
  if (normalized?.error) {
    throw new Error(normalized.error);
  }
  const safeUrl = normalized?.url ?? null;
  const now = new Date().toISOString();
  const assignment = await database.transaction(
    'rw',
    database.assignments,
    database.courses,
    database.meta,
    async () => {
      const course = await database.courses.get(input.courseInstanceId);
      if (!course || course.deletedAt !== null) throw new Error('Course not found.');
      const siblings = await database.assignments.where('topicId').equals(input.topicId).toArray();
      const maxOrder = siblings.reduce((m, s) => Math.max(m, s.syllabusOrder), -1);
      const id = createId();
      const isVideoKind =
        input.kind !== 'textbook' && input.kind !== 'pdf' && input.kind !== 'website';
      const record: ResourceAssignment = {
        id,
        courseInstanceId: input.courseInstanceId,
        moduleId: input.moduleId,
        topicId: input.topicId,
        externalId: `manual-res-${id.slice(0, 8)}`,
        title: trimmed,
        aliases: [],
        weeks: [],
        objectives: [],
        kind: input.kind,
        priority: input.priority,
        alternativeToAssignmentId: null,
        lecturer: input.lecturer?.trim() || undefined,
        syllabusOrder: maxOrder + 1,
        currentTarget: {
          targetRevisionId: createId(),
          assetId: null,
          url: safeUrl,
          youtubeVideoId: normalized?.youtubeVideoId ?? null,
          durationSeconds: null,
          startSeconds: null,
          endSeconds: null,
          launchOffsetSeconds: normalized?.launchOffsetSeconds ?? null,
          chapters: [],
          verification: safeUrl ? 'source_checked' : isVideoKind ? 'needs_link' : 'unknown',
          createdAt: now,
          archivedAt: null,
        },
        archivedTargets: [],
        origin: 'manual',
        isArchived: false,
        localOverrides: [],
      };
      await database.assignments.add(record);
      await database.courses.put({
        ...course,
        courseRevision: course.courseRevision + 1,
        revision: course.revision + 1,
        updatedAt: now,
      });
      await bumpChangeCounter(database);
      return record;
    },
  );
  broadcastTabEvent('data-mutated');
  return assignment;
}

export async function repairAssignmentLink(
  assignmentId: string,
  rawUrl: string,
  database: StudyOSDatabase = db,
): Promise<ResourceAssignment> {
  const trimmedUrl = rawUrl.trim();
  if (!trimmedUrl) throw new Error('Please paste a valid https:// or YouTube URL.');
  const updated = await database.transaction(
    'rw',
    database.assignments,
    database.courses,
    database.meta,
    async () => {
      const existing = await database.assignments.get(assignmentId);
      if (!existing || existing.isArchived) throw new Error('Resource not found.');
      const normalized = normalizeResourceUrl(trimmedUrl, null, existing.kind);
      if (normalized.error || !normalized.url) {
        throw new Error(normalized.error ?? 'Invalid URL.');
      }
      const now = new Date().toISOString();
      const next: ResourceAssignment = {
        ...existing,
        currentTarget: {
          ...existing.currentTarget,
          url: normalized.url,
          youtubeVideoId: normalized.youtubeVideoId,
          launchOffsetSeconds: normalized.launchOffsetSeconds,
          verification: 'source_checked',
        },
        localOverrides: Array.from(new Set([...existing.localOverrides, 'currentTarget.url'])),
      };
      await database.assignments.put(next);
      const course = await database.courses.get(existing.courseInstanceId);
      if (course) {
        await database.courses.put({
          ...course,
          courseRevision: course.courseRevision + 1,
          revision: course.revision + 1,
          updatedAt: now,
        });
      }
      await bumpChangeCounter(database);
      return next;
    },
  );
  broadcastTabEvent('data-mutated');
  return updated;
}

export interface BulkAddResourcesResult {
  created: ResourceAssignment[];
  errors: string[];
}

export async function bulkAddResourcesToTopic(
  input: {
    courseInstanceId: string;
    moduleId: string;
    topicId: string;
    rawLines: string;
    kind: ResourceKind;
    priority: ResourcePriority;
  },
  database: StudyOSDatabase = db,
): Promise<BulkAddResourcesResult> {
  const lines = input.rawLines
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('Paste at least one URL (one per line, optionally "Title | URL").');
  }

  const parsedEntries: Array<{ title: string; url: string; youtubeVideoId: string | null; launchOffsetSeconds: number | null }> = [];
  const errors: string[] = [];

  lines.forEach((line, idx) => {
    let title = '';
    let urlCandidate = line;
    const pipeIdx = line.indexOf('|');
    if (pipeIdx > 0) {
      title = line.slice(0, pipeIdx).trim();
      urlCandidate = line.slice(pipeIdx + 1).trim();
    }
    const normalized = normalizeResourceUrl(urlCandidate, null, input.kind);
    if (normalized.error || !normalized.url) {
      errors.push(`Line ${idx + 1}: ${normalized.error ?? 'Invalid URL'}`);
      return;
    }
    const derivedTitle =
      title ||
      (normalized.youtubeVideoId
        ? `YouTube Video (${normalized.youtubeVideoId})`
        : new URL(normalized.url).hostname.replace(/^www\./, ''));
    parsedEntries.push({
      title: derivedTitle,
      url: normalized.url,
      youtubeVideoId: normalized.youtubeVideoId,
      launchOffsetSeconds: normalized.launchOffsetSeconds,
    });
  });

  if (parsedEntries.length === 0) {
    return { created: [], errors };
  }

  const created = await database.transaction(
    'rw',
    database.assignments,
    database.courses,
    database.meta,
    async () => {
      const course = await database.courses.get(input.courseInstanceId);
      if (!course || course.deletedAt !== null) throw new Error('Course not found.');
      const siblings = await database.assignments.where('topicId').equals(input.topicId).toArray();
      let nextOrder = siblings.reduce((m, s) => Math.max(m, s.syllabusOrder), -1) + 1;
      const now = new Date().toISOString();

      const records: ResourceAssignment[] = parsedEntries.map((entry) => {
        const id = createId();
        const rec: ResourceAssignment = {
          id,
          courseInstanceId: input.courseInstanceId,
          moduleId: input.moduleId,
          topicId: input.topicId,
          externalId: `bulk-res-${id.slice(0, 8)}`,
          title: entry.title,
          aliases: [],
          weeks: [],
          objectives: [],
          kind: input.kind,
          priority: input.priority,
          alternativeToAssignmentId: null,
          syllabusOrder: nextOrder,
          currentTarget: {
            targetRevisionId: createId(),
            assetId: null,
            url: entry.url,
            youtubeVideoId: entry.youtubeVideoId,
            durationSeconds: null,
            startSeconds: null,
            endSeconds: null,
            launchOffsetSeconds: entry.launchOffsetSeconds,
            chapters: [],
            verification: 'source_checked',
            createdAt: now,
            archivedAt: null,
          },
          archivedTargets: [],
          origin: 'manual',
          isArchived: false,
          localOverrides: [],
        };
        nextOrder += 1;
        return rec;
      });

      await database.assignments.bulkAdd(records);
      await database.courses.put({
        ...course,
        courseRevision: course.courseRevision + 1,
        revision: course.revision + 1,
        updatedAt: now,
      });
      await bumpChangeCounter(database);
      return records;
    },
  );

  broadcastTabEvent('data-mutated');
  return { created, errors };
}

/**
 * Updates independent Topic Mastery (0-4) and/or Practice (0-3).
 * Never coupled to video watching. Deduplicates daily activity events by (localDate, topicId, eventType).
 */
export async function updateTopicProgress(
  courseInstanceId: string,
  topicId: string,
  patch: { masteryLevel?: MasteryLevel; practiceLevel?: PracticeLevel; markReviewed?: boolean },
  database: StudyOSDatabase = db,
): Promise<TopicProgress> {
  const updated = await database.transaction(
    'rw',
    database.topicProgress,
    database.studyActivity,
    database.syncedPrefs,
    database.meta,
    async () => {
      const id = `${courseInstanceId}::${topicId}`;
      const existing = await database.topicProgress.get(id);
      const prefs = await database.syncedPrefs.get('singleton');
      const tz = prefs?.timezone ?? DEFAULT_ISRAEL_TIMEZONE;
      const nowDate = new Date();
      const now = nowDate.toISOString();
      const localDate = getTodayInTimeZone(nowDate, tz);

      const prevMastery: MasteryLevel = existing?.masteryLevel ?? 0;
      const prevPractice: PracticeLevel = existing?.practiceLevel ?? 0;
      const nextMastery = patch.masteryLevel ?? prevMastery;
      const nextPractice = patch.practiceLevel ?? prevPractice;

      const next: TopicProgress = {
        id,
        courseInstanceId,
        topicId,
        masteryLevel: nextMastery,
        practiceLevel: nextPractice,
        firstStudiedAt:
          existing?.firstStudiedAt ?? (nextMastery > 0 || nextPractice > 0 ? now : null),
        lastStudiedAt: now,
        lastPracticedAt:
          patch.practiceLevel !== undefined && patch.practiceLevel !== prevPractice
            ? now
            : (existing?.lastPracticedAt ?? null),
        lastReviewedAt: patch.markReviewed ? now : (existing?.lastReviewedAt ?? null),
        masteryUpdatedAt:
          patch.masteryLevel !== undefined && patch.masteryLevel !== prevMastery
            ? now
            : (existing?.masteryUpdatedAt ?? null),
        substitutedPrimaryMap: existing?.substitutedPrimaryMap ?? {},
        revision: (existing?.revision ?? 0) + 1,
        updatedAt: now,
      };

      await database.topicProgress.put(next);

      if (patch.masteryLevel !== undefined && patch.masteryLevel !== prevMastery) {
        const eventType = patch.masteryLevel > prevMastery ? 'mastery_up' : 'mastery_changed';
        await database.studyActivity.put({
          id: `${localDate}::${topicId}::${eventType}`,
          localDate,
          eventType,
          courseInstanceId,
          entityId: topicId,
          fromValue: prevMastery,
          toValue: nextMastery,
          createdAt: now,
        });
      }
      if (patch.practiceLevel !== undefined && patch.practiceLevel !== prevPractice) {
        await database.studyActivity.put({
          id: `${localDate}::${topicId}::practice_updated`,
          localDate,
          eventType: 'practice_updated',
          courseInstanceId,
          entityId: topicId,
          fromValue: prevPractice,
          toValue: nextPractice,
          createdAt: now,
        });
      }

      await bumpChangeCounter(database);
      return next;
    },
  );
  broadcastTabEvent('data-mutated');
  return updated;
}

// --- Exams (Independent of Course Imports) ---

export interface CreateExamInput {
  courseInstanceId: string;
  type: ExamType;
  customLabel?: string;
  date: string; // YYYY-MM-DD
  time?: string | null; // Optional HH:mm
  moedBAttending?: boolean;
}

export async function createExam(
  input: CreateExamInput,
  database: StudyOSDatabase = db,
): Promise<ExamRecord> {
  if (!isValidCalendarDate(input.date)) {
    throw new Error('Exam date must be a valid YYYY-MM-DD calendar date.');
  }
  const cleanTime = input.time && input.time.trim().length > 0 ? input.time.trim() : null;
  if (!isValidOptionalTime(cleanTime)) {
    throw new Error('Exam time must be formatted as HH:MM (24-hour).');
  }
  await ensureInitialized(database);
  const exam = await database.transaction(
    'rw',
    database.courses,
    database.exams,
    database.meta,
    async () => {
      const course = await database.courses.get(input.courseInstanceId);
      if (!course || course.deletedAt !== null) throw new Error('Course not found.');
      const now = new Date().toISOString();
      const record: ExamRecord = {
        id: createId(),
        courseInstanceId: input.courseInstanceId,
        type: input.type,
        customLabel: input.type === 'custom' ? input.customLabel?.trim() || 'Exam' : undefined,
        date: input.date,
        time: cleanTime,
        moedBAttending: input.type === 'moed_b' ? Boolean(input.moedBAttending) : false,
        isCompleted: false,
        completedAt: null,
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      };
      await database.exams.add(record);
      await bumpChangeCounter(database);
      return record;
    },
  );
  broadcastTabEvent('data-mutated');
  return exam;
}

export async function updateExam(
  examId: string,
  patch: Partial<
    Pick<ExamRecord, 'type' | 'customLabel' | 'date' | 'time' | 'moedBAttending' | 'isCompleted'>
  >,
  database: StudyOSDatabase = db,
): Promise<ExamRecord> {
  if (patch.date !== undefined && !isValidCalendarDate(patch.date)) {
    throw new Error('Exam date must be a valid YYYY-MM-DD calendar date.');
  }
  if (patch.time !== undefined && !isValidOptionalTime(patch.time)) {
    throw new Error('Exam time must be formatted as HH:MM.');
  }
  const updated = await database.transaction('rw', database.exams, database.meta, async () => {
    const existing = await database.exams.get(examId);
    if (!existing || existing.deletedAt !== null) throw new Error('Exam not found.');
    const now = new Date().toISOString();
    const nextCompleted = patch.isCompleted ?? existing.isCompleted;
    const next: ExamRecord = {
      ...existing,
      ...patch,
      time: patch.time === '' ? null : (patch.time ?? existing.time),
      completedAt: nextCompleted ? (existing.completedAt ?? now) : null,
      revision: existing.revision + 1,
      updatedAt: now,
    };
    await database.exams.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function deleteExam(examId: string, database: StudyOSDatabase = db): Promise<void> {
  await database.transaction('rw', database.exams, database.meta, async () => {
    const existing = await database.exams.get(examId);
    if (!existing || existing.deletedAt !== null) return;
    const now = new Date().toISOString();
    await database.exams.put({
      ...existing,
      deletedAt: now,
      revision: existing.revision + 1,
      updatedAt: now,
    });
    await bumpChangeCounter(database);
  });
  broadcastTabEvent('data-mutated');
}

// --- Preferences ---

export async function updateSyncedPreferences(
  patch: Partial<Omit<SyncedPreferences, 'id' | 'revision' | 'updatedAt'>>,
  database: StudyOSDatabase = db,
): Promise<SyncedPreferences> {
  await ensureInitialized(database);
  const updated = await database.transaction('rw', database.syncedPrefs, async () => {
    const existing = (await database.syncedPrefs.get('singleton'))!;
    const next: SyncedPreferences = {
      ...existing,
      ...patch,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    await database.syncedPrefs.put(next);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function updateDevicePreferences(
  patch: Partial<Omit<DeviceLocalPreferences, 'id'>>,
  database: StudyOSDatabase = db,
): Promise<DeviceLocalPreferences> {
  await ensureInitialized(database);
  return database.transaction('rw', database.devicePrefs, async () => {
    const existing = (await database.devicePrefs.get('singleton'))!;
    const next: DeviceLocalPreferences = { ...existing, ...patch };
    await database.devicePrefs.put(next);
    return next;
  });
}

// --- Explicit Opt-In SCE Year 1 Sample Structure (Never Auto-Seeded!) ---

export async function loadSceYear1Sample(database: StudyOSDatabase = db): Promise<void> {
  await ensureInitialized(database);
  await database.transaction(
    'rw',
    [
      database.meta,
      database.academicYears,
      database.semesters,
      database.courses,
      database.modules,
      database.topics,
      database.exams,
    ],
    async () => {
      const existingDemo = await database.courses
        .filter((c) => c.isDemo && c.deletedAt === null)
        .count();
      if (existingDemo > 0) return;

      const now = new Date().toISOString();
      const yearId = createId();
      const semAId = createId();
      const semBId = createId();

      const existingYears = await database.academicYears
        .filter((y) => y.deletedAt === null)
        .toArray();
      const nextYearOrder = existingYears.reduce((m, y) => Math.max(m, y.order), -1) + 1;

      await database.academicYears.add({
        id: yearId,
        name: 'Year 1',
        order: nextYearOrder,
        isArchived: false,
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      });

      await database.semesters.bulkAdd([
        {
          id: semAId,
          academicYearId: yearId,
          name: 'Semester A',
          kind: 'semester_a',
          order: 0,
          isArchived: false,
          revision: 1,
          updatedAt: now,
          deletedAt: null,
        },
        {
          id: semBId,
          academicYearId: yearId,
          name: 'Semester B',
          kind: 'semester_b',
          order: 1,
          isArchived: false,
          revision: 1,
          updatedAt: now,
          deletedAt: null,
        },
      ]);

      const sampleCourses: Array<{
        code: string;
        title: string;
        titleHe: string;
        credits: number;
        colorToken: CourseColorToken;
        moedA: string;
        moedB: string;
        modules: Array<{
          title: string;
          titleHe: string;
          topics: Array<{ title: string; titleHe: string; aliases: string[] }>;
        }>;
      }> = [
        {
          code: '2003301',
          title: 'Linear Algebra',
          titleHe: 'אלגברה לינארית',
          credits: 4.5,
          colorToken: 'steel',
          moedA: '2027-01-31',
          moedB: '2027-02-14',
          modules: [
            {
              title: 'Vector Spaces (Sample)',
              titleHe: 'מרחבים וקטוריים (דוגמה)',
              topics: [
                { title: 'Span & Linear Combinations', titleHe: 'נפרש וצירופים לינאריים', aliases: ['נפרש', 'פרישה'] },
                { title: 'Linear Independence', titleHe: 'אי-תלות לינארית', aliases: ['בת״ל', 'בת"ל', 'ת״ל'] },
              ],
            },
            {
              title: 'Eigenvalues & Diagonalization (Sample)',
              titleHe: 'ערכים עצמיים ולכסון (דוגמה)',
              topics: [
                { title: 'Diagonalization', titleHe: 'לכסון מטריצות', aliases: ['ערכים עצמיים', 'ע״ע'] },
              ],
            },
          ],
        },
        {
          code: '0300141',
          title: 'Calculus 1A',
          titleHe: 'חדו״א 1 א',
          credits: 5,
          colorToken: 'teal',
          moedA: '2027-01-20',
          moedB: '2027-02-08',
          modules: [
            {
              title: 'Limits & Continuity (Sample)',
              titleHe: 'גבולות ורציפות (דוגמה)',
              topics: [
                { title: 'Limits of Sequences & Functions', titleHe: 'גבולות של סדרות ופונקציות', aliases: ['גבול', 'חדו"א'] },
                { title: 'Definite & Indefinite Integration', titleHe: 'אינטגרלים מסוימים ולא מסוימים', aliases: ['אינטגרל'] },
              ],
            },
          ],
        },
        {
          code: '0400011',
          title: 'Introduction to Physics 2',
          titleHe: 'מבוא לפיסיקה 2-ה',
          credits: 4,
          colorToken: 'indigo',
          moedA: '2027-01-13',
          moedB: '2027-02-19',
          modules: [
            {
              title: 'Electric Circuits (Sample)',
              titleHe: 'מעגלים חשמליים (דוגמה)',
              topics: [
                { title: 'DC Circuits & Ohm’s Law', titleHe: 'מעגלי זרם ישר וחוק אוהם', aliases: ['מעגלי DC', 'קבל'] },
                { title: 'Kirchhoff’s Laws', titleHe: 'חוקי קירכהוף', aliases: ['קירכהוף', 'KVL', 'KCL'] },
              ],
            },
          ],
        },
      ];

      for (let cIdx = 0; cIdx < sampleCourses.length; cIdx++) {
        const sc = sampleCourses[cIdx]!;
        const courseId = createId();
        await database.courses.add({
          id: courseId,
          semesterId: semAId,
          externalId: `sample-${sc.code}`,
          code: sc.code,
          title: sc.title,
          titleHe: sc.titleHe,
          aliases: [],
          credits: sc.credits,
          colorToken: sc.colorToken,
          moodleUrl: null,
          links: [],
          prerequisitesText: [],
          isDemo: true,
          isArchived: false,
          order: cIdx,
          courseRevision: 1,
          activeContentVersionId: createId(),
          localOverrides: [],
          revision: 1,
          updatedAt: now,
          deletedAt: null,
        });

        await database.exams.bulkAdd([
          {
            id: createId(),
            courseInstanceId: courseId,
            type: 'moed_a',
            date: sc.moedA,
            time: null,
            moedBAttending: false,
            isCompleted: false,
            completedAt: null,
            revision: 1,
            updatedAt: now,
            deletedAt: null,
          },
          {
            id: createId(),
            courseInstanceId: courseId,
            type: 'moed_b',
            date: sc.moedB,
            time: null,
            moedBAttending: false,
            isCompleted: false,
            completedAt: null,
            revision: 1,
            updatedAt: now,
            deletedAt: null,
          },
        ]);

        for (let mIdx = 0; mIdx < sc.modules.length; mIdx++) {
          const sm = sc.modules[mIdx]!;
          const moduleId = createId();
          await database.modules.add({
            id: moduleId,
            courseInstanceId: courseId,
            externalId: `sample-mod-${sc.code}-${mIdx}`,
            title: sm.title,
            titleHe: sm.titleHe,
            aliases: [],
            weeks: [],
            objectives: [],
            syllabusOrder: mIdx,
            origin: 'manual',
            isArchived: false,
            localOverrides: [],
          });

          for (let tIdx = 0; tIdx < sm.topics.length; tIdx++) {
            const st = sm.topics[tIdx]!;
            await database.topics.add({
              id: createId(),
              courseInstanceId: courseId,
              moduleId,
              parentTopicId: null,
              externalId: `sample-topic-${sc.code}-${mIdx}-${tIdx}`,
              title: st.title,
              titleHe: st.titleHe,
              aliases: st.aliases,
              weeks: [],
              objectives: [],
              prerequisiteTopicIds: [],
              syllabusOrder: tIdx,
              origin: 'manual',
              isArchived: false,
              localOverrides: [],
            });
          }
        }
      }

      const meta = (await database.meta.get('singleton'))!;
      await database.meta.put({
        ...meta,
        activeSemesterId: meta.activeSemesterId ?? semAId,
        demoDismissed: false,
        libraryRevision: meta.libraryRevision + 1,
        changesSinceLastBackup: meta.changesSinceLastBackup + 1,
      });
    },
  );
  broadcastTabEvent('data-mutated');
}

/**
 * Removes ONLY `isDemo: true` courses and their child records, leaving all real user/imported
 * courses completely untouched. Persists `demoDismissed: true`.
 */
export async function clearDemoData(database: StudyOSDatabase = db): Promise<number> {
  const removedCount = await database.transaction(
    'rw',
    [
      database.meta,
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.exams,
      database.topicProgress,
      database.resourceProgress,
      database.revisionFlags,
      database.bookmarks,
      database.mistakes,
    ],
    async () => {
      const demoCourses = await database.courses.filter((c) => c.isDemo).toArray();
      const demoIds = demoCourses.map((c) => c.id);
      if (demoIds.length > 0) {
        await database.courses.bulkDelete(demoIds);
        for (const cid of demoIds) {
          await database.modules.where('courseInstanceId').equals(cid).delete();
          await database.topics.where('courseInstanceId').equals(cid).delete();
          await database.assignments.where('courseInstanceId').equals(cid).delete();
          await database.exams.where('courseInstanceId').equals(cid).delete();
          await database.topicProgress.where('courseInstanceId').equals(cid).delete();
          await database.resourceProgress.where('courseInstanceId').equals(cid).delete();
          await database.revisionFlags.where('courseInstanceId').equals(cid).delete();
          await database.bookmarks.where('courseInstanceId').equals(cid).delete();
          await database.mistakes.where('courseInstanceId').equals(cid).delete();
        }
      }
      const meta = await database.meta.get('singleton');
      if (meta) {
        await database.meta.put({
          ...meta,
          demoDismissed: true,
          libraryRevision: meta.libraryRevision + 1,
        });
      }
      return demoIds.length;
    },
  );
  broadcastTabEvent('data-mutated');
  return removedCount;
}

// --- Topic Metadata (Coverage, Difficulty, Exam Importance — Independent of Mastery) ---

export async function updateTopicMetadata(
  topicId: string,
  patch: {
    coverageStatus?: TopicCoverageStatus | null;
    difficulty?: TopicDifficulty | null;
    examImportance?: ExamImportance | null;
  },
  database: StudyOSDatabase = db,
): Promise<TopicRecord> {
  const updated = await database.transaction('rw', database.topics, database.meta, async () => {
    const existing = await database.topics.get(topicId);
    if (!existing) throw new Error('Topic not found.');
    const next: TopicRecord = {
      ...existing,
      ...(patch.coverageStatus !== undefined ? { coverageStatus: patch.coverageStatus } : {}),
      ...(patch.difficulty !== undefined ? { difficulty: patch.difficulty } : {}),
      ...(patch.examImportance !== undefined ? { examImportance: patch.examImportance } : {}),
    };
    await database.topics.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

// --- Manual Resource Completion (Decoupled from Topic Mastery & Practice) ---

export async function setResourceManualOverride(
  courseInstanceId: string,
  assignmentId: string,
  targetRevisionId: string,
  manualOverride: ManualCompletionOverride,
  database: StudyOSDatabase = db,
): Promise<ResourceProgress> {
  const updated = await database.transaction(
    'rw',
    database.resourceProgress,
    database.meta,
    async () => {
      const id = `${assignmentId}::${targetRevisionId}`;
      const existing = await database.resourceProgress.get(id);
      const now = new Date().toISOString();
      const next: ResourceProgress = {
        id,
        courseInstanceId,
        assignmentId,
        targetRevisionId,
        resetGeneration: existing?.resetGeneration ?? 0,
        watchedIntervals: existing?.watchedIntervals ?? [],
        resumeSeconds: existing?.resumeSeconds ?? 0,
        manualOverride,
        lastWatchedAt: existing?.lastWatchedAt ?? null,
        revision: (existing?.revision ?? 0) + 1,
        updatedAt: now,
      };
      await database.resourceProgress.put(next);
      await bumpChangeCounter(database);
      return next;
    },
  );
  broadcastTabEvent('data-mutated');
  return updated;
}

// --- Revision Flags & Bookmarks ---

export async function toggleTopicRevisionFlag(
  courseInstanceId: string,
  topicId: string,
  label?: string,
  database: StudyOSDatabase = db,
): Promise<RevisionFlag | null> {
  const result = await database.transaction('rw', database.revisionFlags, database.meta, async () => {
    const existing = await database.revisionFlags
      .where('targetId')
      .equals(topicId)
      .filter((f) => f.deletedAt === null && f.targetKind === 'topic' && !f.isReviewed)
      .first();
    const now = new Date().toISOString();
    if (existing) {
      await database.revisionFlags.put({
        ...existing,
        isReviewed: true,
        reviewedAt: now,
        revision: existing.revision + 1,
        updatedAt: now,
      });
      await bumpChangeCounter(database);
      return null;
    }
    const created: RevisionFlag = {
      id: createId(),
      courseInstanceId,
      targetKind: 'topic',
      targetId: topicId,
      targetRevisionId: null,
      timestampSeconds: null,
      label: label?.trim().slice(0, 140) || null,
      isReviewed: false,
      reviewedAt: null,
      createdAt: now,
      revision: 1,
      updatedAt: now,
      deletedAt: null,
    };
    await database.revisionFlags.add(created);
    await bumpChangeCounter(database);
    return created;
  });
  broadcastTabEvent('data-mutated');
  return result;
}

export async function createBookmark(
  input: {
    courseInstanceId: string;
    targetKind: 'topic' | 'assignment' | 'timestamp';
    targetId: string;
    targetRevisionId?: string | null;
    timestampSeconds?: number | null;
    label?: string | null;
  },
  database: StudyOSDatabase = db,
): Promise<BookmarkRecord> {
  const created = await database.transaction('rw', database.bookmarks, database.meta, async () => {
    const now = new Date().toISOString();
    const record: BookmarkRecord = {
      id: createId(),
      courseInstanceId: input.courseInstanceId,
      targetKind: input.targetKind,
      targetId: input.targetId,
      targetRevisionId: input.targetRevisionId ?? null,
      timestampSeconds:
        typeof input.timestampSeconds === 'number' && input.timestampSeconds >= 0
          ? Math.floor(input.timestampSeconds)
          : null,
      label: input.label?.trim().slice(0, 140) || null,
      createdAt: now,
      revision: 1,
      updatedAt: now,
      deletedAt: null,
    };
    await database.bookmarks.add(record);
    await bumpChangeCounter(database);
    return record;
  });
  broadcastTabEvent('data-mutated');
  return created;
}

export async function deleteBookmark(
  bookmarkId: string,
  database: StudyOSDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.bookmarks, database.meta, async () => {
    const existing = await database.bookmarks.get(bookmarkId);
    if (!existing || existing.deletedAt !== null) return;
    const now = new Date().toISOString();
    await database.bookmarks.put({
      ...existing,
      deletedAt: now,
      revision: existing.revision + 1,
      updatedAt: now,
    });
    await bumpChangeCounter(database);
  });
  broadcastTabEvent('data-mutated');
}

// --- Non-Destructive Exam Syllabus Scoping (Exam Focus Mode) ---

export async function updateExamSyllabusScope(
  examId: string,
  scope: {
    includedModuleIds?: string[] | null;
    excludedTopicIds?: string[];
  },
  database: StudyOSDatabase = db,
): Promise<ExamRecord> {
  const updated = await database.transaction('rw', database.exams, database.meta, async () => {
    const existing = await database.exams.get(examId);
    if (!existing || existing.deletedAt !== null) throw new Error('Exam not found.');
    const now = new Date().toISOString();
    const next: ExamRecord = {
      ...existing,
      ...(scope.includedModuleIds !== undefined
        ? { includedModuleIds: scope.includedModuleIds }
        : {}),
      ...(scope.excludedTopicIds !== undefined
        ? { excludedTopicIds: Array.from(new Set(scope.excludedTopicIds)) }
        : {}),
      revision: existing.revision + 1,
      updatedAt: now,
    };
    await database.exams.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function recordExamSyncMeta(
  calendarName: string | null,
  database: StudyOSDatabase = db,
): Promise<void> {
  await ensureInitialized(database);
  await database.transaction('rw', database.meta, async () => {
    const meta = await database.meta.get('singleton');
    if (meta) {
      await database.meta.put({
        ...meta,
        lastExamSyncAt: new Date().toISOString(),
        selectedExamCalendarName: calendarName ?? meta.selectedExamCalendarName ?? null,
      });
    }
  });
}

// --- Reusable Course Templates (Structure Only — Zero Progress or Exams) ---

export async function saveCourseAsTemplate(
  courseId: string,
  templateName: string,
  description?: string,
  database: StudyOSDatabase = db,
): Promise<CourseTemplate> {
  const cleanName = templateName.trim();
  if (!cleanName) throw new Error('Template name is required.');

  const created = await database.transaction(
    'rw',
    [
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.courseTemplates,
      database.meta,
    ],
    async () => {
      const course = await database.courses.get(courseId);
      if (!course || course.deletedAt !== null) throw new Error('Source course not found.');

      const modules = await database.modules
        .where('courseInstanceId')
        .equals(courseId)
        .filter((m) => !m.isArchived)
        .sortBy('syllabusOrder');
      const topics = await database.topics
        .where('courseInstanceId')
        .equals(courseId)
        .filter((t) => !t.isArchived)
        .sortBy('syllabusOrder');
      const assignments = await database.assignments
        .where('courseInstanceId')
        .equals(courseId)
        .filter((a) => !a.isArchived)
        .toArray();

      const kindSet = new Set<ResourceKind>();
      const templateModules: CourseTemplateModule[] = modules.map((m) => ({
        title: m.title,
        titleHe: m.titleHe,
        topics: topics
          .filter((t) => t.moduleId === m.id)
          .map((t) => ({
            title: t.title,
            titleHe: t.titleHe,
            aliases: [...t.aliases],
            difficulty: t.difficulty ?? null,
            examImportance: t.examImportance ?? null,
            resourceCategories: assignments
              .filter((a) => a.topicId === t.id)
              .map((a) => {
                kindSet.add(a.kind);
                return { title: a.title, kind: a.kind, priority: a.priority };
              }),
          })),
      }));

      const now = new Date().toISOString();
      const tpl: CourseTemplate = {
        id: createId(),
        name: cleanName,
        description: description?.trim() || undefined,
        defaultCredits: course.credits,
        defaultColorToken: course.colorToken,
        preferredResourceCategories: Array.from(kindSet),
        modules: templateModules,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await database.courseTemplates.add(tpl);
      await bumpChangeCounter(database);
      return tpl;
    },
  );
  broadcastTabEvent('data-mutated');
  return created;
}

export async function createCourseFromTemplate(
  input: {
    templateId: string;
    semesterId: string;
    title: string;
    titleHe?: string;
    code?: string;
  },
  database: StudyOSDatabase = db,
): Promise<CourseInstance> {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) throw new Error('Course name is required.');

  const course = await database.transaction(
    'rw',
    [
      database.courseTemplates,
      database.courses,
      database.modules,
      database.topics,
      database.meta,
    ],
    async () => {
      const tpl = await database.courseTemplates.get(input.templateId);
      if (!tpl || tpl.deletedAt !== null) throw new Error('Course template not found.');

      const siblings = await database.courses
        .where('semesterId')
        .equals(input.semesterId)
        .filter((c) => c.deletedAt === null)
        .toArray();
      const maxOrder = siblings.reduce((m, c) => Math.max(m, c.order), -1);
      const now = new Date().toISOString();
      const courseId = createId();

      const createdCourse: CourseInstance = {
        id: courseId,
        semesterId: input.semesterId,
        externalId: null,
        code: input.code?.trim() || null,
        title: cleanTitle,
        titleEn: cleanTitle,
        titleHe: input.titleHe?.trim() || undefined,
        aliases: [],
        credits: tpl.defaultCredits,
        colorToken: tpl.defaultColorToken,
        moodleUrl: null,
        links: [],
        prerequisitesText: [],
        isDemo: false,
        isArchived: false,
        order: maxOrder + 1,
        courseRevision: 1,
        activeContentVersionId: createId(),
        localOverrides: [],
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      };

      const newModules: ModuleRecord[] = [];
      const newTopics: TopicRecord[] = [];

      tpl.modules.forEach((tm, mIdx) => {
        const modId = createId();
        newModules.push({
          id: modId,
          courseInstanceId: courseId,
          externalId: `tpl-mod-${mIdx + 1}-${modId.slice(0, 6)}`,
          title: tm.title,
          titleEn: tm.title,
          titleHe: tm.titleHe,
          aliases: [],
          weeks: [],
          objectives: [],
          syllabusOrder: mIdx,
          origin: 'manual',
          isArchived: false,
          localOverrides: [],
        });

        tm.topics.forEach((tt, tIdx) => {
          const topicId = createId();
          newTopics.push({
            id: topicId,
            courseInstanceId: courseId,
            moduleId: modId,
            parentTopicId: null,
            externalId: `tpl-topic-${mIdx + 1}-${tIdx + 1}-${topicId.slice(0, 6)}`,
            title: tt.title,
            titleEn: tt.title,
            titleHe: tt.titleHe,
            aliases: [...tt.aliases],
            weeks: [],
            objectives: [],
            prerequisiteTopicIds: [],
            syllabusOrder: tIdx,
            difficulty: tt.difficulty ?? null,
            examImportance: tt.examImportance ?? null,
            origin: 'manual',
            isArchived: false,
            localOverrides: [],
          });
        });
      });

      await database.courses.add(createdCourse);
      if (newModules.length) await database.modules.bulkAdd(newModules);
      if (newTopics.length) await database.topics.bulkAdd(newTopics);
      await bumpChangeCounter(database, { bumpLibraryRevision: true });
      return createdCourse;
    },
  );
  broadcastTabEvent('data-mutated');
  return course;
}

export async function deleteCourseTemplate(
  templateId: string,
  database: StudyOSDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.courseTemplates, database.meta, async () => {
    const existing = await database.courseTemplates.get(templateId);
    if (!existing || existing.deletedAt !== null) return;
    const now = new Date().toISOString();
    await database.courseTemplates.put({ ...existing, deletedAt: now, updatedAt: now });
    await bumpChangeCounter(database);
  });
  broadcastTabEvent('data-mutated');
}

// --- Favorite Lecturers & Educational Channels ---

export async function toggleFavoriteLecturer(
  lecturerName: string,
  database: StudyOSDatabase = db,
): Promise<string[]> {
  const clean = lecturerName.trim();
  if (!clean) return [];
  await ensureInitialized(database);
  const nextList = await database.transaction('rw', database.syncedPrefs, async () => {
    const existing = (await database.syncedPrefs.get('singleton'))!;
    const current = existing.favoriteLecturers ?? [];
    const exists = current.some((l) => l.toLowerCase() === clean.toLowerCase());
    const updated = exists
      ? current.filter((l) => l.toLowerCase() !== clean.toLowerCase())
      : [...current, clean];
    await database.syncedPrefs.put({
      ...existing,
      favoriteLecturers: updated,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    });
    return updated;
  });
  broadcastTabEvent('data-mutated');
  return nextList;
}

export async function saveResourcePlaybackProgress(
  input: {
    courseInstanceId: string;
    assignmentId: string;
    targetRevisionId: string;
    newIntervals: readonly Interval[];
    resumeSeconds: number;
    discoveredDurationSeconds?: number | null;
  },
  database: StudyOSDatabase = db,
): Promise<ResourceProgress> {
  const updated = await database.transaction(
    'rw',
    database.resourceProgress,
    database.assignments,
    database.meta,
    async () => {
      const id = `${input.assignmentId}::${input.targetRevisionId}`;
      const existing = await database.resourceProgress.get(id);
      const now = new Date().toISOString();
      const mergedIntervals = mergeIntervals([
        ...(existing?.watchedIntervals ?? []),
        ...input.newIntervals,
      ]);
      const next: ResourceProgress = {
        id,
        courseInstanceId: input.courseInstanceId,
        assignmentId: input.assignmentId,
        targetRevisionId: input.targetRevisionId,
        resetGeneration: existing?.resetGeneration ?? 0,
        watchedIntervals: mergedIntervals,
        resumeSeconds: Math.max(0, Math.floor(input.resumeSeconds)),
        manualOverride: existing?.manualOverride ?? 'auto',
        lastWatchedAt: now,
        revision: (existing?.revision ?? 0) + 1,
        updatedAt: now,
      };
      await database.resourceProgress.put(next);

      // If the video duration was previously unknown and the YouTube player reported real duration, save it
      if (
        input.discoveredDurationSeconds &&
        Number.isFinite(input.discoveredDurationSeconds) &&
        input.discoveredDurationSeconds > 5
      ) {
        const assignment = await database.assignments.get(input.assignmentId);
        if (assignment && assignment.currentTarget.durationSeconds === null) {
          await database.assignments.put({
            ...assignment,
            currentTarget: {
              ...assignment.currentTarget,
              durationSeconds: Math.round(input.discoveredDurationSeconds),
            },
          });
        }
      }

      await bumpChangeCounter(database);
      return next;
    },
  );
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function resetResourceProgress(
  courseInstanceId: string,
  assignmentId: string,
  targetRevisionId: string,
  database: StudyOSDatabase = db,
): Promise<ResourceProgress> {
  const updated = await database.transaction(
    'rw',
    database.resourceProgress,
    database.meta,
    async () => {
      const id = `${assignmentId}::${targetRevisionId}`;
      const existing = await database.resourceProgress.get(id);
      const now = new Date().toISOString();
      const next: ResourceProgress = {
        id,
        courseInstanceId,
        assignmentId,
        targetRevisionId,
        resetGeneration: (existing?.resetGeneration ?? 0) + 1,
        watchedIntervals: [],
        resumeSeconds: 0,
        manualOverride: 'auto',
        lastWatchedAt: null,
        revision: (existing?.revision ?? 0) + 1,
        updatedAt: now,
      };
      await database.resourceProgress.put(next);
      await bumpChangeCounter(database);
      return next;
    },
  );
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function toggleTopicBookmark(
  courseInstanceId: string,
  topicId: string,
  label?: string,
  database: StudyOSDatabase = db,
): Promise<BookmarkRecord | null> {
  const result = await database.transaction('rw', database.bookmarks, database.meta, async () => {
    const existing = await database.bookmarks
      .where('targetId')
      .equals(topicId)
      .filter((b) => b.deletedAt === null && b.targetKind === 'topic')
      .first();
    const now = new Date().toISOString();
    if (existing) {
      await database.bookmarks.put({
        ...existing,
        deletedAt: now,
        revision: existing.revision + 1,
        updatedAt: now,
      });
      await bumpChangeCounter(database);
      return null;
    }
    const created: BookmarkRecord = {
      id: createId(),
      courseInstanceId,
      targetKind: 'topic',
      targetId: topicId,
      targetRevisionId: null,
      timestampSeconds: null,
      label: label?.trim().slice(0, 140) || null,
      createdAt: now,
      revision: 1,
      updatedAt: now,
      deletedAt: null,
    };
    await database.bookmarks.add(created);
    await bumpChangeCounter(database);
    return created;
  });
  broadcastTabEvent('data-mutated');
  return result;
}

// --- Mistake Journal ---

export interface CreateMistakeInput {
  courseInstanceId: string;
  topicId?: string | null;
  title: string;
  questionRef?: string;
  whatWentWrong: string;
  correctReasoning: string;
  formulaLatex?: string | null;
  linkedAssignmentId?: string | null;
  timestampSeconds?: number | null;
  tags?: string[];
}

export async function createMistake(
  input: CreateMistakeInput,
  database: StudyOSDatabase = db,
): Promise<MistakeRecord> {
  const title = input.title.trim();
  const whatWentWrong = input.whatWentWrong.trim();
  const correctReasoning = input.correctReasoning.trim();
  if (!title) throw new Error('Mistake title is required.');
  if (!whatWentWrong) throw new Error('Describe what went wrong.');
  if (!correctReasoning) throw new Error('Describe the correct reasoning or fix.');

  const created = await database.transaction('rw', database.mistakes, database.meta, async () => {
    const now = new Date().toISOString();
    const record: MistakeRecord = {
      id: createId(),
      courseInstanceId: input.courseInstanceId,
      topicId: input.topicId || null,
      title,
      questionRef: input.questionRef?.trim() || '',
      whatWentWrong,
      correctReasoning,
      formulaLatex: input.formulaLatex?.trim() || null,
      linkedAssignmentId: input.linkedAssignmentId || null,
      timestampSeconds:
        typeof input.timestampSeconds === 'number' && input.timestampSeconds >= 0
          ? Math.floor(input.timestampSeconds)
          : null,
      tags: Array.from(
        new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean)),
      ).slice(0, 12),
      isResolved: false,
      lastReviewedAt: null,
      createdAt: now,
      revision: 1,
      updatedAt: now,
      deletedAt: null,
    };
    await database.mistakes.add(record);
    await bumpChangeCounter(database);
    return record;
  });
  broadcastTabEvent('data-mutated');
  return created;
}

export async function updateMistake(
  mistakeId: string,
  patch: Partial<
    Pick<
      MistakeRecord,
      | 'topicId'
      | 'title'
      | 'questionRef'
      | 'whatWentWrong'
      | 'correctReasoning'
      | 'formulaLatex'
      | 'linkedAssignmentId'
      | 'timestampSeconds'
      | 'tags'
      | 'isResolved'
      | 'lastReviewedAt'
    >
  >,
  database: StudyOSDatabase = db,
): Promise<MistakeRecord> {
  const updated = await database.transaction('rw', database.mistakes, database.meta, async () => {
    const existing = await database.mistakes.get(mistakeId);
    if (!existing || existing.deletedAt !== null) throw new Error('Mistake entry not found.');
    const now = new Date().toISOString();
    const next: MistakeRecord = {
      ...existing,
      ...patch,
      title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
      revision: existing.revision + 1,
      updatedAt: now,
    };
    await database.mistakes.put(next);
    await bumpChangeCounter(database);
    return next;
  });
  broadcastTabEvent('data-mutated');
  return updated;
}

export async function markMistakeReviewedToday(
  mistakeId: string,
  database: StudyOSDatabase = db,
): Promise<MistakeRecord> {
  return updateMistake(mistakeId, { lastReviewedAt: new Date().toISOString() }, database);
}

export async function deleteMistake(
  mistakeId: string,
  database: StudyOSDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.mistakes, database.meta, async () => {
    const existing = await database.mistakes.get(mistakeId);
    if (!existing || existing.deletedAt !== null) return;
    const now = new Date().toISOString();
    await database.mistakes.put({
      ...existing,
      deletedAt: now,
      revision: existing.revision + 1,
      updatedAt: now,
    });
    await bumpChangeCounter(database);
  });
  broadcastTabEvent('data-mutated');
}

export type { FlagTargetKind };

