import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { CloudSyncProvider } from './context/CloudSyncContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell } from './components/AppShell';
import { PageSkeleton } from './ui/Primitives';

const DashboardPage = lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const CoursesPage = lazy(() =>
  import('./features/courses/CoursesPage').then((m) => ({ default: m.CoursesPage })),
);
const CourseDetailPage = lazy(() =>
  import('./features/courses/CourseDetailPage').then((m) => ({ default: m.CourseDetailPage })),
);
const ExamsPage = lazy(() =>
  import('./features/exams/ExamsPage').then((m) => ({ default: m.ExamsPage })),
);
const ExamFocusPage = lazy(() =>
  import('./features/exams/ExamFocusPage').then((m) => ({ default: m.ExamFocusPage })),
);
const RevisionPage = lazy(() =>
  import('./features/revision/RevisionPage').then((m) => ({ default: m.RevisionPage })),
);
const StudyModePage = lazy(() =>
  import('./features/study/StudyModePage').then((m) => ({ default: m.StudyModePage })),
);
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const AddCourseModal = lazy(() =>
  import('./components/AddCourseModal').then((m) => ({ default: m.AddCourseModal })),
);

function LazyAddCourseModal() {
  const { addCourseModalOpen } = useApp();
  if (!addCourseModalOpen) return null;
  return (
    <Suspense fallback={null}>
      <AddCourseModal />
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <CloudSyncProvider>
            <Routes>
              {/* Distraction-Free Study Mode intentionally omits AppShell sidebar & dashboards */}
              <Route
                path="/study/:courseId/:topicId"
                element={
                  <Suspense
                    fallback={
                      <div className="min-h-screen bg-[#090C11] p-6 sm:p-10 max-w-5xl mx-auto">
                        <PageSkeleton />
                      </div>
                    }
                  >
                    <StudyModePage />
                  </Suspense>
                }
              />
              <Route
                path="*"
                element={
                  <AppShell>
                    <Suspense fallback={<PageSkeleton />}>
                      <Routes>
                        <Route path="/" element={<DashboardPage />} />
                        <Route path="/courses" element={<CoursesPage />} />
                        <Route path="/courses/:courseId" element={<CourseDetailPage />} />
                        <Route path="/exams" element={<ExamsPage />} />
                        <Route path="/exams/:examId/focus" element={<ExamFocusPage />} />
                        <Route path="/revision" element={<RevisionPage />} />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </AppShell>
                }
              />
            </Routes>
            <LazyAddCourseModal />
          </CloudSyncProvider>
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
