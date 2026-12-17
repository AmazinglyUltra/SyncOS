# Changelog

All notable changes to StudyOS are documented in this file.

## [0.3.1] — 2026-12-17 (Scheduled Monthly Maintenance RC)
### Fixed
- **Cloud Sync Initial Push Race:** Moved `onInitialSnapshotReady()` invocation outside the `isApplyingRemote` guard in `src/storage/sync/cloudSyncService.ts` so offline local changes are no longer silently skipped on initial sign-in or reconnect.
- **Sync Profile Playback Speed Alignment:** Added `normalizePlaybackSpeedForSync()` so synced profile writes always satisfy `firestore.rules` speed bounds (`1`, `1.25`, `1.5`, `1.75`, `2`).
- **Version Metadata Alignment:** Synchronized `package.json` version with `APP_VERSION` (`0.3.1`); database schema remains backward-compatible at v3 with zero destructive migrations.

### Verified & Audited
- **Dependencies:** Evaluated all dependencies via `bun audit` and `bun outdated`. All runtime/browser dependencies are up to date within non-breaking semver ranges (0 runtime vulnerabilities; 4 moderate dev/build-tooling advisories in `glob`/`minimatch` inside `vite-plugin-pwa`/`eslint` only). Avoided breaking major-version jumps (`express` 5, `lucide-react` 1, `@types/node` 26, `dotenv` 18, `@google/genai` 3).
- **Backward Compatibility:** Added automated regression coverage confirming legacy schema v1 backups (without `courseTemplates` or `mistakes`) verify and restore cleanly into schema v3.
- **Security Rules & Tests:** Verified `firestore.rules` (`eslint firestore.rules` — 0 errors), full automated test suite (`59/59`), TypeScript (`tsc --noEmit`), production build, and live Chromium Desktop/Tablet/Mobile + EN LTR / HE RTL checks.

## [0.3.0] — 2026-12-17 (Comprehensive Audit, Security Hardening & Polish)
### Added
- 16-week Israeli Sun–Sat Study Activity Heatmap (`src/ui/StudyActivityHeatmap.tsx`) and interactive module-stage Course Skill Map (`src/ui/CourseSkillTree.tsx`).
- Strict URL, Gemini host, YouTube ID/embed-host, and prototype-pollution validation (`src/domain/security/urlValidation.ts`) plus scoped Content Security Policy in `index.html`.
- Inline `Confirm / Cancel` confirmation guards for exam, mistake, and bookmark deletion.
- Read-only Google Calendar exam sync (`src/domain/exams/googleCalendarService.ts`) and Gemini research/exam prompt templates.

### Changed
- Route-level and modal `React.lazy` code splitting + vendor chunking + `/revision`-scoped KaTeX CSS/JS loading (-91.5% initial app JS entry size).
- Paginated owner-filtered Firestore sync hydration (up to 5,000 docs) with incremental `docChanges()` listener updates and demo course child-record isolation.
- Idempotent exam cancellation and clean reinstatement handling in `src/domain/exams/examImporter.ts`.
- Memoized bilingual Global Search (`⌘K`) with full keyboard navigation.

## [0.1.0] — 2026-12-16 (Phases 0 & 1)
### Added
- Strict TypeScript configuration (`strict`, `noUncheckedIndexedAccess`, `noImplicitReturns`) and local Plus Jakarta Sans + Heebo typography.
- Canonical Educational Exchange JSON Schema v1.1 (`src/domain/schema/`) with runtime-generated AI Formatting Prompt and downloadable minimal, complete, and module fixtures.
- Israel calendar (`Asia/Jerusalem`) date-only exam countdown engine (`src/domain/dates/israelCalendar.ts`) with opt-in Moed B semantics.
- Dexie.js local-first database (`studyos_dev_local`) with atomic repositories for Academic Years, Semesters, Courses, Modules, Topics, Assignments, Topic Progress, and Exams, plus cross-tab `BroadcastChannel` notifications and revision/generation guards.
- Course semester moves (preserving internal IDs & progress) and independent course retake duplication (fresh internal IDs & clean progress).
- Single-transaction atomic Backup Exporter (with SHA-256 checksum), Read-Only Backup Verifier, and Atomic Backup Restorer with `installationGeneration` rotation (supports saving portable JSON backups directly to Google Drive, iCloud Drive, OneDrive, or local storage).
- Dark-charcoal bilingual (English LTR / Hebrew RTL) StudyOS UI covering Dashboard, Courses & Semesters, Course Detail (with independent Mastery 0–4 & Practice 0–3 controls), Exams Manager, and Settings & Backup Center.
- Opt-in SCE Electrical Engineering Year 1 sample structure (`2003301`, `0300141`, `0400011`) with zero silent auto-seeding.
