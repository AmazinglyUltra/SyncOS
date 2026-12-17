import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  ExternalLink,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../storage/db';
import {
  clearCachedCalendarAccessToken,
  getCachedCalendarAccessToken,
  requestGoogleCalendarAccessToken,
} from '../firebase';
import { buildCalendarExamsPrompt, GEMINI_WEB_URL } from '../domain/schema/promptTemplates';
import {
  buildExamExtractionPrompt,
  commitImportedExams,
  matchExamCandidates,
  parseAndMatchExamImport,
  type MatchedExamPreviewItem,
} from '../domain/exams/examImporter';
import {
  CalendarAuthExpiredError,
  convertGoogleCalendarEventToCandidate,
  fetchCalendarEvents,
  fetchUserCalendars,
  isDedicatedExamCalendarName,
  isLikelyExamCalendarEvent,
  selectDefaultCalendarId,
  type GoogleCalendarSummary,
  type RawGoogleCalendarEvent,
} from '../domain/exams/googleCalendarService';
import {
  DEFAULT_ISRAEL_TIMEZONE,
  formatCalendarDateDisplay,
} from '../domain/dates/israelCalendar';
import { Ltr, MetaDot, Modal, PrimaryButton, SecondaryButton } from '../ui/Primitives';
import { safeGeminiHref } from '../domain/security/urlValidation';

interface ImportExamsModalProps {
  open: boolean;
  onClose: () => void;
}

type ModalTab = 'google_calendar' | 'file_or_json';

function GoogleGIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

export function ImportExamsModal({ open, onClose }: ImportExamsModalProps) {
  const { t, lang, meta, syncedPrefs, showToast } = useApp();
  const navigate = useNavigate();
  const tz = syncedPrefs?.timezone ?? DEFAULT_ISRAEL_TIMEZONE;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const courses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null && !c.isArchived).toArray(),
    [],
  );
  const existingExams = useLiveQuery(
    () => db.exams.filter((e) => e.deletedAt === null).toArray(),
    [],
  );

  const [tab, setTab] = useState<ModalTab>('google_calendar');

  // --- Google Calendar Live Sync state (token strictly in-memory via firebase.ts) ---
  const [calendarToken, setCalendarToken] = useState<string | null>(() =>
    getCachedCalendarAccessToken(),
  );
  const [connectingGcal, setConnectingGcal] = useState(false);
  const [loadingCalendars, setLoadingCalendars] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [gcalError, setGcalError] = useState<string | null>(null);
  const [gcalNeedsReconnect, setGcalNeedsReconnect] = useState(false);
  const [calendars, setCalendars] = useState<GoogleCalendarSummary[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('');
  const [onlyExamLike, setOnlyExamLike] = useState<boolean>(true);
  const [rawCalendarEvents, setRawCalendarEvents] = useState<RawGoogleCalendarEvent[]>([]);
  const [excludedIndices, setExcludedIndices] = useState<Record<number, boolean>>({});

  // --- File / Gemini JSON & Calendar Prompt state ---
  const [rawInput, setRawInput] = useState('');
  const [showManualExamInput, setShowManualExamInput] = useState(false);
  const [pastedExamFeedback, setPastedExamFeedback] = useState(false);
  const [calendarLabel, setCalendarLabel] = useState(meta?.selectedExamCalendarName ?? 'SCE Exams');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const [copiedCalendarPrompt, setCopiedCalendarPrompt] = useState(false);
  const [showCalendarPromptFallback, setShowCalendarPromptFallback] = useState(false);

  // Shared manual course overrides & submit state
  const [manualCourseMap, setManualCourseMap] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const selectedCalendarObj = useMemo(
    () => calendars.find((c) => c.id === selectedCalendarId) ?? null,
    [calendars, selectedCalendarId],
  );

  const loadCalendarEventsFor = useCallback(
    async (token: string, calId: string) => {
      if (!calId) return;
      setLoadingEvents(true);
      setGcalError(null);
      setGcalNeedsReconnect(false);
      setManualCourseMap({});
      setExcludedIndices({});
      try {
        const events = await fetchCalendarEvents(token, calId, {
          pastDays: 30,
          futureDays: 365,
        });
        setRawCalendarEvents(events);
      } catch (err) {
        if (err instanceof CalendarAuthExpiredError) {
          clearCachedCalendarAccessToken();
          setCalendarToken(null);
          setGcalNeedsReconnect(true);
          setGcalError(err.message);
        } else {
          setGcalError(
            err instanceof Error ? err.message : 'Unable to load events from Google Calendar.',
          );
        }
      } finally {
        setLoadingEvents(false);
      }
    },
    [],
  );

  const loadCalendarsWithToken = useCallback(
    async (token: string) => {
      setLoadingCalendars(true);
      setGcalError(null);
      setGcalNeedsReconnect(false);
      try {
        const list = await fetchUserCalendars(token);
        setCalendars(list);
        const defaultId = selectDefaultCalendarId(list, meta?.selectedExamCalendarName);
        setSelectedCalendarId(defaultId);
        const chosen = list.find((c) => c.id === defaultId);
        setOnlyExamLike(chosen ? !isDedicatedExamCalendarName(chosen.summary) : true);
        if (defaultId) {
          await loadCalendarEventsFor(token, defaultId);
        } else {
          setRawCalendarEvents([]);
        }
      } catch (err) {
        if (err instanceof CalendarAuthExpiredError) {
          clearCachedCalendarAccessToken();
          setCalendarToken(null);
          setGcalNeedsReconnect(true);
          setGcalError(err.message);
        } else {
          setGcalError(
            err instanceof Error ? err.message : 'Unable to load your Google Calendars.',
          );
        }
      } finally {
        setLoadingCalendars(false);
      }
    },
    [meta?.selectedExamCalendarName, loadCalendarEventsFor],
  );

  // Sync in-memory token when modal opens
  useEffect(() => {
    if (!open) return;
    const cached = getCachedCalendarAccessToken();
    setCalendarToken(cached);
    if (cached && calendars.length === 0) {
      void loadCalendarsWithToken(cached);
    }
  }, [open, calendars.length, loadCalendarsWithToken]);

  async function handleConnectGoogleCalendar() {
    setConnectingGcal(true);
    setGcalError(null);
    setGcalNeedsReconnect(false);
    try {
      const { accessToken } = await requestGoogleCalendarAccessToken();
      setCalendarToken(accessToken);
      await loadCalendarsWithToken(accessToken);
    } catch (err) {
      setGcalError(
        err instanceof Error
          ? err.message
          : 'Google Calendar sign-in was cancelled or blocked. Please allow pop-ups and try again.',
      );
    } finally {
      setConnectingGcal(false);
    }
  }

  function handleSelectCalendar(nextCalId: string) {
    setSelectedCalendarId(nextCalId);
    const chosen = calendars.find((c) => c.id === nextCalId);
    setOnlyExamLike(chosen ? !isDedicatedExamCalendarName(chosen.summary) : true);
    if (calendarToken && nextCalId) {
      void loadCalendarEventsFor(calendarToken, nextCalId);
    }
  }

  const gcalMatchedItems = useMemo<MatchedExamPreviewItem[]>(() => {
    if (!courses || !existingExams || rawCalendarEvents.length === 0) return [];
    const filteredEvents = onlyExamLike
      ? rawCalendarEvents.filter((ev) => isLikelyExamCalendarEvent(ev, courses))
      : rawCalendarEvents;
    const candidates = filteredEvents
      .map((ev) => convertGoogleCalendarEventToCandidate(ev, tz))
      .filter((c): c is NonNullable<typeof c> => c !== null);
    return matchExamCandidates(candidates, courses, existingExams);
  }, [rawCalendarEvents, onlyExamLike, courses, existingExams, tz]);

  const calendarExamsPrompt = useMemo(
    () =>
      buildCalendarExamsPrompt({
        courses: courses ?? [],
        calendarName: selectedCalendarObj?.summary ?? meta?.selectedExamCalendarName ?? 'SCE Exams',
        customTemplate: syncedPrefs?.promptTemplates?.calendarExams,
      }),
    [
      courses,
      selectedCalendarObj?.summary,
      meta?.selectedExamCalendarName,
      syncedPrefs?.promptTemplates?.calendarExams,
    ],
  );

  const extractionPrompt = useMemo(
    () => buildExamExtractionPrompt(courses ?? []),
    [courses],
  );

  const parseResult = useMemo(() => {
    if (!rawInput.trim()) return null;
    return parseAndMatchExamImport(rawInput, courses ?? [], existingExams ?? []);
  }, [rawInput, courses, existingExams]);

  const activePreviewItems: MatchedExamPreviewItem[] =
    tab === 'google_calendar' ? gcalMatchedItems : (parseResult?.valid ? parseResult.items : []);

  const resolvedConfirmable = useMemo(() => {
    return activePreviewItems
      .map((item, idx) => {
        if (excludedIndices[idx]) return null;
        if (item.action === 'duplicate_unchanged') return null;
        const courseInstanceId = manualCourseMap[idx] || item.matchedCourseId;
        if (!courseInstanceId) return null;
        const effectiveAction =
          item.action === 'needs_review' && item.candidate.status !== 'cancelled'
            ? 'create'
            : item.action;
        return {
          candidate: item.candidate,
          courseInstanceId,
          existingExamId: item.existingExamId,
          action: effectiveAction,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activePreviewItems, manualCourseMap, excludedIndices]);

  async function handleCopyCalendarPrompt() {
    try {
      await navigator.clipboard.writeText(calendarExamsPrompt);
      setCopiedCalendarPrompt(true);
      setTimeout(() => setCopiedCalendarPrompt(false), 2500);
    } catch {
      setShowCalendarPromptFallback(true);
    }
  }

  async function handleCopyPrompt() {
    try {
      await navigator.clipboard.writeText(extractionPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      setShowFallback(true);
    }
  }

  async function handlePasteExamInputFromClipboard() {
    try {
      if (!navigator.clipboard?.readText) {
        setShowManualExamInput(true);
        showToast(
          lang === 'he'
            ? 'קריאה אוטומטית מהלוח אינה זמינה — הדבק ידנית בתיבה למטה.'
            : 'Automatic clipboard read unavailable — paste manually below.',
          'info',
        );
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        showToast(lang === 'he' ? 'הלוח ריק.' : 'Clipboard is empty.', 'error');
        return;
      }
      setRawInput(clipText);
      setManualCourseMap({});
      setExcludedIndices({});
      setPastedExamFeedback(true);
      setTimeout(() => setPastedExamFeedback(false), 2200);
    } catch {
      setShowManualExamInput(true);
      showToast(
        lang === 'he'
          ? 'גישה ללוח נחסמה — הדבק ידנית בתיבה למטה (Ctrl/⌘+V).'
          : 'Clipboard blocked — paste manually below (Ctrl/⌘+V).',
        'info',
      );
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawInput(text);
      if (file.name.toLowerCase().endsWith('.ics')) {
        setCalendarLabel(file.name.replace(/\.ics$/i, ''));
      }
    } catch {
      showToast('Unable to read the selected file.', 'error');
    }
    e.target.value = '';
  }

  async function handleConfirm() {
    if (resolvedConfirmable.length === 0) return;
    setSubmitting(true);
    try {
      const activeCalName =
        tab === 'google_calendar'
          ? selectedCalendarObj?.summary ?? 'Google Calendar'
          : calendarLabel.trim() || null;

      const res = await commitImportedExams(resolvedConfirmable, {
        calendarName: activeCalName,
      });
      if (tab === 'file_or_json') setRawInput('');
      setManualCourseMap({});
      setExcludedIndices({});
      onClose();
      showToast(
        lang === 'he'
          ? `לוח המבחנים סונכרן: ${res.created} נוספו, ${res.updated} עודכנו, ${res.cancelled} בוטלו`
          : `Exams synced: ${res.created} added, ${res.updated} rescheduled, ${res.cancelled} cancelled`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Exam sync failed', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const courseNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of courses ?? []) {
      m.set(c.id, `${c.title}${c.code ? ` (${c.code})` : ''}`);
    }
    return m;
  }, [courses]);

  function renderPreviewTable(items: MatchedExamPreviewItem[]) {
    return (
      <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#121720] max-h-[300px] overflow-y-auto">
        {items.map((item, idx) => {
          const selectedCourseId = manualCourseMap[idx] ?? item.matchedCourseId ?? '';
          const isDuplicate = item.action === 'duplicate_unchanged';
          const isExcluded = Boolean(excludedIndices[idx]);
          const actionColor =
            item.action === 'create'
              ? 'text-[#34D399]'
              : item.action === 'update_rescheduled'
                ? 'text-[#FBBF24]'
                : item.action === 'mark_cancelled'
                  ? 'text-[#F87171]'
                  : item.action === 'duplicate_unchanged'
                    ? 'text-[#76756E]'
                    : 'text-[#FBBF24]';

          const actionLabel =
            item.action === 'create'
              ? lang === 'he'
                ? 'חדש'
                : 'New'
              : item.action === 'update_rescheduled'
                ? lang === 'he'
                  ? 'תאריך עודכן'
                  : 'Rescheduled'
                : item.action === 'mark_cancelled'
                  ? lang === 'he'
                    ? 'בוטל'
                    : 'Cancelled'
                  : item.action === 'duplicate_unchanged'
                    ? lang === 'he'
                      ? 'מסונכרן כבר'
                      : 'Already synced'
                    : lang === 'he'
                      ? 'בחר קורס'
                      : 'Select course';

          return (
            <div
              key={`${item.candidate.externalCalendarEventId ?? idx}-${idx}`}
              className={`p-3.5 space-y-2 text-xs transition-opacity ${
                isExcluded || isDuplicate ? 'opacity-60' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {!isDuplicate && (
                    <input
                      type="checkbox"
                      aria-label={`Include ${item.candidate.rawTitle}`}
                      checked={!isExcluded}
                      onChange={(e) =>
                        setExcludedIndices((prev) => ({ ...prev, [idx]: !e.target.checked }))
                      }
                      className="cursor-pointer"
                    />
                  )}
                  <span className="font-medium text-[#F4F3EF] truncate">
                    {item.candidate.rawTitle}
                  </span>
                  <MetaDot />
                  <span className="text-[#A9A8A1]">{t.examTypes[item.candidate.type]}</span>
                  <MetaDot />
                  <Ltr className="text-[#F4F3EF] tabular-nums">
                    {formatCalendarDateDisplay(item.candidate.date, lang)}
                    {item.candidate.time ? ` ${item.candidate.time}` : ''}
                  </Ltr>
                </div>
                <span className={`font-medium shrink-0 ${actionColor}`}>{actionLabel}</span>
              </div>

              {item.candidate.ambiguityNote && (
                <div className="text-[#FBBF24]">
                  Ambiguity flagged: {item.candidate.ambiguityNote}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[#A9A8A1]">{lang === 'he' ? 'קורס:' : 'Course:'}</span>
                {item.matchedCourseId && !manualCourseMap[idx] ? (
                  <span className="text-[#38BDF8]">
                    {courseNameById.get(item.matchedCourseId)} (
                    {item.matchMethod === 'course_code' ? 'matched by code' : 'matched by name'})
                  </span>
                ) : (
                  <select
                    aria-label={`Assign course for ${item.candidate.rawTitle}`}
                    value={selectedCourseId}
                    onChange={(e) =>
                      setManualCourseMap((prev) => ({ ...prev, [idx]: e.target.value }))
                    }
                    className="rounded-lg border border-white/[0.1] bg-[#090C11] px-2.5 py-1 text-xs text-[#F4F3EF]"
                  >
                    <option value="">
                      {lang === 'he' ? '— בחר קורס —' : '— Select course —'}
                    </option>
                    {(courses ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} {c.code ? `(${c.code})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={lang === 'he' ? 'סנכרון מבחנים מיומן Google וייבוא' : 'Sync & Import Exam Dates'}
      maxWidth="max-w-2xl"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t.actions.cancel}</SecondaryButton>
          <PrimaryButton
            onClick={() => void handleConfirm()}
            disabled={submitting || resolvedConfirmable.length === 0}
          >
            {lang === 'he'
              ? `סנכרון מבחנים (${resolvedConfirmable.length})`
              : `Sync Selected Exams (${resolvedConfirmable.length})`}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {/* Source Tab Switcher */}
        <div
          role="tablist"
          aria-label="Exam sync source"
          className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-black/30 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'google_calendar'}
            onClick={() => {
              setTab('google_calendar');
              setManualCourseMap({});
              setExcludedIndices({});
            }}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              tab === 'google_calendar'
                ? 'bg-white/[0.09] text-[#F4F3EF]'
                : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
            }`}
          >
            <Calendar className="h-3.5 w-3.5 text-[#C8FF2E]" />
            <span>{lang === 'he' ? 'Google Calendar (סנכרון חי)' : 'Google Calendar (Live Sync)'}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'file_or_json'}
            onClick={() => {
              setTab('file_or_json');
              setManualCourseMap({});
              setExcludedIndices({});
            }}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              tab === 'file_or_json'
                ? 'bg-white/[0.09] text-[#F4F3EF]'
                : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
            }`}
          >
            <Upload className="h-3.5 w-3.5 text-[#A9A8A1]" />
            <span>{lang === 'he' ? 'קובץ .ics או Gemini JSON' : '.ics File / Gemini JSON'}</span>
          </button>
        </div>

        {/* TAB 1: LIVE GOOGLE CALENDAR SYNC */}
        {tab === 'google_calendar' && (
          <div className="space-y-4">
            {!calendarToken ? (
              <div className="rounded-lg border border-white/[0.08] bg-black/25 p-6 text-center space-y-4">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04]">
                  <Calendar className="h-5 w-5 text-[#C8FF2E]" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-sm font-semibold text-[#F4F3EF]">
                    {lang === 'he'
                      ? 'חיבור קריאה בלבד ל-Google Calendar'
                      : 'Connect Google Calendar (Read-Only)'}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#A9A8A1]">
                    {lang === 'he'
                      ? 'בחר את יומן המבחנים שלך (או היומן הראשי) וסנכרן מועדי א׳, מועדי ב׳ ובחנים אוטומטית עם התאמה לקורסים שלך. StudyOS קורא אירועים בלבד ולעולם לא משנה או מוחק את היומן שלך.'
                      : 'Pick your dedicated Exams calendar (or your Primary calendar) to pull exam dates and reschedules straight into StudyOS. Access is strictly read-only—StudyOS never edits or deletes your Google Calendar.'}
                  </p>
                </div>

                {gcalError && (
                  <div className="mx-auto max-w-md rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5] flex items-center gap-2 text-start">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{gcalError}</span>
                  </div>
                )}

                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={connectingGcal}
                    onClick={() => void handleConnectGoogleCalendar()}
                    className="inline-flex min-h-[42px] items-center justify-center gap-3 rounded-lg border border-[#747775]/40 bg-white px-5 py-2 text-sm font-medium text-[#1F1F1F] shadow-sm hover:bg-[#F8FAFC] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-50"
                  >
                    <GoogleGIcon />
                    <span>
                      {connectingGcal
                        ? lang === 'he'
                          ? 'מתחבר ל-Google...'
                          : 'Connecting to Google...'
                        : gcalNeedsReconnect
                          ? lang === 'he'
                            ? 'חיבור מחדש עם Google'
                            : 'Reconnect with Google'
                          : lang === 'he'
                            ? 'התחברות עם Google'
                            : 'Sign in with Google'}
                    </span>
                  </button>
                </div>

                <p className="text-[11px] text-[#76756E]">
                  {lang === 'he'
                    ? 'טיפ: ביומן Google שלך, אפשר להוסיף ל-Google Calendar קישור הזנה (.ics) מ-Moodle פעם אחת, ואז StudyOS יסנכרן אותו בלחיצה.'
                    : 'Tip: You can also subscribe Google Calendar once to your Moodle calendar feed, then sync from it here with one click.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Connected Calendar Picker Bar */}
                <div className="rounded-lg border border-white/[0.08] bg-black/25 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F4F3EF]">
                      {lang === 'he' ? 'בחר יומן לסנכרון' : 'Select Google Calendar'}
                    </span>
                    {meta?.lastExamSyncAt && (
                      <span className="text-[11px] text-[#A9A8A1]">
                        {lang === 'he' ? 'סנכרון אחרון:' : 'Last sync:'}{' '}
                        <Ltr>{meta.lastExamSyncAt.slice(0, 16).replace('T', ' ')}</Ltr>
                      </span>
                    )}
                  </div>

                  {loadingCalendars ? (
                    <div className="h-10 rounded-lg bg-white/[0.05] animate-pulse" />
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <select
                        aria-label="Choose Google Calendar"
                        value={selectedCalendarId}
                        onChange={(e) => handleSelectCalendar(e.target.value)}
                        className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-white/[0.1] bg-[#090C11] px-3 py-1.5 text-xs text-[#F4F3EF]"
                      >
                        {calendars.map((cal) => (
                          <option key={cal.id} value={cal.id}>
                            {cal.summary}
                            {cal.primary ? ' (Primary)' : ''}
                          </option>
                        ))}
                      </select>

                      <SecondaryButton
                        onClick={() =>
                          calendarToken &&
                          selectedCalendarId &&
                          void loadCalendarEventsFor(calendarToken, selectedCalendarId)
                        }
                        disabled={loadingEvents || !selectedCalendarId}
                        className="min-h-[38px]"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${loadingEvents ? 'animate-spin' : ''}`}
                        />
                        <span>{lang === 'he' ? 'רענון' : 'Refresh'}</span>
                      </SecondaryButton>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A9A8A1]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyExamLike}
                        onChange={(e) => {
                          setOnlyExamLike(e.target.checked);
                          setManualCourseMap({});
                          setExcludedIndices({});
                        }}
                      />
                      <span>
                        {lang === 'he'
                          ? 'סנן רק אירועי מבחנים / קורסים פעילים'
                          : 'Filter to exam & course-matched events only'}
                      </span>
                    </label>
                    <span className="text-[11px] text-[#76756E] tabular-nums">
                      {lang === 'he' ? 'חלון זמן: 30 ימים אחורה – שנה קדימה' : 'Window: −30d to +365d'}
                    </span>
                  </div>
                </div>

                {gcalError && (
                  <div className="rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 px-4 py-3 text-xs text-[#FCA5A5] flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{gcalError}</span>
                    </span>
                    <SecondaryButton
                      onClick={() => void handleConnectGoogleCalendar()}
                      className="min-h-[32px] px-2.5 py-1 text-xs"
                    >
                      {lang === 'he' ? 'חיבור מחדש' : 'Reconnect'}
                    </SecondaryButton>
                  </div>
                )}

                {/* Events Loading Skeleton / Empty / Preview */}
                {loadingEvents ? (
                  <div className="space-y-2.5">
                    <div className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
                    <div className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
                    <div className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
                  </div>
                ) : gcalMatchedItems.length === 0 ? (
                  <div className="rounded-lg border border-white/[0.08] bg-black/20 p-5 text-center space-y-1.5">
                    <p className="text-xs font-medium text-[#F4F3EF]">
                      {lang === 'he'
                        ? 'לא נמצאו אירועי מבחנים תואמים ביומן שנבחר'
                        : 'No matching exam events found in this calendar'}
                    </p>
                    <p className="text-xs text-[#A9A8A1]">
                      {onlyExamLike
                        ? lang === 'he'
                          ? 'נסה להסיר את הסימון "סנן רק אירועי מבחנים" כדי לראות את כל האירועים ביומן זה.'
                          : 'Try unchecking "Filter to exam & course-matched events only" above or switch to another calendar.'
                        : lang === 'he'
                          ? 'הוסף תזכורות מבחן ב-Google Calendar (למשל "Calculus 1A Moed A" או מספר קורס) ולחץ רענון.'
                          : 'Add exam events to this Google Calendar (e.g. "[0300141] Calculus 1A — Moed A") and click Refresh.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#F4F3EF]">
                        {lang === 'he' ? 'אירועים שנמצאו ביומן' : 'Calendar Events Preview'}
                      </span>
                      <span className="text-[#34D399] tabular-nums">
                        {gcalMatchedItems.length}{' '}
                        {lang === 'he' ? 'אירועים' : 'event(s)'}
                      </span>
                    </div>
                    {renderPreviewTable(gcalMatchedItems)}
                  </div>
                )}
              </div>
            )}

            {/* Standardized Gemini Prompt for adding exams directly into Google Calendar */}
            <div className="rounded-lg border border-white/[0.08] bg-black/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#F4F3EF] flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#C8FF2E]" />
                  <span>
                    {lang === 'he'
                      ? 'פרומפט Gemini קבוע להוספת מבחנים ל-Google Calendar'
                      : 'Standardized Gemini Prompt for Google Calendar'}
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/settings?tab=calendarExams#prompt-templates');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[#A9A8A1] hover:text-[#F4F3EF] transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>{lang === 'he' ? 'עריכת פרומפט בהגדרות' : 'Edit prompt in Settings'}</span>
                </button>
              </div>

              <p className="text-xs leading-relaxed text-[#A9A8A1]">
                {lang === 'he'
                  ? 'העתק את הפרומפט (כולל הקורסים והקודים שלך עם אפסים מובילים) אל Gemini עם צילום מסך או קובץ לוח מבחנים — Gemini יוסיף אותם ליומן Google בפורמט קבוע שמתאים ב-100% לסנכרון כאן.'
                  : 'Copy this standardized prompt (pre-filled with your active courses and leading-zero codes) into Gemini along with your exam schedule screenshot or PDF. Gemini will add events in the exact format StudyOS syncs cleanly.'}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <a
                  href={safeGeminiHref(syncedPrefs?.customGeminiGemUrl || GEMINI_WEB_URL)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleCopyCalendarPrompt()}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-[#C8FF2E] px-4 py-2 text-xs font-semibold text-[#080A04] hover:bg-[#D6FF5C] transition-colors cursor-pointer"
                >
                  {copiedCalendarPrompt ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {copiedCalendarPrompt
                      ? `${t.actions.copied} · Gemini`
                      : lang === 'he'
                        ? 'העתקת פרומפט יומן ופתיחת Gemini'
                        : 'Copy Calendar Prompt & Open Gemini'}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-90" />
                </a>

                <button
                  type="button"
                  onClick={() => setShowCalendarPromptFallback((v) => !v)}
                  className="text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                >
                  {showCalendarPromptFallback
                    ? t.importModal.hidePromptFallback
                    : t.importModal.showPromptFallback}
                </button>
              </div>

              {showCalendarPromptFallback && (
                <textarea
                  readOnly
                  rows={6}
                  dir="ltr"
                  aria-label="Standardized Google Calendar exam prompt"
                  value={calendarExamsPrompt}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#090C11] p-2.5 font-mono text-xs text-[#C9D3DF]"
                />
              )}
            </div>
          </div>
        )}

        {/* TAB 2: .ICS FILE OR GEMINI JSON */}
        {tab === 'file_or_json' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-white/[0.08] bg-black/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#F4F3EF] flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#C8FF2E]" />
                  <span>
                    {lang === 'he'
                      ? 'חילוץ לוח מבחנים דרך Gemini או העלאת .ics'
                      : 'Extract Schedule with Gemini or Upload .ics File'}
                  </span>
                </h3>
              </div>

              <p className="text-xs leading-relaxed text-[#A9A8A1]">
                {lang === 'he'
                  ? 'העתק את פרומפט חילוץ המבחנים (כולל מספרי הקורסים שלך עם אפסים מובילים) אל Gemini, העלה צילום מסך או קובץ לוח מבחנים, והדבק כאן את ה-JSON — או העלה קובץ .ics.'
                  : 'Copy the live exam extraction prompt (pre-filled with your leading-zero course codes) into Gemini, attach a schedule screenshot or PDF, and paste the JSON below — or upload any .ics calendar file.'}
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={safeGeminiHref(syncedPrefs?.customGeminiGemUrl || GEMINI_WEB_URL)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleCopyPrompt()}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-[#C8FF2E] px-4 py-2 text-xs font-semibold text-[#080A04] hover:bg-[#D6FF5C] transition-colors cursor-pointer"
                >
                  {copiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>
                    {copiedPrompt
                      ? `${t.actions.copied} · Gemini`
                      : lang === 'he'
                        ? 'העתקת פרומפט ופתיחת Gemini'
                        : 'Copy Exam Prompt & Open Gemini'}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-90" />
                </a>

                <SecondaryButton onClick={() => fileInputRef.current?.click()}>
                  <Upload className="h-4 w-4" />
                  <span>{lang === 'he' ? 'העלאת JSON או .ics' : 'Upload JSON / .ics'}</span>
                </SecondaryButton>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.ics,application/json,text/calendar"
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowFallback((v) => !v)}
                  className="text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                >
                  {showFallback
                    ? t.importModal.hidePromptFallback
                    : t.importModal.showPromptFallback}
                </button>

                <label className="inline-flex items-center gap-2 text-xs text-[#A9A8A1]">
                  <span>{lang === 'he' ? 'תווית יומן:' : 'Calendar Label:'}</span>
                  <input
                    type="text"
                    value={calendarLabel}
                    onChange={(e) => setCalendarLabel(e.target.value)}
                    className="w-36 rounded-lg border border-white/[0.1] bg-[#090C11] px-2.5 py-1 text-xs text-[#F4F3EF]"
                  />
                </label>
              </div>

              {showFallback && (
                <textarea
                  readOnly
                  rows={5}
                  dir="ltr"
                  value={extractionPrompt}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#090C11] p-2.5 font-mono text-xs text-[#C9D3DF]"
                />
              )}
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-black/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F4F3EF]">
                  {lang === 'he'
                    ? 'ייבוא JSON מ-Gemini או תוכן .ics'
                    : 'Import Gemini Exam JSON or .ics'}
                </span>
                <div className="flex items-center gap-3">
                  {rawInput.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawInput('');
                        setManualCourseMap({});
                        setExcludedIndices({});
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>{lang === 'he' ? 'ניקוי' : 'Clear'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowManualExamInput((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>
                      {showManualExamInput
                        ? lang === 'he'
                          ? 'הסתרת עורך ידני'
                          : 'Hide manual editor'
                        : lang === 'he'
                          ? 'עריכה / הדבקה ידנית'
                          : 'Edit / paste manually'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handlePasteExamInputFromClipboard()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#C8FF2E]/45 bg-[#C8FF2E]/[0.12] px-4 py-2 text-xs font-semibold text-[#C8FF2E] hover:bg-[#C8FF2E]/[0.2] transition-colors cursor-pointer"
                >
                  {pastedExamFeedback ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <ClipboardPaste className="h-4 w-4" />
                  )}
                  <span>
                    {pastedExamFeedback
                      ? lang === 'he'
                        ? 'הודבק מהלוח!'
                        : 'Pasted!'
                      : lang === 'he'
                        ? 'הדבקת JSON / .ics מהלוח'
                        : 'Paste JSON / .ics'}
                  </span>
                </button>
              </div>

              {showManualExamInput && (
                <div>
                  <label htmlFor="exam-import-input" className="sr-only">
                    Paste Gemini Exam JSON or .ics content
                  </label>
                  <textarea
                    id="exam-import-input"
                    rows={5}
                    dir="ltr"
                    spellCheck={false}
                    value={rawInput}
                    onChange={(e) => {
                      setRawInput(e.target.value);
                      setManualCourseMap({});
                      setExcludedIndices({});
                    }}
                    placeholder='{"kind": "studyos-exams", "exams": [{"courseCode": "0300141", "type": "moed_a", "date": "2027-01-20", "time": "09:00"}]}'
                    className="w-full rounded-lg border border-white/[0.1] bg-[#090C11] p-3 font-mono text-xs text-[#F4F3EF] placeholder:text-[#76756E]"
                  />
                </div>
              )}
            </div>

            {parseResult && (
              <div className="rounded-lg border border-white/[0.08] bg-black/25 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#F4F3EF]">
                    {lang === 'he' ? 'תצוגה מקדימה והתאמת קורסים' : 'Match & Duplicate Review'}
                  </span>
                  <span className={parseResult.valid ? 'text-[#34D399]' : 'text-[#F87171]'}>
                    {parseResult.valid
                      ? `${parseResult.items.length} event(s) · ${parseResult.sourceFormat.toUpperCase()}`
                      : `${parseResult.errors.length} error(s)`}
                  </span>
                </div>

                {parseResult.errors.length > 0 && (
                  <ul className="space-y-1 text-xs text-[#FCA5A5] font-mono">
                    {parseResult.errors.map((err, i) => (
                      <li key={i}>• {err}</li>
                    ))}
                  </ul>
                )}

                {parseResult.items.length > 0 && renderPreviewTable(parseResult.items)}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
