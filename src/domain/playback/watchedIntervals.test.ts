import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendPlaybackSample,
  clipIntervalsToSegment,
  computeAssignmentCompletion,
  computeUniqueWatchedSeconds,
  mergeIntervals,
} from './watchedIntervals';

test('mergeIntervals unions overlapping and adjacent segments without double counting', () => {
  const merged = mergeIntervals([
    [10, 40],
    [35, 70],
    [70, 90],
    [120, 150],
    [5, 5], // invalid zero-length
    [30, 20], // invalid inverted
  ]);
  assert.deepEqual(merged, [
    [10, 90],
    [120, 150],
  ]);
  assert.equal(computeUniqueWatchedSeconds(merged), 110);
});

test('clipIntervalsToSegment clips watched time to assigned segment bounds', () => {
  const clipped = clipIntervalsToSegment(
    [
      [0, 60],
      [100, 250],
    ],
    30,
    180,
  );
  assert.deepEqual(clipped, [
    [30, 60],
    [100, 180],
  ]);
  assert.equal(computeUniqueWatchedSeconds(clipped), 110);
});

test('computeAssignmentCompletion respects 90% threshold and manual overrides without faking intervals', () => {
  const target = { durationSeconds: 1000, startSeconds: null, endSeconds: null };

  const below = computeAssignmentCompletion(target, {
    watchedIntervals: [[0, 890]],
    manualOverride: 'auto',
  });
  assert.equal(below.isComplete, false);
  assert.equal(below.source, 'incomplete');
  assert.equal(below.watchedSeconds, 890);

  const atThreshold = computeAssignmentCompletion(target, {
    watchedIntervals: [[0, 900]],
    manualOverride: 'auto',
  });
  assert.equal(atThreshold.isComplete, true);
  assert.equal(atThreshold.source, 'watched_threshold');

  const manualDone = computeAssignmentCompletion(target, {
    watchedIntervals: [],
    manualOverride: 'manual_complete',
  });
  assert.equal(manualDone.isComplete, true);
  assert.equal(manualDone.watchedSeconds, 0);
  assert.equal(manualDone.source, 'manual_complete');

  const manualUndo = computeAssignmentCompletion(target, {
    watchedIntervals: [[0, 980]],
    manualOverride: 'manual_incomplete',
  });
  assert.equal(manualUndo.isComplete, false);
  assert.equal(manualUndo.source, 'manual_incomplete');
});

test('appendPlaybackSample ignores seek jumps and backward scrubs', () => {
  const afterNormal = appendPlaybackSample([[0, 20]], 20, 24, 1);
  assert.deepEqual(afterNormal, [[0, 24]]);

  // Seek jump of +300 seconds must NOT be counted as watched
  const afterSeek = appendPlaybackSample(afterNormal, 24, 324, 1);
  assert.deepEqual(afterSeek, [[0, 24]]);

  // Fast 2x playback sample of 12 seconds is accepted
  const after2x = appendPlaybackSample(afterNormal, 24, 36, 2);
  assert.deepEqual(after2x, [[0, 36]]);
});
