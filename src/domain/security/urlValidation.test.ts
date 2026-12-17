import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_GEMINI_WEB_URL,
  hasDangerousObjectKeys,
  isValidYouTubeVideoId,
  safeExternalHref,
  safeGeminiHref,
  safeYouTubeEmbedHost,
  sanitizeParsedJson,
} from './urlValidation';

test('safeExternalHref strictly permits https:// and blocks XSS/dangerous URI schemes', () => {
  assert.equal(safeExternalHref('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(safeExternalHref('  https://moodle.sce.ac.il/course/view.php?id=42  '), 'https://moodle.sce.ac.il/course/view.php?id=42');

  // Dangerous schemes must be rejected
  assert.equal(safeExternalHref('javascript:alert(1)'), null);
  assert.equal(safeExternalHref('JAVASCRIPT:alert(document.cookie)'), null);
  assert.equal(safeExternalHref('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(safeExternalHref('vbscript:msgbox(1)'), null);
  assert.equal(safeExternalHref('http://insecure.example.com'), null);
  assert.equal(safeExternalHref('file:///etc/passwd'), null);

  // Embedded credentials, control chars, or oversized URLs must be rejected
  assert.equal(safeExternalHref('https://user:pass@evil.example.com/'), null);
  assert.equal(safeExternalHref('https://example.com/\u0000evil'), null);
  assert.equal(safeExternalHref(`https://example.com/${'a'.repeat(2100)}`), null);
  assert.equal(safeExternalHref(''), null);
  assert.equal(safeExternalHref(null), null);
});

test('safeGeminiHref allowlists gemini.google.com only and falls back safely', () => {
  assert.equal(
    safeGeminiHref('https://gemini.google.com/gem/abc123'),
    'https://gemini.google.com/gem/abc123',
  );
  assert.equal(safeGeminiHref('https://evil.com/gem/abc123'), DEFAULT_GEMINI_WEB_URL);
  assert.equal(safeGeminiHref('javascript:alert(1)'), DEFAULT_GEMINI_WEB_URL);
  assert.equal(safeGeminiHref(null), DEFAULT_GEMINI_WEB_URL);
});

test('isValidYouTubeVideoId validates strict 11-char IDs and rejects injection payloads', () => {
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('abc_123-XYZ'), true);
  assert.equal(isValidYouTubeVideoId('short'), false);
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ&list=evil'), false);
  assert.equal(isValidYouTubeVideoId('../../evil123'), false);
  assert.equal(isValidYouTubeVideoId('"><script>1'), false);
  assert.equal(isValidYouTubeVideoId(null), false);
});

test('safeYouTubeEmbedHost allows only YouTube official hosts', () => {
  assert.equal(safeYouTubeEmbedHost('https://www.youtube-nocookie.com'), 'https://www.youtube-nocookie.com');
  assert.equal(safeYouTubeEmbedHost('https://www.youtube.com'), 'https://www.youtube.com');
  assert.equal(safeYouTubeEmbedHost('https://evil.example.com'), 'https://www.youtube-nocookie.com');
  assert.equal(safeYouTubeEmbedHost('javascript:alert(1)'), 'https://www.youtube-nocookie.com');
});

test('hasDangerousObjectKeys detects prototype pollution keys and excessive nesting depth', () => {
  const safeObj = JSON.parse('{"course":{"title":"Calculus","code":"0300141"}}');
  assert.equal(hasDangerousObjectKeys(safeObj), false);

  const protoPayload = JSON.parse('{"course":{"__proto__":{"polluted":true}}}');
  assert.equal(hasDangerousObjectKeys(protoPayload), true);

  const ctorPayload = JSON.parse('{"items":[{"constructor":{"prototype":{"admin":true}}}]}');
  assert.equal(hasDangerousObjectKeys(ctorPayload), true);

  // Deep nesting DoS check (> 24 levels)
  let deep: Record<string, unknown> = { leaf: true };
  for (let i = 0; i < 30; i += 1) {
    deep = { child: deep };
  }
  assert.equal(hasDangerousObjectKeys(deep), true);

  // Sanitization strips dangerous keys cleanly
  const sanitized = sanitizeParsedJson(protoPayload) as { course: Record<string, unknown> };
  assert.equal(Object.prototype.hasOwnProperty.call(sanitized.course, '__proto__'), false);
});
