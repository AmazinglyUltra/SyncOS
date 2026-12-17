import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { useLiveQuery } from 'dexie-react-hooks';
import { auth } from '../firebase';
import { db } from '../storage/db';
import {
  isCurrentRuntimeDev,
  isDevCloudSyncAllowed,
  setDevCloudSyncAllowed,
} from '../storage/env/environmentGuard';
import {
  createCloudSyncSessionState,
  ensureUserSyncProfile,
  isApplyingRemoteCloudSync,
  pushLocalChangesToCloud,
  signInWithGoogle,
  signOutGoogle,
  subscribeCloudSync,
  type CloudSyncSessionState,
} from '../storage/sync/cloudSyncService';

export type CloudSyncStatus =
  | 'local_only'
  | 'dev_paused'
  | 'connecting'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

interface CloudSyncContextValue {
  user: User | null;
  authReady: boolean;
  isDevEnv: boolean;
  devSyncOverride: boolean;
  cloudSyncBlockedByDev: boolean;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
  enableDevCloudSync: () => void;
  disableDevCloudSync: () => void;
}

const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

export function CloudSyncProvider({ children }: { children: React.ReactNode }) {
  const isDevEnv = useMemo(() => isCurrentRuntimeDev(), []);
  const [devSyncOverride, setDevSyncOverride] = useState<boolean>(() => isDevCloudSyncAllowed());
  const cloudSyncBlockedByDev = isDevEnv && !devSyncOverride;

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [status, setStatus] = useState<CloudSyncStatus>(() =>
    isDevEnv && !isDevCloudSyncAllowed() ? 'dev_paused' : 'local_only',
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [initialReady, setInitialReady] = useState(false);

  const sessionRef = useRef<CloudSyncSessionState>(createCloudSyncSessionState());
  const pushInFlightRef = useRef(false);

  // Watch local change counters to trigger debounced push when signed in
  const localChangeToken = useLiveQuery(async () => {
    const meta = await db.meta.get('singleton');
    const prefs = await db.syncedPrefs.get('singleton');
    return `${meta?.libraryRevision ?? 0}:${meta?.changesSinceLastBackup ?? 0}:${meta?.activeSemesterId ?? ''}:${prefs?.revision ?? 0}`;
  }, []);

  const runPush = useCallback(
    async (activeUser: User) => {
      if (cloudSyncBlockedByDev) {
        setStatus('dev_paused');
        return;
      }
      if (pushInFlightRef.current || isApplyingRemoteCloudSync()) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        return;
      }
      pushInFlightRef.current = true;
      setStatus('syncing');
      setErrorMessage(null);
      try {
        await pushLocalChangesToCloud(activeUser, sessionRef.current, db);
        setLastSyncedAt(new Date().toISOString());
        setStatus('synced');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sync failed';
        setErrorMessage(msg);
        setStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      } finally {
        pushInFlightRef.current = false;
      }
    },
    [cloudSyncBlockedByDev],
  );

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        sessionRef.current = createCloudSyncSessionState();
        setInitialReady(false);
        setStatus(cloudSyncBlockedByDev ? 'dev_paused' : 'local_only');
        setErrorMessage(null);
      }
    });
    return () => unsubAuth();
  }, [cloudSyncBlockedByDev]);

  // Attach live Firestore subscription when signed in AND not blocked by Dev Guard
  useEffect(() => {
    if (cloudSyncBlockedByDev) {
      sessionRef.current = createCloudSyncSessionState();
      setInitialReady(false);
      setStatus('dev_paused');
      setErrorMessage(null);
      return;
    }
    if (!user) {
      setStatus('local_only');
      return;
    }

    let active = true;
    let unsubSnapshot: (() => void) | null = null;
    sessionRef.current = createCloudSyncSessionState();
    setInitialReady(false);
    setStatus('connecting');
    setErrorMessage(null);

    ensureUserSyncProfile(user, db)
      .then(() => {
        if (!active) return;
        unsubSnapshot = subscribeCloudSync(
          user,
          sessionRef.current,
          {
            onInitialSnapshotReady: () => {
              if (!active) return;
              setInitialReady(true);
              void runPush(user);
            },
            onRemoteApplied: (count) => {
              if (!active) return;
              if (count > 0) {
                setLastSyncedAt(new Date().toISOString());
                setStatus('synced');
              }
            },
            onError: (msg) => {
              if (!active) return;
              setErrorMessage(msg);
              setStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
            },
          },
          db,
        );
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : 'Could not connect to cloud sync.');
        setStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      });

    return () => {
      active = false;
      if (unsubSnapshot) unsubSnapshot();
    };
  }, [user, cloudSyncBlockedByDev, runPush]);

  // Debounced auto-push on local mutations when signed in
  useEffect(() => {
    if (!user || !initialReady || !localChangeToken || cloudSyncBlockedByDev) return;
    if (isApplyingRemoteCloudSync()) return;
    const timer = window.setTimeout(() => {
      void runPush(user);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [user, initialReady, localChangeToken, cloudSyncBlockedByDev, runPush]);

  // Re-sync automatically when coming back online
  useEffect(() => {
    if (!user || cloudSyncBlockedByDev) return;
    const handleOnline = () => {
      void runPush(user);
    };
    const handleOffline = () => {
      setStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [user, cloudSyncBlockedByDev, runPush]);

  const enableDevCloudSync = useCallback(() => {
    setDevCloudSyncAllowed(true);
    setDevSyncOverride(true);
  }, []);

  const disableDevCloudSync = useCallback(() => {
    setDevCloudSyncAllowed(false);
    setDevSyncOverride(false);
  }, []);

  const signIn = useCallback(async () => {
    if (cloudSyncBlockedByDev) {
      throw new Error(
        'Cloud sync is paused in Test Environment to protect your live account. Click "Enable sync for this session" first if you want to test sync.',
      );
    }
    setErrorMessage(null);
    await signInWithGoogle();
  }, [cloudSyncBlockedByDev]);

  const signOut = useCallback(async () => {
    await signOutGoogle();
  }, []);

  const syncNow = useCallback(async () => {
    if (!user || cloudSyncBlockedByDev) return;
    await runPush(user);
  }, [user, cloudSyncBlockedByDev, runPush]);

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      user,
      authReady,
      isDevEnv,
      devSyncOverride,
      cloudSyncBlockedByDev,
      status,
      lastSyncedAt,
      errorMessage,
      signIn,
      signOut,
      syncNow,
      enableDevCloudSync,
      disableDevCloudSync,
    }),
    [
      user,
      authReady,
      isDevEnv,
      devSyncOverride,
      cloudSyncBlockedByDev,
      status,
      lastSyncedAt,
      errorMessage,
      signIn,
      signOut,
      syncNow,
      enableDevCloudSync,
      disableDevCloudSync,
    ],
  );

  return <CloudSyncContext.Provider value={value}>{children}</CloudSyncContext.Provider>;
}

export function useCloudSync(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) throw new Error('useCloudSync must be used inside CloudSyncProvider');
  return ctx;
}
