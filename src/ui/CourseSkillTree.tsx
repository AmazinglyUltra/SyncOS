import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Focus, GitBranch, Lock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  MasteryLevel,
  ModuleRecord,
  PracticeLevel,
  TopicRecord,
} from '../domain/types';
import { QuickProgressControls } from './QuickProgressControls';
import { SegmentedProgressBar } from './Primitives';

interface CourseSkillTreeProps {
  courseId: string;
  modules: ModuleRecord[];
  topics: TopicRecord[];
  progressMap: Map<string, { mastery: MasteryLevel; practice: PracticeLevel }>;
}

const NODE_STYLE: Record<MasteryLevel, { border: string; bg: string; dot: string; glow?: string }> = {
  0: {
    border: 'border-[#F4F3EF]/[0.09] hover:border-[#F4F3EF]/[0.2]',
    bg: 'bg-[#0E1116]',
    dot: 'bg-[#76756E]',
  },
  1: {
    border: 'border-[#F87171]/40 hover:border-[#F87171]/75',
    bg: 'bg-[#1A1113]',
    dot: 'bg-[#F87171]',
  },
  2: {
    border: 'border-[#F59E0B]/40 hover:border-[#F59E0B]/75',
    bg: 'bg-[#19150E]',
    dot: 'bg-[#F59E0B]',
  },
  3: {
    border: 'border-[#38BDF8]/40 hover:border-[#38BDF8]/75',
    bg: 'bg-[#0E171E]',
    dot: 'bg-[#38BDF8]',
  },
  4: {
    border: 'border-[#C8FF2E]/45 hover:border-[#C8FF2E]/85',
    bg: 'bg-[#12180B]',
    dot: 'bg-[#C8FF2E]',
    glow: 'signal-illumination-lime',
  },
};

/**
 * Interactive Signal Curriculum Map organized by syllabus module stages.
 * Visualizes topic mastery states (0-4) with illuminated mastered nodes,
 * prerequisite readiness, and 1-click inline mastery inspection.
 */
export function CourseSkillTree({
  courseId,
  modules,
  topics,
  progressMap,
}: CourseSkillTreeProps) {
  const { t, lang } = useApp();
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);

  const topicById = useMemo(() => {
    const m = new Map<string, TopicRecord>();
    for (const tp of topics) m.set(tp.id, tp);
    return m;
  }, [topics]);

  const selectedTopic = selectedTopicId ? topicById.get(selectedTopicId) ?? null : null;

  if (modules.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Calibration Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A9A8A1]">
        <div className="flex flex-wrap items-center gap-3.5">
          {([0, 1, 2, 3, 4] as MasteryLevel[]).map((lvl) => (
            <span key={lvl} className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-[1.5px] ${NODE_STYLE[lvl].dot}`} aria-hidden="true" />
              <span>{t.mastery[lvl]}</span>
            </span>
          ))}
        </div>
        <span className="font-mono text-[11px] text-[#76756E]">
          {lang === 'he' ? 'לחץ על נושא לעדכון שליטה מהיר' : 'Select any node to update mastery inline'}
        </span>
      </div>

      {/* Interactive Inspector Bar for Selected Node */}
      {selectedTopic && (
        <div className="rounded-lg border border-[#C8FF2E]/35 bg-[#121611] p-4 space-y-3 animate-page-enter">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-sm font-semibold text-[#F4F3EF]">
                {lang === 'he' && selectedTopic.titleHe
                  ? selectedTopic.titleHe
                  : selectedTopic.title}
              </div>
              {selectedTopic.prerequisiteTopicIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#A9A8A1]">
                  <GitBranch className="h-3 w-3 text-[#C8FF2E] shrink-0" />
                  <span>{lang === 'he' ? 'דרישות קדם:' : 'Prerequisites:'}</span>
                  {selectedTopic.prerequisiteTopicIds
                    .map((pid) => topicById.get(pid))
                    .filter((p): p is TopicRecord => Boolean(p))
                    .map((prereq) => {
                      const pm = progressMap.get(prereq.id)?.mastery ?? 0;
                      const label = lang === 'he' && prereq.titleHe ? prereq.titleHe : prereq.title;
                      return (
                        <button
                          key={prereq.id}
                          type="button"
                          onClick={() => setSelectedTopicId(prereq.id)}
                          className={`underline underline-offset-2 cursor-pointer ${
                            pm >= 3 ? 'text-[#C8FF2E]' : 'text-[#F59E0B]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                </div>
              )}
            </div>

            <Link
              to={`/study/${courseId}/${selectedTopic.id}`}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#C8FF2E] px-3 py-1.5 text-xs font-semibold text-[#080A04] hover:bg-[#D6FF5C] transition-colors shrink-0"
            >
              <Focus className="h-3.5 w-3.5" />
              <span>{lang === 'he' ? 'פתיחת מצב מיקוד' : 'Open Focus Study'}</span>
            </Link>
          </div>

          <QuickProgressControls
            courseInstanceId={courseId}
            topicId={selectedTopic.id}
            masteryLevel={progressMap.get(selectedTopic.id)?.mastery ?? 0}
            practiceLevel={progressMap.get(selectedTopic.id)?.practice ?? 0}
            difficulty={selectedTopic.difficulty ?? null}
            examImportance={selectedTopic.examImportance ?? null}
            showDifficultyAndImportance
            compact
          />
        </div>
      )}

      {/* Stage-by-Stage Engineering Curriculum Map */}
      <div className="space-y-4">
        {modules.map((mod, mIdx) => {
          const modTopics = topics.filter((tp) => tp.moduleId === mod.id);
          const readyCount = modTopics.filter(
            (tp) => (progressMap.get(tp.id)?.mastery ?? 0) >= 3,
          ).length;
          const modTitle = lang === 'he' && mod.titleHe ? mod.titleHe : mod.title;

          return (
            <div
              key={mod.id}
              className="rounded-lg surface-panel signal-coord-grid p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4F3EF]/[0.07] pb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-xs font-semibold text-[#C8FF2E] tabular-nums shrink-0">
                    {String(mIdx + 1).padStart(2, '0')}
                  </span>
                  <h4 className="text-sm font-semibold text-[#F4F3EF] truncate">{modTitle}</h4>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-20 hidden sm:block">
                    <SegmentedProgressBar
                      value={readyCount}
                      max={Math.max(1, modTopics.length)}
                      segments={8}
                      tone="lime"
                    />
                  </div>
                  <span className="font-mono text-xs text-[#A9A8A1] tabular-nums">
                    {readyCount}/{modTopics.length} {lang === 'he' ? 'מוכן' : 'ready'}
                  </span>
                </div>
              </div>

              {modTopics.length === 0 ? (
                <p className="text-xs text-[#76756E]">
                  {lang === 'he' ? 'אין נושאים במודול זה.' : 'No topics in this module yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {modTopics.map((tp) => {
                    const prog = progressMap.get(tp.id) ?? {
                      mastery: 0 as MasteryLevel,
                      practice: 0 as PracticeLevel,
                    };
                    const style = NODE_STYLE[prog.mastery];
                    const isSelected = selectedTopicId === tp.id;
                    const prereqs = tp.prerequisiteTopicIds
                      .map((pid) => topicById.get(pid))
                      .filter((p): p is TopicRecord => Boolean(p));
                    const unmetPrereqCount = prereqs.filter(
                      (p) => (progressMap.get(p.id)?.mastery ?? 0) < 2,
                    ).length;
                    const title = lang === 'he' && tp.titleHe ? tp.titleHe : tp.title;

                    return (
                      <button
                        key={tp.id}
                        type="button"
                        onClick={() => setSelectedTopicId(isSelected ? null : tp.id)}
                        className={`group flex flex-col justify-between gap-2.5 rounded-md border p-3.5 text-start transition-all duration-150 cursor-pointer ${style.bg} ${style.border} ${
                          style.glow ?? ''
                        } ${isSelected ? 'ring-1 ring-[#C8FF2E] border-[#C8FF2E]' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-medium text-[#F4F3EF] leading-snug">
                            {title}
                          </span>
                          {prog.mastery === 4 ? (
                            <CheckCircle2 className="h-4 w-4 text-[#C8FF2E] shrink-0" />
                          ) : unmetPrereqCount > 0 ? (
                            <Lock
                              className="h-3.5 w-3.5 text-[#F59E0B] shrink-0"
                              aria-label={`${unmetPrereqCount} prerequisite(s) not yet developing`}
                            />
                          ) : (
                            <span
                              className={`mt-1 h-2 w-2 rounded-[1.5px] shrink-0 ${style.dot}`}
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#A9A8A1]">
                          <span className={prog.mastery === 4 ? 'text-[#C8FF2E] font-medium' : ''}>
                            {t.mastery[prog.mastery]}
                          </span>
                          {prereqs.length > 0 && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#76756E]">
                              <GitBranch className="h-3 w-3" />
                              {prereqs.length}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
