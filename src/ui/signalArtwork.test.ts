import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCourseDiscipline } from './SignalArtwork';
import { computeMasterySegments } from './Primitives';

test('classifyCourseDiscipline detects core EE & Math courses in English and Hebrew', () => {
  assert.equal(
    classifyCourseDiscipline({ title: 'Linear Algebra 1', titleHe: 'אלגברה לינארית 1', code: '0300141' }),
    'linear-algebra',
  );
  assert.equal(
    classifyCourseDiscipline({ title: 'Calculus 1', titleHe: 'חדו״א 1', code: '0300111' }),
    'calculus',
  );
  assert.equal(
    classifyCourseDiscipline({ title: 'Signals and Systems', titleHe: 'אותות ומערכות', code: '0400210' }),
    'signals',
  );
  assert.equal(
    classifyCourseDiscipline({ title: 'Electric Circuits 1', titleHe: 'מעגלים חשמליים 1', code: '0400105' }),
    'circuits',
  );
  assert.equal(
    classifyCourseDiscipline({ title: 'Probability for Engineers', titleHe: 'הסתברות למהנדסים' }),
    'probability',
  );
  assert.equal(
    classifyCourseDiscipline({ title: 'Digital Logic Systems', titleHe: 'מערכות ספרתיות' }),
    'digital',
  );
});

test('classifyCourseDiscipline falls back deterministically by color token', () => {
  assert.equal(
    classifyCourseDiscipline({ title: 'Seminar A', colorToken: 'teal' }),
    'signals',
  );
  assert.equal(
    classifyCourseDiscipline({ title: 'Project Capstone' }),
    'engineering',
  );
});

test('computeMasterySegments preserves exact segment length and surfaces non-zero states', () => {
  const empty = computeMasterySegments({ 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 }, 0, 20);
  assert.equal(empty.length, 20);
  assert.ok(empty.every((lvl) => lvl === 0));

  const mixed = computeMasterySegments({ 0: 10, 1: 1, 2: 2, 3: 3, 4: 4 }, 20, 20);
  assert.equal(mixed.length, 20);
  assert.equal(mixed.filter((x) => x === 4).length, 4);
  assert.equal(mixed.filter((x) => x === 3).length, 3);
  assert.equal(mixed.filter((x) => x === 2).length, 2);
  assert.equal(mixed.filter((x) => x === 1).length, 1);
  assert.equal(mixed.filter((x) => x === 0).length, 10);

  // Small non-zero mastered count still gets at least 1 visible lime segment
  const smallMastered = computeMasterySegments({ 0: 99, 1: 0, 2: 0, 3: 0, 4: 1 }, 100, 16);
  assert.equal(smallMastered.length, 16);
  assert.ok(smallMastered.includes(4));
});
