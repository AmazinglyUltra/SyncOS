import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Focus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import {
  createMistake,
  deleteBookmark,
  deleteMistake,
  markMistakeReviewedToday,
  toggleTopicRevisionFlag,
  updateMistake,
  updateTopicProgress,
} from '../../storage/repositories/academicRepo';
import type { MasteryLevel, PracticeLevel } from '../../domain/types';
import { MathFormula } from '../../ui/MathFormula';
import { Ltr, MetaDot, PrimaryButton, SecondaryButton } from '../../ui/Primitives';
import { QuickProgressControls } from '../../ui/QuickProgressControls';

type RevisionTab = 'mistakes' | 'weak' | 'bookmarks';

function parseTimestamp(input: string): number | null {
  const clean = input.trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) return Number(clean);
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  return null;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function RevisionPage() {
  const { lang, showToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const courses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null && !c.isArchived).sortBy('order'),
    [],
  );
  const topics = useLiveQuery(() => db.topics.filter((t) => !t.isArchived).toArray(), []);
  const assignments = useLiveQuery(() => db.assignments.filter((a) => !a.isArchived).toArray(), []);
  const topicProgress = useLiveQuery(() => db.topicProgress.toArray(), []);
  const revisionFlags = useLiveQuery(
    () => db.revisionFlags.filter((f) => f.deletedAt === null && !f.isReviewed).toArray(),
    [],
  );
  const bookmarks = useLiveQuery(
    () => db.bookmarks.filter((b) => b.deletedAt === null).toArray(),
    [],
  );
  const mistakes = useLiveQuery(
    () => db.mistakes.filter((m) => m.deletedAt === null).toArray(),
    [],
  );

  const [tab, setTab] = useState<RevisionTab>('mistakes');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [showResolved, setShowResolved] = useState<boolean>(false);
  const [confirmDeleteMistakeId, setConfirmDeleteMistakeId] = useState<string | null>(null);
  const [confirmDeleteBookmarkId, setConfirmDeleteBookmarkId] = useState<string | null>(null);

  // Mistake form state
  const [formOpen, setFormOpen] = useState(false);
  const [mCourseId, setMCourseId] = useState('');
  const [mTopicId, setMTopicId] = useState('');
  const [mTitle, setMTitle] = useState('');
  const [mQuestionRef, setMQuestionRef] = useState('');
  const [mWrong, setMWrong] = useState('');
  const [mCorrect, setMCorrect] = useState('');
  const [mFormula, setMFormula] = useState('');
  const [mLinkedResId, setMLinkedResId] = useState('');
  const [mTimestamp, setMTimestamp] = useState('');
  const [mTags, setMTags] = useState('');

  // Support deep link from StudyMode ("Log Mistake")
  useEffect(() => {
    if (searchParams.get('newMistake') === '1') {
      const cParam = searchParams.get('courseId') ?? '';
      const tParam = searchParams.get('topicId') ?? '';
      setTab('mistakes');
      setFormOpen(true);
      if (cParam) setMCourseId(cParam);
      if (tParam) setMTopicId(tParam);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Default course in mistake form when courses load
  useEffect(() => {
    if (!mCourseId && courses && courses.length > 0) {
      setMCourseId(courses[0]!.id);
    }
  }, [courses, mCourseId]);

  const courseMap = useMemo(() => {
    const m = new Map<string, NonNullable<typeof courses>[number]>();
    for (const c of courses ?? []) m.set(c.id, c);
    return m;
  }, [courses]);

  const topicMap = useMemo(() => {
    const m = new Map<string, NonNullable<typeof topics>[number]>();
    for (const tp of topics ?? []) m.set(tp.id, tp);
    return m;
  }, [topics]);

  const assignmentMap = useMemo(() => {
    const m = new Map<string, NonNullable<typeof assignments>[number]>();
    for (const a of assignments ?? []) m.set(a.id, a);
    return m;
  }, [assignments]);

  const progressMap = useMemo(() => {
    const m = new Map<string, { mastery: MasteryLevel; practice: PracticeLevel; lastReviewedAt: string | null }>();
    for (const p of topicProgress ?? []) {
      m.set(p.topicId, {
        mastery: p.masteryLevel,
        practice: p.practiceLevel,
        lastReviewedAt: p.lastReviewedAt,
      });
    }
    return m;
  }, [topicProgress]);

  const formTopics = useMemo(
    () => (topics ?? []).filter((tp) => tp.courseInstanceId === mCourseId),
    [topics, mCourseId],
  );

  const formAssignments = useMemo(
    () =>
      (assignments ?? []).filter(
        (a) => a.courseInstanceId === mCourseId && (!mTopicId || a.topicId === mTopicId),
      ),
    [assignments, mCourseId, mTopicId],
  );

  const filteredMistakes = useMemo(() => {
    return [...(mistakes ?? [])]
      .filter((m) => {
        if (courseFilter !== 'all' && m.courseInstanceId !== courseFilter) return false;
        if (!showResolved && m.isResolved) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [mistakes, courseFilter, showResolved]);

  const weakQueue = useMemo(() => {
    const flaggedSet = new Set((revisionFlags ?? []).map((f) => f.targetId));
    return (topics ?? [])
      .filter((tp) => {
        if (!courseMap.has(tp.courseInstanceId)) return false;
        if (courseFilter !== 'all' && tp.courseInstanceId !== courseFilter) return false;
        const p = progressMap.get(tp.id);
        const mastery = p?.mastery ?? 0;
        const practice = p?.practice ?? 0;
        const isFlagged = flaggedSet.has(tp.id);
        return isFlagged || mastery === 1 || (mastery >= 2 && practice <= 1);
      })
      .map((tp) => ({
        topic: tp,
        isFlagged: flaggedSet.has(tp.id),
        progress: progressMap.get(tp.id) ?? { mastery: 0 as MasteryLevel, practice: 0 as PracticeLevel, lastReviewedAt: null },
      }))
      .sort((a, b) => {
        if (a.isFlagged !== b.isFlagged) return a.isFlagged ? -1 : 1;
        return a.progress.mastery - b.progress.mastery;
      });
  }, [topics, revisionFlags, courseMap, courseFilter, progressMap]);

  const filteredBookmarks = useMemo(() => {
    return [...(bookmarks ?? [])]
      .filter((b) => {
        if (!courseMap.has(b.courseInstanceId)) return false;
        if (courseFilter !== 'all' && b.courseInstanceId !== courseFilter) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [bookmarks, courseMap, courseFilter]);

  async function handleSaveMistake(e: React.FormEvent) {
    e.preventDefault();
    if (!mCourseId) {
      showToast('Create or select a course first.', 'error');
      return;
    }
    const ts = parseTimestamp(mTimestamp);
    if (mTimestamp.trim() && ts === null) {
      showToast('Use MM:SS, HH:MM:SS, or seconds for timestamp.', 'error');
      return;
    }
    try {
      await createMistake({
        courseInstanceId: mCourseId,
        topicId: mTopicId || null,
        title: mTitle,
        questionRef: mQuestionRef,
        whatWentWrong: mWrong,
        correctReasoning: mCorrect,
        formulaLatex: mFormula || null,
        linkedAssignmentId: mLinkedResId || null,
        timestampSeconds: ts,
        tags: mTags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setMTitle('');
      setMQuestionRef('');
      setMWrong('');
      setMCorrect('');
      setMFormula('');
      setMLinkedResId('');
      setMTimestamp('');
      setMTags('');
      setFormOpen(false);
      showToast(lang === 'he' ? 'הטעות נשמרה ביומן החזרה' : 'Saved to Mistake Journal', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save mistake', 'error');
    }
  }

  const openMistakesCount = (mistakes ?? []).filter((m) => !m.isResolved).length;

  return (
    <div className="space-y-7">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1">
          <h2 className="text-3xl font-semibold tracking-tight text-[#F4F3EF]">
            {lang === 'he' ? 'יומן טעויות ותור חזרה' : 'Mistake Journal & Revision Queue'}
          </h2>
          <p className="text-sm text-[#A9A8A1]">
            {lang === 'he'
              ? 'תיעוד טעויות תרגול עם נוסחאות LaTeX, חזרה על נושאים חלשים וקפיצה ישירה לסימניות.'
              : 'Capture problem-set mistakes with KaTeX formulas, drill weak topics, and jump straight to bookmarked timestamps.'}
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
          {courses && courses.length > 0 && (
            <select
              aria-label="Filter revision items by course"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="min-h-[38px] rounded-lg border border-white/[0.09] bg-[#121720] px-3 text-xs text-[#F4F3EF]"
            >
              <option value="all">{lang === 'he' ? 'כל הקורסים' : 'All courses'}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === 'he' && c.titleHe ? c.titleHe : c.title}
                </option>
              ))}
            </select>
          )}
          <PrimaryButton
            onClick={() => {
              setTab('mistakes');
              setFormOpen((v) => !v);
            }}
          >
            <Plus className="h-4 w-4" />
            <span>{lang === 'he' ? 'תיעוד טעות חדשה' : 'Log Mistake'}</span>
          </PrimaryButton>
        </div>
      </section>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Revision sections"
        className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#121720] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'mistakes'}
          onClick={() => setTab('mistakes')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
            tab === 'mistakes'
              ? 'bg-white/[0.08] text-[#F4F3EF]'
              : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
          }`}
        >
          <AlertCircle className="h-3.5 w-3.5 text-[#F87171]" />
          <span>{lang === 'he' ? 'יומן טעויות' : 'Mistake Journal'}</span>
          <span className="font-mono text-[11px] text-[#A9A8A1] tabular-nums">
            ({openMistakesCount})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'weak'}
          onClick={() => setTab('weak')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
            tab === 'weak'
              ? 'bg-white/[0.08] text-[#F4F3EF]'
              : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
          }`}
        >
          <Flag className="h-3.5 w-3.5 text-[#FBBF24]" />
          <span>{lang === 'he' ? 'נושאים חלשים וחזרה' : 'Weak Topics & Queue'}</span>
          <span className="font-mono text-[11px] text-[#A9A8A1] tabular-nums">
            ({weakQueue.length})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'bookmarks'}
          onClick={() => setTab('bookmarks')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
            tab === 'bookmarks'
              ? 'bg-white/[0.08] text-[#F4F3EF]'
              : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
          }`}
        >
          <Bookmark className="h-3.5 w-3.5 text-[#C8FF2E]" />
          <span>{lang === 'he' ? 'סימניות' : 'Bookmarks'}</span>
          <span className="font-mono text-[11px] text-[#A9A8A1] tabular-nums">
            ({filteredBookmarks.length})
          </span>
        </button>
      </div>

      {/* TAB 1: MISTAKE JOURNAL */}
      {tab === 'mistakes' && (
        <div className="space-y-5">
          {formOpen && (
            <form
              onSubmit={(e) => void handleSaveMistake(e)}
              className="rounded-lg surface-panel p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">
                  {lang === 'he' ? 'תיעוד טעות מתרגיל / מבחן' : 'Log a Problem-Set or Exam Mistake'}
                </h3>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                >
                  {lang === 'he' ? 'סגירה' : 'Close'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'קורס' : 'Course'}</span>
                  <select
                    required
                    value={mCourseId}
                    onChange={(e) => {
                      setMCourseId(e.target.value);
                      setMTopicId('');
                      setMLinkedResId('');
                    }}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  >
                    <option value="">{lang === 'he' ? 'בחר קורס' : 'Select course...'}</option>
                    {(courses ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'he' && c.titleHe ? c.titleHe : c.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'נושא (אופציונלי)' : 'Topic (Optional)'}</span>
                  <select
                    value={mTopicId}
                    onChange={(e) => setMTopicId(e.target.value)}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  >
                    <option value="">{lang === 'he' ? 'כללי בקורס' : 'General / Course-wide'}</option>
                    {formTopics.map((tp) => (
                      <option key={tp.id} value={tp.id}>
                        {lang === 'he' && tp.titleHe ? tp.titleHe : tp.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'כותרת קצרה לטעות' : 'Mistake Title (Required)'}</span>
                  <input
                    type="text"
                    required
                    value={mTitle}
                    onChange={(e) => setMTitle(e.target.value)}
                    placeholder="e.g. Forgot sign flip when swapping matrix rows"
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  />
                </label>

                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'מקור השאלה (שיעורי בית / מבחן)' : 'Question Reference (HW / Past Exam)'}</span>
                  <input
                    type="text"
                    value={mQuestionRef}
                    onChange={(e) => setMQuestionRef(e.target.value)}
                    placeholder="e.g. HW 4 Q2(b) or Moed A 2025 Q3"
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'מה השתבש?' : 'What went wrong? (Required)'}</span>
                  <textarea
                    required
                    rows={3}
                    value={mWrong}
                    onChange={(e) => setMWrong(e.target.value)}
                    placeholder="Assumed det(A + B) = det(A) + det(B)..."
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  />
                </label>

                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'הדרך הנכונה / כלל אצבע' : 'Correct reasoning / rule (Required)'}</span>
                  <textarea
                    required
                    rows={3}
                    value={mCorrect}
                    onChange={(e) => setMCorrect(e.target.value)}
                    placeholder="Determinant is multiplicative det(AB) = det(A)det(B), never additive..."
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  />
                </label>
              </div>

              {/* Formula / Theorem with Live KaTeX Preview */}
              <div className="space-y-2">
                <label className="block space-y-1 text-xs text-[#A9A8A1]">
                  <span>
                    {lang === 'he'
                      ? 'נוסחה / משפט ב-LaTeX (אופציונלי — רינדור KaTeX חי)'
                      : 'Formula or Theorem in LaTeX (Optional — live KaTeX preview)'}
                  </span>
                  <input
                    type="text"
                    dir="ltr"
                    value={mFormula}
                    onChange={(e) => setMFormula(e.target.value)}
                    placeholder="e.g. \det(A - \lambda I) = 0 \quad \text{or} \quad \sum I_{\text{in}} = \sum I_{\text{out}}"
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs font-mono text-[#F4F3EF]"
                  />
                </label>
                {mFormula.trim() && <MathFormula latex={mFormula} />}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'הרצאה מקושרת (אופציונלי)' : 'Linked Video / Resource (Optional)'}</span>
                  <select
                    value={mLinkedResId}
                    onChange={(e) => setMLinkedResId(e.target.value)}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs text-[#F4F3EF]"
                  >
                    <option value="">{lang === 'he' ? 'ללא' : 'None'}</option>
                    {formAssignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'חותמת זמן (MM:SS)' : 'Timestamp (MM:SS)'}</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={mTimestamp}
                    onChange={(e) => setMTimestamp(e.target.value)}
                    placeholder="14:30"
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs font-mono text-[#F4F3EF]"
                  />
                </label>

                <label className="space-y-1 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'תגיות (מופרדות בפסיק)' : 'Tags (comma-separated)'}</span>
                  <input
                    type="text"
                    value={mTags}
                    onChange={(e) => setMTags(e.target.value)}
                    placeholder="sign-error, exam-trap"
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs text-[#F4F3EF]"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <SecondaryButton onClick={() => setFormOpen(false)}>
                  {lang === 'he' ? 'ביטול' : 'Cancel'}
                </SecondaryButton>
                <PrimaryButton type="submit">
                  {lang === 'he' ? 'שמירה ביומן' : 'Save Mistake'}
                </PrimaryButton>
              </div>
            </form>
          )}

          <div className="flex items-center justify-between text-xs text-[#A9A8A1]">
            <span>
              {lang === 'he'
                ? `${filteredMistakes.length} רשומות מוצגות`
                : `${filteredMistakes.length} mistake(s) shown`}
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showResolved}
                onChange={(e) => setShowResolved(e.target.checked)}
              />
              <span>{lang === 'he' ? 'הצג גם טעויות שנפתרו' : 'Show resolved mistakes'}</span>
            </label>
          </div>

          {filteredMistakes.length === 0 ? (
            <div className="rounded-lg surface-panel p-6 text-sm text-[#A9A8A1]">
              {lang === 'he'
                ? 'אין טעויות פתוחות ביומן עדיין. תעד כאן טעויות מתרגילי בית או מבחנים ישנים כדי לא לחזור עליהן במועד א׳.'
                : 'No open mistakes logged yet. Record tricky homework or past-exam mistakes here with LaTeX formulas so you drill them before exams.'}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredMistakes.map((m) => {
                const course = courseMap.get(m.courseInstanceId);
                const topic = m.topicId ? topicMap.get(m.topicId) : null;
                const linkedRes = m.linkedAssignmentId
                  ? assignmentMap.get(m.linkedAssignmentId)
                  : null;
                const studyLink = topic
                  ? `/study/${m.courseInstanceId}/${topic.id}${
                      m.linkedAssignmentId || m.timestampSeconds !== null
                        ? `?${new URLSearchParams({
                            ...(m.linkedAssignmentId ? { res: m.linkedAssignmentId } : {}),
                            ...(m.timestampSeconds !== null
                              ? { t: String(m.timestampSeconds) }
                              : {}),
                          }).toString()}`
                        : ''
                    }`
                  : null;

                return (
                  <article
                    key={m.id}
                    className={`rounded-lg surface-panel p-5 space-y-3.5 ${
                      m.isResolved ? 'opacity-75' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-[#F4F3EF]">{m.title}</h3>
                          {m.isResolved && (
                            <span className="text-xs font-medium text-[#34D399]">
                              · {lang === 'he' ? 'נפתר' : 'Resolved'}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1]">
                          {course && (
                            <span>
                              {lang === 'he' && course.titleHe ? course.titleHe : course.title}
                            </span>
                          )}
                          {topic && (
                            <>
                              <MetaDot />
                              <span>
                                {lang === 'he' && topic.titleHe ? topic.titleHe : topic.title}
                              </span>
                            </>
                          )}
                          {m.questionRef && (
                            <>
                              <MetaDot />
                              <span className="text-[#E2E8F0]">{m.questionRef}</span>
                            </>
                          )}
                          {m.lastReviewedAt && (
                            <>
                              <MetaDot />
                              <span className="text-[#34D399]">
                                {lang === 'he' ? 'נחזר לאחרונה:' : 'Reviewed'}{' '}
                                {new Date(m.lastReviewedAt).toLocaleDateString()}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <SecondaryButton
                          onClick={async () => {
                            await markMistakeReviewedToday(m.id);
                            showToast(
                              lang === 'he' ? 'סומן כנחזר היום' : 'Marked reviewed today',
                              'success',
                            );
                          }}
                          className="min-h-[32px] px-2.5 py-1 text-xs"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{lang === 'he' ? 'חזרתי היום' : 'Reviewed Today'}</span>
                        </SecondaryButton>

                        <SecondaryButton
                          onClick={() => void updateMistake(m.id, { isResolved: !m.isResolved })}
                          className="min-h-[32px] px-2.5 py-1 text-xs"
                        >
                          <CheckCircle2
                            className={`h-3.5 w-3.5 ${m.isResolved ? 'text-[#34D399]' : ''}`}
                          />
                          <span>
                            {m.isResolved
                              ? lang === 'he'
                                ? 'פתיחה מחדש'
                                : 'Reopen'
                              : lang === 'he'
                                ? 'סמן כנפתר'
                                : 'Resolve'}
                          </span>
                        </SecondaryButton>

                        {confirmDeleteMistakeId === m.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteMistake(m.id);
                                setConfirmDeleteMistakeId(null);
                                showToast(lang === 'he' ? 'הטעות נמחקה' : 'Mistake deleted', 'info');
                              }}
                              className="rounded-md bg-[#991B1B] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#B91C1C] cursor-pointer"
                            >
                              {lang === 'he' ? 'אישור' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMistakeId(null)}
                              className="rounded-md border border-[#F4F3EF]/[0.1] px-2 py-1 text-[11px] text-[#A9A8A1] hover:text-white cursor-pointer"
                            >
                              {lang === 'he' ? 'ביטול' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMistakeId(m.id)}
                            aria-label={`Delete mistake ${m.title}`}
                            className="p-1.5 text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                      <div className="rounded-lg border border-[#7F1D1D]/50 bg-[#1B1215] p-3.5 space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#FCA5A5]">
                          {lang === 'he' ? 'מה השתבש' : 'What went wrong'}
                        </div>
                        <p className="text-xs text-[#E2E8F0] whitespace-pre-wrap leading-relaxed">
                          {m.whatWentWrong}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#14532D]/60 bg-[#0F1B14] p-3.5 space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6EE7B7]">
                          {lang === 'he' ? 'הדרך הנכונה' : 'Correct reasoning'}
                        </div>
                        <p className="text-xs text-[#E2E8F0] whitespace-pre-wrap leading-relaxed">
                          {m.correctReasoning}
                        </p>
                      </div>
                    </div>

                    {m.formulaLatex && <MathFormula latex={m.formulaLatex} />}

                    {(studyLink || m.tags.length > 0) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <div className="flex flex-wrap items-center gap-2 text-[#A9A8A1]">
                          {m.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2 py-0.5 font-mono text-[11px]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                        {studyLink && (
                          <Link
                            to={studyLink}
                            className="inline-flex items-center gap-1.5 font-medium text-[#C8FF2E] hover:underline"
                          >
                            <Clock className="h-3.5 w-3.5" />
                            <span>
                              {linkedRes ? linkedRes.title : lang === 'he' ? 'מעבר לנושא' : 'Open in Study Mode'}
                              {m.timestampSeconds !== null ? ` @ ${formatClock(m.timestampSeconds)}` : ''}
                            </span>
                          </Link>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: WEAK TOPICS & REVIEW QUEUE */}
      {tab === 'weak' && (
        <div className="space-y-3">
          {weakQueue.length === 0 ? (
            <div className="rounded-lg surface-panel p-6 text-sm text-[#A9A8A1]">
              {lang === 'he'
                ? 'אין כרגע נושאים חלשים או מסומנים לחזרה.'
                : 'No flagged or weak topics in your review queue right now.'}
            </div>
          ) : (
            <div className="rounded-lg surface-panel divide-y divide-white/[0.06]">
              {weakQueue.map(({ topic, isFlagged, progress }) => {
                const course = courseMap.get(topic.courseInstanceId);
                return (
                  <div key={topic.id} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#F4F3EF]">
                            {lang === 'he' && topic.titleHe ? topic.titleHe : topic.title}
                          </span>
                          {isFlagged && (
                            <span className="text-xs font-medium text-[#FBBF24]">
                              · {lang === 'he' ? 'מסומן לחזרה' : 'Flagged'}
                            </span>
                          )}
                        </div>
                        {course && (
                          <div className="text-xs text-[#A9A8A1]">
                            {lang === 'he' && course.titleHe ? course.titleHe : course.title}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <SecondaryButton
                          onClick={async () => {
                            await updateTopicProgress(topic.courseInstanceId, topic.id, {
                              markReviewed: true,
                            });
                            if (isFlagged) {
                              await toggleTopicRevisionFlag(topic.courseInstanceId, topic.id);
                            }
                            showToast(
                              lang === 'he' ? 'הנושא סומן כנחזר היום' : 'Topic marked reviewed today',
                              'success',
                            );
                          }}
                          className="min-h-[32px] px-2.5 py-1 text-xs"
                        >
                          <Check className="h-3.5 w-3.5 text-[#34D399]" />
                          <span>{lang === 'he' ? 'חזרתי היום' : 'Mark Reviewed Today'}</span>
                        </SecondaryButton>

                        <Link
                          to={`/study/${topic.courseInstanceId}/${topic.id}`}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2.5 py-1 text-xs font-medium text-[#C8FF2E] hover:text-[#D6FF5C]"
                        >
                          <Focus className="h-3.5 w-3.5" />
                          <span>{lang === 'he' ? 'למידה ממוקדת' : 'Focus Study'}</span>
                        </Link>
                      </div>
                    </div>

                    <QuickProgressControls
                      courseInstanceId={topic.courseInstanceId}
                      topicId={topic.id}
                      masteryLevel={progress.mastery}
                      practiceLevel={progress.practice}
                      compact
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BOOKMARKS */}
      {tab === 'bookmarks' && (
        <div className="space-y-3">
          {filteredBookmarks.length === 0 ? (
            <div className="rounded-lg surface-panel p-6 text-sm text-[#A9A8A1]">
              {lang === 'he'
                ? 'עדיין אין סימניות שמורות. שמור סימניות נושא או חותמות זמן מתוך מסך הקורס או מצב המיקוד.'
                : 'No bookmarks saved yet. Bookmark topics from any Course page or timestamp key moments in Focus Study Mode.'}
            </div>
          ) : (
            <div className="rounded-lg surface-panel divide-y divide-white/[0.06]">
              {filteredBookmarks.map((bm) => {
                const course = courseMap.get(bm.courseInstanceId);
                const topic = topicMap.get(bm.targetId);
                const studyUrl = topic
                  ? `/study/${bm.courseInstanceId}/${topic.id}${
                      bm.timestampSeconds !== null ? `?t=${bm.timestampSeconds}` : ''
                    }`
                  : `/courses/${bm.courseInstanceId}`;

                return (
                  <div
                    key={bm.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {bm.timestampSeconds !== null && (
                          <Ltr className="font-mono text-xs text-[#C8FF2E]">
                            {formatClock(bm.timestampSeconds)}
                          </Ltr>
                        )}
                        <Link
                          to={studyUrl}
                          className="font-medium text-[#F4F3EF] hover:text-[#C8FF2E] truncate"
                        >
                          {bm.label ||
                            (topic
                              ? lang === 'he' && topic.titleHe
                                ? topic.titleHe
                                : topic.title
                              : 'Bookmark')}
                        </Link>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1]">
                        {course && (
                          <span>
                            {lang === 'he' && course.titleHe ? course.titleHe : course.title}
                          </span>
                        )}
                        {topic && bm.label && (
                          <>
                            <MetaDot />
                            <span>
                              {lang === 'he' && topic.titleHe ? topic.titleHe : topic.title}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <Link
                        to={studyUrl}
                        className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2.5 py-1 text-xs font-medium text-[#C8FF2E] hover:text-[#D6FF5C]"
                      >
                        <Focus className="h-3.5 w-3.5" />
                        <span>{lang === 'he' ? 'פתיחה' : 'Jump'}</span>
                      </Link>
                      {confirmDeleteBookmarkId === bm.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteBookmark(bm.id);
                              setConfirmDeleteBookmarkId(null);
                              showToast(lang === 'he' ? 'הסימנייה נמחקה' : 'Bookmark deleted', 'info');
                            }}
                            className="rounded-md bg-[#991B1B] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#B91C1C] cursor-pointer"
                          >
                            {lang === 'he' ? 'אישור' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBookmarkId(null)}
                            className="rounded-md border border-[#F4F3EF]/[0.1] px-2 py-1 text-[11px] text-[#A9A8A1] hover:text-white cursor-pointer"
                          >
                            {lang === 'he' ? 'ביטול' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBookmarkId(bm.id)}
                          aria-label="Delete bookmark"
                          className="p-1 text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
