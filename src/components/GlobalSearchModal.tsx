import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { BookOpen, CornerDownLeft, Focus, Search, Video, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../storage/db';
import { normalizeBilingualText } from '../domain/coverage/coverageEngine';
import type { MasteryLevel, PracticeLevel } from '../domain/types';
import { Ltr, MetaDot } from '../ui/Primitives';
import { QuickProgressControls } from '../ui/QuickProgressControls';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const { lang } = useApp();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const courses = useLiveQuery(
    () => (open ? db.courses.filter((c) => c.deletedAt === null).toArray() : []),
    [open],
  );
  const topics = useLiveQuery(
    () => (open ? db.topics.filter((t) => !t.isArchived).toArray() : []),
    [open],
  );
  const assignments = useLiveQuery(
    () => (open ? db.assignments.filter((a) => !a.isArchived).toArray() : []),
    [open],
  );
  const topicProgress = useLiveQuery(() => (open ? db.topicProgress.toArray() : []), [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const courseMap = useMemo(() => {
    const m = new Map<string, NonNullable<typeof courses>[number]>();
    for (const c of courses ?? []) m.set(c.id, c);
    return m;
  }, [courses]);

  const progressMap = useMemo(() => {
    const m = new Map<string, { mastery: MasteryLevel; practice: PracticeLevel }>();
    for (const p of topicProgress ?? []) {
      m.set(p.topicId, { mastery: p.masteryLevel, practice: p.practiceLevel });
    }
    return m;
  }, [topicProgress]);

  // Pre-normalize bilingual search haystacks once per table snapshot for instant keystroke filtering
  const indexedCourses = useMemo(
    () =>
      (courses ?? []).map((c) => ({
        item: c,
        haystack: normalizeBilingualText(
          [c.title, c.titleEn ?? '', c.titleHe ?? '', c.code ?? '', c.lecturer ?? '', ...c.aliases].join(' '),
        ),
      })),
    [courses],
  );

  const indexedTopics = useMemo(
    () =>
      (topics ?? [])
        .filter((t) => courseMap.has(t.courseInstanceId))
        .map((t) => ({
          item: t,
          haystack: normalizeBilingualText(
            [t.title, t.titleEn ?? '', t.titleHe ?? '', ...t.aliases].join(' '),
          ),
        })),
    [topics, courseMap],
  );

  const indexedResources = useMemo(
    () =>
      (assignments ?? [])
        .filter((a) => courseMap.has(a.courseInstanceId))
        .map((a) => ({
          item: a,
          haystack: normalizeBilingualText(
            [a.title, a.titleEn ?? '', a.titleHe ?? '', a.lecturer ?? '', a.channel ?? '', ...a.aliases].join(' '),
          ),
        })),
    [assignments, courseMap],
  );

  const results = useMemo(() => {
    const norm = normalizeBilingualText(query);
    if (!norm) return { matchedCourses: [], matchedTopics: [], matchedResources: [] };

    const matchedCourses = indexedCourses
      .filter((entry) => entry.haystack.includes(norm))
      .slice(0, 6)
      .map((entry) => entry.item);

    const matchedTopics = indexedTopics
      .filter((entry) => entry.haystack.includes(norm))
      .slice(0, 10)
      .map((entry) => entry.item);

    const matchedResources = indexedResources
      .filter((entry) => entry.haystack.includes(norm))
      .slice(0, 8)
      .map((entry) => entry.item);

    return { matchedCourses, matchedTopics, matchedResources };
  }, [query, indexedCourses, indexedTopics, indexedResources]);

  const flatNavigationTargets = useMemo(() => {
    const targets: Array<{ key: string; to: string }> = [];
    for (const tp of results.matchedTopics) {
      targets.push({ key: `topic:${tp.id}`, to: `/study/${tp.courseInstanceId}/${tp.id}` });
    }
    for (const c of results.matchedCourses) {
      targets.push({ key: `course:${c.id}`, to: `/courses/${c.id}` });
    }
    for (const a of results.matchedResources) {
      targets.push({ key: `res:${a.id}`, to: `/study/${a.courseInstanceId}/${a.topicId}` });
    }
    return targets;
  }, [results]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (flatNavigationTargets.length === 0) return;

      // Do not hijack arrow/enter keys when user is operating an inline <select> inside search results
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'SELECT') return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % flatNavigationTargets.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(
          (prev) => (prev - 1 + flatNavigationTargets.length) % flatNavigationTargets.length,
        );
      } else if (e.key === 'Enter' && tag === 'INPUT') {
        const target = flatNavigationTargets[activeIndex];
        if (target) {
          e.preventDefault();
          onClose();
          navigate(target.to);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, flatNavigationTargets, activeIndex, navigate]);

  if (!open) return null;

  const totalMatches = flatNavigationTargets.length;
  const activeKey = flatNavigationTargets[activeIndex]?.key ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-12 sm:pt-20 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'he' ? 'חיפוש דו-לשוני מהיר' : 'Instant Bilingual Search'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-white/[0.1] bg-[#141923] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <Search className="h-4 w-4 text-[#8B98A8] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'he'
                ? 'חיפוש קורסים, נושאים, מרצים או קיצורים (למשל בתל, חדוא, 0300141)...'
                : 'Search courses, topics, lecturers, or Hebrew aliases (e.g. בתל, span, 0300141)...'
            }
            aria-label={lang === 'he' ? 'חיפוש גלובלי' : 'Global search input'}
            className="flex-1 bg-transparent text-sm text-[#F0F4F8] placeholder:text-[#6E7B8B] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9AA5B4] hover:bg-white/[0.07] hover:text-[#F0F4F8] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-5">
          {!query.trim() ? (
            <p className="text-xs text-[#8B98A8] leading-relaxed">
              {lang === 'he'
                ? 'חיפוש מהיר בכל הקורסים (כולל ארכיון), נושאים, כינויים בעברית ובאנגלית (מנרמל גרשיים וניקוד), ומשאבי למידה. ניתן לעדכן שליטה ותרגול ישירות מתוצאות החיפוש.'
                : 'Searches across all courses (including archived), topics, Hebrew/English aliases (normalizing quotes & punctuation like בת"ל / בתל), resources, and lecturers. Update Mastery & Practice inline from results.'}
            </p>
          ) : totalMatches === 0 ? (
            <p className="text-sm text-[#9AA5B4] py-4 text-center">
              {lang === 'he' ? 'לא נמצאו תוצאות תואמות.' : 'No matching courses, topics, or resources.'}
            </p>
          ) : (
            <>
              {results.matchedTopics.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#8B98A8]">
                    {lang === 'he' ? 'נושאים (עדכון מהיר)' : 'Topics (Quick Mastery & Focus)'}
                  </h3>
                  <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#0D1117] overflow-hidden">
                    {results.matchedTopics.map((tp) => {
                      const course = courseMap.get(tp.courseInstanceId);
                      const prog = progressMap.get(tp.id) ?? { mastery: 0, practice: 0 };
                      const topicLabel = lang === 'he' && tp.titleHe ? tp.titleHe : tp.title;
                      const courseLabel = course
                        ? lang === 'he' && course.titleHe
                          ? course.titleHe
                          : course.title
                        : '';
                      const isHighlighted = activeKey === `topic:${tp.id}`;
                      return (
                        <div
                          key={tp.id}
                          className={`p-3 space-y-2 transition-colors ${
                            isHighlighted ? 'bg-[#172235]' : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  navigate(`/courses/${tp.courseInstanceId}`);
                                }}
                                className="text-sm font-medium text-[#F0F4F8] hover:text-[#60A5FA] text-start cursor-pointer"
                              >
                                {topicLabel}
                              </button>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8B98A8]">
                                <span>{courseLabel}</span>
                                {course?.code && (
                                  <>
                                    <MetaDot />
                                    <Ltr className="font-mono">{course.code}</Ltr>
                                  </>
                                )}
                                {tp.aliases.length > 0 && (
                                  <>
                                    <MetaDot />
                                    <span>{tp.aliases.join(' · ')}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                navigate(`/study/${tp.courseInstanceId}/${tp.id}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#1E2631] px-2.5 py-1 text-xs font-medium text-[#93C5FD] hover:text-white cursor-pointer shrink-0"
                            >
                              <Focus className="h-3.5 w-3.5" />
                              <span>{lang === 'he' ? 'למידה ממוקדת' : 'Focus Study'}</span>
                            </button>
                          </div>

                          <QuickProgressControls
                            courseInstanceId={tp.courseInstanceId}
                            topicId={tp.id}
                            masteryLevel={prog.mastery}
                            practiceLevel={prog.practice}
                            compact
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {results.matchedCourses.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#8B98A8]">
                    {lang === 'he' ? 'קורסים' : 'Courses'}
                  </h3>
                  <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#0D1117] overflow-hidden">
                    {results.matchedCourses.map((c) => {
                      const isHighlighted = activeKey === `course:${c.id}`;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            navigate(`/courses/${c.id}`);
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-start hover:bg-[#151B23] cursor-pointer transition-colors ${
                            isHighlighted ? 'bg-[#172235]' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <BookOpen className="h-4 w-4 text-[#60A5FA] shrink-0" />
                            <span className="text-sm font-medium text-[#F0F4F8] truncate">
                              {lang === 'he' && c.titleHe ? c.titleHe : c.title}
                            </span>
                            {c.code && <Ltr className="text-xs font-mono text-[#8B98A8]">{c.code}</Ltr>}
                          </div>
                          {c.isArchived && <span className="text-[11px] text-[#8B98A8]">Archived</span>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {results.matchedResources.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#8B98A8]">
                    {lang === 'he' ? 'משאבים ומרצים' : 'Resources & Lecturers'}
                  </h3>
                  <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#0D1117] overflow-hidden">
                    {results.matchedResources.map((a) => {
                      const course = courseMap.get(a.courseInstanceId);
                      const isHighlighted = activeKey === `res:${a.id}`;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            navigate(`/study/${a.courseInstanceId}/${a.topicId}`);
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-start hover:bg-[#151B23] cursor-pointer transition-colors ${
                            isHighlighted ? 'bg-[#172235]' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Video className="h-3.5 w-3.5 text-[#9AA5B4] shrink-0" />
                              <span className="text-xs font-medium text-[#F0F4F8] truncate">
                                {a.title}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#8B98A8] flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span>{course?.title}</span>
                              {a.lecturer && (
                                <>
                                  <MetaDot />
                                  <span>{a.lecturer}</span>
                                </>
                              )}
                              <MetaDot />
                              <span className="capitalize">{a.priority}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Keyboard Navigation Hints */}
        <div className="hidden sm:flex items-center justify-between border-t border-white/[0.07] bg-[#0D1117]/80 px-4 py-2 text-[11px] text-[#6C788B]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>
              <span>{lang === 'he' ? 'ניווט' : 'Navigate'}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="inline-flex items-center rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px]">
                <CornerDownLeft className="h-2.5 w-2.5" />
              </kbd>
              <span>{lang === 'he' ? 'פתיחה' : 'Open'}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px]">
                Esc
              </kbd>
              <span>{lang === 'he' ? 'סגירה' : 'Close'}</span>
            </span>
          </div>
          {totalMatches > 0 && (
            <span className="tabular-nums">
              {totalMatches} {lang === 'he' ? 'תוצאות' : 'matches'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
