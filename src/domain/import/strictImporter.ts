import type {
  CourseInstance,
  ImportMapping,
  ModuleRecord,
  ResourceAssignment,
  ResourceKind,
  ResourcePriority,
  TopicRecord,
  VerificationStatus,
  VideoAsset,
  VideoChapter,
} from '../types';
import { RESOURCE_KINDS } from '../types';
import {
  broadcastTabEvent,
  createId,
  db,
  ensureInitialized,
  type StudyOSDatabase,
} from '../../storage/db';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MiB educational import limit
const MAX_ASSIGNMENTS = 2000;
const MAX_TOPICS = 1000;
const MAX_MODULES = 200;
const MAX_TOPIC_DEPTH = 5;
const EXT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts a single raw JSON object or a single fenced ```json ... ``` block.
 * Rejects trailing prose, multiple blocks, or truncated content.
 */
export function extractSingleJsonPayload(rawInput: string): {
  ok: true;
  jsonText: string;
} | {
  ok: false;
  error: string;
} {
  const cleaned = rawInput.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Input is empty. Paste a StudyOS JSON object or upload a .json file.' };
  }
  const bytes = new TextEncoder().encode(cleaned).byteLength;
  if (bytes > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: 'Input exceeds the 5 MiB course import limit. Split large courses into a course shell plus module files.',
    };
  }

  // Extract a single fenced ```json ... ``` block even if an AI wrapped polite intro/outro text around it
  const fenceMatches = [...cleaned.matchAll(/```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/gi)];
  if (fenceMatches.length > 1) {
    return {
      ok: false,
      error: 'Multiple fenced blocks detected. Paste one single JSON object.',
    };
  }
  if (fenceMatches.length === 1) {
    const inner = (fenceMatches[0]?.[1] ?? '').trim();
    if (!inner.startsWith('{') || !inner.endsWith('}')) {
      return {
        ok: false,
        error: 'Fenced block must contain one complete JSON object starting with "{" and ending with "}".',
      };
    }
    return { ok: true, jsonText: inner };
  }

  if (cleaned.startsWith('```')) {
    return {
      ok: false,
      error: 'Incomplete or malformed fenced code block. Paste one complete JSON object with no extra prose.',
    };
  }

  if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) {
    return {
      ok: false,
      error: 'Input must be a single JSON object (starting with "{" and ending with "}") or one fenced ```json block with no extra commentary.',
    };
  }
  return { ok: true, jsonText: cleaned };
}

/**
 * L5: Single-pass lexical duplicate-key detector run BEFORE JSON.parse so escaped duplicate keys
 * (e.g. "title" and "\u0074itle") cannot silently collapse.
 */
export function findDuplicateJsonKeys(jsonText: string): string | null {
  let i = 0;
  const len = jsonText.length;

  const skipWs = () => {
    while (i < len && (jsonText[i] === ' ' || jsonText[i] === '\t' || jsonText[i] === '\n' || jsonText[i] === '\r')) {
      i += 1;
    }
  };

  const readString = (): string | null => {
    if (jsonText[i] !== '"') return null;
    const start = i;
    i += 1;
    while (i < len) {
      const ch = jsonText[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        i += 1;
        try {
          return JSON.parse(jsonText.slice(start, i)) as string;
        } catch {
          return null;
        }
      }
      i += 1;
    }
    return null;
  };

  const parseValue = (depth: number): string | null => {
    if (depth > 32) return 'JSON nesting exceeds the maximum depth of 32.';
    skipWs();
    const ch = jsonText[i];
    if (ch === '{') {
      i += 1;
      skipWs();
      const seen = new Set<string>();
      if (jsonText[i] === '}') {
        i += 1;
        return null;
      }
      while (i < len) {
        skipWs();
        const key = readString();
        if (key === null) return null; // Let JSON.parse report exact syntax error
        if (seen.has(key)) {
          return `Duplicate JSON object key "${key}" detected.`;
        }
        seen.add(key);
        skipWs();
        if (jsonText[i] !== ':') return null;
        i += 1;
        const nestedErr = parseValue(depth + 1);
        if (nestedErr) return nestedErr;
        skipWs();
        if (jsonText[i] === ',') {
          i += 1;
          continue;
        }
        if (jsonText[i] === '}') {
          i += 1;
          return null;
        }
        return null;
      }
    } else if (ch === '[') {
      i += 1;
      skipWs();
      if (jsonText[i] === ']') {
        i += 1;
        return null;
      }
      while (i < len) {
        const nestedErr = parseValue(depth + 1);
        if (nestedErr) return nestedErr;
        skipWs();
        if (jsonText[i] === ',') {
          i += 1;
          continue;
        }
        if (jsonText[i] === ']') {
          i += 1;
          return null;
        }
        return null;
      }
    } else if (ch === '"') {
      readString();
    } else {
      while (
        i < len &&
        jsonText[i] !== ',' &&
        jsonText[i] !== '}' &&
        jsonText[i] !== ']' &&
        jsonText[i] !== ' ' &&
        jsonText[i] !== '\n' &&
        jsonText[i] !== '\r' &&
        jsonText[i] !== '\t'
      ) {
        i += 1;
      }
    }
    return null;
  };

  return parseValue(0);
}

export interface NormalizedUrlInfo {
  url: string | null;
  youtubeVideoId: string | null;
  launchOffsetSeconds: number | null;
  error?: string;
}

function parseYouTubeOffset(raw: string | null): number | null {
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(raw);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    return (Number(hms[1] ?? 0) * 3600) + (Number(hms[2] ?? 0) * 60) + Number(hms[3] ?? 0);
  }
  return null;
}

export function normalizeResourceUrl(
  rawUrl: string | null | undefined,
  rawVideoId: string | null | undefined,
  kind: ResourceKind,
): NormalizedUrlInfo {
  const isNonVideoKind = kind === 'website' || kind === 'pdf' || kind === 'textbook';
  if (isNonVideoKind && rawVideoId) {
    return {
      url: null,
      youtubeVideoId: null,
      launchOffsetSeconds: null,
      error: `Non-video resource kind "${kind}" cannot carry a youtubeVideoId.`,
    };
  }

  let extractedVideoId: string | null = null;
  let normalizedUrl: string | null = null;
  let launchOffsetSeconds: number | null = null;

  if (rawUrl !== undefined && rawUrl !== null) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { url: null, youtubeVideoId: null, launchOffsetSeconds: null, error: 'Malformed URL.' };
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return {
        url: null,
        youtubeVideoId: null,
        launchOffsetSeconds: null,
        error: 'Only valid https:// URLs are permitted.',
      };
    }

    const host = parsed.hostname.toLowerCase();
    const isYoutubeHost =
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtu.be' ||
      host === 'www.youtube-nocookie.com';

    if (isYoutubeHost) {
      if (host === 'youtu.be') {
        const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
        if (YT_ID_RE.test(seg)) extractedVideoId = seg;
      } else if (parsed.pathname === '/watch') {
        const vParams = parsed.searchParams.getAll('v');
        if (vParams.length > 1 && new Set(vParams).size > 1) {
          return {
            url: null,
            youtubeVideoId: null,
            launchOffsetSeconds: null,
            error: 'Ambiguous duplicate YouTube v= parameters in URL.',
          };
        }
        const v = vParams[0] ?? '';
        if (YT_ID_RE.test(v)) extractedVideoId = v;
      } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
        const seg = parsed.pathname.split('/').filter(Boolean)[1] ?? '';
        if (YT_ID_RE.test(seg)) extractedVideoId = seg;
      } else if (parsed.pathname === '/playlist') {
        return {
          url: null,
          youtubeVideoId: null,
          launchOffsetSeconds: null,
          error: 'Playlist-only YouTube URLs cannot supply individual videos offline. Export individual video URLs.',
        };
      }
      launchOffsetSeconds = parseYouTubeOffset(parsed.searchParams.get('t') ?? parsed.searchParams.get('start'));
    }

    normalizedUrl = parsed.toString();
  }

  if (rawVideoId !== undefined && rawVideoId !== null) {
    if (!YT_ID_RE.test(rawVideoId)) {
      return {
        url: null,
        youtubeVideoId: null,
        launchOffsetSeconds: null,
        error: 'youtubeVideoId must be an 11-character YouTube ID.',
      };
    }
    if (extractedVideoId && extractedVideoId !== rawVideoId) {
      return {
        url: null,
        youtubeVideoId: null,
        launchOffsetSeconds: null,
        error: 'URL video ID does not match youtubeVideoId.',
      };
    }
    extractedVideoId = rawVideoId;
    if (!normalizedUrl) {
      normalizedUrl = `https://www.youtube.com/watch?v=${rawVideoId}`;
    }
  }

  return {
    url: normalizedUrl,
    youtubeVideoId: extractedVideoId,
    launchOffsetSeconds,
  };
}

export interface ParsedCourseImportPreview {
  valid: boolean;
  kind: 'studyos-course' | 'studyos-module' | null;
  errors: Array<{ path: string; message: string }>;
  warnings: string[];
  summary: {
    courseTitle: string;
    courseCode: string | null;
    courseExternalId: string;
    moduleCount: number;
    topicCount: number;
    assignmentCount: number;
    essentialCount: number;
    recommendedCount: number;
    optionalCount: number;
    validUrlCount: number;
    needsLinkCount: number;
    unknownDurationCount: number;
    knownDurationSeconds: number;
    uniqueVideoCount: number;
  } | null;
  normalizedPayload: NormalizedImportPayload | null;
}

interface NormalizedResourceInput {
  externalId: string;
  title: string;
  titleEn?: string;
  titleHe?: string;
  originalTitle?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  weeks: number[];
  objectives: string[];
  kind: ResourceKind;
  priority: ResourcePriority;
  alternativeToExternalId: string | null;
  url: string | null;
  youtubeVideoId: string | null;
  durationSeconds: number | null;
  startSeconds: number | null;
  endSeconds: number | null;
  launchOffsetSeconds: number | null;
  lecturer?: string;
  channel?: string;
  language?: string;
  source?: string;
  verification: VerificationStatus;
  chapters: VideoChapter[];
  recommendedOrder?: number;
}

interface NormalizedTopicInput {
  externalId: string;
  parentExternalId: string | null;
  title: string;
  titleEn?: string;
  titleHe?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  weeks: number[];
  objectives: string[];
  prerequisiteTopicExternalIds: string[];
  recommendedOrder?: number;
  resources: NormalizedResourceInput[];
}

interface NormalizedModuleInput {
  externalId: string;
  title: string;
  titleEn?: string;
  titleHe?: string;
  aliases: string[];
  descriptionEn?: string;
  descriptionHe?: string;
  weeks: number[];
  objectives: string[];
  recommendedOrder?: number;
  topics: NormalizedTopicInput[];
}

export interface NormalizedImportPayload {
  kind: 'studyos-course' | 'studyos-module';
  courseExternalId: string;
  course?: {
    externalId: string;
    code: string | null;
    title: string;
    titleEn?: string;
    titleHe?: string;
    aliases: string[];
    descriptionEn?: string;
    descriptionHe?: string;
    lecturer?: string;
    credits?: number;
    moodleUrl: string | null;
    links: Array<{ title: string; url: string | null }>;
    prerequisites: string[];
  };
  modules: NormalizedModuleInput[];
}

/**
 * Full semantic parser & validator for StudyOS v1.1 (and v1.0 compat) JSON imports.
 * Checks duplicate keys, strict bounds, URL safety, unique IDs per entity kind,
 * same-topic non-chained alternatives, and cycle-free topic prerequisites.
 */
export function parseAndValidateCourseJson(rawInput: string): ParsedCourseImportPreview {
  const emptyFail = (path: string, message: string): ParsedCourseImportPreview => ({
    valid: false,
    kind: null,
    errors: [{ path, message }],
    warnings: [],
    summary: null,
    normalizedPayload: null,
  });

  const extracted = extractSingleJsonPayload(rawInput);
  if (!extracted.ok) return emptyFail('$', extracted.error);

  const dupErr = findDuplicateJsonKeys(extracted.jsonText);
  if (dupErr) return emptyFail('$', dupErr);

  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted.jsonText);
  } catch (err) {
    return emptyFail(
      '$',
      `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse JSON.'}`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyFail('$', 'Root value must be a JSON object.');
  }

  const root = parsed as Record<string, unknown>;
  const errors: Array<{ path: string; message: string }> = [];
  const warnings: string[] = [];
  const addErr = (path: string, message: string) => {
    if (errors.length < 100) errors.push({ path, message });
  };

  if (root.schemaVersion !== '1.1' && root.schemaVersion !== '1.0') {
    addErr('schemaVersion', 'Unsupported schemaVersion. Expected "1.1" or "1.0".');
  }
  const kind = root.kind;
  if (kind !== 'studyos-course' && kind !== 'studyos-module') {
    addErr('kind', 'kind must be "studyos-course" or "studyos-module".');
    return { valid: false, kind: null, errors, warnings, summary: null, normalizedPayload: null };
  }

  const seenModuleIds = new Set<string>();
  const seenTopicIds = new Set<string>();
  const seenAssignmentIds = new Set<string>();
  const uniqueVideoIds = new Set<string>();

  let totalTopics = 0;
  let totalAssignments = 0;
  let essentialCount = 0;
  let recommendedCount = 0;
  let optionalCount = 0;
  let validUrlCount = 0;
  let needsLinkCount = 0;
  let unknownDurationCount = 0;
  let knownDurationSeconds = 0;

  const strOpt = (val: unknown): string | undefined =>
    typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;

  const strArray = (val: unknown, path: string): string[] => {
    if (val === undefined || val === null) return [];
    if (!Array.isArray(val)) {
      addErr(path, 'Expected an array of strings.');
      return [];
    }
    const out: string[] = [];
    val.forEach((item, idx) => {
      if (typeof item !== 'string') {
        addErr(`${path}[${idx}]`, 'Expected a non-empty string.');
      } else if (item.trim().length > 0) {
        out.push(item.trim());
      }
    });
    return out;
  };

  const intArray = (val: unknown, path: string): number[] => {
    if (val === undefined || val === null) return [];
    if (!Array.isArray(val)) {
      addErr(path, 'Expected an array of integers.');
      return [];
    }
    const seen = new Set<number>();
    val.forEach((item, idx) => {
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > 52) {
        addErr(`${path}[${idx}]`, 'Week number must be an integer between 1 and 52.');
      } else if (seen.has(item)) {
        addErr(`${path}[${idx}]`, `Duplicate week number ${item}.`);
      } else {
        seen.add(item);
      }
    });
    return [...seen];
  };

  const parseModule = (rawMod: unknown, path: string): NormalizedModuleInput | null => {
    if (!rawMod || typeof rawMod !== 'object' || Array.isArray(rawMod)) {
      addErr(path, 'Module must be an object.');
      return null;
    }
    const m = rawMod as Record<string, unknown>;
    const extId = typeof m.externalId === 'string' ? m.externalId : '';
    if (!EXT_ID_RE.test(extId)) addErr(`${path}.externalId`, 'Invalid or missing module externalId.');
    else if (seenModuleIds.has(extId)) addErr(`${path}.externalId`, `Duplicate module externalId "${extId}".`);
    else seenModuleIds.add(extId);

    const title = strOpt(m.title) ?? (root.schemaVersion === '1.0' ? strOpt(m.titleHe) ?? strOpt(m.titleEn) : undefined);
    if (!title) addErr(`${path}.title`, 'Module title must be non-empty.');

    if (!Array.isArray(m.topics)) {
      addErr(`${path}.topics`, 'Module topics must be an array.');
      return null;
    }

    const flatTopics: NormalizedTopicInput[] = [];

    const walkTopic = (rawTopic: unknown, tPath: string, parentExtId: string | null, depth: number) => {
      if (depth > MAX_TOPIC_DEPTH) {
        addErr(tPath, `Topic nesting exceeds maximum depth of ${MAX_TOPIC_DEPTH}.`);
        return;
      }
      if (!rawTopic || typeof rawTopic !== 'object' || Array.isArray(rawTopic)) {
        addErr(tPath, 'Topic must be an object.');
        return;
      }
      totalTopics += 1;
      if (totalTopics > MAX_TOPICS) {
        addErr(tPath, `Course exceeds maximum of ${MAX_TOPICS} topics.`);
        return;
      }

      const t = rawTopic as Record<string, unknown>;
      const tExtId = typeof t.externalId === 'string' ? t.externalId : '';
      if (!EXT_ID_RE.test(tExtId)) addErr(`${tPath}.externalId`, 'Invalid or missing topic externalId.');
      else if (seenTopicIds.has(tExtId)) addErr(`${tPath}.externalId`, `Duplicate topic externalId "${tExtId}".`);
      else seenTopicIds.add(tExtId);

      const tTitle = strOpt(t.title) ?? (root.schemaVersion === '1.0' ? strOpt(t.titleHe) ?? strOpt(t.titleEn) : undefined);
      if (!tTitle) addErr(`${tPath}.title`, 'Topic title must be non-empty.');

      const prereqs = strArray(t.prerequisiteTopicIds, `${tPath}.prerequisiteTopicIds`);
      for (const pid of prereqs) {
        if (pid === tExtId) {
          addErr(`${tPath}.prerequisiteTopicIds`, `Topic "${tExtId}" cannot depend on itself.`);
        }
      }

      if (!Array.isArray(t.resources)) {
        addErr(`${tPath}.resources`, 'Topic resources must be an array.');
        return;
      }

      const topicResources: NormalizedResourceInput[] = [];
      const topicResourceMap = new Map<string, NormalizedResourceInput>();

      t.resources.forEach((rawRes, rIdx) => {
        const rPath = `${tPath}.resources[${rIdx}]`;
        if (!rawRes || typeof rawRes !== 'object' || Array.isArray(rawRes)) {
          addErr(rPath, 'Resource must be an object.');
          return;
        }
        totalAssignments += 1;
        if (totalAssignments > MAX_ASSIGNMENTS) {
          addErr(rPath, `Import exceeds maximum of ${MAX_ASSIGNMENTS} resources.`);
          return;
        }

        const r = rawRes as Record<string, unknown>;
        const rExtId = typeof r.externalId === 'string' ? r.externalId : '';
        if (!EXT_ID_RE.test(rExtId)) addErr(`${rPath}.externalId`, 'Invalid or missing resource externalId.');
        else if (seenAssignmentIds.has(rExtId)) addErr(`${rPath}.externalId`, `Duplicate assignment externalId "${rExtId}".`);
        else seenAssignmentIds.add(rExtId);

        const rTitle = strOpt(r.title);
        if (!rTitle) addErr(`${rPath}.title`, 'Resource title must be non-empty.');

        const rKind = r.kind as ResourceKind;
        if (typeof rKind !== 'string' || !(RESOURCE_KINDS as readonly string[]).includes(rKind)) {
          addErr(`${rPath}.kind`, 'Unsupported resource kind.');
          return;
        }

        const rPriority = r.priority as ResourcePriority;
        if (rPriority !== 'essential' && rPriority !== 'recommended' && rPriority !== 'optional') {
          addErr(`${rPath}.priority`, 'Priority must be essential, recommended, or optional.');
          return;
        }

        const altTo = typeof r.alternativeTo === 'string' ? r.alternativeTo : null;
        if (altTo !== null && !EXT_ID_RE.test(altTo)) {
          addErr(`${rPath}.alternativeTo`, 'Invalid alternativeTo externalId.');
        }
        if (altTo === rExtId) {
          addErr(`${rPath}.alternativeTo`, 'Resource cannot be an alternative to itself.');
        }
        if (r.isPrimary === true && altTo !== null) {
          addErr(`${rPath}.isPrimary`, 'Conflicting isPrimary: true with alternativeTo.');
        }
        if (r.isPrimary === false && altTo === null) {
          addErr(`${rPath}.isPrimary`, 'isPrimary: false requires alternativeTo pointing to a primary assignment in the same topic.');
        }

        const urlNorm = normalizeResourceUrl(
          r.url as string | null | undefined,
          r.youtubeVideoId as string | null | undefined,
          rKind,
        );
        if (urlNorm.error) {
          addErr(`${rPath}.url`, urlNorm.error);
        }

        const dur =
          r.durationSeconds === undefined || r.durationSeconds === null
            ? null
            : typeof r.durationSeconds === 'number' &&
                Number.isInteger(r.durationSeconds) &&
                r.durationSeconds >= 1 &&
                r.durationSeconds <= 864000
              ? r.durationSeconds
              : (addErr(`${rPath}.durationSeconds`, 'durationSeconds must be null or integer 1..864000.'), null);

        const startSec =
          r.startSeconds === undefined || r.startSeconds === null
            ? null
            : typeof r.startSeconds === 'number' &&
                Number.isInteger(r.startSeconds) &&
                r.startSeconds >= 0 &&
                r.startSeconds <= 864000
              ? r.startSeconds
              : (addErr(`${rPath}.startSeconds`, 'startSeconds must be integer 0..864000.'), null);

        const endSec =
          r.endSeconds === undefined || r.endSeconds === null
            ? null
            : typeof r.endSeconds === 'number' &&
                Number.isInteger(r.endSeconds) &&
                r.endSeconds >= 1 &&
                r.endSeconds <= 864000
              ? r.endSeconds
              : (addErr(`${rPath}.endSeconds`, 'endSeconds must be integer 1..864000.'), null);

        if (startSec !== null && endSec !== null && startSec >= endSec) {
          addErr(`${rPath}.endSeconds`, 'endSeconds must be strictly greater than startSeconds.');
        }
        if (dur !== null && endSec !== null && endSec > dur) {
          addErr(`${rPath}.endSeconds`, 'endSeconds cannot exceed durationSeconds.');
        }
        if (
          urlNorm.launchOffsetSeconds !== null &&
          startSec !== null &&
          urlNorm.launchOffsetSeconds !== startSec
        ) {
          addErr(
            `${rPath}.startSeconds`,
            `URL timestamp (${urlNorm.launchOffsetSeconds}s) conflicts with explicit startSeconds (${startSec}s).`,
          );
        }

        const chapters: VideoChapter[] = [];
        if (Array.isArray(r.chapters)) {
          let prevTime = -1;
          r.chapters.forEach((ch, cIdx) => {
            if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
              addErr(`${rPath}.chapters[${cIdx}]`, 'Chapter must be an object.');
              return;
            }
            const cObj = ch as Record<string, unknown>;
            const cTime = cObj.timeSeconds;
            const cTitle = strOpt(cObj.title);
            if (typeof cTime !== 'number' || !Number.isInteger(cTime) || cTime < 0 || cTime > 864000) {
              addErr(`${rPath}.chapters[${cIdx}].timeSeconds`, 'Invalid chapter timeSeconds.');
            } else if (cTime <= prevTime) {
              addErr(`${rPath}.chapters[${cIdx}].timeSeconds`, 'Chapters must be strictly increasing with unique timestamps.');
            } else if (dur !== null && cTime >= dur) {
              addErr(`${rPath}.chapters[${cIdx}].timeSeconds`, 'Chapter timeSeconds must be less than durationSeconds.');
            } else if (!cTitle) {
              addErr(`${rPath}.chapters[${cIdx}].title`, 'Chapter title is required.');
            } else {
              prevTime = cTime;
              chapters.push({
                timeSeconds: cTime,
                title: cTitle,
                titleEn: strOpt(cObj.titleEn),
                titleHe: strOpt(cObj.titleHe),
              });
            }
          });
        }

        const isVideoKind = rKind !== 'website' && rKind !== 'pdf' && rKind !== 'textbook';
        const effectiveVerification: VerificationStatus =
          !urlNorm.url && isVideoKind
            ? 'needs_link'
            : r.verification === 'source_checked' || r.verification === 'needs_link'
              ? r.verification
              : 'unknown';

        if (rPriority === 'essential') essentialCount += 1;
        else if (rPriority === 'recommended') recommendedCount += 1;
        else optionalCount += 1;

        if (urlNorm.url) validUrlCount += 1;
        else if (isVideoKind) {
          needsLinkCount += 1;
          warnings.push(`"${rTitle ?? rExtId}" is missing a video URL (will be flagged as Needs link).`);
        }

        if (urlNorm.youtubeVideoId) uniqueVideoIds.add(urlNorm.youtubeVideoId);

        const segLen =
          startSec !== null && endSec !== null ? endSec - startSec : dur;
        if (segLen !== null) knownDurationSeconds += segLen;
        else if (isVideoKind) unknownDurationCount += 1;

        const normRes: NormalizedResourceInput = {
          externalId: rExtId,
          title: rTitle ?? rExtId,
          titleEn: strOpt(r.titleEn),
          titleHe: strOpt(r.titleHe),
          originalTitle: strOpt(r.originalTitle),
          aliases: strArray(r.aliases, `${rPath}.aliases`),
          descriptionEn: strOpt(r.descriptionEn),
          descriptionHe: strOpt(r.descriptionHe),
          weeks: intArray(r.weeks, `${rPath}.weeks`),
          objectives: strArray(r.objectives, `${rPath}.objectives`),
          kind: rKind,
          priority: rPriority,
          alternativeToExternalId: altTo,
          url: urlNorm.url,
          youtubeVideoId: urlNorm.youtubeVideoId,
          durationSeconds: dur,
          startSeconds: startSec,
          endSeconds: endSec,
          launchOffsetSeconds: urlNorm.launchOffsetSeconds,
          lecturer: strOpt(r.lecturer),
          channel: strOpt(r.channel),
          language: strOpt(r.language),
          source: strOpt(r.source),
          verification: effectiveVerification,
          chapters,
          recommendedOrder:
            typeof r.recommendedOrder === 'number' && Number.isInteger(r.recommendedOrder)
              ? r.recommendedOrder
              : undefined,
        };
        topicResources.push(normRes);
        topicResourceMap.set(rExtId, normRes);
      });

      // Validate same-topic non-chained alternatives
      for (const res of topicResources) {
        if (res.alternativeToExternalId) {
          const target = topicResourceMap.get(res.alternativeToExternalId);
          if (!target) {
            addErr(
              `${tPath}.resources(${res.externalId}).alternativeTo`,
              `Alternative target "${res.alternativeToExternalId}" does not exist in the same topic.`,
            );
          } else if (target.alternativeToExternalId !== null) {
            addErr(
              `${tPath}.resources(${res.externalId}).alternativeTo`,
              `Chained alternatives are not allowed ("${target.externalId}" is itself an alternative).`,
            );
          }
        }
      }

      flatTopics.push({
        externalId: tExtId,
        parentExternalId: parentExtId,
        title: tTitle ?? tExtId,
        titleEn: strOpt(t.titleEn),
        titleHe: strOpt(t.titleHe),
        aliases: strArray(t.aliases, `${tPath}.aliases`),
        descriptionEn: strOpt(t.descriptionEn),
        descriptionHe: strOpt(t.descriptionHe),
        weeks: intArray(t.weeks, `${tPath}.weeks`),
        objectives: strArray(t.objectives, `${tPath}.objectives`),
        prerequisiteTopicExternalIds: prereqs,
        recommendedOrder:
          typeof t.recommendedOrder === 'number' && Number.isInteger(t.recommendedOrder)
            ? t.recommendedOrder
            : undefined,
        resources: topicResources,
      });

      if (Array.isArray(t.subtopics)) {
        t.subtopics.forEach((sub, sIdx) =>
          walkTopic(sub, `${tPath}.subtopics[${sIdx}]`, tExtId, depth + 1),
        );
      }
    };

    m.topics.forEach((rawTopic, tIdx) => walkTopic(rawTopic, `${path}.topics[${tIdx}]`, null, 1));

    return {
      externalId: extId,
      title: title ?? extId,
      titleEn: strOpt(m.titleEn),
      titleHe: strOpt(m.titleHe),
      aliases: strArray(m.aliases, `${path}.aliases`),
      descriptionEn: strOpt(m.descriptionEn),
      descriptionHe: strOpt(m.descriptionHe),
      weeks: intArray(m.weeks, `${path}.weeks`),
      objectives: strArray(m.objectives, `${path}.objectives`),
      recommendedOrder:
        typeof m.recommendedOrder === 'number' && Number.isInteger(m.recommendedOrder)
          ? m.recommendedOrder
          : undefined,
      topics: flatTopics,
    };
  };

  let normalizedPayload: NormalizedImportPayload | null = null;
  let courseTitle = '';
  let courseCode: string | null = null;
  let courseExternalId = '';

  if (kind === 'studyos-course') {
    const rawCourse = root.course;
    if (!rawCourse || typeof rawCourse !== 'object' || Array.isArray(rawCourse)) {
      addErr('course', 'course must be an object.');
    } else {
      const c = rawCourse as Record<string, unknown>;
      courseExternalId = typeof c.externalId === 'string' ? c.externalId : '';
      if (!EXT_ID_RE.test(courseExternalId)) {
        addErr('course.externalId', 'Invalid or missing course.externalId.');
      }
      courseTitle =
        strOpt(c.title) ??
        (root.schemaVersion === '1.0' ? strOpt(c.titleHe) ?? strOpt(c.titleEn) : undefined) ??
        '';
      if (!courseTitle) addErr('course.title', 'Course title must be non-empty.');

      if (c.code !== undefined && c.code !== null) {
        if (typeof c.code !== 'string') {
          addErr('course.code', 'Course code must be a string preserving leading zeros.');
        } else if (c.code.trim().length > 0) {
          courseCode = c.code.trim();
        }
      }

      if (!Array.isArray(c.modules)) {
        addErr('course.modules', 'course.modules must be an array.');
      } else if (c.modules.length > MAX_MODULES) {
        addErr('course.modules', `Course exceeds maximum of ${MAX_MODULES} modules.`);
      } else {
        const modules: NormalizedModuleInput[] = [];
        c.modules.forEach((rawMod, idx) => {
          const parsedMod = parseModule(rawMod, `course.modules[${idx}]`);
          if (parsedMod) modules.push(parsedMod);
        });

        // Validate prerequisite targets & cycles across entire course
        const prereqGraph = new Map<string, string[]>();
        for (const mod of modules) {
          for (const topic of mod.topics) {
            prereqGraph.set(topic.externalId, topic.prerequisiteTopicExternalIds);
          }
        }
        for (const [tId, deps] of prereqGraph.entries()) {
          for (const dep of deps) {
            if (!prereqGraph.has(dep)) {
              addErr(
                `topic(${tId}).prerequisiteTopicIds`,
                `Prerequisite topic "${dep}" does not exist in this course.`,
              );
            }
          }
        }
        // DFS cycle check
        const state = new Map<string, 'visiting' | 'visited'>();
        const detectCycle = (node: string, stack: string[]) => {
          state.set(node, 'visiting');
          for (const dep of prereqGraph.get(node) ?? []) {
            if (!prereqGraph.has(dep)) continue;
            if (state.get(dep) === 'visiting') {
              const cycleStart = stack.indexOf(dep);
              const cyclePath = [...stack.slice(cycleStart), dep].join(' -> ');
              addErr(`topic(${node}).prerequisiteTopicIds`, `Prerequisite cycle detected: ${cyclePath}`);
              return;
            }
            if (!state.has(dep)) detectCycle(dep, [...stack, dep]);
          }
          state.set(node, 'visited');
        };
        for (const node of prereqGraph.keys()) {
          if (!state.has(node)) detectCycle(node, [node]);
        }

        let safeMoodle: string | null = null;
        if (typeof c.moodleUrl === 'string') {
          try {
            const u = new URL(c.moodleUrl);
            if (u.protocol !== 'https:') addErr('course.moodleUrl', 'moodleUrl must use https://.');
            else safeMoodle = u.toString();
          } catch {
            addErr('course.moodleUrl', 'moodleUrl is malformed.');
          }
        }

        normalizedPayload = {
          kind: 'studyos-course',
          courseExternalId,
          course: {
            externalId: courseExternalId,
            code: courseCode,
            title: courseTitle,
            titleEn: strOpt(c.titleEn),
            titleHe: strOpt(c.titleHe),
            aliases: strArray(c.aliases, 'course.aliases'),
            descriptionEn: strOpt(c.descriptionEn),
            descriptionHe: strOpt(c.descriptionHe),
            lecturer: strOpt(c.lecturer),
            credits:
              typeof c.credits === 'number' && Number.isFinite(c.credits) && c.credits >= 0
                ? c.credits
                : undefined,
            moodleUrl: safeMoodle,
            links: [],
            prerequisites: strArray(c.prerequisites, 'course.prerequisites'),
          },
          modules,
        };
      }
    }
  } else {
    courseExternalId = typeof root.courseExternalId === 'string' ? root.courseExternalId : '';
    if (!EXT_ID_RE.test(courseExternalId)) {
      addErr('courseExternalId', 'Invalid or missing courseExternalId.');
    }
    const parsedMod = parseModule(root.module, 'module');
    if (parsedMod) {
      courseTitle = parsedMod.title;
      normalizedPayload = {
        kind: 'studyos-module',
        courseExternalId,
        modules: [parsedMod],
      };
    }
  }

  return {
    valid: errors.length === 0 && normalizedPayload !== null,
    kind,
    errors,
    warnings,
    summary: normalizedPayload
      ? {
          courseTitle,
          courseCode,
          courseExternalId,
          moduleCount: normalizedPayload.modules.length,
          topicCount: totalTopics,
          assignmentCount: totalAssignments,
          essentialCount,
          recommendedCount,
          optionalCount,
          validUrlCount,
          needsLinkCount,
          unknownDurationCount,
          knownDurationSeconds,
          uniqueVideoCount: uniqueVideoIds.size,
        }
      : null,
    normalizedPayload: errors.length === 0 ? normalizedPayload : null,
  };
}

/**
 * Generates a value-free correction request containing ONLY schema version and validation paths (L5).
 */
export function buildValueFreeCorrectionRequest(
  errors: ReadonlyArray<{ path: string; message: string }>,
): string {
  const lines = [
    'Fix ONLY the following StudyOS v1.1 JSON validation errors and return the complete, corrected JSON wrapped inside ONE single fenced Markdown code block (```json on its own line ... ``` on its own line) so Gemini displays the one-click Copy button, with ZERO text before or after the block:',
    '',
    'Errors to fix:',
    ...errors.slice(0, 30).map((e, i) => `${i + 1}. Path \`${e.path}\`: ${e.message}`),
    '',
    'Hard constraints while fixing:',
    '- Wrap the entire output in ONE ```json ... ``` Markdown code block (never unformatted raw text, never multiple code blocks).',
    '- Keep all existing valid modules, topics, bilingual titles, and verified URLs intact — do not truncate.',
    '- Every `externalId` must be ASCII-only (`a-z`, `0-9`, `-`, `_`, `.`) and unique.',
    '- Never use YouTube `/playlist` URLs; use individual video URLs or `"url": null, "verification": "needs_link"`.',
    '- Omit `youtubeVideoId` and any unknown optional fields rather than writing `null` or empty strings.',
  ];
  return lines.join('\n');
}

/**
 * Atomically commits a validated StudyOS course JSON import into Dexie in a single rw transaction.
 */
export async function commitValidatedCourseImport(
  payload: NormalizedImportPayload,
  options: { semesterId: string; sourceMethod: 'json_paste' | 'json_file' },
  database: StudyOSDatabase = db,
): Promise<{ course: CourseInstance; moduleCount: number; topicCount: number; assignmentCount: number }> {
  if (payload.kind !== 'studyos-course' || !payload.course) {
    throw new Error('Select a full studyos-course payload when creating a new course.');
  }
  await ensureInitialized(database);
  const cData = payload.course;
  const now = new Date().toISOString();

  const result = await database.transaction(
    'rw',
    [
      database.meta,
      database.semesters,
      database.courses,
      database.modules,
      database.topics,
      database.assignments,
      database.videoAssets,
      database.importMappings,
      database.importReceipts,
    ],
    async () => {
      const sem = await database.semesters.get(options.semesterId);
      if (!sem || sem.deletedAt !== null) throw new Error('Destination semester not found.');

      const siblings = await database.courses
        .where('semesterId')
        .equals(options.semesterId)
        .filter((c) => c.deletedAt === null)
        .toArray();
      const maxOrder = siblings.reduce((m, c) => Math.max(m, c.order), -1);

      const courseId = createId();
      const courseRecord: CourseInstance = {
        id: courseId,
        semesterId: options.semesterId,
        externalId: cData.externalId,
        code: cData.code,
        title: cData.title,
        titleEn: cData.titleEn,
        titleHe: cData.titleHe,
        aliases: cData.aliases,
        descriptionEn: cData.descriptionEn,
        descriptionHe: cData.descriptionHe,
        lecturer: cData.lecturer,
        credits: cData.credits,
        colorToken: 'steel',
        moodleUrl: cData.moodleUrl,
        links: cData.links,
        prerequisitesText: cData.prerequisites,
        isDemo: false,
        isArchived: false,
        order: maxOrder + 1,
        courseRevision: 1,
        activeContentVersionId: createId(),
        localOverrides: [],
        revision: 1,
        updatedAt: now,
        deletedAt: null,
      };

      const moduleRecords: ModuleRecord[] = [];
      const topicRecords: TopicRecord[] = [];
      const assignmentRecords: ResourceAssignment[] = [];
      const mappings: ImportMapping[] = [];
      const videoAssetsMap = new Map<string, VideoAsset>();

      const topicExtToInternal = new Map<string, string>();
      const moduleExtToInternal = new Map<string, string>();

      // Pass 1: allocate internal IDs for modules & topics
      for (const mod of payload.modules) {
        moduleExtToInternal.set(mod.externalId, createId());
        for (const t of mod.topics) {
          topicExtToInternal.set(t.externalId, createId());
        }
      }

      // Pass 2: build records with resolved internal references
      let needsLinkCount = 0;
      payload.modules.forEach((mod, mIdx) => {
        const modId = moduleExtToInternal.get(mod.externalId)!;
        moduleRecords.push({
          id: modId,
          courseInstanceId: courseId,
          externalId: mod.externalId,
          title: mod.title,
          titleEn: mod.titleEn,
          titleHe: mod.titleHe,
          aliases: mod.aliases,
          descriptionEn: mod.descriptionEn,
          descriptionHe: mod.descriptionHe,
          weeks: mod.weeks,
          objectives: mod.objectives,
          syllabusOrder: mIdx,
          recommendedOrder: mod.recommendedOrder,
          origin: 'imported',
          isArchived: false,
          localOverrides: [],
        });

        mappings.push({
          id: `${courseId}::module::${mod.externalId}`,
          courseInstanceId: courseId,
          entityKind: 'module',
          externalId: mod.externalId,
          internalId: modId,
          lastAcceptedSource: { title: mod.title, syllabusOrder: mIdx },
          updatedAt: now,
        });

        mod.topics.forEach((t, tIdx) => {
          const topicId = topicExtToInternal.get(t.externalId)!;
          topicRecords.push({
            id: topicId,
            courseInstanceId: courseId,
            moduleId: modId,
            parentTopicId: t.parentExternalId ? (topicExtToInternal.get(t.parentExternalId) ?? null) : null,
            externalId: t.externalId,
            title: t.title,
            titleEn: t.titleEn,
            titleHe: t.titleHe,
            aliases: t.aliases,
            descriptionEn: t.descriptionEn,
            descriptionHe: t.descriptionHe,
            weeks: t.weeks,
            objectives: t.objectives,
            prerequisiteTopicIds: t.prerequisiteTopicExternalIds
              .map((pid) => topicExtToInternal.get(pid))
              .filter((id): id is string => Boolean(id)),
            syllabusOrder: tIdx,
            recommendedOrder: t.recommendedOrder,
            origin: 'imported',
            isArchived: false,
            localOverrides: [],
          });

          mappings.push({
            id: `${courseId}::topic::${t.externalId}`,
            courseInstanceId: courseId,
            entityKind: 'topic',
            externalId: t.externalId,
            internalId: topicId,
            lastAcceptedSource: { title: t.title, syllabusOrder: tIdx },
            updatedAt: now,
          });

          const resExtToInternal = new Map<string, string>();
          for (const r of t.resources) resExtToInternal.set(r.externalId, createId());

          t.resources.forEach((r, rIdx) => {
            const resId = resExtToInternal.get(r.externalId)!;
            let assetId: string | null = null;
            if (r.youtubeVideoId) {
              assetId = `youtube:${r.youtubeVideoId}`;
              if (!videoAssetsMap.has(assetId)) {
                videoAssetsMap.set(assetId, {
                  id: assetId,
                  provider: 'youtube',
                  videoId: r.youtubeVideoId,
                  canonicalUrl: `https://www.youtube.com/watch?v=${r.youtubeVideoId}`,
                  knownDurationSeconds: r.durationSeconds,
                  channel: r.channel,
                  updatedAt: now,
                });
              }
            }
            if (r.verification === 'needs_link') needsLinkCount += 1;

            assignmentRecords.push({
              id: resId,
              courseInstanceId: courseId,
              moduleId: modId,
              topicId,
              externalId: r.externalId,
              title: r.title,
              titleEn: r.titleEn,
              titleHe: r.titleHe,
              originalTitle: r.originalTitle,
              aliases: r.aliases,
              descriptionEn: r.descriptionEn,
              descriptionHe: r.descriptionHe,
              weeks: r.weeks,
              objectives: r.objectives,
              kind: r.kind,
              priority: r.priority,
              alternativeToAssignmentId: r.alternativeToExternalId
                ? (resExtToInternal.get(r.alternativeToExternalId) ?? null)
                : null,
              lecturer: r.lecturer,
              channel: r.channel,
              language: r.language,
              source: r.source,
              syllabusOrder: rIdx,
              recommendedOrder: r.recommendedOrder,
              currentTarget: {
                targetRevisionId: createId(),
                assetId,
                url: r.url,
                youtubeVideoId: r.youtubeVideoId,
                durationSeconds: r.durationSeconds,
                startSeconds: r.startSeconds,
                endSeconds: r.endSeconds,
                launchOffsetSeconds: r.launchOffsetSeconds,
                chapters: r.chapters,
                verification: r.verification,
                createdAt: now,
                archivedAt: null,
              },
              archivedTargets: [],
              origin: 'imported',
              isArchived: false,
              localOverrides: [],
            });

            mappings.push({
              id: `${courseId}::assignment::${r.externalId}`,
              courseInstanceId: courseId,
              entityKind: 'assignment',
              externalId: r.externalId,
              internalId: resId,
              lastAcceptedSource: { title: r.title, url: r.url, youtubeVideoId: r.youtubeVideoId },
              updatedAt: now,
            });
          });
        });
      });

      mappings.push({
        id: `${courseId}::course::${cData.externalId}`,
        courseInstanceId: courseId,
        entityKind: 'course',
        externalId: cData.externalId,
        internalId: courseId,
        lastAcceptedSource: { title: cData.title, code: cData.code },
        updatedAt: now,
      });

      await database.courses.add(courseRecord);
      if (moduleRecords.length) await database.modules.bulkAdd(moduleRecords);
      if (topicRecords.length) await database.topics.bulkAdd(topicRecords);
      if (assignmentRecords.length) await database.assignments.bulkAdd(assignmentRecords);
      if (videoAssetsMap.size) await database.videoAssets.bulkPut([...videoAssetsMap.values()]);
      if (mappings.length) await database.importMappings.bulkAdd(mappings);

      await database.importReceipts.add({
        id: createId(),
        courseInstanceId: courseId,
        sourceMethod: options.sourceMethod,
        mode: 'create',
        counts: {
          modules: moduleRecords.length,
          topics: topicRecords.length,
          assignments: assignmentRecords.length,
          warnings: needsLinkCount,
          needsLink: needsLinkCount,
        },
        warnings: [],
        createdAt: now,
      });

      const meta = (await database.meta.get('singleton'))!;
      await database.meta.put({
        ...meta,
        libraryRevision: meta.libraryRevision + 1,
        changesSinceLastBackup: meta.changesSinceLastBackup + 1,
      });

      return {
        course: courseRecord,
        moduleCount: moduleRecords.length,
        topicCount: topicRecords.length,
        assignmentCount: assignmentRecords.length,
      };
    },
  );

  broadcastTabEvent('data-mutated');
  return result;
}
