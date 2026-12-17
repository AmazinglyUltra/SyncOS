import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatYearSemester, normalizeAcademicYearName } from './academicFormat';
import { createStudyOSDatabase, ensureInitialized } from '../../storage/db';

test('normalizeAcademicYearName strips legacy calendar and Hebrew year suffixes', () => {
  assert.equal(normalizeAcademicYearName('Year 1 · 2026–2027 · תשפ״ז'), 'Year 1');
  assert.equal(normalizeAcademicYearName('Year 2 · 2027–2028 · תשפ״ח'), 'Year 2');
  assert.equal(normalizeAcademicYearName('Year 3 - 2028-2029'), 'Year 3');
  assert.equal(normalizeAcademicYearName('Year 1'), 'Year 1');
  assert.equal(normalizeAcademicYearName('שנה א · 2026–2027 · תשפ״ז'), 'שנה א');
});

test('normalizeAcademicYearName preserves custom user year names', () => {
  assert.equal(normalizeAcademicYearName('Prep Year'), 'Prep Year');
  assert.equal(normalizeAcademicYearName('Year 4 Honours'), 'Year 4 Honours');
});

test('formatYearSemester returns exact "Year x | Semester y" format', () => {
  assert.equal(formatYearSemester('Year 1', 'Semester A'), 'Year 1 | Semester A');
  assert.equal(
    formatYearSemester('Year 1 · 2026–2027 · תשפ״ז', 'Semester A'),
    'Year 1 | Semester A',
  );
  assert.equal(formatYearSemester('Year 2', 'Semester B'), 'Year 2 | Semester B');
  assert.equal(formatYearSemester(null, 'Semester A'), 'Semester A');
  assert.equal(formatYearSemester('Year 1', null), 'Year 1');
});

test('ensureInitialized automatically migrates legacy stored academic year names in IndexedDB', async () => {
  const dbName = `test_year_format_migration_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const testDb = createStudyOSDatabase(dbName);
  const now = new Date().toISOString();

  await testDb.academicYears.add({
    id: 'yr-legacy-1',
    name: 'Year 1 · 2026–2027 · תשפ״ז',
    order: 0,
    isArchived: false,
    deletedAt: null,
    updatedAt: now,
    revision: 1,
  });

  await testDb.academicYears.add({
    id: 'yr-custom-2',
    name: 'Honours Year',
    order: 1,
    isArchived: false,
    deletedAt: null,
    updatedAt: now,
    revision: 1,
  });

  await ensureInitialized(testDb);

  const migrated = await testDb.academicYears.get('yr-legacy-1');
  const custom = await testDb.academicYears.get('yr-custom-2');

  assert.equal(migrated?.name, 'Year 1');
  assert.equal(migrated?.revision, 2);
  assert.equal(custom?.name, 'Honours Year');
  assert.equal(custom?.revision, 1);

  await testDb.delete();
});
