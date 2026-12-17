import React, { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  updateTopicMetadata,
  updateTopicProgress,
} from '../storage/repositories/academicRepo';
import type {
  ExamImportance,
  MasteryLevel,
  PracticeLevel,
  TopicDifficulty,
} from '../domain/types';

export interface QuickProgressControlsProps {
  courseInstanceId: string;
  topicId: string;
  masteryLevel: MasteryLevel;
  practiceLevel: PracticeLevel;
  difficulty?: TopicDifficulty | null;
  examImportance?: ExamImportance | null;
  showDifficultyAndImportance?: boolean;
  compact?: boolean;
  onUpdated?: () => void;
}

const MASTERY_BORDER_CLASS: Record<MasteryLevel, string> = {
  0: 'border-[#2A3441] text-[#9AA5B4]',
  1: 'border-[#7F1D1D] text-[#FCA5A5]',
  2: 'border-[#78350F] text-[#FCD34D]',
  3: 'border-[#1E3A8A] text-[#93C5FD]',
  4: 'border-[#14532D] bg-[#0D1E16] text-[#6EE7B7]',
};

/**
 * Low-friction Mastery (0-4) and Practice (0-3) controls with immediate feedback,
 * subtle mastery-upgrade microinteraction, and 1-click Undo.
 * Optional Difficulty (1-3) and Exam Importance (1-3) ratings remain strictly independent of mastery.
 */
export function QuickProgressControls({
  courseInstanceId,
  topicId,
  masteryLevel,
  practiceLevel,
  difficulty = null,
  examImportance = null,
  showDifficultyAndImportance = false,
  compact = false,
  onUpdated,
}: QuickProgressControlsProps) {
  const { t, lang, showToast } = useApp();
  const [justUpgraded, setJustUpgraded] = useState(false);
  const [undoState, setUndoState] = useState<{
    prevMastery: MasteryLevel;
    prevPractice: PracticeLevel;
  } | null>(null);

  async function handleMasteryChange(next: MasteryLevel) {
    const prevMastery = masteryLevel;
    const prevPractice = practiceLevel;
    await updateTopicProgress(courseInstanceId, topicId, { masteryLevel: next });
    setUndoState({ prevMastery, prevPractice });

    if (next > prevMastery) {
      setJustUpgraded(true);
      window.setTimeout(() => setJustUpgraded(false), 450);
      if (next === 4) {
        showToast(
          lang === 'he' ? 'שליטה מלאה בנושא נרשמה' : 'Topic marked as Mastered',
          'success',
        );
      }
    }

    onUpdated?.();
  }

  async function handlePracticeChange(next: PracticeLevel) {
    const prevMastery = masteryLevel;
    const prevPractice = practiceLevel;
    await updateTopicProgress(courseInstanceId, topicId, { practiceLevel: next });
    setUndoState({ prevMastery, prevPractice });
    onUpdated?.();
  }

  async function handleUndo() {
    if (!undoState) return;
    await updateTopicProgress(courseInstanceId, topicId, {
      masteryLevel: undoState.prevMastery,
      practiceLevel: undoState.prevPractice,
    });
    setUndoState(null);
    onUpdated?.();
  }

  const diffLabels =
    lang === 'he'
      ? { 1: 'קל', 2: 'בינוני', 3: 'קשה' }
      : { 1: 'Easy', 2: 'Moderate', 3: 'Hard' };
  const impLabels =
    lang === 'he'
      ? { 1: 'נמוכה', 2: 'רגילה', 3: 'גבוהה' }
      : { 1: 'Low', 2: 'Standard', 3: 'High' };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="inline-flex items-center gap-1.5 text-xs text-[#9AA5B4]">
        <span>{t.courses.masteryLabel}</span>
        <select
          aria-label={t.courses.masteryLabel}
          value={masteryLevel}
          onChange={(e) => void handleMasteryChange(Number(e.target.value) as MasteryLevel)}
          className={`min-h-[34px] sm:min-h-[30px] rounded-md border bg-[#0D1117] px-2 ${
            compact ? 'py-1 text-xs' : 'py-1.5 text-xs'
          } font-medium cursor-pointer transition-colors ${MASTERY_BORDER_CLASS[masteryLevel]} ${
            justUpgraded ? 'animate-mastery-pop' : ''
          }`}
        >
          {([0, 1, 2, 3, 4] as MasteryLevel[]).map((lvl) => (
            <option key={lvl} value={lvl} className="bg-[#0D1117] text-[#F0F4F8]">
              {t.mastery[lvl]}
            </option>
          ))}
        </select>
      </label>

      <label className="inline-flex items-center gap-1.5 text-xs text-[#9AA5B4]">
        <span>{t.courses.practiceLabel}</span>
        <select
          aria-label={t.courses.practiceLabel}
          value={practiceLevel}
          onChange={(e) => void handlePracticeChange(Number(e.target.value) as PracticeLevel)}
          className={`min-h-[34px] sm:min-h-[30px] rounded-md border border-[#2A3441] bg-[#0D1117] px-2 ${
            compact ? 'py-1 text-xs' : 'py-1.5 text-xs'
          } text-[#F0F4F8] cursor-pointer`}
        >
          {([0, 1, 2, 3] as PracticeLevel[]).map((lvl) => (
            <option key={lvl} value={lvl}>
              {t.practice[lvl]}
            </option>
          ))}
        </select>
      </label>

      {showDifficultyAndImportance && (
        <>
          <label className="inline-flex items-center gap-1.5 text-xs text-[#8B98A8]">
            <span>{lang === 'he' ? 'קושי' : 'Difficulty'}</span>
            <select
              aria-label={lang === 'he' ? 'רמת קושי' : 'Topic difficulty'}
              value={difficulty ?? ''}
              onChange={(e) =>
                void updateTopicMetadata(topicId, {
                  difficulty: e.target.value ? (Number(e.target.value) as TopicDifficulty) : null,
                })
              }
              className="min-h-[34px] sm:min-h-[30px] rounded-md border border-[#2A3441] bg-[#0D1117] px-2 py-1 text-xs text-[#C9D3DF] cursor-pointer"
            >
              <option value="">—</option>
              <option value="1">{diffLabels[1]}</option>
              <option value="2">{diffLabels[2]}</option>
              <option value="3">{diffLabels[3]}</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#8B98A8]">
            <span>{lang === 'he' ? 'חשיבות למבחן' : 'Exam Importance'}</span>
            <select
              aria-label={lang === 'he' ? 'חשיבות למבחן' : 'Exam importance'}
              value={examImportance ?? ''}
              onChange={(e) =>
                void updateTopicMetadata(topicId, {
                  examImportance: e.target.value
                    ? (Number(e.target.value) as ExamImportance)
                    : null,
                })
              }
              className="min-h-[34px] sm:min-h-[30px] rounded-md border border-[#2A3441] bg-[#0D1117] px-2 py-1 text-xs text-[#C9D3DF] cursor-pointer"
            >
              <option value="">—</option>
              <option value="1">{impLabels[1]}</option>
              <option value="2">{impLabels[2]}</option>
              <option value="3">{impLabels[3]}</option>
            </select>
          </label>
        </>
      )}

      {undoState && (
        <button
          type="button"
          onClick={() => void handleUndo()}
          className="inline-flex min-h-[34px] sm:min-h-[30px] items-center gap-1 rounded-md border border-[#2A3441] bg-[#1E2631] px-2.5 py-1 text-[11px] font-medium text-[#93C5FD] hover:text-white cursor-pointer"
        >
          <Undo2 className="h-3 w-3" />
          <span>{lang === 'he' ? 'ביטול' : 'Undo'}</span>
        </button>
      )}
    </div>
  );
}
