import { RESOURCE_KINDS } from '../types';

export const CURRENT_EXCHANGE_SCHEMA_VERSION = '1.1' as const;

const EXTERNAL_ID_PATTERN = '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$';
const YOUTUBE_ID_PATTERN = '^[A-Za-z0-9_-]{11}$';
const HTTPS_URL_PATTERN = '^https://.+';

/**
 * Authoritative StudyOS Educational Exchange JSON Schema v1.1.
 * Resolves all contract ambiguities from the Independent Review:
 * - `title` required in either language; `titleEn`/`titleHe` supplemental
 * - `code` strictly string preserving leading zeros ("0300141", "0400011")
 * - Array index is canonical syllabus order; optional `recommendedOrder` replaces ambiguous `order`
 * - All 9 resource kinds supported uniformly
 * - `alternativeTo` is canonical; `isPrimary` is derived (and consistency-checked if supplied)
 */
export const STUDYOS_SCHEMA_V1_1 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'StudyOS Educational Exchange 1.1',
  oneOf: [
    {
      type: 'object',
      properties: {
        schemaVersion: { enum: ['1.1', '1.0'] },
        kind: { const: 'studyos-course' },
        course: { $ref: '#/$defs/course' },
      },
      required: ['schemaVersion', 'kind', 'course'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        schemaVersion: { enum: ['1.1', '1.0'] },
        kind: { const: 'studyos-module' },
        courseExternalId: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
        module: { $ref: '#/$defs/module' },
      },
      required: ['schemaVersion', 'kind', 'courseExternalId', 'module'],
      additionalProperties: false,
    },
  ],
  $defs: {
    course: {
      type: 'object',
      properties: {
        externalId: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
        title: { type: 'string', minLength: 1, maxLength: 300 },
        titleEn: { type: 'string', minLength: 1, maxLength: 300 },
        titleHe: { type: 'string', minLength: 1, maxLength: 300 },
        code: { type: 'string', minLength: 1, maxLength: 64 },
        aliases: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 140 } },
        descriptionEn: { type: 'string', minLength: 1, maxLength: 2000 },
        descriptionHe: { type: 'string', minLength: 1, maxLength: 2000 },
        lecturer: { type: 'string', minLength: 1, maxLength: 160 },
        credits: { type: 'number', minimum: 0, maximum: 30 },
        moodleUrl: { type: ['string', 'null'], pattern: HTTPS_URL_PATTERN },
        links: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', minLength: 1, maxLength: 160 },
              url: { type: ['string', 'null'], pattern: HTTPS_URL_PATTERN },
            },
            required: ['title', 'url'],
            additionalProperties: false,
          },
        },
        prerequisites: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 200 } },
        modules: { type: 'array', items: { $ref: '#/$defs/module' } },
      },
      required: ['externalId', 'title', 'modules'],
      additionalProperties: false,
    },
    module: {
      type: 'object',
      properties: {
        externalId: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
        title: { type: 'string', minLength: 1, maxLength: 300 },
        titleEn: { type: 'string', minLength: 1, maxLength: 300 },
        titleHe: { type: 'string', minLength: 1, maxLength: 300 },
        aliases: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 140 } },
        descriptionEn: { type: 'string', minLength: 1, maxLength: 2000 },
        descriptionHe: { type: 'string', minLength: 1, maxLength: 2000 },
        weeks: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 52 }, uniqueItems: true },
        objectives: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 300 } },
        recommendedOrder: { type: 'integer', minimum: 0, maximum: 10000 },
        topics: { type: 'array', items: { $ref: '#/$defs/topic' } },
      },
      required: ['externalId', 'title', 'topics'],
      additionalProperties: false,
    },
    topic: {
      type: 'object',
      properties: {
        externalId: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
        title: { type: 'string', minLength: 1, maxLength: 300 },
        titleEn: { type: 'string', minLength: 1, maxLength: 300 },
        titleHe: { type: 'string', minLength: 1, maxLength: 300 },
        aliases: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 140 } },
        descriptionEn: { type: 'string', minLength: 1, maxLength: 2000 },
        descriptionHe: { type: 'string', minLength: 1, maxLength: 2000 },
        weeks: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 52 }, uniqueItems: true },
        objectives: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 300 } },
        recommendedOrder: { type: 'integer', minimum: 0, maximum: 10000 },
        prerequisiteTopicIds: {
          type: 'array',
          items: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
          uniqueItems: true,
        },
        subtopics: { type: 'array', items: { $ref: '#/$defs/topic' } },
        resources: { type: 'array', items: { $ref: '#/$defs/resource' } },
      },
      required: ['externalId', 'title', 'resources'],
      additionalProperties: false,
    },
    resource: {
      type: 'object',
      properties: {
        externalId: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
        title: { type: 'string', minLength: 1, maxLength: 300 },
        titleEn: { type: 'string', minLength: 1, maxLength: 300 },
        titleHe: { type: 'string', minLength: 1, maxLength: 300 },
        originalTitle: { type: 'string', minLength: 1, maxLength: 300 },
        aliases: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 140 } },
        descriptionEn: { type: 'string', minLength: 1, maxLength: 2000 },
        descriptionHe: { type: 'string', minLength: 1, maxLength: 2000 },
        weeks: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 52 }, uniqueItems: true },
        objectives: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 300 } },
        recommendedOrder: { type: 'integer', minimum: 0, maximum: 10000 },
        kind: { enum: [...RESOURCE_KINDS] },
        priority: { enum: ['essential', 'recommended', 'optional'] },
        alternativeTo: { type: 'string', pattern: EXTERNAL_ID_PATTERN },
        url: { type: ['string', 'null'], pattern: HTTPS_URL_PATTERN },
        youtubeVideoId: { type: ['string', 'null'], pattern: YOUTUBE_ID_PATTERN },
        durationSeconds: { type: ['integer', 'null'], minimum: 1, maximum: 864000 },
        startSeconds: { type: 'integer', minimum: 0, maximum: 864000 },
        endSeconds: { type: 'integer', minimum: 1, maximum: 864000 },
        lecturer: { type: 'string', minLength: 1, maxLength: 160 },
        channel: { type: 'string', minLength: 1, maxLength: 160 },
        language: { type: 'string', minLength: 1, maxLength: 32 },
        source: { type: 'string', minLength: 1, maxLength: 200 },
        verification: { enum: ['unknown', 'source_checked', 'needs_link'] },
        chapters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              timeSeconds: { type: 'integer', minimum: 0, maximum: 864000 },
              title: { type: 'string', minLength: 1, maxLength: 200 },
              titleEn: { type: 'string', minLength: 1, maxLength: 200 },
              titleHe: { type: 'string', minLength: 1, maxLength: 200 },
            },
            required: ['timeSeconds', 'title'],
            additionalProperties: false,
          },
        },
      },
      required: ['externalId', 'title', 'kind', 'priority'],
      additionalProperties: false,
    },
  },
} as const;

export const MINIMAL_COURSE_EXAMPLE = {
  schemaVersion: '1.1',
  kind: 'studyos-course',
  course: {
    externalId: 'sce-calc-1a',
    code: '0300141',
    title: 'Calculus 1A',
    titleHe: 'חדו״א 1 א',
    modules: [],
  },
} as const;

export const COMPLETE_COURSE_EXAMPLE = {
  schemaVersion: '1.1',
  kind: 'studyos-course',
  course: {
    externalId: 'sce-la',
    code: '2003301',
    title: 'Linear Algebra',
    titleEn: 'Linear Algebra',
    titleHe: 'אלגברה לינארית',
    aliases: ['לינארית', 'LA'],
    credits: 4.5,
    lecturer: 'Prof. Aviv Censor',
    prerequisites: ['High School Mathematics 5 Units'],
    modules: [
      {
        externalId: 'vectors-and-spaces',
        title: 'Vector Spaces',
        titleHe: 'מרחבים וקטוריים',
        weeks: [1, 2],
        topics: [
          {
            externalId: 'span',
            title: 'Linear Combinations and Span',
            titleHe: 'צירופים לינאריים ונפרש',
            aliases: ['נפרש', 'פרישה', 'linear combination'],
            objectives: ['Determine whether a vector lies in the span of a set'],
            resources: [
              {
                externalId: 'span-main',
                title: '26 - Linear combinations and spans',
                kind: 'lecture',
                priority: 'essential',
                lecturer: 'Aviv Censor',
                language: 'he',
                url: 'https://www.youtube.com/watch?v=-mGAxFDIHyg',
                durationSeconds: null,
                verification: 'unknown',
              },
              {
                externalId: 'span-alt-3b1b',
                title: 'Linear combinations, span, and basis vectors',
                kind: 'visualization',
                priority: 'recommended',
                alternativeTo: 'span-main',
                channel: '3Blue1Brown',
                language: 'en',
                url: 'https://www.youtube.com/watch?v=k7RM-ot2NWY',
                durationSeconds: 598,
                verification: 'source_checked',
              },
            ],
          },
          {
            externalId: 'linear-independence',
            title: 'Linear Independence',
            titleHe: 'אי-תלות לינארית',
            aliases: ['בת״ל', 'בת"ל', 'ת״ל', 'linearly independent'],
            prerequisiteTopicIds: ['span'],
            resources: [
              {
                externalId: 'li-main',
                title: '28 - Linear independence',
                kind: 'lecture',
                priority: 'essential',
                lecturer: 'Aviv Censor',
                language: 'he',
                url: 'https://www.youtube.com/watch?v=T1gIx93IbNw',
                durationSeconds: null,
              },
            ],
          },
        ],
      },
    ],
  },
} as const;

export const MODULE_APPEND_EXAMPLE = {
  schemaVersion: '1.1',
  kind: 'studyos-module',
  courseExternalId: 'sce-la',
  module: {
    externalId: 'eigenvalues',
    title: 'Eigenvalues and Diagonalization',
    titleHe: 'ערכים עצמיים ולכסון',
    weeks: [9, 10],
    topics: [
      {
        externalId: 'diagonalization',
        title: 'Diagonalization',
        titleHe: 'לכסון מטריצות',
        aliases: ['ערכים עצמיים', 'ע״ע', 'וקטור עצמי'],
        prerequisiteTopicIds: ['linear-independence'],
        resources: [
          {
            externalId: 'diag-textbook',
            title: 'SCE Course Workbook — Chapter 7: Diagonalization Exercises',
            kind: 'textbook',
            priority: 'essential',
          },
        ],
      },
    ],
  },
} as const;

export interface EducationalIdMapEntry {
  entityKind: 'course' | 'module' | 'topic' | 'assignment';
  externalId: string;
  title: string;
}

/**
 * Generates the complete, ready-to-paste AI formatting prompt directly from the live runtime
 * Schema v1.1 and verified example. Never contains literal placeholder tokens and never
 * includes personal progress, exams, or account metadata.
 */
export function generateAiFormattingPrompt(existingCourseMap?: EducationalIdMapEntry[]): string {
  const compactSchema = JSON.stringify(STUDYOS_SCHEMA_V1_1);
  const compactExample = JSON.stringify(COMPLETE_COURSE_EXAMPLE, null, 2);

  const lines: string[] = [
    'Convert the complete curriculum already researched in this conversation into a StudyOS v1.1 JSON import.',
    '',
    'ZERO-MISTAKE JSON CONTRACT (follow every rule strictly):',
    '1. MANDATORY MARKDOWN CODE BLOCK (FOR COPY BUTTON): Wrap the ENTIRE JSON inside ONE single fenced Markdown code block starting with ```json on its own line and ending with ``` on its own line so Gemini displays the built-in Copy button. Write ZERO intro, apologies, or commentary before or after it. If the curriculum is very large, output a course shell (modules: []) followed by individual studyos-module JSON objects in prerequisite order.',
    '2. Preserve all selected videos, original titles, lecturers, URLs, verified timestamps, syllabus order, Hebrew and English aliases, prerequisites, priorities (essential, recommended, optional), and alternative resources. Do not conduct new research or shorten the list; respect later corrections in the conversation.',
    '3. ASCII-ONLY UNIQUE IDs: Every `externalId` MUST match `^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$` (lowercase English letters, digits, hyphens — NEVER Hebrew, spaces, or bare numbers like "1"). Reuse supplied externalIds exactly when updating; never duplicate an externalId within the same entity type.',
    '4. Leading-zero string codes: Preserve university course codes as strings (e.g. "0300141", "0400011"). Omit `code` if unknown.',
    '5. URLs & YouTube safety: Use `https://` only. NEVER output YouTube playlist URLs (`/playlist?list=...`) — use individual video links or set `"url": null` with `"verification": "needs_link"`. Omit `youtubeVideoId` (StudyOS extracts it automatically from `url` to avoid mismatches). Never contradict `?t=` in a URL with a different `startSeconds`.',
    '6. Nulls & unknown fields: Only `url` and `durationSeconds` may be `null` (when unknown). OMIT any other unknown optional field completely — never write `null`, `""`, or extra keys not in the schema. `durationSeconds` must be an integer >= 1 or `null`.',
    '7. Valid references & chapters: `prerequisiteTopicIds` must reference existing topic `externalId`s with no cycles or self-references. `alternativeTo` must reference a primary resource `externalId` inside the SAME topic (no chaining). `chapters` must have strictly increasing integer `timeSeconds` >= 0.',
    '8. Keep EVERY syllabus topic (even with `"resources": []`). Use array order for syllabus sequence; only add `recommendedOrder` if study order differs. Include NO student progress, exam dates, personal notes, or credentials.',
  ];

  if (existingCourseMap && existingCourseMap.length > 0) {
    lines.push(
      '',
      'Existing Course Educational ID Map (reuse these externalIds for matching items):',
      JSON.stringify(existingCourseMap),
    );
  }

  lines.push(
    '',
    'Authoritative JSON Schema (v1.1):',
    '```json',
    compactSchema,
    '```',
    '',
    'Valid Example Output:',
    '```json',
    compactExample,
    '```',
  );

  return lines.join('\n');
}

export interface SchemaStructureCheckResult {
  valid: boolean;
  errors: string[];
}

const EXT_ID_RE = new RegExp(EXTERNAL_ID_PATTERN);
const YT_ID_RE = new RegExp(YOUTUBE_ID_PATTERN);

/**
 * Runtime structural validator matching Schema v1.1 for validating shipped examples
 * and base payloads. (Full duplicate-key parser, cycle detector, and 3-way diff run in Phase 2.)
 */
export function validateExchangePayloadStructure(payload: unknown): SchemaStructureCheckResult {
  const errors: string[] = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['Root payload must be a JSON object.'] };
  }

  const root = payload as Record<string, unknown>;
  if (root.schemaVersion !== '1.1' && root.schemaVersion !== '1.0') {
    errors.push('schemaVersion must be "1.1" or "1.0".');
  }

  const checkTopic = (topic: unknown, path: string, depth: number) => {
    if (depth > 5) {
      errors.push(`${path}: topic nesting exceeds maximum depth of 5.`);
      return;
    }
    if (!topic || typeof topic !== 'object' || Array.isArray(topic)) {
      errors.push(`${path}: topic must be an object.`);
      return;
    }
    const t = topic as Record<string, unknown>;
    if (typeof t.externalId !== 'string' || !EXT_ID_RE.test(t.externalId)) {
      errors.push(`${path}.externalId: invalid externalId.`);
    }
    if (typeof t.title !== 'string' || t.title.trim().length === 0) {
      errors.push(`${path}.title: non-empty title required.`);
    }
    if (!Array.isArray(t.resources)) {
      errors.push(`${path}.resources: must be an array.`);
    } else {
      t.resources.forEach((res, rIdx) => {
        const rPath = `${path}.resources[${rIdx}]`;
        if (!res || typeof res !== 'object' || Array.isArray(res)) {
          errors.push(`${rPath}: must be an object.`);
          return;
        }
        const r = res as Record<string, unknown>;
        if (typeof r.externalId !== 'string' || !EXT_ID_RE.test(r.externalId)) {
          errors.push(`${rPath}.externalId: invalid externalId.`);
        }
        if (typeof r.title !== 'string' || r.title.trim().length === 0) {
          errors.push(`${rPath}.title: non-empty title required.`);
        }
        if (typeof r.kind !== 'string' || !(RESOURCE_KINDS as readonly string[]).includes(r.kind)) {
          errors.push(`${rPath}.kind: unsupported resource kind.`);
        }
        if (r.priority !== 'essential' && r.priority !== 'recommended' && r.priority !== 'optional') {
          errors.push(`${rPath}.priority: must be essential, recommended, or optional.`);
        }
        if (r.url !== undefined && r.url !== null) {
          if (typeof r.url !== 'string' || !r.url.startsWith('https://')) {
            errors.push(`${rPath}.url: must be null or an https:// URL.`);
          }
        }
        if (r.youtubeVideoId !== undefined && r.youtubeVideoId !== null) {
          if (typeof r.youtubeVideoId !== 'string' || !YT_ID_RE.test(r.youtubeVideoId)) {
            errors.push(`${rPath}.youtubeVideoId: must be an 11-character YouTube ID or null.`);
          }
        }
        if (r.durationSeconds !== undefined && r.durationSeconds !== null) {
          if (
            typeof r.durationSeconds !== 'number' ||
            !Number.isInteger(r.durationSeconds) ||
            r.durationSeconds < 1 ||
            r.durationSeconds > 864000
          ) {
            errors.push(`${rPath}.durationSeconds: must be null or integer 1..864000.`);
          }
        }
      });
    }
    if (Array.isArray(t.subtopics)) {
      t.subtopics.forEach((sub, sIdx) => checkTopic(sub, `${path}.subtopics[${sIdx}]`, depth + 1));
    }
  };

  const checkModule = (mod: unknown, path: string) => {
    if (!mod || typeof mod !== 'object' || Array.isArray(mod)) {
      errors.push(`${path}: module must be an object.`);
      return;
    }
    const m = mod as Record<string, unknown>;
    if (typeof m.externalId !== 'string' || !EXT_ID_RE.test(m.externalId)) {
      errors.push(`${path}.externalId: invalid externalId.`);
    }
    if (typeof m.title !== 'string' || m.title.trim().length === 0) {
      errors.push(`${path}.title: non-empty title required.`);
    }
    if (!Array.isArray(m.topics)) {
      errors.push(`${path}.topics: must be an array.`);
    } else {
      m.topics.forEach((t, tIdx) => checkTopic(t, `${path}.topics[${tIdx}]`, 1));
    }
  };

  if (root.kind === 'studyos-course') {
    const course = root.course;
    if (!course || typeof course !== 'object' || Array.isArray(course)) {
      errors.push('course must be an object.');
    } else {
      const c = course as Record<string, unknown>;
      if (typeof c.externalId !== 'string' || !EXT_ID_RE.test(c.externalId)) {
        errors.push('course.externalId: invalid externalId.');
      }
      if (typeof c.title !== 'string' || c.title.trim().length === 0) {
        errors.push('course.title: non-empty title required.');
      }
      if (c.code !== undefined && (typeof c.code !== 'string' || c.code.trim().length === 0)) {
        errors.push('course.code: must be a non-empty string.');
      }
      if (!Array.isArray(c.modules)) {
        errors.push('course.modules: must be an array.');
      } else {
        c.modules.forEach((m, idx) => checkModule(m, `course.modules[${idx}]`));
      }
    }
  } else if (root.kind === 'studyos-module') {
    if (typeof root.courseExternalId !== 'string' || !EXT_ID_RE.test(root.courseExternalId)) {
      errors.push('courseExternalId: invalid externalId.');
    }
    checkModule(root.module, 'module');
  } else {
    errors.push('kind must be "studyos-course" or "studyos-module".');
  }

  return { valid: errors.length === 0, errors };
}
