import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Focus, Play, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import {
  updateDevicePreferences,
  updateExamSyllabusScope,
} from '../../storage/repositories/academicRepo';
import {
  DEFAULT_ISRAEL_TIMEZONE,
  formatCalendarDateDisplay,
  getExamCountdown,
} from '../../domain/dates/israelCalendar';
import { getExamScopedTopics } from '../../domain/coverage/coverageEngine';
import { generateStudySessionPlan } from '../../domain/planner/studySessionPlanner';
import { computeAssignmentCompletion } from '../../domain/playback/watchedIntervals';
import {
  computeExamDailyPace,
  computeWorkloadSummary,
  formatDurationCompact,
} from '../../domain/workload/workloadCalculator';
import {
  Ltr,
  MasteryDistributionBar,
  MetaDot,
  PrimaryButton,
  SecondaryButton,
} from '../../ui/Primitives';
import { QuickProgressControls } from '../../ui/QuickProgressControls';

export function ExamFocusPage() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { t, lang, syncedPrefs, showToast } = useApp();
  const tz = syncedPrefs?.timezone ?? DEFAULT_ISRAEL_TIMEZONE;

  const exam = useLiveQuery(() => (examId ? db.exams.get(examId) : undefined), [examId]);
  const course = useLiveQuery(
    () => (exam ? db.courses.get(exam.courseInstanceId) : undefined),
    [exam?.courseInstanceId],
  );
  const modules = useLiveQuery(
    () =>
      exam
        ? db.modules
            .where('courseInstanceId')
            .equals(exam.courseInstanceId)
            .filter((m) => !m.isArchived)
            .sortBy('syllabusOrder')
        : [],
    [exam?.courseInstanceId],
  );
  const topics = useLiveQuery(
    () =>
      exam
        ? db.topics
            .where('courseInstanceId')
            .equals(exam.courseInstanceId)
            .filter((tp) => !tp.isArchived)
            .sortBy('syllabusOrder')
        : [],
    [exam?.courseInstanceId],
  );
  const assignments = useLiveQuery(
    () =>
      exam
        ? db.assignments
            .where('courseInstanceId')
            .equals(exam.courseInstanceId)
            .filter((a) => !a.isArchived)
            .toArray()
        : [],
    [exam?.courseInstanceId],
  );
  const topicProgress = useLiveQuery(
    () =>
      exam ? db.topicProgress.where('courseInstanceId').equals(exam.courseInstanceId).toArray() : [],
    [exam?.courseInstanceId],
  );
  const resourceProgress = useLiveQuery(
    () =>
      exam
        ? db.resourceProgress.where('courseInstanceId').equals(exam.courseInstanceId).toArray()
        : [],
    [exam?.courseInstanceId],
  );
  const revisionFlags = useLiveQuery(
    () =>
      exam
        ? db.revisionFlags
            .where('courseInstanceId')
            .equals(exam.courseInstanceId)
            .filter((f) => f.deletedAt === null)
            .toArray()
        : [],
    [exam?.courseInstanceId],
  );

  const [editingScope, setEditingScope] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState(60);

  const progressMap = useMemo(() => {
    const m = new Map<string, { masteryLevel: 0 | 1 | 2 | 3 | 4; practiceLevel: 0 | 1 | 2 | 3 }>();
    for (const p of topicProgress ?? []) {
      m.set(p.topicId, { masteryLevel: p.masteryLevel, practiceLevel: p.practiceLevel });
    }
    return m;
  }, [topicProgress]);

  const scopedTopics = useMemo(() => {
    if (!exam || !modules || !topics) return [];
    return getExamScopedTopics(exam, modules, topics);
  }, [exam, modules, topics]);

  const stats = useMemo(() => {
    const masteryCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    const practiceCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    const weakTopics: typeof scopedTopics = [];
    const unstudiedTopics: typeof scopedTopics = [];

    for (const tp of scopedTopics) {
      const p = progressMap.get(tp.id);
      const m = p?.masteryLevel ?? 0;
      const pr = p?.practiceLevel ?? 0;
      masteryCounts[m] = (masteryCounts[m] ?? 0) + 1;
      practiceCounts[pr] = (practiceCounts[pr] ?? 0) + 1;
      if (m === 1) weakTopics.push(tp);
      if (m === 0) unstudiedTopics.push(tp);
    }

    const scopedTopicIds = new Set(scopedTopics.map((t) => t.id));
    const rpMap = new Map(
      (resourceProgress ?? []).map((rp) => [`${rp.assignmentId}::${rp.targetRevisionId}`, rp]),
    );
    const scopedAssignments = (assignments ?? []).filter((a) => scopedTopicIds.has(a.topicId));
    const incompleteEssential = scopedAssignments.filter((a) => {
      if (a.priority !== 'essential') return false;
      const rp = rpMap.get(`${a.id}::${a.currentTarget.targetRevisionId}`);
      return !computeAssignmentCompletion(a.currentTarget, rp).isComplete;
    });

    const workload = computeWorkloadSummary({
      assignments: scopedAssignments,
      resourceProgressByKey: rpMap,
      playbackSpeed: syncedPrefs?.defaultPlaybackSpeed ?? 1,
    });

    return {
      masteryCounts,
      practiceCounts,
      weakTopics,
      unstudiedTopics,
      incompleteEssential,
      workload,
    };
  }, [scopedTopics, progressMap, assignments, resourceProgress, syncedPrefs?.defaultPlaybackSpeed]);

  if (!exam || !course) {
    return (
      <div className="space-y-4">
        <Link to="/exams" className="inline-flex items-center gap-1.5 text-sm text-[#A9A8A1] hover:text-[#F4F3EF]">
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          <span>{t.nav.exams}</span>
        </Link>
        <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-6 text-sm text-[#A9A8A1]">
          {lang === 'he' ? 'המבחן לא נמצא.' : 'Exam not found.'}
        </div>
      </div>
    );
  }

  const cd = getExamCountdown(exam.date, new Date(), tz);
  const activeModIds = new Set(
    exam.includedModuleIds && exam.includedModuleIds.length > 0
      ? exam.includedModuleIds
      : (modules ?? []).map((m) => m.id),
  );
  const excludedTopicSet = new Set(exam.excludedTopicIds ?? []);

  async function toggleModuleInclusion(modId: string) {
    if (!exam || !modules) return;
    const current = new Set(activeModIds);
    if (current.has(modId)) {
      if (current.size <= 1) return; // keep at least 1 module
      current.delete(modId);
    } else {
      current.add(modId);
    }
    const allSelected = modules.every((m) => current.has(m.id));
    await updateExamSyllabusScope(exam.id, {
      includedModuleIds: allSelected ? null : Array.from(current),
    });
  }

  async function toggleTopicExclusion(topicId: string) {
    if (!exam) return;
    const next = new Set(excludedTopicSet);
    if (next.has(topicId)) next.delete(topicId);
    else next.add(topicId);
    await updateExamSyllabusScope(exam.id, { excludedTopicIds: Array.from(next) });
  }

  async function handleGenerateExamSession() {
    if (!exam || !course) return;
    const session = generateStudySessionPlan({
      targetMinutes: sessionMinutes,
      examId: exam.id,
      courses: [course],
      modules: modules ?? [],
      topics: topics ?? [],
      topicProgress: topicProgress ?? [],
      assignments: assignments ?? [],
      resourceProgress: resourceProgress ?? [],
      exams: [exam],
      revisionFlags: revisionFlags ?? [],
      playbackSpeed: syncedPrefs?.defaultPlaybackSpeed ?? 1,
      favoriteLecturers: syncedPrefs?.favoriteLecturers,
      timezone: tz,
    });
    await updateDevicePreferences({ activeStudySession: { ...session, accepted: true } });
    showToast(
      lang === 'he'
        ? `נוצר סשן למידה ממוקד מבחן (${session.tasks.length} נושאים)`
        : `Generated exam study session (${session.tasks.length} topic(s))`,
      'success',
    );
    navigate('/');
  }

  const courseDisplay = lang === 'he' && course.titleHe ? course.titleHe : course.title;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="space-y-4 border-b border-[#F4F3EF]/[0.1] pb-6">
        <Link
          to="/exams"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A9A8A1] hover:text-[#F4F3EF]"
        >
          <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          <span>{t.nav.exams}</span>
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#C8FF2E]">
              {lang === 'he' ? 'מצב מיקוד מבחן' : 'Exam Focus Mode'}
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-[#F4F3EF]">
              {courseDisplay} —{' '}
              {exam.type === 'custom' && exam.customLabel ? exam.customLabel : t.examTypes[exam.type]}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1]">
              <Ltr>{formatCalendarDateDisplay(exam.date, lang)}</Ltr>
              {exam.time && (
                <>
                  <MetaDot />
                  <Ltr>{exam.time}</Ltr>
                </>
              )}
              {course.code && (
                <>
                  <MetaDot />
                  <Ltr className="font-mono">{course.code}</Ltr>
                </>
              )}
              <MetaDot />
              <span className="font-semibold text-[#F4F3EF] tabular-nums">
                {cd.state === 'today'
                  ? t.dashboard.today
                  : cd.state === 'upcoming'
                    ? t.dashboard.daysLeft(cd.daysRemaining)
                    : t.dashboard.daysAgo(Math.abs(cd.daysRemaining))}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SecondaryButton onClick={() => setEditingScope((v) => !v)}>
              <SlidersHorizontal className="h-4 w-4" />
              <span>{lang === 'he' ? 'הגדרת חומר למבחן' : 'Define Exam Syllabus Scope'}</span>
            </SecondaryButton>

            <div className="inline-flex items-center gap-2">
              <select
                aria-label="Exam study session duration"
                value={sessionMinutes}
                onChange={(e) => setSessionMinutes(Number(e.target.value))}
                className="min-h-[40px] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] px-3 text-xs text-[#F4F3EF]"
              >
                {[30, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
              <PrimaryButton onClick={() => void handleGenerateExamSession()}>
                <Play className="h-4 w-4" />
                <span>{lang === 'he' ? 'צור סשן למבחן' : 'Generate Exam Session'}</span>
              </PrimaryButton>
            </div>
          </div>
        </div>

        {/* Distribution Summary (honestly framed — never a predicted grade) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#F4F3EF]">
                {lang === 'he' ? 'התפלגות שליטה בנושאי המבחן' : 'Required Topics Mastery'}
              </span>
              <span className="text-[#A9A8A1] tabular-nums">
                {(stats.masteryCounts[3] ?? 0) + (stats.masteryCounts[4] ?? 0)} / {scopedTopics.length}
              </span>
            </div>
            <MasteryDistributionBar counts={stats.masteryCounts} total={scopedTopics.length} />
            <div className="text-[11px] text-[#A9A8A1] tabular-nums">
              {stats.masteryCounts[4]} {t.mastery[4]} · {stats.masteryCounts[3]} {t.mastery[3]} ·{' '}
              {stats.masteryCounts[2]} {t.mastery[2]} · {stats.masteryCounts[1]} {t.mastery[1]} ·{' '}
              {stats.masteryCounts[0]} {t.mastery[0]}
            </div>
          </div>

          <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#F4F3EF]">
                {lang === 'he' ? 'התפלגות תרגול ומשאבי חובה' : 'Practice & Essential Resources'}
              </span>
              <span className="text-[#A9A8A1] tabular-nums">
                {stats.incompleteEssential.length}{' '}
                {lang === 'he' ? 'משאבי חובה נותרו' : 'essential remaining'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-[#A9A8A1] tabular-nums">
              <div>{t.practice[3]}: <strong className="text-[#6EE7B7]">{stats.practiceCounts[3]}</strong></div>
              <div>{t.practice[2]}: <strong className="text-[#38BDF8]">{stats.practiceCounts[2]}</strong></div>
              <div>{t.practice[1]}: <strong className="text-[#FCD34D]">{stats.practiceCounts[1]}</strong></div>
              <div>{t.practice[0]}: <strong className="text-[#F4F3EF]">{stats.practiceCounts[0]}</strong></div>
            </div>
          </div>

          {(() => {
            const pace = computeExamDailyPace(stats.workload, Math.max(1, cd.daysRemaining));
            return (
              <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#F4F3EF]">
                    {lang === 'he'
                      ? `קצב צפייה יומי (${pace.playbackSpeed}x)`
                      : `Daily Viewing Pace (${pace.playbackSpeed}x)`}
                  </span>
                  <span className="text-[#C8FF2E] font-semibold tabular-nums">
                    {pace.minutesPerDayAtSpeed > 0
                      ? lang === 'he'
                        ? `${pace.minutesPerDayAtSpeed} דק׳ / יום`
                        : `${pace.minutesPerDayAtSpeed} min / day`
                      : lang === 'he'
                        ? 'הושלם'
                        : 'Clear'}
                  </span>
                </div>
                <div className="text-xs text-[#A9A8A1] tabular-nums">
                  {lang === 'he' ? 'וידאו חובה שנותר:' : 'Remaining essential video:'}{' '}
                  <strong className="text-[#F4F3EF]">
                    {formatDurationCompact(stats.workload.speedAdjustedRemainingEssentialSeconds, lang)}
                  </strong>
                </div>
                {pace.unknownEssentialCount > 0 && (
                  <div className="text-[11px] text-[#FBBF24]">
                    {lang === 'he'
                      ? `+ ${pace.unknownEssentialCount} משאבי חובה ללא אורך ידוע`
                      : `+ ${pace.unknownEssentialCount} essential item(s) with unknown duration`}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Non-Destructive Syllabus Scope Picker */}
      {editingScope && (
        <section className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[#F4F3EF]">
              {lang === 'he'
                ? 'בחירת מודולים ונושאים הכלולים במבחן זה (אינו מוחק חומר מהקורס)'
                : 'Include or Exclude Modules & Topics for This Exam (Non-Destructive)'}
            </h3>
            <p className="text-xs text-[#A9A8A1]">
              {lang === 'he'
                ? 'החרגת נושא כאן מסתירה אותו רק מהמבחן הנוכחי מבלי למחוק שום תוכן או התקדמות.'
                : 'Excluding material here only narrows this exam’s focus scope. All course content and progress remain untouched.'}
            </p>
          </div>

          <div className="space-y-3">
            {(modules ?? []).map((mod) => {
              const modIncluded = activeModIds.has(mod.id);
              const modTopics = (topics ?? []).filter((tp) => tp.moduleId === mod.id);
              return (
                <div key={mod.id} className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-3.5 space-y-2">
                  <label className="inline-flex items-center gap-2 text-sm font-medium text-[#F4F3EF] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={modIncluded}
                      onChange={() => void toggleModuleInclusion(mod.id)}
                    />
                    <span>{lang === 'he' && mod.titleHe ? mod.titleHe : mod.title}</span>
                  </label>

                  {modIncluded && modTopics.length > 0 && (
                    <div className="ps-6 flex flex-wrap gap-x-5 gap-y-2">
                      {modTopics.map((tp) => {
                        const included = !excludedTopicSet.has(tp.id);
                        return (
                          <label
                            key={tp.id}
                            className="inline-flex items-center gap-1.5 text-xs text-[#A9A8A1] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={included}
                              onChange={() => void toggleTopicExclusion(tp.id)}
                            />
                            <span className={included ? 'text-[#E2E8F0]' : 'line-through text-[#76756E]'}>
                              {lang === 'he' && tp.titleHe ? tp.titleHe : tp.title}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Priority Gaps: Weak & Unstudied Topics */}
      {(stats.weakTopics.length > 0 || stats.unstudiedTopics.length > 0) && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[#F4F3EF]">
            {lang === 'he'
              ? `פערים דחופים למבחן (${stats.weakTopics.length} חלשים · ${stats.unstudiedTopics.length} טרם נלמדו)`
              : `Priority Exam Gaps (${stats.weakTopics.length} Weak · ${stats.unstudiedTopics.length} Unstudied)`}
          </h3>
          <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] divide-y divide-[#F4F3EF]/[0.08]">
            {[...stats.weakTopics, ...stats.unstudiedTopics].map((tp) => {
              const p = progressMap.get(tp.id);
              return (
                <div
                  key={tp.id}
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-medium text-[#F4F3EF]">
                      {lang === 'he' && tp.titleHe ? tp.titleHe : tp.title}
                    </div>
                    {tp.aliases.length > 0 && (
                      <div className="text-xs text-[#A9A8A1]">{tp.aliases.join(' · ')}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <QuickProgressControls
                      courseInstanceId={course.id}
                      topicId={tp.id}
                      masteryLevel={p?.masteryLevel ?? 0}
                      practiceLevel={p?.practiceLevel ?? 0}
                      compact
                    />
                    <Link
                      to={`/study/${course.id}/${tp.id}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#C8FF2E] hover:underline"
                    >
                      <Focus className="h-3.5 w-3.5" />
                      <span>{lang === 'he' ? 'למידה ממוקדת' : 'Focus'}</span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Required Topics Checklist */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-[#F4F3EF]">
          {lang === 'he'
            ? `כל הנושאים הנדרשים למבחן (${scopedTopics.length})`
            : `All Required Exam Topics (${scopedTopics.length})`}
        </h3>
        <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] divide-y divide-[#F4F3EF]/[0.08]">
          {scopedTopics.map((tp) => {
            const p = progressMap.get(tp.id);
            return (
              <div
                key={tp.id}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-sm font-medium text-[#F4F3EF]">
                    {lang === 'he' && tp.titleHe ? tp.titleHe : tp.title}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <QuickProgressControls
                    courseInstanceId={course.id}
                    topicId={tp.id}
                    masteryLevel={p?.masteryLevel ?? 0}
                    practiceLevel={p?.practiceLevel ?? 0}
                    difficulty={tp.difficulty}
                    examImportance={tp.examImportance}
                    showDifficultyAndImportance
                    compact
                  />
                  <Link
                    to={`/study/${course.id}/${tp.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#C8FF2E] hover:underline"
                  >
                    <Focus className="h-3.5 w-3.5" />
                    <span>{lang === 'he' ? 'למידה ממוקדת' : 'Focus'}</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
