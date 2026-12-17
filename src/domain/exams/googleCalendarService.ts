import { DEFAULT_ISRAEL_TIMEZONE, isValidCalendarDate } from '../dates/israelCalendar';
import { normalizeBilingualText } from '../coverage/coverageEngine';
import type { CourseInstance, ExamType } from '../types';
import type { IncomingExamCandidate } from './examImporter';

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  primary: boolean;
  backgroundColor?: string;
  accessRole?: string;
}

export interface RawGoogleCalendarEvent {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  start?: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
}

export class CalendarAuthExpiredError extends Error {
  constructor(message = 'Google Calendar session expired. Please reconnect to sync.') {
    super(message);
    this.name = 'CalendarAuthExpiredError';
  }
}

export function inferCalendarExamType(text: string): { type: ExamType; customLabel?: string } {
  const norm = text.toLowerCase();
  if (/moed\s*b|מועד\s*ב/.test(norm)) return { type: 'moed_b' };
  if (/moed\s*a|מועד\s*א/.test(norm)) return { type: 'moed_a' };
  if (/midterm|בוחן\s*אמצע|אמצע/.test(norm)) return { type: 'midterm' };
  if (/quiz|בוחן/.test(norm)) return { type: 'quiz' };
  if (/final|סופי|בחינה\s*סופית/.test(norm)) return { type: 'final' };
  return { type: 'custom', customLabel: text.trim().slice(0, 60) || 'Exam' };
}

/**
 * Checks whether a Google Calendar is likely a dedicated academic/exams calendar
 * (in which case all events should be shown by default without keyword filtering).
 */
export function isDedicatedExamCalendarName(name: string): boolean {
  const norm = name.toLowerCase();
  return /exam|מבחנ|מבחן|בחינ|sce|study|לימוד|moodle/.test(norm);
}

/**
 * Picks the best default calendar to pre-select for the user:
 * 1. Previously saved calendar name
 * 2. Dedicated exam/SCE/Moodle calendar
 * 3. Primary calendar
 * 4. First available calendar
 */
export function selectDefaultCalendarId(
  calendars: GoogleCalendarSummary[],
  savedCalendarName: string | null | undefined,
): string {
  if (calendars.length === 0) return '';
  if (savedCalendarName) {
    const exact = calendars.find(
      (c) => c.summary.toLowerCase() === savedCalendarName.trim().toLowerCase(),
    );
    if (exact) return exact.id;
  }
  const dedicated = calendars.find((c) => isDedicatedExamCalendarName(c.summary));
  if (dedicated) return dedicated.id;
  const primary = calendars.find((c) => c.primary);
  return primary ? primary.id : calendars[0]!.id;
}

/**
 * Heuristic check for filtering a mixed Primary Google Calendar down to exam-related
 * events (or events matching one of the student's active courses).
 */
export function isLikelyExamCalendarEvent(
  event: RawGoogleCalendarEvent,
  courses: CourseInstance[],
): boolean {
  const summary = (event.summary ?? '').trim();
  const description = (event.description ?? '').trim();
  const combined = `${summary} ${description}`;
  if (!combined.trim()) return false;

  if (
    /moed\s*[ab]|מועד\s*[אב]|exam|midterm|quiz|final|מבחן|מבחנים|בחינה|בוחן|מועד\s*מיוחד/i.test(
      combined,
    )
  ) {
    return true;
  }

  // Also include if an active course's exact leading-zero code appears in the event
  const codeMatch = combined.match(/\b(\d{5,8})\b/);
  if (codeMatch) {
    const activeCodes = new Set(
      courses.filter((c) => c.deletedAt === null && !c.isArchived && c.code).map((c) => c.code!),
    );
    if (activeCodes.has(codeMatch[1]!)) return true;
  }

  // Also match normalized bilingual course titles if paired with a test-ish context or exact title match
  const normSummary = normalizeBilingualText(summary);
  if (normSummary.length >= 4) {
    for (const c of courses) {
      if (c.deletedAt !== null || c.isArchived) continue;
      const titles = [c.title, c.titleEn, c.titleHe, ...c.aliases]
        .filter((s): s is string => Boolean(s))
        .map(normalizeBilingualText)
        .filter((s) => s.length >= 4);
      if (titles.some((t) => normSummary.includes(t))) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Converts a Google Calendar v3 event start field (`date` or `dateTime`) into
 * strict `YYYY-MM-DD` and optional `HH:MM` evaluated in `Asia/Jerusalem` (by default).
 */
export function parseGoogleEventStart(
  start: RawGoogleCalendarEvent['start'],
  timezone: string = DEFAULT_ISRAEL_TIMEZONE,
): { date: string; time: string | null } | null {
  if (!start) return null;
  if (typeof start.date === 'string' && isValidCalendarDate(start.date.trim())) {
    return { date: start.date.trim(), time: null };
  }
  if (typeof start.dateTime === 'string' && start.dateTime.trim()) {
    const parsed = new Date(start.dateTime);
    if (Number.isNaN(parsed.getTime())) return null;
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(parsed).map((p) => [p.type, p.value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const hour = parts.hour === '24' ? '00' : parts.hour;
    const time = `${hour}:${parts.minute}`;
    return isValidCalendarDate(date) ? { date, time } : null;
  }
  return null;
}

/**
 * Converts a single Google Calendar v3 event into a StudyOS IncomingExamCandidate
 * preserving leading-zero course codes and external event IDs for idempotent re-syncs.
 */
export function convertGoogleCalendarEventToCandidate(
  ev: RawGoogleCalendarEvent,
  timezone: string = DEFAULT_ISRAEL_TIMEZONE,
): IncomingExamCandidate | null {
  const parsedStart = parseGoogleEventStart(ev.start, timezone);
  if (!parsedStart) return null;

  const summary = (ev.summary ?? '').trim();
  const description = (ev.description ?? '').trim();
  const combined = `${summary} ${description}`;
  const codeMatch = combined.match(/\b(\d{5,8})\b/);
  const inferred = inferCalendarExamType(combined || summary);

  return {
    externalCalendarEventId: ev.id ? `gcal_${ev.id}` : null,
    rawTitle: summary || 'Google Calendar Exam',
    courseCode: codeMatch ? codeMatch[1]! : null,
    courseName: summary || null,
    type: inferred.type,
    customLabel: inferred.customLabel,
    date: parsedStart.date,
    time: parsedStart.time,
    status: ev.status === 'cancelled' ? 'cancelled' : 'scheduled',
    ambiguityNote: null,
  };
}

/**
 * Lists the signed-in user's Google Calendars (read-only).
 */
export async function fetchUserCalendars(accessToken: string): Promise<GoogleCalendarSummary[]> {
  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=100',
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (res.status === 401 || res.status === 403) {
    throw new CalendarAuthExpiredError(
      'Google Calendar access expired or permission was not granted. Please reconnect with Google.',
    );
  }
  if (!res.ok) {
    throw new Error(`Could not load Google Calendars (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id?: string;
      summary?: string;
      summaryOverride?: string;
      primary?: boolean;
      backgroundColor?: string;
      accessRole?: string;
    }>;
  };

  return (data.items ?? [])
    .filter((item): item is Required<Pick<typeof item, 'id'>> & typeof item => Boolean(item.id))
    .map((item) => ({
      id: item.id,
      summary: (item.summaryOverride || item.summary || item.id).trim(),
      primary: Boolean(item.primary),
      backgroundColor: item.backgroundColor,
      accessRole: item.accessRole,
    }))
    .sort((a, b) => {
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      return a.summary.localeCompare(b.summary);
    });
}

/**
 * Fetches events from a selected Google Calendar within a time window (read-only).
 */
export async function fetchCalendarEvents(
  accessToken: string,
  calendarId: string,
  options?: { pastDays?: number; futureDays?: number },
): Promise<RawGoogleCalendarEvent[]> {
  const now = Date.now();
  const pastMs = (options?.pastDays ?? 30) * 86_400_000;
  const futureMs = (options?.futureDays ?? 365) * 86_400_000;
  const timeMin = new Date(now - pastMs).toISOString();
  const timeMax = new Date(now + futureMs).toISOString();

  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
    timeMin,
    timeMax,
  });

  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
    calendarId,
  )}/events?${params.toString()}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new CalendarAuthExpiredError(
      'Google Calendar session expired. Please reconnect to refresh events.',
    );
  }
  if (!res.ok) {
    throw new Error(`Could not load events from Google Calendar (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { items?: RawGoogleCalendarEvent[] };
  return data.items ?? [];
}
