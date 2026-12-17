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
      <div className="flex min-h-screen items-center justify-center bg-[#08090B] p-6 text-[#F4F3EF]">
        <div className="max-w-md rounded-lg border border-[#F87171]/40 bg-[#111419] p-6 space-y-3">
          <h1 className="text-lg font-semibold text-[#F87171]">Storage Protection Notice</h1>
          <p className="text-sm text-[#A9A8A1]">{initError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen text-[#F4F3EF]">
      {/* Desktop Instrument Sidebar */}
      <aside className="hidden md:flex md:w-[244px] md:flex-col md:fixed md:inset-y-0 md:start-0 border-e border-[#F4F3EF]/[0.08] bg-[#0C0E12]">
        <div className="flex h-16 items-center justify-between px-4 border-b border-[#F4F3EF]/[0.08]">
          <NavLink
            to="/"
            className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-[#F4F3EF] whitespace-nowrap shrink-0"
          >
            <img
              src="/icon.svg"
              alt=""
              aria-hidden="true"
              className="h-6 w-6 rounded-[4px] ring-1 ring-[#F4F3EF]/12"
            />
            <span>{t.appName}</span>
          </NavLink>
          <div
            className="flex items-center rounded-md border border-[#F4F3EF]/[0.09] bg-[#08090B] p-0.5 text-[11px] font-mono"
            role="group"
            aria-label="Language toggle"
          >
            <button
              type="button"
              onClick={() => void setLanguage('en')}
              className={`px-2 py-0.5 rounded-[4px] font-medium transition-colors cursor-pointer ${
                lang === 'en'
                  ? 'bg-[#1C212B] text-[#F4F3EF]'
                  : 'text-[#76756E] hover:text-[#F4F3EF]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => void setLanguage('he')}
              className={`px-2 py-0.5 rounded-[4px] font-medium transition-colors cursor-pointer ${
                lang === 'he'
                  ? 'bg-[#1C212B] text-[#F4F3EF]'
                  : 'text-[#76756E] hover:text-[#F4F3EF]'
              }`}
            >
              עב
            </button>
          </div>
        </div>

        <nav className="flex-1 px-2.5 py-4 space-y-1" aria-label="Main navigation">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                  isActive
                    ? 'bg-[#161A21] text-[#F4F3EF] shadow-[inset_0_1px_0_rgba(244,243,239,0.05)]'
                    : 'text-[#A9A8A1] hover:bg-[#F4F3EF]/[0.04] hover:text-[#F4F3EF]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute start-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-[#C8FF2E] shadow-[0_0_8px_rgba(200,255,46,0.75)]"
                    />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-[#C8FF2E]' : 'text-[#76756E]'
                    }`}
                  />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-[#F4F3EF]/[0.08] p-3 space-y-2.5">
          {cloudSyncBlockedByDev ? (
            <div className="rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/[0.06] p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#FCD34D]">
                <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                <span>{lang === 'he' ? 'סביבת בדיקה · סנכרון מושהה' : 'Test mode · Sync paused'}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-[#A9A8A1]">
                {lang === 'he'
                  ? 'הנתונים נשמרים מקומית בלבד כדי להגן על החשבון החי.'
                  : 'Local-only so test data never touches your live account.'}
              </p>
              <button
                type="button"
                onClick={enableDevCloudSync}
                className="text-[11px] font-medium text-[#C8FF2E] hover:text-[#D6FF5C] transition-colors cursor-pointer"
              >
                {lang === 'he' ? 'אפשר סנכרון להפעלה זו' : 'Enable sync for this session'}
              </button>
            </div>
          ) : user ? (
            <div className="rounded-md border border-[#F4F3EF]/[0.09] bg-[#111419] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#F4F3EF] truncate">
                    {user.displayName || user.email || 'Google Account'}
                  </div>
                  <div className="text-[11px] text-[#76756E] truncate">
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
                    className="rounded-[4px] p-1.5 text-[#A9A8A1] hover:bg-[#F4F3EF]/[0.07] hover:text-[#F4F3EF] cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSidebarSignOut()}
                    disabled={authBusy}
                    aria-label="Sign out"
                    title="Sign out"
                    className="rounded-[4px] p-1.5 text-[#A9A8A1] hover:bg-[#F4F3EF]/[0.07] hover:text-[#F87171] cursor-pointer"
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
              className="flex w-full items-center justify-center gap-2 rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-3 py-2 text-xs font-medium text-[#F4F3EF] hover:border-[#F4F3EF]/[0.22] hover:bg-[#161A21] transition-colors duration-150 cursor-pointer"
            >
              <Cloud className="h-3.5 w-3.5 text-[#A9A8A1]" />
              <span>{lang === 'he' ? 'התחברות עם Google' : 'Sign in with Google'}</span>
            </button>
          )}
          <PWAInstallButton compact />
          <div className="px-1 font-mono text-[10px] tracking-wide uppercase text-[#76756E]">
            {isDevEnv
              ? lang === 'he'
                ? 'סביבת בדיקה · מקומי'
                : 'Test Env · Local-First'
              : lang === 'he'
                ? 'מקומי · סנכרון ענן'
                : 'Local-First · Cloud Sync'}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col md:ps-[244px] min-w-0">
        {/* Precision Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-4 border-b border-[#F4F3EF]/[0.08] bg-[#08090B]/92 backdrop-blur-sm px-4 sm:px-8 lg:px-10">
          <div className="flex items-center gap-3 min-w-0">
            <NavLink
              to="/"
              className="flex md:hidden items-center gap-2 text-base font-semibold tracking-tight text-[#F4F3EF] whitespace-nowrap shrink-0"
            >
              <img src="/icon.svg" alt="" aria-hidden="true" className="h-5 w-5 rounded-[4px]" />
              <span>{t.appName}</span>
            </NavLink>
            <h1 className="hidden md:block font-mono text-xs uppercase tracking-[0.08em] text-[#A9A8A1] truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div
              className="flex md:hidden items-center rounded-md border border-[#F4F3EF]/[0.09] bg-[#111419] p-0.5 text-[11px] font-mono"
              role="group"
              aria-label="Mobile language toggle"
            >
              <button
                type="button"
                onClick={() => void setLanguage('en')}
                className={`px-1.5 py-0.5 rounded-[4px] font-medium ${
                  lang === 'en' ? 'bg-[#1C212B] text-[#F4F3EF]' : 'text-[#76756E]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => void setLanguage('he')}
                className={`px-1.5 py-0.5 rounded-[4px] font-medium ${
                  lang === 'he' ? 'bg-[#1C212B] text-[#F4F3EF]' : 'text-[#76756E]'
                }`}
              >
                עב
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={lang === 'he' ? 'חיפוש מהיר' : 'Search courses and topics'}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 sm:px-3 py-1.5 text-sm text-[#A9A8A1] hover:border-[#F4F3EF]/[0.22] hover:text-[#F4F3EF] transition-colors cursor-pointer"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{lang === 'he' ? 'חיפוש' : 'Search'}</span>
              <kbd className="hidden lg:inline rounded-[3px] border border-[#F4F3EF]/[0.1] bg-[#08090B] px-1.5 py-0.5 text-[10px] font-mono text-[#76756E]">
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

        {/* Dev / Test Environment Protection Strip on Mobile */}
        {isDevEnv && (
          <div
            role="status"
            className={`flex md:hidden flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
              cloudSyncBlockedByDev
                ? 'border-[#F59E0B]/25 bg-[#F59E0B]/[0.06] text-[#FDE68A]'
                : 'border-[#C8FF2E]/30 bg-[#C8FF2E]/[0.07] text-[#E9FFAA]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {cloudSyncBlockedByDev ? (
                <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#C8FF2E]" />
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

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex md:hidden items-center justify-around border-t border-[#F4F3EF]/[0.08] bg-[#0C0E12]/95 backdrop-blur-sm px-2 pt-1.5 pb-safe"
      >
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `relative flex min-h-[44px] min-w-[58px] flex-col items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                isActive ? 'text-[#C8FF2E]' : 'text-[#A9A8A1]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-[#C8FF2E]"
                  />
                )}
                <Icon className="h-5 w-5" />
                <span className="truncate">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Live Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 md:bottom-6 end-4 sm:end-6 z-50 max-w-sm rounded-md border px-4 py-3 text-sm shadow-2xl ${
            toast.tone === 'error'
              ? 'border-[#F87171]/45 bg-[#1B1113] text-[#FCA5A5]'
              : toast.tone === 'success'
                ? 'border-[#C8FF2E]/40 bg-[#12180C] text-[#E4FF8F]'
                : 'border-[#F4F3EF]/[0.14] bg-[#161A21] text-[#F4F3EF]'
          }`}
        >
          {toast.message}
        </div>
      )}
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
