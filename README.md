# StudyOS

Personal academic progression, topic mastery, and bilingual (English / Hebrew) curriculum manager for Electrical Engineering at SCE.

See `STUDYOS-MASTER-PLAN.md` for the full architectural blueprint, `AGENTS.md` for engineering invariants, and `IMPLEMENTATION-STATUS.md` for current phase status.

## Scripts

- `npm run dev` — Start local development server on port 3000
- `npm run lint` — Run strict TypeScript type check (`tsc --noEmit`)
- `npm run build` — Build production static bundle
- `npx --yes tsx --test src/domain/schema/schema.test.ts src/domain/dates/israelCalendar.test.ts src/storage/storage.test.ts` — Run unit, schema, calendar, and IndexedDB regression tests

## Backups (Google Drive / Local)

StudyOS stores all data locally in IndexedDB and exports self-contained portable `.json` backups (`studyos-backup-YYYY-MM-DD.json`) with SHA-256 integrity checksums. Save exports into your synced **Google Drive**, iCloud Drive, or OneDrive `StudyOS-Backups/` folder, and verify them anytime using **Settings → Verify Backup File**.
