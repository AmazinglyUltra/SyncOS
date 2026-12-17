import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Phase 0 & Phase 5 Security Rules Verification Suite
 * Validates firebase-blueprint.json synchronicity and simulates the Dirty Dozen
 * attack payloads against the rules contract in firestore.rules.
 */

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_STORES = new Set([
  'academicYears',
  'semesters',
  'courses',
  'modules',
  'topics',
  'assignments',
  'videoAssets',
  'importMappings',
  'topicProgress',
  'resourceProgress',
  'exams',
  'revisionFlags',
  'bookmarks',
  'mistakes',
  'courseTemplates',
  'syncedPrefs',
]);

const ALLOWED_OWNER_EMAIL = 'shalevnoam18@gmail.com';

interface AuthCtx {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function isAllowedOwnerAuth(auth: AuthCtx | null, userId: string): auth is AuthCtx {
  return Boolean(
    auth &&
      auth.emailVerified &&
      auth.email.toLowerCase() === ALLOWED_OWNER_EMAIL &&
      auth.uid === userId,
  );
}

function evaluateProfileCreate(
  auth: AuthCtx | null,
  userId: string,
  payload: Record<string, unknown>,
  serverNow: string,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isAllowedOwnerAuth(auth, userId)) return 'PERMISSION_DENIED';
  if (!VALID_ID_RE.test(userId)) return 'PERMISSION_DENIED';
  const expectedKeys = [
    'ownerId',
    'email',
    'displayName',
    'language',
    'timezone',
    'defaultPlaybackSpeed',
    'includeOptionalInOverall',
    'customGeminiGemUrl',
    'activeSemesterId',
    'libraryRevision',
    'createdAt',
    'updatedAt',
  ];
  const keys = Object.keys(payload);
  if (keys.length !== expectedKeys.length || !expectedKeys.every((k) => k in payload)) {
    return 'PERMISSION_DENIED';
  }
  if (payload.ownerId !== auth.uid) return 'PERMISSION_DENIED';
  if (typeof payload.email !== 'string' || payload.email.length < 3 || payload.email.length > 254) {
    return 'PERMISSION_DENIED';
  }
  if (typeof payload.displayName !== 'string' || payload.displayName.length > 120) {
    return 'PERMISSION_DENIED';
  }
  if (payload.language !== 'en' && payload.language !== 'he') return 'PERMISSION_DENIED';
  if (typeof payload.customGeminiGemUrl !== 'string' || payload.customGeminiGemUrl.length > 512) {
    return 'PERMISSION_DENIED';
  }
  if (payload.createdAt !== serverNow || payload.updatedAt !== serverNow) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateSyncItemCreate(
  auth: AuthCtx | null,
  userId: string,
  itemId: string,
  parentExistsAndOwned: boolean,
  payload: Record<string, unknown>,
  serverNow: string,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isAllowedOwnerAuth(auth, userId)) return 'PERMISSION_DENIED';
  if (!VALID_ID_RE.test(userId) || !VALID_ID_RE.test(itemId)) return 'PERMISSION_DENIED';
  if (!parentExistsAndOwned) return 'PERMISSION_DENIED';
  const expectedKeys = [
    'ownerId',
    'storeName',
    'entityId',
    'revision',
    'isDeleted',
    'clientUpdatedAt',
    'data',
    'createdAt',
    'updatedAt',
  ];
  const keys = Object.keys(payload);
  if (keys.length !== expectedKeys.length || !expectedKeys.every((k) => k in payload)) {
    return 'PERMISSION_DENIED';
  }
  if (payload.ownerId !== auth.uid) return 'PERMISSION_DENIED';
  if (typeof payload.storeName !== 'string' || !ALLOWED_STORES.has(payload.storeName)) {
    return 'PERMISSION_DENIED';
  }
  if (typeof payload.data !== 'object' || payload.data === null || Array.isArray(payload.data)) {
    return 'PERMISSION_DENIED';
  }
  if (payload.createdAt !== serverNow || payload.updatedAt !== serverNow) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

test('firestore.rules enforces default-deny, verified ownership, blueprints, and blueprint synchronicity', () => {
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));

  assert.ok(rulesText.includes("rules_version = '2';"));
  assert.ok(rulesText.includes('match /{document=**}'));
  assert.ok(rulesText.includes('allow read, write: if false;'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesText.includes("request.auth.token.email.lower() == 'shalevnoam18@gmail.com'"));
  assert.ok(rulesText.includes('isValidUserSyncProfile(incoming())'));
  assert.ok(rulesText.includes('isValidSyncItem(incoming())'));
  assert.ok(rulesText.includes('ownsParentUserProfile(userId)'));
  assert.ok(rulesText.includes('resource.data.ownerId == request.auth.uid'));
  assert.ok(rulesText.includes('incoming().createdAt == request.time'));
  assert.ok(rulesText.includes('incoming().updatedAt == request.time'));
  assert.ok(rulesText.includes('incoming().createdAt == existing().createdAt'));
  assert.ok(rulesText.includes('incoming().ownerId == existing().ownerId'));
  assert.ok(blueprint.firestore['/users/{userId}']);
  assert.ok(blueprint.firestore['/users/{userId}/syncItems/{itemId}']);
});

test('Dirty Dozen payloads and non-owner emails are all rejected with PERMISSION_DENIED', () => {
  const now = '2026-12-16T15:00:00Z';
  const ownerAuth: AuthCtx = { uid: 'user_abc_1', email: ALLOWED_OWNER_EMAIL, emailVerified: true };
  const otherAuth: AuthCtx = { uid: 'user_other_2', email: 'stranger@gmail.com', emailVerified: true };
  const unverifiedAuth: AuthCtx = { uid: 'user_abc_1', email: ALLOWED_OWNER_EMAIL, emailVerified: false };

  const validProfile = {
    ownerId: 'user_abc_1',
    email: 'student@example.com',
    displayName: 'Student',
    language: 'en',
    timezone: 'Asia/Jerusalem',
    defaultPlaybackSpeed: 1.5,
    includeOptionalInOverall: false,
    customGeminiGemUrl: '',
    activeSemesterId: '',
    libraryRevision: 1,
    createdAt: now,
    updatedAt: now,
  };

  const validItem = {
    ownerId: 'user_abc_1',
    storeName: 'courses',
    entityId: 'course-1',
    revision: 1,
    isDeleted: false,
    clientUpdatedAt: now,
    data: { id: 'course-1', title: 'Linear Algebra' },
    createdAt: now,
    updatedAt: now,
  };

  // Positive baselines succeed
  assert.equal(evaluateProfileCreate(ownerAuth, 'user_abc_1', validProfile, now), 'ALLOW');
  assert.equal(evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'courses_c1', true, validItem, now), 'ALLOW');

  // 1. Unauthenticated
  assert.equal(evaluateProfileCreate(null, 'user_abc_1', validProfile, now), 'PERMISSION_DENIED');
  // 2. Cross-user / non-owner email access (even with matching own UID!)
  assert.equal(evaluateProfileCreate(otherAuth, 'user_abc_1', validProfile, now), 'PERMISSION_DENIED');
  assert.equal(
    evaluateProfileCreate(otherAuth, 'user_other_2', { ...validProfile, ownerId: 'user_other_2' }, now),
    'PERMISSION_DENIED',
  );
  // 3. Unverified email spoof
  assert.equal(evaluateProfileCreate(unverifiedAuth, 'user_abc_1', validProfile, now), 'PERMISSION_DENIED');
  // 4. Identity spoofing
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'courses_c1', true, { ...validItem, ownerId: 'user_other_2' }, now),
    'PERMISSION_DENIED',
  );
  // 5. Shadow/ghost field injection
  assert.equal(
    evaluateProfileCreate(ownerAuth, 'user_abc_1', { ...validProfile, isAdmin: true }, now),
    'PERMISSION_DENIED',
  );
  // 6. Oversized path ID (>128 chars)
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'a'.repeat(129), true, validItem, now),
    'PERMISSION_DENIED',
  );
  // 7. Invalid path ID characters
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'bad..id$1', true, validItem, now),
    'PERMISSION_DENIED',
  );
  // 8. Orphaned subcollection write (parent missing)
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'courses_c1', false, validItem, now),
    'PERMISSION_DENIED',
  );
  // 9. Client-spoofed timestamp
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'courses_c1', true, { ...validItem, createdAt: '1999-01-01T00:00:00Z' }, now),
    'PERMISSION_DENIED',
  );
  // 10. Value poisoning (oversized string > 512 chars)
  assert.equal(
    evaluateProfileCreate(ownerAuth, 'user_abc_1', { ...validProfile, customGeminiGemUrl: 'https://gemini.google.com/' + 'x'.repeat(500) }, now),
    'PERMISSION_DENIED',
  );
  // 11. Invalid storeName enum
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'admin_1', true, { ...validItem, storeName: 'adminSecrets' }, now),
    'PERMISSION_DENIED',
  );
  // 12. JSON string instead of native Map in data
  assert.equal(
    evaluateSyncItemCreate(ownerAuth, 'user_abc_1', 'courses_c1', true, { ...validItem, data: '{"json":"forbidden"}' }, now),
    'PERMISSION_DENIED',
  );
});
