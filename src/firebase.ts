import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
] as const;

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_CALENDAR_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory only OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedCalendarAccessToken: string | null = null;

if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedCalendarAccessToken = null;
    }
  });
}

export function getCachedCalendarAccessToken(): string | null {
  return cachedCalendarAccessToken;
}

export function setCachedCalendarAccessToken(token: string | null): void {
  cachedCalendarAccessToken = token;
}

export function clearCachedCalendarAccessToken(): void {
  cachedCalendarAccessToken = null;
}

/**
 * Prompts the user via Google Sign-In popup to grant read-only Google Calendar access
 * and caches the returned OAuth access token strictly in memory.
 */
export async function requestGoogleCalendarAccessToken(): Promise<{
  user: User;
  accessToken: string;
}> {
  const calendarProvider = new GoogleAuthProvider();
  for (const scope of GOOGLE_CALENDAR_SCOPES) {
    calendarProvider.addScope(scope);
  }
  if (auth.currentUser?.email) {
    calendarProvider.setCustomParameters({ login_hint: auth.currentUser.email });
  }
  const result = await signInWithPopup(auth, calendarProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google did not return a Calendar access token. Please try signing in again.');
  }
  cachedCalendarAccessToken = credential.accessToken;
  return { user: result.user, accessToken: credential.accessToken };
}

const configuredDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-02a4a4db-65c0-4851-8ce0-caab32494d27';

export const firestoreDb = getFirestore(app, configuredDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    // Other errors (like permission-denied on default-deny /test/connection) confirm server reachability
  }
}

void testConnection();
