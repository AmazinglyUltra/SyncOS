import { GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  clearCachedCalendarAccessToken,
  firestoreDb,
  googleProvider,
  handleFirestoreError,
  OperationType,
  setCachedCalendarAccessToken,
} from '../../firebase';
import { DEFAULT_ISRAEL_TIMEZONE } from '../../domain/dates/israelCalendar';
import { broadcastTabEvent, db, ensureInitialized, type StudyOSDatabase } from '../db';
import {
  getRecordRevision,
  getRecordUpdatedAt,
  isRecordSoftDeleted,
  mergeSyncedRecords,
  normalizePlaybackSpeedForSync,
  sanitizeForFirestore,
  shouldSkipSyncRecord,
  SYNC_STORE_NAMES,
  toFirestoreItemId,
  type SyncStoreName,
} from './cloudSyncHelpers';

interface SyncItemDoc {
  ownerId: string;
  storeName: SyncStoreName;
  entityId: string;
  revision: number;
  isDeleted: boolean;
  clientUpdatedAt: string;
  data: Record<string, unknown>;
}

const MAX_BATCH_OPS = 350;

let isApplyingRemote = false;

export function isApplyingRemoteCloudSync(): boolean {
  return isApplyingRemote;
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    setCachedCalendarAccessToken(credential.accessToken);
  }
  return result.user;
}

export async function signOutGoogle(): Promise<void> {
  clearCachedCalendarAccessToken();
  await signOut(auth);
}

/**
 * Ensures `/users/{uid}` exists before any `syncItems` writes (required by
 * `ownsParentUserProfile(userId)` in firestore.rules) and keeps synced profile fields up to date.
 */
export async function ensureUserSyncProfile(
  user: User,
  database: StudyOSDatabase = db,
): Promise<void> {
  const { meta, syncedPrefs } = await ensureInitialized(database);
  const path = `users/${user.uid}`;
  const ref = doc(firestoreDb, 'users', user.uid);

  const email = (user.email ?? 'user@studyos.local').slice(0, 254);
  const displayName = (user.displayName ?? '').slice(0, 120);
  const language = syncedPrefs.language === 'he' ? 'he' : 'en';
  const timezone = (syncedPrefs.timezone || DEFAULT_ISRAEL_TIMEZONE).slice(0, 64);
  const defaultPlaybackSpeed = normalizePlaybackSpeedForSync(syncedPrefs.defaultPlaybackSpeed);
  const includeOptionalInOverall = Boolean(syncedPrefs.includeOptionalInOverall);
  const customGeminiGemUrl = (syncedPrefs.customGeminiGemUrl ?? '').slice(0, 512);
  const activeSemesterId = (meta.activeSemesterId ?? '').slice(0, 128);
  const libraryRevision = Math.max(0, Number(meta.libraryRevision ?? 0));

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!exists) {
    try {
      await setDoc(ref, {
        ownerId: user.uid,
        email,
        displayName,
        language,
        timezone,
        defaultPlaybackSpeed,
        includeOptionalInOverall,
        customGeminiGemUrl,
        activeSemesterId,
        libraryRevision,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        email,
        displayName,
        language,
        timezone,
        defaultPlaybackSpeed,
        includeOptionalInOverall,
        customGeminiGemUrl,
        activeSemesterId,
        libraryRevision,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  // Record accountUid locally
  if (meta.accountUid !== user.uid) {
    await database.meta.put({ ...meta, accountUid: user.uid });
  }
}

function getDexieTable(database: StudyOSDatabase, storeName: SyncStoreName) {
  switch (storeName) {
    case 'academicYears':
      return database.academicYears;
    case 'semesters':
      return database.semesters;
    case 'courses':
      return database.courses;
    case 'modules':
      return database.modules;
    case 'topics':
      return database.topics;
    case 'assignments':
      return database.assignments;
    case 'videoAssets':
      return database.videoAssets;
    case 'importMappings':
      return database.importMappings;
    case 'topicProgress':
      return database.topicProgress;
    case 'resourceProgress':
      return database.resourceProgress;
    case 'exams':
      return database.exams;
    case 'revisionFlags':
      return database.revisionFlags;
    case 'bookmarks':
      return database.bookmarks;
    case 'mistakes':
      return database.mistakes;
    case 'courseTemplates':
      return database.courseTemplates;
    case 'syncedPrefs':
      return database.syncedPrefs;
  }
}

function recordFingerprint(record: Record<string, unknown>): string {
  return JSON.stringify(sanitizeForFirestore(record));
}

export interface CloudSyncSessionState {
  knownCloudItemIds: Set<string>;
  lastSyncedFingerprints: Map<string, string>;
}

export function createCloudSyncSessionState(): CloudSyncSessionState {
  return {
    knownCloudItemIds: new Set<string>(),
    lastSyncedFingerprints: new Map<string, string>(),
  };
}

/**
 * Pushes changed local IndexedDB records across all 16 synced stores to
 * `/users/{uid}/syncItems/{safeItemId}` using batched writes (chunked <= 350 ops).
 */
export async function pushLocalChangesToCloud(
  user: User,
  session: CloudSyncSessionState,
  database: StudyOSDatabase = db,
): Promise<{ pushedCount: number }> {
  await ensureUserSyncProfile(user, database);

  type PendingWrite = {
    itemId: string;
    storeName: SyncStoreName;
    entityId: string;
    revision: number;
    isDeleted: boolean;
    clientUpdatedAt: string;
    data: Record<string, unknown>;
    fingerprint: string;
    existsInCloud: boolean;
  };

  // Collect all demo course IDs first so neither demo courses nor any of their child records sync to cloud
  const allCourses = await database.courses.toArray();
  const demoCourseIds = new Set<string>(
    allCourses.filter((c) => c.isDemo === true).map((c) => c.id),
  );

  const pending: PendingWrite[] = [];

  for (const storeName of SYNC_STORE_NAMES) {
    const table = getDexieTable(database, storeName);
    const rows = (await table.toArray()) as unknown as Record<string, unknown>[];
    for (const row of rows) {
      const entityId = typeof row.id === 'string' ? row.id : '';
      if (!entityId || entityId.length > 200) continue;
      if (shouldSkipSyncRecord(storeName, row, demoCourseIds)) continue;

      const itemId = toFirestoreItemId(storeName, entityId);
      const cleanData = sanitizeForFirestore(row);
      const fingerprint = recordFingerprint(cleanData);
      if (session.lastSyncedFingerprints.get(itemId) === fingerprint) {
        continue;
      }

      pending.push({
        itemId,
        storeName,
        entityId,
        revision: getRecordRevision(cleanData),
        isDeleted: isRecordSoftDeleted(cleanData),
        clientUpdatedAt: getRecordUpdatedAt(cleanData).slice(0, 64),
        data: cleanData,
        fingerprint,
        existsInCloud: session.knownCloudItemIds.has(itemId),
      });
    }
  }

  if (pending.length === 0) {
    return { pushedCount: 0 };
  }

  for (let i = 0; i < pending.length; i += MAX_BATCH_OPS) {
    const chunk = pending.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(firestoreDb);

    for (const item of chunk) {
      const ref = doc(firestoreDb, 'users', user.uid, 'syncItems', item.itemId);
      if (item.existsInCloud) {
        batch.update(ref, {
          revision: item.revision,
          isDeleted: item.isDeleted,
          clientUpdatedAt: item.clientUpdatedAt,
          data: item.data,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ownerId: user.uid,
          storeName: item.storeName,
          entityId: item.entityId,
          revision: item.revision,
          isDeleted: item.isDeleted,
          clientUpdatedAt: item.clientUpdatedAt,
          data: item.data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const batchPath = `users/${user.uid}/syncItems`;
    try {
      await batch.commit();
      for (const item of chunk) {
        session.knownCloudItemIds.add(item.itemId);
        session.lastSyncedFingerprints.set(item.itemId, item.fingerprint);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, batchPath);
    }
  }

  return { pushedCount: pending.length };
}

const INITIAL_PAGE_SIZE = 500;
const MAX_INITIAL_PAGES = 10; // Up to 5,000 synced records across a full 4-year degree
const LIVE_LISTENER_LIMIT = 2500;

async function applyRemoteDocsToDexie(
  docs: QueryDocumentSnapshot[],
  session: CloudSyncSessionState,
  database: StudyOSDatabase,
): Promise<number> {
  let appliedCount = 0;
  for (const docSnap of docs) {
    const itemId = docSnap.id;
    const payload = docSnap.data() as Partial<SyncItemDoc>;
    session.knownCloudItemIds.add(itemId);

    if (!payload.storeName || !payload.data || typeof payload.data !== 'object') continue;
    if (!(SYNC_STORE_NAMES as readonly string[]).includes(payload.storeName)) continue;

    const storeName = payload.storeName;
    const remoteRecord = payload.data as Record<string, unknown>;
    const entityId = typeof remoteRecord.id === 'string' ? remoteRecord.id : payload.entityId;
    if (!entityId) continue;

    const table = getDexieTable(database, storeName);
    const localRecord = (await table.get(entityId as never)) as
      | Record<string, unknown>
      | undefined;

    const { winner, changedLocal } = mergeSyncedRecords(
      storeName,
      localRecord,
      remoteRecord,
    );

    if (changedLocal) {
      await table.put(winner as never);
      appliedCount += 1;
    }

    // Remember remote fingerprint if remote won so we do not echo-write it back
    if (changedLocal || !localRecord) {
      session.lastSyncedFingerprints.set(itemId, recordFingerprint(winner));
    }
  }
  return appliedCount;
}

/**
 * Hydrates all pages of `/users/{uid}/syncItems` (preventing truncation past 500 items),
 * then attaches ONE real-time listener processing incremental `docChanges()` without echo writes.
 */
export function subscribeCloudSync(
  user: User,
  session: CloudSyncSessionState,
  callbacks: {
    onInitialSnapshotReady: () => void;
    onRemoteApplied: (appliedCount: number) => void;
    onError: (message: string) => void;
  },
  database: StudyOSDatabase = db,
): Unsubscribe {
  const path = `users/${user.uid}/syncItems`;
  const colRef = collection(firestoreDb, 'users', user.uid, 'syncItems');

  let disposed = false;
  let liveUnsub: Unsubscribe | null = null;
  let initialSnapshotHandled = false;

  const start = async () => {
    try {
      // 1. Paginated full hydration so libraries > 500 items never truncate or re-create existing docs
      isApplyingRemote = true;
      let totalInitialApplied = 0;
      let lastCursor: QueryDocumentSnapshot<DocumentData> | null = null;
      for (let page = 0; page < MAX_INITIAL_PAGES; page += 1) {
        if (disposed) return;
        const pageQuery: Query<DocumentData> = lastCursor
          ? query(
              colRef,
              where('ownerId', '==', user.uid),
              orderBy(documentId()),
              startAfter(lastCursor),
              limit(INITIAL_PAGE_SIZE),
            )
          : query(
              colRef,
              where('ownerId', '==', user.uid),
              orderBy(documentId()),
              limit(INITIAL_PAGE_SIZE),
            );
        const pageSnap: QuerySnapshot<DocumentData> = await getDocs(pageQuery);
        if (disposed) return;
        totalInitialApplied += await applyRemoteDocsToDexie(pageSnap.docs, session, database);
        if (pageSnap.docs.length < INITIAL_PAGE_SIZE) break;
        lastCursor = pageSnap.docs[pageSnap.docs.length - 1] ?? null;
        if (!lastCursor) break;
      }

      if (totalInitialApplied > 0) {
        broadcastTabEvent('data-mutated');
      }
      callbacks.onRemoteApplied(totalInitialApplied);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (!disposed) {
          callbacks.onError(
            wrapped instanceof Error ? wrapped.message : 'Cloud sync initial fetch failed.',
          );
        }
        return;
      }
    } finally {
      isApplyingRemote = false;
    }

    if (disposed) return;

    // 2. Attach real-time listener; process only added/modified docChanges on subsequent snapshots
    const liveQuery = query(
      colRef,
      where('ownerId', '==', user.uid),
      limit(LIVE_LISTENER_LIMIT),
    );

    liveUnsub = onSnapshot(
      liveQuery,
      async (snapshot) => {
        if (disposed) return;
        let notifyInitialReady = false;
        try {
          isApplyingRemote = true;
          const docsToProcess = initialSnapshotHandled
            ? snapshot
                .docChanges()
                .filter((ch) => ch.type === 'added' || ch.type === 'modified')
                .map((ch) => ch.doc)
            : snapshot.docs;

          const appliedCount = await applyRemoteDocsToDexie(docsToProcess, session, database);

          if (appliedCount > 0) {
            broadcastTabEvent('data-mutated');
            callbacks.onRemoteApplied(appliedCount);
          }

          if (!initialSnapshotHandled) {
            initialSnapshotHandled = true;
            notifyInitialReady = true;
          }
        } catch (err) {
          callbacks.onError(
            err instanceof Error ? err.message : 'Failed to apply cloud sync update.',
          );
        } finally {
          isApplyingRemote = false;
        }

        // Notify AFTER isApplyingRemote resets so initial offline-push is never skipped
        if (notifyInitialReady && !disposed) {
          callbacks.onInitialSnapshotReady();
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          if (!disposed) {
            callbacks.onError(
              wrapped instanceof Error ? wrapped.message : 'Cloud sync permission error.',
            );
          }
        }
      },
    );
  };

  void start();

  return () => {
    disposed = true;
    liveUnsub?.();
    liveUnsub = null;
  };
}
