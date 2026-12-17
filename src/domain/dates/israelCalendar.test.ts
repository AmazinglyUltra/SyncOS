import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calendarDaysBetween,
  DEFAULT_ISRAEL_TIMEZONE,
  getExamCountdown,
  getTodayInTimeZone,
  isExamActiveInCountdown,
  isValidCalendarDate,
  sortExamsChronologically,
} from './israelCalendar';
import type { ExamRecord } from '../types';

test('validates strict calendar dates including leap years', () => {
  assert.equal(isValidCalendarDate('2027-01-31'), true);
  assert.equal(isValidCalendarDate('2028-02-29'), true);
  assert.equal(isValidCalendarDate('2027-02-29'), false);
  assert.equal(isValidCalendarDate('2027-13-01'), false);
  assert.equal(isValidCalendarDate('2027-04-31'), false);
  assert.equal(isValidCalendarDate('31-01-2027'), false);
});

test('computes Asia/Jerusalem midnight boundary accurately regardless of UTC offset', () => {
  // 2027-01-12 22:30 UTC is 2027-01-13 00:30 in Israel (UTC+2 winter time)
  const israelAfterMidnight = new Date('2027-01-12T22:30:00.000Z');
  assert.equal(getTodayInTimeZone(israelAfterMidnight, DEFAULT_ISRAEL_TIMEZONE), '2027-01-13');

  const countdown = getExamCountdown('2027-01-13', israelAfterMidnight, DEFAULT_ISRAEL_TIMEZONE);
  assert.equal(countdown.state, 'today');
  assert.equal(countdown.daysRemaining, 0);

  // 2027-01-12 21:30 UTC is still 2027-01-12 23:30 in Israel
  const israelBeforeMidnight = new Date('2027-01-12T21:30:00.000Z');
  const countdownBefore = getExamCountdown(
    '2027-01-13',
    israelBeforeMidnight,
    DEFAULT_ISRAEL_TIMEZONE,
  );
  assert.equal(countdownBefore.state, 'upcoming');
  assert.equal(countdownBefore.daysRemaining, 1);
});

test('calendar day arithmetic is immune to DST spring-forward and fall-back transitions', () => {
  // Israel DST shifts in late March and late October
  assert.equal(calendarDaysBetween('2027-03-25', '2027-03-28'), 3);
  assert.equal(calendarDaysBetween('2027-10-29', '2027-11-02'), 4);
  assert.equal(calendarDaysBetween('2027-01-31', '2027-01-20'), -11);
});

test('Moed B remains opt-in and never appears in active countdown unless explicitly selected', () => {
  const baseExam: ExamRecord = {
    id: 'ex-1',
    courseInstanceId: 'c-1',
    type: 'moed_b',
    date: '2027-02-14',
    time: '09:00',
    moedBAttending: false,
    isCompleted: false,
    completedAt: null,
    revision: 1,
    updatedAt: '2026-12-16T00:00:00.000Z',
    deletedAt: null,
  };

  assert.equal(isExamActiveInCountdown(baseExam), false);
  assert.equal(isExamActiveInCountdown({ ...baseExam, moedBAttending: true }), true);
  assert.equal(
    isExamActiveInCountdown({ ...baseExam, moedBAttending: true, isCompleted: true }),
    false,
  );
  assert.equal(
    isExamActiveInCountdown({ ...baseExam, type: 'moed_a', moedBAttending: false }),
    true,
  );
});

test('sorts exams chronologically by date then time', () => {
  const mk = (id: string, date: string, time: string | null): ExamRecord => ({
    id,
    courseInstanceId: 'c-1',
    type: 'moed_a',
    date,
    time,
    moedBAttending: false,
    isCompleted: false,
    completedAt: null,
    revision: 1,
    updatedAt: '2026-12-16T00:00:00.000Z',
    deletedAt: null,
  });

  const sorted = sortExamsChronologically([
    mk('b', '2027-01-31', '14:00'),
    mk('c', '2027-01-13', null),
    mk('a', '2027-01-31', '09:00'),
  ]);
  assert.deepEqual(
    sorted.map((e) => e.id),
    ['c', 'a', 'b'],
  );
});
