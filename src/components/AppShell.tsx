import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen,
  CalendarClock,
  Cloud,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useCloudSync } from '../context/CloudSyncContext';
import { PrimaryButton } from '../ui/Primitives';
import { GlobalSearchModal } from './GlobalSearchModal';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, lang, setLanguage, openAddCourseModal, toast, showToast, initError } = useApp();
  const {
    user,
    status,
    isDevEnv,
    cloudSyncBlockedByDev,
    signIn,
    signOut,
    syncNow,
    enableDevCloudSync,
    disableDevCloudSync,
  } = useCloudSync();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  const navItems = [
    { to: '/', label: t.nav.dashboard, icon: LayoutDashboard, end: true },
    { to: '/courses', label: t.nav.courses, icon: BookOpen, end: false },
    { to: '/exams', label: t.nav.exams, icon: CalendarClock, end: false },
    { to: '/revision', label: t.nav.revision, icon: RotateCcw, end: false },
    { to: '/settings', label: t.nav.settings, icon: Settings, end: false },
  ];

  const pageTitle = (() => {
    if (location.pathname === '/') return t.nav.dashboard;
    if (location.pathname.startsWith('/courses')) return t.nav.courses;
    if (location.pathname.startsWith('/exams')) return t.nav.exams;
    if (location.pathname.startsWith('/revision')) return t.nav.revision;
    if (location.pathname.startsWith('/settings')) return t.nav.settings;
    return t.appName;
  })();

  async function handleSidebarSignIn() {
    setAuthBusy(true);
    try {
      await signIn();
      showToast(lang === 'he' ? 'מחובר לסנכרון ענן' : 'Signed in — cloud sync active', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled', 'error');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSidebarSignOut() {
    setAuthBusy(true);
    try {
      await signOut();
      showToast(
        lang === 'he' ? 'התנתקת — הנתונים שמורים מקומית' : 'Signed out — local data kept safely',
        'info',
      );
    } finally {
      setAuthBusy(false);
    }
  }

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090C11] p-6 text-[#F3F6FA]">
        <div className="max-w-md rounded-2xl border border-[#7F1D1D] bg-[#111620] p-6 space-y-3">
          <h1 className="text-lg font-semibold text-[#F87171]">Storage Protection Notice</h1>
          <p className="text-sm text-[#9BA7B8]">{initError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen text-[#F3F6FA]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[248px] md:flex-col md:fixed md:inset-y-0 md:start-0 border-e border-white/[0.07] bg-[#0D1118]/95 backdrop-blur-md">
        <div className="flex h-16 items-center justify-between px-5 border-b border-white/[0.07]">
          <NavLink
            to="/"
            className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-[#F3F6FA] whitespace-nowrap shrink-0"
          >
            <img
              src="/icon.svg"
              alt=""
              aria-hidden="true"
              className="h-6 w-6 rounded-md ring-1 ring-white/10"
            />
            <span>{t.appName}</span>
          </NavLink>
          <div
            className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5 text-[11px]"
            role="group"
            aria-label="Language toggle"
          >
            <button
              type="button"
              onClick={() => void setLanguage('en')}
              className={`px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                lang === 'en'
                  ? 'bg-white/[0.11] text-[#F3F6FA]'
                  : 'text-[#8B98A8] hover:text-[#F3F6FA]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => void setLanguage('he')}
              className={`px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                lang === 'he'
                  ? 'bg-white/[0.11] text-[#F3F6FA]'
                  : 'text-[#8B98A8] hover:text-[#F3F6FA]'
              }`}
            >
              עב
            </button>
          </div>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Main navigation">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                  isActive
                    ? 'bg-white/[0.08] text-[#F3F6FA] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-[#9BA7B8] hover:bg-white/[0.04] hover:text-[#F3F6FA]'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0 opacity-85" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/[0.07] p-3.5 space-y-2.5">
          {cloudSyncBlockedByDev ? (
            <div className="rounded-xl border border-[#F59E0B]/25 bg-[#F59E0B]/[0.06] p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#FCD34D]">
                <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                <span>{lang === 'he' ? 'סביבת בדיקה · סנכרון מושהה' : 'Test mode · Sync paused'}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-[#9BA7B8]">
                {lang === 'he'
                  ? 'הנתונים נשמרים מקומית בלבד כדי להגן על החשבון החי.'
                  : 'Local-only so test data never touches your live account.'}
              </p>
              <button
                type="button"
                onClick={enableDevCloudSync}
                className="text-[11px] font-medium text-[#60A5FA] hover:text-[#93C5FD] transition-colors cursor-pointer"
              >
                {lang === 'he' ? 'אפשר סנכרון להפעלה זו' : 'Enable sync for this session'}
              </button>
            </div>
          ) : user ? (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#F3F6FA] truncate">
                    {user.displayName || user.email || 'Google Account'}
                  </div>
                  <div className="text-[11px] text-[#8B98A8] truncate">
                    {status === 'syncing' || status === 'connecting'
                      ? lang === 'he'
                        ? 'מסנכרן...'
                        : 'Syncing...'
                      : status === 'offline'
                        ? lang === 'he'
                          ? 'לא מקוון · מקומי'
                          : 'Offline · Saved locally'
                        : status === 'error'
                          ? lang === 'he'
                            ? 'שגיאת סנכרון'
                            : 'Sync retry needed'
                          : lang === 'he'
                            ? 'מסונכרן בין מכשירים'
                            : 'Synced across devices'}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void syncNow()}
                    disabled={status === 'syncing'}
                    aria-label="Sync now"
                    title="Sync now"
                    className="rounded-md p-1.5 text-[#9BA7B8] hover:bg-white/[0.07] hover:text-[#F3F6FA] cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSidebarSignOut()}
                    disabled={authBusy}
                    aria-label="Sign out"
                    title="Sign out"
                    className="rounded-md p-1.5 text-[#9BA7B8] hover:bg-white/[0.07] hover:text-[#F87171] cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleSidebarSignIn()}
              disabled={authBusy}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2.5 text-xs font-medium text-[#E5ECF4] hover:border-[#3B82F6]/50 hover:bg-white/[0.06] transition-all duration-150 cursor-pointer"
            >
              <Cloud className="h-3.5 w-3.5 text-[#60A5FA]" />
              <span>{lang === 'he' ? 'התחברות עם Google' : 'Sign in with Google'}</span>
            </button>
          )}
          <PWAInstallButton compact />
          <div className="px-1 text-[11px] text-[#6C788B]">
            {isDevEnv
              ? lang === 'he'
                ? 'סביבת בדיקה · מקומי תחילה'
                : 'Test Environment · Local-first'
              : lang === 'he'
                ? 'מקומי · סנכרון ענן אופציונלי'
                : 'Local-first · Cloud Sync'}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col md:ps-[248px] min-w-0">
        {/* Clean Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#090C11]/85 backdrop-blur-md px-4 sm:px-8 lg:px-10">
          <div className="flex items-center gap-3 min-w-0">
            <NavLink
              to="/"
              className="flex md:hidden items-center gap-2 text-base font-semibold tracking-tight text-[#F3F6FA] whitespace-nowrap shrink-0"
            >
              <img src="/icon.svg" alt="" aria-hidden="true" className="h-5 w-5 rounded" />
              <span>{t.appName}</span>
            </NavLink>
            <h1 className="hidden md:block text-sm font-medium text-[#9BA7B8] truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div
              className="flex md:hidden items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5 text-[11px]"
              role="group"
              aria-label="Mobile language toggle"
            >
              <button
                type="button"
                onClick={() => void setLanguage('en')}
                className={`px-1.5 py-1 rounded font-medium ${
                  lang === 'en' ? 'bg-white/[0.11] text-[#F3F6FA]' : 'text-[#8B98A8]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => void setLanguage('he')}
                className={`px-1.5 py-1 rounded font-medium ${
                  lang === 'he' ? 'bg-white/[0.11] text-[#F3F6FA]' : 'text-[#8B98A8]'
                }`}
              >
                עב
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={lang === 'he' ? 'חיפוש מהיר' : 'Search courses and topics'}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 sm:px-3 py-1.5 text-sm text-[#9BA7B8] hover:border-white/[0.18] hover:text-[#F3F6FA] transition-colors cursor-pointer"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{lang === 'he' ? 'חיפוש' : 'Search'}</span>
              <kbd className="hidden lg:inline rounded border border-white/[0.1] bg-black/30 px-1.5 py-0.5 text-[10px] font-mono text-[#8B98A8]">
                ⌘K
              </kbd>
            </button>

            <PrimaryButton onClick={() => openAddCourseModal()} className="px-3 sm:px-4">
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">{t.actions.addCourse}</span>
              <span className="sm:hidden">{lang === 'he' ? 'קורס' : 'Add'}</span>
            </PrimaryButton>
          </div>
        </header>

        {/* Dev / Test Environment Protection Strip on Mobile (Desktop shows the dedicated Sidebar card) */}
        {isDevEnv && (
          <div
            role="status"
            className={`flex md:hidden flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
              cloudSyncBlockedByDev
                ? 'border-[#F59E0B]/25 bg-[#F59E0B]/[0.06] text-[#FDE68A]'
                : 'border-[#3B82F6]/30 bg-[#3B82F6]/[0.08] text-[#BFDBFE]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {cloudSyncBlockedByDev ? (
                <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
              )}
              <span className="truncate">
                {cloudSyncBlockedByDev
                  ? lang === 'he'
                    ? 'סביבת בדיקה — סנכרון ענן מושהה כדי להגן על החשבון החי שלך'
                    : 'Test Environment — Cloud sync paused to protect your live account'
                  : lang === 'he'
                    ? 'סביבת בדיקה — סנכרון ענן מופעל להפעלה זו (מחובר למסד הנתונים החי)'
                    : 'Test Environment — Cloud sync enabled for this session (writes to live cloud DB)'}
              </span>
            </div>
            <button
              type="button"
              onClick={cloudSyncBlockedByDev ? enableDevCloudSync : disableDevCloudSync}
              className="font-medium underline underline-offset-2 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {cloudSyncBlockedByDev
                ? lang === 'he'
                  ? 'אפשר סנכרון להפעלה זו'
                  : 'Enable sync for this session'
                : lang === 'he'
                  ? 'השהה סנכרון'
                  : 'Pause sync'}
            </button>
          </div>
        )}

        <OfflineIndicator />

        <main className="flex-1 px-4 py-6 sm:px-8 lg:px-10 sm:py-8 pb-24 md:pb-12 max-w-[1440px] w-full mx-auto">
          <div key={location.pathname} className="animate-page-enter">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (44px+ touch targets, <= 15% height) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex md:hidden items-center justify-around border-t border-white/[0.08] bg-[#0D1118]/95 backdrop-blur-md px-2 pt-1.5 pb-safe"
      >
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-h-[44px] min-w-[58px] flex-col items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                isActive ? 'text-[#60A5FA]' : 'text-[#9BA7B8]'
              }`
            }
          >
            <Icon className="h-5 w-5" />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Live Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 md:bottom-6 end-4 sm:end-6 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur-md ${
            toast.tone === 'error'
              ? 'border-[#7F1D1D] bg-[#1F1215]/95 text-[#FCA5A5]'
              : toast.tone === 'success'
                ? 'border-[#14532D] bg-[#0F2017]/95 text-[#86EFAC]'
                : 'border-white/[0.12] bg-[#141A24]/95 text-[#F3F6FA]'
          }`}
        >
          {toast.message}
        </div>
      )}
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
