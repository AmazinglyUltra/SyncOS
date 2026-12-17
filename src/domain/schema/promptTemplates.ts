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

export type CoursePromptTemplateKey = 'research' | 'verification' | 'formatting' | 'jsonFix';
export type PromptTemplateKey = CoursePromptTemplateKey | 'calendarExams';

export interface ResolvedPromptTemplates {
  research: string;
  verification: string;
  formatting: string;
  jsonFix: string;
  calendarExams: string;
}

/**
 * Default Research Prompt Template.
 * Live schema metadata (version, priorities, resource kinds) and the authoritative
 * JSON schema + passing example are dynamically injected at generation time so this
 * prompt stays synchronized with any future schema version automatically.
 */
export const DEFAULT_RESEARCH_PROMPT_TEMPLATE = [
  'You are an Electrical Engineering academic research assistant building a 100% syllabus-aligned course library for StudyOS (Schema v{{SCHEMA_VERSION}}).',
  '',
  'STEP 1 — Anchor on Official Syllabus First (Do NOT output JSON yet):',
  '- Treat the official university syllabus I provide as the single source of truth for modules, topic order, and syllabus weeks.',
  '- If I have not attached or pasted the syllabus yet, STOP and ask me for the official syllabus (plus any course slides, lecturer name, or YouTube playlists) before starting research.',
  '',
  'STEP 2 — Research & Organize in Clear Markdown (Human Review First):',
  '1. Extract EVERY required module, topic, and subtopic from the official syllabus in exact syllabus order.',
  '2. Provide bilingual Hebrew and English titles plus common aliases/abbreviations (e.g. בת״ל, חדו״א, ע״ע) for the course, every module, and every topic.',
  '3. Map topic prerequisites accurately (only real conceptual dependencies between topics in this course).',
  '4. Find high-quality educational resources (university lectures, conceptual explanations, visualizations, worked examples, proofs, revision sessions) AND alternative explanations where helpful.',
  '5. ONLY use real, individual video URLs (e.g. https://www.youtube.com/watch?v=... or https://youtu.be/...) or direct https:// links. NEVER use YouTube playlist URLs (/playlist?list=...) as a resource URL — unpack individual videos instead.',
  '6. Classify every resource with exact kind ({{RESOURCE_KINDS}}) and priority ({{RESOURCE_PRIORITIES}}). Record exact original title, lecturer/channel, language, and ONLY verified timestamps/chapters or durationSeconds.',
  '7. Preserve EVERY syllabus topic and subtopic EVEN WHEN no suitable educational video is found (use resources: [] or a placeholder with url: null and verification: "needs_link"). Never drop a syllabus topic.',
  '8. STRICT HONESTY RULE: Never fabricate, guess, or invent YouTube video IDs, URLs, durations, timestamps, or chapters. Use null for unknown durationSeconds, set url: null with verification: "needs_link" when unverified/missing, and omit unverified chapters.',
  '',
  'STEP 3 — Final Export Rules (ONLY when I ask for the StudyOS JSON):',
  '- Present your research in readable Markdown first so I can review and run the syllabus verification check.',
  '- When I ask for the final StudyOS v{{SCHEMA_VERSION}} JSON, follow EVERY rule in the Zero-Mistake JSON Contract below, preserve leading zeros in course codes as strings (e.g. "0300141", "0400011"), exclude all personal progress/notes/exam dates, and wrap the ENTIRE JSON inside ONE single fenced Markdown code block (```json ... ```) with ZERO text before or after it so Gemini shows the one-click Copy button.',
].join('\n');

/**
 * Default Syllabus Verification Prompt Template.
 */
export const DEFAULT_VERIFICATION_PROMPT_TEMPLATE = [
  'Perform a strict syllabus coverage and link-accuracy audit comparing the researched curriculum above against the official university syllabus.',
  '',
  'Report each section clearly before updating anything:',
  '1. Missing Topics & Subtopics: Every required topic or subtopic in the official syllabus that is missing from our draft.',
  '2. Partial Coverage: Topics that are too shallow, missing required sub-methods, or missing worked examples.',
  '3. Unverified Resources, Playlist Links & Metadata: Flag every playlist URL (/playlist?list=...), broken/unverified URL, missing link (needs_link), guessed duration, or unverified timestamps/chapters.',
  '4. Material Outside the Syllabus: Any video or topic beyond the official syllabus (recommend marking priority: "optional" or removing).',
  '',
  'Strict Audit Rules:',
  '- Keep the COMPLETE official curriculum, including topics that currently have no videos (keep them with resources: [] or url: null + verification: "needs_link").',
  '- Clearly separate VERIFIED information from ASSUMPTIONS or unverified metadata.',
  '- Never fabricate URLs, YouTube IDs, durations, or timestamps to fill gaps.',
  '- After the audit report, present the corrected curriculum in Markdown ready for final StudyOS Schema v{{SCHEMA_VERSION}} JSON export (priorities: {{RESOURCE_PRIORITIES}}; kinds: {{RESOURCE_KINDS}}).',
].join('\n');

/**
 * Default JSON Formatting Prompt Template (converts completed research into StudyOS JSON).
 */
export const DEFAULT_FORMATTING_PROMPT_TEMPLATE = [
  'Convert the complete, verified curriculum from this conversation into ONE valid StudyOS v{{SCHEMA_VERSION}} JSON object.',
  '',
  'ZERO-MISTAKE JSON CONTRACT (breaking ANY rule causes import rejection):',
  '1. MANDATORY MARKDOWN CODE BLOCK (FOR COPY BUTTON): Wrap the ENTIRE JSON inside ONE single fenced Markdown code block starting with ```json on its own line and ending with ``` on its own line so Gemini displays the built-in Copy button. NEVER output plain unformatted text JSON, NEVER split into multiple code blocks, and write ZERO intro, apologies, or notes before or after the ```json block.',
  '2. EXTERNAL IDs: Every `externalId` (course, module, topic, resource) MUST match `^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$` — ASCII English letters, digits, hyphens, underscores, or dots ONLY (NEVER Hebrew characters, NEVER spaces, NEVER slashes) and MUST be unique within its entity type across the entire course (e.g. "mod-01-vectors", "top-01-span", "res-01-span-lec"). Reuse any supplied existing externalIds verbatim.',
  '3. COURSE CODE: Preserve leading zeros as a string (e.g. "0300141", "0400011"). Omit `code` if the course has no code — NEVER set `code` to "" or a number.',
  '4. EXACT ENUMS ONLY:',
  '   - `kind`: ONLY one of: {{RESOURCE_KINDS}} (never "video", "youtube", "notes", "article", or "book").',
  '   - `priority`: ONLY one of: {{RESOURCE_PRIORITIES}} (never "high", "medium", "low", or "required").',
  '   - `verification`: ONLY one of: {{VERIFICATION_STATUSES}}.',
  '5. URLs & YOUTUBE:',
  '   - ONLY `https://` URLs (never `http://`).',
  '   - NEVER output YouTube playlist URLs (`/playlist?list=...`). Only individual video URLs (`https://www.youtube.com/watch?v=...` or `https://youtu.be/...`). If no individual video URL is verified, set `"url": null` and `"verification": "needs_link"`.',
  '   - Omit `youtubeVideoId` completely (StudyOS extracts it automatically from the YouTube URL and prevents ID mismatches). NEVER put `youtubeVideoId` on `website`, `pdf`, or `textbook`.',
  '   - Never put `?t=` or `&t=` in a URL if you also set `startSeconds`.',
  '6. NULL & EMPTY FIELD RULES:',
  '   - ONLY `url` and `durationSeconds` may be `null`. OMIT all other unknown optional fields (`code`, `lecturer`, `channel`, `credits`, `moodleUrl`, `startSeconds`, `endSeconds`, `alternativeTo`, `chapters`, `weeks`, `aliases`, `objectives`, `recommendedOrder`) instead of writing `null` or `""`.',
  '   - `durationSeconds` must be `null` or an integer >= 1 (NEVER 0, NEVER a decimal/string).',
  '   - Never put empty strings `""` inside `aliases`, `objectives`, or `prerequisites`.',
  '   - `weeks` must be unique integers 1..52.',
  '7. PREREQUISITES, ALTERNATIVES & CHAPTERS:',
  '   - `prerequisiteTopicIds`: ONLY exact `externalId`s of OTHER topics that exist in this SAME JSON (never titles, never module IDs, never self, NO cycles).',
  '   - `alternativeTo`: ONLY the `externalId` of a primary resource in the SAME topic (never another topic, never chained A -> B -> C, never self). Do NOT include `isPrimary`.',
  '   - `chapters`: strictly increasing integer `timeSeconds` (all < `durationSeconds` if known) with non-empty `title`. Omit unverified chapters.',
  '8. COMPLETENESS & HONESTY:',
  '   - Include EVERY syllabus topic even if it has no resources (`"resources": []` or `"url": null, "verification": "needs_link"`).',
  '   - Never fabricate URLs, durations, or timestamps. Exclude all personal student progress, notes, or exam dates.',
  '   - Array order is canonical syllabus order; only set `recommendedOrder` if study order differs.',
  '',
  'SILENT PRE-FLIGHT CHECK (verify before emitting JSON):',
  '- [ ] Wrapped in ONE single Markdown ```json ... ``` code block (for the Copy button) with zero surrounding prose, zero duplicate keys, zero trailing commas?',
  '- [ ] Root has `"schemaVersion": "{{SCHEMA_VERSION}}"`, `"kind": "studyos-course"`, and `"course": { "externalId", "title", "modules": [...] }`?',
  '- [ ] Every `externalId` is ASCII-only (no Hebrew/spaces) and unique?',
  '- [ ] Every `kind` and `priority` matches the exact allowed enum list?',
  '- [ ] Zero YouTube `/playlist` URLs, zero `http://` URLs, zero fabricated links?',
  '- [ ] Every `prerequisiteTopicIds` entry exists as a topic `externalId` in this JSON with zero cycles?',
  '- [ ] Every `alternativeTo` points to a primary resource `externalId` in the SAME topic?',
].join('\n');

/**
 * Default Step 4 JSON Fix / Repair Prompt Template.
 * Used whenever a generated StudyOS JSON fails import validation, or when the user
 * asks Gemini to repair its previous JSON output and re-emit a clean fenced ```json block.
 */
export const DEFAULT_JSON_FIX_PROMPT_TEMPLATE = [
  'The StudyOS v{{SCHEMA_VERSION}} JSON you just generated failed import validation. Repair EVERY error below and return the complete, corrected course JSON.',
  '',
  'ERRORS / ISSUES TO FIX:',
  '{{VALIDATION_ERRORS}}',
  '',
  'MANDATORY REPAIR & OUTPUT RULES:',
  '1. FORCE MARKDOWN COPY BLOCK: Wrap the ENTIRE repaired JSON inside ONE single fenced Markdown code block starting with ```json on its own line and ending with ``` on its own line so Gemini displays the one-click Copy button. Write ZERO explanation, apologies, or text before or after the ```json block.',
  '2. DO NOT TRUNCATE OR DROP CONTENT: Keep ALL existing valid modules, topics, subtopics, Hebrew/English titles, aliases, and verified video URLs intact — fix only the broken fields/syntax.',
  '3. STRICT SCHEMA FIXES:',
  '   - Every `externalId` MUST match `^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$` (ASCII English letters/digits/hyphens only — NEVER Hebrew, spaces, or duplicates).',
  '   - Keep `code` as a string preserving leading zeros (e.g. "0300141"); omit `code` if unknown.',
  '   - `kind` MUST be one of: {{RESOURCE_KINDS}}.',
  '   - `priority` MUST be one of: {{RESOURCE_PRIORITIES}}.',
  '   - `verification` MUST be one of: {{VERIFICATION_STATUSES}}.',
  '   - ONLY `https://` URLs. NEVER output YouTube `/playlist?list=...` URLs — replace with individual video links or set `"url": null` and `"verification": "needs_link"`.',
  '   - Omit `youtubeVideoId` completely (StudyOS derives it from `url`) and never put `?t=` in `url` alongside `startSeconds`.',
  '   - Only `url` and `durationSeconds` may be `null`; OMIT all other unknown optional fields instead of `null` or `""`. `durationSeconds` must be `null` or integer >= 1.',
  '   - Every `prerequisiteTopicIds` entry must reference an existing topic `externalId` in this JSON with zero cycles/self-references.',
  '   - Every `alternativeTo` must reference a primary resource `externalId` in the SAME topic (no chaining, no `isPrimary`).',
  '   - Remove any unknown/extra keys not defined in StudyOS Schema v{{SCHEMA_VERSION}}, any duplicate keys, and any trailing commas.',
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
  jsonFix: DEFAULT_JSON_FIX_PROMPT_TEMPLATE,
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
    jsonFix: pick(overrides?.jsonFix, DEFAULT_JSON_FIX_PROMPT_TEMPLATE),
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
 * Builds the Step 4 JSON Fix / Repair Prompt.
 * When StudyOS validation errors are provided, injects the exact value-free error paths
 * into {{VALIDATION_ERRORS}}. When called standalone (no pasted errors yet), provides a
 * targeted self-audit checklist so Gemini repairs its previous JSON and outputs a clean
 * fenced Markdown ```json block with a Copy button.
 */
export function buildJsonFixPrompt(options?: {
  errors?: ReadonlyArray<{ path: string; message: string }>;
  customTemplate?: string | null;
}): string {
  const baseTemplate = resolvePromptTemplates({
    jsonFix: options?.customTemplate,
  }).jsonFix;

  const hasSpecificErrors = Boolean(options?.errors && options.errors.length > 0);
  const errorBlock = hasSpecificErrors
    ? options!.errors!
        .slice(0, 30)
        .map((e, i) => `${i + 1}. Path \`${e.path}\`: ${e.message}`)
        .join('\n')
    : [
        '- Audit your previous JSON output end-to-end against StudyOS Schema v' +
          CURRENT_EXCHANGE_SCHEMA_VERSION +
          ' and fix ALL syntax, enum, ID, URL, prerequisite, alternative, and chapter errors.',
        '- Check specifically for: invalid/truncated JSON or trailing commas, non-ASCII/Hebrew or duplicate externalIds, YouTube /playlist?list=... URLs, youtubeVideoId mismatches, invalid kind/priority/verification values, null/empty optional fields, missing prerequisiteTopicIds or cycles, chained alternativeTo, and unescaped quotes.',
      ].join('\n');

  const withErrors = baseTemplate.includes('{{VALIDATION_ERRORS}}')
    ? baseTemplate.replaceAll('{{VALIDATION_ERRORS}}', errorBlock)
    : hasSpecificErrors
      ? `${baseTemplate}\n\nValidation Errors to Fix:\n${errorBlock}`
      : baseTemplate;

  return interpolateSchemaTokens(withErrors);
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
