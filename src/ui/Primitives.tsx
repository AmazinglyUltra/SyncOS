import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { CourseColorToken, MasteryLevel, PracticeLevel } from '../domain/types';

export function Ltr({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={`font-mono tabular-nums ${className}`}>
      {children}
    </bdi>
  );
}

export function MetaDot() {
  return (
    <span aria-hidden="true" className="text-[#F4F3EF]/20 select-none">
      ·
    </span>
  );
}

export const COURSE_TOKEN_META: Record<
  CourseColorToken,
  { accentText: string; topGradient: string; ringBg: string; lineColor: string }
> = {
  steel: {
    accentText: 'text-[#7DD3FC]',
    topGradient: 'from-[#38BDF8]/70 via-[#38BDF8]/20 to-transparent',
    ringBg: 'bg-[#38BDF8]/12 text-[#7DD3FC]',
    lineColor: '#38BDF8',
  },
  teal: {
    accentText: 'text-[#2DD4BF]',
    topGradient: 'from-[#14B8A6]/70 via-[#14B8A6]/20 to-transparent',
    ringBg: 'bg-[#14B8A6]/12 text-[#5EEAD4]',
    lineColor: '#2DD4BF',
  },
  indigo: {
    accentText: 'text-[#A5B4FC]',
    topGradient: 'from-[#818CF8]/70 via-[#818CF8]/20 to-transparent',
    ringBg: 'bg-[#818CF8]/12 text-[#C7D2FE]',
    lineColor: '#A5B4FC',
  },
  emerald: {
    accentText: 'text-[#C8FF2E]',
    topGradient: 'from-[#C8FF2E]/75 via-[#C8FF2E]/20 to-transparent',
    ringBg: 'bg-[#C8FF2E]/12 text-[#C8FF2E]',
    lineColor: '#C8FF2E',
  },
  amber: {
    accentText: 'text-[#F59E0B]',
    topGradient: 'from-[#F59E0B]/70 via-[#F59E0B]/20 to-transparent',
    ringBg: 'bg-[#F59E0B]/12 text-[#FCD34D]',
    lineColor: '#F59E0B',
  },
  rose: {
    accentText: 'text-[#FB7185]',
    topGradient: 'from-[#F43F5E]/70 via-[#F43F5E]/20 to-transparent',
    ringBg: 'bg-[#F43F5E]/12 text-[#FDA4AF]',
    lineColor: '#FB7185',
  },
};

export const MASTERY_TEXT_COLORS: Record<MasteryLevel, string> = {
  0: 'text-[#76756E]',
  1: 'text-[#F87171]',
  2: 'text-[#F59E0B]',
  3: 'text-[#38BDF8]',
  4: 'text-[#C8FF2E]',
};

export const MASTERY_BAR_COLORS: Record<MasteryLevel, string> = {
  0: 'bg-[#F4F3EF]/[0.07]',
  1: 'bg-[#F87171]',
  2: 'bg-[#F59E0B]',
  3: 'bg-[#38BDF8]',
  4: 'bg-[#C8FF2E] shadow-[0_0_8px_rgba(200,255,46,0.35)]',
};

export const PRACTICE_TEXT_COLORS: Record<PracticeLevel, string> = {
  0: 'text-[#76756E]',
  1: 'text-[#F59E0B]',
  2: 'text-[#38BDF8]',
  3: 'text-[#34D399]',
};

/**
 * Pure helper mapping mastery counts to a fixed number of discrete telemetry segments.
 * Preserves exact segment count and prioritizes non-zero mastered/weak states visibly.
 */
export function computeMasterySegments(
  counts: Record<MasteryLevel, number>,
  total: number,
  segments = 20,
): MasteryLevel[] {
  if (total <= 0 || segments <= 0) {
    return Array.from({ length: Math.max(0, segments) }, () => 0 as MasteryLevel);
  }
  const order: MasteryLevel[] = [4, 3, 2, 1, 0];
  const raw = order.map((level) => {
    const exact = (counts[level] / total) * segments;
    const base = Math.floor(exact);
    return { level, base, frac: exact - base, count: counts[level] };
  });

  // Guarantee at least 1 segment for any non-zero mastery state if space allows
  let used = raw.reduce((sum, item) => sum + item.base, 0);
  for (const item of raw) {
    if (item.count > 0 && item.base === 0 && used < segments) {
      item.base = 1;
      item.frac = 0;
      used += 1;
    }
  }

  // Distribute remaining slots by largest fractional remainder
  let remainder = segments - used;
  if (remainder > 0) {
    const sorted = [...raw].sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < sorted.length && remainder > 0; i += 1) {
      sorted[i]!.base += 1;
      remainder -= 1;
    }
  } else if (remainder < 0) {
    const sorted = [...raw].sort((a, b) => b.base - a.base);
    for (let i = 0; i < sorted.length && remainder < 0; i += 1) {
      if (sorted[i]!.base > 1) {
        sorted[i]!.base -= 1;
        remainder += 1;
      }
    }
  }

  const out: MasteryLevel[] = [];
  for (const item of raw) {
    for (let i = 0; i < item.base; i += 1) {
      out.push(item.level);
    }
  }
  return out.slice(0, segments);
}

export function MasteryDistributionBar({
  counts,
  total,
  segments = 20,
}: {
  counts: Record<MasteryLevel, number>;
  total: number;
  segments?: number;
}) {
  const cells = computeMasterySegments(counts, total, segments);

  return (
    <div
      className="grid w-full gap-[3px]"
      style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
      role="img"
      aria-label={`Mastery distribution: ${counts[4]} mastered, ${counts[3]} confident, ${counts[2]} developing, ${counts[1]} weak, ${counts[0]} not studied`}
    >
      {cells.map((lvl, idx) => (
        <span
          key={idx}
          className={`h-2 rounded-[1.5px] transition-colors duration-200 ${MASTERY_BAR_COLORS[lvl]}`}
        />
      ))}
    </div>
  );
}

export function SegmentedProgressBar({
  value,
  max = 100,
  segments = 16,
  tone = 'lime',
  label,
}: {
  value: number;
  max?: number;
  segments?: number;
  tone?: 'lime' | 'cyan' | 'amber' | 'crimson' | 'emerald';
  label?: string;
}) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const filled = Math.round(ratio * segments);
  const toneClass: Record<typeof tone, string> = {
    lime: 'bg-[#C8FF2E] shadow-[0_0_8px_rgba(200,255,46,0.35)]',
    cyan: 'bg-[#38BDF8]',
    amber: 'bg-[#F59E0B]',
    crimson: 'bg-[#F87171]',
    emerald: 'bg-[#34D399]',
  };

  return (
    <div
      className="grid w-full gap-[3px]"
      style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
      role="progressbar"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      {Array.from({ length: segments }).map((_, idx) => (
        <span
          key={idx}
          className={`h-1.5 rounded-[1.5px] transition-colors duration-200 ${
            idx < filled ? toneClass[tone] : 'bg-[#F4F3EF]/[0.07]'
          }`}
        />
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading view">
      <div className="space-y-2.5">
        <div className="h-3 w-28 rounded-[2px] bg-[#F4F3EF]/[0.06]" />
        <div className="h-7 w-64 rounded-md bg-[#F4F3EF]/[0.08]" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="h-24 rounded-lg surface-panel" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          <div className="h-44 rounded-lg surface-panel" />
          <div className="h-44 rounded-lg surface-panel" />
        </div>
        <div className="lg:col-span-5">
          <div className="h-64 rounded-lg surface-panel" />
        </div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  maxWidth = 'max-w-2xl',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  maxWidth?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const dialogNode = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[92dvh] w-full ${maxWidth} flex-col rounded-t-lg sm:rounded-lg border border-[#F4F3EF]/[0.12] bg-[#111419] text-[#F4F3EF] shadow-[0_24px_72px_rgba(0,0,0,0.75)]`}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#F4F3EF]/[0.08] px-6 py-4 shrink-0">
          <h2 className="text-base font-semibold tracking-tight text-[#F4F3EF]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#A9A8A1] hover:bg-[#F4F3EF]/[0.06] hover:text-[#F4F3EF] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5 flex-1">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-3 border-t border-[#F4F3EF]/[0.08] px-6 py-3.5 shrink-0 bg-[#0C0E12] rounded-b-lg">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return dialogNode;
  return createPortal(dialogNode, document.body);
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-2 rounded-md bg-[#C8FF2E] px-4 py-2 text-sm font-semibold text-[#080A04] shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_1px_2px_rgba(0,0,0,0.45)] hover:bg-[#D6FF5C] hover:shadow-[0_0_20px_-4px_rgba(200,255,46,0.45)] active:scale-[0.985] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-2 rounded-md border border-[#F4F3EF]/[0.12] bg-[#161A21] px-4 py-2 text-sm font-medium text-[#F4F3EF] hover:border-[#F4F3EF]/[0.24] hover:bg-[#1C212B] active:scale-[0.985] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}
