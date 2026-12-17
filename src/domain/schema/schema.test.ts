import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLETE_COURSE_EXAMPLE,
  generateAiFormattingPrompt,
  MINIMAL_COURSE_EXAMPLE,
  MODULE_APPEND_EXAMPLE,
  STUDYOS_SCHEMA_V1_1,
  validateExchangePayloadStructure,
} from './schemaV1_1';

test('shipped minimal, complete, and module examples pass Schema v1.1 validation', () => {
  assert.deepEqual(validateExchangePayloadStructure(MINIMAL_COURSE_EXAMPLE), {
    valid: true,
    errors: [],
  });
  assert.deepEqual(validateExchangePayloadStructure(COMPLETE_COURSE_EXAMPLE), {
    valid: true,
    errors: [],
  });
  assert.deepEqual(validateExchangePayloadStructure(MODULE_APPEND_EXAMPLE), {
    valid: true,
    errors: [],
  });
});

test('leading-zero university course codes are preserved as strings', () => {
  assert.equal(MINIMAL_COURSE_EXAMPLE.course.code, '0300141');
  assert.equal(typeof MINIMAL_COURSE_EXAMPLE.course.code, 'string');
});

test('AI formatting prompt embeds live schema and valid example without placeholder tokens', () => {
  const prompt = generateAiFormattingPrompt([
    { entityKind: 'course', externalId: 'sce-la', title: 'Linear Algebra' },
    { entityKind: 'topic', externalId: 'span', title: 'Span' },
  ]);
  assert.ok(prompt.includes(JSON.stringify(STUDYOS_SCHEMA_V1_1)));
  assert.ok(prompt.includes('"externalId": "sce-la"'));
  assert.ok(prompt.includes('"code": "2003301"'));
  assert.ok(!prompt.includes('<INSERT_SCHEMA>'));
  assert.ok(!prompt.includes('TODO'));
  assert.ok(prompt.includes('Existing Course Educational ID Map'));
});

test('structural validator rejects unsafe URLs, whitespace titles, and absurd durations', () => {
  const badPayload = {
    schemaVersion: '1.1',
    kind: 'studyos-course',
    course: {
      externalId: 'bad-course',
      title: '   ',
      modules: [
        {
          externalId: 'mod-1',
          title: 'Module 1',
          topics: [
            {
              externalId: 'top-1',
              title: 'Topic 1',
              resources: [
                {
                  externalId: 'res-1',
                  title: 'Malicious Link',
                  kind: 'lecture',
                  priority: 'essential',
                  url: 'javascript:alert(1)',
                  durationSeconds: 1e25,
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const result = validateExchangePayloadStructure(badPayload);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes('course.title')));
  assert.ok(result.errors.some((e) => e.includes('.url')));
  assert.ok(result.errors.some((e) => e.includes('.durationSeconds')));
});
