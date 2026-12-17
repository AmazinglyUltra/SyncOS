import {
  RESOURCE_KINDS,
  RESOURCE_PRIORITIES,
  type CourseInstance,
  type PromptTemplateOverrides,
} from '../types';
import {
  COMPLETE_COURSE_EXAMPLE,
  CURRENT_EXCHANGE_SCHEMA_VERSION,
  STUDYOS_SCHEMA_V1_1,
  type EducationalIdMapEntry,
} from './schemaV1_1';

export const GEMINI_WEB_URL = 'https://gemini.google.com/';

export type CoursePromptTemplateKey = 'research' | 'verification' | 'formatting';
export type PromptTemplateKey = CoursePromptTemplateKey | 'calendarExams';

export interface ResolvedPromptTemplates {
  research: string;
  verification: string;
  formatting: string;
  calendarExams: string;
}

/**
 * Default Research Prompt Template.
 * Live schema metadata (version, priorities, resource kinds) and the authoritative
 * JSON schema + passing example are dynamically injected at generation time so this
 * prompt stays synchronized with any future schema version automatically.
 */
export const DEFAULT_RESEARCH_PROMPT_TEMPLATE = [
  'You are helping an Electrical Engineering student prepare a structured, syllabus-aligned course library for StudyOS (import schema v{{SCHEMA_VERSION}}).',
  '',
  'Step 1 — Wait for & Anchor on Official Materials:',
  '- Treat the official university syllabus I provide as the single authoritative reference for required course scope, topic sequence, and syllabus weeks.',
  '- If I have not pasted or uploaded the official syllabus yet, ask me for the official syllabus (and any course slides, lecturer name, or playlist links) before researching.',
  '',
  'Step 2 — Complete Syllabus Extraction & Educational Research:',
  '1. Identify EVERY required module, topic, and subtopic in the official syllabus. Preserve the official syllabus order.',
  '2. Include bilingual Hebrew and English terminology for every course, module, and topic (titles plus common Hebrew/English aliases and abbreviations such as בת״ל, חדו״א, ע״ע).',
  '3. Map prerequisite relationships between topics (prerequisiteTopicIds) and note recommended learning order only where it differs from syllabus order.',
  '4. Find relevant, high-quality educational videos (university lectures, concise conceptual explanations, visualizations, worked examples, proofs, revision sessions) AND alternative explanations where helpful (such as another lecturer or shorter intuition video).',
  '5. For every resource, record: exact original title, lecturer/channel, language, direct HTTPS URL, verified chapter timestamps (timeSeconds), and segment bounds (startSeconds / endSeconds) ONLY if verified.',
  '6. Categorize every resource priority using only: {{RESOURCE_PRIORITIES}} — and resource kind using only: {{RESOURCE_KINDS}}.',
  '7. Preserve EVERY syllabus topic and subtopic EVEN WHEN no suitable educational video or resource can be found (use resources: [] or a single item with url: null and verification: "needs_link"). Never drop a syllabus topic just because no video was found.',
  '8. STRICT HONESTY RULE: Never fabricate, guess, or invent YouTube video IDs, URLs, video durations, timestamps, or chapters. Set durationSeconds to null if unknown, set url to null (with verification: "needs_link") if a link is missing, and omit unverified chapters.',
  '',
  'Step 3 — Output Compatibility:',
  '- During research, present clear, verifiable findings grouped by syllabus module and topic so I can review and run a syllabus verification check.',
  '- When I confirm the research is complete (or ask for the final import), format the entire verified curriculum as ONE valid UTF-8 JSON object conforming strictly to the StudyOS v{{SCHEMA_VERSION}} schema below, preserving leading zeros in university course codes (e.g. "0300141", "0400011") and excluding any personal student progress, notes, or exam dates.',
].join('\n');

/**
 * Default Syllabus Verification Prompt Template.
 */
export const DEFAULT_VERIFICATION_PROMPT_TEMPLATE = [
  'Perform a strict syllabus coverage and accuracy audit comparing the researched curriculum in this conversation against the official university syllabus.',
  '',
  'Audit Checklist (report each section clearly):',
  '1. Missing Topics & Subtopics: List every required topic or subtopic from the official syllabus that is absent from the researched curriculum.',
  '2. Partial Coverage: Identify syllabus topics that are only superficially covered, missing key subtopics/methods, or missing worked examples.',
  '3. Unverified Resources & Metadata: Flag every resource with an unverified URL, missing link (needs_link), guessed/estimated duration, or unverified timestamps/chapters.',
  '4. Material Outside the Syllabus: Identify videos or topics that go beyond the official syllabus so they can be marked priority: "optional" or removed.',
  '',
  'Strict Rules:',
  '- Preserve the COMPLETE official curriculum, including syllabus topics that currently have no videos (keep them with empty resources: [] or verification: "needs_link").',
  '- Clearly distinguish VERIFIED information (directly confirmed from the syllabus or real video pages) from ASSUMPTIONS or unverified claims.',
  '- Never fabricate URLs, YouTube IDs, durations, or timestamps to fill gaps.',
  '- After listing the audit findings, produce an updated, reconciled curriculum ready to export into StudyOS Schema v{{SCHEMA_VERSION}} (priorities: {{RESOURCE_PRIORITIES}}).',
].join('\n');

/**
 * Default JSON Formatting Prompt Template (converts completed research into StudyOS JSON).
 */
export const DEFAULT_FORMATTING_PROMPT_TEMPLATE = [
  'Convert the complete curriculum already researched and verified in this conversation into a StudyOS v{{SCHEMA_VERSION}} JSON import.',
  '',
  'Strict Rules:',
  '1. Preserve all selected videos, original titles, lecturers, URLs, verified timestamps/chapters, topic order, Hebrew and English titles/aliases, prerequisites, priorities ({{RESOURCE_PRIORITIES}}), kinds ({{RESOURCE_KINDS}}), and alternative resources.',
  '2. Preserve EVERY syllabus topic even if it has no videos (use resources: [] or verification: "needs_link" with url: null). Do not conduct new research or shorten the list. Respect all later verification corrections in this conversation.',
  '3. Reuse supplied externalIds exactly when updating; assign stable, unique, descriptive externalIds to new records (never use list numbers like "1", "2").',
  '4. Preserve leading zeros in university course codes as strings (e.g. "0300141", "0400011").',
  '5. Never invent YouTube video IDs, URLs, durations, or chapters. Use null for unknown durationSeconds or missing URLs (and set verification: "needs_link" when a link is missing).',
  '6. Include NO student progress, exam dates, personal notes, or credentials.',
  '7. Use array order for syllabus sequence; only add recommendedOrder if recommended study order differs from syllabus order.',
  '8. Return ONE valid UTF-8 JSON object with no surrounding prose or commentary. If the curriculum is very large, output a course shell (modules: []) followed by individual studyos-module JSON objects in prerequisite order.',
].join('\n');

/**
 * Default Google Calendar Exam Creation Prompt Template.
 * Standardized so Gemini formats every exam event cleanly for StudyOS's live
 * read-only Google Calendar sync (exact leading-zero course codes, exam type labels,
 * and Asia/Jerusalem local dates/times).
 */
export const DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE = [
  'You are helping an Electrical Engineering student add university exam dates to Google Calendar in a standardized format that syncs cleanly into StudyOS.',
  '',
  'Step 1 — Wait for Official Exam Schedule:',
  '- If I have not pasted or uploaded my exam schedule (screenshot, PDF, Moodle list, or text) yet, ask me for it before creating any calendar events.',
  '',
  'Step 2 — Match Against My Active StudyOS Courses:',
  '{{COURSE_LIST}}',
  '',
  'Step 3 — Mandatory Google Calendar Event Format (follow strictly for EVERY exam):',
  '- Target Calendar: "{{CALENDAR_NAME}}" (if you can only write to my Primary calendar, create them there and tell me).',
  '- Event Title (exact format):',
  '  [CourseCode] Course Title — ExamType',
  '  Example: [0300141] Calculus 1A — Moed A',
  '  (If a course has no numeric code, use: Course Title — ExamType)',
  '- Allowed ExamType labels in the title (use the exact English label):',
  '  Moed A | Moed B | Midterm | Quiz | Final',
  '- Date & Time:',
  '  * Always use timezone Asia/Jerusalem.',
  '  * Use exact 24-hour local start time (and end time if given; otherwise default to 3 hours for Moed A / Moed B / Final, or 1.5 hours for Midterm / Quiz).',
  '  * If the official schedule gives a date with NO time yet, create an all-day event on that date — NEVER guess or invent a start time.',
  '- Event Description (include these exact lines so StudyOS matches with 100% accuracy):',
  '  CourseCode: <exact code preserving leading zeros, e.g. 0300141, or N/A>',
  '  ExamType: <moed_a | moed_b | midterm | quiz | final>',
  '  Notes: <building, room, allowed materials, or remarks only if stated in the schedule>',
  '',
  'Step 4 — Verification & Safety Rules:',
  '1. Preserve leading zeros in university course codes as strings (e.g. "0300141", "0400011") — never strip leading zeros.',
  '2. Include both Moed A and Moed B if both appear in the schedule, clearly labeled (StudyOS keeps Moed B optional until I opt in).',
  '3. Never fabricate missing dates, times, rooms, or course codes. Flag any unclear or ambiguous row.',
  '4. BEFORE creating any Google Calendar events, first show me a clean verification table (Course Code, Title, Exam Type, Date YYYY-MM-DD, Time, Notes) and ask me to confirm.',
  '5. Once I confirm, create each event in Google Calendar using the exact format above (and if an exam was rescheduled, update the existing event instead of creating a duplicate).',
].join('\n');

export const DEFAULT_PROMPT_TEMPLATES: ResolvedPromptTemplates = {
  research: DEFAULT_RESEARCH_PROMPT_TEMPLATE,
  verification: DEFAULT_VERIFICATION_PROMPT_TEMPLATE,
  formatting: DEFAULT_FORMATTING_PROMPT_TEMPLATE,
  calendarExams: DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE,
};

/**
 * Resolves effective templates by applying any non-empty user overrides over defaults.
 */
export function resolvePromptTemplates(
  overrides?: PromptTemplateOverrides | null,
): ResolvedPromptTemplates {
  const pick = (custom: string | null | undefined, fallback: string) =>
    typeof custom === 'string' && custom.trim().length > 0 ? custom.trim() : fallback;

  return {
    research: pick(overrides?.research, DEFAULT_RESEARCH_PROMPT_TEMPLATE),
    verification: pick(overrides?.verification, DEFAULT_VERIFICATION_PROMPT_TEMPLATE),
    formatting: pick(overrides?.formatting, DEFAULT_FORMATTING_PROMPT_TEMPLATE),
    calendarExams: pick(overrides?.calendarExams, DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE),
  };
}

/**
 * Interpolates live runtime schema tokens so both default and user-edited templates
 * stay automatically synchronized with future schema changes without leaking literal
 * placeholder tokens.
 */
function interpolateSchemaTokens(template: string): string {
  const priorities = RESOURCE_PRIORITIES.join(', ');
  const kinds = RESOURCE_KINDS.join(', ');
  return template
    .replaceAll('{{SCHEMA_VERSION}}', CURRENT_EXCHANGE_SCHEMA_VERSION)
    .replaceAll('{{RESOURCE_PRIORITIES}}', priorities)
    .replaceAll('{{RESOURCE_KINDS}}', kinds)
    .replaceAll('{{VERIFICATION_STATUSES}}', 'unknown, source_checked, needs_link')
    .replace(/\{\{[A-Z0-9_]+\}\}/g, '');
}

function buildSchemaReferenceAppendix(): string {
  const compactSchema = JSON.stringify(STUDYOS_SCHEMA_V1_1);
  const passingExample = JSON.stringify(COMPLETE_COURSE_EXAMPLE, null, 2);

  return [
    `Authoritative StudyOS Import Schema (v${CURRENT_EXCHANGE_SCHEMA_VERSION}):`,
    '```json',
    compactSchema,
    '```',
    '',
    'Valid Passing Example:',
    '```json',
    passingExample,
    '```',
  ].join('\n');
}

/**
 * Builds the complete ready-to-copy Research Prompt synchronized with the live schema
 * and passing example.
 */
export function buildResearchPrompt(options?: {
  customTemplate?: string | null;
  includeSchemaReference?: boolean;
  favoriteLecturers?: string[];
}): string {
  const baseTemplate = resolvePromptTemplates({ research: options?.customTemplate }).research;
  const body = interpolateSchemaTokens(baseTemplate);
  const includeSchema = options?.includeSchemaReference ?? true;

  const parts: string[] = [body];

  if (options?.favoriteLecturers && options.favoriteLecturers.length > 0) {
    parts.push(
      [
        'Preferred Lecturers & Educational Channels (prioritize when high quality and relevant, without excluding essential syllabus material from other lecturers):',
        options.favoriteLecturers.map((l) => `- ${l}`).join('\n'),
      ].join('\n'),
    );
  }

  if (includeSchema) {
    parts.push(buildSchemaReferenceAppendix());
  }

  return parts.join('\n\n');
}

/**
 * Builds the complete ready-to-copy Syllabus Verification Prompt synchronized with
 * the live schema version and resource/verification semantics.
 */
export function buildVerificationPrompt(options?: {
  customTemplate?: string | null;
}): string {
  const baseTemplate = resolvePromptTemplates({
    verification: options?.customTemplate,
  }).verification;
  return interpolateSchemaTokens(baseTemplate);
}

/**
 * Builds the complete ready-to-copy JSON Formatting Prompt synchronized with the live
 * schema, passing example, and optional educational-only ID map for updates.
 */
export function buildFormattingPrompt(options?: {
  customTemplate?: string | null;
  existingCourseMap?: EducationalIdMapEntry[];
}): string {
  const baseTemplate = resolvePromptTemplates({
    formatting: options?.customTemplate,
  }).formatting;
  const parts: string[] = [interpolateSchemaTokens(baseTemplate)];

  if (options?.existingCourseMap && options.existingCourseMap.length > 0) {
    parts.push(
      [
        'Existing Course Educational ID Map (reuse these externalIds for matching items):',
        JSON.stringify(options.existingCourseMap),
      ].join('\n'),
    );
  }

  parts.push(buildSchemaReferenceAppendix());
  return parts.join('\n\n');
}

/**
 * Builds the complete ready-to-copy Google Calendar Exam Prompt pre-filled with the
 * student's active courses (preserving leading-zero course codes as strings) and
 * target Google Calendar name.
 */
export function buildCalendarExamsPrompt(options?: {
  courses?: Pick<CourseInstance, 'title' | 'titleHe' | 'code' | 'deletedAt' | 'isArchived'>[];
  calendarName?: string | null;
  customTemplate?: string | null;
}): string {
  const baseTemplate = resolvePromptTemplates({
    calendarExams: options?.customTemplate,
  }).calendarExams;

  const activeCourses = (options?.courses ?? []).filter(
    (c) => c.deletedAt === null && !c.isArchived,
  );

  const courseListBlock =
    activeCourses.length > 0
      ? activeCourses
          .map((c) => {
            const heSuffix = c.titleHe && c.titleHe !== c.title ? ` / ${c.titleHe}` : '';
            const codeSuffix = c.code ? ` [Code: "${c.code}"]` : '';
            return `- ${c.title}${heSuffix}${codeSuffix}`;
          })
          .join('\n')
      : '- (No active courses added in StudyOS yet — use the exact course name and leading-zero code from my schedule)';

  const targetCalendarName =
    options?.calendarName && options.calendarName.trim().length > 0
      ? options.calendarName.trim()
      : 'SCE Exams';

  const withDynamicData = baseTemplate
    .replaceAll('{{COURSE_LIST}}', courseListBlock)
    .replaceAll('{{CALENDAR_NAME}}', targetCalendarName);

  return interpolateSchemaTokens(withDynamicData);
}
