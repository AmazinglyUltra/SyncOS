import type {
  BackupDataPayload,
  BackupEnvelope,
  BackupManifest,
  BackupRecordCounts,
  BackupVerificationResult,
} from '../../domain/types';
import {
  APP_VERSION,
  broadcastTabEvent,
  createId,
  CURRENT_DB_SCHEMA_VERSION,
  db,
  ensureInitialized,
  type StudyOSDatabase,
} from '../db';
import { RevisionConflictError } from '../repositories/academicRepo';
import {
  hasDangerousObjectKeys,
  safeExternalHref,
  safeGeminiHref,
  sanitizeParsedJson,
} from '../../domain/security/urlValidation';

const MAX_BACKUP_BYTES = 50 * 1024 * 1024; // 50 MiB recovery budget

async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash only if Web Crypto subtle is unavailable
  let h1 = 0xdeadbeef ^ bytes.length;
  let h2 = 0x41c6ce57 ^ bytes.length;
  for (const byte of bytes) {
    h1 = Math.imul(h1 ^ byte, 2654435761);
    h2 = Math.imul(h2 ^ byte, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fallback-${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function computeCounts(data: BackupDataPayload): BackupRecordCounts {
  return {
    academicYears: data.academicYears.length,
    semesters: data.semesters.length,
    courses: data.courses.length,
    modules: data.modules.length,
    topics: data.topics.length,
    assignments: data.assignments.length,
    videoAssets: data.videoAssets.length,
    importMappings: data.importMappings.length,
    topicProgress: data.topicProgress.length,
    resourceProgress: data.resourceProgress.length,
    exams: data.exams.length,
    revisionFlags: data.revisionFlags.length,
    bookmarks: data.bookmarks.length,
    studyActivity: data.studyActivity.length,
  };
}

/**
 * L1: Snapshots every authoritative store in ONE single read-only Dexie transaction
 * before serializing JSON so concurrent writes can never produce a mixed-revision export.
 */
export async function exportFullBackup(database: StudyOSDatabase = db): Promise<{
  envelope: BackupEnvelope;
  json: string;
  filename: string;
}> {
  await ensureInitialized(database);

  const snapshot = await database.transaction(
    'r',
    [
      database.meta,
      database.academicYears,
      database.semesters,
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.videoAssets,
      database.importMappings,
      database.topicProgress,
      database.resourceProgress,
      database.exams,
      database.revisionFlags,
      database.bookmarks,
      database.studyActivity,
      database.courseTemplates,
      database.mistakes,
      database.syncedPrefs,
    ],
    async () => {
      const [
        meta,
        academicYears,
        semesters,
        courses,
        modules,
        topics,
        assignments,
        videoAssets,
        importMappings,
        topicProgress,
        resourceProgress,
        exams,
        revisionFlags,
        bookmarks,
        studyActivity,
        courseTemplates,
        mistakes,
        syncedPrefs,
      ] = await Promise.all([
        database.meta.get('singleton'),
        database.academicYears.toArray(),
        database.semesters.toArray(),
        database.courses.toArray(),
        database.modules.toArray(),
        database.topics.toArray(),
        database.assignments.toArray(),
        database.videoAssets.toArray(),
        database.importMappings.toArray(),
        database.topicProgress.toArray(),
        database.resourceProgress.toArray(),
        database.exams.toArray(),
        database.revisionFlags.toArray(),
        database.bookmarks.toArray(),
        database.studyActivity.toArray(),
        database.courseTemplates.toArray(),
        database.mistakes.toArray(),
        database.syncedPrefs.get('singleton'),
      ]);

      return {
        sourceDeviceId: meta?.deviceId ?? 'unknown',
        data: {
          activeSemesterId: meta?.activeSemesterId ?? null,
          demoDismissed: meta?.demoDismissed ?? false,
          academicYears,
          semesters,
          courses,
          modules,
          topics,
          assignments,
          videoAssets,
          importMappings,
          topicProgress,
          resourceProgress,
          exams,
          revisionFlags,
          bookmarks,
          studyActivity,
          courseTemplates,
          mistakes,
          syncedPrefs: syncedPrefs ?? null,
        } satisfies BackupDataPayload,
      };
    },
  );

  // Serialize & hash OUTSIDE the IndexedDB transaction
  const canonicalDataJson = JSON.stringify(snapshot.data);
  const sha256Checksum = await computeSha256Hex(canonicalDataJson);
  const exportedAt = new Date().toISOString();

  const manifest: BackupManifest = {
    backupFormatVersion: '1.0',
    appVersion: APP_VERSION,
    schemaVersion: CURRENT_DB_SCHEMA_VERSION,
    exportedAt,
    sourceDeviceId: snapshot.sourceDeviceId,
    recordCounts: computeCounts(snapshot.data),
    sha256Checksum,
  };

  const envelope: BackupEnvelope = {
    kind: 'studyos-backup',
    manifest,
    data: snapshot.data,
  };

  const json = JSON.stringify(envelope, null, 2);
  const stamp = exportedAt.slice(0, 16).replace('T', '-').replace(':', '');
  const filename = `studyos-backup-${stamp}.json`;

  // Record export request timestamp (distinct from verification timestamp)
  await database.transaction('rw', database.meta, async () => {
    const meta = await database.meta.get('singleton');
    if (meta) {
      await database.meta.put({
        ...meta,
        lastBackupExportAt: exportedAt,
        changesSinceLastBackup: 0,
      });
    }
  });

  return { envelope, json, filename };
}

/**
 * Strictly read-only verification of a candidate StudyOS backup file.
 * Checks size budget, JSON syntax, format/schema version, SHA-256 checksum,
 * manifest record counts, and cross-table referential integrity.
 */
export async function verifyBackupJson(rawText: string): Promise<BackupVerificationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const byteSize = new TextEncoder().encode(rawText).byteLength;
  if (byteSize === 0) {
    return { valid: false, errors: ['Backup file is empty.'], warnings, manifest: null, counts: null };
  }
  if (byteSize > MAX_BACKUP_BYTES) {
    return {
      valid: false,
      errors: ['Backup file exceeds the 50 MiB safety limit.'],
      warnings,
      manifest: null,
      counts: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      valid: false,
      errors: ['File is not valid UTF-8 JSON.'],
      warnings,
      manifest: null,
      counts: null,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errors: ['Backup root must be a JSON object.'], warnings, manifest: null, counts: null };
  }

  if (hasDangerousObjectKeys(parsed)) {
    return {
      valid: false,
      errors: ['Backup file contains forbidden object keys or exceeds safe nesting depth.'],
      warnings,
      manifest: null,
      counts: null,
    };
  }

  const env = parsed as Partial<BackupEnvelope>;
  if (env.kind !== 'studyos-backup') {
    errors.push('File is not a StudyOS backup (expected kind: "studyos-backup").');
  }
  if (!env.manifest || typeof env.manifest !== 'object') {
    errors.push('Missing backup manifest.');
  }
  if (!env.data || typeof env.data !== 'object') {
    errors.push('Missing backup data payload.');
  }
  if (errors.length > 0) {
    return { valid: false, errors, warnings, manifest: null, counts: null };
  }

  const manifest = env.manifest!;
  const data = env.data!;

  if (manifest.backupFormatVersion !== '1.0') {
    errors.push(`Unsupported backup format version: ${String(manifest.backupFormatVersion)}.`);
  }
  if (typeof manifest.schemaVersion !== 'number' || manifest.schemaVersion > CURRENT_DB_SCHEMA_VERSION) {
    errors.push(
      `Backup requires StudyOS schema v${String(manifest.schemaVersion)} (this build supports up to v${CURRENT_DB_SCHEMA_VERSION}).`,
    );
  }

  const requiredArrays: Array<keyof BackupRecordCounts> = [
    'academicYears',
    'semesters',
    'courses',
    'modules',
    'topics',
    'assignments',
    'videoAssets',
    'importMappings',
    'topicProgress',
    'resourceProgress',
    'exams',
    'revisionFlags',
    'bookmarks',
    'studyActivity',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      errors.push(`Backup data.${key} is missing or not an array.`);
    }
  }
  if (errors.length > 0) {
    return { valid: false, errors, warnings, manifest, counts: null };
  }

  const actualCounts = computeCounts(data);

  // Verify SHA-256 integrity
  const actualHash = await computeSha256Hex(JSON.stringify(data));
  if (manifest.sha256Checksum !== actualHash) {
    errors.push('SHA-256 checksum mismatch — the backup file may be corrupted or modified.');
  }

  // Verify manifest counts match payload
  for (const key of requiredArrays) {
    if (manifest.recordCounts?.[key] !== actualCounts[key]) {
      errors.push(
        `Count mismatch for ${key}: manifest says ${String(manifest.recordCounts?.[key])}, payload has ${actualCounts[key]}.`,
      );
    }
  }

  // Referential integrity checks
  const yearIds = new Set(data.academicYears.map((y) => y.id));
  const semIds = new Set(data.semesters.map((s) => s.id));
  const courseIds = new Set(data.courses.map((c) => c.id));
  const moduleIds = new Set(data.modules.map((m) => m.id));
  const topicIds = new Set(data.topics.map((t) => t.id));

  for (const sem of data.semesters) {
    if (!yearIds.has(sem.academicYearId)) {
      errors.push(`Semester "${sem.name}" references missing academicYearId.`);
    }
  }
  for (const course of data.courses) {
    if (!semIds.has(course.semesterId)) {
      errors.push(`Course "${course.title}" references missing semesterId.`);
    }
  }
  for (const mod of data.modules) {
    if (!courseIds.has(mod.courseInstanceId)) {
      errors.push(`Module "${mod.title}" references missing courseInstanceId.`);
    }
  }
  for (const topic of data.topics) {
    if (!courseIds.has(topic.courseInstanceId) || !moduleIds.has(topic.moduleId)) {
      errors.push(`Topic "${topic.title}" references missing parent course or module.`);
    }
  }
  for (const asgn of data.assignments) {
    if (!courseIds.has(asgn.courseInstanceId) || !topicIds.has(asgn.topicId)) {
      errors.push(`Assignment "${asgn.title}" references missing parent course or topic.`);
    }
  }
  for (const exam of data.exams) {
    if (!courseIds.has(exam.courseInstanceId)) {
      warnings.push(`Exam on ${exam.date} references missing courseInstanceId.`);
    }
  }

  // URL scheme safety checks (strict HTTPS-only; reject javascript:, data:, http:, etc.)
  for (const course of data.courses) {
    if (course.moodleUrl && !safeExternalHref(course.moodleUrl)) {
      errors.push(`Course "${course.title}" contains an unsafe moodleUrl (must be https://).`);
    }
  }
  for (const asgn of data.assignments) {
    if (asgn.currentTarget?.url && !safeExternalHref(asgn.currentTarget.url)) {
      errors.push(`Assignment "${asgn.title}" contains an unsafe target URL (must be https://).`);
    }
    for (const arch of asgn.archivedTargets ?? []) {
      if (arch?.url && !safeExternalHref(arch.url)) {
        errors.push(`Assignment "${asgn.title}" contains an unsafe archived target URL.`);
      }
    }
  }
  for (const asset of data.videoAssets) {
    if (asset.canonicalUrl && !safeExternalHref(asset.canonicalUrl)) {
      errors.push(`Video asset "${asset.id}" contains an unsafe canonicalUrl (must be https://).`);
    }
  }
  if (
    data.syncedPrefs?.customGeminiGemUrl &&
    safeGeminiHref(data.syncedPrefs.customGeminiGemUrl) !==
      safeExternalHref(data.syncedPrefs.customGeminiGemUrl)
  ) {
    errors.push('Synced preferences contain an invalid customGeminiGemUrl (must be https://gemini.google.com/...).');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    manifest,
    counts: actualCounts,
  };
}

export async function recordBackupVerified(database: StudyOSDatabase = db): Promise<void> {
  await ensureInitialized(database);
  await database.transaction('rw', database.meta, async () => {
    const meta = await database.meta.get('singleton');
    if (meta) {
      await database.meta.put({ ...meta, lastBackupVerifiedAt: new Date().toISOString() });
    }
  });
}

/**
 * L1 & L3: Validates backup completely in memory FIRST, checks expected installationGeneration,
 * then clears and repopulates every authoritative store inside ONE atomic Dexie rw transaction
 * while rotating installationGeneration so stale open tabs cannot overwrite restored records.
 */
export async function restoreFullBackup(
  rawText: string,
  options?: { expectedInstallationGeneration?: string },
  database: StudyOSDatabase = db,
): Promise<{ counts: BackupRecordCounts; newInstallationGeneration: string }> {
  const verification = await verifyBackupJson(rawText);
  if (!verification.valid || !verification.counts) {
    throw new Error(`Backup validation failed: ${verification.errors.join(' ')}`);
  }

  const envelope = sanitizeParsedJson(JSON.parse(rawText) as BackupEnvelope);
  const { data } = envelope;

  await ensureInitialized(database);
  const newGeneration = createId();
  const now = new Date().toISOString();

  await database.transaction(
    'rw',
    [
      database.meta,
      database.academicYears,
      database.semesters,
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.videoAssets,
      database.importMappings,
      database.topicProgress,
      database.resourceProgress,
      database.exams,
      database.revisionFlags,
      database.bookmarks,
      database.studyActivity,
      database.courseTemplates,
      database.mistakes,
      database.syncedPrefs,
      database.syncOutbox,
    ],
    async () => {
      const currentMeta = await database.meta.get('singleton');
      if (
        options?.expectedInstallationGeneration &&
        currentMeta &&
        currentMeta.installationGeneration !== options.expectedInstallationGeneration
      ) {
        throw new RevisionConflictError(
          'Database state changed in another tab before restore began. Please reload and retry.',
        );
      }

      // Clear all authoritative stores & stale outbox inside the single atomic transaction
      await Promise.all([
        database.academicYears.clear(),
        database.semesters.clear(),
        database.courses.clear(),
        database.modules.clear(),
        database.topics.clear(),
        database.assignments.clear(),
        database.videoAssets.clear(),
        database.importMappings.clear(),
        database.topicProgress.clear(),
        database.resourceProgress.clear(),
        database.exams.clear(),
        database.revisionFlags.clear(),
        database.bookmarks.clear(),
        database.studyActivity.clear(),
        database.courseTemplates.clear(),
        database.mistakes.clear(),
        database.syncOutbox.clear(),
      ]);

      // Repopulate atomically
      if (data.academicYears.length) await database.academicYears.bulkAdd(data.academicYears);
      if (data.semesters.length) await database.semesters.bulkAdd(data.semesters);
      if (data.courses.length) await database.courses.bulkAdd(data.courses);
      if (data.modules.length) await database.modules.bulkAdd(data.modules);
      if (data.topics.length) await database.topics.bulkAdd(data.topics);
      if (data.assignments.length) await database.assignments.bulkAdd(data.assignments);
      if (data.videoAssets.length) await database.videoAssets.bulkAdd(data.videoAssets);
      if (data.importMappings.length) await database.importMappings.bulkAdd(data.importMappings);
      if (data.topicProgress.length) await database.topicProgress.bulkAdd(data.topicProgress);
      if (data.resourceProgress.length) await database.resourceProgress.bulkAdd(data.resourceProgress);
      if (data.exams.length) await database.exams.bulkAdd(data.exams);
      if (data.revisionFlags.length) await database.revisionFlags.bulkAdd(data.revisionFlags);
      if (data.bookmarks.length) await database.bookmarks.bulkAdd(data.bookmarks);
      if (data.studyActivity.length) await database.studyActivity.bulkAdd(data.studyActivity);
      if (Array.isArray(data.courseTemplates) && data.courseTemplates.length) {
        await database.courseTemplates.bulkAdd(data.courseTemplates);
      }
      if (Array.isArray(data.mistakes) && data.mistakes.length) {
        await database.mistakes.bulkAdd(data.mistakes);
      }
      if (data.syncedPrefs) await database.syncedPrefs.put(data.syncedPrefs);

      await database.meta.put({
        id: 'singleton',
        schemaVersion: CURRENT_DB_SCHEMA_VERSION,
        backupFormatVersion: '1.0',
        installationGeneration: newGeneration,
        deviceId: currentMeta?.deviceId ?? createId(),
        accountUid: currentMeta?.accountUid ?? null,
        lastSyncedGeneration: (currentMeta?.lastSyncedGeneration ?? 0) + 1,
        libraryRevision: (currentMeta?.libraryRevision ?? 0) + 1,
        activeSemesterId: data.activeSemesterId,
        demoDismissed: data.demoDismissed,
        lastBackupExportAt: currentMeta?.lastBackupExportAt ?? null,
        lastBackupVerifiedAt: now,
        lastRestoreDrillAt: now,
        changesSinceLastBackup: 0,
      });
    },
  );

  broadcastTabEvent('restore-completed', newGeneration);
  return { counts: verification.counts, newInstallationGeneration: newGeneration };
}
