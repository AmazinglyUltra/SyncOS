import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkPlus,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Flag,
  Focus,
  FolderSync,
  GitBranch,
  Link2,
  List,
  Plus,
  Star,
  Target,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import {
  bulkAddResourcesToTopic,
  createExam,
  createManualModule,
  createManualResource,
  createManualTopic,
  deleteExam,
  duplicateCourseForRetake,
  moveCourseToSemester,
  repairAssignmentLink,
  saveCourseAsTemplate,
  toggleFavoriteLecturer,
  toggleTopicBookmark,
  toggleTopicRevisionFlag,
  updateCourseMetadata,
  updateExam,
  updateTopicMetadata,
} from '../../storage/repositories/academicRepo';
import {
  DEFAULT_ISRAEL_TIMEZONE,
  formatCalendarDateDisplay,
  getExamCountdown,
  sortExamsChronologically,
} from '../../domain/dates/israelCalendar';
import { formatYearSemester } from '../../domain/dates/academicFormat';
import { computeTopicCoverage } from '../../domain/coverage/coverageEngine';
import { type EducationalIdMapEntry } from '../../domain/schema/schemaV1_1';
import { buildFormattingPrompt } from '../../domain/schema/promptTemplates';
import {
  EXAM_TYPES,
  RESOURCE_KINDS,
  TOPIC_COVERAGE_STATUSES,
  type ExamType,
  type MasteryLevel,
  type PracticeLevel,
  type ResourceKind,
  type ResourcePriority,
  type TopicCoverageStatus,
} from '../../domain/types';
import {
  COURSE_TOKEN_META,
  Ltr,
  MasteryDistributionBar,
  MetaDot,
  Modal,
  PrimaryButton,
  SecondaryButton,
} from '../../ui/Primitives';
import { QuickProgressControls } from '../../ui/QuickProgressControls';
import { CourseSkillTree } from '../../ui/CourseSkillTree';
import { CourseMathArtwork } from '../../ui/SignalArtwork';
import { EditCourseJsonModal } from '../../components/EditCourseJsonModal';
import { safeExternalHref } from '../../domain/security/urlValidation';

export function CourseDetailPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const { t, lang, syncedPrefs, showToast } = useApp();
  const tz = syncedPrefs?.timezone ?? DEFAULT_ISRAEL_TIMEZONE;

  const course = useLiveQuery(
    () => (courseId ? db.courses.get(courseId) : undefined),
    [courseId],
  );
  const semesters = useLiveQuery(
    () => db.semesters.filter((s) => s.deletedAt === null).sortBy('order'),
    [],
  );
  const years = useLiveQuery(
    () => db.academicYears.filter((y) => y.deletedAt === null).sortBy('order'),
    [],
  );
  const modules = useLiveQuery(
    () =>
      courseId
        ? db.modules
            .where('courseInstanceId')
            .equals(courseId)
            .filter((m) => !m.isArchived)
            .sortBy('syllabusOrder')
        : [],
    [courseId],
  );
  const topics = useLiveQuery(
    () =>
      courseId
        ? db.topics
            .where('courseInstanceId')
            .equals(courseId)
            .filter((tp) => !tp.isArchived)
            .sortBy('syllabusOrder')
        : [],
    [courseId],
  );
  const assignments = useLiveQuery(
    () =>
      courseId
        ? db.assignments
            .where('courseInstanceId')
            .equals(courseId)
            .filter((a) => !a.isArchived)
            .sortBy('syllabusOrder')
        : [],
    [courseId],
  );
  const topicProgressList = useLiveQuery(
    () =>
      courseId ? db.topicProgress.where('courseInstanceId').equals(courseId).toArray() : [],
    [courseId],
  );
  const exams = useLiveQuery(
    () =>
      courseId
        ? db.exams
            .where('courseInstanceId')
            .equals(courseId)
            .filter((e) => e.deletedAt === null)
            .toArray()
        : [],
    [courseId],
  );
  const revisionFlags = useLiveQuery(
    () =>
      courseId
        ? db.revisionFlags
            .where('courseInstanceId')
            .equals(courseId)
            .filter((f) => f.deletedAt === null && !f.isReviewed && f.targetKind === 'topic')
            .toArray()
        : [],
    [courseId],
  );

  const topicBookmarks = useLiveQuery(
    () =>
      courseId
        ? db.bookmarks
            .where('courseInstanceId')
            .equals(courseId)
            .filter((b) => b.deletedAt === null && b.targetKind === 'topic')
            .toArray()
        : [],
    [courseId],
  );

  // Quick inline forms
  const [addingModule, setAddingModule] = useState(false);
  const [modTitle, setModTitle] = useState('');
  const [modTitleHe, setModTitleHe] = useState('');

  const [addingTopicForMod, setAddingTopicForMod] = useState<string | null>(null);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicTitleHe, setTopicTitleHe] = useState('');

  const [addingResForTopic, setAddingResForTopic] = useState<{
    moduleId: string;
    topicId: string;
  } | null>(null);
  const [resAddMode, setResAddMode] = useState<'single' | 'bulk'>('single');
  const [resTitle, setResTitle] = useState('');
  const [resKind, setResKind] = useState<ResourceKind>('lecture');
  const [resPriority, setResPriority] = useState<ResourcePriority>('essential');
  const [resUrl, setResUrl] = useState('');
  const [bulkUrlsText, setBulkUrlsText] = useState('');

  const [repairingResId, setRepairingResId] = useState<string | null>(null);
  const [repairUrlInput, setRepairUrlInput] = useState('');

  const [addingExam, setAddingExam] = useState(false);
  const [examType, setExamType] = useState<ExamType>('moed_a');
  const [examDate, setExamDate] = useState('');
  const [examTime, setExamTime] = useState('');
  const [examCustomLabel, setExamCustomLabel] = useState('');
  const [examMoedB, setExamMoedB] = useState(false);
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(null);

  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveTargetSemId, setMoveTargetSemId] = useState('');

  const [retakeModalOpen, setRetakeModalOpen] = useState(false);
  const [retakeTargetSemId, setRetakeTargetSemId] = useState('');
  const [retakeNewTitle, setRetakeNewTitle] = useState('');

  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');

  const [coverageFilter, setCoverageFilter] = useState<'all' | TopicCoverageStatus>('all');
  const [highPriorityOnly, setHighPriorityOnly] = useState(false);
  const [prioritizeFavLecturers, setPrioritizeFavLecturers] = useState(false);
  const [syllabusView, setSyllabusView] = useState<'list' | 'tree'>('list');

  const [copiedUpdatePrompt, setCopiedUpdatePrompt] = useState(false);
  const [editJsonOpen, setEditJsonOpen] = useState(false);

  const favoriteLecturerSet = useMemo(
    () => new Set((syncedPrefs?.favoriteLecturers ?? []).map((l) => l.toLowerCase())),
    [syncedPrefs?.favoriteLecturers],
  );

  const flaggedTopicSet = useMemo(
    () => new Set((revisionFlags ?? []).map((f) => f.targetId)),
    [revisionFlags],
  );

  const bookmarkedTopicSet = useMemo(
    () => new Set((topicBookmarks ?? []).map((b) => b.targetId)),
    [topicBookmarks],
  );

  const progressMap = useMemo(() => {
    const m = new Map<string, { mastery: MasteryLevel; practice: PracticeLevel }>();
    for (const p of topicProgressList ?? []) {
      m.set(p.topicId, { mastery: p.masteryLevel, practice: p.practiceLevel });
    }
    return m;
  }, [topicProgressList]);

  const masteryCounts = useMemo(() => {
    const counts: Record<MasteryLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const tp of topics ?? []) {
      const lvl = progressMap.get(tp.id)?.mastery ?? 0;
      counts[lvl] += 1;
    }
    return counts;
  }, [topics, progressMap]);

  const sortedExams = useMemo(() => sortExamsChronologically(exams ?? []), [exams]);

  if (!course || course.deletedAt !== null) {
    return (
      <div className="space-y-4">
        <Link
          to="/courses"
          className="inline-flex items-center gap-1.5 text-sm text-[#A9A8A1] hover:text-[#F4F3EF]"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          <span>{t.actions.backToCourses}</span>
        </Link>
        <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-6 text-sm text-[#A9A8A1]">
          Course not found.
        </div>
      </div>
    );
  }

  const displayTitle = lang === 'he' && course.titleHe ? course.titleHe : course.title;
  const secondaryTitle = lang === 'he' ? course.title : course.titleHe;
  const totalTopics = topics?.length ?? 0;
  const confidentOrMastered = masteryCounts[3] + masteryCounts[4];

  async function handleCopyUpdatePrompt() {
    if (!course) return;
    const entries: EducationalIdMapEntry[] = [];
    if (course.externalId) {
      entries.push({ entityKind: 'course', externalId: course.externalId, title: course.title });
    }
    for (const m of modules ?? []) {
      entries.push({ entityKind: 'module', externalId: m.externalId, title: m.title });
    }
    for (const tp of topics ?? []) {
      entries.push({ entityKind: 'topic', externalId: tp.externalId, title: tp.title });
    }
    for (const a of assignments ?? []) {
      entries.push({ entityKind: 'assignment', externalId: a.externalId, title: a.title });
    }
    const prompt = buildFormattingPrompt({
      customTemplate: syncedPrefs?.promptTemplates?.formatting,
      existingCourseMap: entries,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedUpdatePrompt(true);
      setTimeout(() => setCopiedUpdatePrompt(false), 2500);
      showToast('Copied educational-only update prompt (no personal progress included)', 'success');
    } catch {
      showToast('Clipboard access failed.', 'error');
    }
  }

  async function handleAddModule(e: React.FormEvent) {
    e.preventDefault();
    if (!course || !modTitle.trim()) return;
    await createManualModule(course.id, modTitle, modTitleHe || undefined);
    setModTitle('');
    setModTitleHe('');
    setAddingModule(false);
    showToast('Module added', 'success');
  }

  async function handleAddTopic(e: React.FormEvent, moduleId: string) {
    e.preventDefault();
    if (!course || !topicTitle.trim()) return;
    await createManualTopic({
      courseInstanceId: course.id,
      moduleId,
      title: topicTitle,
      titleHe: topicTitleHe || undefined,
    });
    setTopicTitle('');
    setTopicTitleHe('');
    setAddingTopicForMod(null);
    showToast('Topic added', 'success');
  }

  async function handleAddResource(e: React.FormEvent) {
    e.preventDefault();
    if (!course || !addingResForTopic) return;
    try {
      if (resAddMode === 'bulk') {
        const res = await bulkAddResourcesToTopic({
          courseInstanceId: course.id,
          moduleId: addingResForTopic.moduleId,
          topicId: addingResForTopic.topicId,
          rawLines: bulkUrlsText,
          kind: resKind,
          priority: resPriority,
        });
        if (res.created.length === 0) {
          showToast(res.errors[0] ?? 'No valid URLs found.', 'error');
          return;
        }
        setBulkUrlsText('');
        setAddingResForTopic(null);
        const msg =
          res.errors.length > 0
            ? `Added ${res.created.length} link(s) (${res.errors.length} skipped)`
            : `Added ${res.created.length} link(s)`;
        showToast(msg, 'success');
        return;
      }

      if (!resTitle.trim()) return;
      await createManualResource({
        courseInstanceId: course.id,
        moduleId: addingResForTopic.moduleId,
        topicId: addingResForTopic.topicId,
        title: resTitle,
        kind: resKind,
        priority: resPriority,
        url: resUrl || null,
      });
      setResTitle('');
      setResUrl('');
      setAddingResForTopic(null);
      showToast('Resource added', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add resource', 'error');
    }
  }

  async function handleRepairLink(e: React.FormEvent, assignmentId: string) {
    e.preventDefault();
    try {
      await repairAssignmentLink(assignmentId, repairUrlInput);
      setRepairingResId(null);
      setRepairUrlInput('');
      showToast(lang === 'he' ? 'הקישור עודכן ואומת' : 'Link updated & verified', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid URL', 'error');
    }
  }

  async function handleAddExam(e: React.FormEvent) {
    e.preventDefault();
    if (!course || !examDate) return;
    try {
      await createExam({
        courseInstanceId: course.id,
        type: examType,
        customLabel: examType === 'custom' ? examCustomLabel : undefined,
        date: examDate,
        time: examTime || null,
        moedBAttending: examType === 'moed_b' ? examMoedB : false,
      });
      setExamDate('');
      setExamTime('');
      setExamCustomLabel('');
      setExamMoedB(false);
      setAddingExam(false);
      showToast('Exam added', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid exam date or time', 'error');
    }
  }

  async function handleMoveCourse() {
    if (!course || !moveTargetSemId) return;
    await moveCourseToSemester(course.id, moveTargetSemId);
    setMoveModalOpen(false);
    showToast('Moved course to selected semester (all progress preserved)', 'success');
  }

  async function handleDuplicateRetake() {
    if (!course || !retakeTargetSemId) return;
    const dup = await duplicateCourseForRetake(
      course.id,
      retakeTargetSemId,
      retakeNewTitle || undefined,
    );
    setRetakeModalOpen(false);
    showToast('Created independent retake instance', 'success');
    navigate(`/courses/${dup.id}`);
  }

  async function handleSaveTemplate() {
    if (!course || !templateName.trim()) return;
    try {
      await saveCourseAsTemplate(course.id, templateName, templateDesc || undefined);
      setTemplateModalOpen(false);
      setTemplateName('');
      setTemplateDesc('');
      showToast('Saved reusable course template (structure only — zero progress copied)', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save template', 'error');
    }
  }

  const semLabel = (semId: string) => {
    const s = semesters?.find((x) => x.id === semId);
    if (!s) return '';
    const y = years?.find((yr) => yr.id === s.academicYearId);
    return formatYearSemester(y?.name, s.name);
  };

  const coverageLabels: Record<TopicCoverageStatus, string> =
    lang === 'he'
      ? {
          covered: 'מכוסה',
          partial: 'כיסוי חלקי',
          missing_resources: 'חסרים משאבים',
          unverified: 'לא מאומת',
          outside_syllabus: 'מחוץ לסילבוס',
        }
      : {
          covered: 'Covered',
          partial: 'Partial',
          missing_resources: 'Missing resources',
          unverified: 'Unverified',
          outside_syllabus: 'Outside syllabus',
        };

  const tokenStyle = COURSE_TOKEN_META[course.colorToken] ?? COURSE_TOKEN_META.steel;
  const readyPct = totalTopics > 0 ? Math.round((confidentOrMastered / totalTopics) * 100) : 0;

  return (
    <div className="space-y-8">
      {/* Signal Course Instrument Header */}
      <div className="space-y-4">
        <Link
          to="/courses"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#A9A8A1] hover:text-[#C8FF2E] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          <span>{t.actions.backToCourses}</span>
        </Link>

        <div className="relative overflow-hidden rounded-lg surface-panel signal-coord-grid p-5 sm:p-6 space-y-5">
          {/* 1px Top Accent Hairline */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, ${tokenStyle.lineColor}, transparent 70%)`,
            }}
          />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-3 min-w-0 flex-1 max-w-2xl">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1]">
                  {course.code && (
                    <Ltr className={`font-semibold ${tokenStyle.accentText}`}>{course.code}</Ltr>
                  )}
                  {course.credits !== undefined && (
                    <>
                      {course.code && <MetaDot />}
                      <span className="font-mono tabular-nums">
                        {course.credits} {t.courses.creditsUnit}
                      </span>
                    </>
                  )}
                  {course.lecturer && (
                    <>
                      <MetaDot />
                      <span>{course.lecturer}</span>
                    </>
                  )}
                  <MetaDot />
                  <span>{semLabel(course.semesterId)}</span>
                  {(() => {
                    const safeMoodle = safeExternalHref(course.moodleUrl);
                    if (!safeMoodle) return null;
                    return (
                      <>
                        <MetaDot />
                        <a
                          href={safeMoodle}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#C8FF2E] hover:underline"
                        >
                          <span>Moodle</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </>
                    );
                  })()}
                </div>

                <div className="flex items-baseline gap-3 flex-wrap">
                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F3EF]">
                    {displayTitle}
                  </h2>
                  {secondaryTitle && secondaryTitle !== displayTitle && (
                    <span className="text-sm text-[#A9A8A1]">{secondaryTitle}</span>
                  )}
                </div>
              </div>

              {/* Segmented Mastery Telemetry Summary */}
              <div className="pt-2 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#A9A8A1] tabular-nums">
                  <span className="text-[#F4F3EF]">
                    {t.dashboard.topicsMasteredSummary(confidentOrMastered, totalTopics)}{' '}
                    <span className={readyPct >= 80 ? 'text-[#C8FF2E] font-semibold' : 'text-[#A9A8A1]'}>
                      ({readyPct}%)
                    </span>
                  </span>
                  <span>
                    <span className="text-[#C8FF2E]">{masteryCounts[4]}</span> {t.mastery[4]} ·{' '}
                    <span className="text-[#38BDF8]">{masteryCounts[3]}</span> {t.mastery[3]} ·{' '}
                    <span className="text-[#F59E0B]">{masteryCounts[2]}</span> {t.mastery[2]} ·{' '}
                    <span className="text-[#F87171]">{masteryCounts[1]}</span> {t.mastery[1]}
                  </span>
                </div>
                <MasteryDistributionBar counts={masteryCounts} total={totalTopics} segments={24} />
              </div>
            </div>

            {/* Unobstructed Course-Specific Mathematical Artwork Stage */}
            <div className="hidden md:flex shrink-0 items-center justify-center rounded-md border border-[#F4F3EF]/[0.06] bg-[#0B0D11]/90 px-3 py-2 w-[280px] lg:w-[320px] h-[116px]">
              <CourseMathArtwork
                title={course.title}
                titleHe={course.titleHe}
                code={course.code}
                colorToken={course.colorToken}
                variant="banner"
                className="h-full w-full opacity-90"
              />
            </div>
          </div>

          {/* Aligned Course Instrument Action Rail */}
          <div className="relative z-10 pt-3.5 border-t border-[#F4F3EF]/[0.07] flex flex-wrap items-center gap-2">
            <SecondaryButton onClick={() => setEditJsonOpen(true)}>
              <Code2 className="h-3.5 w-3.5 text-[#C8FF2E]" />
              <span>{lang === 'he' ? 'עריכת JSON' : 'Edit JSON'}</span>
            </SecondaryButton>
            <SecondaryButton onClick={() => void handleCopyUpdatePrompt()}>
              {copiedUpdatePrompt ? (
                <Check className="h-3.5 w-3.5 text-[#C8FF2E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedUpdatePrompt ? t.actions.copied : 'Copy Update Prompt'}</span>
            </SecondaryButton>
            <SecondaryButton
              onClick={() => {
                setMoveTargetSemId(course.semesterId);
                setMoveModalOpen(true);
              }}
            >
              <FolderSync className="h-3.5 w-3.5" />
              <span>{t.actions.moveSemester}</span>
            </SecondaryButton>
            <SecondaryButton
              onClick={() => {
                setRetakeTargetSemId(course.semesterId);
                setRetakeNewTitle(`${course.title} (Retake)`);
                setRetakeModalOpen(true);
              }}
            >
              <span>{t.actions.duplicateRetake}</span>
            </SecondaryButton>
            <SecondaryButton
              onClick={() => {
                setTemplateName(`${course.title} Template`);
                setTemplateDesc('');
                setTemplateModalOpen(true);
              }}
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>{lang === 'he' ? 'שמירה כתבנית' : 'Save as Template'}</span>
            </SecondaryButton>
            <SecondaryButton
              onClick={() =>
                void updateCourseMetadata(course.id, { isArchived: !course.isArchived })
              }
            >
              <span>{course.isArchived ? t.actions.unarchive : t.actions.archive}</span>
            </SecondaryButton>
          </div>
        </div>
      </div>

      {/* Course Exams Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-[#F4F3EF]">{t.exams.title}</h3>
          <SecondaryButton onClick={() => setAddingExam((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
            <span>{t.actions.addExam}</span>
          </SecondaryButton>
        </div>

        {addingExam && (
          <form
            onSubmit={(e) => void handleAddExam(e)}
            className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={examType}
                onChange={(e) => setExamType(e.target.value as ExamType)}
                className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
              >
                {EXAM_TYPES.map((et) => (
                  <option key={et} value={et}>
                    {t.examTypes[et]}
                  </option>
                ))}
              </select>
              <input
                type="date"
                required
                dir="ltr"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
              />
              <input
                type="time"
                dir="ltr"
                value={examTime}
                onChange={(e) => setExamTime(e.target.value)}
                className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
              />
              {examType === 'custom' && (
                <input
                  type="text"
                  value={examCustomLabel}
                  onChange={(e) => setExamCustomLabel(e.target.value)}
                  placeholder={t.exams.customLabel}
                  className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                />
              )}
            </div>
            {examType === 'moed_b' && (
              <label className="inline-flex items-center gap-2 text-xs text-[#A9A8A1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={examMoedB}
                  onChange={(e) => setExamMoedB(e.target.checked)}
                />
                <span>{t.exams.moedBOptIn}</span>
              </label>
            )}
            <div className="flex items-center gap-2">
              <PrimaryButton type="submit">{t.actions.save}</PrimaryButton>
              <SecondaryButton onClick={() => setAddingExam(false)}>{t.actions.cancel}</SecondaryButton>
            </div>
          </form>
        )}

        {sortedExams.length > 0 && (
          <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] divide-y divide-[#F4F3EF]/[0.08]">
            {sortedExams.map((ex) => {
              const cd = getExamCountdown(ex.date, new Date(), tz);
              return (
                <div
                  key={ex.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-medium text-[#F4F3EF]">
                      {ex.type === 'custom' && ex.customLabel
                        ? ex.customLabel
                        : t.examTypes[ex.type]}
                    </span>
                    <MetaDot />
                    <Ltr className="text-[#A9A8A1]">{formatCalendarDateDisplay(ex.date, lang)}</Ltr>
                    {ex.time && (
                      <>
                        <MetaDot />
                        <Ltr className="text-[#A9A8A1]">{ex.time}</Ltr>
                      </>
                    )}
                    <MetaDot />
                    <span className="text-xs text-[#A9A8A1] tabular-nums">
                      {ex.isCompleted
                        ? t.exams.completed
                        : cd.state === 'today'
                          ? t.dashboard.today
                          : cd.state === 'upcoming'
                            ? t.dashboard.daysLeft(cd.daysRemaining)
                            : t.dashboard.daysAgo(Math.abs(cd.daysRemaining))}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {ex.type === 'moed_b' && (
                      <label className="inline-flex items-center gap-1.5 text-[#A9A8A1] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ex.moedBAttending}
                          onChange={(e) =>
                            void updateExam(ex.id, { moedBAttending: e.target.checked })
                          }
                        />
                        <span>{t.exams.moedBOptIn}</span>
                      </label>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[#A9A8A1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ex.isCompleted}
                        onChange={(e) => void updateExam(ex.id, { isCompleted: e.target.checked })}
                      />
                      <span>{t.exams.markCompleted}</span>
                    </label>
                    <Link
                      to={`/exams/${ex.id}/focus`}
                      className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2 py-1 text-xs font-medium text-[#C8FF2E] hover:text-[#D6FF5C]"
                    >
                      <Target className="h-3.5 w-3.5" />
                      <span>{lang === 'he' ? 'מיקוד' : 'Focus'}</span>
                    </Link>
                    {confirmDeleteExamId === ex.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteExam(ex.id);
                            setConfirmDeleteExamId(null);
                            showToast(lang === 'he' ? 'המבחן נמחק' : 'Exam deleted', 'info');
                          }}
                          className="rounded-md bg-[#991B1B] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#B91C1C] cursor-pointer"
                        >
                          {lang === 'he' ? 'אישור מחיקה' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExamId(null)}
                          className="rounded-md border border-[#F4F3EF]/[0.1] px-2 py-1 text-[11px] text-[#A9A8A1] hover:text-white cursor-pointer"
                        >
                          {t.actions.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteExamId(ex.id)}
                        aria-label={`Delete ${t.examTypes[ex.type]} exam`}
                        className="p-1 text-[#A9A8A1] hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Syllabus Modules, Topics & Independent Mastery/Practice */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-[#F4F3EF]">
              {lang === 'he' ? 'סילבוס, כיסוי ושליטה בנושאים' : 'Syllabus Coverage & Topic Mastery'}
            </h3>
            <div
              className="inline-flex items-center rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-0.5 text-xs"
              role="group"
              aria-label={lang === 'he' ? 'תצוגת סילבוס' : 'Syllabus view mode'}
            >
              <button
                type="button"
                onClick={() => setSyllabusView('list')}
                className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                  syllabusView === 'list'
                    ? 'bg-[#C8FF2E] text-[#080A04] font-semibold'
                    : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>{lang === 'he' ? 'רשימה' : 'List'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSyllabusView('tree')}
                className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                  syllabusView === 'tree'
                    ? 'bg-[#C8FF2E] text-[#080A04] font-semibold'
                    : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                }`}
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>{lang === 'he' ? 'מפת מיומנויות' : 'Skill Map'}</span>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={lang === 'he' ? 'סינון לפי כיסוי סילבוס' : 'Filter by syllabus coverage'}
              value={coverageFilter}
              onChange={(e) => setCoverageFilter(e.target.value as 'all' | TopicCoverageStatus)}
              className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-1.5 text-xs text-[#F4F3EF]"
            >
              <option value="all">{lang === 'he' ? 'כל סטטוסי הכיסוי' : 'All coverage statuses'}</option>
              {TOPIC_COVERAGE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {coverageLabels[st]}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-1.5 text-xs text-[#A9A8A1] cursor-pointer">
              <input
                type="checkbox"
                checked={highPriorityOnly}
                onChange={(e) => setHighPriorityOnly(e.target.checked)}
              />
              <span>{lang === 'he' ? 'קשה / חשוב למבחן' : 'Hard / High Importance'}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-1.5 text-xs text-[#A9A8A1] cursor-pointer">
              <input
                type="checkbox"
                checked={prioritizeFavLecturers}
                onChange={(e) => setPrioritizeFavLecturers(e.target.checked)}
              />
              <span>{lang === 'he' ? 'העדף מרצים מועדפים' : 'Prioritize Favorite Lecturers'}</span>
            </label>
            <PrimaryButton onClick={() => setAddingModule((v) => !v)}>
              <Plus className="h-4 w-4" />
              <span>{t.actions.addModule}</span>
            </PrimaryButton>
          </div>
        </div>

        {addingModule && (
          <form
            onSubmit={(e) => void handleAddModule(e)}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-4"
          >
            <input
              type="text"
              required
              value={modTitle}
              onChange={(e) => setModTitle(e.target.value)}
              placeholder="Module Title (e.g. Vector Spaces)"
              className="flex-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
            />
            <input
              type="text"
              dir="rtl"
              value={modTitleHe}
              onChange={(e) => setModTitleHe(e.target.value)}
              placeholder="שם בעברית (אופציונלי)"
              className="flex-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
            />
            <PrimaryButton type="submit">{t.actions.save}</PrimaryButton>
            <SecondaryButton onClick={() => setAddingModule(false)}>{t.actions.cancel}</SecondaryButton>
          </form>
        )}

        {!modules || modules.length === 0 ? (
          <div className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] p-6 text-sm text-[#A9A8A1]">
            {t.courses.noModulesYet}
          </div>
        ) : syllabusView === 'tree' ? (
          <CourseSkillTree
            courseId={course.id}
            modules={modules}
            topics={topics ?? []}
            progressMap={progressMap}
          />
        ) : (
          <div className="space-y-4">
            {modules.map((mod) => {
              const modTopics = (topics ?? []).filter((tp) => tp.moduleId === mod.id);
              const modDisplay = lang === 'he' && mod.titleHe ? mod.titleHe : mod.title;
              return (
                <div
                  key={mod.id}
                  className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4F3EF]/[0.1] bg-[#18202B] px-4 py-3">
                    <div className="flex items-center gap-2.5 text-sm">
                      <span className="font-semibold text-[#F4F3EF]">{modDisplay}</span>
                      <MetaDot />
                      <span className="text-xs text-[#A9A8A1] tabular-nums">
                        {t.settings.topicCount(modTopics.length)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAddingTopicForMod(addingTopicForMod === mod.id ? null : mod.id)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2.5 py-1 text-xs font-medium text-[#F4F3EF] hover:border-[#3D4B5C] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t.actions.addTopic}</span>
                    </button>
                  </div>

                  {addingTopicForMod === mod.id && (
                    <form
                      onSubmit={(e) => void handleAddTopic(e, mod.id)}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 border-b border-[#F4F3EF]/[0.1] bg-[#11161D] p-3.5"
                    >
                      <input
                        type="text"
                        required
                        value={topicTitle}
                        onChange={(e) => setTopicTitle(e.target.value)}
                        placeholder="Topic Title (e.g. Linear Independence)"
                        className="flex-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                      />
                      <input
                        type="text"
                        dir="rtl"
                        value={topicTitleHe}
                        onChange={(e) => setTopicTitleHe(e.target.value)}
                        placeholder="שם נושא בעברית"
                        className="flex-1 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                      />
                      <PrimaryButton type="submit">{t.actions.save}</PrimaryButton>
                      <SecondaryButton onClick={() => setAddingTopicForMod(null)}>
                        {t.actions.cancel}
                      </SecondaryButton>
                    </form>
                  )}

                  {modTopics.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-[#A9A8A1]">{t.courses.noTopicsYet}</div>
                  ) : (
                    <div className="divide-y divide-[#F4F3EF]/[0.08]">
                      {modTopics
                        .filter((tp) => {
                          const topicResources = (assignments ?? []).filter((a) => a.topicId === tp.id);
                          const cov = computeTopicCoverage(tp, topicResources);
                          if (coverageFilter !== 'all' && cov.status !== coverageFilter) return false;
                          if (highPriorityOnly && tp.difficulty !== 3 && tp.examImportance !== 3) return false;
                          return true;
                        })
                        .map((tp) => {
                          const prog = progressMap.get(tp.id) ?? { mastery: 0, practice: 0 };
                          const topicDisplay = lang === 'he' && tp.titleHe ? tp.titleHe : tp.title;
                          const rawTopicResources = (assignments ?? []).filter((a) => a.topicId === tp.id);
                          const topicResources = prioritizeFavLecturers
                            ? [...rawTopicResources].sort((a, b) => {
                                const aEss = a.priority === 'essential' ? 1 : 0;
                                const bEss = b.priority === 'essential' ? 1 : 0;
                                if (aEss !== bEss) return bEss - aEss;
                                const aFav = a.lecturer && favoriteLecturerSet.has(a.lecturer.toLowerCase()) ? 1 : 0;
                                const bFav = b.lecturer && favoriteLecturerSet.has(b.lecturer.toLowerCase()) ? 1 : 0;
                                return bFav - aFav;
                              })
                            : rawTopicResources;
                          const cov = computeTopicCoverage(tp, rawTopicResources);
                          const isFlagged = flaggedTopicSet.has(tp.id);
                          const covColor =
                            cov.status === 'covered'
                              ? 'text-[#34D399]'
                              : cov.status === 'missing_resources'
                                ? 'text-[#F87171]'
                                : cov.status === 'outside_syllabus'
                                  ? 'text-[#76756E]'
                                  : 'text-[#FBBF24]';

                          return (
                            <div key={tp.id} className="px-4 py-4 space-y-3">
                              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-medium text-[#F4F3EF]">
                                      {topicDisplay}
                                    </span>
                                    <MetaDot />
                                    <select
                                      aria-label={`Syllabus coverage for ${tp.title}`}
                                      value={tp.coverageStatus ?? cov.status}
                                      onChange={(e) =>
                                        void updateTopicMetadata(tp.id, {
                                          coverageStatus: e.target.value as TopicCoverageStatus,
                                        })
                                      }
                                      className={`rounded border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-1.5 py-0.5 text-[11px] font-medium cursor-pointer ${covColor}`}
                                    >
                                      {TOPIC_COVERAGE_STATUSES.map((st) => (
                                        <option key={st} value={st} className="bg-[#0A0C0F] text-[#F4F3EF]">
                                          {coverageLabels[st]}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  {tp.aliases.length > 0 && (
                                    <div className="text-xs text-[#76756E]">
                                      {tp.aliases.join(' · ')}
                                    </div>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <Link
                                    to={`/study/${course.id}/${tp.id}`}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2.5 py-1 text-xs font-medium text-[#C8FF2E] hover:text-[#D6FF5C]"
                                  >
                                    <Focus className="h-3.5 w-3.5" />
                                    <span>{lang === 'he' ? 'למידה ממוקדת' : 'Focus Study'}</span>
                                  </Link>
                                  <button
                                    type="button"
                                    onClick={() => void toggleTopicRevisionFlag(course.id, tp.id)}
                                    aria-label={`Flag ${tp.title} for revision`}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs cursor-pointer ${
                                      isFlagged
                                        ? 'border-[#78350F] bg-[#291B0E] text-[#FBBF24]'
                                        : 'border-[#F4F3EF]/[0.1] bg-[#0A0C0F] text-[#A9A8A1] hover:text-[#F4F3EF]'
                                    }`}
                                  >
                                    <Flag className="h-3 w-3" />
                                    <span>{isFlagged ? (lang === 'he' ? 'מסומן לחזרה' : 'Flagged') : (lang === 'he' ? 'חזרה' : 'Flag')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void toggleTopicBookmark(course.id, tp.id, topicDisplay)}
                                    aria-label={`Bookmark ${tp.title}`}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs cursor-pointer ${
                                      bookmarkedTopicSet.has(tp.id)
                                        ? 'border-[#C8FF2E]/45 bg-[#131A0B] text-[#C8FF2E]'
                                        : 'border-[#F4F3EF]/[0.1] bg-[#0A0C0F] text-[#A9A8A1] hover:text-[#F4F3EF]'
                                    }`}
                                  >
                                    <Bookmark className={`h-3 w-3 ${bookmarkedTopicSet.has(tp.id) ? 'fill-current' : ''}`} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAddingResForTopic(
                                        addingResForTopic?.topicId === tp.id
                                          ? null
                                          : { moduleId: mod.id, topicId: tp.id },
                                      )
                                    }
                                    className="text-xs text-[#C8FF2E] hover:text-[#D6FF5C] cursor-pointer px-1"
                                  >
                                    + {t.actions.addResource}
                                  </button>
                                </div>
                              </div>

                              {/* Quick 1-tap Mastery, Practice, Difficulty & Exam Importance with Undo */}
                              <QuickProgressControls
                                courseInstanceId={course.id}
                                topicId={tp.id}
                                masteryLevel={prog.mastery}
                                practiceLevel={prog.practice}
                                difficulty={tp.difficulty ?? null}
                                examImportance={tp.examImportance ?? null}
                                showDifficultyAndImportance
                                compact
                              />

                              {addingResForTopic?.topicId === tp.id && (
                                <form
                                  onSubmit={(e) => void handleAddResource(e)}
                                  className="space-y-3 rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-3"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] p-0.5 text-xs">
                                      <button
                                        type="button"
                                        onClick={() => setResAddMode('single')}
                                        className={`rounded px-2.5 py-1 cursor-pointer ${
                                          resAddMode === 'single'
                                            ? 'bg-[#C8FF2E] text-[#080A04] font-semibold'
                                            : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                                        }`}
                                      >
                                        {lang === 'he' ? 'משאב יחיד' : 'Single Resource'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setResAddMode('bulk')}
                                        className={`rounded px-2.5 py-1 cursor-pointer ${
                                          resAddMode === 'bulk'
                                            ? 'bg-[#C8FF2E] text-[#080A04] font-semibold'
                                            : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                                        }`}
                                      >
                                        {lang === 'he' ? 'הדבקה מרובה (URLs)' : 'Bulk Paste URLs'}
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <select
                                        value={resKind}
                                        onChange={(e) => setResKind(e.target.value as ResourceKind)}
                                        className="rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2 py-1 text-xs text-[#F4F3EF]"
                                      >
                                        {RESOURCE_KINDS.map((rk) => (
                                          <option key={rk} value={rk}>
                                            {t.resourceKinds[rk]}
                                          </option>
                                        ))}
                                      </select>
                                      <select
                                        value={resPriority}
                                        onChange={(e) => setResPriority(e.target.value as ResourcePriority)}
                                        className="rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2 py-1 text-xs text-[#F4F3EF]"
                                      >
                                        <option value="essential">Essential</option>
                                        <option value="recommended">Recommended</option>
                                        <option value="optional">Optional</option>
                                      </select>
                                    </div>
                                  </div>

                                  {resAddMode === 'single' ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                      <input
                                        type="text"
                                        required
                                        value={resTitle}
                                        onChange={(e) => setResTitle(e.target.value)}
                                        placeholder="Resource title"
                                        className="rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-1.5 text-xs text-[#F4F3EF]"
                                      />
                                      <input
                                        type="url"
                                        dir="ltr"
                                        value={resUrl}
                                        onChange={(e) => setResUrl(e.target.value)}
                                        placeholder="https://youtube.com/watch?v=..."
                                        className="rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-1.5 text-xs text-[#F4F3EF]"
                                      />
                                    </div>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <textarea
                                        rows={4}
                                        dir="ltr"
                                        required
                                        value={bulkUrlsText}
                                        onChange={(e) => setBulkUrlsText(e.target.value)}
                                        placeholder={
                                          'Paste one YouTube/HTTPS URL per line, or "Title | URL"\nLecture 1 | https://www.youtube.com/watch?v=dQw4w9WgXcQ\nhttps://youtu.be/aircAruvnKk'
                                        }
                                        className="w-full rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-2 text-xs font-mono text-[#F4F3EF]"
                                      />
                                    </div>
                                  )}

                                  <div className="flex justify-end gap-2">
                                    <SecondaryButton onClick={() => setAddingResForTopic(null)}>
                                      {t.actions.cancel}
                                    </SecondaryButton>
                                    <PrimaryButton type="submit">
                                      {resAddMode === 'bulk'
                                        ? lang === 'he'
                                          ? 'הוספת קישורים'
                                          : 'Add All Links'
                                        : t.actions.save}
                                    </PrimaryButton>
                                  </div>
                                </form>
                              )}

                              {topicResources.length > 0 && (
                                <div className="ps-3 border-s border-[#F4F3EF]/[0.1] space-y-2">
                                  {topicResources.map((res) => {
                                    const isFavLecturer = Boolean(
                                      res.lecturer && favoriteLecturerSet.has(res.lecturer.toLowerCase()),
                                    );
                                    const needsLink =
                                      res.currentTarget.verification === 'needs_link' ||
                                      !res.currentTarget.url;
                                    return (
                                      <div key={res.id} className="space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                                            <span className="text-[#F4F3EF] font-medium">
                                              {res.title}
                                            </span>
                                            <MetaDot />
                                            <span className="text-[#A9A8A1]">
                                              {t.resourceKinds[res.kind]}
                                            </span>
                                            <MetaDot />
                                            <span className="text-[#A9A8A1] capitalize">
                                              {res.priority}
                                            </span>
                                            {res.lecturer && (
                                              <>
                                                <MetaDot />
                                                <button
                                                  type="button"
                                                  onClick={() => void toggleFavoriteLecturer(res.lecturer!)}
                                                  aria-label={`Toggle favorite lecturer ${res.lecturer}`}
                                                  className={`inline-flex items-center gap-1 cursor-pointer ${
                                                    isFavLecturer
                                                      ? 'text-[#FBBF24] font-medium'
                                                      : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                                                  }`}
                                                >
                                                  <Star
                                                    className={`h-3 w-3 ${isFavLecturer ? 'fill-[#FBBF24]' : ''}`}
                                                  />
                                                  <span>{res.lecturer}</span>
                                                </button>
                                              </>
                                            )}
                                            {needsLink && (
                                              <>
                                                <MetaDot />
                                                <span className="text-[#FBBF24]">
                                                  {t.courses.needsLink}
                                                </span>
                                              </>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            {needsLink && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setRepairingResId(
                                                    repairingResId === res.id ? null : res.id,
                                                  );
                                                  setRepairUrlInput(res.currentTarget.url ?? '');
                                                }}
                                                className="inline-flex items-center gap-1 rounded border border-[#78350F] bg-[#241A0C] px-2 py-0.5 text-[11px] font-medium text-[#FBBF24] hover:bg-[#3B2810] cursor-pointer"
                                              >
                                                <Link2 className="h-3 w-3" />
                                                <span>
                                                  {lang === 'he' ? 'תיקון קישור' : 'Repair link'}
                                                </span>
                                              </button>
                                            )}
                                            {(() => {
                                              const safeUrl = safeExternalHref(res.currentTarget.url);
                                              if (!safeUrl) return null;
                                              return (
                                                <a
                                                  href={safeUrl}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="inline-flex items-center gap-1 text-[#C8FF2E] hover:underline whitespace-nowrap shrink-0"
                                                >
                                                  <span>
                                                    {res.currentTarget.youtubeVideoId
                                                      ? t.actions.openYoutube
                                                      : 'Open Link'}
                                                  </span>
                                                  <ExternalLink className="h-3 w-3" />
                                                </a>
                                              );
                                            })()}
                                          </div>
                                        </div>

                                        {repairingResId === res.id && (
                                          <form
                                            onSubmit={(e) => void handleRepairLink(e, res.id)}
                                            className="flex flex-wrap items-center gap-2 pt-1"
                                          >
                                            <input
                                              type="url"
                                              required
                                              dir="ltr"
                                              value={repairUrlInput}
                                              onChange={(e) => setRepairUrlInput(e.target.value)}
                                              placeholder="https://www.youtube.com/watch?v=..."
                                              className="flex-1 min-w-[200px] rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 py-1 text-xs text-[#F4F3EF]"
                                            />
                                            <PrimaryButton
                                              type="submit"
                                              className="min-h-[28px] px-2.5 py-1 text-xs"
                                            >
                                              {t.actions.save}
                                            </PrimaryButton>
                                            <SecondaryButton
                                              onClick={() => setRepairingResId(null)}
                                              className="min-h-[28px] px-2 py-1 text-xs"
                                            >
                                              {t.actions.cancel}
                                            </SecondaryButton>
                                          </form>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Move Semester Modal */}
      <Modal
        open={moveModalOpen}
        onClose={() => setMoveModalOpen(false)}
        title={t.actions.moveSemester}
        maxWidth="max-w-md"
        footer={
          <>
            <SecondaryButton onClick={() => setMoveModalOpen(false)}>
              {t.actions.cancel}
            </SecondaryButton>
            <PrimaryButton onClick={() => void handleMoveCourse()}>
              {t.actions.confirm}
            </PrimaryButton>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[#A9A8A1]">
            Moving a course keeps all internal IDs, topic mastery, practice history, and exams intact.
          </p>
          <select
            value={moveTargetSemId}
            onChange={(e) => setMoveTargetSemId(e.target.value)}
            className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2.5 text-sm text-[#F4F3EF]"
          >
            {(semesters ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {semLabel(s.id)}
              </option>
            ))}
          </select>
        </div>
      </Modal>

      {/* Duplicate for Retake Modal */}
      <Modal
        open={retakeModalOpen}
        onClose={() => setRetakeModalOpen(false)}
        title={t.actions.duplicateRetake}
        maxWidth="max-w-md"
        footer={
          <>
            <SecondaryButton onClick={() => setRetakeModalOpen(false)}>
              {t.actions.cancel}
            </SecondaryButton>
            <PrimaryButton onClick={() => void handleDuplicateRetake()}>
              {t.actions.duplicateRetake}
            </PrimaryButton>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[#A9A8A1]">{t.importModal.retakeNote}</p>
          <div>
            <label className="block text-xs text-[#A9A8A1] mb-1">Destination Semester</label>
            <select
              value={retakeTargetSemId}
              onChange={(e) => setRetakeTargetSemId(e.target.value)}
              className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2.5 text-sm text-[#F4F3EF]"
            >
              {(semesters ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {semLabel(s.id)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#A9A8A1] mb-1">New Course Title</label>
            <input
              type="text"
              value={retakeNewTitle}
              onChange={(e) => setRetakeNewTitle(e.target.value)}
              className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
            />
          </div>
        </div>
      </Modal>
      {/* Save Reusable Course Template Modal */}
      <Modal
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        title={lang === 'he' ? 'שמירת קורס כתבנית חוזרת' : 'Save Reusable Course Template'}
        maxWidth="max-w-md"
        footer={
          <>
            <SecondaryButton onClick={() => setTemplateModalOpen(false)}>
              {t.actions.cancel}
            </SecondaryButton>
            <PrimaryButton
              disabled={!templateName.trim()}
              onClick={() => void handleSaveTemplate()}
            >
              {t.actions.save}
            </PrimaryButton>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[#A9A8A1] leading-relaxed">
            {lang === 'he'
              ? 'שומר את מבנה המודולים, הנושאים והקטגוריות בלבד — ללא העתקת התקדמות אישית, היסטוריית צפייה או תאריכי מבחנים.'
              : 'Preserves module & topic structure, difficulty/importance defaults, and resource categories without copying personal progress, viewing history, or exam dates.'}
          </p>
          <div>
            <label htmlFor="tpl-name" className="block text-xs text-[#A9A8A1] mb-1">
              {lang === 'he' ? 'שם התבנית' : 'Template Name'}
            </label>
            <input
              id="tpl-name"
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
            />
          </div>
          <div>
            <label htmlFor="tpl-desc" className="block text-xs text-[#A9A8A1] mb-1">
              {lang === 'he' ? 'תיאור (אופציונלי)' : 'Description (Optional)'}
            </label>
            <input
              id="tpl-desc"
              type="text"
              value={templateDesc}
              onChange={(e) => setTemplateDesc(e.target.value)}
              placeholder="e.g. Standard SCE 4.5-credit math course structure"
              className="w-full rounded-lg border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
            />
          </div>
        </div>
      </Modal>

      <EditCourseJsonModal
        open={editJsonOpen}
        onClose={() => setEditJsonOpen(false)}
        course={course}
        modules={modules ?? []}
        topics={topics ?? []}
        assignments={assignments ?? []}
      />
    </div>
  );
}
