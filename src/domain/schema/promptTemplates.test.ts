import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarExamsPrompt,
  buildFormattingPrompt,
  buildJsonFixPrompt,
  buildResearchPrompt,
  buildVerificationPrompt,
  DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE,
  DEFAULT_JSON_FIX_PROMPT_TEMPLATE,
  DEFAULT_RESEARCH_PROMPT_TEMPLATE,
  DEFAULT_VERIFICATION_PROMPT_TEMPLATE,
  GEMINI_WEB_URL,
  resolvePromptTemplates,
} from './promptTemplates';
import {
  CURRENT_EXCHANGE_SCHEMA_VERSION,
  STUDYOS_SCHEMA_V1_1,
  validateExchangePayloadStructure,
} from './schemaV1_1';
import { createStudyOSDatabase, ensureInitialized } from '../../storage/db';
import { updateSyncedPreferences } from '../../storage/repositories/academicRepo';
import { exportFullBackup, restoreFullBackup } from '../../storage/backup/backupService';

test('research prompt enforces all syllabus, bilingual, honesty, and live schema requirements', () => {
  const prompt = buildResearchPrompt();

  assert.equal(GEMINI_WEB_URL, 'https://gemini.google.com/');
  assert.match(prompt, /official university syllabus/i);
  assert.match(prompt, /topic.*subtopic/i);
  assert.match(prompt, /alternative explanations/i);
  assert.match(prompt, /Hebrew and English/i);
  assert.match(prompt, /prerequisites/i);
  assert.match(prompt, /chapters/i);
  assert.match(prompt, /timestamps/i);
  assert.match(prompt, /essential, recommended, optional/);
  assert.match(prompt, /EVEN WHEN no suitable educational video/i);
  assert.match(prompt, /Never fabricate/i);

  // Dynamically synchronized with live runtime schema + valid passing example
  assert.ok(prompt.includes(`v${CURRENT_EXCHANGE_SCHEMA_VERSION}`));
  assert.ok(prompt.includes(JSON.stringify(STUDYOS_SCHEMA_V1_1)));
  assert.ok(!prompt.includes('{{'), 'must never leak unresolved placeholder tokens');

  // Embedded example in research prompt must pass the live structural validator
  const jsonBlocks = [...prompt.matchAll(/```json\n([\s\S]*?)\n```/g)];
  assert.equal(jsonBlocks.length, 2, 'should include schema block and example block');
  const parsedExample = JSON.parse(jsonBlocks[1]![1]!);
  const validation = validateExchangePayloadStructure(parsedExample);
  assert.equal(validation.valid, true, validation.errors.join('; '));
});

test('syllabus verification prompt audits missing/partial/unverified/out-of-syllabus items honestly', () => {
  const prompt = buildVerificationPrompt();

  assert.match(prompt, /official university syllabus/i);
  assert.match(prompt, /Missing Topics/i);
  assert.match(prompt, /Partial Coverage/i);
  assert.match(prompt, /Unverified Resources/i);
  assert.match(prompt, /Outside the Syllabus/i);
  assert.match(prompt, /topics that currently have no videos/i);
  assert.match(prompt, /VERIFIED information.*ASSUMPTIONS/i);
  assert.ok(prompt.includes(`v${CURRENT_EXCHANGE_SCHEMA_VERSION}`));
  assert.ok(!prompt.includes('{{'));
});

test('formatting prompt includes zero-mistake JSON guardrails, Markdown copy block, and silent pre-flight check', () => {
  const prompt = buildFormattingPrompt();

  assert.match(prompt, /ZERO-MISTAKE JSON CONTRACT/i);
  assert.match(prompt, /MANDATORY MARKDOWN CODE BLOCK/i);
  assert.match(prompt, /```json/);
  assert.match(prompt, /Copy button/i);
  assert.match(prompt, /\^\[a-zA-Z0-9\]\[a-zA-Z0-9\._-\]\{0,99\}\$/);
  assert.match(prompt, /NEVER Hebrew/i);
  assert.match(prompt, /\/playlist\?list=/i);
  assert.match(prompt, /Omit `youtubeVideoId`/i);
  assert.match(prompt, /SILENT PRE-FLIGHT CHECK/i);
  assert.ok(prompt.includes(JSON.stringify(STUDYOS_SCHEMA_V1_1)));
  assert.ok(!prompt.includes('{{'));
});

test('4th JSON Fix prompt injects exact validation errors and forces Markdown json code block for Copy button', () => {
  const standalone = buildJsonFixPrompt();
  assert.match(standalone, /FORCE MARKDOWN COPY BLOCK/i);
  assert.match(standalone, /```json/);
  assert.match(standalone, /Copy button/i);
  assert.match(standalone, /Audit your previous JSON output/i);
  assert.ok(!standalone.includes('{{'));

  const withErrors = buildJsonFixPrompt({
    errors: [
      { path: 'course.modules[0].topics[1].externalId', message: 'Invalid externalId (must be ASCII)' },
      { path: 'course.modules[0].topics[0].resources[0].url', message: 'Playlist-only URLs are rejected' },
    ],
  });
  assert.ok(withErrors.includes('1. Path `course.modules[0].topics[1].externalId`: Invalid externalId (must be ASCII)'));
  assert.ok(withErrors.includes('2. Path `course.modules[0].topics[0].resources[0].url`: Playlist-only URLs are rejected'));
  assert.match(withErrors, /```json/);
  assert.ok(!withErrors.includes('{{'));

  // Custom override without placeholder appends validation errors automatically
  const custom = buildJsonFixPrompt({
    customTemplate: 'Fix this JSON and return ```json.',
    errors: [{ path: 'course.code', message: 'Must be string' }],
  });
  assert.ok(custom.includes('Fix this JSON and return ```json.'));
  assert.ok(custom.includes('1. Path `course.code`: Must be string'));

  assert.equal(resolvePromptTemplates({ jsonFix: '   ' }).jsonFix, DEFAULT_JSON_FIX_PROMPT_TEMPLATE);
});

test('calendar exams prompt injects leading-zero course codes, target calendar name, and standardized format', () => {
  const prompt = buildCalendarExamsPrompt({
    calendarName: 'SCE EE Exams',
    courses: [
      {
        title: 'Calculus 1A',
        titleHe: 'חדו״א 1א',
        code: '0300141',
        deletedAt: null,
        isArchived: false,
      },
      {
        title: 'Archived Old Course',
        titleHe: undefined,
        code: '0999999',
        deletedAt: null,
        isArchived: true,
      },
    ],
  });

  assert.ok(prompt.includes('SCE EE Exams'));
  assert.ok(prompt.includes('Calculus 1A / חדו״א 1א [Code: "0300141"]'));
  assert.ok(!prompt.includes('0999999'), 'must exclude archived courses');
  assert.match(prompt, /\[CourseCode\] Course Title — ExamType/);
  assert.match(prompt, /Asia\/Jerusalem/);
  assert.match(prompt, /CourseCode:/);
  assert.match(prompt, /ExamType:/);
  assert.match(prompt, /verification table/i);
  assert.ok(!prompt.includes('{{'), 'must never leak unresolved placeholder tokens');

  // Custom override interpolates {{CALENDAR_NAME}} and {{COURSE_LIST}} cleanly
  const custom = buildCalendarExamsPrompt({
    calendarName: 'My Exams',
    courses: [{ title: 'Linear Algebra', titleHe: undefined, code: '0400011', deletedAt: null, isArchived: false }],
    customTemplate: 'Add to {{CALENDAR_NAME}} for:\n{{COURSE_LIST}}\n{{UNKNOWN_TOKEN}}',
  });
  assert.ok(custom.includes('Add to My Exams for:'));
  assert.ok(custom.includes('- Linear Algebra [Code: "0400011"]'));
  assert.ok(!custom.includes('{{'));

  // Empty/whitespace custom falls back to default template
  assert.equal(
    resolvePromptTemplates({ calendarExams: '   ' }).calendarExams,
    DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE,
  );
});

test('custom templates override defaults cleanly and whitespace falls back to defaults', () => {
  const resolved = resolvePromptTemplates({
    research: 'Custom EE research prompt for v{{SCHEMA_VERSION}} with {{RESOURCE_PRIORITIES}}.',
    verification: '   ',
    formatting: null,
    calendarExams: null,
  });

  assert.equal(resolved.verification, DEFAULT_VERIFICATION_PROMPT_TEMPLATE);
  assert.equal(resolved.calendarExams, DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE);
  assert.notEqual(resolved.research, DEFAULT_RESEARCH_PROMPT_TEMPLATE);

  const builtResearch = buildResearchPrompt({ customTemplate: resolved.research });
  assert.ok(builtResearch.includes(`Custom EE research prompt for v${CURRENT_EXCHANGE_SCHEMA_VERSION} with essential, recommended, optional.`));
  assert.ok(builtResearch.includes(JSON.stringify(STUDYOS_SCHEMA_V1_1)));
  assert.ok(!builtResearch.includes('{{'));

  const builtFormatting = buildFormattingPrompt({
    customTemplate: 'Custom format v{{SCHEMA_VERSION}} {{UNKNOWN_TOKEN}}',
    existingCourseMap: [{ entityKind: 'course', externalId: 'sce-la', title: 'Linear Algebra' }],
  });
  assert.ok(builtFormatting.includes(`Custom format v${CURRENT_EXCHANGE_SCHEMA_VERSION}`));
  assert.ok(builtFormatting.includes('"sce-la"'));
  assert.ok(!builtFormatting.includes('{{'));
});

test('edited prompt templates persist in IndexedDB syncedPrefs and survive backup export/restore', async () => {
  const db1 = createStudyOSDatabase(`studyos_prompt_test_1_${Date.now()}`);
  const db2 = createStudyOSDatabase(`studyos_prompt_test_2_${Date.now()}`);
  try {
    await ensureInitialized(db1);
    await ensureInitialized(db2);

    await updateSyncedPreferences(
      {
        promptTemplates: {
          research: 'My SCE EE Research Template v{{SCHEMA_VERSION}}',
          verification: 'My SCE Syllabus Audit Template',
          formatting: null,
          calendarExams: 'My SCE Google Calendar Exam Prompt for {{CALENDAR_NAME}}',
        },
      },
      db1,
    );

    const saved = await db1.syncedPrefs.get('singleton');
    assert.equal(saved?.promptTemplates?.research, 'My SCE EE Research Template v{{SCHEMA_VERSION}}');
    assert.equal(saved?.promptTemplates?.verification, 'My SCE Syllabus Audit Template');
    assert.equal(
      saved?.promptTemplates?.calendarExams,
      'My SCE Google Calendar Exam Prompt for {{CALENDAR_NAME}}',
    );

    const { json } = await exportFullBackup(db1);
    await restoreFullBackup(json, undefined, db2);

    const restored = await db2.syncedPrefs.get('singleton');
    assert.equal(restored?.promptTemplates?.research, 'My SCE EE Research Template v{{SCHEMA_VERSION}}');
    assert.equal(restored?.promptTemplates?.verification, 'My SCE Syllabus Audit Template');
    assert.equal(
      restored?.promptTemplates?.calendarExams,
      'My SCE Google Calendar Exam Prompt for {{CALENDAR_NAME}}',
    );

    // Restore defaults cleanly
    await updateSyncedPreferences(
      {
        promptTemplates: {
          research: null,
          verification: null,
          formatting: null,
          calendarExams: null,
        },
      },
      db2,
    );
    const reset = await db2.syncedPrefs.get('singleton');
    assert.equal(resolvePromptTemplates(reset?.promptTemplates).research, DEFAULT_RESEARCH_PROMPT_TEMPLATE);
    assert.equal(
      resolvePromptTemplates(reset?.promptTemplates).calendarExams,
      DEFAULT_CALENDAR_EXAMS_PROMPT_TEMPLATE,
    );
  } finally {
    await db1.delete();
    await db2.delete();
  }
});
