import React from 'react';
import type { CourseColorToken } from '../domain/types';

export type EngineeringDiscipline =
  | 'linear-algebra'
  | 'calculus'
  | 'circuits'
  | 'signals'
  | 'probability'
  | 'digital'
  | 'engineering';

/**
 * Pure deterministic classifier mapping any bilingual EE/Math course
 * to its corresponding technical line-art motif.
 */
export function classifyCourseDiscipline(input: {
  title: string;
  titleHe?: string | null;
  code?: string | null;
  colorToken?: CourseColorToken;
}): EngineeringDiscipline {
  const haystack = `${input.title} ${input.titleHe ?? ''} ${input.code ?? ''}`.toLowerCase();

  if (
    /linear|algebra|matrix|matrices|vector|eigen|אלגברה|ליניארית|לינארית|מטריצ/.test(haystack)
  ) {
    return 'linear-algebra';
  }
  if (
    /calc|infinitesimal|differential|ode|pde|integral|complex|חדו|אינפי|דיפרנציאל|אינטגרל|מרוכב/.test(
      haystack,
    )
  ) {
    return 'calculus';
  }
  if (
    /signal|dsp|fourier|laplace|control|communication|rf|microwave|אותות|בקרה|תקשורת|פורייה|לפלס/.test(
      haystack,
    )
  ) {
    return 'signals';
  }
  if (
    /circuit|electric|electronic|physics|mechanics|magnet|field|semiconductor|power|analog|מעגלים|פיזיקה|חשמל|אלקטרוניקה|מכניקה|אלקטרומגנט|שדות|מוליכים/.test(
      haystack,
    )
  ) {
    return 'circuits';
  }
  if (
    /probab|statist|stochastic|random|הסתברות|סטטיסטיקה|אקראי/.test(haystack)
  ) {
    return 'probability';
  }
  if (
    /digital|logic|computer|algorithm|program|python|c\+\+|vhdl|verilog|micro|embedded|discrete|ספרת|לוגיקה|מחשב|אלגוריתמ|תכנות|בדידה/.test(
      haystack,
    )
  ) {
    return 'digital';
  }

  // Fallback aligned with course color token so courses in a semester remain visually distinct
  switch (input.colorToken) {
    case 'indigo':
      return 'linear-algebra';
    case 'steel':
      return 'calculus';
    case 'teal':
      return 'signals';
    case 'amber':
      return 'circuits';
    case 'rose':
      return 'probability';
    case 'emerald':
      return 'digital';
    default:
      return 'engineering';
  }
}

const DISCIPLINE_STROKE: Record<CourseColorToken, string> = {
  steel: '#7DD3FC',
  teal: '#2DD4BF',
  indigo: '#A5B4FC',
  emerald: '#C8FF2E',
  amber: '#F59E0B',
  rose: '#FB7185',
};

interface CourseMathArtworkProps {
  title: string;
  titleHe?: string | null;
  code?: string | null;
  colorToken?: CourseColorToken;
  variant?: 'card' | 'banner';
  className?: string;
}

/**
 * Lightweight, responsive inline SVG technical artwork tailored to the course subject.
 * Pure vector geometry — zero external network requests, zero runtime AI assets.
 */
export function CourseMathArtwork({
  title,
  titleHe,
  code,
  colorToken = 'steel',
  variant = 'card',
  className = '',
}: CourseMathArtworkProps) {
  const discipline = classifyCourseDiscipline({ title, titleHe, code, colorToken });
  const accent = DISCIPLINE_STROKE[colorToken] ?? '#C8FF2E';
  const gridStroke = 'rgba(244, 243, 239, 0.08)';
  const axisStroke = 'rgba(244, 243, 239, 0.22)';
  const viewBox = variant === 'banner' ? '0 0 360 120' : '0 0 220 96';

  return (
    <svg
      viewBox={viewBox}
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {/* Subtle coordinate lattice */}
      {variant === 'banner' ? (
        <g stroke={gridStroke} strokeWidth="0.75">
          {[30, 60, 90].map((y) => (
            <line key={`hy-${y}`} x1="0" y1={y} x2="360" y2={y} />
          ))}
          {[40, 80, 120, 160, 200, 240, 280, 320].map((x) => (
            <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2="120" />
          ))}
        </g>
      ) : (
        <g stroke={gridStroke} strokeWidth="0.75">
          {[24, 48, 72].map((y) => (
            <line key={`hy-${y}`} x1="0" y1={y} x2="220" y2={y} />
          ))}
          {[44, 88, 132, 176].map((x) => (
            <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2="96" />
          ))}
        </g>
      )}

      {discipline === 'linear-algebra' && (
        <g transform={variant === 'banner' ? 'translate(70 10) scale(1.05)' : 'translate(0 0)'}>
          {/* Sheared transformation basis wireframe */}
          <polygon
            points="44,74 114,62 152,22 82,34"
            stroke={axisStroke}
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line x1="24" y1="74" x2="196" y2="74" stroke={axisStroke} strokeWidth="1" />
          <line x1="44" y1="88" x2="44" y2="12" stroke={axisStroke} strokeWidth="1" />
          {/* Eigenvector rays */}
          <line x1="44" y1="74" x2="152" y2="22" stroke={accent} strokeWidth="1.6" />
          <line x1="44" y1="74" x2="114" y2="62" stroke="#F4F3EF" strokeOpacity="0.6" strokeWidth="1.2" />
          <line x1="44" y1="74" x2="82" y2="34" stroke="#F4F3EF" strokeOpacity="0.45" strokeWidth="1.1" />
          {/* Vector terminal reticles */}
          <rect x="149" y="19" width="6" height="6" fill={accent} />
          <circle cx="114" cy="62" r="2.5" fill="#F4F3EF" fillOpacity="0.7" />
          <circle cx="82" cy="34" r="2.5" fill="#F4F3EF" fillOpacity="0.55" />
          <circle cx="44" cy="74" r="2.5" fill="#F4F3EF" fillOpacity="0.9" />
          {/* Matrix bracket motif */}
          <path d="M174 20 H169 V52 H174 M198 20 H203 V52 H198" stroke={axisStroke} strokeWidth="1" />
          <circle cx="180" cy="30" r="1.5" fill={accent} />
          <circle cx="192" cy="30" r="1.5" fill="#F4F3EF" fillOpacity="0.35" />
          <circle cx="180" cy="42" r="1.5" fill="#F4F3EF" fillOpacity="0.35" />
          <circle cx="192" cy="42" r="1.5" fill={accent} />
        </g>
      )}

      {discipline === 'calculus' && (
        <g transform={variant === 'banner' ? 'translate(68 12) scale(1.06)' : 'translate(0 0)'}>
          {/* Axes */}
          <line x1="16" y1="76" x2="204" y2="76" stroke={axisStroke} strokeWidth="1" />
          <line x1="34" y1="88" x2="34" y2="10" stroke={axisStroke} strokeWidth="1" />
          {/* Riemann / integral vertical slices */}
          {[72, 86, 100, 114, 128, 142].map((x, idx) => {
            const topY = [58, 46, 36, 31, 34, 44][idx]!;
            return (
              <rect
                key={x}
                x={x}
                y={topY}
                width="10"
                height={76 - topY}
                fill={accent}
                fillOpacity="0.11"
                stroke={accent}
                strokeOpacity="0.35"
                strokeWidth="0.75"
              />
            );
          })}
          {/* Smooth analytic curve */}
          <path
            d="M22 72 C 52 70, 74 36, 114 30 C 148 25, 168 58, 198 20"
            stroke={accent}
            strokeWidth="1.7"
          />
          {/* Tangent line at inflection */}
          <line x1="68" y1="54" x2="154" y2="16" stroke="#F4F3EF" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 2.5" />
          <circle cx="114" cy="33" r="3" fill={accent} />
          <circle cx="114" cy="33" r="6" stroke={accent} strokeOpacity="0.35" strokeWidth="1" />
        </g>
      )}

      {discipline === 'circuits' && (
        <g transform={variant === 'banner' ? 'translate(64 12) scale(1.08)' : 'translate(0 0)'}>
          {/* Zero reference line */}
          <line x1="12" y1="50" x2="208" y2="50" stroke={axisStroke} strokeWidth="1" strokeDasharray="2 3" />
          {/* Exponential decay envelope */}
          <path d="M22 16 Q 90 30, 198 46" stroke="#F4F3EF" strokeOpacity="0.22" strokeWidth="0.9" strokeDasharray="3 3" />
          <path d="M22 84 Q 90 70, 198 54" stroke="#F4F3EF" strokeOpacity="0.22" strokeWidth="0.9" strokeDasharray="3 3" />
          {/* Damped RLC sinusoid */}
          <path
            d="M22 50 C 30 14, 40 14, 48 50 C 56 80, 66 80, 74 50 C 82 26, 92 26, 100 50 C 108 69, 118 69, 126 50 C 134 36, 144 36, 152 50 C 160 60, 170 60, 178 50 C 186 44, 194 44, 202 50"
            stroke={accent}
            strokeWidth="1.75"
          />
          {/* Phase trigger marker */}
          <line x1="48" y1="12" x2="48" y2="86" stroke={accent} strokeOpacity="0.35" strokeWidth="1" />
          <rect x="45" y="47" width="6" height="6" fill={accent} />
        </g>
      )}

      {discipline === 'signals' && (
        <g transform={variant === 'banner' ? 'translate(66 12) scale(1.08)' : 'translate(0 0)'}>
          {/* Frequency baseline */}
          <line x1="14" y1="74" x2="206" y2="74" stroke={axisStroke} strokeWidth="1" />
          {/* Discrete FFT spectrum stems */}
          {([
            [28, 62],
            [44, 54],
            [60, 64],
            [76, 42],
            [92, 26],
            [108, 16],
            [124, 28],
            [140, 44],
            [156, 62],
            [172, 52],
            [188, 64],
          ] as const).map(([x, y]) => {
            const isPeak = y <= 28;
            return (
              <g key={x}>
                <line
                  x1={x}
                  y1="74"
                  x2={x}
                  y2={y}
                  stroke={isPeak ? accent : 'rgba(244, 243, 239, 0.32)'}
                  strokeWidth={isPeak ? '1.6' : '1.1'}
                />
                <circle
                  cx={x}
                  cy={y}
                  r={isPeak ? '2.4' : '1.7'}
                  fill={isPeak ? accent : 'rgba(244, 243, 239, 0.55)'}
                />
              </g>
            );
          })}
          {/* Sinc envelope */}
          <path
            d="M20 66 Q 56 68, 76 42 Q 108 4, 140 44 Q 160 68, 198 64"
            stroke={accent}
            strokeOpacity="0.4"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
        </g>
      )}

      {discipline === 'probability' && (
        <g transform={variant === 'banner' ? 'translate(68 12) scale(1.06)' : 'translate(0 0)'}>
          {/* Baseline */}
          <line x1="16" y1="76" x2="204" y2="76" stroke={axisStroke} strokeWidth="1" />
          {/* 1-sigma shaded confidence band */}
          <path
            d="M84 76 L84 44 C 94 24, 102 18, 110 18 C 118 18, 126 24, 136 44 L136 76 Z"
            fill={accent}
            fillOpacity="0.13"
          />
          {/* Gaussian bell curve */}
          <path
            d="M20 75 C 52 74, 70 66, 84 44 C 94 24, 102 18, 110 18 C 118 18, 126 24, 136 44 C 150 66, 168 74, 200 75"
            stroke={accent}
            strokeWidth="1.75"
          />
          {/* Mean and quantile ticks */}
          <line x1="110" y1="12" x2="110" y2="80" stroke="#F4F3EF" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="84" y1="44" x2="84" y2="80" stroke={accent} strokeOpacity="0.45" strokeWidth="1" />
          <line x1="136" y1="44" x2="136" y2="80" stroke={accent} strokeOpacity="0.45" strokeWidth="1" />
          <circle cx="110" cy="18" r="2.6" fill={accent} />
        </g>
      )}

      {discipline === 'digital' && (
        <g transform={variant === 'banner' ? 'translate(66 12) scale(1.06)' : 'translate(0 0)'}>
          {/* Clock pulse train */}
          <path
            d="M16 40 H36 V18 H64 V40 H92 V18 H120 V40 H148 V18 H176 V40 H204"
            stroke={accent}
            strokeWidth="1.6"
            strokeLinejoin="miter"
          />
          {/* Secondary data bus waveform */}
          <path
            d="M16 70 H48 L56 56 H104 L112 70 H140 L148 56 H204"
            stroke="#F4F3EF"
            strokeOpacity="0.45"
            strokeWidth="1.1"
          />
          <path
            d="M16 56 H48 L56 70 H104 L112 56 H140 L148 70 H204"
            stroke="#F4F3EF"
            strokeOpacity="0.22"
            strokeWidth="1"
          />
          {/* Rising-edge sample nodes */}
          <rect x="33.5" y="15.5" width="5" height="5" fill={accent} />
          <rect x="89.5" y="15.5" width="5" height="5" fill={accent} />
          <rect x="145.5" y="15.5" width="5" height="5" fill={accent} />
        </g>
      )}

      {discipline === 'engineering' && (
        <g transform={variant === 'banner' ? 'translate(68 12) scale(1.06)' : 'translate(0 0)'}>
          {/* Precision geometric wireframe prism + harmonic trace */}
          <polygon
            points="62,24 118,14 162,36 106,46"
            stroke="#F4F3EF"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          <polygon
            points="62,58 118,48 162,70 106,80"
            stroke="#F4F3EF"
            strokeOpacity="0.2"
            strokeWidth="1"
          />
          <line x1="62" y1="24" x2="62" y2="58" stroke="#F4F3EF" strokeOpacity="0.28" strokeWidth="1" />
          <line x1="118" y1="14" x2="118" y2="48" stroke="#F4F3EF" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="162" y1="36" x2="162" y2="70" stroke="#F4F3EF" strokeOpacity="0.28" strokeWidth="1" />
          <line x1="106" y1="46" x2="106" y2="80" stroke={accent} strokeWidth="1.5" />
          <path d="M22 66 Q 64 26, 106 46 T 196 30" stroke={accent} strokeWidth="1.6" />
          <rect x="103" y="43" width="6" height="6" fill={accent} />
        </g>
      )}
    </svg>
  );
}

/**
 * Lightweight geometric coordinate wireframe used in empty states and onboarding panels.
 */
export function SignalEmptyWireframe({ className = 'w-full h-28' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 320 96"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    >
      <g stroke="rgba(244, 243, 239, 0.07)" strokeWidth="0.75">
        {[24, 48, 72].map((y) => (
          <line key={y} x1="0" y1={y} x2="320" y2={y} />
        ))}
        {[40, 80, 120, 160, 200, 240, 280].map((x) => (
          <line key={x} x1={x} y1="0" x2={x} y2="96" />
        ))}
      </g>
      {/* Coordinate axes */}
      <line x1="20" y1="48" x2="300" y2="48" stroke="rgba(244, 243, 239, 0.22)" strokeWidth="1" />
      <line x1="160" y1="8" x2="160" y2="88" stroke="rgba(244, 243, 239, 0.22)" strokeWidth="1" />
      {/* Calibration waveform */}
      <path
        d="M24 48 C 56 48, 68 20, 96 20 C 124 20, 136 76, 160 48 C 184 20, 196 76, 224 76 C 252 76, 264 48, 296 48"
        stroke="#C8FF2E"
        strokeOpacity="0.8"
        strokeWidth="1.6"
      />
      {/* Reticle nodes */}
      <rect x="157" y="45" width="6" height="6" fill="#C8FF2E" />
      <circle cx="96" cy="20" r="2.5" fill="#F4F3EF" fillOpacity="0.8" />
      <circle cx="224" cy="76" r="2.5" fill="#F4F3EF" fillOpacity="0.8" />
    </svg>
  );
}
