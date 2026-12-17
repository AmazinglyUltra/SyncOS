import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CalendarClock,
  Check,
  Clock,
  Focus,
  Plus,
  RefreshCw,
  ShieldCheck,
  SkipForward,
  Target,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import {
  loadSceYear1Sample,
  setActiveSemester,
  updateDevicePreferences,
  updateSyncedPreferences,
} from '../../storage/repositories/academicRepo';
import {
  DEFAULT_ISRAEL_TIMEZONE,
  formatCalendarDateDisplay,
  getExamCountdown,
  isExamActiveInCountdown,
  sortExamsChronologically,
} from '../../domain/dates/israelCalendar';
import { formatYearSemester, normalizeAcademicYearName } from '../../domain/dates/academicFormat';
import { computeMasteryProgression } from '../../domain/coverage/coverageEngine';
import { generateStudySessionPlan } from '../../domain/planner/studySessionPlanner';
import {
  computeExamDailyPace,
  computeWorkloadSummary,
  formatDurationCompact,
} from '../../domain/workload/workloadCalculator';
import type {
  MasteryLevel,
  PracticeLevel,
  ResourceProgress,
  StudySessionState,
} from '../../domain/types';
import {
  COURSE_TOKEN_META,
  Ltr,
  MasteryDistributionBar,
  MetaDot,
  PrimaryButton,
  SecondaryButton,
} from '../../ui/Primitives';
import { QuickProgressControls } from '../../ui/QuickProgressControls';
import { StudyActivityHeatmap } from '../../ui/StudyActivityHeatmap';

const PRESET_DURATIONS = [15, 30, 60, 90, 120] as const;
const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;

export function DashboardPage() {
  const { t, lang, meta, syncedPrefs, devicePrefs, openAddCourseModal, showToast } = useApp();
  const navigate = useNavigate();
  const tz = syncedPrefs?.timezone ?? DEFAULT_ISRAEL_TIMEZONE;

  const years = useLiveQuery(
    () => db.academicYears.filter((y) => y.deletedAt === null).sortBy('order'),
    [],
  );
  const semesters = useLiveQuery(
    () => db.semesters.filter((s) => s.deletedAt === null).sortBy('order'),
    [],
  );
  const courses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null).sortBy('order'),
    [],
  );
  const modules = useLiveQuery(() => db.modules.filter((m) => !m.isArchived).toArray(), []);
  const topics = useLiveQuery(() => db.topics.filter((tp) => !tp.isArchived).toArray(), []);
  const assignments = useLiveQuery(() => db.assignments.filter((a) => !a.isArchived).toArray(), []);
  const topicProgress = useLiveQuery(() => db.topicProgress.toArray(), []);
  const resourceProgress = useLiveQuery(() => db.resourceProgress.toArray(), []);
  const exams = useLiveQuery(() => db.exams.filter((e) => e.deletedAt === null).toArray(), []);
  const revisionFlags = useLiveQuery(
    () => db.revisionFlags.filter((f) => f.deletedAt === null).toArray(),
    [],
  );
  const studyActivity = useLiveQuery(() => db.studyActivity.toArray(), []);

  // Study Session Planner UI state
  const [targetMinutes, setTargetMinutes] = useState<number>(60);
  const [customMinutes, setCustomMinutes] = useState<string>('');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [draftSession, setDraftSession] = useState<StudySessionState | null>(null);
  const [excludedTopicIds, setExcludedTopicIds] = useState<string[]>([]);

  const isLoading =
    !years ||
    !semesters ||
    !courses ||
    !modules ||
    !topics ||
    !assignments ||
    !topicProgress ||
    !resourceProgress ||
    !exams ||
    !revisionFlags ||
    !studyActivity;

  const activeSemester = useMemo(() => {
    if (!semesters || semesters.length === 0) return null;
    return (
      semesters.find((s) => s.id === meta?.activeSemesterId) ??
      semesters.find((s) => !s.isArchived) ??
      semesters[0] ??
      null
    );
  }, [semesters, meta?.activeSemesterId]);

  const activeYear = useMemo(() => {
    if (!activeSemester || !years) return null;
    return years.find((y) => y.id === activeSemester.academicYearId) ?? null;
  }, [activeSemester, years]);

  const activeCourses = useMemo(() => {
    if (!courses || !activeSemester) return [];
    return courses.filter((c) => c.semesterId === activeSemester.id && !c.isArchived);
  }, [courses, activeSemester]);

  const courseMap = useMemo(() => {
    const m = new Map<string, NonNullable<typeof courses>[number]>();
    for (const c of courses ?? []) m.set(c.id, c);
    return m;
  }, [courses]);

  const upcomingExams = useMemo(() => {
    if (!exams) return [];
    const activeOnly = exams.filter(
      (e) => isExamActiveInCountdown(e) && courseMap.has(e.courseInstanceId),
    );
    return sortExamsChronologically(activeOnly).slice(0, 6);
  }, [exams, courseMap]);

  const nextExamByCourse = useMemo(() => {
    const m = new Map<string, NonNullable<typeof exams>[number]>();
    for (const ex of upcomingExams) {
      if (!m.has(ex.courseInstanceId)) m.set(ex.courseInstanceId, ex);
    }
    return m;
  }, [upcomingExams]);

  const progressByTopic = useMemo(() => {
    const m = new Map<string, { mastery: MasteryLevel; practice: PracticeLevel }>();
    for (const p of topicProgress ?? []) {
      m.set(p.topicId, { mastery: p.masteryLevel, practice: p.practiceLevel });
    }
    return m;
  }, [topicProgress]);

  const courseStats = useMemo(() => {
    const map = new Map<
      string,
      { total: number; confidentOrMastered: number; counts: Record<MasteryLevel, number> }
    >();
    for (const c of courses ?? []) {
      map.set(c.id, {
        total: 0,
        confidentOrMastered: 0,
        counts: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 },
      });
    }
    for (const tp of topics ?? []) {
      const entry = map.get(tp.courseInstanceId);
      if (!entry) continue;
      const lvl = progressByTopic.get(tp.id)?.mastery ?? 0;
      entry.total += 1;
      entry.counts[lvl] += 1;
      if (lvl >= 3) entry.confidentOrMastered += 1;
    }
    return map;
  }, [courses, topics, progressByTopic]);

  const semesterAggregate = useMemo(() => {
    let totalCredits = 0;
    let totalTopics = 0;
    let confidentTopics = 0;
    const counts: Record<MasteryLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const c of activeCourses) {
      if (typeof c.credits === 'number') totalCredits += c.credits;
      const st = courseStats.get(c.id);
      if (!st) continue;
      totalTopics += st.total;
      confidentTopics += st.confidentOrMastered;
      for (const lvl of [0, 1, 2, 3, 4] as MasteryLevel[]) {
        counts[lvl] += st.counts[lvl];
      }
    }
    return { totalCredits, totalTopics, confidentTopics, counts };
  }, [activeCourses, courseStats]);

  const progression = useMemo(() => {
    if (!semesters || !courses || !modules || !topics || !topicProgress || !studyActivity) {
      return null;
    }
    return computeMasteryProgression({
      semesters,
      activeSemesterId: activeSemester?.id ?? null,
      courses,
      modules,
      topics,
      topicProgress,
      studyActivity,
    });
  }, [semesters, activeSemester?.id, courses, modules, topics, topicProgress, studyActivity]);

  const needsBackupReminder = useMemo(() => {
    if (!meta || (courses?.length ?? 0) === 0) return false;
    if (meta.changesSinceLastBackup >= 15) return true;
    if (!meta.lastBackupExportAt) return meta.changesSinceLastBackup >= 5;
    const days = (Date.now() - Date.parse(meta.lastBackupExportAt)) / 86_400_000;
    return days >= 7 && meta.changesSinceLastBackup > 0;
  }, [meta, courses]);

  const playbackSpeed = syncedPrefs?.defaultPlaybackSpeed ?? 1;

  const semesterWorkload = useMemo(() => {
    if (!assignments || !resourceProgress || activeCourses.length === 0) return null;
    const activeIds = new Set(activeCourses.map((c) => c.id));
    const semAssignments = assignments.filter((a) => activeIds.has(a.courseInstanceId));
    const rpMap = new Map<string, ResourceProgress>();
    for (const rp of resourceProgress) {
      rpMap.set(`${rp.assignmentId}::${rp.targetRevisionId}`, rp);
    }
    const summary = computeWorkloadSummary({
      assignments: semAssignments,
      resourceProgressByKey: rpMap,
      playbackSpeed,
      includeOptional: syncedPrefs?.includeOptionalInOverall ?? false,
    });

    let nextExamPace: {
      examId: string;
      courseTitle: string;
      examLabel: string;
      daysLeft: number;
      isToday: boolean;
      minutesPerDay: number;
      remainingMinutes: number;
      unknownCount: number;
    } | null = null;
    const nextExam = upcomingExams.find((ex) => {
      const cd = getExamCountdown(ex.date, new Date(), tz);
      return cd.state === 'today' || cd.state === 'upcoming';
    });
    if (nextExam) {
      const exCourse = courseMap.get(nextExam.courseInstanceId);
      const exAssignments = assignments.filter((a) => a.courseInstanceId === nextExam.courseInstanceId);
      const exSummary = computeWorkloadSummary({
        assignments: exAssignments,
        resourceProgressByKey: rpMap,
        playbackSpeed,
      });
      const cd = getExamCountdown(nextExam.date, new Date(), tz);
      const pace = computeExamDailyPace(exSummary, Math.max(1, cd.daysRemaining));
      nextExamPace = {
        examId: nextExam.id,
        courseTitle:
          lang === 'he' && exCourse?.titleHe ? exCourse.titleHe : (exCourse?.title ?? 'Exam'),
        examLabel:
          nextExam.type === 'custom' && nextExam.customLabel
            ? nextExam.customLabel
            : t.examTypes[nextExam.type],
        daysLeft: cd.daysRemaining,
        isToday: cd.state === 'today',
        minutesPerDay: pace.minutesPerDayAtSpeed,
        remainingMinutes: pace.remainingEssentialMinutesAtSpeed,
        unknownCount: pace.unknownEssentialCount,
      };
    }

    return { summary, nextExamPace };
  }, [
    assignments,
    resourceProgress,
    activeCourses,
    playbackSpeed,
    syncedPrefs?.includeOptionalInOverall,
    upcomingExams,
    courseMap,
    tz,
    lang,
    t.examTypes,
  ]);

  const displayedSession = draftSession ?? devicePrefs?.activeStudySession ?? null;

  function handleGeneratePlan(overrideExclude?: string[], overrideMinutes?: number) {
    if (
      !courses ||
      !modules ||
      !topics ||
      !topicProgress ||
      !assignments ||
      !resourceProgress ||
      !exams ||
      !revisionFlags
    ) {
      return;
    }
    const mins =
      overrideMinutes ??
      (customMinutes.trim() && Number(customMinutes) >= 10
        ? Number(customMinutes)
        : targetMinutes);
    const plan = generateStudySessionPlan({
      targetMinutes: mins,
      examId: selectedExamId || null,
      activeSemesterId: activeSemester?.id ?? null,
      courses,
      modules,
      topics,
      topicProgress,
      assignments,
      resourceProgress,
      exams,
      revisionFlags,
      playbackSpeed: syncedPrefs?.defaultPlaybackSpeed ?? 1,
      favoriteLecturers: syncedPrefs?.favoriteLecturers ?? [],
      excludeTopicIds: overrideExclude ?? excludedTopicIds,
      timezone: tz,
    });
    setDraftSession(plan);
  }

  async function handleAcceptSession() {
    if (!displayedSession) return;
    const accepted: StudySessionState = {
      ...displayedSession,
      accepted: true,
      updatedAt: new Date().toISOString(),
    };
    await updateDevicePreferences({ activeStudySession: accepted });
    setDraftSession(null);
    showToast(
      lang === 'he'
        ? 'תוכנית הלמידה נשמרה — ניתן להמשיך בכל עת'
        : 'Study session saved — will resume if interrupted',
      'success',
    );
  }

  async function handleTaskStatusChange(
    taskId: string,
    status: 'completed' | 'skipped' | 'pending',
  ) {
    if (!displayedSession) return;
    const next: StudySessionState = {
      ...displayedSession,
      updatedAt: new Date().toISOString(),
      tasks: displayedSession.tasks.map((tk) => (tk.id === taskId ? { ...tk, status } : tk)),
    };
    if (displayedSession.accepted) {
      await updateDevicePreferences({ activeStudySession: next });
      setDraftSession(null);
    } else {
      setDraftSession(next);
    }
  }

  async function handleClearSession() {
    setDraftSession(null);
    setExcludedTopicIds([]);
    if (devicePrefs?.activeStudySession) {
      await updateDevicePreferences({ activeStudySession: null });
    }
  }

  async function handleLoadSample() {
    try {
      await loadSceYear1Sample();
      showToast('Loaded SCE Year 1 sample structure', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load sample data', 'error');
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-2xl surface-panel animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 rounded-2xl surface-panel animate-pulse" />
          <div className="lg:col-span-5 h-72 rounded-2xl surface-panel animate-pulse" />
        </div>
      </div>
    );
  }

  // Full-Presence Onboarding Empty State (zero silent auto-seeding)
  if (courses.length === 0 && years.length === 0) {
    return (
      <div className="py-6 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 rounded-2xl surface-panel p-7 sm:p-10 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#60A5FA]">
                {lang === 'he' ? 'סביבת העבודה האקדמית שלך' : 'Academic Command Workspace'}
              </p>
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#F3F6FA] text-balance leading-[1.15]">
                {t.dashboard.emptyTitle}
              </h2>
              <p className="text-[15px] leading-relaxed text-[#9BA7B8] max-w-xl">
                {t.dashboard.emptyBody}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <PrimaryButton onClick={() => openAddCourseModal({ tab: 'json' })}>
                <Plus className="h-4 w-4" />
                <span>{t.actions.addCourse}</span>
              </PrimaryButton>

              <SecondaryButton onClick={() => navigate('/settings')}>
                <Upload className="h-4 w-4" />
                <span>{t.actions.restoreBackup}</span>
              </SecondaryButton>

              <SecondaryButton onClick={() => void handleLoadSample()}>
                <span>{t.actions.loadSample}</span>
              </SecondaryButton>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl surface-panel p-7 sm:p-8 flex flex-col justify-between">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#F3F6FA]">
                {lang === 'he' ? 'איך עובדים עם StudyOS' : 'How StudyOS Fits Your Semester'}
              </h3>
              <p className="text-xs text-[#8B98A8]">
                {lang === 'he'
                  ? 'סילבוס מלא, שליטה אמיתית, ומוכנות למבחנים בלי רעש.'
                  : 'Complete syllabus fidelity, honest mastery, and focused exam prep.'}
              </p>
            </div>

            <ol className="divide-y divide-white/[0.07] mt-5">
              <li className="py-4 first:pt-0 space-y-1">
                <div className="text-xs font-semibold text-[#F3F6FA]">
                  {lang === 'he' ? '01. מחקר וייבוא קורס דרך Gemini' : '01. Research & Import via Gemini'}
                </div>
                <p className="text-xs leading-relaxed text-[#9BA7B8]">
                  {lang === 'he'
                    ? 'העתק את פרומפט המחקר, צרף את הסילבוס הרשמי, והדבק את ה-JSON המאומת ישירות לקורס.'
                    : 'Copy the research prompt, attach your university syllabus in Gemini, and paste the verified JSON.'}
                </p>
              </li>
              <li className="py-4 space-y-1">
                <div className="text-xs font-semibold text-[#F3F6FA]">
                  {lang === 'he' ? '02. צפייה, תרגול ושליטה בנפרד' : '02. Separate Viewing from Mastery'}
                </div>
                <p className="text-xs leading-relaxed text-[#9BA7B8]">
                  {lang === 'he'
                    ? 'נגן YouTube מוטמע עוקב אחרי זמני צפייה ומהירות, בעוד ששליטה ותרגול עצמאי נרשמים ידנית.'
                    : 'Embedded YouTube tracks unique watched intervals at 1x–2x while conceptual mastery stays honestly self-verified.'}
                </p>
              </li>
              <li className="py-4 last:pb-0 space-y-1">
                <div className="text-xs font-semibold text-[#F3F6FA]">
                  {lang === 'he' ? '03. מיקוד מבחנים ויומן טעויות' : '03. Exam Focus & Mistake Journal'}
                </div>
                <p className="text-xs leading-relaxed text-[#9BA7B8]">
                  {lang === 'he'
                    ? 'תכנן סשנים לפי קרבת המועד א׳ ותעד טעויות תרגול עם נוסחאות LaTeX לחזרה מהירה.'
                    : 'Scope exact exam topics, follow your daily video pace, and drill past mistakes rendered in KaTeX.'}
                </p>
              </li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  const cleanActiveYear = activeYear ? normalizeAcademicYearName(activeYear.name) : '';
  const cleanActiveSemester = activeSemester?.name?.trim() ?? '';

  return (
    <div className="space-y-8">
      {/* Academic Context Header + Integrated Hairline KPI Strip */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#60A5FA]">{t.dashboard.activeSemester}</p>
            <h2 className="text-3xl sm:text-[2rem] font-semibold tracking-tight text-[#F3F6FA] leading-tight">
              {cleanActiveYear && cleanActiveSemester ? (
                <>
                  <span>{cleanActiveYear}</span>{' '}
                  <span className="px-1 font-light text-white/25">|</span>{' '}
                  <span>{cleanActiveSemester}</span>
                </>
              ) : (
                cleanActiveYear || cleanActiveSemester || 'Degree'
              )}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {semesterWorkload && (
              <div
                className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5"
                role="group"
                aria-label="Global playback speed"
              >
                {SPEED_OPTIONS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => void updateSyncedPreferences({ defaultPlaybackSpeed: sp })}
                    className={`rounded-md px-2 py-1 text-xs font-mono cursor-pointer transition-colors ${
                      playbackSpeed === sp
                        ? 'bg-[#2563EB] text-white font-semibold'
                        : 'text-[#9BA7B8] hover:text-[#F3F6FA]'
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            )}

            {semesters.length > 1 && activeSemester && (
              <>
                <label htmlFor="dash-sem-select" className="sr-only">
                  {t.dashboard.activeSemester}
                </label>
                <select
                  id="dash-sem-select"
                  value={activeSemester.id}
                  onChange={(e) => void setActiveSemester(e.target.value)}
                  className="min-h-[36px] rounded-lg border border-white/[0.1] bg-[#111620] px-3 py-1.5 text-sm text-[#F3F6FA]"
                >
                  {semesters.map((s) => {
                    const yr = years.find((y) => y.id === s.academicYearId);
                    return (
                      <option key={s.id} value={s.id}>
                        {formatYearSemester(yr?.name, s.name)}
                      </option>
                    );
                  })}
                </select>
              </>
            )}
          </div>
        </div>

        {/* Single-Elevation Hairline Metric Strip (Zero Nested Boxes) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-white/[0.07] rounded-2xl surface-panel overflow-hidden">
          <div className="p-4 sm:p-5 space-y-1.5">
            <div className="text-xs text-[#8B98A8]">
              {lang === 'he' ? 'קורסים פעילים' : 'Active Courses'}
            </div>
            <div className="text-2xl font-semibold tracking-tight text-[#F3F6FA] tabular-nums">
              {activeCourses.length}
            </div>
            <div className="text-xs text-[#6C788B] tabular-nums">
              {semesterAggregate.totalCredits > 0
                ? `${semesterAggregate.totalCredits} ${t.courses.creditsUnit} · ${t.settings.topicCount(semesterAggregate.totalTopics)}`
                : t.settings.topicCount(semesterAggregate.totalTopics)}
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-2">
            <div className="text-xs text-[#8B98A8]">
              {lang === 'he' ? 'מוכנות שליטה' : 'Mastery Readiness'}
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl font-semibold tracking-tight text-[#F3F6FA]">
                {semesterAggregate.confidentTopics}
              </span>
              <span className="text-sm text-[#6C788B]">/ {semesterAggregate.totalTopics}</span>
            </div>
            <MasteryDistributionBar
              counts={semesterAggregate.counts}
              total={semesterAggregate.totalTopics}
            />
          </div>

          <div className="p-4 sm:p-5 space-y-1.5">
            <div className="text-xs text-[#8B98A8]">
              {lang === 'he' ? 'מבחן קרוב' : 'Next Exam'}
            </div>
            {semesterWorkload?.nextExamPace ? (
              <>
                <div
                  className={`text-2xl font-semibold tracking-tight tabular-nums ${
                    semesterWorkload.nextExamPace.isToday ||
                    semesterWorkload.nextExamPace.daysLeft <= 7
                      ? 'text-[#FB7185]'
                      : semesterWorkload.nextExamPace.daysLeft <= 21
                        ? 'text-[#FBBF24]'
                        : 'text-[#F3F6FA]'
                  }`}
                >
                  {semesterWorkload.nextExamPace.isToday
                    ? t.dashboard.today
                    : t.dashboard.daysLeft(semesterWorkload.nextExamPace.daysLeft)}
                </div>
                <div className="text-xs text-[#8B98A8] truncate">
                  {semesterWorkload.nextExamPace.courseTitle} ·{' '}
                  {semesterWorkload.nextExamPace.examLabel}
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl font-semibold tracking-tight text-[#6C788B]">—</div>
                <div className="text-xs text-[#6C788B]">
                  {lang === 'he' ? 'אין מבחן מתוזמן' : 'No upcoming exam'}
                </div>
              </>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-1.5">
            <div className="text-xs text-[#8B98A8]">
              {lang === 'he'
                ? `וידאו חובה שנותר (${playbackSpeed}x)`
                : `Essential Video Left (${playbackSpeed}x)`}
            </div>
            {semesterWorkload ? (
              <>
                <div className="text-2xl font-semibold tracking-tight text-[#60A5FA] tabular-nums">
                  {semesterWorkload.summary.uniqueVideoSeconds === 0
                    ? '0m'
                    : formatDurationCompact(
                        semesterWorkload.summary.speedAdjustedRemainingEssentialSeconds,
                        lang,
                      )}
                </div>
                <div className="text-xs text-[#8B98A8] truncate tabular-nums">
                  {semesterWorkload.nextExamPace && semesterWorkload.nextExamPace.minutesPerDay > 0
                    ? lang === 'he'
                      ? `קצב: ${semesterWorkload.nextExamPace.minutesPerDay} דק׳ / יום`
                      : `Pace: ${semesterWorkload.nextExamPace.minutesPerDay} min / day`
                    : semesterWorkload.summary.unknownDurationCount > 0
                      ? lang === 'he'
                        ? `${semesterWorkload.summary.unknownDurationCount} משאבים ללא אורך ידוע`
                        : `${semesterWorkload.summary.unknownDurationCount} item(s) missing duration`
                      : semesterWorkload.summary.uniqueVideoSeconds === 0
                        ? lang === 'he'
                          ? 'טרם נוספו סרטונים עם משך זמן'
                          : 'No timed videos linked yet'
                        : lang === 'he'
                          ? 'כל סרטוני החובה הושלמו'
                          : 'Essential videos clear'}
                </div>
              </>
            ) : (
              <div className="text-sm text-[#6C788B]">—</div>
            )}
          </div>
        </div>
      </section>

      {needsBackupReminder && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#3B82F6]/25 bg-[#3B82F6]/[0.06] px-4 py-3 text-sm">
          <div className="flex items-center gap-3 text-[#CBD5E1]">
            <ShieldCheck className="h-4 w-4 text-[#60A5FA] shrink-0" />
            <span>{t.dashboard.backupReminder}</span>
          </div>
          <Link
            to="/settings"
            className="text-sm font-medium text-[#60A5FA] hover:text-[#93C5FD] whitespace-nowrap shrink-0"
          >
            {t.actions.exportBackup}
          </Link>
        </div>
      )}

      {/* Primary 12-Column Asymmetric Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* LEFT COLUMN (7 cols): Courses Above the Fold + Study Session Planner */}
        <div className="lg:col-span-7 space-y-7">
          {/* Active Semester Courses */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold tracking-tight text-[#F3F6FA]">
                {t.dashboard.semesterCourses}
              </h3>
              <Link
                to="/courses"
                className="text-xs font-medium text-[#9BA7B8] hover:text-[#F3F6FA] transition-colors"
              >
                {lang === 'he' ? 'ניהול סמסטרים וקורסים' : 'All semesters & courses'}
              </Link>
            </div>

            {activeCourses.length === 0 ? (
              <div className="rounded-2xl surface-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-sm text-[#9BA7B8]">{t.dashboard.noCoursesInSemester}</p>
                <PrimaryButton
                  onClick={() => openAddCourseModal({ semesterId: activeSemester?.id ?? null })}
                >
                  <Plus className="h-4 w-4" />
                  <span>{t.actions.addCourse}</span>
                </PrimaryButton>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {activeCourses.map((course) => {
                  const stats = courseStats.get(course.id) ?? {
                    total: 0,
                    confidentOrMastered: 0,
                    counts: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 },
                  };
                  const primaryTitle =
                    lang === 'he' && course.titleHe ? course.titleHe : course.title;
                  const secondaryTitle = lang === 'he' ? course.title : course.titleHe;
                  const tokenStyle = COURSE_TOKEN_META[course.colorToken] ?? COURSE_TOKEN_META.steel;
                  const courseExam = nextExamByCourse.get(course.id);
                  const examCd = courseExam ? getExamCountdown(courseExam.date, new Date(), tz) : null;
                  const pct =
                    stats.total > 0 ? Math.round((stats.confidentOrMastered / stats.total) * 100) : 0;

                  return (
                    <Link
                      key={course.id}
                      to={`/courses/${course.id}`}
                      className="group relative flex flex-col justify-between rounded-2xl surface-panel-interactive p-5 overflow-hidden hover:-translate-y-0.5"
                    >
                      {/* Subtle 1px Top Accent Hairline */}
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${tokenStyle.topGradient}`}
                      />

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#8B98A8] min-w-0">
                            {course.code ? (
                              <Ltr className={`font-mono font-medium whitespace-nowrap ${tokenStyle.accentText}`}>
                                {course.code}
                              </Ltr>
                            ) : (
                              <span className={`whitespace-nowrap ${tokenStyle.accentText}`}>
                                {lang === 'he' ? 'קורס' : 'Course'}
                              </span>
                            )}
                            {course.credits !== undefined && (
                              <>
                                <MetaDot />
                                <span className="tabular-nums whitespace-nowrap">
                                  {course.credits} {t.courses.creditsUnit}
                                </span>
                              </>
                            )}
                            {course.isDemo && (
                              <>
                                <MetaDot />
                                <span className="text-[#FBBF24] whitespace-nowrap">{t.courses.sampleTag}</span>
                              </>
                            )}
                          </div>
                          <ArrowRight className="h-4 w-4 text-[#6C788B] group-hover:text-[#F3F6FA] group-hover:translate-x-0.5 rtl:rotate-180 transition-all shrink-0" />
                        </div>

                        <div className="space-y-0.5">
                          <div className="text-base font-semibold tracking-tight text-[#F3F6FA] group-hover:text-white leading-snug">
                            {primaryTitle}
                          </div>
                          {secondaryTitle && secondaryTitle !== primaryTitle && (
                            <div className="text-xs text-[#8B98A8] truncate">{secondaryTitle}</div>
                          )}
                        </div>

                        {(course.lecturer || examCd) && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B98A8] pt-0.5">
                            {course.lecturer && <span className="truncate">{course.lecturer}</span>}
                            {course.lecturer && examCd && <MetaDot />}
                            {examCd && courseExam && (
                              <span className="tabular-nums text-[#9BA7B8]">
                                {t.examTypes[courseExam.type]} ·{' '}
                                {examCd.state === 'today'
                                  ? t.dashboard.today
                                  : examCd.state === 'upcoming'
                                    ? t.dashboard.daysLeft(examCd.daysRemaining)
                                    : t.dashboard.daysAgo(Math.abs(examCd.daysRemaining))}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="pt-5 space-y-2">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="text-[#9BA7B8]">
                            {t.dashboard.topicsMasteredSummary(
                              stats.confidentOrMastered,
                              stats.total,
                            )}
                          </span>
                          <span className="font-medium text-[#F3F6FA]">{pct}%</span>
                        </div>
                        <MasteryDistributionBar counts={stats.counts} total={stats.total} />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Intelligent Study Session Planner ("What should I study now?") */}
          <section className="rounded-2xl surface-panel p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-1">
                <h3 className="text-base font-semibold tracking-tight text-[#F3F6FA]">
                  {lang === 'he' ? 'מה כדאי ללמוד עכשיו?' : 'What should I study now?'}
                </h3>
                <p className="text-xs text-[#9BA7B8]">
                  {lang === 'he'
                    ? 'תוכנית למידה מוסברת לפי קרבת מבחנים, שליטה, תרגול, דרישות קדם ומשאבי חובה.'
                    : 'Deterministic plan weighted by exam urgency, mastery gaps, practice, prerequisites, and essential resources.'}
                </p>
              </div>

              {displayedSession?.accepted && (
                <span className="text-xs font-medium text-[#34D399] whitespace-nowrap shrink-0">
                  {lang === 'he' ? 'סשן פעיל שמור' : 'Active session saved'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.08] bg-black/25 p-1"
                role="group"
                aria-label={lang === 'he' ? 'משך זמן ללמידה' : 'Available study time'}
              >
                {PRESET_DURATIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setTargetMinutes(mins);
                      setCustomMinutes('');
                    }}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                      !customMinutes && targetMinutes === mins
                        ? 'bg-white/[0.12] text-[#F3F6FA]'
                        : 'text-[#9BA7B8] hover:text-[#F3F6FA]'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center text-xs text-[#9BA7B8]">
                <span className="sr-only">Custom minutes</span>
                <input
                  type="number"
                  min={10}
                  max={360}
                  dir="ltr"
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  placeholder={lang === 'he' ? 'דק׳ מותאם' : 'Custom min'}
                  className="w-28 min-h-[38px] rounded-lg border border-white/[0.09] bg-black/25 px-3 py-1.5 text-xs text-[#F3F6FA] tabular-nums"
                />
              </label>

              {upcomingExams.length > 0 && (
                <select
                  aria-label={lang === 'he' ? 'מיקוד לפי מבחן' : 'Filter session by exam'}
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-white/[0.09] bg-[#0D1118] px-3 py-1.5 text-xs text-[#F3F6FA] max-w-[230px]"
                >
                  <option value="">
                    {lang === 'he' ? 'כל קורסי הסמסטר' : 'All active semester courses'}
                  </option>
                  {upcomingExams.map((ex) => {
                    const c = courseMap.get(ex.courseInstanceId);
                    return (
                      <option key={ex.id} value={ex.id}>
                        {c?.title ?? 'Course'} — {t.examTypes[ex.type]} ({ex.date})
                      </option>
                    );
                  })}
                </select>
              )}

              <PrimaryButton onClick={() => handleGeneratePlan([])}>
                <Clock className="h-4 w-4" />
                <span>
                  {displayedSession
                    ? lang === 'he'
                      ? 'יצירה מחדש'
                      : 'Regenerate Plan'
                    : lang === 'he'
                      ? 'תכנון סשן למידה'
                      : 'Plan Study Session'}
                </span>
              </PrimaryButton>
            </div>

            {/* Recommended Session Tasks (Hairline-Divided, No Nested Boxes) */}
            {displayedSession && (
              <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BA7B8]">
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    <span className="font-semibold text-[#F3F6FA]">
                      {lang === 'he'
                        ? `תוכנית ל-${displayedSession.targetMinutes} דקות`
                        : `${displayedSession.targetMinutes}-minute session plan`}
                    </span>
                    <MetaDot />
                    <span>
                      {displayedSession.tasks.filter((tk) => tk.status === 'completed').length} /{' '}
                      {displayedSession.tasks.length} {lang === 'he' ? 'הושלמו' : 'done'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!displayedSession.accepted && displayedSession.tasks.length > 0 && (
                      <PrimaryButton
                        onClick={() => void handleAcceptSession()}
                        className="min-h-[32px] px-3 py-1 text-xs"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{lang === 'he' ? 'אישור ושמירת סשן' : 'Accept & Save'}</span>
                      </PrimaryButton>
                    )}
                    <SecondaryButton
                      onClick={() => {
                        const nextExcl = [
                          ...excludedTopicIds,
                          ...displayedSession.tasks.map((tk) => tk.topicId),
                        ];
                        setExcludedTopicIds(nextExcl);
                        handleGeneratePlan(nextExcl);
                      }}
                      className="min-h-[32px] px-3 py-1 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{lang === 'he' ? 'החלף נושאים' : 'Different Topics'}</span>
                    </SecondaryButton>
                    <SecondaryButton
                      onClick={() => void handleClearSession()}
                      className="min-h-[32px] px-3 py-1 text-xs"
                    >
                      <span>{lang === 'he' ? 'סיום' : 'Clear'}</span>
                    </SecondaryButton>
                  </div>
                </div>

                {displayedSession.tasks.length === 0 ? (
                  <p className="text-xs text-[#9BA7B8]">
                    {lang === 'he'
                      ? 'אין נושאים זמינים לתכנון כרגע. נסה לאפס את הסינון או להוסיף נושאים לקורס.'
                      : 'No remaining topics matched this filter. Click "Plan Study Session" to reset exclusions.'}
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.07]">
                    {displayedSession.tasks.map((task) => {
                      const prog = progressByTopic.get(task.topicId) ?? { mastery: 0, practice: 0 };
                      const topicTitle =
                        lang === 'he' && task.topicTitleHe ? task.topicTitleHe : task.topicTitle;
                      const courseTitle =
                        lang === 'he' && task.courseTitleHe ? task.courseTitleHe : task.courseTitle;
                      const reasons = lang === 'he' ? task.reasonsHe : task.reasons;

                      return (
                        <div
                          key={task.id}
                          className={`py-4 first:pt-2 last:pb-0 space-y-2.5 ${
                            task.status === 'completed' || task.status === 'skipped'
                              ? 'opacity-55'
                              : ''
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-sm">
                                <Link
                                  to={`/study/${task.courseInstanceId}/${task.topicId}`}
                                  className="font-semibold text-[#F3F6FA] hover:text-[#60A5FA]"
                                >
                                  {topicTitle}
                                </Link>
                                <MetaDot />
                                <span className="text-xs text-[#9BA7B8]">{courseTitle}</span>
                                {task.courseCode && (
                                  <Ltr className="text-xs font-mono text-[#6C788B]">
                                    {task.courseCode}
                                  </Ltr>
                                )}
                              </div>

                              <div className="text-xs text-[#93C5FD]">{reasons.join(' · ')}</div>

                              <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B98A8] tabular-nums">
                                <span>
                                  {task.actualVideoMinutes !== null
                                    ? lang === 'he'
                                      ? `וידאו בפועל: ${task.actualVideoMinutes} דק׳`
                                      : `Actual video: ${task.actualVideoMinutes}m`
                                    : lang === 'he'
                                      ? 'וידאו: ללא אורך ידוע'
                                      : 'Video: no timed video'}
                                </span>
                                <MetaDot />
                                <span>
                                  {lang === 'he'
                                    ? `תרגול משוער: ${task.estimatedPracticeMinutes} דק׳`
                                    : `Estimated practice: ${task.estimatedPracticeMinutes}m`}
                                </span>
                                {task.primaryResourceTitle && (
                                  <>
                                    <MetaDot />
                                    <span className="truncate max-w-xs text-[#9BA7B8]">
                                      {task.primaryResourceTitle}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <Link
                                to={`/study/${task.courseInstanceId}/${task.topicId}`}
                                className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-white/[0.08] hover:text-white transition-colors"
                              >
                                <Focus className="h-3.5 w-3.5" />
                                <span>{lang === 'he' ? 'מיקוד' : 'Study'}</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleTaskStatusChange(
                                    task.id,
                                    task.status === 'completed' ? 'pending' : 'completed',
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                                  task.status === 'completed'
                                    ? 'border-[#14532D] bg-[#101F17] text-[#6EE7B7]'
                                    : 'border-white/[0.09] bg-transparent text-[#9BA7B8] hover:text-[#F3F6FA]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>
                                  {task.status === 'completed'
                                    ? lang === 'he'
                                      ? 'הושלם'
                                      : 'Completed'
                                    : lang === 'he'
                                      ? 'סמן כהושלם'
                                      : 'Mark done'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleTaskStatusChange(
                                    task.id,
                                    task.status === 'skipped' ? 'pending' : 'skipped',
                                  )
                                }
                                aria-label={`Skip ${task.topicTitle}`}
                                className="inline-flex items-center gap-1 rounded-md border border-white/[0.09] px-2 py-1.5 text-xs text-[#8B98A8] hover:text-[#F3F6FA] cursor-pointer"
                              >
                                <SkipForward className="h-3.5 w-3.5" />
                                <span>
                                  {task.status === 'skipped'
                                    ? lang === 'he'
                                      ? 'שחזור'
                                      : 'Restore'
                                    : lang === 'he'
                                      ? 'דלג'
                                      : 'Skip'}
                                </span>
                              </button>
                            </div>
                          </div>

                          <QuickProgressControls
                            courseInstanceId={task.courseInstanceId}
                            topicId={task.topicId}
                            masteryLevel={prog.mastery}
                            practiceLevel={prog.practice}
                            compact
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT TACTICAL RAIL (5 cols): Upcoming Exams + Mastery Progression */}
        <div className="lg:col-span-5 space-y-7">
          {/* Upcoming Exams Timeline */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold tracking-tight text-[#F3F6FA]">
                {t.dashboard.upcomingExams}
              </h3>
              <Link
                to="/exams"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                <span>{lang === 'he' ? 'ניהול וייבוא' : 'Manage & Import'}</span>
              </Link>
            </div>

            {upcomingExams.length === 0 ? (
              <div className="rounded-2xl surface-panel px-5 py-5 text-sm text-[#9BA7B8]">
                {t.dashboard.noUpcomingExams}
              </div>
            ) : (
              <div className="rounded-2xl surface-panel divide-y divide-white/[0.07] overflow-hidden">
                {upcomingExams.map((exam) => {
                  const course = courseMap.get(exam.courseInstanceId);
                  if (!course) return null;
                  const countdown = getExamCountdown(exam.date, new Date(), tz);
                  const countdownText =
                    countdown.state === 'today'
                      ? t.dashboard.today
                      : countdown.state === 'upcoming'
                        ? t.dashboard.daysLeft(countdown.daysRemaining)
                        : t.dashboard.daysAgo(Math.abs(countdown.daysRemaining));
                  const countdownColor =
                    countdown.state === 'today' ||
                    (countdown.state === 'upcoming' && countdown.daysRemaining <= 7)
                      ? 'text-[#FB7185]'
                      : countdown.state === 'upcoming' && countdown.daysRemaining <= 21
                        ? 'text-[#FBBF24]'
                        : 'text-[#CBD5E1]';

                  const courseDisplay =
                    lang === 'he' && course.titleHe ? course.titleHe : course.title;

                  return (
                    <div
                      key={exam.id}
                      className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-white/[0.025] transition-colors"
                    >
                      <Link to={`/courses/${course.id}`} className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-medium text-[#F3F6FA] truncate">
                          {courseDisplay}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8B98A8]">
                          <span>
                            {exam.type === 'custom' && exam.customLabel
                              ? exam.customLabel
                              : t.examTypes[exam.type]}
                          </span>
                          <MetaDot />
                          <Ltr>{formatCalendarDateDisplay(exam.date, lang)}</Ltr>
                          {exam.time && (
                            <>
                              <MetaDot />
                              <Ltr>{exam.time}</Ltr>
                            </>
                          )}
                        </div>
                      </Link>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`text-xs font-semibold tabular-nums whitespace-nowrap ${countdownColor}`}
                        >
                          {countdownText}
                        </span>
                        <Link
                          to={`/exams/${exam.id}/focus`}
                          className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-white/[0.09] hover:text-white transition-colors"
                        >
                          <Target className="h-3.5 w-3.5" />
                          <span>{lang === 'he' ? 'מיקוד' : 'Focus'}</span>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Mastery Progression & Milestones */}
          {progression && progression.degreeTotalTopics > 0 && (
            <section className="rounded-2xl surface-panel p-5 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F3F6FA] flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#60A5FA]" />
                  <span>
                    {lang === 'he' ? 'התקדמות ואבני דרך' : 'Mastery Progression & Milestones'}
                  </span>
                </h3>
                <span className="text-xs text-[#8B98A8] tabular-nums">
                  {progression.degreeConfidentOrMasteredCount}/{progression.degreeTotalTopics}
                </span>
              </div>

              {progression.previouslyMasteredNeedingReview.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-white/[0.07]">
                  <h4 className="text-xs font-semibold text-[#FBBF24] flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>
                      {lang === 'he'
                        ? 'נשלטו בעבר ודורשים חזרה'
                        : 'Previously Mastered — Needs Review'}
                    </span>
                  </h4>
                  <div className="divide-y divide-white/[0.06]">
                    {progression.previouslyMasteredNeedingReview.map((item) => (
                      <Link
                        key={item.topicId}
                        to={`/study/${item.courseInstanceId}/${item.topicId}`}
                        className="flex items-center justify-between gap-2 py-2 text-xs hover:text-white"
                      >
                        <span className="font-medium text-[#F3F6FA] truncate">
                          {lang === 'he' && item.topicTitleHe ? item.topicTitleHe : item.topicTitle}
                        </span>
                        <span className="text-[#FBBF24] whitespace-nowrap shrink-0 tabular-nums">
                          {t.mastery[item.previousPeak as MasteryLevel]}{' '}
                          {lang === 'he' ? '←' : '→'}{' '}
                          {t.mastery[item.currentMastery as MasteryLevel]}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {progression.recentlyImproved.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-white/[0.07]">
                  <h4 className="text-xs font-medium text-[#9BA7B8]">
                    {lang === 'he' ? 'נושאים שהשתפרו לאחרונה' : 'Recently Improved'}
                  </h4>
                  <div className="divide-y divide-white/[0.06]">
                    {progression.recentlyImproved.slice(0, 5).map((item) => (
                      <Link
                        key={`${item.topicId}-${item.localDate}`}
                        to={`/study/${item.courseInstanceId}/${item.topicId}`}
                        className="flex items-center justify-between gap-2 py-2 text-xs hover:text-white"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-[#F3F6FA]">
                            {lang === 'he' && item.topicTitleHe
                              ? item.topicTitleHe
                              : item.topicTitle}
                          </span>
                          <span className="text-[#6C788B] ms-1.5">· {item.courseTitle}</span>
                        </div>
                        <span className="text-[#34D399] whitespace-nowrap shrink-0 tabular-nums">
                          {t.mastery[item.fromValue as MasteryLevel]}{' '}
                          {lang === 'he' ? '←' : '→'}{' '}
                          {t.mastery[item.toValue as MasteryLevel]}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-3 border-t border-white/[0.07]">
                <h4 className="text-xs font-medium text-[#9BA7B8] flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-[#60A5FA]" />
                  <span>{lang === 'he' ? 'אבני דרך בלמידה' : 'Learning Milestones'}</span>
                </h4>
                <div className="divide-y divide-white/[0.06]">
                  {progression.milestones.map((ms) => (
                    <div
                      key={ms.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className={ms.achieved ? 'font-medium text-[#F3F6FA]' : 'text-[#9BA7B8]'}>
                          {lang === 'he' ? ms.titleHe : ms.titleEn}
                        </div>
                        <div className="text-[11px] text-[#6C788B]">
                          {lang === 'he' ? ms.detailHe : ms.detailEn}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                          ms.achieved ? 'text-[#34D399]' : 'text-[#6C788B]'
                        }`}
                      >
                        {ms.achieved
                          ? lang === 'he'
                            ? 'הושג'
                            : 'Achieved'
                          : lang === 'he'
                            ? 'בתהליך'
                            : 'In progress'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
          {/* 16-Week Study Activity Heatmap */}
          <StudyActivityHeatmap events={studyActivity} timezone={tz} lang={lang} />
        </div>
      </div>
    </div>
  );
}
