export type LanguageCode = 'en' | 'he';

export type SemesterKind = 'semester_a' | 'semester_b' | 'summer' | 'custom';

export type ResourceKind =
  | 'lecture'
  | 'explanation'
  | 'visualization'
  | 'example'
  | 'proof'
  | 'revision'
  | 'website'
  | 'pdf'
  | 'textbook';

export type ResourcePriority = 'essential' | 'recommended' | 'optional';

export type VerificationStatus = 'unknown' | 'source_checked' | 'needs_link';

export type MasteryLevel = 0 | 1 | 2 | 3 | 4;
export type PracticeLevel = 0 | 1 | 2 | 3;
export type TopicDifficulty = 1 | 2 | 3; // 1 = Easy, 2 = Moderate, 3 = Hard
export type ExamImportance = 1 | 2 | 3; // 1 = Low, 2 = Standard, 3 = High
export type TopicCoverageStatus =
  | 'covered'
  | 'partial'
  | 'missing_resources'
  | 'unverified'
  | 'outside_syllabus';
export type ManualCompletionOverride = 'auto' | 'manual_complete' | 'manual_incomplete';
export type ExamType = 'moed_a' | 'moed_b' | 'midterm' | 'quiz' | 'final' | 'custom';
export type FlagTargetKind = 'course' | 'module' | 'topic' | 'assignment' | 'timestamp';

export type CourseColorToken =
  | 'steel'
  | 'teal'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose';

export const COURSE_COLOR_TOKENS: readonly CourseColorToken[] = [
  'steel',
  'teal',
  'indigo',
  'emerald',
  'amber',
  'rose',
] as const;

export const RESOURCE_KINDS: readonly ResourceKind[] = [
  'lecture',
  'explanation',
  'visualization',
  'example',
  'proof',
  'revision',
  'website',
  'pdf',
  'textbook',
] as const;

export const RESOURCE_PRIORITIES: readonly ResourcePriority[] = [
  'essential',
  'recommended',
  'optional',
] as const;

export const VERIFICATION_STATUSES: readonly VerificationStatus[] = [
  'unknown',
  'source_checked',
  'needs_link',
] as const;

export const EXAM_TYPES: readonly ExamType[] = [
  'moed_a',
  'moed_b',
  'midterm',
  'quiz',
  'final',
  'custom',
] as const;

export const TOPIC_COVERAGE_STATUSES: readonly TopicCoverageStatus[] = [
  'covered',
  'partial',
  'missing_resources',
  'unverified',
  'outside_syllabus',
] as const;

export interface InstallationMeta {
  id: 'singleton';
  schemaVersion: number;
  backupFormatVersion: '1.0';
  installationGeneration: string;
  deviceId: string;
  accountUid: string | null;
  lastSyncedGeneration: number;
  libraryRevision: number;
  activeSemesterId: string | null;
  demoDismissed: boolean;
  lastBackupExportAt: string | null;
  lastBackupVerifiedAt: string | null;
  lastRestoreDrillAt: string | null;
  lastExamSyncAt?: string | null;
  selectedExamCalendarName?: string | null;
  changesSinceLastBackup: number;
}

export interface AcademicYear {
  id: string;
  name: string;
  order: number;
  isArchived: boolean;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Semester {
  id: string;
  academicYearId: string;
  name: string;
  kind: SemesterKind;
  order: number;
  isArchived: boolean;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ExternalLink {
  title: string;
  url: string | null;
}

export interface CourseInstance {
  id: string;
  semesterId: string;
  externalId: string | null;
  code: string | null; // Always string to preserve leading zeros e.g. "0300141"
  title: string;
  titleEn?: string;
  titleHe?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  lecturer?: string;
  credits?: number;
  colorToken: CourseColorToken;
  moodleUrl: string | null;
  links: ExternalLink[];
  prerequisitesText: string[];
  isDemo: boolean;
  isArchived: boolean;
  order: number;
  courseRevision: number;
  activeContentVersionId: string;
  localOverrides: string[];
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ModuleRecord {
  id: string;
  courseInstanceId: string;
  externalId: string;
  title: string;
  titleEn?: string;
  titleHe?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  weeks: number[];
  objectives: string[];
  syllabusOrder: number;
  recommendedOrder?: number;
  origin: 'imported' | 'manual';
  isArchived: boolean;
  localOverrides: string[];
}

export interface TopicRecord {
  id: string;
  courseInstanceId: string;
  moduleId: string;
  parentTopicId: string | null;
  externalId: string;
  title: string;
  titleEn?: string;
  titleHe?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  weeks: number[];
  objectives: string[];
  prerequisiteTopicIds: string[];
  syllabusOrder: number;
  recommendedOrder?: number;
  coverageStatus?: TopicCoverageStatus | null; // Optional manual verification/override
  difficulty?: TopicDifficulty | null; // Independent of conceptual mastery
  examImportance?: ExamImportance | null; // Independent of conceptual mastery
  origin: 'imported' | 'manual';
  isArchived: boolean;
  localOverrides: string[];
}

export interface VideoChapter {
  timeSeconds: number;
  title: string;
  titleEn?: string;
  titleHe?: string;
}

export interface AssignmentTarget {
  targetRevisionId: string;
  assetId: string | null;
  url: string | null;
  youtubeVideoId: string | null;
  durationSeconds: number | null; // null = unknown, never 0
  startSeconds: number | null;
  endSeconds: number | null;
  launchOffsetSeconds: number | null;
  chapters: VideoChapter[];
  verification: VerificationStatus;
  createdAt: string;
  archivedAt: string | null;
}

export interface ResourceAssignment {
  id: string;
  courseInstanceId: string;
  moduleId: string;
  topicId: string;
  externalId: string;
  title: string;
  titleEn?: string;
  titleHe?: string;
  originalTitle?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  weeks: number[];
  objectives: string[];
  kind: ResourceKind;
  priority: ResourcePriority;
  alternativeToAssignmentId: string | null;
  lecturer?: string;
  channel?: string;
  language?: string;
  source?: string;
  syllabusOrder: number;
  recommendedOrder?: number;
  currentTarget: AssignmentTarget;
  archivedTargets: AssignmentTarget[];
  origin: 'imported' | 'manual';
  isArchived: boolean;
  localOverrides: string[];
}

export interface VideoAsset {
  id: string;
  provider: 'youtube';
  videoId: string;
  canonicalUrl: string;
  knownDurationSeconds: number | null;
  channel?: string;
  updatedAt: string;
}

export interface ImportMapping {
  id: string;
  courseInstanceId: string;
  entityKind: 'course' | 'module' | 'topic' | 'assignment';
  externalId: string;
  internalId: string;
  lastAcceptedSource: Record<string, unknown>;
  updatedAt: string;
}

export interface TopicProgress {
  id: string;
  courseInstanceId: string;
  topicId: string;
  masteryLevel: MasteryLevel;
  practiceLevel: PracticeLevel;
  firstStudiedAt: string | null;
  lastStudiedAt: string | null;
  lastPracticedAt: string | null;
  lastReviewedAt: string | null;
  masteryUpdatedAt: string | null;
  substitutedPrimaryMap: Record<string, string>;
  revision: number;
  updatedAt: string;
}

export interface ResourceProgress {
  id: string;
  courseInstanceId: string;
  assignmentId: string;
  targetRevisionId: string;
  resetGeneration: number;
  watchedIntervals: [number, number][];
  resumeSeconds: number;
  manualOverride: ManualCompletionOverride;
  lastWatchedAt: string | null;
  revision: number;
  updatedAt: string;
}

export interface ExamRecord {
  id: string;
  courseInstanceId: string;
  type: ExamType;
  customLabel?: string;
  date: string; // YYYY-MM-DD (date-only)
  time: string | null; // Optional HH:mm
  moedBAttending: boolean;
  isCompleted: boolean;
  completedAt: string | null;
  // Non-destructive Exam Focus Mode syllabus scoping
  includedModuleIds?: string[] | null; // null/undefined = all active modules
  excludedTopicIds?: string[];
  // Optional Google Calendar / .ics / Gemini import sync metadata
  externalCalendarEventId?: string | null;
  externalCalendarId?: string | null;
  syncStatus?: 'local' | 'imported' | 'rescheduled' | 'cancelled';
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CourseTemplateTopic {
  title: string;
  titleHe?: string;
  aliases: string[];
  difficulty?: TopicDifficulty | null;
  examImportance?: ExamImportance | null;
  resourceCategories: Array<{
    title: string;
    kind: ResourceKind;
    priority: ResourcePriority;
  }>;
}

export interface CourseTemplateModule {
  title: string;
  titleHe?: string;
  topics: CourseTemplateTopic[];
}

export interface CourseTemplate {
  id: string;
  name: string;
  description?: string;
  defaultCredits?: number;
  defaultColorToken: CourseColorToken;
  preferredResourceCategories: ResourceKind[];
  modules: CourseTemplateModule[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface StudySessionTask {
  id: string;
  courseInstanceId: string;
  courseTitle: string;
  courseTitleHe?: string;
  courseCode: string | null;
  moduleId: string;
  topicId: string;
  topicTitle: string;
  topicTitleHe?: string;
  actualVideoMinutes: number | null; // null if unknown/no video
  estimatedPracticeMinutes: number;
  totalEstimatedMinutes: number;
  reasons: string[];
  reasonsHe: string[];
  priorityScore: number;
  primaryResourceId: string | null;
  primaryResourceTitle: string | null;
  status: 'pending' | 'completed' | 'skipped';
}

export interface StudySessionState {
  id: string;
  targetMinutes: number;
  examId: string | null;
  createdAt: string;
  updatedAt: string;
  accepted: boolean;
  tasks: StudySessionTask[];
}

export interface RevisionFlag {
  id: string;
  courseInstanceId: string;
  targetKind: FlagTargetKind;
  targetId: string;
  targetRevisionId: string | null;
  timestampSeconds: number | null;
  label: string | null;
  isReviewed: boolean;
  reviewedAt: string | null;
  createdAt: string;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface BookmarkRecord {
  id: string;
  courseInstanceId: string;
  targetKind: 'topic' | 'assignment' | 'timestamp';
  targetId: string;
  targetRevisionId: string | null;
  timestampSeconds: number | null;
  label: string | null;
  createdAt: string;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface MistakeRecord {
  id: string;
  courseInstanceId: string;
  topicId: string | null;
  title: string;
  questionRef: string;
  whatWentWrong: string;
  correctReasoning: string;
  formulaLatex: string | null;
  linkedAssignmentId: string | null;
  timestampSeconds: number | null;
  tags: string[];
  isResolved: boolean;
  lastReviewedAt: string | null;
  createdAt: string;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
}

export type ActivityEventType =
  | 'mastery_up'
  | 'mastery_changed'
  | 'practice_updated'
  | 'topic_reviewed'
  | 'resource_completed'
  | 'exam_completed';

export interface StudyActivityEvent {
  id: string;
  localDate: string; // YYYY-MM-DD in Asia/Jerusalem
  eventType: ActivityEventType;
  courseInstanceId: string;
  entityId: string;
  fromValue?: number;
  toValue?: number;
  createdAt: string;
}

export interface PromptTemplateOverrides {
  research?: string | null;
  verification?: string | null;
  formatting?: string | null;
  jsonFix?: string | null;
  calendarExams?: string | null;
}

export interface SyncedPreferences {
  id: 'singleton';
  language: LanguageCode;
  timezone: string;
  defaultPlaybackSpeed: 1 | 1.25 | 1.5 | 1.75 | 2;
  includeOptionalInOverall: boolean;
  dailyTopicGoal: number;
  weeklyMasteryGoal: number;
  promptTemplates?: PromptTemplateOverrides;
  customGeminiGemUrl?: string | null;
  favoriteLecturers?: string[];
  revision: number;
  updatedAt: string;
}

export interface DeviceLocalPreferences {
  id: 'singleton';
  preferredPlaybackMode: 'auto' | 'embedded' | 'external' | 'remember';
  lastUsedPlaybackMode: 'embedded' | 'external';
  youtubeEmbedMode: 'standard' | 'nocookie'; // 'standard' uses youtube.com/embed so browser YouTube Premium sessions apply
  desktopLayout: 'three_pane' | 'theater';
  sidebarCollapsed: boolean;
  hideCompleted: boolean;
  essentialOnly: boolean;
  reducedMotionOverride: 'system' | 'reduce';
  activeStudySession?: StudySessionState | null;
}

export interface SyncOutboxItem {
  opId: string;
  installationGeneration: string;
  entityType: string;
  entityId: string;
  action: 'upsert' | 'delete' | 'publish_course';
  baseRevision: number;
  payload: unknown;
  status: 'pending' | 'in_flight' | 'conflict' | 'failed';
  conflictRemoteSnapshot?: unknown;
  retryCount: number;
  lastError: string | null;
  createdAt: string;
}

export interface ImportReceipt {
  id: string;
  courseInstanceId: string;
  sourceMethod: 'ai_conversation' | 'json_paste' | 'json_file' | 'module_batch';
  mode: 'create' | 'update' | 'append_modules' | 'duplicate';
  counts: {
    modules: number;
    topics: number;
    assignments: number;
    warnings: number;
    needsLink: number;
  };
  warnings: string[];
  createdAt: string;
}

export interface BackupRecordCounts {
  academicYears: number;
  semesters: number;
  courses: number;
  modules: number;
  topics: number;
  assignments: number;
  videoAssets: number;
  importMappings: number;
  topicProgress: number;
  resourceProgress: number;
  exams: number;
  revisionFlags: number;
  bookmarks: number;
  studyActivity: number;
}

export interface BackupDataPayload {
  activeSemesterId: string | null;
  demoDismissed: boolean;
  academicYears: AcademicYear[];
  semesters: Semester[];
  courses: CourseInstance[];
  modules: ModuleRecord[];
  topics: TopicRecord[];
  assignments: ResourceAssignment[];
  videoAssets: VideoAsset[];
  importMappings: ImportMapping[];
  topicProgress: TopicProgress[];
  resourceProgress: ResourceProgress[];
  exams: ExamRecord[];
  revisionFlags: RevisionFlag[];
  bookmarks: BookmarkRecord[];
  studyActivity: StudyActivityEvent[];
  courseTemplates?: CourseTemplate[];
  mistakes?: MistakeRecord[];
  syncedPrefs: SyncedPreferences | null;
}

export interface BackupManifest {
  backupFormatVersion: '1.0';
  appVersion: string;
  schemaVersion: number;
  exportedAt: string;
  sourceDeviceId: string;
  recordCounts: BackupRecordCounts;
  sha256Checksum: string;
}

export interface BackupEnvelope {
  kind: 'studyos-backup';
  manifest: BackupManifest;
  data: BackupDataPayload;
}

export interface BackupVerificationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  manifest: BackupManifest | null;
  counts: BackupRecordCounts | null;
}
