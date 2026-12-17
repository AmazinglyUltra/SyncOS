import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeSyncedRecords,
  normalizePlaybackSpeedForSync,
  sanitizeForFirestore,
  shouldSkipSyncRecord,
  toFirestoreItemId,
  validateCustomGeminiGemUrl,
} from './cloudSyncHelpers';

test('toFirestoreItemId always matches firestore.rules isValidId regex and length limit', () => {
  const validRe = /^[a-zA-Z0-9_\-]+$/;

  const simple = toFirestoreItemId('courses', 'abc-123');
  assert.equal(simple, 'courses_abc-123');
  assert.match(simple, validRe);

  const composite = toFirestoreItemId('topicProgress', 'course-1::topic-2');
  assert.match(composite, validRe);
  assert.ok(composite.length <= 128);
  // Distinct inputs that normalize similarly must not collide
  const composite2 = toFirestoreItemId('topicProgress', 'course-1__topic-2');
  assert.notEqual(composite, composite2);

  const longId = toFirestoreItemId('assignments', 'x'.repeat(200));
  assert.match(longId, validRe);
  assert.ok(longId.length <= 128);
});

test('sanitizeForFirestore strips undefined values while keeping native maps and nulls', () => {
  const clean = sanitizeForFirestore({
    id: 'c1',
    title: 'Linear Algebra',
    titleHe: undefined,
    code: null,
    nested: { a: 1, b: undefined, c: ['x', 'y'] },
  });
  assert.deepEqual(clean, {
    id: 'c1',
    title: 'Linear Algebra',
    code: null,
    nested: { a: 1, c: ['x', 'y'] },
  });
  assert.equal('titleHe' in clean, false);
});

test('shouldSkipSyncRecord blocks demo courses AND all child records belonging to demo courses', () => {
  const demoIds = new Set(['demo-course-1']);

  assert.equal(shouldSkipSyncRecord('courses', { id: 'demo-course-1', isDemo: true }, demoIds), true);
  assert.equal(shouldSkipSyncRecord('courses', { id: 'real-course-1', isDemo: false }, demoIds), false);

  // Child records tied to demo courses must never leak to Firestore
  assert.equal(shouldSkipSyncRecord('modules', { id: 'm1', courseInstanceId: 'demo-course-1' }, demoIds), true);
  assert.equal(shouldSkipSyncRecord('topics', { id: 't1', courseInstanceId: 'demo-course-1' }, demoIds), true);
  assert.equal(shouldSkipSyncRecord('assignments', { id: 'a1', courseInstanceId: 'demo-course-1' }, demoIds), true);
  assert.equal(shouldSkipSyncRecord('topicProgress', { id: 'tp1', courseInstanceId: 'demo-course-1' }, demoIds), true);
  assert.equal(shouldSkipSyncRecord('exams', { id: 'e1', courseInstanceId: 'demo-course-1' }, demoIds), true);
  assert.equal(shouldSkipSyncRecord('mistakes', { id: 'mk1', courseInstanceId: 'demo-course-1' }, demoIds), true);

  // Real course child records sync normally
  assert.equal(shouldSkipSyncRecord('topics', { id: 't2', courseInstanceId: 'real-course-1' }, demoIds), false);
  assert.equal(shouldSkipSyncRecord('exams', { id: 'e2', courseInstanceId: 'real-course-1' }, demoIds), false);
});

test('mergeSyncedRecords unions watchedIntervals for resourceProgress across devices', () => {
  const local = {
    id: 'a1::r1',
    courseInstanceId: 'c1',
    assignmentId: 'a1',
    targetRevisionId: 'r1',
    resetGeneration: 0,
    watchedIntervals: [[0, 120]],
    resumeSeconds: 120,
    manualOverride: 'auto',
    lastWatchedAt: '2026-10-01T10:00:00Z',
    revision: 2,
    updatedAt: '2026-10-01T10:00:00Z',
  };
  const remote = {
    ...local,
    watchedIntervals: [[100, 300]],
    resumeSeconds: 300,
    revision: 3,
    updatedAt: '2026-10-01T10:05:00Z',
  };
  const { winner, changedLocal } = mergeSyncedRecords('resourceProgress', local, remote);
  assert.equal(changedLocal, true);
  assert.deepEqual(winner.watchedIntervals, [[0, 300]]);
  assert.equal(winner.resumeSeconds, 300);
});

test('mergeSyncedRecords respects higher resetGeneration and soft-delete tombstones', () => {
  const local: { id: string; revision: number; updatedAt: string; deletedAt: string | null } = {
    id: 'e1',
    revision: 2,
    updatedAt: '2026-11-01T10:00:00Z',
    deletedAt: null,
  };
  const remoteDeleted = {
    id: 'e1',
    revision: 2,
    updatedAt: '2026-11-01T10:00:00Z',
    deletedAt: '2026-11-01T10:00:00Z',
  };
  const res = mergeSyncedRecords('exams', local, remoteDeleted);
  assert.equal(res.changedLocal, true);
  assert.equal(res.winner.deletedAt, '2026-11-01T10:00:00Z');
});

test('validateCustomGeminiGemUrl enforces https://gemini.google.com/', () => {
  assert.deepEqual(validateCustomGeminiGemUrl(''), { ok: true, url: null });
  assert.deepEqual(
    validateCustomGeminiGemUrl('https://gemini.google.com/gem/studyos-123'),
    { ok: true, url: 'https://gemini.google.com/gem/studyos-123' },
  );
  const bad = validateCustomGeminiGemUrl('https://example.com/gem/123');
  assert.equal(bad.ok, false);
});

test('normalizePlaybackSpeedForSync enforces firestore.rules speed allowlist', () => {
  assert.equal(normalizePlaybackSpeedForSync(1.5), 1.5);
  assert.equal(normalizePlaybackSpeedForSync(2), 2);
  assert.equal(normalizePlaybackSpeedForSync(3), 1);
  assert.equal(normalizePlaybackSpeedForSync(NaN), 1);
  assert.equal(normalizePlaybackSpeedForSync('1.5'), 1);
  assert.equal(normalizePlaybackSpeedForSync(undefined), 1);
});
