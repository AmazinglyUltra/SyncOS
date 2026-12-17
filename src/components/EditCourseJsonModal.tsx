import { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Code2,
  Copy,
  FileUp,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  CourseInstance,
  ModuleRecord,
  ResourceAssignment,
  TopicRecord,
} from '../domain/types';
import { parseAndValidateCourseJson } from '../domain/import/strictImporter';
import { buildJsonFixPrompt } from '../domain/schema/promptTemplates';
import {
  commitValidatedCourseJsonUpdate,
  previewCourseJsonUpdate,
  serializeCourseToSchemaV11Json,
} from '../domain/import/courseJsonEditor';
import { Ltr, MetaDot, Modal, PrimaryButton, SecondaryButton } from '../ui/Primitives';

interface EditCourseJsonModalProps {
  open: boolean;
  onClose: () => void;
  course: CourseInstance;
  modules: ModuleRecord[];
  topics: TopicRecord[];
  assignments: ResourceAssignment[];
}

export function EditCourseJsonModal(props: EditCourseJsonModalProps) {
  // Mount zero serialization or validation work until the dialog is explicitly opened
  if (!props.open) return null;
  return <EditCourseJsonModalInner {...props} />;
}

function formatByteSize(text: string): string {
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function EditCourseJsonModalInner({
  open,
  onClose,
  course,
  modules,
  topics,
  assignments,
}: EditCourseJsonModalProps) {
  const { t, lang, syncedPrefs, showToast } = useApp();

  const [incomingJson, setIncomingJson] = useState('');
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCurrent, setCopiedCurrent] = useState(false);
  const [copiedCorrection, setCopiedCorrection] = useState(false);
  const [pastedFeedback, setPastedFeedback] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    if (!incomingJson.trim()) return null;
    return parseAndValidateCourseJson(incomingJson);
  }, [incomingJson]);

  const diff = useMemo(() => {
    if (!parsed?.valid || !parsed.normalizedPayload || parsed.kind !== 'studyos-course') {
      return null;
    }
    return previewCourseJsonUpdate({
      payload: parsed.normalizedPayload,
      existingModules: modules,
      existingTopics: topics,
      existingAssignments: assignments,
    });
  }, [parsed, modules, topics, assignments]);

  async function handlePasteFromClipboard() {
    setErrorMsg(null);
    try {
      if (!navigator.clipboard?.readText) {
        setManualOpen(true);
        setErrorMsg(
          lang === 'he'
            ? 'גישה ללוח ההעתקה אינה נתמכת בדפדפן זה — הדבק ישירות בתיבה למטה (Ctrl/⌘+V).'
            : 'Clipboard read is not supported in this browser — paste directly in the box below (Ctrl/⌘+V).',
        );
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setErrorMsg(lang === 'he' ? 'הלוח ריק.' : 'Clipboard is empty.');
        return;
      }
      setIncomingJson(clipText);
      setSourceLabel(lang === 'he' ? 'הודבק מהלוח' : 'Pasted from clipboard');
      setPastedFeedback(true);
      setTimeout(() => setPastedFeedback(false), 2000);
    } catch {
      setManualOpen(true);
      setErrorMsg(
        lang === 'he'
          ? 'הדפדפן חסם גישה ללוח — הדבק ישירות בתיבה למטה (Ctrl/⌘+V).'
          : 'Clipboard access was blocked — paste directly in the box below (Ctrl/⌘+V).',
      );
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      if (!text.trim()) {
        setErrorMsg(lang === 'he' ? 'הקובץ ריק.' : 'The selected file is empty.');
        return;
      }
      setIncomingJson(text);
      setSourceLabel(file.name);
    } catch {
      setErrorMsg(lang === 'he' ? 'לא ניתן לקרוא את הקובץ.' : 'Unable to read the selected file.');
    }
  }

  async function handleCopyCurrentJson() {
    setErrorMsg(null);
    try {
      const serialized = serializeCourseToSchemaV11Json({
        course,
        modules,
        topics,
        assignments,
      });
      await navigator.clipboard.writeText(serialized);
      setCopiedCurrent(true);
      setTimeout(() => setCopiedCurrent(false), 2000);
    } catch {
      showToast(
        lang === 'he' ? 'העתקה ללוח נחסמה על ידי הדפדפן.' : 'Clipboard copy was blocked by the browser.',
        'error',
      );
    }
  }

  function handleLoadCurrentIntoManualEditor() {
    const serialized = serializeCourseToSchemaV11Json({
      course,
      modules,
      topics,
      assignments,
    });
    setIncomingJson(serialized);
    setSourceLabel(lang === 'he' ? 'JSON נוכחי נטען לעריכה' : 'Current course JSON loaded');
    setManualOpen(true);
    setErrorMsg(null);
  }

  async function handleCopyCorrection() {
    if (!parsed || parsed.errors.length === 0) return;
    const text = buildJsonFixPrompt({
      errors: parsed.errors,
      customTemplate: syncedPrefs?.promptTemplates?.jsonFix,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCorrection(true);
      setTimeout(() => setCopiedCorrection(false), 2500);
    } catch {
      showToast('Clipboard blocked — copy errors directly from the list.', 'error');
    }
  }

  async function handleSave() {
    if (!parsed?.valid || !parsed.normalizedPayload || parsed.kind !== 'studyos-course') return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const { course: saved } = await commitValidatedCourseJsonUpdate(
        course.id,
        parsed.normalizedPayload,
      );
      showToast(
        lang === 'he'
          ? `עודכן מבנה הקורס "${saved.title}" (כל ההתקדמות נשמרה)`
          : `Updated "${saved.title}" JSON (all progress preserved)`,
        'success',
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save course JSON.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={lang === 'he' ? `עדכון JSON · ${course.title}` : `Update Course JSON · ${course.title}`}
      maxWidth="max-w-2xl"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t.actions.cancel}</SecondaryButton>
          <PrimaryButton
            onClick={() => void handleSave()}
            disabled={
              submitting ||
              !incomingJson.trim() ||
              !parsed?.valid ||
              parsed.kind !== 'studyos-course'
            }
          >
            {lang === 'he' ? 'שמירת שינויים בקורס' : 'Save Course JSON'}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {/* Paste-First Action Panel — zero giant JSON rendered into DOM */}
        <div className="rounded-lg border border-[#F4F3EF]/[0.085] bg-[#0A0C0F] p-4 space-y-3.5">
          <div className="flex items-start gap-2.5 text-xs text-[#A9A8A1] leading-relaxed">
            <Code2 className="h-4 w-4 text-[#C8FF2E] shrink-0 mt-0.5" />
            <span>
              {lang === 'he'
                ? 'הדבק JSON מעודכן של הקורס כדי לעדכן מודולים, נושאים וקישורים. שמירה על externalId קיימים משמרת ב-100% שליטה, תרגול, זמני צפייה, סימניות ומבחנים.'
                : 'Paste a new course JSON to update modules, topics, and links. Keeping existing externalId values preserves 100% of mastery, practice, video progress, bookmarks, and exams.'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-[#C8FF2E] px-4 py-2 text-sm font-semibold text-[#080A04] hover:bg-[#D6FF5C] active:scale-[0.985] transition-all cursor-pointer"
            >
              {pastedFeedback ? (
                <Check className="h-4 w-4" />
              ) : (
                <ClipboardPaste className="h-4 w-4" />
              )}
              <span>
                {pastedFeedback
                  ? lang === 'he'
                    ? 'ה-JSON הודבק'
                    : 'JSON Pasted'
                  : lang === 'he'
                    ? 'הדבקת JSON חדש'
                    : 'Paste New JSON'}
              </span>
            </button>

            <SecondaryButton
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3.5 py-2 text-xs"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>{lang === 'he' ? 'העלאת קובץ .json' : 'Upload .json'}</span>
            </SecondaryButton>

            <SecondaryButton
              onClick={() => void handleCopyCurrentJson()}
              className="min-h-[40px] px-3.5 py-2 text-xs"
            >
              {copiedCurrent ? (
                <Check className="h-3.5 w-3.5 text-[#C8FF2E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copiedCurrent
                  ? t.actions.copied
                  : lang === 'he'
                    ? 'העתקת JSON נוכחי'
                    : 'Copy Current JSON'}
              </span>
            </SecondaryButton>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleFileUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          {/* Loaded payload chip (never dumps raw JSON onto screen) */}
          {incomingJson.trim().length > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-[#F4F3EF]/[0.08] bg-[#111419] px-3 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0 text-[#F4F3EF]">
                <span className="truncate font-medium">
                  {sourceLabel ?? (lang === 'he' ? 'JSON נטען' : 'JSON loaded')}
                </span>
                <MetaDot />
                <span className="font-mono text-[11px] text-[#A9A8A1] tabular-nums shrink-0">
                  {formatByteSize(incomingJson)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIncomingJson('');
                  setSourceLabel(null);
                  setErrorMsg(null);
                }}
                aria-label={lang === 'he' ? 'ניקוי JSON' : 'Clear pasted JSON'}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#A9A8A1] hover:bg-[#F4F3EF]/[0.06] hover:text-[#F87171] transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="h-3 w-3" />
                <span>{lang === 'he' ? 'ניקוי' : 'Clear'}</span>
              </button>
            </div>
          )}

          {/* Optional collapsible manual paste / fallback box */}
          <div className="pt-1 border-t border-[#F4F3EF]/[0.06]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setManualOpen((prev) => !prev)}
                aria-expanded={manualOpen}
                className="inline-flex items-center gap-1.5 text-xs text-[#A9A8A1] hover:text-[#F4F3EF] transition-colors cursor-pointer"
              >
                {manualOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>
                  {lang === 'he'
                    ? 'הדבקה ידנית (Ctrl/⌘+V) או עריכת טקסט'
                    : 'Paste manually (Ctrl/⌘+V) or inspect text'}
                </span>
              </button>

              {manualOpen && !incomingJson.trim() && (
                <button
                  type="button"
                  onClick={handleLoadCurrentIntoManualEditor}
                  className="text-xs text-[#C8FF2E] hover:text-[#D6FF5C] transition-colors cursor-pointer"
                >
                  {lang === 'he' ? 'טעינת ה-JSON הנוכחי לעורך' : 'Load current JSON'}
                </button>
              )}
            </div>

            {manualOpen && (
              <div className="mt-2.5">
                <label htmlFor="edit-course-json-editor" className="sr-only">
                  Paste new course JSON
                </label>
                <textarea
                  id="edit-course-json-editor"
                  rows={6}
                  dir="ltr"
                  spellCheck={false}
                  value={incomingJson}
                  placeholder='{"schemaVersion":"1.1","kind":"studyos-course","course":{...}}'
                  onChange={(e) => {
                    setIncomingJson(e.target.value);
                    setSourceLabel(lang === 'he' ? 'הודבק ידנית' : 'Manual paste');
                    setErrorMsg(null);
                  }}
                  className="w-full rounded-lg border border-[#F4F3EF]/[0.11] bg-[#08090B] p-3 font-mono text-xs leading-relaxed text-[#F4F3EF] placeholder:text-[#76756E] focus:border-[#C8FF2E]/50 focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[#F87171]/35 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
          >
            {errorMsg}
          </div>
        )}

        {/* Live Validation & Non-Destructive Diff Summary */}
        {parsed && (
          <div className="rounded-lg border border-[#F4F3EF]/[0.085] bg-[#0A0C0F] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#F4F3EF]">
                {lang === 'he' ? 'אימות ותצוגת שינויים' : 'Validation & Change Preview'}
              </span>
              <span
                className={`font-mono font-medium ${
                  parsed.valid && parsed.kind === 'studyos-course'
                    ? 'text-[#C8FF2E]'
                    : 'text-[#F87171]'
                }`}
              >
                {parsed.valid && parsed.kind === 'studyos-course'
                  ? lang === 'he'
                    ? 'תקין · מוכן לשמירה'
                    : 'Valid Schema v1.1 · Ready to save'
                  : parsed.kind === 'studyos-module'
                    ? 'Expected studyos-course JSON (not studyos-module)'
                    : `${parsed.errors.length} validation error(s)`}
              </span>
            </div>

            {diff && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-[#A9A8A1] tabular-nums">
                <span>
                  Modules: <span className="text-[#C8FF2E]">+{diff.modulesAdded}</span> / ~{diff.modulesUpdated}
                  {diff.modulesArchived > 0 && (
                    <span className="text-[#F59E0B]"> / {diff.modulesArchived} archived</span>
                  )}
                </span>
                <MetaDot />
                <span>
                  Topics: <span className="text-[#C8FF2E]">+{diff.topicsAdded}</span> / ~{diff.topicsUpdated}
                  {diff.topicsArchived > 0 && (
                    <span className="text-[#F59E0B]"> / {diff.topicsArchived} archived</span>
                  )}
                </span>
                <MetaDot />
                <span>
                  Resources: <span className="text-[#C8FF2E]">+{diff.resourcesAdded}</span> / ~{diff.resourcesUpdated}
                  {diff.resourcesArchived > 0 && (
                    <span className="text-[#F59E0B]"> / {diff.resourcesArchived} archived</span>
                  )}
                </span>
                {diff.videoTargetsReplaced > 0 && (
                  <>
                    <MetaDot />
                    <span className="text-[#38BDF8]">
                      {diff.videoTargetsReplaced} video target(s) rotated (prior archived)
                    </span>
                  </>
                )}
              </div>
            )}

            {parsed.warnings.length > 0 && (
              <ul className="space-y-1 text-xs text-[#F59E0B]">
                {parsed.warnings.slice(0, 4).map((w, idx) => (
                  <li key={idx}>• {w}</li>
                ))}
              </ul>
            )}

            {parsed.errors.length > 0 && (
              <div className="space-y-2">
                <ul className="space-y-1 text-xs text-[#FCA5A5] font-mono">
                  {parsed.errors.slice(0, 8).map((err, idx) => (
                    <li key={idx}>
                      <Ltr>{err.path}</Ltr>: {err.message}
                    </li>
                  ))}
                </ul>
                <SecondaryButton onClick={() => void handleCopyCorrection()} className="min-h-[34px] px-3 py-1 text-xs">
                  {copiedCorrection ? (
                    <Check className="h-3.5 w-3.5 text-[#C8FF2E]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedCorrection ? t.actions.copied : t.importModal.copyCorrection}</span>
                </SecondaryButton>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
