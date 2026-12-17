import { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardPaste, Code2, Copy, RotateCcw, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  CourseInstance,
  ModuleRecord,
  ResourceAssignment,
  TopicRecord,
} from '../domain/types';
import {
  buildValueFreeCorrectionRequest,
  parseAndValidateCourseJson,
} from '../domain/import/strictImporter';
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

export function EditCourseJsonModal({
  open,
  onClose,
  course,
  modules,
  topics,
  assignments,
}: EditCourseJsonModalProps) {
  const { t, lang, showToast } = useApp();

  const initialJson = useMemo(
    () =>
      serializeCourseToSchemaV11Json({
        course,
        modules,
        topics,
        assignments,
      }),
    [course, modules, topics, assignments],
  );

  const [draftJson, setDraftJson] = useState(initialJson);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedCorrection, setCopiedCorrection] = useState(false);
  const [pastedFeedback, setPastedFeedback] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftJson(initialJson);
      setErrorMsg(null);
      setCopiedJson(false);
      setCopiedCorrection(false);
      setPastedFeedback(false);
    }
  }, [open, initialJson]);

  const parsed = useMemo(() => {
    if (!draftJson.trim()) return null;
    return parseAndValidateCourseJson(draftJson);
  }, [draftJson]);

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

  const hasUnsavedChanges = draftJson.trim() !== initialJson.trim();

  async function handlePasteFromClipboard() {
    setErrorMsg(null);
    try {
      if (!navigator.clipboard?.readText) {
        setErrorMsg(
          lang === 'he'
            ? 'גישה ללוח ההעתקה אינה נתמכת בדפדפן זה — הדבק ישירות בעורך למטה (Ctrl/⌘+V).'
            : 'Clipboard read is not supported in this browser — paste directly in the editor below (Ctrl/⌘+V).',
        );
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setErrorMsg(lang === 'he' ? 'הלוח ריק.' : 'Clipboard is empty.');
        return;
      }
      setDraftJson(clipText);
      setPastedFeedback(true);
      setTimeout(() => setPastedFeedback(false), 2000);
    } catch {
      setErrorMsg(
        lang === 'he'
          ? 'הדפדפן חסם גישה ללוח — לחץ בתוך העורך למטה והדבק באמצעות Ctrl/⌘+V.'
          : 'Clipboard access was blocked — click inside the editor below and press Ctrl/⌘+V.',
      );
    }
  }

  async function handleCopyCurrentJson() {
    try {
      await navigator.clipboard.writeText(draftJson);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      showToast(
        lang === 'he' ? 'העתקה נחסמה — סמן והעתק ישירות מהעורך.' : 'Clipboard blocked — copy directly from the editor.',
        'error',
      );
    }
  }

  function handleFormatJson() {
    try {
      const obj = JSON.parse(draftJson);
      setDraftJson(JSON.stringify(obj, null, 2));
      setErrorMsg(null);
    } catch {
      setErrorMsg(
        lang === 'he'
          ? 'לא ניתן לעצב: יש שגיאת תחביר ב-JSON.'
          : 'Cannot format: fix JSON syntax errors first.',
      );
    }
  }

  async function handleCopyCorrection() {
    if (!parsed || parsed.errors.length === 0) return;
    const text = buildValueFreeCorrectionRequest(parsed.errors);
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
      title={lang === 'he' ? `עריכת JSON · ${course.title}` : `Edit Course JSON · ${course.title}`}
      maxWidth="max-w-4xl"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t.actions.cancel}</SecondaryButton>
          <PrimaryButton
            onClick={() => void handleSave()}
            disabled={
              submitting ||
              !hasUnsavedChanges ||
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
        {/* Progress preservation & toolbar */}
        <div className="rounded-lg border border-[#F4F3EF]/[0.085] bg-[#0A0C0F] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#A9A8A1]">
              <Code2 className="h-4 w-4 text-[#C8FF2E] shrink-0" />
              <span>
                {lang === 'he'
                  ? 'שמירה על externalId קיימים משמרת ב-100% שליטה, תרגול, זמני צפייה, סימניות ומבחנים.'
                  : 'Keeping existing externalId values preserves 100% of mastery, practice, video progress, bookmarks, and exams.'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-md bg-[#C8FF2E] px-3 py-1.5 text-xs font-semibold text-[#080A04] hover:bg-[#D6FF5C] transition-colors cursor-pointer"
            >
              {pastedFeedback ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <ClipboardPaste className="h-3.5 w-3.5" />
              )}
              <span>
                {pastedFeedback
                  ? lang === 'he'
                    ? 'הודבק מהלוח'
                    : 'Pasted JSON'
                  : lang === 'he'
                    ? 'הדבקת JSON מהלוח'
                    : 'Paste JSON'}
              </span>
            </button>

            <SecondaryButton onClick={() => void handleCopyCurrentJson()} className="min-h-[36px] px-3 py-1.5 text-xs">
              {copiedJson ? <Check className="h-3.5 w-3.5 text-[#C8FF2E]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>
                {copiedJson
                  ? t.actions.copied
                  : lang === 'he'
                    ? 'העתקת JSON נוכחי'
                    : 'Copy JSON'}
              </span>
            </SecondaryButton>

            <SecondaryButton onClick={handleFormatJson} className="min-h-[36px] px-3 py-1.5 text-xs">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{lang === 'he' ? 'עיצוב JSON' : 'Format'}</span>
            </SecondaryButton>

            {hasUnsavedChanges && (
              <SecondaryButton
                onClick={() => {
                  setDraftJson(initialJson);
                  setErrorMsg(null);
                }}
                className="min-h-[36px] px-3 py-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{lang === 'he' ? 'איפוס' : 'Reset'}</span>
              </SecondaryButton>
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

        {/* Code Editor */}
        <div>
          <label htmlFor="edit-course-json-editor" className="sr-only">
            Course JSON editor
          </label>
          <textarea
            id="edit-course-json-editor"
            rows={11}
            dir="ltr"
            spellCheck={false}
            value={draftJson}
            onChange={(e) => {
              setDraftJson(e.target.value);
              setErrorMsg(null);
            }}
            className="w-full min-h-[210px] max-h-[36vh] rounded-lg border border-[#F4F3EF]/[0.11] bg-[#0A0C0F] p-3.5 font-mono text-xs leading-relaxed text-[#F4F3EF] focus:border-[#C8FF2E]/50 focus:outline-none"
          />
        </div>

        {/* Live Validation & Non-Destructive Diff Summary */}
        {parsed && (
          <div className="rounded-lg border border-[#F4F3EF]/[0.085] bg-[#0A0C0F] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#F4F3EF]">
                {lang === 'he' ? 'אימות ותצוגת שינויים' : 'Live Validation & Change Preview'}
              </span>
              <span
                className={`font-mono font-medium ${
                  parsed.valid && parsed.kind === 'studyos-course'
                    ? 'text-[#C8FF2E]'
                    : 'text-[#F87171]'
                }`}
              >
                {parsed.valid && parsed.kind === 'studyos-course'
                  ? hasUnsavedChanges
                    ? lang === 'he'
                      ? 'תקין · מוכן לשמירה'
                      : 'Valid Schema v1.1 · Ready to save'
                    : lang === 'he'
                      ? 'תקין · ללא שינויים'
                      : 'Valid Schema v1.1 · No edits yet'
                  : parsed.kind === 'studyos-module'
                    ? 'Expected studyos-course JSON (not studyos-module)'
                    : `${parsed.errors.length} validation error(s)`}
              </span>
            </div>

            {diff && hasUnsavedChanges && (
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
