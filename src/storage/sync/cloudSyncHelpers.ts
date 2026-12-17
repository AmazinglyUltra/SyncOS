import { mergeIntervals } from '../../domain/playback/watchedIntervals';
import type { ResourceProgress } from '../../domain/types';

export const SYNC_STORE_NAMES = [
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
  'mistakes',
  'courseTemplates',
  'syncedPrefs',
] as const;

export type SyncStoreName = (typeof SYNC_STORE_NAMES)[number];

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Generates a deterministic Firestore document ID that ALWAYS matches
 * `^[a-zA-Z0-9_\-]+$` and length <= 128 (required by firestore.rules `isValidId`).
 */
export function toFirestoreItemId(storeName: SyncStoreName, entityId: string): string {
  const raw = `${storeName}_${entityId}`;
  if (raw.length <= 128 && VALID_ID_RE.test(raw)) {
    return raw;
  }
  const safeEntity = entityId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const hash = fnv1aHex(raw);
  const maxPrefixLen = 128 - 1 - hash.length;
  const prefix = `${storeName}_${safeEntity}`.slice(0, maxPrefixLen);
  return `${prefix}_${hash}`;
}

/**
 * Recursively strips `undefined` fields so native Firestore maps always serialize cleanly
 * (never JSON-stringifying objects).
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out as T;
  }
  return value;
}

export function getRecordRevision(record: Record<string, unknown>): number {
  const rev = record.revision;
  if (typeof rev === 'number' && Number.isFinite(rev) && rev >= 0) return rev;
  const courseRev = record.courseRevision;
  if (typeof courseRev === 'number' && Number.isFinite(courseRev) && courseRev >= 0) return courseRev;
  return 1;
}

export function getRecordUpdatedAt(record: Record<string, unknown>): string {
  const updatedAt = record.updatedAt;
  if (typeof updatedAt === 'string' && updatedAt.trim().length > 0) return updatedAt;
  const createdAt = record.createdAt;
  if (typeof createdAt === 'string' && createdAt.trim().length > 0) return createdAt;
  return '1970-01-01T00:00:00.000Z';
}

export function isRecordSoftDeleted(record: Record<string, unknown>): boolean {
  return typeof record.deletedAt === 'string' && record.deletedAt.length > 0;
}

const COURSE_SCOPED_SYNC_STORES = new Set<SyncStoreName>([
  'modules',
  'topics',
  'assignments',
  'importMappings',
  'topicProgress',
  'resourceProgress',
  'exams',
  'revisionFlags',
  'bookmarks',
  'mistakes',
]);

/**
 * Prevents sample/demo courses and ALL of their child records (modules, topics,
 * assignments, exams, progress, bookmarks, mistakes) from leaking into Firestore cloud sync.
 */
export function shouldSkipSyncRecord(
  storeName: SyncStoreName,
  row: Record<string, unknown>,
  demoCourseIds: ReadonlySet<string>,
): boolean {
  if (storeName === 'courses' && row.isDemo === true) {
    return true;
  }
  if (
    COURSE_SCOPED_SYNC_STORES.has(storeName) &&
    typeof row.courseInstanceId === 'string' &&
    demoCourseIds.has(row.courseInstanceId)
  ) {
    return true;
  }
  return false;
}

/**
 * Deterministic cross-device conflict merge:
 * - For `resourceProgress` with matching `resetGeneration`, unions watchedIntervals so progress
 *   watched across iPad + laptop never overwrites each other.
 * - Otherwise picks the higher revision (breaking ties with latest ISO `updatedAt`).
 */
export function mergeSyncedRecords<T extends Record<string, unknown>>(
  storeName: SyncStoreName,
  localRecord: T | undefined,
  remoteRecord: T,
): { winner: T; changedLocal: boolean } {
  if (!localRecord) {
    return { winner: remoteRecord, changedLocal: true };
  }

  if (storeName === 'resourceProgress') {
    const localProg = localRecord as unknown as ResourceProgress;
    const remoteProg = remoteRecord as unknown as ResourceProgress;
    if ((remoteProg.resetGeneration ?? 0) > (localProg.resetGeneration ?? 0)) {
      return { winner: remoteRecord, changedLocal: true };
    }
    if ((localProg.resetGeneration ?? 0) > (remoteProg.resetGeneration ?? 0)) {
      return { winner: localRecord, changedLocal: false };
    }

    const mergedIntervals = mergeIntervals([
      ...(localProg.watchedIntervals ?? []),
      ...(remoteProg.watchedIntervals ?? []),
    ]);
    const remoteIsNewer =
      remoteProg.revision > localProg.revision ||
      (remoteProg.revision === localProg.revision &&
        (remoteProg.updatedAt ?? '') > (localProg.updatedAt ?? ''));

    const base = remoteIsNewer ? remoteProg : localProg;
    const merged: ResourceProgress = {
      ...base,
      watchedIntervals: mergedIntervals,
      resumeSeconds: remoteIsNewer
        ? remoteProg.resumeSeconds
        : Math.max(localProg.resumeSeconds ?? 0, remoteProg.resumeSeconds ?? 0),
      revision: Math.max(localProg.revision ?? 0, remoteProg.revision ?? 0),
    };

    const changedLocal =
      JSON.stringify(merged.watchedIntervals) !== JSON.stringify(localProg.watchedIntervals) ||
      merged.manualOverride !== localProg.manualOverride ||
      merged.resumeSeconds !== localProg.resumeSeconds ||
      merged.revision !== localProg.revision;

    return { winner: merged as unknown as T, changedLocal };
  }

  const localRev = getRecordRevision(localRecord);
  const remoteRev = getRecordRevision(remoteRecord);

  if (remoteRev > localRev) {
    return { winner: remoteRecord, changedLocal: true };
  }
  if (remoteRev < localRev) {
    return { winner: localRecord, changedLocal: false };
  }

  const localUpdated = getRecordUpdatedAt(localRecord);
  const remoteUpdated = getRecordUpdatedAt(remoteRecord);
  if (remoteUpdated > localUpdated) {
    return { winner: remoteRecord, changedLocal: true };
  }

  // If soft-deleted remotely and not locally at same rev/timestamp, prefer deletion tombstone
  if (isRecordSoftDeleted(remoteRecord) && !isRecordSoftDeleted(localRecord)) {
    return { winner: remoteRecord, changedLocal: true };
  }

  return { winner: localRecord, changedLocal: false };
}

/**
 * Validates optional Custom Gemini Gem URL (must be empty or https://gemini.google.com/...).
 */
export function validateCustomGeminiGemUrl(raw: string | null | undefined): {
  ok: true;
  url: string | null;
} | {
  ok: false;
  error: string;
} {
  if (!raw || !raw.trim()) return { ok: true, url: null };
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Please enter a valid https://gemini.google.com/... URL.' };
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'gemini.google.com') {
    return {
      ok: false,
      error: 'Custom Gem URL must start with https://gemini.google.com/',
    };
  }
  return { ok: true, url: parsed.toString() };
}

const ALLOWED_PLAYBACK_SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;

/**
 * Ensures synced playback speed strictly matches firestore.rules (`[1, 1.25, 1.5, 1.75, 2]`).
 */
export function normalizePlaybackSpeedForSync(
  raw: unknown,
): (typeof ALLOWED_PLAYBACK_SPEEDS)[number] {
  if (
    typeof raw === 'number' &&
    (ALLOWED_PLAYBACK_SPEEDS as readonly number[]).includes(raw)
  ) {
    return raw as (typeof ALLOWED_PLAYBACK_SPEEDS)[number];
  }
  return 1;
}
