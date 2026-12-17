# AGENTS.md — StudyOS Engineering Guardrails

Read `STUDYOS-MASTER-PLAN.md`, `SIGNAL-DESIGN-SYSTEM.md`, and `IMPLEMENTATION-STATUS.md` before making any changes.

## Non-Negotiable Architectural Invariants

1. **Local-First Authority:** Dexie.js (IndexedDB) is the single authoritative local store. Never create competing state stores or bypass repository transactions.
2. **Excluded Scope (Permanent):** Do **NOT** add built-in note-taking, Markdown editors, KaTeX math editors, lecture/topic notes, or written mistake journals. The owner uses Notability on iPad for handwritten math/notes.
3. **Plain-Text Rendering Only:** Never use `dangerouslySetInnerHTML`, raw HTML injection, or remote image loading from imported URLs.
4. **Mastery Independence:** Watching a video must NEVER automatically alter Topic Mastery (`0–4`) or Practice (`0–3`). A topic may be mastered with zero videos watched.
5. **Leading-Zero Course Codes:** Course codes (`"0300141"`, `"0400011"`) are always strings—never coerce to numbers.
6. **Immutable Assignment Targets (`L2`):** Replacing a video on an assignment creates a new `targetRevisionId` and archives the prior target. Progress and timestamp bookmarks bind to `targetRevisionId`.
7. **Atomic Transactions (`L1`, `L3`, `L7`):** All backup exports run in one read-only Dexie transaction. All imports and restores validate completely in memory first, then commit atomically with revision/generation checks.
8. **Server-Side AI Only:** Never import `@google/genai` or expose `GEMINI_API_KEY` in client code. Always pass `store: false` and verify URLs/video IDs deterministically against the pasted conversation.
9. **Israel Calendar Dates (`M4`):** Exam dates are stored as date-only strings (`YYYY-MM-DD`) evaluated in `Asia/Jerusalem` by default. Never infer Moed B attendance from dates.
10. **Zero Auto-Seeding (`L6`):** Never silently seed fake courses into an empty database. Offer sample data only as an explicit user action.

## Verification Commands

- Type check: `npm run lint`
- Unit & DB tests: `npx --yes tsx --test src/domain/schema/schema.test.ts src/domain/dates/israelCalendar.test.ts src/storage/storage.test.ts`
- Production build: `npm run build`
- Update `IMPLEMENTATION-STATUS.md` at every phase completion gate.
