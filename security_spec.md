# StudyOS Firestore Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants
1. **Default Deny:** Any path outside `/users/{userId}` and `/users/{userId}/syncItems/{itemId}` is unconditionally denied (`allow read, write: if false`).
2. **Strict Owner & Verified Email Isolation (PII Protection):** `UserSyncProfile` contains user email; both `get` and writes require `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId`. Blanket reads and cross-user reads are forbidden.
3. **Master Gate on Subcollection:** Access to `/users/{userId}/syncItems/{itemId}` requires that the parent `/users/{userId}` document exists and its `ownerId == request.auth.uid`.
4. **Immutable Ownership & Timestamps:** `ownerId`, `storeName`, `entityId`, and `createdAt` can never be mutated after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Path ID & Payload Boundary Guards:** Path IDs (`userId`, `itemId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`. Every string field has an explicit `.size()` bound. Shadow/ghost fields are blocked via `hasOnly()`.
6. **Secure List Enforcement:** `allow list` on `/users/{userId}/syncItems` explicitly validates `resource.data.ownerId == request.auth.uid` alongside parent ownership.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Read:** `GET /users/u1` with `auth = null`.
2. **Cross-User PII Read:** `GET /users/u1` as authenticated user `u2`.
3. **Unverified Email Write:** `CREATE /users/u1` with `email_verified = false`.
4. **Identity Spoofing on Create:** `CREATE /users/u1/syncItems/item_1` with `ownerId: "u2"`.
5. **Shadow / Ghost Field Injection:** `CREATE /users/u1` including extra field `isAdmin: true`.
6. **Oversized Path ID Poisoning:** `CREATE /users/u1/syncItems/<200-char-id>` (exceeds 128 chars).
7. **Invalid Path ID Characters:** `CREATE /users/u1/syncItems/bad..id$1`.
8. **Orphaned Subcollection Write (Missing Parent):** `CREATE /users/u1/syncItems/item_1` when `/users/u1` does not exist.
9. **Client-Spoofed Timestamp:** `CREATE /users/u1/syncItems/item_1` with `createdAt != request.time`.
10. **Immutable Field Mutation (`ownerId` or `createdAt`):** `UPDATE /users/u1/syncItems/item_1` changing `ownerId` or `createdAt`.
11. **Value Poisoning on Update:** `UPDATE /users/u1` setting `customGeminiGemUrl` to a 600-char string or non-string boolean.
12. **Invalid `storeName` Enum or Non-Map `data`:** `CREATE /users/u1/syncItems/item_1` with `storeName: "adminSecrets"` or `data: "json-string"`.
