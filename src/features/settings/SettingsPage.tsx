import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useCloudSync } from '../../context/CloudSyncContext';
import { APP_VERSION, CURRENT_DB_SCHEMA_VERSION, db } from '../../storage/db';
import { validateCustomGeminiGemUrl } from '../../storage/sync/cloudSyncHelpers';
import { safeGeminiHref } from '../../domain/security/urlValidation';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import {
  clearDemoData,
  deleteCourseTemplate,
  toggleFavoriteLecturer,
  updateDevicePreferences,
  updateSyncedPreferences,
} from '../../storage/repositories/academicRepo';
import {
  exportFullBackup,
  recordBackupVerified,
  restoreFullBackup,
  verifyBackupJson,
} from '../../storage/backup/backupService';
import {
  COMPLETE_COURSE_EXAMPLE,
  MINIMAL_COURSE_EXAMPLE,
  MODULE_APPEND_EXAMPLE,
  STUDYOS_SCHEMA_V1_1,
} from '../../domain/schema/schemaV1_1';
import {
  buildCalendarExamsPrompt,
  buildFormattingPrompt,
  buildJsonFixPrompt,
  buildResearchPrompt,
  buildVerificationPrompt,
  DEFAULT_PROMPT_TEMPLATES,
  resolvePromptTemplates,
  type PromptTemplateKey,
} from '../../domain/schema/promptTemplates';
import type { BackupVerificationResult } from '../../domain/types';
import { Ltr, MetaDot, Modal, PrimaryButton, SecondaryButton } from '../../ui/Primitives';

function downloadJsonFile(content: string, filename: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SettingsPage() {
  const { t, lang, setLanguage, meta, syncedPrefs, devicePrefs, showToast } = useApp();
  const {
    user,
    status: syncStatus,
    isDevEnv,
    cloudSyncBlockedByDev,
    lastSyncedAt,
    errorMessage: syncError,
    signIn,
    signOut,
    syncNow,
    enableDevCloudSync,
    disableDevCloudSync,
  } = useCloudSync();
  const verifyInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const [verifyResult, setVerifyResult] = useState<BackupVerificationResult | null>(null);
  const [pendingRestoreRaw, setPendingRestoreRaw] = useState<string | null>(null);
  const [pendingRestoreCheck, setPendingRestoreCheck] = useState<BackupVerificationResult | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [newFavoriteLecturer, setNewFavoriteLecturer] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [gemUrlDraft, setGemUrlDraft] = useState('');
  const [gemUrlError, setGemUrlError] = useState<string | null>(null);

  const courseTemplates = useLiveQuery(
    () => db.courseTemplates.filter((tpl) => tpl.deletedAt === null).toArray(),
    [],
  );
  const activeCourses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null && !c.isArchived).toArray(),
    [],
  );

  // Editable Gemini Prompt Templates state
  const [activeTemplateTab, setActiveTemplateTab] = useState<PromptTemplateKey>(() => {
    const param = new URLSearchParams(window.location.search).get('tab');
    if (
      param === 'research' ||
      param === 'verification' ||
      param === 'formatting' ||
      param === 'jsonFix' ||
      param === 'calendarExams'
    ) {
      return param;
    }
    return 'research';
  });
  const resolvedTemplates = useMemo(
    () => resolvePromptTemplates(syncedPrefs?.promptTemplates),
    [syncedPrefs?.promptTemplates],
  );
  const [templateDraft, setTemplateDraft] = useState<string>(resolvedTemplates[activeTemplateTab]);
  const [savingTemplate, setSavingTemplate] = useState(false);

  useEffect(() => {
    setTemplateDraft(resolvedTemplates[activeTemplateTab]);
  }, [activeTemplateTab, resolvedTemplates]);

  useEffect(() => {
    setGemUrlDraft(syncedPrefs?.customGeminiGemUrl ?? '');
    setGemUrlError(null);
  }, [syncedPrefs?.customGeminiGemUrl]);

  useEffect(() => {
    if (window.location.hash === '#prompt-templates') {
      document.getElementById('prompt-templates')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  const isActiveCustomized = Boolean(
    syncedPrefs?.promptTemplates?.[activeTemplateTab] &&
      syncedPrefs.promptTemplates[activeTemplateTab]!.trim().length > 0 &&
      syncedPrefs.promptTemplates[activeTemplateTab]!.trim() !==
        DEFAULT_PROMPT_TEMPLATES[activeTemplateTab],
  );

  const hasAnyCustomTemplate = Boolean(
    (syncedPrefs?.promptTemplates?.research &&
      syncedPrefs.promptTemplates.research.trim() !== DEFAULT_PROMPT_TEMPLATES.research) ||
      (syncedPrefs?.promptTemplates?.verification &&
        syncedPrefs.promptTemplates.verification.trim() !== DEFAULT_PROMPT_TEMPLATES.verification) ||
      (syncedPrefs?.promptTemplates?.formatting &&
        syncedPrefs.promptTemplates.formatting.trim() !== DEFAULT_PROMPT_TEMPLATES.formatting) ||
      (syncedPrefs?.promptTemplates?.jsonFix &&
        syncedPrefs.promptTemplates.jsonFix.trim() !== DEFAULT_PROMPT_TEMPLATES.jsonFix) ||
      (syncedPrefs?.promptTemplates?.calendarExams &&
        syncedPrefs.promptTemplates.calendarExams.trim() !==
          DEFAULT_PROMPT_TEMPLATES.calendarExams),
  );

  const isTemplateDirty = templateDraft.trim() !== resolvedTemplates[activeTemplateTab].trim();

  async function handleExportBackup() {
    try {
      const { json, filename } = await exportFullBackup();
      downloadJsonFile(json, filename);
      showToast(`Exported ${filename} — save it in your Google Drive StudyOS-Backups folder`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Backup export failed', 'error');
    }
  }

  async function handleVerifyFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await verifyBackupJson(text);
      setVerifyResult(res);
      if (res.valid) {
        await recordBackupVerified();
        showToast('Backup file verified cleanly (SHA-256 & references OK)', 'success');
      } else {
        showToast('Backup verification found errors', 'error');
      }
    } catch {
      showToast('Unable to read backup file', 'error');
    }
    e.target.value = '';
  }

  async function handlePickRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await verifyBackupJson(text);
      setPendingRestoreRaw(text);
      setPendingRestoreCheck(res);
    } catch {
      showToast('Unable to read restore file', 'error');
    }
    e.target.value = '';
  }

  async function handleConfirmRestore() {
    if (!pendingRestoreRaw || !pendingRestoreCheck?.valid) return;
    try {
      const res = await restoreFullBackup(pendingRestoreRaw, {
        expectedInstallationGeneration: meta?.installationGeneration,
      });
      setPendingRestoreRaw(null);
      setPendingRestoreCheck(null);
      showToast(`Restored ${res.counts.courses} courses and ${res.counts.topics} topics`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Restore failed', 'error');
    }
  }

  async function handleCopyPrompt() {
    try {
      const prompt = buildFormattingPrompt({
        customTemplate: syncedPrefs?.promptTemplates?.formatting,
      });
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
      showToast('Copied AI formatting prompt with Schema v1.1', 'success');
    } catch {
      showToast('Clipboard blocked — open Add Course to view selectable prompt text.', 'error');
    }
  }

  async function handleSaveTemplate() {
    setSavingTemplate(true);
    try {
      const trimmed = templateDraft.trim();
      const valueToStore =
        !trimmed || trimmed === DEFAULT_PROMPT_TEMPLATES[activeTemplateTab] ? null : trimmed;
      await updateSyncedPreferences({
        promptTemplates: {
          ...syncedPrefs?.promptTemplates,
          [activeTemplateTab]: valueToStore,
        },
      });
      showToast(
        valueToStore ? 'Prompt template saved' : 'Prompt matches default template',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save template', 'error');
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleRestoreActiveDefault() {
    setSavingTemplate(true);
    try {
      await updateSyncedPreferences({
        promptTemplates: {
          ...syncedPrefs?.promptTemplates,
          [activeTemplateTab]: null,
        },
      });
      setTemplateDraft(DEFAULT_PROMPT_TEMPLATES[activeTemplateTab]);
      showToast('Restored default template', 'info');
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleRestoreAllDefaults() {
    setSavingTemplate(true);
    try {
      await updateSyncedPreferences({
        promptTemplates: {
          research: null,
          verification: null,
          formatting: null,
          jsonFix: null,
          calendarExams: null,
        },
      });
      setTemplateDraft(DEFAULT_PROMPT_TEMPLATES[activeTemplateTab]);
      showToast('Restored all default prompt templates', 'info');
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleCopyActiveBuiltPrompt() {
    const built =
      activeTemplateTab === 'research'
        ? buildResearchPrompt({
            customTemplate: templateDraft,
            favoriteLecturers: syncedPrefs?.favoriteLecturers,
          })
        : activeTemplateTab === 'verification'
          ? buildVerificationPrompt({ customTemplate: templateDraft })
          : activeTemplateTab === 'formatting'
            ? buildFormattingPrompt({ customTemplate: templateDraft })
            : activeTemplateTab === 'jsonFix'
              ? buildJsonFixPrompt({ customTemplate: templateDraft })
              : buildCalendarExamsPrompt({
                  courses: activeCourses ?? [],
                  calendarName: meta?.selectedExamCalendarName,
                  customTemplate: templateDraft,
                });
    try {
      await navigator.clipboard.writeText(built);
      showToast('Copied live prompt to clipboard', 'success');
    } catch {
      showToast('Clipboard blocked — select text directly in the editor.', 'error');
    }
  }

  async function handleAddFavoriteLecturer(e: React.FormEvent) {
    e.preventDefault();
    if (!newFavoriteLecturer.trim()) return;
    await toggleFavoriteLecturer(newFavoriteLecturer.trim());
    setNewFavoriteLecturer('');
    showToast('Updated favorite lecturers', 'success');
  }

  async function handleClearDemo() {
    const count = await clearDemoData();
    showToast(
      count > 0 ? `Removed ${count} sample course(s)` : 'No sample courses present',
      'info',
    );
  }

  async function handleSignInGoogle() {
    setAuthBusy(true);
    try {
      await signIn();
      showToast('Signed in with Google — cross-device sync is active', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google sign-in failed', 'error');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOutGoogle() {
    setAuthBusy(true);
    try {
      await signOut();
      showToast('Signed out — your local StudyOS library remains intact', 'info');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveGemUrl(e: React.FormEvent) {
    e.preventDefault();
    const res = validateCustomGeminiGemUrl(gemUrlDraft);
    if (!res.ok) {
      setGemUrlError(res.error);
      return;
    }
    setGemUrlError(null);
    await updateSyncedPreferences({ customGeminiGemUrl: res.url });
    showToast(
      res.url ? 'Saved custom Gemini Gem URL' : 'Cleared custom Gemini Gem URL',
      'success',
    );
  }

  async function handleClearGemUrl() {
    setGemUrlDraft('');
    setGemUrlError(null);
    await updateSyncedPreferences({ customGeminiGemUrl: null });
    showToast('Restored default Gemini URL (gemini.google.com)', 'info');
  }

  const formatTimestamp = (iso: string | null | undefined) => {
    if (!iso) return t.settings.never;
    try {
      return new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-7 max-w-4xl">
      <div className="space-y-1 border-b border-white/[0.08] pb-5">
        <h2 className="text-3xl font-semibold tracking-tight text-[#F4F3EF]">
          {t.settings.title}
        </h2>
        <p className="text-sm text-[#A9A8A1]">{t.settings.subtitle}</p>
      </div>

      {/* Cross-Device Cloud Sync (Google Sign-In) */}
      <section className="rounded-lg surface-panel p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF] flex items-center gap-2">
            <Cloud className="h-4 w-4 text-[#C8FF2E]" />
            <span>
              {lang === 'he'
                ? 'סנכרון ענן בין מכשירים (Google)'
                : 'Cross-Device Cloud Sync (Google Sign-In)'}
            </span>
          </h3>
          <p className="text-xs leading-relaxed text-[#A9A8A1]">
            {lang === 'he'
              ? 'שמור את הקורסים, ההתקדמות, יומן הטעויות וההעדפות שלך מסונכרנים אוטומטית בין Windows, MacBook, iPad ו-iPhone. בסיס הנתונים המקומי נשאר זמין תמיד גם ללא אינטרנט.'
              : 'Keep your courses, mastery progress, watched timestamps, mistake journal, and preferences automatically synced across Windows, MacBook, iPad, and iPhone. Your local database stays instant and available offline.'}
          </p>
        </div>

        {cloudSyncBlockedByDev ? (
          <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/[0.06] p-4 space-y-3">
            <div className="text-xs font-medium text-[#FDE68A]">
              {lang === 'he'
                ? 'סנכרון הענן מושהה אוטומטית בסביבת הבדיקה כדי ששינויי ניסוי לא ייגעו בחשבון החי שלך.'
                : 'Cloud sync is paused automatically in this Test Environment so test changes never touch your live account.'}
            </div>
            <SecondaryButton onClick={enableDevCloudSync}>
              <Cloud className="h-4 w-4 text-[#C8FF2E]" />
              <span>
                {lang === 'he' ? 'אפשר סנכרון להפעלה זו בלבד' : 'Enable Cloud Sync for This Session'}
              </span>
            </SecondaryButton>
          </div>
        ) : user ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-black/25 px-4 py-3.5">
              <div className="space-y-0.5 min-w-0">
                <div className="text-sm font-medium text-[#F4F3EF] truncate">
                  {user.displayName || 'Google Account'}
                </div>
                <div className="text-xs text-[#A9A8A1] truncate">
                  <Ltr>{user.email ?? user.uid}</Ltr>
                </div>
                <div className="text-xs text-[#A9A8A1] pt-0.5">
                  {syncStatus === 'syncing' || syncStatus === 'connecting'
                    ? 'Syncing changes...'
                    : syncStatus === 'offline'
                      ? 'Offline — changes queued locally'
                      : syncStatus === 'error'
                        ? 'Sync paused — retry below'
                        : `Last synced: ${formatTimestamp(lastSyncedAt)}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isDevEnv && (
                  <SecondaryButton onClick={disableDevCloudSync}>
                    <span>{lang === 'he' ? 'השהה בבדיקה' : 'Pause in Test Env'}</span>
                  </SecondaryButton>
                )}
                <SecondaryButton
                  onClick={() => void syncNow()}
                  disabled={syncStatus === 'syncing'}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                  <span>{lang === 'he' ? 'סנכרן עכשיו' : 'Sync Now'}</span>
                </SecondaryButton>
                <SecondaryButton onClick={() => void handleSignOutGoogle()} disabled={authBusy}>
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{lang === 'he' ? 'התנתקות' : 'Sign Out'}</span>
                </SecondaryButton>
              </div>
            </div>
            {syncError && <p className="text-xs text-[#FCA5A5]">{syncError}</p>}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton onClick={() => void handleSignInGoogle()} disabled={authBusy}>
              <Cloud className="h-4 w-4" />
              <span>{lang === 'he' ? 'התחברות עם Google' : 'Sign in with Google'}</span>
            </PrimaryButton>
            {isDevEnv && (
              <SecondaryButton onClick={disableDevCloudSync}>
                <span>{lang === 'he' ? 'החזר הגנת בדיקה' : 'Pause in Test Env'}</span>
              </SecondaryButton>
            )}
            <span className="text-xs text-[#A9A8A1]">
              {lang === 'he'
                ? 'כרגע במצב מקומי בלבד (אופליין).'
                : 'Currently local-only on this browser.'}
            </span>
          </div>
        )}
      </section>

      {/* Install StudyOS (Offline App / PWA) */}
      <section className="rounded-lg surface-panel p-6 space-y-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF] flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#C8FF2E]" />
            <span>{lang === 'he' ? 'התקנת StudyOS כאפליקציה' : 'Install StudyOS App (Offline PWA)'}</span>
          </h3>
          <p className="text-xs leading-relaxed text-[#A9A8A1]">
            {lang === 'he'
              ? 'התקן את StudyOS על שולחן העבודה או על מסך הבית באייפון/אייפד לגישה מהירה גם ללא חיבור לאינטרנט.'
              : 'Install StudyOS on your desktop, iPad, or iPhone home screen for distraction-free standalone study and full offline access.'}
          </p>
        </div>
        <PWAInstallButton showInstalledBadge />
      </section>

      {/* Language & Direction */}
      <section className="rounded-lg surface-panel p-6 space-y-4">
        <h3 className="text-sm font-semibold text-[#F4F3EF]">{t.settings.languageSection}</h3>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-black/25 p-1">
            <button
              type="button"
              onClick={() => void setLanguage('en')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                lang === 'en' ? 'bg-[#161A21] text-[#F4F3EF]' : 'text-[#A9A8A1]'
              }`}
            >
              English (LTR)
            </button>
            <button
              type="button"
              onClick={() => void setLanguage('he')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                lang === 'he' ? 'bg-[#161A21] text-[#F4F3EF]' : 'text-[#A9A8A1]'
              }`}
            >
              עברית (RTL)
            </button>
          </div>
          <span className="text-xs text-[#A9A8A1]">
            {t.settings.timezoneLabel}: <Ltr>Asia/Jerusalem</Ltr>
          </span>
        </div>
      </section>

      {/* YouTube Premium & Embed Preference */}
      <section className="rounded-lg surface-panel p-6 space-y-3">
        <h3 className="text-sm font-semibold text-[#F4F3EF]">{t.settings.youtubeSection}</h3>
        <div className="space-y-2.5 text-sm">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="yt-embed"
              checked={(devicePrefs?.youtubeEmbedMode ?? 'standard') === 'standard'}
              onChange={() => void updateDevicePreferences({ youtubeEmbedMode: 'standard' })}
              className="mt-1"
            />
            <div>
              <div className="font-medium text-[#F4F3EF]">{t.settings.youtubeStandard}</div>
              <p className="text-xs text-[#A9A8A1] mt-0.5">{t.settings.youtubeStandardHint}</p>
            </div>
          </label>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="yt-embed"
              checked={devicePrefs?.youtubeEmbedMode === 'nocookie'}
              onChange={() => void updateDevicePreferences({ youtubeEmbedMode: 'nocookie' })}
              className="mt-1"
            />
            <div>
              <div className="font-medium text-[#F4F3EF]">{t.settings.youtubeNoCookie}</div>
              <p className="text-xs text-[#A9A8A1] mt-0.5">{t.settings.youtubeNoCookieHint}</p>
            </div>
          </label>
        </div>
      </section>

      {/* Portable Backups (Google Drive / Local) */}
      <section className="rounded-lg surface-panel p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF]">{t.settings.backupSection}</h3>
          <p className="text-xs leading-relaxed text-[#A9A8A1]">{t.settings.backupHint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1]">
          <span>
            {t.settings.lastExport}:{' '}
            <strong className="text-[#F4F3EF] font-medium">
              {formatTimestamp(meta?.lastBackupExportAt)}
            </strong>
          </span>
          <MetaDot />
          <span>
            {t.settings.lastVerified}:{' '}
            <strong className="text-[#F4F3EF] font-medium">
              {formatTimestamp(meta?.lastBackupVerifiedAt)}
            </strong>
          </span>
          <MetaDot />
          <span className="tabular-nums">
            {t.settings.unexportedChanges(meta?.changesSinceLastBackup ?? 0)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <PrimaryButton onClick={() => void handleExportBackup()}>
            <Download className="h-4 w-4" />
            <span>{t.actions.exportBackup}</span>
          </PrimaryButton>

          <SecondaryButton onClick={() => verifyInputRef.current?.click()}>
            <ShieldCheck className="h-4 w-4" />
            <span>{t.actions.verifyBackup}</span>
          </SecondaryButton>

          <SecondaryButton onClick={() => restoreInputRef.current?.click()}>
            <Upload className="h-4 w-4" />
            <span>{t.actions.restoreBackup}</span>
          </SecondaryButton>

          <input
            ref={verifyInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleVerifyFile(e)}
          />
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handlePickRestoreFile(e)}
          />
        </div>

        {verifyResult && (
          <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-3.5 text-xs space-y-1.5">
            <div className={verifyResult.valid ? 'text-[#34D399] font-medium' : 'text-[#F87171] font-medium'}>
              {verifyResult.valid ? 'Read-Only Verification Passed (SHA-256 Verified)' : 'Verification Failed'}
            </div>
            {verifyResult.counts && (
              <div className="text-[#A9A8A1] tabular-nums">
                {verifyResult.counts.academicYears} years · {verifyResult.counts.semesters} semesters ·{' '}
                {verifyResult.counts.courses} courses · {verifyResult.counts.topics} topics ·{' '}
                {verifyResult.counts.exams} exams · {verifyResult.counts.topicProgress} mastery records
              </div>
            )}
            {verifyResult.errors.map((err, i) => (
              <div key={i} className="text-[#FCA5A5]">
                • {err}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Editable Gemini Prompt Templates */}
      <section
        id="prompt-templates"
        className="rounded-lg surface-panel p-6 space-y-4 scroll-mt-20"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[#F4F3EF]">
              {t.settings.promptTemplatesSection}
            </h3>
            <p className="text-xs leading-relaxed text-[#A9A8A1]">
              {t.settings.promptTemplatesHint}
            </p>
          </div>
          {hasAnyCustomTemplate && (
            <SecondaryButton
              onClick={() => void handleRestoreAllDefaults()}
              disabled={savingTemplate}
              className="text-xs min-h-[34px] px-3 py-1"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t.settings.restoreAllDefaults}</span>
            </SecondaryButton>
          )}
        </div>

        <div
          className="grid grid-cols-2 sm:grid-cols-5 gap-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-1"
          role="tablist"
          aria-label="Prompt template editor tabs"
        >
          {(
            [
              ['research', t.settings.templateTabResearch],
              ['verification', t.settings.templateTabVerification],
              ['formatting', t.settings.templateTabFormatting],
              ['jsonFix', t.settings.templateTabJsonFix],
              ['calendarExams', lang === 'he' ? 'יומן מבחנים' : 'Exam Calendar'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTemplateTab === key}
              onClick={() => setActiveTemplateTab(key)}
              className={`min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors truncate cursor-pointer ${
                activeTemplateTab === key
                  ? 'bg-[#161A21] text-[#F4F3EF]'
                  : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className={isActiveCustomized ? 'text-[#C8FF2E] font-medium' : 'text-[#A9A8A1]'}>
              {isActiveCustomized ? t.settings.templateStatusCustom : t.settings.templateStatusDefault}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyActiveBuiltPrompt()}
              className="inline-flex items-center gap-1.5 text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{lang === 'he' ? 'העתקת הפרומפט המלא' : 'Copy live prompt'}</span>
            </button>
          </div>

          <label htmlFor="prompt-template-editor" className="sr-only">
            {t.settings.promptTemplatesSection}
          </label>
          <textarea
            id="prompt-template-editor"
            rows={10}
            dir="ltr"
            value={templateDraft}
            onChange={(e) => setTemplateDraft(e.target.value)}
            className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-3 font-mono text-xs leading-relaxed text-[#E2E8F0]"
          />

          <p className="text-xs text-[#A9A8A1] leading-relaxed">
            {activeTemplateTab === 'calendarExams'
              ? lang === 'he'
                ? 'StudyOS ממלא אוטומטית את {{COURSE_LIST}} (עם מספרי הקורסים כולל אפסים מובילים) ואת {{CALENDAR_NAME}} בעת העתקת הפרומפט.'
                : 'StudyOS automatically fills {{COURSE_LIST}} (including leading-zero course codes) and {{CALENDAR_NAME}} whenever you copy this prompt.'
              : activeTemplateTab === 'jsonFix'
                ? lang === 'he'
                  ? 'כאשר JSON נכשל באימות, StudyOS ממלא אוטומטית את {{VALIDATION_ERRORS}} ברשימת השגיאות המדויקת ומאלץ את Gemini להחזיר בלוק ```json עם כפתור העתקה.'
                  : 'Whenever a pasted JSON fails validation, StudyOS automatically fills {{VALIDATION_ERRORS}} with the exact error list and forces Gemini to output a fenced ```json block with a Copy button.'
                : t.settings.schemaSyncNote}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <PrimaryButton
            onClick={() => void handleSaveTemplate()}
            disabled={savingTemplate || !isTemplateDirty}
          >
            <span>{t.settings.saveTemplate}</span>
          </PrimaryButton>

          <SecondaryButton
            onClick={() => void handleRestoreActiveDefault()}
            disabled={savingTemplate || (!isActiveCustomized && !isTemplateDirty)}
          >
            <RotateCcw className="h-4 w-4" />
            <span>{t.settings.restoreDefault}</span>
          </SecondaryButton>
        </div>

        {/* Custom Gemini Gem URL */}
        <div className="border-t border-[#F4F3EF]/[0.1] pt-4 space-y-2.5">
          <div className="space-y-1">
            <h4 className="text-xs font-semibold text-[#F4F3EF] flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#C8FF2E]" />
              <span>
                {lang === 'he'
                  ? 'קישור מותאם אישית ל-Gemini Gem (אופציונלי)'
                  : 'Custom Gemini Gem URL (Optional)'}
              </span>
            </h4>
            <p className="text-xs leading-relaxed text-[#A9A8A1]">
              {lang === 'he'
                ? 'הדבק את פרומפט המחקר פעם אחת בתוך Gemini Gem אישי ושמור כאן את הקישור שלו (https://gemini.google.com/...). כפתור ״פתיחת Gemini״ בהוספת קורס יפתח ישירות את ה-Gem שלך.'
                : 'Tip: Paste the Research Prompt once into your own Gemini Gem instructions, then save its link here (https://gemini.google.com/...). Add Course will open your custom Gem directly instead of the default Gemini page.'}
            </p>
          </div>
          <form onSubmit={(e) => void handleSaveGemUrl(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              dir="ltr"
              value={gemUrlDraft}
              onChange={(e) => {
                setGemUrlDraft(e.target.value);
                setGemUrlError(null);
              }}
              placeholder="https://gemini.google.com/gem/..."
              aria-label="Custom Gemini Gem URL"
              className="flex-1 min-w-[220px] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs font-mono text-[#F4F3EF]"
            />
            <PrimaryButton type="submit">
              <span>{lang === 'he' ? 'שמירת קישור' : 'Save Gem URL'}</span>
            </PrimaryButton>
            {syncedPrefs?.customGeminiGemUrl && (
              <>
                <a
                  href={safeGeminiHref(syncedPrefs.customGeminiGemUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-1.5 text-xs font-medium text-[#C8FF2E] hover:border-[#C8FF2E]/55"
                >
                  <span>{lang === 'he' ? 'פתיחת Gem' : 'Open Gem'}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <SecondaryButton onClick={() => void handleClearGemUrl()}>
                  <span>{lang === 'he' ? 'איפוס' : 'Clear'}</span>
                </SecondaryButton>
              </>
            )}
          </form>
          {gemUrlError && <p className="text-xs text-[#FCA5A5]">{gemUrlError}</p>}
        </div>
      </section>

      {/* External AI Schema v1.1 Downloads */}
      <section className="rounded-lg surface-panel p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF]">{t.settings.schemaSection}</h3>
          <p className="text-xs text-[#A9A8A1]">{t.settings.schemaHint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SecondaryButton onClick={() => void handleCopyPrompt()}>
            {copiedPrompt ? <Check className="h-4 w-4 text-[#34D399]" /> : <Copy className="h-4 w-4" />}
            <span>{copiedPrompt ? t.actions.copied : t.actions.copyPrompt}</span>
          </SecondaryButton>

          <SecondaryButton
            onClick={() =>
              downloadJsonFile(JSON.stringify(STUDYOS_SCHEMA_V1_1, null, 2), 'studyos-schema-v1.1.json')
            }
          >
            <Download className="h-4 w-4" />
            <span>Schema v1.1</span>
          </SecondaryButton>

          <SecondaryButton
            onClick={() =>
              downloadJsonFile(
                JSON.stringify(MINIMAL_COURSE_EXAMPLE, null, 2),
                'studyos-minimal-example.json',
              )
            }
          >
            <span>{t.settings.minimalExample}</span>
          </SecondaryButton>

          <SecondaryButton
            onClick={() =>
              downloadJsonFile(
                JSON.stringify(COMPLETE_COURSE_EXAMPLE, null, 2),
                'studyos-complete-example.json',
              )
            }
          >
            <span>{t.settings.completeExample}</span>
          </SecondaryButton>

          <SecondaryButton
            onClick={() =>
              downloadJsonFile(
                JSON.stringify(MODULE_APPEND_EXAMPLE, null, 2),
                'studyos-module-example.json',
              )
            }
          >
            <span>{t.settings.moduleExample}</span>
          </SecondaryButton>
        </div>
      </section>

      {/* Favorite Lecturers & Educational Channels */}
      <section className="rounded-lg surface-panel p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF] flex items-center gap-1.5">
            <Star className="h-4 w-4 text-[#FBBF24]" />
            <span>
              {lang === 'he' ? 'מרצים וערוצי לימוד מועדפים' : 'Favorite Lecturers & Channels'}
            </span>
          </h3>
          <p className="text-xs leading-relaxed text-[#A9A8A1]">
            {lang === 'he'
              ? 'מרצים מועדפים מקבלים עדיפות בהמלצות הסברים חלופיים ומוכללים אוטומטית בפרומפט המחקר ב-Gemini (ללא הסתרת חומר חובה ממרצים אחרים).'
              : 'Favorite lecturers and channels are prioritized when surfacing alternative explanations and automatically included in the Gemini research prompt (essential material from other lecturers is never hidden).'}
          </p>
        </div>

        <form onSubmit={(e) => void handleAddFavoriteLecturer(e)} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newFavoriteLecturer}
            onChange={(e) => setNewFavoriteLecturer(e.target.value)}
            placeholder={lang === 'he' ? 'למשל אביב צנזור, 3Blue1Brown...' : 'e.g. Aviv Censor, 3Blue1Brown, Prof. Leonard'}
            aria-label={lang === 'he' ? 'הוספת מרצה מועדף' : 'Add favorite lecturer or channel'}
            className="flex-1 min-w-[200px] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-xs text-[#F4F3EF]"
          />
          <SecondaryButton type="submit">
            <Plus className="h-3.5 w-3.5" />
            <span>{lang === 'he' ? 'הוספה' : 'Add Favorite'}</span>
          </SecondaryButton>
        </form>

        {(syncedPrefs?.favoriteLecturers ?? []).length > 0 ? (
          <div className="divide-y divide-[#F4F3EF]/[0.08] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F]">
            {(syncedPrefs?.favoriteLecturers ?? []).map((lec) => (
              <div key={lec} className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs">
                <span className="font-medium text-[#F4F3EF]">{lec}</span>
                <button
                  type="button"
                  onClick={() => void toggleFavoriteLecturer(lec)}
                  aria-label={`Remove ${lec} from favorites`}
                  className="text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#76756E]">
            {lang === 'he' ? 'טרם סומנו מרצים מועדפים.' : 'No favorite lecturers added yet.'}
          </p>
        )}
      </section>

      {/* Reusable Course Templates */}
      <section className="rounded-lg surface-panel p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF]">
            {lang === 'he' ? 'תבניות קורסים שמורות' : 'Saved Course Templates'}
          </h3>
          <p className="text-xs text-[#A9A8A1]">
            {lang === 'he'
              ? 'תבניות שומרות מבנה סילבוס בלבד ללא התקדמות אישית או מבחנים. ניתן להשתמש בהן ב״הוספת קורס״.'
              : 'Templates preserve reusable syllabus structure without personal progress or exams. Instantiate them from Add Course → From Template.'}
          </p>
        </div>

        {courseTemplates && courseTemplates.length > 0 ? (
          <div className="divide-y divide-[#F4F3EF]/[0.08] rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F]">
            {courseTemplates.map((tpl) => {
              const topicCount = tpl.modules.reduce((acc, m) => acc + m.topics.length, 0);
              return (
                <div key={tpl.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium text-[#F4F3EF]">{tpl.name}</div>
                    <div className="text-[#A9A8A1] tabular-nums">
                      {tpl.modules.length} modules · {topicCount} topics
                      {tpl.description ? ` · ${tpl.description}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteCourseTemplate(tpl.id)}
                    aria-label={`Delete template ${tpl.name}`}
                    className="p-1 text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[#76756E]">
            {lang === 'he'
              ? 'אין עדיין תבניות שמורות. ניתן לשמור תבנית מכל דף קורס.'
              : 'No saved course templates yet. Open any course and click "Save as Template".'}
          </p>
        )}
      </section>

      {/* Sample Cleanup & Version Info */}
      <section className="rounded-lg surface-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F4F3EF]">{t.settings.demoSection}</h3>
          <p className="text-xs text-[#A9A8A1]">{t.settings.demoHint}</p>
        </div>
        <SecondaryButton onClick={() => void handleClearDemo()}>
          <Trash2 className="h-4 w-4" />
          <span>{t.actions.clearDemo}</span>
        </SecondaryButton>
      </section>

      <div className="text-xs text-[#76756E] flex flex-wrap items-center gap-2">
        <span>StudyOS <Ltr>v{APP_VERSION}</Ltr></span>
        <MetaDot />
        <span>Local DB Schema <Ltr>v{CURRENT_DB_SCHEMA_VERSION}</Ltr></span>
        <MetaDot />
        <span>
          {user
            ? 'Local-first IndexedDB + Google Cloud Sync active'
            : 'Local-first browser storage (sign in with Google for cross-device sync or export backups)'}
        </span>
      </div>

      {/* Atomic Restore Confirmation Modal */}
      <Modal
        open={pendingRestoreCheck !== null}
        onClose={() => {
          setPendingRestoreRaw(null);
          setPendingRestoreCheck(null);
        }}
        title="Confirm Atomic Backup Restore"
        maxWidth="max-w-lg"
        footer={
          <>
            <SecondaryButton
              onClick={() => {
                setPendingRestoreRaw(null);
                setPendingRestoreCheck(null);
              }}
            >
              {t.actions.cancel}
            </SecondaryButton>
            <PrimaryButton
              disabled={!pendingRestoreCheck?.valid}
              onClick={() => void handleConfirmRestore()}
            >
              Replace Local Database
            </PrimaryButton>
          </>
        }
      >
        {pendingRestoreCheck && (
          <div className="space-y-4 text-sm">
            {pendingRestoreCheck.valid && pendingRestoreCheck.counts ? (
              <>
                <p className="text-xs text-[#A9A8A1]">
                  This validated backup will atomically replace your current local browser database.
                  Export a fresh backup first if you want to keep unsaved changes.
                </p>
                <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-3.5 text-xs space-y-1 tabular-nums">
                  <div className="text-[#34D399] font-medium">SHA-256 & Referential Integrity Verified</div>
                  <div className="text-[#A9A8A1]">
                    Exported: {formatTimestamp(pendingRestoreCheck.manifest?.exportedAt)}
                  </div>
                  <div className="text-[#F4F3EF]">
                    {pendingRestoreCheck.counts.academicYears} years ·{' '}
                    {pendingRestoreCheck.counts.semesters} semesters ·{' '}
                    {pendingRestoreCheck.counts.courses} courses ·{' '}
                    {pendingRestoreCheck.counts.topics} topics ·{' '}
                    {pendingRestoreCheck.counts.exams} exams ·{' '}
                    {pendingRestoreCheck.counts.topicProgress} mastery records
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-[#F87171] font-medium">
                  This file failed integrity verification and cannot be restored:
                </p>
                <ul className="space-y-1 text-xs text-[#FCA5A5]">
                  {pendingRestoreCheck.errors.map((e, i) => (
                    <li key={i}>• {e}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
