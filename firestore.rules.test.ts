/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for @firebase/rules-unit-testing against firestore.rules.
 */

export const DIRTY_DOZEN_PAYLOADS = [
  {
    name: '1. Unauthenticated Claim Create',
    auth: null,
    path: 'claims/claim_001',
    op: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Identity Spoofing on Create (ownerId != uid)',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/claim_002',
    op: 'create',
    data: { ownerId: 'user_b' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Self-Role Escalation on User Profile Create',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'users/user_a',
    op: 'create',
    data: { uid: 'user_a', displayName: 'Attacker', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Shadow Ghost Field on Claim Create',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/claim_004',
    op: 'create',
    data: { ownerId: 'user_a', ghostAdminOverride: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Path ID Poisoning',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/invalid$id!payload',
    op: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Client Timestamp Forgery',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/claim_006',
    op: 'create',
    data: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. State Shortcutting to CLOSED on Create',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/claim_007',
    op: 'create',
    data: { status: 'CLOSED', currentStage: 8 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Terminal State Mutation by Coordinator',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/closed_claim_008',
    op: 'update',
    data: { settlementAmount: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Unscoped Collection List Query',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims',
    op: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Cross-User PII Read on /users/{uid}/private/info',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'users/user_b/private/info',
    op: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Oversized preAuthRequiredDocs Array (>15 items)',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/claim_011',
    op: 'create',
    data: { preAuthRequiredDocs: Array(20).fill('doc') },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Cross-Owner Event Injection in Subcollection',
    auth: { uid: 'user_a', email: 'a@hospital.org', email_verified: true },
    path: 'claims/user_b_claim/events/ev_012',
    op: 'create',
    data: { claimId: 'user_b_claim', ownerId: 'user_a' },
    expected: 'PERMISSION_DENIED',
  },
];
