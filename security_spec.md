# WorkBench Security Specification (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and subscription state; only the verified owner (`request.auth.uid == userId`) or verified admin (`nathan@ourstudio.co`) can read or mutate it.
2. **Thread Ownership & Master Gate**: Every `/threads/{threadId}` belongs strictly to `ownerId == request.auth.uid`. Every `/threads/{threadId}/messages/{messageId}` requires the parent thread to exist and belong to `request.auth.uid` via `get()`.
3. **Strict Keys & No Ghost Fields**: Every `create` verifies `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` uses action-based `diff(existing()).affectedKeys().hasOnly(...)` wrapped by `isValid[Entity]()`.
4. **Temporal & Identity Integrity**: `ownerId`/`uid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Verified Auth Gate**: All reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
6. **Array & String Bounds**: `weightsQ15` is bounded to `size() == 4`; all strings enforce explicit `.size()` maxima.
7. **Mesh Membership Gate**: Shared `/meshes/{meshId}/qpus/{qpuId}` telemetry is only readable by verified members present in `/meshes/{meshId}/members/{request.auth.uid}` (subcollection, never unbounded array) and `members` join requires matching the parent mesh's `joinCode`.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated User Profile Read**: `GET /users/userA` with `auth == null` -> DENIED.
2. **Cross-User PII Leak**: `GET /users/userA` signed in as `userB` -> DENIED.
3. **Ghost Shadow Field on Profile Create**: `CREATE /users/userA` with `{ ..., isAdmin: true }` -> DENIED (`hasOnly` rejection).
4. **UID Spoofing on Profile Create**: `CREATE /users/userB` signed in as `userA` with `uid: 'userB'` -> DENIED.
5. **Unverified Email Write**: `CREATE /threads/t1` with `email_verified: false` -> DENIED.
6. **Blanket Thread List Scrape**: `LIST /threads` without `ownerId == uid` constraint by `userB` -> DENIED (`resource.data.ownerId == request.auth.uid`).
7. **Orphan Message Write**: `CREATE /threads/nonexistent/messages/m1` -> DENIED (Master Gate `get()` fails).
8. **Cross-Owner Message Injection**: `CREATE /threads/userAThread/messages/m2` by `userB` -> DENIED.
9. **OwnerId Hijack Update**: `UPDATE /threads/t1` changing `ownerId` from `userA` to `userB` -> DENIED.
10. **Forged Backdated Timestamp**: `CREATE /workspaces/w1` with `createdAt` != `request.time` -> DENIED.
11. **Wrong JoinCode Mesh Infiltration**: `CREATE /meshes/m1/members/userB` with mismatched `joinCode` -> DENIED.
12. **Poisoned Document ID**: `CREATE /meshes/m1/qpus/invalid$$$id` -> DENIED (`isValidId` regex mismatch).

