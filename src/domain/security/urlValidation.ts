/**
 * Centralized URL, YouTube ID, and JSON payload security guards.
 * Enforces strict HTTPS-only external navigation, allowlisted Gemini/YouTube hosts,
 * and prototype-pollution / depth-DoS protection on untrusted JSON imports & backups.
 */

export const DEFAULT_GEMINI_WEB_URL = 'https://gemini.google.com/app';
const MAX_URL_LENGTH = 2048;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ALLOWED_YOUTUBE_EMBED_HOSTS = new Set([
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
]);

/**
 * Returns a normalized https:// URL safe for use in `<a href>`, or `null` if the URL
 * uses a disallowed scheme (`javascript:`, `data:`, `http:`, `vbscript:`, etc.) or is malformed.
 */
export function safeExternalHref(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  if (CONTROL_CHARS_RE.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (!parsed.hostname || parsed.username || parsed.password) return null;

  return parsed.toString();
}

/**
 * Returns a validated https://gemini.google.com/... URL, or the default Gemini web app URL.
 */
export function safeGeminiHref(raw: string | null | undefined): string {
  const safe = safeExternalHref(raw);
  if (!safe) return DEFAULT_GEMINI_WEB_URL;
  try {
    const parsed = new URL(safe);
    if (parsed.hostname.toLowerCase() === 'gemini.google.com') {
      return parsed.toString();
    }
  } catch {
    // Fall through to default
  }
  return DEFAULT_GEMINI_WEB_URL;
}

/**
 * Validates that a YouTube video ID strictly matches the canonical 11-character format.
 */
export function isValidYouTubeVideoId(id: string | null | undefined): id is string {
  return typeof id === 'string' && YOUTUBE_VIDEO_ID_RE.test(id);
}

/**
 * Returns an allowlisted YouTube IFrame API embed host.
 */
export function safeYouTubeEmbedHost(raw: string | null | undefined): string {
  if (typeof raw === 'string' && ALLOWED_YOUTUBE_EMBED_HOSTS.has(raw)) {
    return raw;
  }
  return 'https://www.youtube-nocookie.com';
}

/**
 * Recursively inspects a parsed JSON value for prototype-pollution keys
 * (`__proto__`, `constructor`, `prototype`) or excessive nesting depth.
 */
export function hasDangerousObjectKeys(value: unknown, maxDepth = 24, depth = 0): boolean {
  if (depth > maxDepth) return true;
  if (value === null || value === undefined || typeof value !== 'object') return false;

  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasDangerousObjectKeys(item, maxDepth, depth + 1)) return true;
    }
    return false;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) return true;
    if (hasDangerousObjectKeys((value as Record<string, unknown>)[key], maxDepth, depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Deeply clones a parsed JSON value while stripping any dangerous prototype keys.
 */
export function sanitizeParsedJson<T>(value: T, maxDepth = 24, depth = 0): T {
  if (depth > maxDepth || value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeParsedJson(item, maxDepth, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    clean[key] = sanitizeParsedJson(val, maxDepth, depth + 1);
  }
  return clean as T;
}
