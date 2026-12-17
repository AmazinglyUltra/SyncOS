import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ensureInitialized, subscribeTabEvents } from '../storage/db';
import { updateSyncedPreferences } from '../storage/repositories/academicRepo';
import { TRANSLATIONS, type Translations } from '../i18n/translations';
import type {
  DeviceLocalPreferences,
  InstallationMeta,
  LanguageCode,
  SyncedPreferences,
} from '../domain/types';

interface AppContextValue {
  ready: boolean;
  initError: string | null;
  meta: InstallationMeta | undefined;
  syncedPrefs: SyncedPreferences | undefined;
  devicePrefs: DeviceLocalPreferences | undefined;
  lang: LanguageCode;
  isRtl: boolean;
  t: Translations;
  setLanguage: (lang: LanguageCode) => Promise<void>;
  toast: { message: string; tone: 'info' | 'success' | 'error' } | null;
  showToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
  addCourseModalOpen: boolean;
  addCoursePresetSemesterId: string | null;
  addCourseInitialTab: 'json' | 'manual' | 'duplicate';
  openAddCourseModal: (opts?: {
    semesterId?: string | null;
    tab?: 'json' | 'manual' | 'duplicate';
  }) => void;
  closeAddCourseModal: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [toast, setToast] = useState<AppContextValue['toast']>(null);
  const [addCourseModalOpen, setAddCourseModalOpen] = useState(false);
  const [addCoursePresetSemesterId, setAddCoursePresetSemesterId] = useState<string | null>(null);
  const [addCourseInitialTab, setAddCourseInitialTab] = useState<'json' | 'manual' | 'duplicate'>('json');

  useEffect(() => {
    let active = true;
    ensureInitialized(db)
      .then(() => {
        if (active) setReady(true);
      })
      .catch((err) => {
        if (active) {
          setInitError(err instanceof Error ? err.message : 'Unable to open StudyOS storage.');
        }
      });

    const unsub = subscribeTabEvents((msg) => {
      if (msg.type === 'restore-completed') {
        setToast({
          message: 'Database was restored in another tab. Reloading latest state.',
          tone: 'info',
        });
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const meta = useLiveQuery(() => (ready ? db.meta.get('singleton') : undefined), [ready]);
  const syncedPrefs = useLiveQuery(
    () => (ready ? db.syncedPrefs.get('singleton') : undefined),
    [ready],
  );
  const devicePrefs = useLiveQuery(
    () => (ready ? db.devicePrefs.get('singleton') : undefined),
    [ready],
  );

  const lang: LanguageCode = syncedPrefs?.language ?? 'en';
  const isRtl = lang === 'he';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
  }, [lang, isRtl]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      initError,
      meta,
      syncedPrefs,
      devicePrefs,
      lang,
      isRtl,
      t: TRANSLATIONS[lang],
      setLanguage: async (nextLang) => {
        await updateSyncedPreferences({ language: nextLang });
      },
      toast,
      showToast: (message, tone = 'info') => setToast({ message, tone }),
      addCourseModalOpen,
      addCoursePresetSemesterId,
      addCourseInitialTab,
      openAddCourseModal: (opts) => {
        setAddCoursePresetSemesterId(opts?.semesterId ?? meta?.activeSemesterId ?? null);
        setAddCourseInitialTab(opts?.tab ?? 'json');
        setAddCourseModalOpen(true);
      },
      closeAddCourseModal: () => setAddCourseModalOpen(false),
    }),
    [
      ready,
      initError,
      meta,
      syncedPrefs,
      devicePrefs,
      lang,
      isRtl,
      toast,
      addCourseModalOpen,
      addCoursePresetSemesterId,
      addCourseInitialTab,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
