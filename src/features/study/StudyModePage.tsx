import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ExternalLink,
  Flag,
  Link2,
  Play,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import {
  createBookmark,
  deleteBookmark,
  repairAssignmentLink,
  setResourceManualOverride,
  toggleFavoriteLecturer,
  toggleTopicRevisionFlag,
  updateTopicMetadata,
} from '../../storage/repositories/academicRepo';
import { computeTopicCoverage } from '../../domain/coverage/coverageEngine';
import { computeAssignmentCompletion } from '../../domain/playback/watchedIntervals';
import {
  TOPIC_COVERAGE_STATUSES,
  type ResourceProgress,
  type TopicCoverageStatus,
} from '../../domain/types';
import { YouTubeStudyPlayer } from '../../components/YouTubeStudyPlayer';
import { Ltr, MetaDot, PrimaryButton, SecondaryButton } from '../../ui/Primitives';
import { QuickProgressControls } from '../../ui/QuickProgressControls';
import {
  isValidYouTubeVideoId,
  safeExternalHref,
} from '../../domain/security/urlValidation';

function parseTimestampToSeconds(input: string): number | null {
  const clean = input.trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) return Number(clean);
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  return null;
}

function formatSeconds(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Distraction-Free Study Mode: hides main sidebar, dashboards, and extra navigation.
 * Keeps current topic, resources (with favorite lecturers prioritized), optional YouTube embed
 * obeying YouTube Premium settings, timestamp bookmarks, quick Mastery & Practice updates,
 * Prev/Next topic navigation, and Exit Focus Mode while preserving all progress.
 */
export function StudyModePage() {
  const { courseId, topicId } = useParams<{ courseId: string; topicId: string }>();
  const navigate = useNavigate();
  const { t, lang, syncedPrefs, devicePrefs, showToast } = useApp();

  const course = useLiveQuery(() => (courseId ? db.courses.get(courseId) : undefined), [courseId]);
  const courseTopics = useLiveQuery(
    () =>
      courseId
        ? db.topics
            .where('courseInstanceId')
            .equals(courseId)
            .filter((tp) => !tp.isArchived)
            .sortBy('syllabusOrder')
        : [],
    [courseId],
  );
  const topic = useMemo(
    () => (courseTopics ?? []).find((tp) => tp.id === topicId) ?? null,
    [courseTopics, topicId],
  );
  const topicAssignments = useLiveQuery(
    () =>
      topicId
        ? db.assignments
            .where('topicId')
            .equals(topicId)
            .filter((a) => !a.isArchived)
            .toArray()
        : [],
    [topicId],
  );
  const progress = useLiveQuery(
    () => (courseId && topicId ? db.topicProgress.get(`${courseId}::${topicId}`) : undefined),
    [courseId, topicId],
  );
  const resourceProgressList = useLiveQuery(
    () => (courseId ? db.resourceProgress.where('courseInstanceId').equals(courseId).toArray() : []),
    [courseId],
  );
  const activeFlag = useLiveQuery(
    () =>
      topicId
        ? db.revisionFlags
            .where('targetId')
            .equals(topicId)
            .filter((f) => f.deletedAt === null && !f.isReviewed && f.targetKind === 'topic')
            .first()
        : undefined,
    [topicId],
  );
  const bookmarks = useLiveQuery(
    () =>
      topicId
        ? db.bookmarks
            .where('targetId')
            .equals(topicId)
            .filter((b) => b.deletedAt === null)
            .toArray()
        : [],
    [topicId],
  );

  const [searchParams] = useSearchParams();
  const [activeEmbedResId, setActiveEmbedResId] = useState<string | null>(null);
  const [embedStartSec, setEmbedStartSec] = useState<number>(0);
  const [bmTimeInput, setBmTimeInput] = useState('');
  const [bmLabelInput, setBmLabelInput] = useState('');
  const [repairingResId, setRepairingResId] = useState<string | null>(null);
  const [repairUrlInput, setRepairUrlInput] = useState('');

  const favSet = useMemo(
    () => new Set((syncedPrefs?.favoriteLecturers ?? []).map((f) => f.toLowerCase())),
    [syncedPrefs?.favoriteLecturers],
  );

  const sortedAssignments = useMemo(() => {
    const list = [...(topicAssignments ?? [])];
    // Prioritize favorite lecturers for alternative/peer resources without ever hiding essential items
    return list.sort((a, b) => {
      const pOrder = { essential: 0, recommended: 1, optional: 2 };
      if (pOrder[a.priority] !== pOrder[b.priority]) return pOrder[a.priority] - pOrder[b.priority];
      const aFav = a.lecturer && favSet.has(a.lecturer.toLowerCase()) ? 1 : 0;
      const bFav = b.lecturer && favSet.has(b.lecturer.toLowerCase()) ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      return a.syllabusOrder - b.syllabusOrder;
    });
  }, [topicAssignments, favSet]);

  // Honor deep-link query params (?res=<assignmentId>&t=<seconds>) from Bookmarks / Mistake Journal
  useEffect(() => {
    const resParam = searchParams.get('res');
    const tParam = searchParams.get('t');
    if (!resParam && !tParam) return;
    const matched = resParam
      ? sortedAssignments.find((a) => a.id === resParam && a.currentTarget.youtubeVideoId)
      : sortedAssignments.find((a) => a.currentTarget.youtubeVideoId);
    if (matched) {
      setActiveEmbedResId(matched.id);
      const sec = tParam && /^\d+$/.test(tParam) ? Number(tParam) : matched.currentTarget.startSeconds ?? 0;
      setEmbedStartSec(sec);
    }
  }, [searchParams, sortedAssignments]);

  const rpByKey = useMemo(() => {
    const m = new Map<string, ResourceProgress>();
    for (const rp of resourceProgressList ?? []) {
      m.set(`${rp.assignmentId}::${rp.targetRevisionId}`, rp);
    }
    return m;
  }, [resourceProgressList]);

  if (!course || !topic) {
    return (
      <div className="min-h-screen bg-[#0A0C0F] text-[#F4F3EF] p-6 flex items-center justify-center">
        <div className="max-w-md w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-6 space-y-4">
          <p className="text-sm text-[#A9A8A1]">
            {lang === 'he' ? 'הנושא לא נמצא.' : 'Topic not found.'}
          </p>
          <SecondaryButton onClick={() => navigate('/courses')}>
            {lang === 'he' ? 'חזרה לקורסים' : 'Back to Courses'}
          </SecondaryButton>
        </div>
      </div>
    );
  }

  const idx = (courseTopics ?? []).findIndex((tp) => tp.id === topic.id);
  const prevTopic = idx > 0 ? courseTopics?.[idx - 1] ?? null : null;
  const nextTopic =
    idx >= 0 && courseTopics && idx < courseTopics.length - 1 ? courseTopics[idx + 1] ?? null : null;

  const coverage = computeTopicCoverage(topic, topicAssignments ?? []);
  const embedHost =
    devicePrefs?.youtubeEmbedMode === 'nocookie'
      ? 'https://www.youtube-nocookie.com'
      : 'https://www.youtube.com';

  const activeEmbedRes = sortedAssignments.find((a) => a.id === activeEmbedResId) ?? null;

  async function handleAddBookmark(e: React.FormEvent) {
    e.preventDefault();
    if (!course || !topic) return;
    const sec = parseTimestampToSeconds(bmTimeInput);
    if (bmTimeInput.trim() && sec === null) {
      showToast('Use MM:SS, HH:MM:SS, or seconds for timestamp.', 'error');
      return;
    }
    await createBookmark({
      courseInstanceId: course.id,
      targetKind: sec !== null ? 'timestamp' : 'topic',
      targetId: topic.id,
      timestampSeconds: sec,
      label: bmLabelInput.trim() || null,
    });
    setBmTimeInput('');
    setBmLabelInput('');
    showToast(lang === 'he' ? 'סימנייה נשמרה' : 'Bookmark saved', 'success');
  }

  async function handleRepairLink(e: React.FormEvent, assignmentId: string) {
    e.preventDefault();
    try {
      await repairAssignmentLink(assignmentId, repairUrlInput);
      setRepairingResId(null);
      setRepairUrlInput('');
      showToast(lang === 'he' ? 'הקישור עודכן ואומת' : 'Link updated & verified', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid URL', 'error');
    }
  }

  const coverageLabels: Record<TopicCoverageStatus, string> =
    lang === 'he'
      ? {
          covered: 'מכוסה',
          partial: 'כיסוי חלקי',
          missing_resources: 'חסרים משאבים',
          unverified: 'לא מאומת',
          outside_syllabus: 'מחוץ לסילבוס',
        }
      : {
          covered: 'Covered',
          partial: 'Partially covered',
          missing_resources: 'Missing resources',
          unverified: 'Unverified',
          outside_syllabus: 'Outside syllabus',
        };

  return (
    <div className="min-h-screen bg-[#0A0C0F] text-[#F4F3EF] flex flex-col">
      {/* Minimal Distraction-Free Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#F4F3EF]/[0.1] bg-[#111419]/95 backdrop-blur px-4 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={`/courses/${course.id}`}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 text-xs font-medium text-[#F4F3EF] hover:bg-[#161A21] shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            <span>{lang === 'he' ? 'יציאה ממצב מיקוד' : 'Exit Focus Mode'}</span>
          </Link>
          <span className="text-xs text-[#A9A8A1] truncate">
            {lang === 'he' && course.titleHe ? course.titleHe : course.title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!prevTopic}
            onClick={() => {
              if (prevTopic) {
                setActiveEmbedResId(null);
                navigate(`/study/${course.id}/${prevTopic.id}`);
              }
            }}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 text-xs text-[#F4F3EF] hover:bg-[#161A21] disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{lang === 'he' ? 'הקודם' : 'Previous'}</span>
          </button>
          <button
            type="button"
            disabled={!nextTopic}
            onClick={() => {
              if (nextTopic) {
                setActiveEmbedResId(null);
                navigate(`/study/${course.id}/${nextTopic.id}`);
              }
            }}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 text-xs text-[#F4F3EF] hover:bg-[#161A21] disabled:opacity-40 cursor-pointer"
          >
            <span className="hidden sm:inline">{lang === 'he' ? 'הבא' : 'Next'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {/* Topic Title + Instant Mastery, Practice, Difficulty, Importance, Coverage, Flag */}
        <section className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F4F3EF]">
                {lang === 'he' && topic.titleHe ? topic.titleHe : topic.title}
              </h1>
              {topic.aliases.length > 0 && (
                <p className="text-xs text-[#A9A8A1]">{topic.aliases.join(' · ')}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Syllabus coverage status"
                value={coverage.status}
                onChange={(e) =>
                  void updateTopicMetadata(topic.id, {
                    coverageStatus: e.target.value as TopicCoverageStatus,
                  })
                }
                className="rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 py-1.5 text-xs text-[#A9A8A1] cursor-pointer"
              >
                {TOPIC_COVERAGE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {coverageLabels[st]}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void toggleTopicRevisionFlag(course.id, topic.id)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                  activeFlag
                    ? 'border-[#78350F] bg-[#241A0C] text-[#FCD34D]'
                    : 'border-[#F4F3EF]/[0.1] bg-[#0A0C0F] text-[#A9A8A1] hover:text-[#F4F3EF]'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                <span>
                  {activeFlag
                    ? lang === 'he'
                      ? 'מסומן לחזרה'
                      : 'Flagged for Review'
                    : lang === 'he'
                      ? 'סמן לחזרה'
                      : 'Flag for Review'}
                </span>
              </button>

              <Link
                to={`/revision?newMistake=1&courseId=${course.id}&topicId=${topic.id}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 py-1.5 text-xs font-medium text-[#FCA5A5] hover:bg-[#161A21]"
              >
                <AlertCircle className="h-3.5 w-3.5" />
                <span>{lang === 'he' ? 'תיעוד טעות' : 'Log Mistake'}</span>
              </Link>
            </div>
          </div>

          <div className="pt-2 border-t border-[#F4F3EF]/[0.1]">
            <QuickProgressControls
              courseInstanceId={course.id}
              topicId={topic.id}
              masteryLevel={progress?.masteryLevel ?? 0}
              practiceLevel={progress?.practiceLevel ?? 0}
              difficulty={topic.difficulty}
              examImportance={topic.examImportance}
              showDifficultyAndImportance
            />
          </div>
        </section>

        {/* Active Video Embed (Lazy-loaded YouTube IFrame API with watched-interval tracking & chapters) */}
        {activeEmbedRes?.currentTarget.youtubeVideoId && (
          <YouTubeStudyPlayer
            key={`${activeEmbedRes.id}:${embedStartSec}`}
            courseInstanceId={course.id}
            assignment={activeEmbedRes}
            progress={rpByKey.get(
              `${activeEmbedRes.id}::${activeEmbedRes.currentTarget.targetRevisionId}`,
            )}
            initialStartSeconds={embedStartSec}
            embedHost={embedHost}
            playbackSpeed={syncedPrefs?.defaultPlaybackSpeed ?? 1}
            lang={lang}
            onClose={() => setActiveEmbedResId(null)}
          />
        )}

        {/* Educational Resources */}
        <section className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] divide-y divide-[#F4F3EF]/[0.08]">
          <div className="px-5 py-3.5 text-sm font-semibold text-[#F4F3EF]">
            {lang === 'he' ? 'משאבי למידה לנושא' : 'Educational Resources'}
          </div>
          {sortedAssignments.length === 0 ? (
            <div className="px-5 py-5 text-xs text-[#A9A8A1]">
              {lang === 'he'
                ? 'אין משאבים מקושרים לנושא זה עדיין — ניתן להמשיך לעדכן שליטה ותרגול באופן עצמאי.'
                : 'No educational resources attached yet. You can still track conceptual mastery and practice independently.'}
            </div>
          ) : (
            sortedAssignments.map((res) => {
              const rp = rpByKey.get(`${res.id}::${res.currentTarget.targetRevisionId}`);
              const comp = computeAssignmentCompletion(res.currentTarget, rp);
              const watched = comp.isComplete;
              const watchedPct =
                comp.watchedRatio !== null ? Math.round(comp.watchedRatio * 100) : null;
              const isFav = Boolean(res.lecturer && favSet.has(res.lecturer.toLowerCase()));
              const needsLink = res.currentTarget.verification === 'needs_link' || !res.currentTarget.url;
              return (
                <div key={res.id} className="px-5 py-3.5 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <button
                          type="button"
                          onClick={() =>
                            void setResourceManualOverride(
                              course.id,
                              res.id,
                              res.currentTarget.targetRevisionId,
                              watched ? 'manual_incomplete' : 'manual_complete',
                            )
                          }
                          aria-label={`Mark ${res.title} as watched`}
                          className={`inline-flex h-5 w-5 items-center justify-center rounded border cursor-pointer shrink-0 ${
                            watched
                              ? 'border-[#14532D] bg-[#14532D] text-[#6EE7B7]'
                              : 'border-[#F4F3EF]/[0.1] bg-[#0A0C0F] text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <span className={`font-medium ${watched ? 'line-through text-[#A9A8A1]' : 'text-[#F4F3EF]'}`}>
                          {res.title}
                        </span>
                        {watchedPct !== null && watchedPct > 0 && (
                          <span className="font-mono text-[11px] text-[#34D399] tabular-nums">
                            {watchedPct}%
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 ps-7 text-xs text-[#A9A8A1]">
                        <span>{t.resourceKinds[res.kind]}</span>
                        <MetaDot />
                        <span className="capitalize">{res.priority}</span>
                        {res.lecturer && (
                          <>
                            <MetaDot />
                            <button
                              type="button"
                              onClick={() => void toggleFavoriteLecturer(res.lecturer!)}
                              className={`inline-flex items-center gap-1 cursor-pointer ${
                                isFav ? 'text-[#FBBF24]' : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                              }`}
                              title="Toggle favorite lecturer"
                            >
                              <Star className={`h-3 w-3 ${isFav ? 'fill-current' : ''}`} />
                              <span>{res.lecturer}</span>
                            </button>
                          </>
                        )}
                        {res.currentTarget.durationSeconds && (
                          <>
                            <MetaDot />
                            <Ltr>{Math.round(res.currentTarget.durationSeconds / 60)} min</Ltr>
                          </>
                        )}
                        {rp && rp.resumeSeconds > 5 && !watched && (
                          <>
                            <MetaDot />
                            <span className="text-[#38BDF8] font-mono">
                              {lang === 'he' ? 'המשך מ-' : 'Resume '}
                              <Ltr>{formatSeconds(rp.resumeSeconds)}</Ltr>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 ps-7 sm:ps-0 shrink-0">
                      {needsLink && (
                        <SecondaryButton
                          onClick={() => {
                            setRepairingResId(repairingResId === res.id ? null : res.id);
                            setRepairUrlInput(res.currentTarget.url ?? '');
                          }}
                          className="min-h-[34px] px-3 py-1 text-xs text-[#FBBF24]"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>{lang === 'he' ? 'תיקון קישור' : 'Repair link'}</span>
                        </SecondaryButton>
                      )}
                      {res.currentTarget.youtubeVideoId && (
                        <SecondaryButton
                          onClick={() => {
                            const start =
                              rp && rp.resumeSeconds > 5
                                ? rp.resumeSeconds
                                : res.currentTarget.startSeconds ?? 0;
                            setEmbedStartSec(start);
                            setActiveEmbedResId(res.id);
                          }}
                          className="min-h-[34px] px-3 py-1 text-xs"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>{lang === 'he' ? 'נגן כאן' : 'Embed'}</span>
                        </SecondaryButton>
                      )}
                      {(() => {
                        const validYtId = isValidYouTubeVideoId(res.currentTarget.youtubeVideoId)
                          ? res.currentTarget.youtubeVideoId
                          : null;
                        const safeHref =
                          validYtId && rp && rp.resumeSeconds > 5
                            ? `https://www.youtube.com/watch?v=${validYtId}&t=${Math.floor(rp.resumeSeconds)}s`
                            : safeExternalHref(res.currentTarget.url);
                        if (!safeHref) return null;
                        return (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-1 text-xs font-medium text-[#C8FF2E] hover:bg-[#161A21]"
                          >
                            <span>
                              {validYtId ? t.actions.openYoutube : 'Open Link'}
                            </span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        );
                      })()}
                    </div>
                  </div>

                  {repairingResId === res.id && (
                    <form
                      onSubmit={(e) => void handleRepairLink(e, res.id)}
                      className="flex flex-wrap items-center gap-2 ps-7 pt-1"
                    >
                      <input
                        type="url"
                        required
                        dir="ltr"
                        value={repairUrlInput}
                        onChange={(e) => setRepairUrlInput(e.target.value)}
                        placeholder="https://www.youtube.com/watch?v=..."
                        className="flex-1 min-w-[220px] rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 py-1.5 text-xs text-[#F4F3EF]"
                      />
                      <PrimaryButton type="submit" className="min-h-[32px] text-xs px-3 py-1">
                        {t.actions.save}
                      </PrimaryButton>
                      <SecondaryButton
                        onClick={() => setRepairingResId(null)}
                        className="min-h-[32px] text-xs px-2.5 py-1"
                      >
                        {t.actions.cancel}
                      </SecondaryButton>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </section>

        {/* Lightweight Timestamp Bookmarks (No note-taking / Notability stays external) */}
        <section className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F3EF]">
            <Bookmark className="h-4 w-4 text-[#C8FF2E]" />
            <span>{lang === 'he' ? 'סימניות זמן' : 'Timestamp Bookmarks'}</span>
          </div>

          <form onSubmit={(e) => void handleAddBookmark(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              dir="ltr"
              value={bmTimeInput}
              onChange={(e) => setBmTimeInput(e.target.value)}
              placeholder="MM:SS (e.g. 14:30)"
              className="w-36 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs text-[#F4F3EF]"
            />
            <input
              type="text"
              value={bmLabelInput}
              onChange={(e) => setBmLabelInput(e.target.value)}
              maxLength={140}
              placeholder={lang === 'he' ? 'תווית קצרה (אופציונלי)' : 'Short label (optional, max 140 chars)'}
              className="flex-1 min-w-[180px] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs text-[#F4F3EF]"
            />
            <SecondaryButton type="submit" className="min-h-[36px] text-xs">
              {lang === 'he' ? 'שמירת סימנייה' : 'Add Bookmark'}
            </SecondaryButton>
          </form>

          {bookmarks && bookmarks.length > 0 && (
            <div className="divide-y divide-[#F4F3EF]/[0.08] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F]">
              {bookmarks.map((bm) => (
                <div key={bm.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {bm.timestampSeconds !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          const firstYt = sortedAssignments.find((a) => a.currentTarget.youtubeVideoId);
                          if (firstYt) {
                            setEmbedStartSec(bm.timestampSeconds!);
                            setActiveEmbedResId(firstYt.id);
                          }
                        }}
                        className="font-mono text-[#C8FF2E] hover:underline cursor-pointer shrink-0"
                      >
                        <Ltr>{formatSeconds(bm.timestampSeconds)}</Ltr>
                      </button>
                    )}
                    <span className="text-[#E2E8F0] truncate">
                      {bm.label || (lang === 'he' ? 'סימנייה' : 'Saved bookmark')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteBookmark(bm.id)}
                    aria-label="Delete bookmark"
                    className="text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
