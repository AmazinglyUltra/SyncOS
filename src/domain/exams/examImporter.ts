import {
  isValidCalendarDate,
  isValidOptionalTime,
} from '../dates/israelCalendar';
import { normalizeBilingualText } from '../coverage/coverageEngine';
import { EXAM_TYPES, type CourseInstance, type ExamRecord, type ExamType } from '../types';
import { createId, db, broadcastTabEvent, type StudyOSDatabase } from '../../storage/db';
import { hasDangerousObjectKeys } from '../security/urlValidation';

const MAX_IMPORT_EXAMS = 500;

export interface IncomingExamCandidate {
  externalCalendarEventId: string | null;
  rawTitle: string;
  courseCode: string | null;
  courseName: string | null;
  type: ExamType;
  customLabel?: string;
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM
  status: 'scheduled' | 'cancelled';
  ambiguityNote: string | null;
}

export interface MatchedExamPreviewItem {
  candidate: IncomingExamCandidate;
  matchedCourseId: string | null;
  matchMethod: 'course_code' | 'course_name' | 'unmatched' | 'ambiguous';
  candidateCourseIds: string[];
  action: 'create' | 'update_rescheduled' | 'mark_cancelled' | 'duplicate_unchanged' | 'needs_review';
  existingExamId: string | null;
}

export interface ExamImportParseResult {
  valid: boolean;
  sourceFormat: 'json' | 'ics' | 'unknown';
  items: MatchedExamPreviewItem[];
  errors: string[];
  warnings: string[];
}

/**
 * Generates the live Gemini Exam Extraction Prompt using the student's actual active
 * courses (leading-zero codes + English/Hebrew titles) and supported assessment types.
 */
export function buildExamExtractionPrompt(courses: CourseInstance[]): string {
  const active = courses.filter((c) => c.deletedAt === null && !c.isArchived);
  const courseList =
    active.length > 0
      ? active
          .map((c) => {
            const parts = [c.title];
            if (c.titleHe) parts.push(c.titleHe);
            const codePart = c.code ? ` [Code: "${c.code}"]` : '';
            return `- ${parts.join(' / ')}${codePart}`;
          })
          .join('\n')
      : '- (Use the exact course codes and bilingual names shown in the exam schedule I attach)';

  const example = {
    kind: 'studyos-exams',
    schemaVersion: '1.0',
    timezone: 'Asia/Jerusalem',
    exams: [
      {
        courseCode: active[0]?.code ?? '0300141',
        courseName: active[0]?.title ?? 'Calculus 1A',
        type: 'moed_a',
        date: '2027-01-20',
        time: '09:00',
        status: 'scheduled',
        ambiguityNote: null,
      },
      {
        courseCode: active[0]?.code ?? '0300141',
        courseName: active[0]?.title ?? 'Calculus 1A',
        type: 'moed_b',
        date: '2027-02-08',
        time: '13:30',
        status: 'scheduled',
        ambiguityNote: null,
      },
    ],
  };

  return [
    'Extract my university exam schedule from the screenshots, PDF, or text I provide and prepare it for StudyOS and optional Google Calendar import.',
    '',
    'My Current StudyOS Courses (preserve exact leading zeros in course codes as strings):',
    courseList,
    '',
    'Strict Extraction Rules:',
    `1. Supported assessment types: ${EXAM_TYPES.join(', ')} (map מועד א׳ -> "moed_a", מועד ב׳ -> "moed_b", בוחן אמצע -> "midterm", בוחן -> "quiz", בחינה סופית -> "final", otherwise "custom" with customLabel).`,
    '2. Extract exact local Israeli calendar dates (YYYY-MM-DD in Asia/Jerusalem) and 24-hour times (HH:MM, or null if time is not stated).',
    '3. Preserve leading zeros in course codes strictly as strings (e.g. "0300141", "0400011").',
    '4. NEVER assume I plan to attend Moed B (StudyOS keeps Moed B opt-in).',
    '5. Flag any ambiguity (unclear date, conflicting room/time, unknown course, or tentative schedule) in `ambiguityNote` and present a verification summary BEFORE creating any Google Calendar events.',
    '6. If an exam is marked cancelled, set `status: "cancelled"`.',
    '7. Consistent Google Calendar naming convention if I also ask you to add events to my dedicated Exams calendar: "[CourseCode] CourseName — Moed A / Moed B / Midterm".',
    '8. Return ONE valid UTF-8 JSON object matching the example below (no fabricated dates or times):',
    '',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
  ].join('\n');
}

function inferExamTypeFromText(text: string): { type: ExamType; customLabel?: string } {
  const norm = text.toLowerCase();
  if (/moed\s*b|מועד\s*ב/.test(norm)) return { type: 'moed_b' };
  if (/moed\s*a|מועד\s*א/.test(norm)) return { type: 'moed_a' };
  if (/midterm|בוחן\s*אמצע|אמצע/.test(norm)) return { type: 'midterm' };
  if (/quiz|בוחן/.test(norm)) return { type: 'quiz' };
  if (/final|סופי|בחינה\s*סופית/.test(norm)) return { type: 'final' };
  return { type: 'custom', customLabel: text.trim().slice(0, 60) || 'Exam' };
}

function parseIcsDateTime(raw: string): { date: string; time: string | null } | null {
  const clean = raw.trim();
  // Match YYYYMMDD or YYYYMMDDTHHMMSS(Z)
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, hh, mm, isUtc] = m;
  if (isUtc && hh && mm) {
    // Convert UTC timestamp into Asia/Jerusalem local date & time
    const utcDate = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm)));
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(utcDate).map((p) => [p.type, p.value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const time = `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`;
    return isValidCalendarDate(date) ? { date, time } : null;
  }
  const date = `${y}-${mo}-${d}`;
  if (!isValidCalendarDate(date)) return null;
  const time = hh && mm ? `${hh}:${mm}` : null;
  return { date, time };
}

function parseIcsCalendar(raw: string): { candidates: IncomingExamCandidate[]; warnings: string[] } {
  // Unfold RFC 5545 folded lines
  const unfolded = raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const candidates: IncomingExamCandidate[] = [];
  const warnings: string[] = [];

  for (const block of blocks) {
    const body = block.split(/END:VEVENT/i)[0] ?? '';
    const lines = body.split(/\r?\n/);
    let uid: string | null = null;
    let summary = '';
    let dtstartRaw = '';
    let statusRaw = '';

    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).toUpperCase();
      const val = line.slice(idx + 1).trim();
      if (key === 'UID') uid = val;
      else if (key.startsWith('SUMMARY')) summary = val.replace(/\\,/g, ',').replace(/\\n/g, ' ');
      else if (key.startsWith('DTSTART')) dtstartRaw = val;
      else if (key === 'STATUS') statusRaw = val.toUpperCase();
    }

    const parsedDate = parseIcsDateTime(dtstartRaw);
    if (!parsedDate) {
      if (summary) warnings.push(`Skipped calendar event "${summary}": unreadable start date.`);
      continue;
    }

    const codeMatch = summary.match(/\b(\d{5,8})\b/);
    const inferred = inferExamTypeFromText(summary);
    candidates.push({
      externalCalendarEventId: uid || `ics_${parsedDate.date}_${summary.slice(0, 24)}`,
      rawTitle: summary || 'Calendar Exam',
      courseCode: codeMatch ? codeMatch[1]! : null,
      courseName: summary,
      type: inferred.type,
      customLabel: inferred.customLabel,
      date: parsedDate.date,
      time: parsedDate.time,
      status: statusRaw === 'CANCELLED' ? 'cancelled' : 'scheduled',
      ambiguityNote: null,
    });
  }

  return { candidates, warnings };
}

function extractSingleJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  return fenced ? fenced[1]!.trim() : trimmed;
}

/**
 * Matches parsed exam candidates (from Google Calendar API, .ics, or Gemini JSON)
 * against active courses by leading-zero university course code first, then normalized
 * English/Hebrew course name, preventing duplicates and detecting reschedules/cancellations.
 */
export function matchExamCandidates(
  candidates: IncomingExamCandidate[],
  courses: CourseInstance[],
  existingExams: ExamRecord[],
): MatchedExamPreviewItem[] {
  const activeCourses = courses.filter((c) => c.deletedAt === null && !c.isArchived);
  const activeExams = existingExams.filter((e) => e.deletedAt === null);

  return candidates.map((cand) => {
    // 1. Exact leading-zero course code match
    let codeMatches: CourseInstance[] = [];
    if (cand.courseCode) {
      codeMatches = activeCourses.filter((c) => c.code === cand.courseCode);
    }

    let matchedCourseId: string | null = null;
    let matchMethod: MatchedExamPreviewItem['matchMethod'] = 'unmatched';
    let candidateCourseIds: string[] = [];

    if (codeMatches.length === 1) {
      matchedCourseId = codeMatches[0]!.id;
      matchMethod = 'course_code';
      candidateCourseIds = [matchedCourseId];
    } else if (codeMatches.length > 1) {
      matchMethod = 'ambiguous';
      candidateCourseIds = codeMatches.map((c) => c.id);
    } else if (cand.courseName) {
      const normName = normalizeBilingualText(cand.courseName);
      const nameMatches = activeCourses.filter((c) => {
        const names = [c.title, c.titleEn, c.titleHe, ...c.aliases]
          .filter((s): s is string => Boolean(s))
          .map(normalizeBilingualText)
          .filter((s) => s.length >= 2);
        return names.some((n) => normName.includes(n) || n.includes(normName));
      });
      if (nameMatches.length === 1) {
        matchedCourseId = nameMatches[0]!.id;
        matchMethod = 'course_name';
        candidateCourseIds = [matchedCourseId];
      } else if (nameMatches.length > 1) {
        matchMethod = 'ambiguous';
        candidateCourseIds = nameMatches.map((c) => c.id);
      }
    }

    // 2. Duplicate / Rescheduled / Cancelled detection
    let existingExam: ExamRecord | undefined;
    if (cand.externalCalendarEventId) {
      existingExam = activeExams.find(
        (e) => e.externalCalendarEventId === cand.externalCalendarEventId,
      );
    }
    if (!existingExam && matchedCourseId) {
      existingExam = activeExams.find(
        (e) =>
          e.courseInstanceId === matchedCourseId &&
          e.type === cand.type &&
          (e.type !== 'custom' || (e.customLabel ?? '') === (cand.customLabel ?? '')),
      );
    }

    let action: MatchedExamPreviewItem['action'];
    if (!matchedCourseId) {
      action = 'needs_review';
    } else if (cand.status === 'cancelled') {
      if (!existingExam) {
        action = 'needs_review';
      } else if (existingExam.syncStatus === 'cancelled') {
        action = 'duplicate_unchanged';
      } else {
        action = 'mark_cancelled';
      }
    } else if (existingExam) {
      if (
        existingExam.syncStatus !== 'cancelled' &&
        existingExam.date === cand.date &&
        (existingExam.time ?? null) === (cand.time ?? null)
      ) {
        action = 'duplicate_unchanged';
      } else {
        action = 'update_rescheduled';
      }
    } else {
      action = 'create';
    }

    return {
      candidate: cand,
      matchedCourseId,
      matchMethod,
      candidateCourseIds,
      action,
      existingExamId: existingExam?.id ?? null,
    };
  });
}

/**
 * Matches incoming exams (from Gemini JSON or Google Calendar .ics export)
 * against existing courses by leading-zero university course code first,
 * then normalized English/Hebrew course name, preventing duplicates and
 * detecting rescheduled or cancelled exams.
 */
export function parseAndMatchExamImport(
  rawInput: string,
  courses: CourseInstance[],
  existingExams: ExamRecord[],
): ExamImportParseResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, sourceFormat: 'unknown', items: [], errors: ['Input is empty.'], warnings: [] };
  }

  let sourceFormat: 'json' | 'ics' | 'unknown' = 'unknown';
  let candidates: IncomingExamCandidate[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  if (/BEGIN:VCALENDAR/i.test(trimmed) || /BEGIN:VEVENT/i.test(trimmed)) {
    sourceFormat = 'ics';
    const icsRes = parseIcsCalendar(trimmed);
    candidates = icsRes.candidates;
    warnings.push(...icsRes.warnings);
    if (candidates.length === 0) {
      errors.push('No valid calendar exam events found in the .ics file.');
    }
  } else {
    sourceFormat = 'json';
    const jsonText = extractSingleJsonString(trimmed);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return {
        valid: false,
        sourceFormat: 'unknown',
        items: [],
        errors: ['Input must be valid StudyOS Exams JSON or a Google Calendar .ics export.'],
        warnings: [],
      };
    }

    if (hasDangerousObjectKeys(parsed)) {
      return {
        valid: false,
        sourceFormat: 'json',
        items: [],
        errors: ['JSON contains forbidden object keys or exceeds safe nesting depth.'],
        warnings: [],
      };
    }

    const examArray = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).exams)
        ? ((parsed as Record<string, unknown>).exams as unknown[])
        : null;

    if (!examArray) {
      errors.push('Expected a JSON object with an "exams" array.');
    } else if (examArray.length > MAX_IMPORT_EXAMS) {
      errors.push(`Exam import exceeds the ${MAX_IMPORT_EXAMS}-event safety limit.`);
    } else {
      examArray.forEach((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
          errors.push(`exams[${idx}]: must be an object.`);
          return;
        }
        const r = rawItem as Record<string, unknown>;
        const date = typeof r.date === 'string' ? r.date.trim() : '';
        if (!isValidCalendarDate(date)) {
          errors.push(`exams[${idx}].date: invalid YYYY-MM-DD calendar date ("${date}").`);
          return;
        }
        const time = typeof r.time === 'string' && r.time.trim() ? r.time.trim() : null;
        if (time && !isValidOptionalTime(time)) {
          errors.push(`exams[${idx}].time: invalid HH:MM time ("${time}").`);
          return;
        }
        const rawType = typeof r.type === 'string' ? r.type.trim().toLowerCase() : 'custom';
        const validType = (EXAM_TYPES as readonly string[]).includes(rawType)
          ? (rawType as ExamType)
          : inferExamTypeFromText(rawType).type;

        const courseCode =
          typeof r.courseCode === 'string' && r.courseCode.trim() ? r.courseCode.trim() : null;
        const courseName =
          typeof r.courseName === 'string' && r.courseName.trim() ? r.courseName.trim() : null;

        candidates.push({
          externalCalendarEventId:
            typeof r.externalCalendarEventId === 'string' && r.externalCalendarEventId.trim()
              ? r.externalCalendarEventId.trim()
              : null,
          rawTitle: courseName || courseCode || `Exam #${idx + 1}`,
          courseCode,
          courseName,
          type: validType,
          customLabel: typeof r.customLabel === 'string' ? r.customLabel.trim() : undefined,
          date,
          time,
          status: r.status === 'cancelled' ? 'cancelled' : 'scheduled',
          ambiguityNote: typeof r.ambiguityNote === 'string' && r.ambiguityNote.trim() ? r.ambiguityNote.trim() : null,
        });
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, sourceFormat, items: [], errors, warnings };
  }

  const items = matchExamCandidates(candidates, courses, existingExams);
  return { valid: true, sourceFormat, items, errors: [], warnings };
}

/**
 * Commits confirmed exam import items atomically to Dexie.
 * Never sets moedBAttending: true automatically. Preserves personal completion & syllabus scoping.
 */
export async function commitImportedExams(
  confirmedItems: Array<{
    candidate: IncomingExamCandidate;
    courseInstanceId: string;
    existingExamId: string | null;
    action: MatchedExamPreviewItem['action'];
  }>,
  options?: { calendarName?: string | null },
  database: StudyOSDatabase = db,
): Promise<{ created: number; updated: number; cancelled: number; skipped: number }> {
  let created = 0;
  let updated = 0;
  let cancelled = 0;
  let skipped = 0;

  await database.transaction('rw', database.exams, database.meta, async () => {
    const now = new Date().toISOString();

    for (const item of confirmedItems) {
      if (item.action === 'duplicate_unchanged') {
        skipped += 1;
        continue;
      }

      if (item.action === 'mark_cancelled' && item.existingExamId) {
        const existing = await database.exams.get(item.existingExamId);
        if (existing) {
          await database.exams.put({
            ...existing,
            syncStatus: 'cancelled',
            revision: existing.revision + 1,
            updatedAt: now,
          });
          cancelled += 1;
        }
        continue;
      }

      if (item.action === 'update_rescheduled' && item.existingExamId) {
        const existing = await database.exams.get(item.existingExamId);
        if (existing) {
          await database.exams.put({
            ...existing,
            date: item.candidate.date,
            time: item.candidate.time,
            externalCalendarEventId:
              item.candidate.externalCalendarEventId ?? existing.externalCalendarEventId ?? null,
            syncStatus: 'rescheduled',
            revision: existing.revision + 1,
            updatedAt: now,
          });
          updated += 1;
        }
        continue;
      }

      if (item.candidate.status === 'cancelled') {
        skipped += 1;
        continue;
      }

      await database.exams.add({
        id: createId(),
        courseInstanceId: item.courseInstanceId,
        type: item.candidate.type,
        customLabel: item.candidate.type === 'custom' ? item.candidate.customLabel : undefined,
        date: item.candidate.date,
        time: item.candidate.time,
        moedBAttending: false, // NEVER assume Moed B attendance
        isCompleted: false,
        completedAt: null,
        externalCalendarEventId: item.candidate.externalCalendarEventId,
        externalCalendarId: options?.calendarName ?? null,
        syncStatus: 'imported',
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      });
      created += 1;
    }

    const meta = await database.meta.get('singleton');
    if (meta) {
      await database.meta.put({
        ...meta,
        lastExamSyncAt: now,
        selectedExamCalendarName: options?.calendarName ?? meta.selectedExamCalendarName ?? null,
        changesSinceLastBackup: meta.changesSinceLastBackup + created + updated + cancelled,
      });
    }
  });

  broadcastTabEvent('data-mutated');
  return { created, updated, cancelled, skipped };
}
