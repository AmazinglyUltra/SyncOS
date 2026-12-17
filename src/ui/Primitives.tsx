import React, { useEffect } from 'react';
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
    <bdi dir="ltr" className={`tabular-nums ${className}`}>
      {children}
    </bdi>
  );
}

export function MetaDot() {
  return (
    <span aria-hidden="true" className="text-white/25 select-none">
      ·
    </span>
  );
}

export const COURSE_TOKEN_META: Record<
  CourseColorToken,
  { accentText: string; topGradient: string; ringBg: string }
> = {
  steel: {
    accentText: 'text-[#60A5FA]',
    topGradient: 'from-[#3B82F6]/65 via-[#3B82F6]/20 to-transparent',
    ringBg: 'bg-[#3B82F6]/15 text-[#93C5FD]',
  },
  teal: {
    accentText: 'text-[#2DD4BF]',
    topGradient: 'from-[#14B8A6]/65 via-[#14B8A6]/20 to-transparent',
    ringBg: 'bg-[#14B8A6]/15 text-[#5EEAD4]',
  },
  indigo: {
    accentText: 'text-[#818CF8]',
    topGradient: 'from-[#6366F1]/65 via-[#6366F1]/20 to-transparent',
    ringBg: 'bg-[#6366F1]/15 text-[#A5B4FC]',
  },
  emerald: {
    accentText: 'text-[#34D399]',
    topGradient: 'from-[#10B981]/65 via-[#10B981]/20 to-transparent',
    ringBg: 'bg-[#10B981]/15 text-[#6EE7B7]',
  },
  amber: {
    accentText: 'text-[#FBBF24]',
    topGradient: 'from-[#F59E0B]/65 via-[#F59E0B]/20 to-transparent',
    ringBg: 'bg-[#F59E0B]/15 text-[#FCD34D]',
  },
  rose: {
    accentText: 'text-[#FB7185]',
    topGradient: 'from-[#F43F5E]/65 via-[#F43F5E]/20 to-transparent',
    ringBg: 'bg-[#F43F5E]/15 text-[#FDA4AF]',
  },
};

export const MASTERY_TEXT_COLORS: Record<MasteryLevel, string> = {
  0: 'text-[#8B98A8]',
  1: 'text-[#F87171]',
  2: 'text-[#FBBF24]',
  3: 'text-[#38BDF8]',
  4: 'text-[#34D399]',
};

export const MASTERY_BAR_COLORS: Record<MasteryLevel, string> = {
  0: 'bg-white/[0.08]',
  1: 'bg-[#F87171]',
  2: 'bg-[#FBBF24]',
  3: 'bg-[#38BDF8]',
  4: 'bg-[#34D399]',
};

export const PRACTICE_TEXT_COLORS: Record<PracticeLevel, string> = {
  0: 'text-[#8B98A8]',
  1: 'text-[#FBBF24]',
  2: 'text-[#38BDF8]',
  3: 'text-[#34D399]',
};

export function MasteryDistributionBar({
  counts,
  total,
}: {
  counts: Record<MasteryLevel, number>;
  total: number;
}) {
  if (total === 0) {
    return <div className="h-2 w-full rounded-full bg-white/[0.07]" aria-hidden="true" />;
  }
  const levels: MasteryLevel[] = [4, 3, 2, 1, 0];
  return (
    <div
      className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.07]"
      role="img"
      aria-label={`Mastery distribution: ${counts[4]} mastered, ${counts[3]} confident, ${counts[2]} developing, ${counts[1]} weak, ${counts[0]} not studied`}
    >
      {levels.map((lvl) => {
        const count = counts[lvl];
        if (count === 0) return null;
        const pct = (count / total) * 100;
        return (
          <div
            key={lvl}
            className={`${MASTERY_BAR_COLORS[lvl]} h-full transition-[width,opacity] duration-300 ease-out`}
            style={{ width: `${pct}%` }}
          />
        );
      })}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading view">
      <div className="space-y-2.5">
        <div className="h-3.5 w-28 rounded bg-white/[0.06]" />
        <div className="h-8 w-64 rounded-lg bg-white/[0.08]" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="h-24 rounded-2xl surface-panel" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <div className="h-44 rounded-2xl surface-panel" />
          <div className="h-44 rounded-2xl surface-panel" />
        </div>
        <div className="lg:col-span-5">
          <div className="h-64 rounded-2xl surface-panel" />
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[92dvh] w-full ${maxWidth} flex-col rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#10151F] text-[#F3F6FA] shadow-[0_24px_80px_rgba(0,0,0,0.65)]`}
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4 shrink-0">
          <h2 className="text-base font-semibold tracking-tight text-[#F3F6FA]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9BA7B8] hover:bg-white/[0.06] hover:text-[#F3F6FA] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5 flex-1">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-3 border-t border-white/[0.08] px-6 py-3.5 shrink-0 bg-[#0D1119]/90 rounded-b-2xl">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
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
      className={`inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(0,0,0,0.4)] hover:bg-[#3B82F6] active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${className}`}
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
      className={`inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 py-2 text-sm font-medium text-[#E5ECF4] hover:border-white/[0.18] hover:bg-white/[0.08] active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}
