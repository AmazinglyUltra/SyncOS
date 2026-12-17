import Dexie, { type EntityTable } from 'dexie';
import type {
  AcademicYear,
  BookmarkRecord,
  CourseInstance,
  CourseTemplate,
  DeviceLocalPreferences,
  ExamRecord,
  ImportMapping,
  ImportReceipt,
  InstallationMeta,
  MistakeRecord,
  ModuleRecord,
  ResourceAssignment,
  ResourceProgress,
  RevisionFlag,
  Semester,
  StudyActivityEvent,
  SyncedPreferences,
  SyncOutboxItem,
  TopicProgress,
  TopicRecord,
  VideoAsset,
} from '../domain/types';
import { DEFAULT_ISRAEL_TIMEZONE } from '../domain/dates/israelCalendar';
import { normalizeAcademicYearName } from '../domain/dates/academicFormat';

export const APP_VERSION = '0.3.1';
export const CURRENT_DB_SCHEMA_VERSION = 3;
export const DEFAULT_LOCAL_DB_NAME = 'studyos_dev_local';

export class StudyOSDatabase extends Dexie {
  meta!: EntityTable<InstallationMeta, 'id'>;
  academicYears!: EntityTable<AcademicYear, 'id'>;
  semesters!: EntityTable<Semester, 'id'>;
  courses!: EntityTable<CourseInstance, 'id'>;
  modules!: EntityTable<ModuleRecord, 'id'>;
  topics!: EntityTable<TopicRecord, 'id'>;
  assignments!: EntityTable<ResourceAssignment, 'id'>;
  videoAssets!: EntityTable<VideoAsset, 'id'>;
  importMappings!: EntityTable<ImportMapping, 'id'>;
  topicProgress!: EntityTable<TopicProgress, 'id'>;
  resourceProgress!: EntityTable<ResourceProgress, 'id'>;
  exams!: EntityTable<ExamRecord, 'id'>;
  revisionFlags!: EntityTable<RevisionFlag, 'id'>;
  bookmarks!: EntityTable<BookmarkRecord, 'id'>;
  studyActivity!: EntityTable<StudyActivityEvent, 'id'>;
  syncedPrefs!: EntityTable<SyncedPreferences, 'id'>;
  devicePrefs!: EntityTable<DeviceLocalPreferences, 'id'>;
  syncOutbox!: EntityTable<SyncOutboxItem, 'opId'>;
  importReceipts!: EntityTable<ImportReceipt, 'id'>;
  courseTemplates!: EntityTable<CourseTemplate, 'id'>;
  mistakes!: EntityTable<MistakeRecord, 'id'>;

  constructor(name: string = DEFAULT_LOCAL_DB_NAME) {
    super(name);
    const baseStores = {
      meta: 'id',
      academicYears: 'id, order, isArchived, deletedAt',
      semesters: 'id, academicYearId, order, isArchived, deletedAt',
      courses: 'id, semesterId, code, isArchived, deletedAt',
      modules: 'id, courseInstanceId, [courseInstanceId+syllabusOrder]',
      topics: 'id, courseInstanceId, moduleId, parentTopicId',
      assignments: 'id, courseInstanceId, topicId, moduleId, priority',
      videoAssets: 'id, videoId',
      importMappings: 'id, courseInstanceId, [courseInstanceId+entityKind]',
      topicProgress: 'id, courseInstanceId, topicId, masteryLevel, practiceLevel',
      resourceProgress: 'id, courseInstanceId, assignmentId, [assignmentId+targetRevisionId]',
      exams: 'id, courseInstanceId, date, isCompleted, deletedAt',
      revisionFlags: 'id, courseInstanceId, targetId, isReviewed, deletedAt',
      bookmarks: 'id, courseInstanceId, targetId, deletedAt',
      studyActivity: 'id, localDate, courseInstanceId, eventType',
      syncedPrefs: 'id',
      devicePrefs: 'id',
      syncOutbox: 'opId, status, entityType, createdAt',
      importReceipts: 'id, courseInstanceId, createdAt',
    };
    this.version(1).stores(baseStores);
    const v2Stores = {
      ...baseStores,
      courseTemplates: 'id, name, deletedAt',
    };
    this.version(2).stores(v2Stores);
    this.version(3).stores({
      ...v2Stores,
      mistakes: 'id, courseInstanceId, topicId, isResolved, deletedAt',
    });
  }
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createStudyOSDatabase(name: string = DEFAULT_LOCAL_DB_NAME): StudyOSDatabase {
  return new StudyOSDatabase(name);
}

export const db = createStudyOSDatabase(DEFAULT_LOCAL_DB_NAME);

export interface TabSyncMessage {
  type: 'data-mutated' | 'restore-completed' | 'upgrade-required';
  installationGeneration?: string;
  sourceTabId: string;
  timestamp: string;
}

const TAB_ID = createId();
let channel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel('studyos-tab-coordination');
  }
  return channel;
}

export function broadcastTabEvent(
  type: TabSyncMessage['type'],
  installationGeneration?: string,
): void {
  try {
    getBroadcastChannel()?.postMessage({
      type,
      installationGeneration,
      sourceTabId: TAB_ID,
      timestamp: new Date().toISOString(),
    } satisfies TabSyncMessage);
  } catch {
    // Ignore broadcast failures in restricted contexts
  }
}

export function subscribeTabEvents(handler: (msg: TabSyncMessage) => void): () => void {
  const ch = getBroadcastChannel();
  if (!ch) return () => {};
  const listener = (event: MessageEvent<TabSyncMessage>) => {
    if (event.data && event.data.sourceTabId !== TAB_ID) {
      handler(event.data);
    }
  };
  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}

export async function ensureInitialized(database: StudyOSDatabase = db): Promise<{
  meta: InstallationMeta;
  syncedPrefs: SyncedPreferences;
  devicePrefs: DeviceLocalPreferences;
}> {
  return database.transaction(
    'rw',
    database.meta,
    database.syncedPrefs,
    database.devicePrefs,
    database.academicYears,
    async () => {
      const now = new Date().toISOString();
      let meta = await database.meta.get('singleton');
      if (!meta) {
        meta = {
          id: 'singleton',
          schemaVersion: CURRENT_DB_SCHEMA_VERSION,
          backupFormatVersion: '1.0',
          installationGeneration: createId(),
          deviceId: createId(),
          accountUid: null,
          lastSyncedGeneration: 0,
          libraryRevision: 0,
          activeSemesterId: null,
          demoDismissed: false,
          lastBackupExportAt: null,
          lastBackupVerifiedAt: null,
          lastRestoreDrillAt: null,
          changesSinceLastBackup: 0,
        };
        await database.meta.put(meta);
      } else if (meta.schemaVersion > CURRENT_DB_SCHEMA_VERSION) {
        // L7: Refuse to silently open or overwrite a newer database schema on rollback
        throw new Error(
          `Database schema v${meta.schemaVersion} is newer than supported v${CURRENT_DB_SCHEMA_VERSION}. Please update StudyOS before opening.`,
        );
      } else if (meta.schemaVersion < CURRENT_DB_SCHEMA_VERSION) {
        // Safe forward migration marker update
        meta = { ...meta, schemaVersion: CURRENT_DB_SCHEMA_VERSION };
        await database.meta.put(meta);
      }

      let syncedPrefs = await database.syncedPrefs.get('singleton');
      if (!syncedPrefs) {
        syncedPrefs = {
          id: 'singleton',
          language: 'en',
          timezone: DEFAULT_ISRAEL_TIMEZONE,
          defaultPlaybackSpeed: 1,
          includeOptionalInOverall: false,
          dailyTopicGoal: 2,
          weeklyMasteryGoal: 5,
          revision: 1,
          updatedAt: now,
        };
        await database.syncedPrefs.put(syncedPrefs);
      }

      let devicePrefs = await database.devicePrefs.get('singleton');
      if (!devicePrefs) {
        devicePrefs = {
          id: 'singleton',
          preferredPlaybackMode: 'auto',
          lastUsedPlaybackMode: 'embedded',
          youtubeEmbedMode: 'standard',
          desktopLayout: 'three_pane',
          sidebarCollapsed: false,
          hideCompleted: false,
          essentialOnly: false,
          reducedMotionOverride: 'system',
        };
        await database.devicePrefs.put(devicePrefs);
      }

      // Idempotent upgrade: normalize legacy seeded year names ("Year 1 · 2026–2027 · תשפ״ז" -> "Year 1")
      const allYears = await database.academicYears.toArray();
      const yearsToUpdate = allYears
        .filter((y) => y.deletedAt === null)
        .map((y) => {
          const clean = normalizeAcademicYearName(y.name);
          if (clean && clean !== y.name) {
            return { ...y, name: clean, updatedAt: now, revision: y.revision + 1 };
          }
          return null;
        })
        .filter((y): y is AcademicYear => y !== null);
      if (yearsToUpdate.length > 0) {
        await database.academicYears.bulkPut(yearsToUpdate);
      }

      return { meta, syncedPrefs, devicePrefs };
    },
  );
}
