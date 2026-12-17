import type { ExamRecord } from '../types';

export const DEFAULT_ISRAEL_TIMEZONE = 'Asia/Jerusalem';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Validates a strict YYYY-MM-DD calendar date (including leap years and month lengths).
 */
export function isValidCalendarDate(dateStr: string): boolean {
  const match = DATE_PATTERN.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function isValidOptionalTime(timeStr: string | null): boolean {
  if (timeStr === null || timeStr === '') return true;
  return TIME_PATTERN.test(timeStr);
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in the specified IANA timezone (default Asia/Jerusalem).
 * Immune to the user's OS/device local timezone when traveling.
 */
export function getTodayInTimeZone(
  now: Date = new Date(),
  timeZone: string = DEFAULT_ISRAEL_TIMEZONE,
): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fall back to UTC if an unsupported custom timezone string is supplied
  }
  return now.toISOString().slice(0, 10);
}

/**
 * Computes exact whole calendar days from `fromDate` to `toDate` (YYYY-MM-DD).
 * Uses UTC midnight arithmetic so DST 23h/25h transitions in Israel never cause off-by-one shifts.
 */
export function calendarDaysBetween(fromDate: string, toDate: string): number {
  if (!isValidCalendarDate(fromDate) || !isValidCalendarDate(toDate)) {
    throw new Error(`Invalid calendar date: from=${fromDate}, to=${toDate}`);
  }
  const [fy, fm, fd] = fromDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = toDate.split('-').map(Number) as [number, number, number];
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export interface ExamCountdownStatus {
  daysRemaining: number;
  state: 'upcoming' | 'today' | 'past';
}

export function getExamCountdown(
  examDate: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_ISRAEL_TIMEZONE,
): ExamCountdownStatus {
  const today = getTodayInTimeZone(now, timeZone);
  const daysRemaining = calendarDaysBetween(today, examDate);
  if (daysRemaining === 0) return { daysRemaining: 0, state: 'today' };
  if (daysRemaining > 0) return { daysRemaining, state: 'upcoming' };
  return { daysRemaining, state: 'past' };
}

/**
 * Determines whether an exam should appear in the active upcoming exam strip.
 * Invariant: Never assume Moed B attendance unless explicitly opted in.
 */
export function isExamActiveInCountdown(exam: ExamRecord): boolean {
  if (exam.deletedAt !== null) return false;
  if (exam.isCompleted) return false;
  if (exam.syncStatus === 'cancelled') return false;
  if (exam.type === 'moed_b' && !exam.moedBAttending) return false;
  return true;
}

/**
 * Sorts exams chronologically by date (ascending), then time (ascending, null last), then id.
 */
export function sortExamsChronologically(exams: readonly ExamRecord[]): ExamRecord[] {
  return [...exams].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const timeA = a.time ?? '99:99';
    const timeB = b.time ?? '99:99';
    const timeCmp = timeA.localeCompare(timeB);
    if (timeCmp !== 0) return timeCmp;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Formats YYYY-MM-DD for display in English or Hebrew while remaining unambiguous.
 */
export function formatCalendarDateDisplay(
  dateStr: string,
  lang: 'en' | 'he',
): string {
  if (!isValidCalendarDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number) as [number, number, number];
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(utcDate);
}
