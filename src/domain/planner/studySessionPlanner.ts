import {
  DEFAULT_ISRAEL_TIMEZONE,
  getExamCountdown,
  isExamActiveInCountdown,
} from '../dates/israelCalendar';
import { getExamScopedTopics } from '../coverage/coverageEngine';
import type {
  CourseInstance,
  ExamRecord,
  ModuleRecord,
  ResourceAssignment,
  ResourceProgress,
  RevisionFlag,
  StudySessionState,
  StudySessionTask,
  TopicProgress,
  TopicRecord,
} from '../types';

export interface GenerateStudySessionInput {
  targetMinutes: number;
  examId?: string | null;
  activeSemesterId?: string | null;
  courses: CourseInstance[];
  modules: ModuleRecord[];
  topics: TopicRecord[];
  topicProgress: TopicProgress[];
  assignments: ResourceAssignment[];
  resourceProgress: ResourceProgress[];
  exams: ExamRecord[];
  revisionFlags: RevisionFlag[];
  playbackSpeed?: number;
  favoriteLecturers?: string[];
  excludeTopicIds?: string[];
  now?: Date;
  timezone?: string;
}

const DEFAULT_PRACTICE_MINUTES_BY_LEVEL: Record<number, number> = {
  0: 20, // Not attempted
  1: 15, // Attempted
  2: 15, // Solved with assistance
  3: 10, // Solved independently (quick review)
};

function isAssignmentCompleted(
  assignment: ResourceAssignment,
  progressMap: Map<string, ResourceProgress>,
): boolean {
  const key = `${assignment.id}::${assignment.currentTarget.targetRevisionId}`;
  const rp = progressMap.get(key);
  if (!rp) return false;
  if (rp.manualOverride === 'manual_complete') return true;
  if (rp.manualOverride === 'manual_incomplete') return false;
  return false;
}

/**
 * Deterministic, explainable "What should I study now?" planner.
 * Requires zero AI inference. Distinguishes actual video duration (speed-adjusted when known)
 * from estimated practice time, respects prerequisites, exam urgency, syllabus coverage,
 * difficulty, exam importance, revision flags, and time since last review.
 */
export function generateStudySessionPlan(input: GenerateStudySessionInput): StudySessionState {
  const targetMinutes = Math.max(10, Math.min(360, Math.round(input.targetMinutes)));
  const now = input.now ?? new Date();
  const tz = input.timezone ?? DEFAULT_ISRAEL_TIMEZONE;
  const speed = input.playbackSpeed && input.playbackSpeed > 0 ? input.playbackSpeed : 1;
  const excludeSet = new Set(input.excludeTopicIds ?? []);
  const favSet = new Set((input.favoriteLecturers ?? []).map((f) => f.toLowerCase()));

  const activeCourses = input.courses.filter((c) => c.deletedAt === null && !c.isArchived);
  const courseMap = new Map(activeCourses.map((c) => [c.id, c]));
  const topicProgressMap = new Map(input.topicProgress.map((p) => [p.topicId, p]));
  const resourceProgressMap = new Map(
    input.resourceProgress.map((rp) => [`${rp.assignmentId}::${rp.targetRevisionId}`, rp]),
  );

  // Flagged topics awaiting revision
  const flaggedTopicSet = new Set(
    input.revisionFlags
      .filter((f) => f.deletedAt === null && !f.isReviewed && f.targetKind === 'topic')
      .map((f) => f.targetId),
  );

  // Map earliest active upcoming exam per course
  const nextExamByCourse = new Map<string, { exam: ExamRecord; daysRemaining: number }>();
  for (const ex of input.exams) {
    if (!isExamActiveInCountdown(ex)) continue;
    const cd = getExamCountdown(ex.date, now, tz);
    if (cd.daysRemaining < 0) continue;
    const existing = nextExamByCourse.get(ex.courseInstanceId);
    if (!existing || cd.daysRemaining < existing.daysRemaining) {
      nextExamByCourse.set(ex.courseInstanceId, { exam: ex, daysRemaining: cd.daysRemaining });
    }
  }

  // Determine candidate topics (either scoped to a selected exam, or across active courses)
  let candidateTopics: TopicRecord[] = [];
  const focusedExam = input.examId
    ? input.exams.find((e) => e.id === input.examId && e.deletedAt === null) ?? null
    : null;

  if (focusedExam) {
    const cMods = input.modules.filter((m) => m.courseInstanceId === focusedExam.courseInstanceId);
    const cTopics = input.topics.filter((t) => t.courseInstanceId === focusedExam.courseInstanceId);
    candidateTopics = getExamScopedTopics(focusedExam, cMods, cTopics);
  } else {
    const preferredCourses = input.activeSemesterId
      ? activeCourses.filter((c) => c.semesterId === input.activeSemesterId)
      : activeCourses;
    const poolCourses = preferredCourses.length > 0 ? preferredCourses : activeCourses;
    const poolIds = new Set(poolCourses.map((c) => c.id));
    candidateTopics = input.topics.filter(
      (t) =>
        !t.isArchived &&
        poolIds.has(t.courseInstanceId) &&
        t.coverageStatus !== 'outside_syllabus',
    );
  }

  candidateTopics = candidateTopics.filter((t) => !excludeSet.has(t.id) && courseMap.has(t.courseInstanceId));

  // Build prerequisite dependency counts so foundational unmastered prerequisites are boosted
  const candidateById = new Map(candidateTopics.map((t) => [t.id, t]));
  const unblocksDependentCount = new Map<string, number>();
  for (const tp of candidateTopics) {
    for (const prereqId of tp.prerequisiteTopicIds) {
      if (candidateById.has(prereqId)) {
        const prereqMastery = topicProgressMap.get(prereqId)?.masteryLevel ?? 0;
        if (prereqMastery < 3) {
          unblocksDependentCount.set(prereqId, (unblocksDependentCount.get(prereqId) ?? 0) + 1);
        }
      }
    }
  }

  interface ScoredCandidate {
    task: StudySessionTask;
    score: number;
  }

  const scored: ScoredCandidate[] = [];

  for (const tp of candidateTopics) {
    const course = courseMap.get(tp.courseInstanceId)!;
    const prog = topicProgressMap.get(tp.id);
    const mastery = prog?.masteryLevel ?? 0;
    const practice = prog?.practiceLevel ?? 0;

    const reasons: string[] = [];
    const reasonsHe: string[] = [];
    let score = 10;

    // 1. Exam urgency & syllabus alignment
    const examInfo = focusedExam
      ? {
          exam: focusedExam,
          daysRemaining: Math.max(0, getExamCountdown(focusedExam.date, now, tz).daysRemaining),
        }
      : nextExamByCourse.get(tp.courseInstanceId);

    if (examInfo) {
      if (examInfo.daysRemaining <= 7) {
        score += 42;
        reasons.push(`Exam in ${examInfo.daysRemaining}d`);
        reasonsHe.push(`מבחן בעוד ${examInfo.daysRemaining} ימים`);
      } else if (examInfo.daysRemaining <= 21) {
        score += 26;
        reasons.push(`Upcoming exam (${examInfo.daysRemaining}d)`);
        reasonsHe.push(`מבחן קרוב (עוד ${examInfo.daysRemaining} ימים)`);
      } else if (examInfo.daysRemaining <= 45) {
        score += 14;
      }
    }

    // 2. Mastery gap (weak or unstudied topics prioritized; mastered + independent solved deprioritized)
    if (mastery === 1) {
      score += 36;
      reasons.push('Marked Weak mastery');
      reasonsHe.push('מסומן כשליטה חלשה');
    } else if (mastery === 0) {
      score += 28;
      reasons.push('Not studied yet');
      reasonsHe.push('טרם נלמד');
    } else if (mastery === 2) {
      score += 22;
      reasons.push('Developing understanding');
      reasonsHe.push('הבנה בתהליך');
    } else if (mastery === 3) {
      score += 8;
    } else if (mastery === 4 && practice === 3) {
      score -= 18; // Already mastered & solved independently
    }

    // 3. Practice status (practical problem-solving matters heavily for EE)
    if (practice === 0 && mastery >= 1) {
      score += 20;
      reasons.push('No practice attempted yet');
      reasonsHe.push('טרם בוצע תרגול מעשי');
    } else if (practice === 1 || practice === 2) {
      score += 14;
      reasons.push('Needs independent problem solving');
      reasonsHe.push('נדרש תרגול עצמאי');
    }

    // 4. Revision flag
    if (flaggedTopicSet.has(tp.id)) {
      score += 32;
      reasons.push('Flagged for revision');
      reasonsHe.push('מסומן לחזרה');
    }

    // 5. Exam importance & Difficulty (independent ratings)
    if (tp.examImportance === 3) {
      score += 22;
      reasons.push('High exam importance');
      reasonsHe.push('חשיבות גבוהה למבחן');
    } else if (tp.examImportance === 2) {
      score += 8;
    }
    if (tp.difficulty === 3 && mastery < 3) {
      score += 12;
      reasons.push('High difficulty topic');
      reasonsHe.push('נושא ברמת קושי גבוהה');
    }

    // 6. Prerequisite relationships: boost foundational prerequisites; slightly dampen blocked topics
    const unblocks = unblocksDependentCount.get(tp.id) ?? 0;
    if (unblocks > 0) {
      score += 24 + Math.min(12, unblocks * 4);
      reasons.push(`Prerequisite for ${unblocks} topic(s)`);
      reasonsHe.push(`דרישת קדם ל-${unblocks} נושאים`);
    }
    const unmetPrereqs = tp.prerequisiteTopicIds.filter(
      (pid) => candidateById.has(pid) && (topicProgressMap.get(pid)?.masteryLevel ?? 0) < 2,
    );
    if (unmetPrereqs.length > 0) {
      score -= 14;
    }

    // 7. Time since last review / study
    const lastTouchedIso = prog?.lastReviewedAt ?? prog?.lastStudiedAt ?? null;
    if (lastTouchedIso && mastery >= 2) {
      const daysSince = Math.floor(
        (now.getTime() - new Date(lastTouchedIso).getTime()) / (1000 * 60 * 60 * 24),
      );
      if (daysSince >= 10) {
        score += Math.min(18, Math.floor(daysSince / 2));
        reasons.push(`Last reviewed ${daysSince}d ago`);
        reasonsHe.push(`נחזר לפני ${daysSince} ימים`);
      }
    }

    // 8. Remaining essential resources & actual video duration vs estimated practice time
    const topicAssignments = input.assignments.filter(
      (a) => a.topicId === tp.id && !a.isArchived,
    );
    const unfinishedEssential = topicAssignments.filter(
      (a) => a.priority === 'essential' && !isAssignmentCompleted(a, resourceProgressMap),
    );
    // Prefer favorite lecturer when picking primary recommended resource (never hiding essential)
    const sortedCandidates = [...unfinishedEssential].sort((a, b) => {
      const aFav = a.lecturer && favSet.has(a.lecturer.toLowerCase()) ? 1 : 0;
      const bFav = b.lecturer && favSet.has(b.lecturer.toLowerCase()) ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      return a.syllabusOrder - b.syllabusOrder;
    });
    const chosenResource = sortedCandidates[0] ?? topicAssignments[0] ?? null;

    let actualVideoMinutes: number | null = null;
    if (unfinishedEssential.length > 0) {
      score += 12;
      reasons.push(`${unfinishedEssential.length} essential resource(s) remaining`);
      reasonsHe.push(`נותרו ${unfinishedEssential.length} משאבי חובה`);
      const knownDurationSec = chosenResource?.currentTarget.durationSeconds ?? null;
      if (knownDurationSec && knownDurationSec > 0) {
        const segStart = chosenResource?.currentTarget.startSeconds ?? 0;
        const segEnd = chosenResource?.currentTarget.endSeconds ?? knownDurationSec;
        const effectiveSec = Math.max(60, segEnd - segStart);
        actualVideoMinutes = Math.max(1, Math.round(effectiveSec / speed / 60));
      }
    }

    const basePractice = DEFAULT_PRACTICE_MINUTES_BY_LEVEL[practice] ?? 15;
    const difficultyAdj = tp.difficulty === 3 ? 5 : 0;
    const estimatedPracticeMinutes =
      targetMinutes <= 20 ? Math.min(15, basePractice) : basePractice + difficultyAdj;

    const totalEstimatedMinutes = (actualVideoMinutes ?? 0) + estimatedPracticeMinutes;

    if (reasons.length === 0) {
      reasons.push('Next syllabus topic to reinforce');
      reasonsHe.push('נושא הבא בסילבוס לחיזוק');
    }

    scored.push({
      score,
      task: {
        id: `task_${tp.id}`,
        courseInstanceId: course.id,
        courseTitle: course.title,
        courseTitleHe: course.titleHe,
        courseCode: course.code,
        moduleId: tp.moduleId,
        topicId: tp.id,
        topicTitle: tp.title,
        topicTitleHe: tp.titleHe,
        actualVideoMinutes,
        estimatedPracticeMinutes,
        totalEstimatedMinutes,
        reasons: reasons.slice(0, 3),
        reasonsHe: reasonsHe.slice(0, 3),
        priorityScore: score,
        primaryResourceId: chosenResource?.id ?? null,
        primaryResourceTitle: chosenResource?.title ?? null,
        status: 'pending',
      },
    });
  }

  // Deterministic sort: highest score -> earliest syllabus order -> stable topicId
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.task.topicId.localeCompare(b.task.topicId);
  });

  // Pack tasks into the requested time budget (always include at least 1 top task if any exist)
  const selectedTasks: StudySessionTask[] = [];
  let usedMinutes = 0;

  for (const item of scored) {
    const taskTime = item.task.totalEstimatedMinutes;
    if (selectedTasks.length === 0) {
      selectedTasks.push(item.task);
      usedMinutes += taskTime;
      continue;
    }
    if (usedMinutes + taskTime <= targetMinutes + 5 && selectedTasks.length < 6) {
      selectedTasks.push(item.task);
      usedMinutes += taskTime;
    }
    if (usedMinutes >= targetMinutes) break;
  }

  const timestamp = now.toISOString();
  return {
    id: `session_${now.getTime()}`,
    targetMinutes,
    examId: focusedExam?.id ?? null,
    createdAt: timestamp,
    updatedAt: timestamp,
    accepted: false,
    tasks: selectedTasks,
  };
}
