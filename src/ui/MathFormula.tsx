import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

const MAX_LATEX_LENGTH = 2000;

interface MathFormulaProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

/**
 * Safely renders LaTeX mathematical & engineering formulas using KaTeX
 * with `trust: false` (no raw HTML/href injection) inside an LTR scrollable container.
 */
export function MathFormula({ latex, displayMode = true, className = '' }: MathFormulaProps) {
  const html = useMemo(() => {
    const clean = latex.trim();
    if (!clean || clean.length > MAX_LATEX_LENGTH) return '';
    try {
      return katex.renderToString(clean, {
        displayMode,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
        maxExpand: 200,
        maxSize: 20,
      });
    } catch {
      return '';
    }
  }, [latex, displayMode]);

  if (!html) return null;

  return (
    <div
      dir="ltr"
      className={`overflow-x-auto rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3.5 py-2.5 text-[#F4F3EF] ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
