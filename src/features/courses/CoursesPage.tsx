import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../storage/db';
import {
  createAcademicYear,
  createSemester,
  reorderAcademicYear,
  reorderSemester,
  setActiveSemester,
  updateAcademicYear,
  updateSemester,
} from '../../storage/repositories/academicRepo';
import { normalizeAcademicYearName } from '../../domain/dates/academicFormat';
import type { SemesterKind } from '../../domain/types';
import { Ltr, MetaDot, PrimaryButton, SecondaryButton } from '../../ui/Primitives';

export function CoursesPage() {
  const { t, lang, meta, openAddCourseModal, showToast } = useApp();

  const years = useLiveQuery(
    () => db.academicYears.filter((y) => y.deletedAt === null).sortBy('order'),
    [],
  );
  const semesters = useLiveQuery(
    () => db.semesters.filter((s) => s.deletedAt === null).sortBy('order'),
    [],
  );
  const courses = useLiveQuery(
    () => db.courses.filter((c) => c.deletedAt === null).sortBy('order'),
    [],
  );

  const [showArchived, setShowArchived] = useState(false);
  const [newYearName, setNewYearName] = useState('');
  const [addingYear, setAddingYear] = useState(false);

  const [addingSemForYear, setAddingSemForYear] = useState<string | null>(null);
  const [newSemName, setNewSemName] = useState('');
  const [newSemKind, setNewSemKind] = useState<SemesterKind>('semester_a');
  const [expandedArchivedSemesters, setExpandedArchivedSemesters] = useState<Record<string, boolean>>({});
  const [editingYearId, setEditingYearId] = useState<string | null>(null);
  const [editingYearName, setEditingYearName] = useState('');
  const [editingSemId, setEditingSemId] = useState<string | null>(null);
  const [editingSemName, setEditingSemName] = useState('');

  const visibleYears = useMemo(() => {
    if (!years) return [];
    return showArchived ? years : years.filter((y) => !y.isArchived);
  }, [years, showArchived]);

  async function handleAddYear(e: React.FormEvent) {
    e.preventDefault();
    if (!newYearName.trim()) return;
    try {
      await createAcademicYear(newYearName);
      setNewYearName('');
      setAddingYear(false);
      showToast('Academic year added', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add year', 'error');
    }
  }

  async function handleAddSemester(e: React.FormEvent, yearId: string) {
    e.preventDefault();
    if (!newSemName.trim()) return;
    try {
      await createSemester({
        academicYearId: yearId,
        name: newSemName,
        kind: newSemKind,
      });
      setNewSemName('');
      setAddingSemForYear(null);
      showToast('Semester added', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add semester', 'error');
    }
  }

  async function handleRenameYear(e: React.FormEvent, yearId: string) {
    e.preventDefault();
    if (!editingYearName.trim()) return;
    try {
      await updateAcademicYear(yearId, { name: editingYearName.trim() });
      setEditingYearId(null);
      setEditingYearName('');
      showToast('Academic year renamed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to rename year', 'error');
    }
  }

  async function handleRenameSemester(e: React.FormEvent, semId: string) {
    e.preventDefault();
    if (!editingSemName.trim()) return;
    try {
      await updateSemester(semId, { name: editingSemName.trim() });
      setEditingSemId(null);
      setEditingSemName('');
      showToast('Semester renamed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to rename semester', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#F4F3EF]/[0.08] pb-5">
        <div className="space-y-1">
          <p className="signal-kicker text-[#C8FF2E]">{lang === 'he' ? 'מבנה התואר' : 'Curriculum Matrix'}</p>
          <h2 className="text-3xl font-semibold tracking-tight text-[#F4F3EF]">
            {t.courses.title}
          </h2>
          <p className="text-sm text-[#A9A8A1]">{t.courses.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 text-xs text-[#A9A8A1] cursor-pointer px-2 py-1.5">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded-[3px] border-[#F4F3EF]/20 bg-[#0A0C0F] accent-[#C8FF2E]"
            />
            <span>{t.courses.allCoursesToggle}</span>
          </label>

          <SecondaryButton onClick={() => setAddingYear((v) => !v)}>
            <Plus className="h-4 w-4" />
            <span>{t.actions.addYear}</span>
          </SecondaryButton>
        </div>
      </div>

      {addingYear && (
        <form
          onSubmit={(e) => void handleAddYear(e)}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-lg surface-panel p-4"
        >
          <input
            type="text"
            required
            value={newYearName}
            onChange={(e) => setNewYearName(e.target.value)}
            placeholder="Year 2"
            className="flex-1 rounded-md border border-[#F4F3EF]/[0.12] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
          />
          <div className="flex items-center gap-2">
            <PrimaryButton type="submit">{t.actions.save}</PrimaryButton>
            <SecondaryButton onClick={() => setAddingYear(false)}>{t.actions.cancel}</SecondaryButton>
          </div>
        </form>
      )}

      {visibleYears.length === 0 ? (
        <div className="rounded-lg surface-panel p-8 text-center space-y-4">
          <p className="text-sm text-[#A9A8A1]">
            No academic years yet. Add a year or click Add Course to start.
          </p>
          <div className="flex items-center justify-center gap-3">
            <PrimaryButton onClick={() => openAddCourseModal()}>
              <Plus className="h-4 w-4" />
              <span>{t.actions.addCourse}</span>
            </PrimaryButton>
            <SecondaryButton onClick={() => setAddingYear(true)}>
              <span>{t.actions.addYear}</span>
            </SecondaryButton>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {visibleYears.map((year, yIdx) => {
            const cleanYearName = normalizeAcademicYearName(year.name);
            const yearSems = (semesters ?? []).filter(
              (s) => s.academicYearId === year.id && (showArchived || !s.isArchived),
            );
            return (
              <section key={year.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {editingYearId === year.id ? (
                      <form
                        onSubmit={(e) => void handleRenameYear(e, year.id)}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          required
                          aria-label="Edit academic year name"
                          value={editingYearName}
                          onChange={(e) => setEditingYearName(e.target.value)}
                          placeholder="Year 1"
                          className="rounded-md border border-[#C8FF2E]/60 bg-[#0A0C0F] px-2.5 py-1 text-sm text-[#F4F3EF]"
                        />
                        <PrimaryButton type="submit" className="min-h-[32px] px-2.5 py-1 text-xs">
                          {t.actions.save}
                        </PrimaryButton>
                        <SecondaryButton
                          onClick={() => {
                            setEditingYearId(null);
                            setEditingYearName('');
                          }}
                          className="min-h-[32px] px-2.5 py-1 text-xs"
                        >
                          {t.actions.cancel}
                        </SecondaryButton>
                      </form>
                    ) : (
                      <>
                        <h3 className="text-base font-semibold text-[#F4F3EF]">{cleanYearName}</h3>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingYearId(year.id);
                            setEditingYearName(cleanYearName);
                          }}
                          aria-label={`Rename ${cleanYearName}`}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-[#76756E] hover:bg-[#161A21] hover:text-[#F4F3EF] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    {year.isArchived && (
                      <span className="font-mono text-xs text-[#76756E]">(Archived)</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void reorderAcademicYear(year.id, 'up')}
                      disabled={yIdx === 0}
                      aria-label={`Move ${cleanYearName} up`}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] text-[#A9A8A1] hover:text-[#F4F3EF] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void reorderAcademicYear(year.id, 'down')}
                      disabled={yIdx === visibleYears.length - 1}
                      aria-label={`Move ${cleanYearName} down`}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] text-[#A9A8A1] hover:text-[#F4F3EF] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void updateAcademicYear(year.id, { isArchived: !year.isArchived })
                      }
                      aria-label={year.isArchived ? `Restore ${cleanYearName}` : `Archive ${cleanYearName}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 text-xs text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>{year.isArchived ? t.actions.unarchive : t.actions.archive}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingSemForYear(addingSemForYear === year.id ? null : year.id);
                        setNewSemName('');
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-[#F4F3EF]/[0.12] bg-[#161A21] px-2.5 text-xs font-medium text-[#F4F3EF] hover:border-[#F4F3EF]/[0.24] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t.actions.addSemester}</span>
                    </button>
                  </div>
                </div>

                {addingSemForYear === year.id && (
                  <form
                    onSubmit={(e) => void handleAddSemester(e, year.id)}
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 rounded-lg surface-panel p-3.5"
                  >
                    <input
                      type="text"
                      required
                      value={newSemName}
                      onChange={(e) => setNewSemName(e.target.value)}
                      placeholder="Summer Semester"
                      className="flex-1 rounded-md border border-[#F4F3EF]/[0.12] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                    />
                    <select
                      value={newSemKind}
                      onChange={(e) => setNewSemKind(e.target.value as SemesterKind)}
                      className="rounded-md border border-[#F4F3EF]/[0.12] bg-[#0A0C0F] px-3 py-2 text-sm text-[#F4F3EF]"
                    >
                      <option value="semester_a">Semester A</option>
                      <option value="semester_b">Semester B</option>
                      <option value="summer">Summer Semester</option>
                      <option value="custom">Custom</option>
                    </select>
                    <PrimaryButton type="submit">{t.actions.save}</PrimaryButton>
                    <SecondaryButton onClick={() => setAddingSemForYear(null)}>
                      {t.actions.cancel}
                    </SecondaryButton>
                  </form>
                )}

                {yearSems.length === 0 ? (
                  <p className="text-xs text-[#A9A8A1]">{t.courses.emptyYearHint}</p>
                ) : (
                  <div className="space-y-4">
                    {yearSems.map((sem, sIdx) => {
                      const isActive = meta?.activeSemesterId === sem.id;
                      const semCourses = (courses ?? []).filter(
                        (c) => c.semesterId === sem.id && (showArchived || !c.isArchived),
                      );
                      const isCollapsed = sem.isArchived && !expandedArchivedSemesters[sem.id];

                      return (
                        <div
                          key={sem.id}
                          className="rounded-lg surface-panel overflow-hidden"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4F3EF]/[0.075] px-5 py-3.5 bg-[#161A21]/55">
                            <div className="flex items-center gap-2.5 text-sm">
                              {sem.isArchived && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedArchivedSemesters((prev) => ({
                                      ...prev,
                                      [sem.id]: !prev[sem.id],
                                    }))
                                  }
                                  className="text-[#A9A8A1] hover:text-[#F4F3EF]"
                                  aria-label={`Toggle ${sem.name}`}
                                >
                                  {isCollapsed ? (
                                    <ChevronRight className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </button>
                              )}
                              {editingSemId === sem.id ? (
                                <form
                                  onSubmit={(e) => void handleRenameSemester(e, sem.id)}
                                  className="flex items-center gap-2"
                                >
                                  <span className="text-xs text-[#A9A8A1]">{cleanYearName} /</span>
                                  <input
                                    type="text"
                                    required
                                    aria-label="Edit semester name"
                                    value={editingSemName}
                                    onChange={(e) => setEditingSemName(e.target.value)}
                                    placeholder="Semester A"
                                    className="rounded-md border border-[#C8FF2E]/60 bg-[#0A0C0F] px-2 py-1 text-xs text-[#F4F3EF]"
                                  />
                                  <PrimaryButton type="submit" className="min-h-[28px] px-2 py-0.5 text-xs">
                                    {t.actions.save}
                                  </PrimaryButton>
                                  <SecondaryButton
                                    onClick={() => {
                                      setEditingSemId(null);
                                      setEditingSemName('');
                                    }}
                                    className="min-h-[28px] px-2 py-0.5 text-xs"
                                  >
                                    {t.actions.cancel}
                                  </SecondaryButton>
                                </form>
                              ) : (
                                <>
                                  <span className="font-semibold text-[#F4F3EF]">
                                    <span>{cleanYearName}</span>{' '}
                                    <span className="px-0.5 font-normal text-[#76756E]">/</span>{' '}
                                    <span>{sem.name}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSemId(sem.id);
                                      setEditingSemName(sem.name);
                                    }}
                                    aria-label={`Rename ${cleanYearName} | ${sem.name}`}
                                    className="flex h-6 w-6 items-center justify-center rounded text-[#76756E] hover:bg-[#1C212B] hover:text-[#F4F3EF] cursor-pointer"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                </>
                              )}
                              {isActive && (
                                <>
                                  <MetaDot />
                                  <span className="font-mono text-xs font-medium text-[#C8FF2E]">
                                    {t.courses.activeLabel}
                                  </span>
                                </>
                              )}
                              <MetaDot />
                              <span className="font-mono text-xs text-[#A9A8A1] tabular-nums">
                                {semCourses.length} courses
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {!isActive && !sem.isArchived && (
                                <button
                                  type="button"
                                  onClick={() => void setActiveSemester(sem.id)}
                                  className="inline-flex items-center gap-1 text-[#A9A8A1] hover:text-[#C8FF2E] px-2 py-1 cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>{t.courses.setActive}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void reorderSemester(sem.id, 'up')}
                                disabled={sIdx === 0}
                                aria-label={`Move ${sem.name} up`}
                                className="p-1 text-[#A9A8A1] hover:text-[#F4F3EF] disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void reorderSemester(sem.id, 'down')}
                                disabled={sIdx === yearSems.length - 1}
                                aria-label={`Move ${sem.name} down`}
                                className="p-1 text-[#A9A8A1] hover:text-[#F4F3EF] disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void updateSemester(sem.id, { isArchived: !sem.isArchived })
                                }
                                className="text-[#A9A8A1] hover:text-[#F4F3EF] px-1.5 py-1 cursor-pointer"
                              >
                                {sem.isArchived ? t.actions.unarchive : t.actions.archive}
                              </button>
                              <button
                                type="button"
                                onClick={() => openAddCourseModal({ semesterId: sem.id })}
                                className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.12] bg-[#161A21] px-2.5 py-1 font-medium text-[#F4F3EF] hover:border-[#C8FF2E]/45 hover:text-[#C8FF2E] cursor-pointer transition-colors"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>{t.actions.addCourse}</span>
                              </button>
                            </div>
                          </div>

                          {!isCollapsed && (
                            <div className="divide-y divide-[#F4F3EF]/[0.07]">
                              {semCourses.length === 0 ? (
                                <div className="px-5 py-4 text-xs text-[#A9A8A1]">
                                  {t.dashboard.noCoursesInSemester}
                                </div>
                              ) : (
                                semCourses.map((course) => {
                                  const displayTitle =
                                    lang === 'he' && course.titleHe ? course.titleHe : course.title;
                                  return (
                                    <Link
                                      key={course.id}
                                      to={`/courses/${course.id}`}
                                      className="group flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#161A21]/70 transition-colors"
                                    >
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="text-sm font-medium text-[#F4F3EF] group-hover:text-white">
                                          {displayTitle}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A8A1]">
                                          {course.code && <Ltr>{course.code}</Ltr>}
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
                                          {course.isDemo && (
                                            <>
                                              <MetaDot />
                                              <span className="font-mono text-[#F59E0B]">
                                                {t.courses.sampleTag}
                                              </span>
                                            </>
                                          )}
                                          {course.isArchived && (
                                            <>
                                              <MetaDot />
                                              <span>Archived</span>
                                            </>
                                          )}
                                        </div>
                                      </div>
                                      <ChevronRight className="h-4 w-4 text-[#76756E] group-hover:text-[#C8FF2E] rtl:rotate-180 shrink-0 transition-colors" />
                                    </Link>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
