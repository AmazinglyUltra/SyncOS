import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertGoogleCalendarEventToCandidate,
  isDedicatedExamCalendarName,
  isLikelyExamCalendarEvent,
  parseGoogleEventStart,
  selectDefaultCalendarId,
} from './googleCalendarService';
import { matchExamCandidates } from './examImporter';
import type { CourseInstance } from '../types';

const sampleCourse: CourseInstance = {
  id: 'c-calc',
  semesterId: 'sem-1',
  externalId: null,
  code: '0300141',
  title: 'Calculus 1A',
  titleHe: 'חדו"א 1א',
  aliases: ['חדוא 1א'],
  colorToken: 'teal',
  moodleUrl: null,
  links: [],
  prerequisitesText: [],
  isDemo: false,
  isArchived: false,
  order: 0,
  courseRevision: 1,
  activeContentVersionId: 'v1',
  localOverrides: [],
  revision: 1,
  updatedAt: '2026-12-17T00:00:00Z',
  deletedAt: null,
};

test('parseGoogleEventStart converts all-day dates and UTC dateTimes into Asia/Jerusalem', () => {
  assert.deepEqual(parseGoogleEventStart({ date: '2027-01-20' }), {
    date: '2027-01-20',
    time: null,
  });

  // 07:00 UTC in winter is 09:00 Asia/Jerusalem (UTC+2)
  assert.deepEqual(parseGoogleEventStart({ dateTime: '2027-01-20T07:00:00Z' }), {
    date: '2027-01-20',
    time: '09:00',
  });
});

test('convertGoogleCalendarEventToCandidate preserves leading-zero course codes, Hebrew exam types, and matches courses cleanly', () => {
  const cand = convertGoogleCalendarEventToCandidate({
    id: 'evt_123',
    status: 'confirmed',
    summary: '[0300141] חדו"א 1א — מועד א׳',
    start: { dateTime: '2027-01-20T07:00:00Z' },
  });

  assert.ok(cand);
  assert.equal(cand.externalCalendarEventId, 'gcal_evt_123');
  assert.equal(cand.courseCode, '0300141');
  assert.equal(cand.type, 'moed_a');
  assert.equal(cand.date, '2027-01-20');
  assert.equal(cand.time, '09:00');
  assert.equal(cand.status, 'scheduled');

  const matched = matchExamCandidates([cand], [sampleCourse], []);
  assert.equal(matched.length, 1);
  assert.equal(matched[0]!.matchedCourseId, 'c-calc');
  assert.equal(matched[0]!.matchMethod, 'course_code');
  assert.equal(matched[0]!.action, 'create');
});

test('isLikelyExamCalendarEvent filters personal events while keeping exams and course-matched events', () => {
  assert.equal(
    isLikelyExamCalendarEvent({ summary: 'Dentist appointment' }, [sampleCourse]),
    false,
  );
  assert.equal(
    isLikelyExamCalendarEvent({ summary: 'Linear Algebra Moed A' }, [sampleCourse]),
    true,
  );
  assert.equal(
    isLikelyExamCalendarEvent({ summary: 'מבחן 0300141' }, [sampleCourse]),
    true,
  );
  assert.equal(
    isLikelyExamCalendarEvent({ summary: 'Calculus 1A Review' }, [sampleCourse]),
    true,
  );
});

test('selectDefaultCalendarId prefers saved calendar, then dedicated Exams calendar, then Primary', () => {
  const calendars = [
    { id: 'primary', summary: 'shalevnoam18@gmail.com', primary: true },
    { id: 'exams-id', summary: 'SCE Exams', primary: false },
    { id: 'holidays', summary: 'Holidays in Israel', primary: false },
  ];

  assert.equal(isDedicatedExamCalendarName('SCE Exams'), true);
  assert.equal(isDedicatedExamCalendarName('מבחנים סמסטר א'), true);
  assert.equal(isDedicatedExamCalendarName('shalevnoam18@gmail.com'), false);

  assert.equal(selectDefaultCalendarId(calendars, null), 'exams-id');
  assert.equal(selectDefaultCalendarId(calendars, 'Holidays in Israel'), 'holidays');
  assert.equal(
    selectDefaultCalendarId([calendars[0]!, calendars[2]!], null),
    'primary',
  );
});
