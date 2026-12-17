import type { ResourceAssignment, ResourceProgress } from '../types';
import {
  computeAssignmentCompletion,
  getEffectiveTargetDurationSeconds,
  mergeIntervals,
  type Interval,
} from '../playback/watchedIntervals';

export interface WorkloadSummary {
  /** Sum of all active assignments with known duration (may include shared videos). */
  totalAssignedSeconds: number;
  /** Deduplicated unique video seconds (unions overlapping segments of the same YouTube video). */
  uniqueVideoSeconds: number;
  /** Remaining essential video seconds at 1x speed (deduplicated across shared videos). */
  remainingEssentialSeconds: number;
  /** Remaining essential seconds divided by selected playback speed. */
  speedAdjustedRemainingEssentialSeconds: number;
  /** Remaining total seconds (essential + recommended, plus optional if enabled) at 1x speed. */
  remainingAllSeconds: number;
  /** Remaining total seconds divided by selected playback speed. */
  speedAdjustedRemainingAllSeconds: number;
  /** Count of active assignments whose duration is unknown (tracked separately, never fabricated). */
  unknownDurationCount: number;
  /** Count of essential assignments whose duration is unknown. */
  unknownEssentialDurationCount: number;
  /** Playback speed used for speed-adjusted figures. */
  playbackSpeed: number;
}

export interface ExamDailyPace {
  daysRemaining: number;
  remainingEssentialMinutesAtSpeed: number;
  minutesPerDayAtSpeed: number;
  unknownEssentialCount: number;
  playbackSpeed: number;
}

function getAssignmentInterval(assignment: ResourceAssignment): Interval | null {
  const dur = getEffectiveTargetDurationSeconds(assignment.currentTarget);
  if (dur === null || dur <= 0) return null;
  const start = assignment.currentTarget.startSeconds ?? 0;
  const end =
    assignment.currentTarget.endSeconds !== null && assignment.currentTarget.endSeconds > start
      ? assignment.currentTarget.endSeconds
      : start + dur;
  return [start, end];
}

function computeDeduplicatedSeconds(assignments: readonly ResourceAssignment[]): number {
  const byVideoId = new Map<string, Interval[]>();
  let nonYouTubeSeconds = 0;

  for (const a of assignments) {
    const interval = getAssignmentInterval(a);
    if (!interval) continue;
    const vid = a.currentTarget.youtubeVideoId;
    if (vid) {
      const list = byVideoId.get(vid) ?? [];
      list.push(interval);
      byVideoId.set(vid, list);
    } else {
      nonYouTubeSeconds += interval[1] - interval[0];
    }
  }

  let youtubeSeconds = 0;
  for (const intervals of byVideoId.values()) {
    const merged = mergeIntervals(intervals);
    youtubeSeconds += merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  }
  return youtubeSeconds + nonYouTubeSeconds;
}

/**
 * Computes honest speed-adjusted academic workload:
 * - Deduplicates shared YouTube video segments via interval union
 * - Never fabricates durations for unknown-length videos (counts them separately)
 * - Adjusts remaining viewing time by the chosen playback speed (1x - 2x)
 */
export function computeWorkloadSummary(input: {
  assignments: readonly ResourceAssignment[];
  resourceProgressByKey: ReadonlyMap<string, ResourceProgress>;
  playbackSpeed: number;
  includeOptional?: boolean;
}): WorkloadSummary {
  const speed = input.playbackSpeed > 0 ? input.playbackSpeed : 1;
  const active = input.assignments.filter((a) => !a.isArchived);
  const included = input.includeOptional
    ? active
    : active.filter((a) => a.priority !== 'optional');

  let totalAssignedSeconds = 0;
  let unknownDurationCount = 0;
  let unknownEssentialDurationCount = 0;

  const remainingAllAssignments: ResourceAssignment[] = [];
  const remainingEssentialAssignments: ResourceAssignment[] = [];

  for (const a of included) {
    const dur = getEffectiveTargetDurationSeconds(a.currentTarget);
    const key = `${a.id}::${a.currentTarget.targetRevisionId}`;
    const progress = input.resourceProgressByKey.get(key);
    const completion = computeAssignmentCompletion(a.currentTarget, progress);

    if (dur === null) {
      unknownDurationCount += 1;
      if (a.priority === 'essential' && !completion.isComplete) {
        unknownEssentialDurationCount += 1;
      }
      continue;
    }

    totalAssignedSeconds += dur;
    if (!completion.isComplete) {
      remainingAllAssignments.push(a);
      if (a.priority === 'essential') {
        remainingEssentialAssignments.push(a);
      }
    }
  }

  const uniqueVideoSeconds = computeDeduplicatedSeconds(included);

  // Subtract already watched seconds (clamped per assignment) for remaining estimates
  const calcRemainingSeconds = (list: ResourceAssignment[]): number => {
    const rawDedup = computeDeduplicatedSeconds(list);
    // Subtract unique watched seconds per video/assignment conservatively
    let watchedCredit = 0;
    const watchedByVid = new Map<string, Interval[]>();
    for (const a of list) {
      const key = `${a.id}::${a.currentTarget.targetRevisionId}`;
      const prog = input.resourceProgressByKey.get(key);
      if (!prog || prog.watchedIntervals.length === 0) continue;
      const vid = a.currentTarget.youtubeVideoId;
      if (vid) {
        const arr = watchedByVid.get(vid) ?? [];
        arr.push(...prog.watchedIntervals);
        watchedByVid.set(vid, arr);
      } else {
        const comp = computeAssignmentCompletion(a.currentTarget, prog);
        watchedCredit += comp.watchedSeconds;
      }
    }
    for (const intervals of watchedByVid.values()) {
      watchedCredit += mergeIntervals(intervals).reduce((s, [a, b]) => s + (b - a), 0);
    }
    return Math.max(0, rawDedup - watchedCredit);
  };

  const remainingEssentialSeconds = calcRemainingSeconds(remainingEssentialAssignments);
  const remainingAllSeconds = calcRemainingSeconds(remainingAllAssignments);

  return {
    totalAssignedSeconds,
    uniqueVideoSeconds,
    remainingEssentialSeconds,
    speedAdjustedRemainingEssentialSeconds: Math.round(remainingEssentialSeconds / speed),
    remainingAllSeconds,
    speedAdjustedRemainingAllSeconds: Math.round(remainingAllSeconds / speed),
    unknownDurationCount,
    unknownEssentialDurationCount,
    playbackSpeed: speed,
  };
}

/**
 * Computes honest daily study pace target before an exam.
 */
export function computeExamDailyPace(
  workload: WorkloadSummary,
  daysUntilExam: number,
): ExamDailyPace {
  const effectiveDays = Math.max(1, Math.floor(daysUntilExam));
  const remainingEssentialMinutesAtSpeed = Math.ceil(
    workload.speedAdjustedRemainingEssentialSeconds / 60,
  );
  const minutesPerDayAtSpeed =
    remainingEssentialMinutesAtSpeed > 0
      ? Math.ceil(remainingEssentialMinutesAtSpeed / effectiveDays)
      : 0;

  return {
    daysRemaining: Math.max(0, Math.floor(daysUntilExam)),
    remainingEssentialMinutesAtSpeed,
    minutesPerDayAtSpeed,
    unknownEssentialCount: workload.unknownEssentialDurationCount,
    playbackSpeed: workload.playbackSpeed,
  };
}

export function formatDurationCompact(totalSeconds: number, lang: 'en' | 'he' = 'en'): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const totalMinutes = Math.round(safe / 60);
  if (totalMinutes < 60) {
    return lang === 'he' ? `${totalMinutes} דק׳` : `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (mins === 0) {
    return lang === 'he' ? `${hours} שע׳` : `${hours}h`;
  }
  return lang === 'he' ? `${hours} שע׳ ${mins} דק׳` : `${hours}h ${mins}m`;
}
