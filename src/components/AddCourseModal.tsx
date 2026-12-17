import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { Check, ClipboardPaste, Code2, Copy, ExternalLink, SlidersHorizontal, Upload, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../storage/db';
import {
  createAcademicYear,
  createCourseFromTemplate,
  createCourseManual,
  createSemester,
  duplicateCourseForRetake,
} from '../storage/repositories/academicRepo';
import {
  buildFormattingPrompt,
  buildJsonFixPrompt,
  buildResearchPrompt,
  buildVerificationPrompt,
  GEMINI_WEB_URL,
  type CoursePromptTemplateKey,
} from '../domain/schema/promptTemplates';
import {
  commitValidatedCourseImport,
  parseAndValidateCourseJson,
} from '../domain/import/strictImporter';
import { formatYearSemester, normalizeAcademicYearName } from '../domain/dates/academicFormat';
import { Ltr, MetaDot, Modal, PrimaryButton, SecondaryButton } from '../ui/Primitives';
import { safeGeminiHref } from '../domain/security/urlValidation';

export function AddCourseModal() {
  const {
    t,
    lang,
    syncedPrefs,
    addCourseModalOpen,
    addCoursePresetSemesterId,
    addCourseInitialTab,
    closeAddCourseModal,
    showToast,
  } = useApp();
  const navigate = useNavigate();

  const years = useLiveQuery(
    () => db.academicYears.filter((y) => y.deletedAt === null).sortBy('order'),
    [],
  );
  const semesters = useLiveQuery(
    () => db.semesters.filter((s) => s.deletedAt === null).sortBy('order'),
    [],
  );
  const courses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null).toArray(),
    [],
  );
  const templates = useLiveQuery(
    () => db.courseTemplates.filter((tpl) => tpl.deletedAt === null).toArray(),
    [],
  );

  const [tab, setTab] = useState<'json' | 'manual' | 'duplicate' | 'template'>('json');
  const [semesterId, setSemesterId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // JSON Import & Gemini Research Assistant state
  const [rawJson, setRawJson] = useState('');
  const [sourceMethod, setSourceMethod] = useState<'json_paste' | 'json_file'>('json_paste');
  const [showManualJsonInput, setShowManualJsonInput] = useState(false);
  const [pastedFeedback, setPastedFeedback] = useState(false);
  const [copiedKey, setCopiedKey] = useState<CoursePromptTemplateKey | null>(null);
  const [copiedCorrection, setCopiedCorrection] = useState(false);
  const [fallbackPromptKey, setFallbackPromptKey] = useState<CoursePromptTemplateKey>('research');
  const [showPromptFallback, setShowPromptFallback] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Manual course state
  const [manualTitle, setManualTitle] = useState('');
  const [manualTitleHe, setManualTitleHe] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualLecturer, setManualLecturer] = useState('');
  const [manualCredits, setManualCredits] = useState('');
  const [manualMoodle, setManualMoodle] = useState('');

  // Duplicate retake state
  const [sourceCourseId, setSourceCourseId] = useState('');
  const [retakeTitle, setRetakeTitle] = useState('');

  // Course template state
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateCourseTitle, setTemplateCourseTitle] = useState('');
  const [templateCourseCode, setTemplateCourseCode] = useState('');

  useEffect(() => {
    if (addCourseModalOpen) {
      setTab(addCourseInitialTab);
      setErrorMsg(null);
      setShowManualJsonInput(false);
      setPastedFeedback(false);
      setCopiedKey(null);
      setCopiedCorrection(false);
      setFallbackPromptKey('research');
      setShowPromptFallback(false);
      const defaultSem =
        addCoursePresetSemesterId ||
        semesters?.find((s) => !s.isArchived)?.id ||
        semesters?.[0]?.id ||
        '';
      setSemesterId(defaultSem);
      if (courses && courses.length > 0 && !sourceCourseId) {
        setSourceCourseId(courses[0]!.id);
      }
      if (templates && templates.length > 0 && !selectedTemplateId) {
        setSelectedTemplateId(templates[0]!.id);
      }
    }
  }, [addCourseModalOpen, addCourseInitialTab, addCoursePresetSemesterId, semesters, courses, templates]);

  const yearNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const y of years ?? []) m.set(y.id, normalizeAcademicYearName(y.name));
    return m;
  }, [years]);

  const jsonPreview = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseAndValidateCourseJson(rawJson);
  }, [rawJson]);

  const researchPrompt = useMemo(
    () =>
      buildResearchPrompt({
        customTemplate: syncedPrefs?.promptTemplates?.research,
        favoriteLecturers: syncedPrefs?.favoriteLecturers,
      }),
    [syncedPrefs?.promptTemplates?.research, syncedPrefs?.favoriteLecturers],
  );
  const verificationPrompt = useMemo(
    () => buildVerificationPrompt({ customTemplate: syncedPrefs?.promptTemplates?.verification }),
    [syncedPrefs?.promptTemplates?.verification],
  );
  const formattingPrompt = useMemo(
    () => buildFormattingPrompt({ customTemplate: syncedPrefs?.promptTemplates?.formatting }),
    [syncedPrefs?.promptTemplates?.formatting],
  );
  const jsonFixPrompt = useMemo(
    () =>
      buildJsonFixPrompt({
        errors: jsonPreview?.errors,
        customTemplate: syncedPrefs?.promptTemplates?.jsonFix,
      }),
    [jsonPreview?.errors, syncedPrefs?.promptTemplates?.jsonFix],
  );

  const activeFallbackPrompt =
    fallbackPromptKey === 'research'
      ? researchPrompt
      : fallbackPromptKey === 'verification'
        ? verificationPrompt
        : fallbackPromptKey === 'formatting'
          ? formattingPrompt
          : jsonFixPrompt;

  const activeFallbackLabel =
    fallbackPromptKey === 'research'
      ? t.importModal.promptLabelResearch
      : fallbackPromptKey === 'verification'
        ? t.importModal.promptLabelVerification
        : fallbackPromptKey === 'formatting'
          ? t.importModal.promptLabelFormatting
          : t.importModal.promptLabelJsonFix;

  async function ensureSemesterExists(): Promise<string> {
    if (semesterId) return semesterId;
    const year = await createAcademicYear('Year 1');
    const sem = await createSemester({
      academicYearId: year.id,
      name: 'Semester A',
      kind: 'semester_a',
      setActive: true,
    });
    setSemesterId(sem.id);
    return sem.id;
  }

  async function copyPromptByKey(key: CoursePromptTemplateKey) {
    const text =
      key === 'research'
        ? researchPrompt
        : key === 'verification'
          ? verificationPrompt
          : key === 'formatting'
            ? formattingPrompt
            : jsonFixPrompt;
    setFallbackPromptKey(key);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2500);
    } catch {
      setShowPromptFallback(true);
    }
  }

  async function handleCopyCorrection() {
    if (!jsonPreview || jsonPreview.errors.length === 0) return;
    try {
      await navigator.clipboard.writeText(jsonFixPrompt);
      setCopiedCorrection(true);
      setTimeout(() => setCopiedCorrection(false), 2500);
    } catch {
      setFallbackPromptKey('jsonFix');
      setShowPromptFallback(true);
      showToast('Clipboard blocked — copy the fix prompt from the selectable box above.', 'error');
    }
  }

  async function handlePasteJsonFromClipboard() {
    setErrorMsg(null);
    try {
      if (!navigator.clipboard?.readText) {
        setShowManualJsonInput(true);
        setErrorMsg(
          lang === 'he'
            ? 'קריאה אוטומטית מהלוח אינה זמינה בדפדפן זה — הדבק ישירות בתיבה למטה.'
            : 'Automatic clipboard read is not supported in this browser — paste into the manual editor below.',
        );
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setErrorMsg(
          lang === 'he'
            ? 'הלוח ריק. העתק קודם את ה-JSON מ-Gemini.'
            : 'Clipboard is empty. Copy the course JSON from Gemini first.',
        );
        return;
      }
      setRawJson(clipText);
      setSourceMethod('json_paste');
      setPastedFeedback(true);
      setTimeout(() => setPastedFeedback(false), 2200);
    } catch {
      setShowManualJsonInput(true);
      setErrorMsg(
        lang === 'he'
          ? 'הדפדפן חסם גישה ללוח — הדבק ישירות בתיבה למטה (Ctrl/⌘+V).'
          : 'Browser blocked clipboard access — press Ctrl/⌘+V in the manual editor below.',
      );
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawJson(text);
      setSourceMethod('json_file');
      setErrorMsg(null);
    } catch {
      setErrorMsg('Unable to read the selected file.');
    }
    e.target.value = '';
  }

  async function handleConfirmJsonImport() {
    if (!jsonPreview?.valid || !jsonPreview.normalizedPayload) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const targetSemId = await ensureSemesterExists();
      const { course } = await commitValidatedCourseImport(jsonPreview.normalizedPayload, {
        semesterId: targetSemId,
        sourceMethod,
      });
      setRawJson('');
      closeAddCourseModal();
      showToast(`Imported "${course.title}"`, 'success');
      navigate(`/courses/${course.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    if (!manualTitle.trim()) {
      setErrorMsg('Course name is required.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const targetSemId = await ensureSemesterExists();
      const parsedCredits = manualCredits.trim() ? Number(manualCredits.trim()) : undefined;
      const course = await createCourseManual({
        semesterId: targetSemId,
        title: manualTitle,
        titleHe: manualTitleHe || undefined,
        code: manualCode || undefined,
        lecturer: manualLecturer || undefined,
        credits: parsedCredits,
        moodleUrl: manualMoodle || null,
      });
      setManualTitle('');
      setManualTitleHe('');
      setManualCode('');
      setManualLecturer('');
      setManualCredits('');
      setManualMoodle('');
      closeAddCourseModal();
      showToast(`Created "${course.title}"`, 'success');
      navigate(`/courses/${course.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create course.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDuplicateRetake(e: React.FormEvent) {
    e.preventDefault();
    if (!sourceCourseId) {
      setErrorMsg('Select a course to duplicate.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const targetSemId = await ensureSemesterExists();
      const dup = await duplicateCourseForRetake(
        sourceCourseId,
        targetSemId,
        retakeTitle || undefined,
      );
      setRetakeTitle('');
      closeAddCourseModal();
      showToast(`Duplicated "${dup.title}" for independent retake`, 'success');
      navigate(`/courses/${dup.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to duplicate course.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateFromTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTemplateId || !templateCourseTitle.trim()) {
      setErrorMsg('Select a template and enter a course title.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const targetSemId = await ensureSemesterExists();
      const created = await createCourseFromTemplate({
        templateId: selectedTemplateId,
        semesterId: targetSemId,
        title: templateCourseTitle,
        code: templateCourseCode || undefined,
      });
      setTemplateCourseTitle('');
      setTemplateCourseCode('');
      closeAddCourseModal();
      showToast(`Created "${created.title}" from template`, 'success');
      navigate(`/courses/${created.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create from template.');
    } finally {
      setSubmitting(false);
    }
  }

  const footer =
    tab === 'json' ? (
      <>
        <SecondaryButton onClick={closeAddCourseModal}>{t.actions.cancel}</SecondaryButton>
        <PrimaryButton
          onClick={() => void handleConfirmJsonImport()}
          disabled={submitting || !jsonPreview?.valid || jsonPreview.kind !== 'studyos-course'}
        >
          {t.importModal.confirmImport}
        </PrimaryButton>
      </>
    ) : tab === 'manual' ? (
      <>
        <SecondaryButton onClick={closeAddCourseModal}>{t.actions.cancel}</SecondaryButton>
        <PrimaryButton
          onClick={() => void handleCreateManual({ preventDefault: () => {} } as React.FormEvent)}
          disabled={submitting || !manualTitle.trim()}
        >
          {t.actions.save}
        </PrimaryButton>
      </>
    ) : tab === 'template' ? (
      <>
        <SecondaryButton onClick={closeAddCourseModal}>{t.actions.cancel}</SecondaryButton>
        <PrimaryButton
          onClick={() =>
            void handleCreateFromTemplate({ preventDefault: () => {} } as React.FormEvent)
          }
          disabled={submitting || !selectedTemplateId || !templateCourseTitle.trim()}
        >
          Create from Template
        </PrimaryButton>
      </>
    ) : (
      <>
        <SecondaryButton onClick={closeAddCourseModal}>{t.actions.cancel}</SecondaryButton>
        <PrimaryButton
          onClick={() => void handleDuplicateRetake({ preventDefault: () => {} } as React.FormEvent)}
          disabled={submitting || !sourceCourseId}
        >
          {t.actions.duplicateRetake}
        </PrimaryButton>
      </>
    );

  return (
    <Modal
      open={addCourseModalOpen}
      onClose={closeAddCourseModal}
      title={t.importModal.title}
      maxWidth="max-w-2xl"
      footer={footer}
    >
      <div className="space-y-5">
        {/* Segmented Mode Tabs */}
        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-1"
          role="tablist"
        >
          {(
            [
              ['json', t.importModal.tabJson],
              ['manual', t.importModal.tabManual],
              ['template', 'From Template'],
              ['duplicate', t.importModal.tabDuplicate],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                setErrorMsg(null);
              }}
              className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors truncate cursor-pointer ${
                tab === key
                  ? 'bg-[#161A21] text-[#F4F3EF]'
                  : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Destination Semester Selector */}
        <div>
          <label
            htmlFor="dest-semester"
            className="block text-xs font-medium text-[#A9A8A1] mb-1.5"
          >
            {t.importModal.destinationSemester}
          </label>
          {semesters && semesters.length > 0 ? (
            <select
              id="dest-semester"
              value={semesterId}
              onChange={(e) => setSemesterId(e.target.value)}
              className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2.5 text-sm text-[#F4F3EF]"
            >
              {semesters.map((s) => {
                const yr = yearNameMap.get(s.academicYearId);
                return (
                  <option key={s.id} value={s.id}>
                    {formatYearSemester(yr, s.name)}
                    {s.isArchived ? ' (Archived)' : ''}
                  </option>
                );
              })}
            </select>
          ) : (
            <p className="text-xs text-[#A9A8A1]">
              A default Year 1 | Semester A will be created automatically when you confirm.
            </p>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[#7F1D1D] bg-[#1F1215] px-3.5 py-2.5 text-sm text-[#FCA5A5]"
          >
            {errorMsg}
          </div>
        )}

        {/* TAB 1: External Gemini Research Assistant & JSON Import */}
        {tab === 'json' && (
          <div className="space-y-4">
            {/* Lightweight Gemini Research Assistant */}
            <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#F4F3EF]">
                  {t.importModal.researchAssistantTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    closeAddCourseModal();
                    navigate('/settings#prompt-templates');
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#C8FF2E] hover:underline cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{t.importModal.editTemplatesLink}</span>
                </button>
              </div>

              <p className="text-xs leading-relaxed text-[#A9A8A1]">
                {t.importModal.researchAssistantHint}
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={safeGeminiHref(syncedPrefs?.customGeminiGemUrl || GEMINI_WEB_URL)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void copyPromptByKey('research')}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#C8FF2E] px-4 py-2 text-sm font-semibold text-[#080A04] hover:bg-[#D6FF5C] transition-colors cursor-pointer"
                >
                  {copiedKey === 'research' ? (
                    <Check className="h-4 w-4 text-[#080A04]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {copiedKey === 'research'
                      ? `${t.actions.copied} · Gemini`
                      : t.importModal.copyResearchAndOpenGemini}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-90" />
                </a>

                {syncedPrefs?.customGeminiGemUrl && (
                  <a
                    href={safeGeminiHref(syncedPrefs.customGeminiGemUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#C8FF2E]/35 bg-[#C8FF2E]/10 px-3 py-2 text-xs font-medium text-[#C8FF2E] hover:bg-[#C8FF2E]/18 transition-colors"
                  >
                    <span>Open My StudyOS Gem</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}

                <SecondaryButton onClick={() => void copyPromptByKey('verification')}>
                  {copiedKey === 'verification' ? (
                    <Check className="h-4 w-4 text-[#34D399]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {copiedKey === 'verification'
                      ? t.actions.copied
                      : t.importModal.copyVerificationPrompt}
                  </span>
                </SecondaryButton>

                <SecondaryButton onClick={() => void copyPromptByKey('formatting')}>
                  {copiedKey === 'formatting' ? (
                    <Check className="h-4 w-4 text-[#34D399]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {copiedKey === 'formatting'
                      ? t.actions.copied
                      : t.importModal.copyFormattingPromptShort}
                  </span>
                </SecondaryButton>

                <SecondaryButton onClick={() => void copyPromptByKey('jsonFix')}>
                  {copiedKey === 'jsonFix' ? (
                    <Check className="h-4 w-4 text-[#34D399]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {copiedKey === 'jsonFix'
                      ? t.actions.copied
                      : jsonPreview && jsonPreview.errors.length > 0
                        ? t.importModal.copyCorrection
                        : t.importModal.copyJsonFixPrompt}
                  </span>
                </SecondaryButton>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F4F3EF]/[0.1]/70">
                <button
                  type="button"
                  onClick={() => setShowPromptFallback((v) => !v)}
                  className="text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                >
                  {showPromptFallback
                    ? t.importModal.hidePromptFallback
                    : t.importModal.showPromptFallback}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e)}
                />
              </div>

              {showPromptFallback && (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="prompt-fallback-textarea"
                      className="text-xs text-[#A9A8A1]"
                    >
                      {t.importModal.clipboardFallbackLabel(activeFallbackLabel)}
                    </label>
                    <div className="flex flex-wrap items-center gap-1 text-[11px]">
                      {(
                        [
                          ['research', t.settings.templateTabResearch],
                          ['verification', t.settings.templateTabVerification],
                          ['formatting', t.settings.templateTabFormatting],
                          ['jsonFix', t.settings.templateTabJsonFix],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setFallbackPromptKey(k)}
                          className={`rounded px-2 py-0.5 cursor-pointer ${
                            fallbackPromptKey === k
                              ? 'bg-[#161A21] text-[#F4F3EF]'
                              : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    id="prompt-fallback-textarea"
                    readOnly
                    rows={5}
                    dir="ltr"
                    value={activeFallbackPrompt}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-2.5 font-mono text-xs text-[#C9D3DF]"
                  />
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F4F3EF]">
                  {lang === 'he' ? 'ייבוא JSON של הקורס' : 'Import Course JSON'}
                </span>
                <div className="flex items-center gap-3">
                  {rawJson.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawJson('');
                        setErrorMsg(null);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>{lang === 'he' ? 'ניקוי' : 'Clear'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowManualJsonInput((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>
                      {showManualJsonInput
                        ? lang === 'he'
                          ? 'הסתרת עורך JSON'
                          : 'Hide JSON editor'
                        : lang === 'he'
                          ? 'עריכה / הדבקה ידנית'
                          : 'Edit / paste manually'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handlePasteJsonFromClipboard()}
                  className="inline-flex min-h-[42px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-lg border border-[#C8FF2E]/45 bg-[#C8FF2E]/[0.12] px-4 py-2 text-sm font-semibold text-[#C8FF2E] hover:bg-[#C8FF2E]/[0.2] transition-colors cursor-pointer"
                >
                  {pastedFeedback ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <ClipboardPaste className="h-4 w-4" />
                  )}
                  <span>
                    {pastedFeedback
                      ? lang === 'he'
                        ? 'ה-JSON הודבק!'
                        : 'JSON Pasted!'
                      : rawJson.trim().length > 0
                        ? lang === 'he'
                          ? 'הדבקת JSON חדש מהלוח'
                          : 'Paste Replacement JSON'
                        : lang === 'he'
                          ? 'הדבקת JSON מהלוח'
                          : 'Paste JSON'}
                  </span>
                </button>

                <SecondaryButton onClick={() => fileInputRef.current?.click()} className="min-h-[42px]">
                  <Upload className="h-4 w-4" />
                  <span>{t.importModal.uploadJsonBtn}</span>
                </SecondaryButton>
              </div>

              {showManualJsonInput && (
                <div className="pt-1">
                  <label htmlFor="paste-json" className="sr-only">
                    {t.importModal.pasteJsonLabel}
                  </label>
                  <textarea
                    id="paste-json"
                    rows={7}
                    value={rawJson}
                    onChange={(e) => {
                      setRawJson(e.target.value);
                      setSourceMethod('json_paste');
                    }}
                    placeholder='{"schemaVersion": "1.1", "kind": "studyos-course", "course": { ... }}'
                    dir="ltr"
                    spellCheck={false}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-3 font-mono text-xs text-[#F4F3EF] placeholder:text-[#76756E]"
                  />
                </div>
              )}
            </div>

            {jsonPreview && (
              <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#F4F3EF]">
                    {t.importModal.previewTitle}
                  </span>
                  <span
                    className={`text-xs font-medium ${
                      jsonPreview.valid ? 'text-[#34D399]' : 'text-[#F87171]'
                    }`}
                  >
                    {jsonPreview.valid ? 'Valid Schema v1.1' : `${jsonPreview.errors.length} validation error(s)`}
                  </span>
                </div>

                {jsonPreview.summary && (
                  <div className="space-y-1.5 text-sm">
                    <div className="font-medium text-[#F4F3EF]">
                      {jsonPreview.summary.courseTitle}{' '}
                      {jsonPreview.summary.courseCode && (
                        <Ltr className="text-xs text-[#A9A8A1] ms-1">
                          ({jsonPreview.summary.courseCode})
                        </Ltr>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1] tabular-nums">
                      <span>{jsonPreview.summary.moduleCount} modules</span>
                      <MetaDot />
                      <span>{jsonPreview.summary.topicCount} topics</span>
                      <MetaDot />
                      <span>{jsonPreview.summary.assignmentCount} resources</span>
                      <MetaDot />
                      <span>{jsonPreview.summary.essentialCount} essential</span>
                      <MetaDot />
                      <span>{jsonPreview.summary.validUrlCount} links with valid syntax</span>
                      {jsonPreview.summary.needsLinkCount > 0 && (
                        <>
                          <MetaDot />
                          <span className="text-[#FBBF24]">
                            {jsonPreview.summary.needsLinkCount} needs link
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {jsonPreview.warnings.length > 0 && (
                  <ul className="space-y-1 text-xs text-[#FBBF24]">
                    {jsonPreview.warnings.slice(0, 5).map((w, idx) => (
                      <li key={idx}>• {w}</li>
                    ))}
                  </ul>
                )}

                {jsonPreview.errors.length > 0 && (
                  <div className="space-y-2">
                    <ul className="space-y-1 text-xs text-[#FCA5A5] font-mono">
                      {jsonPreview.errors.slice(0, 8).map((err, idx) => (
                        <li key={idx}>
                          <Ltr>{err.path}</Ltr>: {err.message}
                        </li>
                      ))}
                    </ul>
                    <SecondaryButton onClick={() => void handleCopyCorrection()}>
                      {copiedCorrection ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedCorrection ? t.actions.copied : t.importModal.copyCorrection}</span>
                    </SecondaryButton>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Create Course Manually (Only name required) */}
        {tab === 'manual' && (
          <form onSubmit={(e) => void handleCreateManual(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="manual-title" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                  {t.importModal.courseNameLabel}
                </label>
                <input
                  id="manual-title"
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Linear Algebra"
                  className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                />
              </div>
              <div>
                <label htmlFor="manual-title-he" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                  {t.importModal.courseNameHeLabel}
                </label>
                <input
                  id="manual-title-he"
                  type="text"
                  dir="rtl"
                  value={manualTitleHe}
                  onChange={(e) => setManualTitleHe(e.target.value)}
                  placeholder="אלגברה לינארית"
                  className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="manual-code" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                  {t.importModal.courseCodeLabel}
                </label>
                <input
                  id="manual-code"
                  type="text"
                  dir="ltr"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="0300141"
                  className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm font-mono tabular-nums text-[#F4F3EF]"
                />
              </div>
              <div>
                <label htmlFor="manual-lecturer" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                  {t.importModal.lecturerLabel}
                </label>
                <input
                  id="manual-lecturer"
                  type="text"
                  value={manualLecturer}
                  onChange={(e) => setManualLecturer(e.target.value)}
                  placeholder="Prof. Aviv Censor"
                  className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                />
              </div>
              <div>
                <label htmlFor="manual-credits" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                  {t.importModal.creditsLabel}
                </label>
                <input
                  id="manual-credits"
                  type="number"
                  step="0.5"
                  min="0"
                  max="30"
                  dir="ltr"
                  value={manualCredits}
                  onChange={(e) => setManualCredits(e.target.value)}
                  placeholder="4.5"
                  className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm tabular-nums text-[#F4F3EF]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="manual-moodle" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                {t.importModal.moodleUrlLabel}
              </label>
              <input
                id="manual-moodle"
                type="url"
                dir="ltr"
                value={manualMoodle}
                onChange={(e) => setManualMoodle(e.target.value)}
                placeholder="https://moodle.sce.ac.il/..."
                className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
              />
            </div>
          </form>
        )}

        {/* TAB 3: Duplicate Existing Course (Independent Retake) */}
        {tab === 'duplicate' && (
          <form onSubmit={(e) => void handleDuplicateRetake(e)} className="space-y-4">
            <p className="text-xs leading-relaxed text-[#A9A8A1]">{t.importModal.retakeNote}</p>
            {courses && courses.length > 0 ? (
              <>
                <div>
                  <label htmlFor="dup-source" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                    {t.importModal.sourceCourseLabel}
                  </label>
                  <select
                    id="dup-source"
                    value={sourceCourseId}
                    onChange={(e) => setSourceCourseId(e.target.value)}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2.5 text-sm text-[#F4F3EF]"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} {c.code ? `(${c.code})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="dup-title" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                    Optional New Title (defaults to original)
                  </label>
                  <input
                    id="dup-title"
                    type="text"
                    value={retakeTitle}
                    onChange={(e) => setRetakeTitle(e.target.value)}
                    placeholder="Linear Algebra (Retake)"
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                  />
                </div>
              </>
            ) : (
              <p className="text-sm text-[#A9A8A1]">No existing courses available to duplicate yet.</p>
            )}
          </form>
        )}
        {/* TAB 4: Create from Reusable Course Template */}
        {tab === 'template' && (
          <form onSubmit={(e) => void handleCreateFromTemplate(e)} className="space-y-4">
            <p className="text-xs leading-relaxed text-[#A9A8A1]">
              Create a new course using a saved template structure with fresh IDs and clean 0% progress (no viewing history or exam dates are copied).
            </p>
            {templates && templates.length > 0 ? (
              <>
                <div>
                  <label htmlFor="tpl-select" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                    Saved Template
                  </label>
                  <select
                    id="tpl-select"
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2.5 text-sm text-[#F4F3EF]"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({tpl.modules.length} modules)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="tpl-course-title" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                      New Course Title (Required)
                    </label>
                    <input
                      id="tpl-course-title"
                      type="text"
                      required
                      value={templateCourseTitle}
                      onChange={(e) => setTemplateCourseTitle(e.target.value)}
                      placeholder="Linear Algebra 2"
                      className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                    />
                  </div>
                  <div>
                    <label htmlFor="tpl-course-code" className="block text-xs font-medium text-[#A9A8A1] mb-1.5">
                      Course Code (Optional)
                    </label>
                    <input
                      id="tpl-course-code"
                      type="text"
                      dir="ltr"
                      value={templateCourseCode}
                      onChange={(e) => setTemplateCourseCode(e.target.value)}
                      placeholder="0300142"
                      className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm font-mono text-[#F4F3EF]"
                    />
                  </div>
                </div>
              </>
            ) : (
              <p className="text-sm text-[#A9A8A1]">
                No saved templates yet. Open any course and click &quot;Save as Template&quot; to reuse its syllabus structure.
              </p>
            )}
          </form>
        )}
      </div>
    </Modal>
  );
}
