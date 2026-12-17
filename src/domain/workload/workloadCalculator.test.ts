import assert from 'node:assert/strict';
import test from 'node:test';
import type { ResourceAssignment, ResourceProgress } from '../types';
import {
  computeExamDailyPace,
  computeWorkloadSummary,
  formatDurationCompact,
} from './workloadCalculator';

function makeAssignment(overrides: {
  id: string;
  videoId?: string | null;
  durationSeconds?: number | null;
  startSeconds?: number | null;
  endSeconds?: number | null;
  priority?: 'essential' | 'recommended' | 'optional';
}): ResourceAssignment {
  return {
    id: overrides.id,
    courseInstanceId: 'c1',
    moduleId: 'm1',
    topicId: 't1',
    externalId: overrides.id,
    title: overrides.id,
    aliases: [],
    weeks: [],
    objectives: [],
    kind: 'lecture',
    priority: overrides.priority ?? 'essential',
    alternativeToAssignmentId: null,
    syllabusOrder: 0,
    currentTarget: {
      targetRevisionId: 'rev1',
      assetId: null,
      url: overrides.videoId ? `https://www.youtube.com/watch?v=${overrides.videoId}` : null,
      youtubeVideoId: overrides.videoId ?? null,
      durationSeconds: overrides.durationSeconds ?? null,
      startSeconds: overrides.startSeconds ?? null,
      endSeconds: overrides.endSeconds ?? null,
      launchOffsetSeconds: null,
      chapters: [],
      verification: 'source_checked',
      createdAt: '2026-01-01T00:00:00Z',
      archivedAt: null,
    },
    archivedTargets: [],
    origin: 'imported',
    isArchived: false,
    localOverrides: [],
  };
}

test('computeWorkloadSummary deduplicates overlapping shared YouTube video segments and applies speed', () => {
  const assignments: ResourceAssignment[] = [
    // Overlapping segments on same video: [0, 1800] and [1200, 3600] -> unique = 3600s, assigned = 4200s
    makeAssignment({ id: 'a1', videoId: 'dQw4w9WgXcQ', durationSeconds: 3600, startSeconds: 0, endSeconds: 1800 }),
    makeAssignment({ id: 'a2', videoId: 'dQw4w9WgXcQ', durationSeconds: 3600, startSeconds: 1200, endSeconds: 3600 }),
    // Unknown duration resource (must never be invented)
    makeAssignment({ id: 'a3', videoId: null, durationSeconds: null, priority: 'essential' }),
  ];

  const summary = computeWorkloadSummary({
    assignments,
    resourceProgressByKey: new Map<string, ResourceProgress>(),
    playbackSpeed: 1.5,
  });

  assert.equal(summary.totalAssignedSeconds, 4200);
  assert.equal(summary.uniqueVideoSeconds, 3600);
  assert.equal(summary.remainingEssentialSeconds, 3600);
  assert.equal(summary.speedAdjustedRemainingEssentialSeconds, 2400); // 3600 / 1.5 = 2400s (40m)
  assert.equal(summary.unknownDurationCount, 1);
  assert.equal(summary.unknownEssentialDurationCount, 1);

  const pace = computeExamDailyPace(summary, 4);
  assert.equal(pace.remainingEssentialMinutesAtSpeed, 40);
  assert.equal(pace.minutesPerDayAtSpeed, 10);
  assert.equal(pace.unknownEssentialCount, 1);
});

test('formatDurationCompact formats hours and minutes cleanly in EN and HE', () => {
  assert.equal(formatDurationCompact(2400, 'en'), '40m');
  assert.equal(formatDurationCompact(5400, 'en'), '1h 30m');
  assert.equal(formatDurationCompact(7200, 'en'), '2h');
  assert.equal(formatDurationCompact(5400, 'he'), '1 שע׳ 30 דק׳');
});
