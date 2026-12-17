import type { AssignmentTarget, ManualCompletionOverride, ResourceProgress } from '../types';

export type Interval = [number, number];

export const DEFAULT_COMPLETION_THRESHOLD = 0.9;
const MAX_SAMPLE_GAP_SECONDS = 8;

/**
 * Merges overlapping or adjacent [start, end) watched intervals into sorted disjoint intervals.
 * Discards invalid, negative-length, or zero-length intervals.
 */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const valid: Interval[] = [];
  for (const raw of intervals) {
    if (!Array.isArray(raw) || raw.length < 2) continue;
    const start = Math.max(0, Math.floor(Number(raw[0])));
    const end = Math.max(0, Math.floor(Number(raw[1])));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    valid.push([start, end]);
  }
  if (valid.length === 0) return [];
  valid.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));

  const merged: Interval[] = [valid[0]!];
  for (let i = 1; i < valid.length; i += 1) {
    const [s, e] = valid[i]!;
    const last = merged[merged.length - 1]!;
    if (s <= last[1]) {
      if (e > last[1]) last[1] = e;
    } else {
      merged.push([s, e]);
    }
  }
  return merged;
}

/**
 * Clips intervals strictly to an optional [segmentStart, segmentEnd) window.
 */
export function clipIntervalsToSegment(
  intervals: readonly Interval[],
  segmentStart: number | null,
  segmentEnd: number | null,
): Interval[] {
  const minBound = segmentStart !== null && Number.isFinite(segmentStart) ? Math.max(0, segmentStart) : 0;
  const maxBound =
    segmentEnd !== null && Number.isFinite(segmentEnd) && segmentEnd > minBound ? segmentEnd : null;

  const clipped: Interval[] = [];
  for (const [s, e] of mergeIntervals(intervals)) {
    const cs = Math.max(s, minBound);
    const ce = maxBound !== null ? Math.min(e, maxBound) : e;
    if (ce > cs) clipped.push([cs, ce]);
  }
  return clipped;
}

/**
 * Computes total unique seconds covered by a set of intervals (never double-counting replays).
 */
export function computeUniqueWatchedSeconds(
  intervals: readonly Interval[],
  segmentStart: number | null = null,
  segmentEnd: number | null = null,
): number {
  const clipped = clipIntervalsToSegment(intervals, segmentStart, segmentEnd);
  return clipped.reduce((sum, [s, e]) => sum + (e - s), 0);
}

/**
 * Computes effective target duration (honoring segment bounds if defined).
 * Returns null if duration is unknown — never invents a 0-second completion.
 */
export function getEffectiveTargetDurationSeconds(target: Pick<AssignmentTarget, 'durationSeconds' | 'startSeconds' | 'endSeconds'>): number | null {
  if (
    target.startSeconds !== null &&
    target.endSeconds !== null &&
    target.endSeconds > target.startSeconds
  ) {
    return target.endSeconds - target.startSeconds;
  }
  if (target.durationSeconds !== null && target.durationSeconds > 0) {
    if (target.startSeconds !== null && target.startSeconds > 0 && target.startSeconds < target.durationSeconds) {
      return target.durationSeconds - target.startSeconds;
    }
    return target.durationSeconds;
  }
  return null;
}

export interface AssignmentCompletionState {
  isComplete: boolean;
  watchedSeconds: number;
  effectiveDurationSeconds: number | null;
  watchedRatio: number | null; // 0..1 when duration is known, else null
  source: 'manual_complete' | 'manual_incomplete' | 'watched_threshold' | 'incomplete';
}

/**
 * Determines resource completion transparently:
 * - Manual override ('manual_complete' | 'manual_incomplete') wins without inventing fake watch intervals.
 * - Otherwise, completion requires unique watched time >= 90% of known target duration.
 */
export function computeAssignmentCompletion(
  target: Pick<AssignmentTarget, 'durationSeconds' | 'startSeconds' | 'endSeconds'>,
  progress: Pick<ResourceProgress, 'watchedIntervals' | 'manualOverride'> | null | undefined,
  threshold: number = DEFAULT_COMPLETION_THRESHOLD,
): AssignmentCompletionState {
  const effectiveDurationSeconds = getEffectiveTargetDurationSeconds(target);
  const intervals = progress?.watchedIntervals ?? [];
  const watchedSeconds = computeUniqueWatchedSeconds(
    intervals,
    target.startSeconds,
    target.endSeconds,
  );
  const watchedRatio =
    effectiveDurationSeconds !== null && effectiveDurationSeconds > 0
      ? Math.min(1, watchedSeconds / effectiveDurationSeconds)
      : null;

  const override: ManualCompletionOverride = progress?.manualOverride ?? 'auto';
  if (override === 'manual_complete') {
    return {
      isComplete: true,
      watchedSeconds,
      effectiveDurationSeconds,
      watchedRatio,
      source: 'manual_complete',
    };
  }
  if (override === 'manual_incomplete') {
    return {
      isComplete: false,
      watchedSeconds,
      effectiveDurationSeconds,
      watchedRatio,
      source: 'manual_incomplete',
    };
  }
  if (watchedRatio !== null && watchedRatio >= threshold) {
    return {
      isComplete: true,
      watchedSeconds,
      effectiveDurationSeconds,
      watchedRatio,
      source: 'watched_threshold',
    };
  }
  return {
    isComplete: false,
    watchedSeconds,
    effectiveDurationSeconds,
    watchedRatio,
    source: 'incomplete',
  };
}

/**
 * Safely appends a continuous playback sample [prevTime, currentTime] only when playback
 * progressed smoothly forward (preventing seek-jumps from counting as watched).
 */
export function appendPlaybackSample(
  existing: readonly Interval[],
  prevTimeSeconds: number,
  currentTimeSeconds: number,
  playbackRate: number = 1,
): Interval[] {
  if (!Number.isFinite(prevTimeSeconds) || !Number.isFinite(currentTimeSeconds)) {
    return mergeIntervals(existing);
  }
  const delta = currentTimeSeconds - prevTimeSeconds;
  const maxAllowedDelta = Math.max(MAX_SAMPLE_GAP_SECONDS, MAX_SAMPLE_GAP_SECONDS * Math.max(1, playbackRate));
  if (delta <= 0 || delta > maxAllowedDelta) {
    return mergeIntervals(existing);
  }
  return mergeIntervals([...existing, [Math.floor(prevTimeSeconds), Math.ceil(currentTimeSeconds)]]);
}
