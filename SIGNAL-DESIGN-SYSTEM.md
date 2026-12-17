# Signal Design System — StudyOS Visual Architecture

**Signal** is the unified visual design language of StudyOS. It blends precision engineering instruments, motorsport telemetry, restrained industrial design, and high-clarity academic productivity software.

All future UI changes and AI coding agents MUST follow this specification.

---

## 1. Visual Principles

- **Instrument Precision over Decoration:** Favor strong typography, aligned grids, 1px machined dividers, restrained corner radii, and deliberate negative space.
- **Zero Visual Clutter:** Never use bloated `rounded-2xl` cards, generic purple/blue AI gradients, heavy glassmorphism, fake telemetry tickers, code-comment decorative headers (`// 01`), or static pill badges.
- **Earned Illumination:** Reserve the brightest Electric Lime accent strictly for primary actions, active navigation rails, and peak progression (`Mastered`, high heatmap activity, active speed/view calibration).
- **Honest Semantic Separation:** Warnings, errors, mastery states, and practice states keep distinct semantic hues and explicit text labels (never color-only).

---

## 2. Color Tokens (`src/index.css`)

| Role | Token | Hex / Value | Usage |
|---|---|---|---|
| Canvas (60%) | `--signal-bg` | `#08090B` | Root viewport with subtle 24px micro-dot coordinate lattice |
| Navigation Chrome | `--signal-sidebar` | `#0C0E12` | Desktop sidebar, mobile bottom nav, modal footers |
| Recessed Well | `--signal-well` | `#0A0C0F` | Inputs, selects, segmented control tracks, code/LaTeX wells |
| Primary Surface (30%) | `--signal-surface` | `#111419` | Single-elevation panels (`.surface-panel`) |
| Raised Surface | `--signal-surface-raised` | `#161A21` | Hover surfaces, secondary buttons, active nav item bg |
| Hairline Border | `--signal-border` | `rgba(244, 243, 239, 0.085)` | All card, rail, and divider borders (`1px`) |
| Strong Border | `--signal-border-strong` | `rgba(244, 243, 239, 0.16)` | Interactive hover borders and modals |
| Primary Ink | `--signal-text` | `#F4F3EF` | Warm white headings and body text |
| Secondary Ink | `--signal-text-secondary` | `#A9A8A1` | Descriptions, metadata, inactive navigation |
| Muted Ink | `--signal-text-muted` | `#76756E` | Micro-kickers, axes, hints, inactive icons |
| **Primary Accent (<10%)** | `--signal-lime` | `#C8FF2E` | Primary CTAs, Mastered (`4`), active rails, peak telemetry |
| Lime Hover | `--signal-lime-hover` | `#D6FF5C` | Primary CTA hover |
| **Ink on Lime (Mandatory)** | `--signal-lime-ink` | `#080A04` | Text/icons inside `#C8FF2E` fills (WCAG AAA contrast; NEVER white on lime) |

### Semantic Telemetry Map

| State | Color | Hex |
|---|---|---|
| Mastery 0 — Not Studied | Muted Graphite | `#76756E` / `bg-[#F4F3EF]/[0.07]` |
| Mastery 1 — Weak / Error / Destructive | Signal Crimson | `#F87171` |
| Mastery 2 — Developing / Warning / Exam Caution | Telemetry Amber | `#F59E0B` |
| Mastery 3 — Confident / Info / Verified | Instrument Cyan | `#38BDF8` |
| Mastery 4 — Mastered / Peak Progression | Electric Lime | `#C8FF2E` + subtle glow |
| Practice 3 — Exam-Ready Practice | Emerald (distinct from Mastery) | `#34D399` |

---

## 3. Typography System

All fonts are bundled locally via `@fontsource-variable/*` for 100% offline PWA and strict CSP compliance (never add remote font CDNs):

- **English UI & Headings:** `Geist Variable` (`@fontsource-variable/geist`)
- **Hebrew UI & RTL (`html[lang="he"]`):** `Heebo Variable` (`@fontsource-variable/heebo`)
- **Numbers, Timestamps, Codes, Telemetry & Kickers:** `Geist Mono Variable` (`@fontsource-variable/geist-mono`) with `tabular-nums` (`font-variant-numeric: tabular-nums`)

Use `<Ltr>` (`src/ui/Primitives.tsx`) for course codes (`0300141`), dates, durations, and timestamps inside bilingual/RTL sentences. Use `.signal-kicker` for uppercase tracked `11px` Geist Mono section/metric labels.

---

## 4. Geometry, Elevation & Layout

- **Corner Radii (Restrained Industrial Scale):**
  - Panels, Course Cards, Modals: `rounded-lg` (`8px`)
  - Buttons, Inputs, Selectors, Skill Map Nodes: `rounded-md` (`6px`)
  - Segmented Toggle Pills / Keycaps: `rounded-[4px]` / `rounded-[3px]`
  - Segmented Progress Cells & Heatmap Ticks: `rounded-[1.5px]` / `rounded-[2px]`
- **Single-Elevation Discipline:** Use `.surface-panel` and `.surface-panel-interactive`. Never nest boxed cards inside boxed cards; separate inner rows with `1px` dividers (`divide-[#F4F3EF]/[0.07]`).
- **Coordinate Grid Surface:** Apply `.signal-coord-grid` sparingly to high-signal instrument surfaces (Course Detail Hero Header, Course Skill Map stages, Onboarding Hero).

---

## 5. Segmented Telemetry & Tactile Feedback

- **Segmented Progress Indicators (`src/ui/Primitives.tsx`):**
  - `MasteryDistributionBar`: Renders discrete telemetry segments (`computeMasterySegments`) representing exact topic mastery proportions, illuminating Mastered segments in Electric Lime.
  - `SegmentedProgressBar`: Reusable percentage/ratio segmented bar for module readiness and coverage.
- **Course-Specific Mathematical SVG Artwork (`src/ui/SignalArtwork.tsx`):**
  - Pure, lightweight, responsive inline SVG technical diagrams (`CourseMathArtwork`, `SignalEmptyWireframe`) deterministically classified by bilingual course title/code (`linear-algebra`, `calculus`, `circuits`, `signals`, `probability`, `digital`, `engineering`).
  - Zero AI-generated runtime assets and zero external image requests.
- **Motion & Reduced Motion:**
  - Route entrance (`animate-page-enter`: `160ms` fade + `4px` Y shift) and mastery upgrade illumination pulse (`animate-mastery-pop`: `420ms` Electric Lime ring).
  - Strictly disabled under `@media (prefers-reduced-motion: reduce)`.

---

## 6. Responsive & RTL Contracts

- **Desktop (`>= 1024px`):** Fixed `244px` instrument sidebar (`start-0`), asymmetric 12-column (`7 / 5`) workspace canvas (`max-w-[1440px]`), banner mathematical SVG artwork in Course Detail.
- **Tablet (`768px–1023px`):** Clean 2-column course grid and stacked tactical rail; all controls remain ≥ `38px` tall with zero horizontal overflow.
- **Mobile (`< 768px`):** Compact header (`EN | עב`, Search, Add), fixed bottom tab bar (`min-h-[44px]` targets with Electric Lime active top bar and `.pb-safe` inset).
- **Hebrew RTL (`dir="rtl"`):** Always use CSS logical properties (`ps-*`, `pe-*`, `ms-*`, `me-*`, `start-*`, `end-*`, `text-start`, `border-e`) and mirror directional arrows with `rtl:rotate-180`.
