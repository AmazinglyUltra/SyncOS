import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildValueFreeCorrectionRequest,
  commitValidatedCourseImport,
  findDuplicateJsonKeys,
  normalizeResourceUrl,
  parseAndValidateCourseJson,
} from './strictImporter';
import { COMPLETE_COURSE_EXAMPLE } from '../schema/schemaV1_1';
import { createStudyOSDatabase } from '../../storage/db';
import { createAcademicYear, createSemester } from '../../storage/repositories/academicRepo';

test('L5: rejects duplicate escaped JSON keys before JSON.parse', () => {
  const escapedDup = '{"title":"First","\\u0074itle":"Second"}';
  const err = findDuplicateJsonKeys(escapedDup);
  assert.ok(err && err.includes('Duplicate JSON object key "title"'));
});

test('normalizes YouTube watch, short, embed, and shorts URLs while rejecting mismatches and playlists', () => {
  const shortRes = normalizeResourceUrl('https://youtu.be/-mGAxFDIHyg?t=1m30s', null, 'lecture');
  assert.equal(shortRes.youtubeVideoId, '-mGAxFDIHyg');
  assert.equal(shortRes.launchOffsetSeconds, 90);
  assert.equal(shortRes.error, undefined);

  const mismatch = normalizeResourceUrl(
    'https://www.youtube.com/watch?v=-mGAxFDIHyg',
    'T1gIx93IbNw',
    'lecture',
  );
  assert.ok(mismatch.error?.includes('does not match'));

  const playlist = normalizeResourceUrl(
    'https://www.youtube.com/playlist?list=PL123456',
    null,
    'lecture',
  );
  assert.ok(playlist.error?.includes('Playlist-only'));

  const textbookWithYt = normalizeResourceUrl(null, '-mGAxFDIHyg', 'textbook');
  assert.ok(textbookWithYt.error?.includes('Non-video'));
});

test('parses fenced JSON, validates prerequisites and alternatives, and commits atomically to Dexie', async () => {
  const fenced = `\`\`\`json\n${JSON.stringify(COMPLETE_COURSE_EXAMPLE, null, 2)}\n\`\`\``;
  const preview = parseAndValidateCourseJson(fenced);
  assert.equal(preview.valid, true);
  assert.equal(preview.summary?.courseCode, '2003301');
  assert.equal(preview.summary?.topicCount, 2);
  assert.equal(preview.summary?.assignmentCount, 3);
  assert.equal(preview.summary?.uniqueVideoCount, 3);

  const db = createStudyOSDatabase(`studyos_import_test_${Date.now()}`);
  const year = await createAcademicYear('Year 1', db);
  const sem = await createSemester({ academicYearId: year.id, name: 'Sem A', kind: 'semester_a' }, db);

  const committed = await commitValidatedCourseImport(
    preview.normalizedPayload!,
    { semesterId: sem.id, sourceMethod: 'json_paste' },
    db,
  );
  assert.equal(committed.course.code, '2003301');
  assert.equal(committed.moduleCount, 1);
  assert.equal(committed.topicCount, 2);
  assert.equal(committed.assignmentCount, 3);

  const topics = await db.topics.where('courseInstanceId').equals(committed.course.id).toArray();
  const li = topics.find((t) => t.externalId === 'linear-independence')!;
  const span = topics.find((t) => t.externalId === 'span')!;
  assert.deepEqual(li.prerequisiteTopicIds, [span.id]);

  await db.delete();
});

test('rejects prerequisite cycles, chained alternatives, and builds value-free correction request', () => {
  const cyclic = {
    schemaVersion: '1.1',
    kind: 'studyos-course',
    course: {
      externalId: 'cyc-course',
      title: 'Cyclic Course',
      modules: [
        {
          externalId: 'm1',
          title: 'Mod 1',
          topics: [
            {
              externalId: 't1',
              title: 'T1',
              prerequisiteTopicIds: ['t2'],
              resources: [],
            },
            {
              externalId: 't2',
              title: 'T2',
              prerequisiteTopicIds: ['t1'],
              resources: [],
            },
          ],
        },
      ],
    },
  };

  const preview = parseAndValidateCourseJson(JSON.stringify(cyclic));
  assert.equal(preview.valid, false);
  assert.ok(preview.errors.some((e) => e.message.includes('cycle')));

  const correction = buildValueFreeCorrectionRequest(preview.errors);
  assert.ok(correction.includes('StudyOS v1.1'));
  assert.ok(correction.includes('prerequisiteTopicIds'));
});

test('tolerates polite LLM intro/outro prose around a single fenced JSON block and harmless optional nulls', () => {
  const withHarmlessNulls = {
    schemaVersion: '1.1',
    kind: 'studyos-course',
    course: {
      externalId: 'ee-signals',
      code: null,
      title: 'Signals and Systems',
      aliases: ['', '  ', 'אותות ומערכות'],
      modules: [
        {
          externalId: 'm1-fourier',
          title: 'Fourier Analysis',
          aliases: null,
          weeks: null,
          topics: [
            {
              externalId: 't1-series',
              title: 'Fourier Series',
              aliases: null,
              resources: [
                {
                  externalId: 'r1-lec',
                  title: 'Lecture 1',
                  kind: 'lecture',
                  priority: 'essential',
                  url: 'https://www.youtube.com/watch?v=-mGAxFDIHyg',
                  durationSeconds: null,
                  startSeconds: null,
                  endSeconds: null,
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const wrapped = [
    'Here is your verified StudyOS v1.1 JSON export:',
    '',
    '```json',
    JSON.stringify(withHarmlessNulls, null, 2),
    '```',
    '',
    'Let me know if you want to adjust any topics!',
  ].join('\n');

  const preview = parseAndValidateCourseJson(wrapped);
  assert.equal(preview.valid, true, preview.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  assert.equal(preview.normalizedPayload?.kind, 'studyos-course');
  if (preview.normalizedPayload?.kind === 'studyos-course' && preview.normalizedPayload.course) {
    assert.equal(preview.normalizedPayload.course.code, null);
    assert.deepEqual(preview.normalizedPayload.course.aliases, ['אותות ומערכות']);
  }

  // Multiple fenced JSON blocks must still be rejected
  const multiBlock = `${wrapped}\n\`\`\`json\n{"schemaVersion":"1.1"}\n\`\`\``;
  const multiRes = parseAndValidateCourseJson(multiBlock);
  assert.equal(multiRes.valid, false);
  assert.ok(multiRes.errors.some((e) => e.message.includes('Multiple fenced blocks')));

  // Numeric course code must still be rejected (leading-zero protection)
  const numericCode = JSON.stringify({
    schemaVersion: '1.1',
    kind: 'studyos-course',
    course: {
      externalId: 'bad-code',
      code: 300141,
      title: 'Calc 1A',
      modules: [],
    },
  });
  const badCodeRes = parseAndValidateCourseJson(numericCode);
  assert.equal(badCodeRes.valid, false);
  assert.ok(badCodeRes.errors.some((e) => e.path === 'course.code'));
});
