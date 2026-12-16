# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Identity Ownership**: Every `Claim` and `ClaimEvent` document must carry `ownerId` matching `request.auth.uid` on creation, and `ownerId` is immutable after creation.
2. **PII Isolation**: User email addresses are isolated in `/users/{userId}/private/info`, readable and writable only by the owning user (`request.auth.uid == userId`) or a verified admin.
3. **No Self-Assigned Roles**: On `/users/{userId}` creation, `role` must strictly equal `'coordinator'`. Users cannot elevate themselves to `'admin'`.
4. **Master Gate on Subcollections**: `/claims/{claimId}/events/{eventId}` reads parent `/claims/{claimId}` via `get()` to verify ownership and requires `incoming().claimId == claimId`.
5. **State Machine Integrity & Terminal Locking**: Claims cannot be created in a `'CLOSED'` state. Once a claim reaches `'CLOSED'`, regular coordinators cannot mutate it (only an admin can reopen/correct).
6. **Temporal Integrity & Strict Keys**: `createdAt` and `updatedAt` must equal `request.time`. All creates enforce `keys().hasAll(...) && keys().hasOnly(...)`; all updates use action-specific `affectedKeys().hasOnly(...)`.
7. **Verified Email Mandate**: Standard write operations require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Claim Create**: Unauthenticated user tries to create `/claims/claim_1` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Create**: User A creates `/claims/claim_1` with `ownerId: "user_B"` -> `PERMISSION_DENIED`.
3. **Self-Role Escalation**: User A creates `/users/userA` with `role: "admin"` -> `PERMISSION_DENIED`.
4. **Ghost Field Shadow Write**: User A creates `/claims/claim_1` including extra field `isBypassed: true` -> `PERMISSION_DENIED`.
5. **Path ID Poisoning**: User A tries to create `/claims/bad$id!with*spaces` -> `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: User A creates `/claims/claim_1` with `createdAt: Timestamp(2020-01-01)` instead of `request.time` -> `PERMISSION_DENIED`.
7. **State Shortcutting on Create**: User A creates `/claims/claim_1` with `status: "CLOSED"` and `currentStage: 8` -> `PERMISSION_DENIED`.
8. **Terminal State Mutation**: User A updates `/claims/closed_claim` (`status: "CLOSED"`) to change `settlementAmount` -> `PERMISSION_DENIED`.
9. **Blanket List Query Scrape**: User A runs `collection('claims')` without `where('ownerId', '==', userA)` -> `PERMISSION_DENIED`.
10. **PII Snooping**: User A reads `/users/userB/private/info` -> `PERMISSION_DENIED`.
11. **Unbounded Array / Resource Exhaustion**: User A submits `preAuthRequiredDocs` with 25 items or 5KB strings -> `PERMISSION_DENIED`.
12. **Orphaned / Cross-Owner Event Injection**: User A creates `/claims/userB_claim/events/ev1` -> `PERMISSION_DENIED`.
