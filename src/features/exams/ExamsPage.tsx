import React, { lazy, Suspense, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Calendar, Check, Plus, Sparkles, Target, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import { createExam, deleteExam, updateExam } from '../../storage/repositories/academicRepo';
import {
  DEFAULT_ISRAEL_TIMEZONE,
  formatCalendarDateDisplay,
  getExamCountdown,
  sortExamsChronologically,
} from '../../domain/dates/israelCalendar';
import { buildCalendarExamsPrompt } from '../../domain/schema/promptTemplates';
import { EXAM_TYPES, type ExamType } from '../../domain/types';
import { Ltr, MetaDot, PrimaryButton, SecondaryButton } from '../../ui/Primitives';

const ImportExamsModal = lazy(() =>
  import('../../components/ImportExamsModal').then((m) => ({ default: m.ImportExamsModal })),
);

export function ExamsPage() {
  const { t, lang, meta, syncedPrefs, showToast } = useApp();
  const tz = syncedPrefs?.timezone ?? DEFAULT_ISRAEL_TIMEZONE;
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(null);

  const courses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null && !c.isArchived).toArray(),
    [],
  );
  const exams = useLiveQuery(
    () => db.exams.filter((e) => e.deletedAt === null).toArray(),
    [],
  );

  const [adding, setAdding] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [type, setType] = useState<ExamType>('moed_a');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [moedBAttending, setMoedBAttending] = useState(false);

  const courseMap = useMemo(() => {
    const m = new Map<string, (typeof courses extends Array<infer U> | undefined ? U : never)>();
    for (const c of courses ?? []) m.set(c.id, c);
    return m;
  }, [courses]);

  const sortedExams = useMemo(() => sortExamsChronologically(exams ?? []), [exams]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const targetCourseId = courseId || courses?.[0]?.id;
    if (!targetCourseId || !date) return;
    try {
      await createExam({
        courseInstanceId: targetCourseId,
        type,
        customLabel: type === 'custom' ? customLabel : undefined,
        date,
        time: time || null,
        moedBAttending: type === 'moed_b' ? moedBAttending : false,
      });
      setDate('');
      setTime('');
      setCustomLabel('');
      setMoedBAttending(false);
      setAdding(false);
      showToast('Exam saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add exam', 'error');
    }
  }

  async function handleCopyCalendarPrompt() {
    const prompt = buildCalendarExamsPrompt({
      courses: courses ?? [],
      calendarName: meta?.selectedExamCalendarName ?? 'SCE Exams',
      customTemplate: syncedPrefs?.promptTemplates?.calendarExams,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
      showToast(
        lang === 'he'
          ? 'פרומפט יומן המבחנים הועתק — הדבק ב-Gemini יחד עם לוח המבחנים'
          : 'Exam Calendar prompt copied — paste it into Gemini with your schedule',
        'success',
      );
    } catch {
      setImportModalOpen(true);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1">
          <h2 className="text-3xl font-semibold tracking-tight text-[#F3F6FA]">{t.exams.title}</h2>
          <p className="text-sm text-[#9BA7B8]">
            {t.exams.subtitle}
            {meta?.selectedExamCalendarName && meta.lastExamSyncAt && (
              <span className="ms-2 text-xs text-[#6C788B]">
                · {lang === 'he' ? 'סונכרן מ-' : 'Synced from '}
                {meta.selectedExamCalendarName}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <PrimaryButton onClick={() => setImportModalOpen(true)}>
            <Calendar className="h-4 w-4" />
            <span>{lang === 'he' ? 'סנכרון Google Calendar' : 'Sync Google Calendar'}</span>
          </PrimaryButton>
          <SecondaryButton onClick={() => void handleCopyCalendarPrompt()}>
            {copiedPrompt ? (
              <Check className="h-4 w-4 text-[#34D399]" />
            ) : (
              <Sparkles className="h-4 w-4 text-[#60A5FA]" />
            )}
            <span>
              {copiedPrompt
                ? t.actions.copied
                : lang === 'he'
                  ? 'העתקת פרומפט ל-Gemini'
                  : 'Copy Gemini Prompt'}
            </span>
          </SecondaryButton>
          <SecondaryButton
            onClick={() => setAdding((v) => !v)}
            disabled={!courses || courses.length === 0}
          >
            <Plus className="h-4 w-4" />
            <span>{t.actions.addExam}</span>
          </SecondaryButton>
        </div>
      </div>

      {adding && courses && courses.length > 0 && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-[#2A3441] bg-[#151B23] p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="ex-course" className="block text-xs text-[#9AA5B4] mb-1">
                {t.exams.courseLabel}
              </label>
              <select
                id="ex-course"
                value={courseId || courses[0]!.id}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full rounded-lg border border-[#2A3441] bg-[#0D1117] px-3 py-2 text-sm text-[#F0F4F8]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} {c.code ? `(${c.code})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ex-type" className="block text-xs text-[#9AA5B4] mb-1">
                {t.exams.typeLabel}
              </label>
              <select
                id="ex-type"
                value={type}
                onChange={(e) => setType(e.target.value as ExamType)}
                className="w-full rounded-lg border border-[#2A3441] bg-[#0D1117] px-3 py-2 text-sm text-[#F0F4F8]"
              >
                {EXAM_TYPES.map((et) => (
                  <option key={et} value={et}>
                    {t.examTypes[et]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ex-date" className="block text-xs text-[#9AA5B4] mb-1">
                {t.exams.dateLabel}
              </label>
              <input
                id="ex-date"
                type="date"
                required
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-[#2A3441] bg-[#0D1117] px-3 py-2 text-sm text-[#F0F4F8]"
              />
            </div>

            <div>
              <label htmlFor="ex-time" className="block text-xs text-[#9AA5B4] mb-1">
                {t.exams.timeLabel}
              </label>
              <input
                id="ex-time"
                type="time"
                dir="ltr"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full rounded-lg border border-[#2A3441] bg-[#0D1117] px-3 py-2 text-sm text-[#F0F4F8]"
              />
            </div>
          </div>

          {type === 'custom' && (
            <div>
              <label htmlFor="ex-custom" className="block text-xs text-[#9AA5B4] mb-1">
                {t.exams.customLabel}
              </label>
              <input
                id="ex-custom"
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                className="w-full sm:w-72 rounded-lg border border-[#2A3441] bg-[#0D1117] px-3 py-2 text-sm text-[#F0F4F8]"
              />
            </div>
          )}

          {type === 'moed_b' && (
            <label className="inline-flex items-center gap-2 text-xs text-[#9AA5B4] cursor-pointer">
              <input
                type="checkbox"
                checked={moedBAttending}
                onChange={(e) => setMoedBAttending(e.target.checked)}
              />
              <span>{t.exams.moedBOptIn}</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2">
            <SecondaryButton onClick={() => setAdding(false)}>{t.actions.cancel}</SecondaryButton>
            <PrimaryButton type="submit">{t.actions.save}</PrimaryButton>
          </div>
        </form>
      )}

      {sortedExams.length === 0 ? (
        <div className="rounded-2xl surface-panel p-6 text-sm text-[#9BA7B8]">
          {t.exams.noExams}
        </div>
      ) : (
        <div className="rounded-2xl surface-panel divide-y divide-white/[0.07] overflow-hidden">
          {sortedExams.map((ex) => {
            const course = courseMap.get(ex.courseInstanceId);
            const cd = getExamCountdown(ex.date, new Date(), tz);
            const isHiddenMoedB = ex.type === 'moed_b' && !ex.moedBAttending;
            const courseTitle = course
              ? lang === 'he' && course.titleHe
                ? course.titleHe
                : course.title
              : 'Course';

            return (
              <div
                key={ex.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Link
                      to={`/courses/${ex.courseInstanceId}`}
                      className="font-semibold text-[#F0F4F8] hover:text-[#60A5FA]"
                    >
                      {courseTitle}
                    </Link>
                    <MetaDot />
                    <span className="text-[#9AA5B4]">
                      {ex.type === 'custom' && ex.customLabel
                        ? ex.customLabel
                        : t.examTypes[ex.type]}
                    </span>
                    {isHiddenMoedB && (
                      <>
                        <MetaDot />
                        <span className="text-xs text-[#6E7B8B]">Opt-in off</span>
                      </>
                    )}
                    {ex.syncStatus === 'rescheduled' && (
                      <>
                        <MetaDot />
                        <span className="text-xs font-medium text-[#FBBF24]">
                          {lang === 'he' ? 'נדחה / עודכן' : 'Rescheduled'}
                        </span>
                      </>
                    )}
                    {ex.syncStatus === 'cancelled' && (
                      <>
                        <MetaDot />
                        <span className="text-xs font-medium text-[#F87171]">
                          {lang === 'he' ? 'בוטל' : 'Cancelled'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#9AA5B4]">
                    <Ltr>{formatCalendarDateDisplay(ex.date, lang)}</Ltr>
                    {ex.time && (
                      <>
                        <MetaDot />
                        <Ltr>{ex.time}</Ltr>
                      </>
                    )}
                    {course?.code && (
                      <>
                        <MetaDot />
                        <Ltr className="font-mono">{course.code}</Ltr>
                      </>
                    )}
                    <MetaDot />
                    <span className="tabular-nums font-medium">
                      {ex.isCompleted
                        ? t.exams.completed
                        : cd.state === 'today'
                          ? t.dashboard.today
                          : cd.state === 'upcoming'
                            ? t.dashboard.daysLeft(cd.daysRemaining)
                            : t.dashboard.daysAgo(Math.abs(cd.daysRemaining))}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  {ex.type === 'moed_b' && (
                    <label className="inline-flex items-center gap-1.5 text-[#9AA5B4] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ex.moedBAttending}
                        onChange={(e) =>
                          void updateExam(ex.id, { moedBAttending: e.target.checked })
                        }
                      />
                      <span>{t.exams.moedBOptIn}</span>
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5 text-[#9AA5B4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ex.isCompleted}
                      onChange={(e) => void updateExam(ex.id, { isCompleted: e.target.checked })}
                    />
                    <span>{t.exams.markCompleted}</span>
                  </label>
                  <Link
                    to={`/exams/${ex.id}/focus`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#2A3441] bg-[#1E2631] px-2.5 py-1.5 text-xs font-medium text-[#93C5FD] hover:text-white transition-colors"
                  >
                    <Target className="h-3.5 w-3.5" />
                    <span>{lang === 'he' ? 'מצב מיקוד מבחן' : 'Exam Focus'}</span>
                  </Link>
                  {confirmDeleteExamId === ex.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteExam(ex.id);
                          setConfirmDeleteExamId(null);
                          showToast(lang === 'he' ? 'המבחן נמחק' : 'Exam deleted', 'info');
                        }}
                        className="rounded-md bg-[#991B1B] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#B91C1C] cursor-pointer"
                      >
                        {lang === 'he' ? 'אישור' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteExamId(null)}
                        className="rounded-md border border-[#2A3441] px-2 py-1 text-[11px] text-[#9AA5B4] hover:text-white cursor-pointer"
                      >
                        {t.actions.cancel}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteExamId(ex.id)}
                      aria-label="Delete exam"
                      className="p-1.5 text-[#9AA5B4] hover:text-[#F87171] cursor-pointer"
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

      {importModalOpen && (
        <Suspense fallback={null}>
          <ImportExamsModal open={importModalOpen} onClose={() => setImportModalOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
