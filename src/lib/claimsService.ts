import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  DEFAULT_MASTERS,
  DEFAULT_USER_PERMISSIONS,
  FIELD_LIMITS,
  type ClaimEventType,
  type ClaimRecord,
  type ClaimStatus,
  type DispatchMode,
  type MasterCategory,
  type PortalQueryStatus,
  type QueryStatus,
  type SettlementPaymentEntry,
  type UserAccessStatus,
  type UserClaimPermissions,
  type UserProfile,
  todayISO,
} from '../types/claim';
import { handleFirestoreError, OperationType } from './firestoreError';

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function normalizeUserPermissions(
  raw?: Partial<UserClaimPermissions> | null,
): UserClaimPermissions {
  return {
    canView: raw?.canView !== undefined ? Boolean(raw.canView) : DEFAULT_USER_PERMISSIONS.canView,
    canUpdate:
      raw?.canUpdate !== undefined ? Boolean(raw.canUpdate) : DEFAULT_USER_PERMISSIONS.canUpdate,
    canDelete:
      raw?.canDelete !== undefined ? Boolean(raw.canDelete) : DEFAULT_USER_PERMISSIONS.canDelete,
  };
}

function clampAmount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.round(value * 100) / 100, 100000000);
}

function clampInt(value: number, max = 100): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.floor(value), max);
}

function sanitizeDate(value: string, fallback = ''): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return fallback;
}

function sanitizeDocs(docs: string[]): string[] {
  return docs
    .map((d) => clip(d, FIELD_LIMITS.docName))
    .filter((d) => d.length > 0)
    .slice(0, FIELD_LIMITS.maxDocs);
}

function sanitizeSettlementPayments(entries?: SettlementPaymentEntry[]): SettlementPaymentEntry[] {
  if (!Array.isArray(entries)) return [];
  const result: SettlementPaymentEntry[] = [];
  for (const item of entries.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const utrReference = clip(String(item.utrReference || ''), 100);
    const netAmount = clampAmount(Number(item.netAmount) || 0);
    const tdsAmount = clampAmount(Number(item.tdsAmount) || 0);
    const tdsPercent = Math.max(0, Math.min(20, Math.round((Number(item.tdsPercent) || 0) * 100) / 100));
    const paymentDate = sanitizeDate(String(item.paymentDate || ''), '');
    const notes = clip(String(item.notes || ''), 200);
    if (!utrReference && netAmount <= 0 && tdsAmount <= 0) continue;
    result.push({
      id: clip(String(item.id || ''), 64) || makeId('utr'),
      utrReference,
      paymentDate,
      netAmount,
      tdsPercent,
      tdsAmount,
      notes,
    });
  }
  return result;
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function generateClaimNumber(): string {
  const year = new Date().getFullYear();
  const num = Math.floor(1000 + Math.random() * 9000);
  return `CLM-${year}-${num}`;
}

interface FirestoreClaimDoc {
  ownerId: string;
  claimNumber: string;
  currentStage: number;
  status: ClaimStatus;
  patientId: string;
  patientName: string;
  hospital: string;
  insuranceCompany: string;
  tpaName: string;
  diagnosis: string;
  admissionDate: string;
  preAuth: {
    policyHolderName?: string;
    policyNumber?: string;
    memberId?: string;
    estimatedClaimAmount: number;
    treatmentProcedure: string;
    requiredDocs: string[];
    notes: string;
    queryStatus: QueryStatus;
    queryNotes: string;
    resubmitCount: number;
    approvedAmount: number;
    approvalDate: string;
    approvalRef: string;
  };
  billing: {
    dischargeDate: string;
    finalBillAmount: number;
    pharmacyAmount: number;
    investigationAmount: number;
    ctMriUsgEchoAmount?: number;
    implantAmount: number;
    imagingModalities?: string[];
    dischargeSummaryReady: boolean;
    medicalRecordsReady: boolean;
    notes: string;
  };
  finalApproval: {
    queryStatus: QueryStatus;
    queryNotes: string;
    resubmitCount: number;
    totalBillAmount?: number;
    discount?: number;
    coPay?: number;
    deductibles?: number;
    otherDeductions?: number;
    deductionNotes?: string;
    approvedAmount: number;
    approvalDate: string;
    approvalRef: string;
  };
  dispatch: {
    mode: DispatchMode;
    portalDocRef: string;
    portalUploadDate: string;
    portalQueryStatus: PortalQueryStatus;
    portalResubmitCount: number;
    courierPodNo: string;
    courierDate: string;
    courierName: string;
    notes: string;
  };
  settlement: {
    amount: number;
    tdsPercent?: number;
    tdsAmount?: number;
    paymentDate: string;
    utrReference: string;
    outstandingBalance: number;
    notes: string;
    closedAt: string;
    payments?: SettlementPaymentEntry[];
  };
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export function fromFirestoreClaim(id: string, raw: Record<string, unknown>): ClaimRecord {
  const d = raw as unknown as Partial<FirestoreClaimDoc> & Partial<ClaimRecord>;
  const preAuth = d.preAuth || ({} as Partial<FirestoreClaimDoc['preAuth']>);
  const billing = d.billing || ({} as Partial<FirestoreClaimDoc['billing']>);
  const finalApproval = d.finalApproval || ({} as Partial<FirestoreClaimDoc['finalApproval']>);
  const dispatch = d.dispatch || ({} as Partial<FirestoreClaimDoc['dispatch']>);
  const settlement = d.settlement || ({} as Partial<FirestoreClaimDoc['settlement']>);

  const legacySettlementAmount = settlement.amount ?? d.settlementAmount ?? 0;
  const legacyTdsPercent = settlement.tdsPercent ?? d.tdsPercent ?? 0;
  const legacyTdsAmount = settlement.tdsAmount ?? d.tdsAmount ?? 0;
  const legacyPaymentDate = settlement.paymentDate ?? d.paymentDate ?? '';
  const legacyUtrReference = settlement.utrReference ?? d.utrReference ?? '';

  const rawPayments = Array.isArray(settlement.payments)
    ? settlement.payments
    : Array.isArray(d.settlementPayments)
      ? d.settlementPayments
      : [];
  let parsedPayments = sanitizeSettlementPayments(rawPayments);
  if (
    parsedPayments.length === 0 &&
    (legacySettlementAmount > 0 || legacyTdsAmount > 0 || legacyUtrReference.trim().length > 0)
  ) {
    parsedPayments = [
      {
        id: 'legacy_1',
        utrReference: clip(legacyUtrReference, 100),
        paymentDate: sanitizeDate(legacyPaymentDate, ''),
        netAmount: clampAmount(legacySettlementAmount),
        tdsPercent: Math.max(0, Math.min(20, Math.round((Number(legacyTdsPercent) || 0) * 100) / 100)),
        tdsAmount: clampAmount(legacyTdsAmount),
        notes: '',
      },
    ];
  }

  return {
    id,
    ownerId: d.ownerId || '',
    claimNumber: d.claimNumber || '',
    currentStage: d.currentStage ?? 1,
    status: d.status || 'PATIENT_ENTRY',
    patientId: d.patientId || '',
    patientName: d.patientName || '',
    hospital: d.hospital || '',
    attendingDoctor: d.attendingDoctor || '',
    insuranceCompany: d.insuranceCompany || '',
    tpaName: d.tpaName || '',
    diagnosis: d.diagnosis || '',
    admissionDate: d.admissionDate || '',
    policyHolderName: preAuth.policyHolderName ?? d.policyHolderName ?? '',
    policyNumber: preAuth.policyNumber ?? d.policyNumber ?? '',
    memberId: preAuth.memberId ?? d.memberId ?? '',
    estimatedClaimAmount: preAuth.estimatedClaimAmount ?? d.estimatedClaimAmount ?? 0,
    treatmentProcedure: preAuth.treatmentProcedure ?? d.treatmentProcedure ?? '',
    preAuthRequiredDocs: preAuth.requiredDocs ?? d.preAuthRequiredDocs ?? [],
    preAuthNotes: preAuth.notes ?? d.preAuthNotes ?? '',
    preAuthQueryStatus: preAuth.queryStatus ?? d.preAuthQueryStatus ?? 'NONE',
    preAuthQueryNotes: preAuth.queryNotes ?? d.preAuthQueryNotes ?? '',
    preAuthResubmitCount: preAuth.resubmitCount ?? d.preAuthResubmitCount ?? 0,
    preAuthApprovedAmount: preAuth.approvedAmount ?? d.preAuthApprovedAmount ?? 0,
    preAuthApprovalDate: preAuth.approvalDate ?? d.preAuthApprovalDate ?? '',
    preAuthApprovalRef: preAuth.approvalRef ?? d.preAuthApprovalRef ?? '',
    dischargeDate: billing.dischargeDate ?? d.dischargeDate ?? '',
    finalBillAmount: billing.finalBillAmount ?? d.finalBillAmount ?? 0,
    pharmacyAmount: billing.pharmacyAmount ?? d.pharmacyAmount ?? 0,
    investigationAmount: billing.investigationAmount ?? d.investigationAmount ?? 0,
    ctMriUsgEchoAmount: billing.ctMriUsgEchoAmount ?? d.ctMriUsgEchoAmount ?? 0,
    implantAmount: billing.implantAmount ?? d.implantAmount ?? 0,
    imagingModalities: billing.imagingModalities ?? d.imagingModalities ?? [],
    dischargeSummaryReady: billing.dischargeSummaryReady ?? d.dischargeSummaryReady ?? false,
    medicalRecordsReady: billing.medicalRecordsReady ?? d.medicalRecordsReady ?? false,
    billingNotes: billing.notes ?? d.billingNotes ?? '',
    finalQueryStatus: finalApproval.queryStatus ?? d.finalQueryStatus ?? 'NONE',
    finalQueryNotes: finalApproval.queryNotes ?? d.finalQueryNotes ?? '',
    finalResubmitCount: finalApproval.resubmitCount ?? d.finalResubmitCount ?? 0,
    finalTotalBillAmount:
      (finalApproval.totalBillAmount ?? d.finalTotalBillAmount ?? 0) > 0
        ? (finalApproval.totalBillAmount ?? d.finalTotalBillAmount ?? 0)
        : (billing.finalBillAmount ?? d.finalBillAmount ?? 0),
    finalDiscount: finalApproval.discount ?? d.finalDiscount ?? 0,
    finalCoPay: finalApproval.coPay ?? d.finalCoPay ?? 0,
    finalDeductibles: finalApproval.deductibles ?? d.finalDeductibles ?? 0,
    finalOtherDeductions: finalApproval.otherDeductions ?? d.finalOtherDeductions ?? 0,
    finalDeductionNotes: finalApproval.deductionNotes ?? d.finalDeductionNotes ?? '',
    finalApprovedAmount: finalApproval.approvedAmount ?? d.finalApprovedAmount ?? 0,
    finalApprovalDate: finalApproval.approvalDate ?? d.finalApprovalDate ?? '',
    finalApprovalRef: finalApproval.approvalRef ?? d.finalApprovalRef ?? '',
    dispatchMode: dispatch.mode ?? d.dispatchMode ?? 'NONE',
    portalDocRef: dispatch.portalDocRef ?? d.portalDocRef ?? '',
    portalUploadDate: dispatch.portalUploadDate ?? d.portalUploadDate ?? '',
    portalQueryStatus: dispatch.portalQueryStatus ?? d.portalQueryStatus ?? 'NONE',
    portalResubmitCount: dispatch.portalResubmitCount ?? d.portalResubmitCount ?? 0,
    courierPodNo: dispatch.courierPodNo ?? d.courierPodNo ?? '',
    courierDate: dispatch.courierDate ?? d.courierDate ?? '',
    courierName: dispatch.courierName ?? d.courierName ?? '',
    dispatchNotes: dispatch.notes ?? d.dispatchNotes ?? '',
    settlementAmount: legacySettlementAmount,
    tdsPercent: legacyTdsPercent,
    tdsAmount: legacyTdsAmount,
    paymentDate: legacyPaymentDate,
    utrReference: legacyUtrReference,
    outstandingBalance: settlement.outstandingBalance ?? d.outstandingBalance ?? 0,
    settlementNotes: settlement.notes ?? d.settlementNotes ?? '',
    closedAt: settlement.closedAt ?? d.closedAt ?? '',
    settlementPayments: parsedPayments,
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  const normalizedEmail = clip((user.email || '').toLowerCase(), 200);

  let matchedAssignment: {
    id: string;
    assignedHospital: string;
    permissions?: UserClaimPermissions;
  } | null = null;
  if (normalizedEmail) {
    try {
      const asgSnap = await getDocs(
        query(
          collection(db, 'userAssignments'),
          where('email', '==', normalizedEmail),
          limit(1),
        ),
      );
      if (!asgSnap.empty) {
        const asgDoc = asgSnap.docs[0];
        const asgData = asgDoc.data() as {
          assignedHospital?: string;
          permissions?: Partial<UserClaimPermissions>;
        };
        matchedAssignment = {
          id: asgDoc.id,
          assignedHospital: clip(asgData.assignedHospital || '', 160),
          permissions: asgData.permissions
            ? normalizeUserPermissions(asgData.permissions)
            : undefined,
        };
      }
    } catch {
      // Ignore if pre-assignment lookup is unavailable
    }
  }

  const isRootAdmin = normalizedEmail === 'tousheef@gmail.com';

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as Partial<UserProfile>;
      let assignedHospital = data.assignedHospital || '';
      if (!assignedHospital && matchedAssignment?.assignedHospital) {
        await updateDoc(userRef, {
          assignedHospital: matchedAssignment.assignedHospital,
          assignmentId: matchedAssignment.id,
          updatedAt: serverTimestamp(),
        });
        assignedHospital = matchedAssignment.assignedHospital;
      }
      const accessStatus: UserAccessStatus = isRootAdmin
        ? 'APPROVED'
        : data.accessStatus === 'APPROVED' || data.accessStatus === 'REJECTED' || data.accessStatus === 'PENDING'
          ? data.accessStatus
          : 'APPROVED';

      if (!isRootAdmin && !data.accessStatus) {
        await updateDoc(userRef, {
          accessStatus: 'APPROVED',
          updatedAt: serverTimestamp(),
        });
      }

      return {
        uid: data.uid || user.uid,
        displayName: data.displayName || user.displayName || 'TPA Coordinator',
        role: isRootAdmin ? 'admin' : data.role === 'admin' ? 'admin' : 'coordinator',
        accessStatus,
        assignedHospital,
        permissions: isRootAdmin
          ? { canView: true, canUpdate: true, canDelete: true }
          : normalizeUserPermissions(data.permissions),
        email: normalizedEmail,
      };
    }

    const displayName = clip(user.displayName || user.email?.split('@')[0] || 'TPA Coordinator', 120);
    const email = normalizedEmail || `${user.uid}@local.invalid`;
    const assignedHospital = matchedAssignment?.assignedHospital || '';
    const role: 'coordinator' | 'admin' = isRootAdmin ? 'admin' : 'coordinator';
    const accessStatus: UserAccessStatus = 'APPROVED';
    const permissions: UserClaimPermissions = isRootAdmin
      ? { canView: true, canUpdate: true, canDelete: true }
      : matchedAssignment?.permissions || { ...DEFAULT_USER_PERMISSIONS };

    const batch = writeBatch(db);
    batch.set(userRef, {
      uid: user.uid,
      displayName,
      role,
      accessStatus,
      assignedHospital,
      assignmentId: matchedAssignment?.id || '',
      permissions,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(privateRef, {
      uid: user.uid,
      email,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      uid: user.uid,
      displayName,
      role,
      accessStatus,
      assignedHospital,
      permissions,
      email,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export interface NewClaimInput {
  claimNumber?: string;
  patientId: string;
  patientName: string;
  hospital: string;
  attendingDoctor?: string;
  insuranceCompany: string;
  tpaName: string;
  diagnosis: string;
  admissionDate: string;
  policyHolderName?: string;
  policyNumber?: string;
  memberId?: string;
  estimatedClaimAmount?: number;
  treatmentProcedure?: string;
  preAuthRequiredDocs?: string[];
  preAuthNotes?: string;
  startAtPreAuth?: boolean;
}

export async function createClaim(ownerId: string, input: NewClaimInput): Promise<string> {
  const claimId = makeId('clm');
  const rawNumber = (input.claimNumber || generateClaimNumber()).replace(/[^a-zA-Z0-9_-]/g, '');
  const claimNumber = rawNumber.length >= 3 ? rawNumber.slice(0, 64) : generateClaimNumber();
  const startAtPreAuth = Boolean(input.startAtPreAuth);
  const currentStage = startAtPreAuth ? 2 : 1;
  const status: ClaimStatus = startAtPreAuth ? 'PRE_AUTH_PENDING' : 'PATIENT_ENTRY';

  const estimatedClaimAmount = clampAmount(input.estimatedClaimAmount ?? 0);

  const claimPayload = {
    ownerId,
    claimNumber,
    currentStage,
    status,
    patientId: clip(input.patientId, FIELD_LIMITS.patientId),
    patientName: clip(input.patientName, FIELD_LIMITS.patientName),
    hospital: clip(input.hospital, FIELD_LIMITS.hospital),
    attendingDoctor: clip(input.attendingDoctor || '', FIELD_LIMITS.patientName),
    insuranceCompany: clip(input.insuranceCompany, FIELD_LIMITS.insuranceCompany),
    tpaName: clip(input.tpaName, FIELD_LIMITS.tpaName),
    diagnosis: clip(input.diagnosis, FIELD_LIMITS.diagnosis),
    admissionDate: sanitizeDate(input.admissionDate, todayISO()),
    preAuth: {
      policyHolderName: clip(input.policyHolderName || '', FIELD_LIMITS.policyHolderName),
      policyNumber: clip(input.policyNumber || '', FIELD_LIMITS.policyNumber),
      memberId: clip(input.memberId || '', FIELD_LIMITS.memberId),
      estimatedClaimAmount,
      treatmentProcedure: clip(input.treatmentProcedure || '', FIELD_LIMITS.treatmentProcedure),
      requiredDocs: sanitizeDocs(input.preAuthRequiredDocs || []),
      notes: clip(input.preAuthNotes || '', FIELD_LIMITS.notes),
      queryStatus: 'NONE' as QueryStatus,
      queryNotes: '',
      resubmitCount: 0,
      approvedAmount: 0,
      approvalDate: '',
      approvalRef: '',
    },
    billing: {
      dischargeDate: '',
      finalBillAmount: 0,
      pharmacyAmount: 0,
      investigationAmount: 0,
      ctMriUsgEchoAmount: 0,
      implantAmount: 0,
      imagingModalities: [],
      dischargeSummaryReady: false,
      medicalRecordsReady: false,
      notes: '',
    },
    finalApproval: {
      queryStatus: 'NONE' as QueryStatus,
      queryNotes: '',
      resubmitCount: 0,
      totalBillAmount: 0,
      discount: 0,
      coPay: 0,
      deductibles: 0,
      otherDeductions: 0,
      deductionNotes: '',
      approvedAmount: 0,
      approvalDate: '',
      approvalRef: '',
    },
    dispatch: {
      mode: 'NONE' as DispatchMode,
      portalDocRef: '',
      portalUploadDate: '',
      portalQueryStatus: 'NONE' as PortalQueryStatus,
      portalResubmitCount: 0,
      courierPodNo: '',
      courierDate: '',
      courierName: '',
      notes: '',
    },
    settlement: {
      amount: 0,
      tdsPercent: 0,
      tdsAmount: 0,
      paymentDate: '',
      utrReference: '',
      outstandingBalance: 0,
      notes: '',
      closedAt: '',
      payments: [],
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const claimRef = doc(db, 'claims', claimId);
  const eventId = makeId('evt');
  const eventRef = doc(db, 'claims', claimId, 'events', eventId);

  try {
    await setDoc(claimRef, claimPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `claims/${claimId}`);
  }

  try {
    await setDoc(eventRef, {
      claimId,
      ownerId,
      stage: currentStage,
      eventType: startAtPreAuth ? 'PRE_AUTH_SUBMITTED' : 'CLAIM_CREATED',
      summary: clip(
        startAtPreAuth
          ? `Patient ${claimPayload.patientName} (${claimPayload.patientId}) registered and Pre-Auth submitted to ${claimPayload.tpaName}.`
          : `Patient & Claim Entry logged for ${claimPayload.patientName} (${claimPayload.patientId}) at ${claimPayload.hospital}.`,
        FIELD_LIMITS.summary,
      ),
      referenceNo: claimNumber,
      amount: estimatedClaimAmount,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `claims/${claimId}/events/${eventId}`);
  }

  return claimId;
}

async function commitStageUpdate(
  claimId: string,
  ownerId: string,
  fields: Record<string, unknown>,
  event: {
    stage: number;
    eventType: ClaimEventType;
    summary: string;
    referenceNo?: string;
    amount?: number;
  },
) {
  try {
    const batch = writeBatch(db);
    const claimRef = doc(db, 'claims', claimId);
    const eventId = makeId('evt');
    const eventRef = doc(db, 'claims', claimId, 'events', eventId);

    batch.update(claimRef, {
      ...fields,
      updatedAt: serverTimestamp(),
    });

    batch.set(eventRef, {
      claimId,
      ownerId,
      stage: event.stage,
      eventType: event.eventType,
      summary: clip(event.summary, FIELD_LIMITS.summary),
      referenceNo: clip(event.referenceNo || '', 120),
      amount: clampAmount(event.amount ?? 0),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `claims/${claimId}`);
  }
}

async function getClaimSubMap<K extends 'preAuth' | 'billing' | 'finalApproval' | 'dispatch' | 'settlement'>(
  claimId: string,
  key: K,
): Promise<FirestoreClaimDoc[K]> {
  const snap = await getDoc(doc(db, 'claims', claimId));
  const parsed = fromFirestoreClaim(claimId, (snap.data() || {}) as Record<string, unknown>);
  if (key === 'preAuth') {
    return {
      policyHolderName: parsed.policyHolderName,
      policyNumber: parsed.policyNumber,
      memberId: parsed.memberId,
      estimatedClaimAmount: parsed.estimatedClaimAmount,
      treatmentProcedure: parsed.treatmentProcedure,
      requiredDocs: parsed.preAuthRequiredDocs,
      notes: parsed.preAuthNotes,
      queryStatus: parsed.preAuthQueryStatus,
      queryNotes: parsed.preAuthQueryNotes,
      resubmitCount: parsed.preAuthResubmitCount,
      approvedAmount: parsed.preAuthApprovedAmount,
      approvalDate: parsed.preAuthApprovalDate,
      approvalRef: parsed.preAuthApprovalRef,
    } as FirestoreClaimDoc[K];
  }
  if (key === 'billing') {
    return {
      dischargeDate: parsed.dischargeDate,
      finalBillAmount: parsed.finalBillAmount,
      pharmacyAmount: parsed.pharmacyAmount,
      investigationAmount: parsed.investigationAmount,
      ctMriUsgEchoAmount: parsed.ctMriUsgEchoAmount,
      implantAmount: parsed.implantAmount,
      imagingModalities: parsed.imagingModalities,
      dischargeSummaryReady: parsed.dischargeSummaryReady,
      medicalRecordsReady: parsed.medicalRecordsReady,
      notes: parsed.billingNotes,
    } as FirestoreClaimDoc[K];
  }
  if (key === 'finalApproval') {
    return {
      queryStatus: parsed.finalQueryStatus,
      queryNotes: parsed.finalQueryNotes,
      resubmitCount: parsed.finalResubmitCount,
      totalBillAmount: parsed.finalTotalBillAmount,
      discount: parsed.finalDiscount,
      coPay: parsed.finalCoPay,
      deductibles: parsed.finalDeductibles,
      otherDeductions: parsed.finalOtherDeductions,
      deductionNotes: parsed.finalDeductionNotes,
      approvedAmount: parsed.finalApprovedAmount,
      approvalDate: parsed.finalApprovalDate,
      approvalRef: parsed.finalApprovalRef,
    } as FirestoreClaimDoc[K];
  }
  if (key === 'dispatch') {
    return {
      mode: parsed.dispatchMode,
      portalDocRef: parsed.portalDocRef,
      portalUploadDate: parsed.portalUploadDate,
      portalQueryStatus: parsed.portalQueryStatus,
      portalResubmitCount: parsed.portalResubmitCount,
      courierPodNo: parsed.courierPodNo,
      courierDate: parsed.courierDate,
      courierName: parsed.courierName,
      notes: parsed.dispatchNotes,
    } as FirestoreClaimDoc[K];
  }
  return {
    amount: parsed.settlementAmount,
    tdsPercent: parsed.tdsPercent,
    tdsAmount: parsed.tdsAmount,
    paymentDate: parsed.paymentDate,
    utrReference: parsed.utrReference,
    outstandingBalance: parsed.outstandingBalance,
    notes: parsed.settlementNotes,
    closedAt: parsed.closedAt,
    payments: parsed.settlementPayments,
  } as FirestoreClaimDoc[K];
}

export async function updatePatientEntry(
  claimId: string,
  ownerId: string,
  data: {
    patientId: string;
    patientName: string;
    hospital: string;
    insuranceCompany: string;
    tpaName: string;
    diagnosis: string;
    admissionDate: string;
  },
) {
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      patientId: clip(data.patientId, FIELD_LIMITS.patientId),
      patientName: clip(data.patientName, FIELD_LIMITS.patientName),
      hospital: clip(data.hospital, FIELD_LIMITS.hospital),
      insuranceCompany: clip(data.insuranceCompany, FIELD_LIMITS.insuranceCompany),
      tpaName: clip(data.tpaName, FIELD_LIMITS.tpaName),
      diagnosis: clip(data.diagnosis, FIELD_LIMITS.diagnosis),
      admissionDate: sanitizeDate(data.admissionDate, todayISO()),
    },
    {
      stage: 1,
      eventType: 'NOTE_ADDED',
      summary: `Updated Patient & Claim Entry details for ${clip(data.patientName, 80)}.`,
      referenceNo: clip(data.patientId, 64),
    },
  );
}

export async function savePreAuthEntry(
  claimId: string,
  ownerId: string,
  data: {
    policyHolderName?: string;
    policyNumber?: string;
    memberId?: string;
    estimatedClaimAmount: number;
    treatmentProcedure: string;
    preAuthRequiredDocs: string[];
    preAuthNotes: string;
    advanceToReview: boolean;
  },
) {
  const prev = await getClaimSubMap(claimId, 'preAuth');
  const nextStage = data.advanceToReview ? 3 : 2;
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: 'PRE_AUTH_PENDING',
      preAuth: {
        ...prev,
        policyHolderName: clip(data.policyHolderName ?? prev.policyHolderName ?? '', FIELD_LIMITS.policyHolderName),
        policyNumber: clip(data.policyNumber ?? prev.policyNumber ?? '', FIELD_LIMITS.policyNumber),
        memberId: clip(data.memberId ?? prev.memberId ?? '', FIELD_LIMITS.memberId),
        estimatedClaimAmount: clampAmount(data.estimatedClaimAmount),
        treatmentProcedure: clip(data.treatmentProcedure, FIELD_LIMITS.treatmentProcedure),
        requiredDocs: sanitizeDocs(data.preAuthRequiredDocs),
        notes: clip(data.preAuthNotes, FIELD_LIMITS.notes),
      },
    },
    {
      stage: nextStage,
      eventType: 'PRE_AUTH_SUBMITTED',
      summary: data.advanceToReview
        ? `Pre-Auth submitted to TPA (${clip(data.treatmentProcedure, 120)}) and moved to Pre-Auth Review.`
        : `Pre-Auth Entry draft saved (${clip(data.treatmentProcedure, 120)}).`,
      amount: data.estimatedClaimAmount,
    },
  );
}

export async function savePreAuthQueryAction(
  claimId: string,
  ownerId: string,
  data: {
    action: 'RAISE_QUERY' | 'RESUBMIT';
    queryNotes: string;
    currentResubmitCount: number;
    referenceNo?: string;
  },
) {
  const prev = await getClaimSubMap(claimId, 'preAuth');
  const isResubmit = data.action === 'RESUBMIT';
  const nextCount = isResubmit ? clampInt(data.currentResubmitCount + 1) : clampInt(data.currentResubmitCount);
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: 3,
      status: isResubmit ? 'PRE_AUTH_PENDING' : 'PRE_AUTH_QUERY',
      preAuth: {
        ...prev,
        queryStatus: isResubmit ? 'RESUBMITTED' : 'QUERY_RAISED',
        queryNotes: clip(data.queryNotes, FIELD_LIMITS.notes),
        resubmitCount: nextCount,
      },
    },
    {
      stage: 3,
      eventType: isResubmit ? 'PRE_AUTH_RESUBMITTED' : 'PRE_AUTH_QUERY_RAISED',
      summary: isResubmit
        ? `Pre-Auth query response & docs resubmitted to TPA (Cycle #${nextCount}): ${clip(data.queryNotes, 220)}`
        : `TPA raised Pre-Auth query: ${clip(data.queryNotes, 260)}`,
      referenceNo: data.referenceNo || '',
    },
  );
}

export async function approvePreAuth(
  claimId: string,
  ownerId: string,
  data: {
    approvedAmount: number;
    approvalDate: string;
    approvalRef: string;
    advanceToDischarge: boolean;
  },
) {
  const prev = await getClaimSubMap(claimId, 'preAuth');
  const nextStage = data.advanceToDischarge ? 4 : 3;
  const nextStatus: ClaimStatus = data.advanceToDischarge ? 'DISCHARGE_BILLING' : 'PRE_AUTH_APPROVED';
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: nextStatus,
      preAuth: {
        ...prev,
        queryStatus: 'APPROVED',
        approvedAmount: clampAmount(data.approvedAmount),
        approvalDate: sanitizeDate(data.approvalDate, todayISO()),
        approvalRef: clip(data.approvalRef, FIELD_LIMITS.refNo),
      },
    },
    {
      stage: 3,
      eventType: 'PRE_AUTH_APPROVED',
      summary: `Pre-Auth approved by TPA for ₹${clampAmount(data.approvedAmount).toLocaleString('en-IN')}.`,
      referenceNo: data.approvalRef,
      amount: data.approvedAmount,
    },
  );
}

export async function updatePreAuthDecision(
  claimId: string,
  ownerId: string,
  decision: 'CASHLESS_WITHDRAWN' | 'DENIED',
  notes: string,
) {
  const prev = await getClaimSubMap(claimId, 'preAuth');
  const label = decision === 'CASHLESS_WITHDRAWN' ? 'Cashless Withdrawn' : 'Pre-Auth Denied';
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: 3,
      status: decision,
      preAuth: {
        ...prev,
        queryStatus: decision,
        queryNotes: clip(notes, FIELD_LIMITS.notes),
      },
    },
    {
      stage: 3,
      eventType: 'NOTE_ADDED',
      summary: `Pre-Auth status updated to ${label}: ${clip(notes, 200)}`,
      referenceNo: '',
    },
  );
}

export async function markClaimWithdrawn(
  claimId: string,
  ownerId: string,
  stage: number,
  notes: string,
) {
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: stage,
      status: 'CASHLESS_WITHDRAWN',
    },
    {
      stage,
      eventType: 'NOTE_ADDED',
      summary: `Claim marked as Cashless Withdrawn at Stage ${stage}: ${clip(notes, 200)}`,
      referenceNo: '',
    },
  );
}

export async function saveDischargeBilling(
  claimId: string,
  ownerId: string,
  data: {
    dischargeDate: string;
    finalBillAmount: number;
    pharmacyAmount: number;
    investigationAmount: number;
    ctMriUsgEchoAmount?: number;
    implantAmount: number;
    imagingModalities?: string[];
    dischargeSummaryReady: boolean;
    medicalRecordsReady: boolean;
    billingNotes: string;
    advanceToFinalReview: boolean;
  },
) {
  const nextStage = data.advanceToFinalReview ? 5 : 4;
  const nextStatus: ClaimStatus = data.advanceToFinalReview ? 'FINAL_APPROVAL_PENDING' : 'DISCHARGE_BILLING';
  const modalities = (data.imagingModalities || [])
    .map((m) => clip(m, 32))
    .filter((m) => m.length > 0)
    .slice(0, 6);

  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: nextStatus,
      billing: {
        dischargeDate: sanitizeDate(data.dischargeDate, todayISO()),
        finalBillAmount: clampAmount(data.finalBillAmount),
        pharmacyAmount: clampAmount(data.pharmacyAmount),
        investigationAmount: clampAmount(data.investigationAmount),
        ctMriUsgEchoAmount: clampAmount(data.ctMriUsgEchoAmount ?? 0),
        implantAmount: clampAmount(data.implantAmount),
        imagingModalities: modalities,
        dischargeSummaryReady: Boolean(data.dischargeSummaryReady),
        medicalRecordsReady: Boolean(data.medicalRecordsReady),
        notes: clip(data.billingNotes, FIELD_LIMITS.notes),
      },
    },
    {
      stage: 4,
      eventType: 'DISCHARGE_BILLED',
      summary: data.advanceToFinalReview
        ? `Discharge & Final Bill (₹${clampAmount(data.finalBillAmount).toLocaleString('en-IN')}) compiled and sent for Final Approval.`
        : `Discharge & Billing breakdown saved (Final Bill: ₹${clampAmount(data.finalBillAmount).toLocaleString('en-IN')}).`,
      amount: data.finalBillAmount,
    },
  );
}

export async function saveFinalQueryAction(
  claimId: string,
  ownerId: string,
  data: {
    action: 'RAISE_QUERY' | 'RESUBMIT';
    queryNotes: string;
    currentResubmitCount: number;
    referenceNo?: string;
  },
) {
  const prev = await getClaimSubMap(claimId, 'finalApproval');
  const isResubmit = data.action === 'RESUBMIT';
  const nextCount = isResubmit ? clampInt(data.currentResubmitCount + 1) : clampInt(data.currentResubmitCount);
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: 5,
      status: isResubmit ? 'FINAL_APPROVAL_PENDING' : 'FINAL_APPROVAL_QUERY',
      finalApproval: {
        ...prev,
        queryStatus: isResubmit ? 'RESUBMITTED' : 'QUERY_RAISED',
        queryNotes: clip(data.queryNotes, FIELD_LIMITS.notes),
        resubmitCount: nextCount,
      },
    },
    {
      stage: 5,
      eventType: isResubmit ? 'FINAL_RESUBMITTED' : 'FINAL_QUERY_RAISED',
      summary: isResubmit
        ? `Final approval query response resubmitted to TPA (Cycle #${nextCount}): ${clip(data.queryNotes, 220)}`
        : `TPA raised Final Approval query: ${clip(data.queryNotes, 260)}`,
      referenceNo: data.referenceNo || '',
    },
  );
}

export async function approveFinalClaim(
  claimId: string,
  ownerId: string,
  data: {
    totalBillAmount?: number;
    discount?: number;
    coPay?: number;
    deductibles?: number;
    otherDeductions?: number;
    deductionNotes?: string;
    approvedAmount: number;
    approvalDate: string;
    approvalRef: string;
    advanceToDispatch: boolean;
  },
) {
  const prev = await getClaimSubMap(claimId, 'finalApproval');
  const nextStage = data.advanceToDispatch ? 6 : 5;
  const totalBillAmount = clampAmount(data.totalBillAmount ?? prev.totalBillAmount ?? 0);
  const discount = clampAmount(data.discount ?? prev.discount ?? 0);
  const coPay = clampAmount(data.coPay ?? prev.coPay ?? 0);
  const deductibles = clampAmount(data.deductibles ?? prev.deductibles ?? 0);
  const otherDeductions = clampAmount(data.otherDeductions ?? prev.otherDeductions ?? 0);
  const deductionNotes = clip(data.deductionNotes ?? prev.deductionNotes ?? '', FIELD_LIMITS.notes);
  const totalDeductions = discount + coPay + deductibles + otherDeductions;

  const bifurcationParts = [
    discount > 0 ? `Discount: ₹${discount.toLocaleString('en-IN')}` : '',
    coPay > 0 ? `Co-Pay: ₹${coPay.toLocaleString('en-IN')}` : '',
    deductibles > 0 ? `Deductibles: ₹${deductibles.toLocaleString('en-IN')}` : '',
    otherDeductions > 0 ? `Other: ₹${otherDeductions.toLocaleString('en-IN')}` : '',
  ].filter(Boolean);

  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: 'FINAL_APPROVAL_APPROVED',
      finalApproval: {
        ...prev,
        queryStatus: 'APPROVED',
        totalBillAmount,
        discount,
        coPay,
        deductibles,
        otherDeductions,
        deductionNotes,
        approvedAmount: clampAmount(data.approvedAmount),
        approvalDate: sanitizeDate(data.approvalDate, todayISO()),
        approvalRef: clip(data.approvalRef, FIELD_LIMITS.refNo),
      },
    },
    {
      stage: 5,
      eventType: 'FINAL_APPROVED',
      summary:
        totalDeductions > 0
          ? `Final Approval sanctioned by TPA for ₹${clampAmount(data.approvedAmount).toLocaleString('en-IN')} against Bill ₹${totalBillAmount.toLocaleString('en-IN')} (Deductions ₹${totalDeductions.toLocaleString('en-IN')}: ${bifurcationParts.join(', ')}).`
          : `Final Approval sanctioned by TPA for ₹${clampAmount(data.approvedAmount).toLocaleString('en-IN')}.`,
      referenceNo: data.approvalRef,
      amount: data.approvedAmount,
    },
  );
}

export async function savePortalDispatch(
  claimId: string,
  ownerId: string,
  data: {
    portalDocRef: string;
    portalUploadDate: string;
    portalQueryStatus: PortalQueryStatus;
    currentResubmitCount: number;
    isResubmit: boolean;
    dispatchNotes: string;
    advanceToSettlement: boolean;
  },
) {
  const prev = await getClaimSubMap(claimId, 'dispatch');
  const nextStage = data.advanceToSettlement ? 7 : 6;
  const nextStatus: ClaimStatus = data.advanceToSettlement ? 'SETTLEMENT_PENDING' : 'DOCS_DISPATCHED_PORTAL';
  const nextCount = data.isResubmit ? clampInt(data.currentResubmitCount + 1) : clampInt(data.currentResubmitCount);
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: nextStatus,
      dispatch: {
        ...prev,
        mode: 'PORTAL',
        portalDocRef: clip(data.portalDocRef, FIELD_LIMITS.portalDocRef),
        portalUploadDate: sanitizeDate(data.portalUploadDate, todayISO()),
        portalQueryStatus: data.portalQueryStatus,
        portalResubmitCount: nextCount,
        notes: clip(data.dispatchNotes, FIELD_LIMITS.notes),
      },
    },
    {
      stage: 6,
      eventType: data.isResubmit ? 'PORTAL_RESUBMITTED' : 'DOCS_SENT_PORTAL',
      summary: data.isResubmit
        ? `Portal documents resubmitted to TPA (Cycle #${nextCount}). Ref: ${clip(data.portalDocRef, 60)}`
        : `Final documents uploaded via TPA Portal. Ref: ${clip(data.portalDocRef, 60)}`,
      referenceNo: data.portalDocRef,
    },
  );
}

export async function saveCourierDispatch(
  claimId: string,
  ownerId: string,
  data: {
    courierPodNo: string;
    courierDate: string;
    courierName: string;
    dispatchNotes: string;
    advanceToSettlement: boolean;
  },
) {
  const prev = await getClaimSubMap(claimId, 'dispatch');
  const nextStage = data.advanceToSettlement ? 7 : 6;
  const nextStatus: ClaimStatus = data.advanceToSettlement ? 'SETTLEMENT_PENDING' : 'DOCS_DISPATCHED_COURIER';
  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: nextStatus,
      dispatch: {
        ...prev,
        mode: 'COURIER',
        courierPodNo: clip(data.courierPodNo, FIELD_LIMITS.refNo),
        courierDate: sanitizeDate(data.courierDate, todayISO()),
        courierName: clip(data.courierName, FIELD_LIMITS.courierName),
        notes: clip(data.dispatchNotes, FIELD_LIMITS.notes),
      },
    },
    {
      stage: 6,
      eventType: 'DOCS_SENT_COURIER',
      summary: `Physical documents dispatched via ${clip(data.courierName, 60)} (POD: ${clip(data.courierPodNo, 60)}).`,
      referenceNo: data.courierPodNo,
    },
  );
}

export async function saveSettlement(
  claimId: string,
  ownerId: string,
  data: {
    settlementAmount: number;
    tdsPercent?: number;
    tdsAmount?: number;
    paymentDate: string;
    utrReference: string;
    outstandingBalance: number;
    settlementNotes: string;
    closeClaim: boolean;
    payments?: SettlementPaymentEntry[];
  },
) {
  const nextStage = data.closeClaim ? 8 : 7;
  const nextStatus: ClaimStatus = data.closeClaim ? 'CLOSED' : 'SETTLEMENT_PENDING';
  const closedAt = data.closeClaim ? new Date().toISOString() : '';

  const fallbackSingleNet = clampAmount(data.settlementAmount);
  const fallbackSingleTds = clampAmount(data.tdsAmount ?? 0);
  const fallbackSinglePct = Math.max(0, Math.min(20, Math.round((Number(data.tdsPercent) || 0) * 100) / 100));
  const fallbackSingleUtr = clip(data.utrReference || '', 100);

  const paymentsList: SettlementPaymentEntry[] =
    data.payments !== undefined
      ? sanitizeSettlementPayments(data.payments)
      : fallbackSingleNet > 0 || fallbackSingleTds > 0 || fallbackSingleUtr.length > 0
        ? sanitizeSettlementPayments([
            {
              id: makeId('utr'),
              utrReference: fallbackSingleUtr,
              paymentDate: sanitizeDate(data.paymentDate, todayISO()),
              netAmount: fallbackSingleNet,
              tdsPercent: fallbackSinglePct,
              tdsAmount: fallbackSingleTds,
              notes: '',
            },
          ])
        : [];

  const totalNet =
    paymentsList.length > 0
      ? clampAmount(paymentsList.reduce((sum, p) => sum + p.netAmount, 0))
      : fallbackSingleNet;
  const totalTds =
    paymentsList.length > 0
      ? clampAmount(paymentsList.reduce((sum, p) => sum + p.tdsAmount, 0))
      : fallbackSingleTds;
  const totalGross = totalNet + totalTds;
  const effectiveTdsPercent =
    paymentsList.length > 0
      ? totalGross > 0
        ? Math.min(20, Math.round((totalTds / totalGross) * 10000) / 100)
        : 0
      : fallbackSinglePct;
  const latestPaymentDate =
    paymentsList.length > 0
      ? paymentsList
          .map((p) => p.paymentDate)
          .filter(Boolean)
          .sort()
          .pop() || sanitizeDate(data.paymentDate, todayISO())
      : sanitizeDate(data.paymentDate, '');
  const joinedUtrs =
    paymentsList.length > 0
      ? clip(
          paymentsList
            .map((p) => p.utrReference)
            .filter(Boolean)
            .join(', '),
          FIELD_LIMITS.utrReference,
        )
      : clip(data.utrReference, FIELD_LIMITS.utrReference);

  const snap = await getDoc(doc(db, 'claims', claimId));
  if (snap.exists()) {
    const parsed = fromFirestoreClaim(claimId, snap.data() as Record<string, unknown>);
    if (
      parsed.finalBillAmount > 0 &&
      (totalNet > parsed.finalBillAmount || totalNet + totalTds > parsed.finalBillAmount)
    ) {
      throw new Error(
        `Total settlement amount (Net + TDS: ₹${(totalNet + totalTds).toLocaleString('en-IN')}) cannot exceed Final Bill Amount (₹${parsed.finalBillAmount.toLocaleString('en-IN')}).`,
      );
    }
  }

  const utrSummaryLabel =
    paymentsList.length > 1
      ? `${paymentsList.length} UTRs (${clip(joinedUtrs, 60)})`
      : clip(joinedUtrs || 'Pending', 60);

  await commitStageUpdate(
    claimId,
    ownerId,
    {
      currentStage: nextStage,
      status: nextStatus,
      settlement: {
        amount: totalNet,
        tdsPercent: effectiveTdsPercent,
        tdsAmount: totalTds,
        paymentDate: latestPaymentDate,
        utrReference: joinedUtrs,
        outstandingBalance: Math.max(-100000000, Math.min(100000000, Math.round(data.outstandingBalance * 100) / 100)),
        notes: clip(data.settlementNotes, FIELD_LIMITS.notes),
        closedAt,
        payments: paymentsList,
      },
    },
    {
      stage: nextStage,
      eventType: data.closeClaim ? 'CLAIM_CLOSED' : 'SETTLEMENT_RECORDED',
      summary: data.closeClaim
        ? `Claim Settled & Closed (${utrSummaryLabel}). Total Net Received: ₹${totalNet.toLocaleString('en-IN')} | Total TDS (${effectiveTdsPercent}%): ₹${totalTds.toLocaleString('en-IN')}`
        : `Settlement payment recorded (${utrSummaryLabel} · Net: ₹${totalNet.toLocaleString('en-IN')}, TDS ${effectiveTdsPercent}%: ₹${totalTds.toLocaleString('en-IN')}). Outstanding: ₹${Math.round(data.outstandingBalance).toLocaleString('en-IN')}`,
      referenceNo: joinedUtrs,
      amount: totalNet,
    },
  );
}

export async function addClaimNote(
  claimId: string,
  ownerId: string,
  stage: number,
  summary: string,
  referenceNo = '',
) {
  try {
    const batch = writeBatch(db);
    const eventId = makeId('evt');
    const eventRef = doc(db, 'claims', claimId, 'events', eventId);
    batch.set(eventRef, {
      claimId,
      ownerId,
      stage: Math.max(1, Math.min(8, Math.floor(stage))),
      eventType: 'NOTE_ADDED',
      summary: clip(summary, FIELD_LIMITS.summary),
      referenceNo: clip(referenceNo, 120),
      amount: 0,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `claims/${claimId}/events`);
  }
}

export async function deleteClaim(claimId: string) {
  try {
    await deleteDoc(doc(db, 'claims', claimId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `claims/${claimId}`);
  }
}

export async function createClaimDocumentRecord(
  claimId: string,
  ownerId: string,
  data: {
    stage: number;
    docCategory: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    notes?: string;
  },
): Promise<string> {
  const docId = makeId('doc');
  try {
    await setDoc(doc(db, 'claims', claimId, 'documents', docId), {
      claimId,
      ownerId,
      stage: Math.max(1, Math.min(8, Math.floor(data.stage))),
      docCategory: clip(data.docCategory || 'Other Supporting Document', 120),
      fileName: clip(data.fileName, 200),
      mimeType: clip(data.mimeType || 'application/octet-stream', 120),
      fileSize: Math.max(0, Math.min(52428800, Math.floor(data.fileSize))),
      notes: clip(data.notes || '', 300),
      createdAt: serverTimestamp(),
    });
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `claims/${claimId}/documents/${docId}`);
  }
}

export async function deleteClaimDocumentRecord(claimId: string, docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'claims', claimId, 'documents', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `claims/${claimId}/documents/${docId}`);
  }
}

function sanitizeMappedList(items?: string[]): string[] {
  return Array.from(
    new Set(
      (items || [])
        .map((v) => clip(v, 160))
        .filter((v) => v.length > 0),
    ),
  ).slice(0, 50);
}

export async function createMasterItem(
  createdBy: string,
  data: {
    category: MasterCategory;
    name: string;
    code?: string;
    contactPerson?: string;
    address?: string;
    phone?: string;
    email?: string;
    mappedInsurers?: string[];
    mappedTpas?: string[];
  },
): Promise<string> {
  const masterId = makeId('mst');
  try {
    await setDoc(doc(db, 'masters', masterId), {
      category: data.category,
      name: clip(data.name, 160),
      code: clip(data.code || '', 64),
      contactPerson: clip(data.contactPerson || '', 120),
      address: clip(data.address || '', 300),
      phone: clip(data.phone || '', 40),
      email: clip(data.email || '', 120),
      mappedInsurers: data.category === 'HOSPITAL' ? sanitizeMappedList(data.mappedInsurers) : [],
      mappedTpas: data.category === 'HOSPITAL' ? sanitizeMappedList(data.mappedTpas) : [],
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return masterId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `masters/${masterId}`);
  }
}

export async function updateMasterItem(
  masterId: string,
  category: MasterCategory,
  data: {
    name: string;
    code?: string;
    contactPerson?: string;
    address?: string;
    phone?: string;
    email?: string;
    mappedInsurers?: string[];
    mappedTpas?: string[];
  },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'masters', masterId), {
      name: clip(data.name, 160),
      code: clip(data.code || '', 64),
      contactPerson: clip(data.contactPerson || '', 120),
      address: clip(data.address || '', 300),
      phone: clip(data.phone || '', 40),
      email: clip(data.email || '', 120),
      mappedInsurers: category === 'HOSPITAL' ? sanitizeMappedList(data.mappedInsurers) : [],
      mappedTpas: category === 'HOSPITAL' ? sanitizeMappedList(data.mappedTpas) : [],
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `masters/${masterId}`);
  }
}

export async function deleteMasterItem(masterId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'masters', masterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `masters/${masterId}`);
  }
}

export async function seedDefaultMasters(createdBy: string): Promise<void> {
  for (const item of DEFAULT_MASTERS) {
    await createMasterItem(createdBy, item);
  }
}

export async function fetchAdminUsersWithEmails(currentUserId?: string): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(200)));
    const profiles = await Promise.all(
      snap.docs.map(async (uDoc) => {
        const d = uDoc.data() as Partial<UserProfile>;
        let email = '';
        try {
          const pSnap = await getDoc(doc(db, 'users', uDoc.id, 'private', 'info'));
          if (pSnap.exists()) {
            email = String((pSnap.data() as { email?: string }).email || '');
          }
        } catch {
          // Ignore if private doc missing
        }
        const isRootEmail = email.toLowerCase() === 'tousheef@gmail.com';
        const isEffectiveAdmin = d.role === 'admin' || isRootEmail;
        const rawStatus: UserAccessStatus =
          d.accessStatus === 'APPROVED' || d.accessStatus === 'REJECTED' || d.accessStatus === 'PENDING'
            ? d.accessStatus
            : 'APPROVED';
        const accessStatus: UserAccessStatus = isRootEmail ? 'APPROVED' : rawStatus;
        return {
          uid: d.uid || uDoc.id,
          displayName: d.displayName || 'Coordinator',
          role: (isEffectiveAdmin ? 'admin' : 'coordinator') as 'admin' | 'coordinator',
          accessStatus,
          assignedHospital: (d.assignedHospital || '').trim(),
          assignmentId: d.assignmentId || '',
          permissions: isEffectiveAdmin
            ? { canView: true, canUpdate: true, canDelete: true }
            : normalizeUserPermissions(d.permissions),
          email,
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        };
      }),
    );

    const scoreProfile = (p: UserProfile): number => {
      let score = 0;
      if (currentUserId && p.uid === currentUserId) score += 10000;
      if (p.accessStatus === 'APPROVED') score += 1000;
      if (p.assignedHospital) score += 100;
      return score;
    };

    const byEmail = new Map<string, UserProfile>();
    const noEmail: UserProfile[] = [];
    for (const p of profiles) {
      const key = (p.email || '').trim().toLowerCase();
      if (!key) {
        noEmail.push(p);
        continue;
      }
      const existing = byEmail.get(key);
      if (!existing) {
        byEmail.set(key, p);
        continue;
      }
      const sNew = scoreProfile(p);
      const sOld = scoreProfile(existing);
      const tNew = p.updatedAt?.toMillis ? p.updatedAt.toMillis() : 0;
      const tOld = existing.updatedAt?.toMillis ? existing.updatedAt.toMillis() : 0;
      if (sNew > sOld || (sNew === sOld && tNew > tOld)) {
        byEmail.set(key, p);
      }
    }

    const result = [...byEmail.values(), ...noEmail];
    if (authIsRootAdminEmail()) {
      for (const p of result) {
        if (p.role === 'admin' && (p.email || '').toLowerCase() !== 'tousheef@gmail.com') {
          await syncAdminGrant(p.uid, 'admin');
          if (p.accessStatus !== 'APPROVED') {
            try {
              await updateDoc(doc(db, 'users', p.uid), {
                accessStatus: 'APPROVED',
                updatedAt: serverTimestamp(),
              });
              p.accessStatus = 'APPROVED';
            } catch {
              // Ignore if unable to update accessStatus
            }
          }
        }
      }
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

function authIsRootAdminEmail(): boolean {
  return auth.currentUser?.email?.toLowerCase() === 'tousheef@gmail.com';
}

export async function syncRootAdminGrants(): Promise<void> {
  if (!authIsRootAdminEmail()) return;
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(200)));
    for (const uDoc of snap.docs) {
      const data = uDoc.data() as Partial<UserProfile>;
      const uid = data.uid || uDoc.id;
      if (!uid) continue;

      const updates: Record<string, unknown> = {};
      if (typeof data.assignedHospital === 'string' && data.assignedHospital !== data.assignedHospital.trim()) {
        updates.assignedHospital = clip(data.assignedHospital, 160);
      }

      if (data.role === 'admin' && uid !== auth.currentUser?.uid) {
        await syncAdminGrant(uid, 'admin');
        if (data.accessStatus !== 'APPROVED') {
          updates.accessStatus = 'APPROVED';
        }
      }

      if (Object.keys(updates).length > 0) {
        try {
          updates.updatedAt = serverTimestamp();
          await updateDoc(doc(db, 'users', uid), updates);
        } catch {
          // Ignore individual user update errors
        }
      }
    }
  } catch {
    // Ignore background sync failures
  }
}

async function syncAdminGrant(userId: string, role: 'coordinator' | 'admin'): Promise<void> {
  if (!authIsRootAdminEmail() || !userId) return;
  try {
    const adminRef = doc(db, 'admins', userId);
    if (role === 'admin') {
      await setDoc(adminRef, {
        uid: userId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(adminRef);
    }
  } catch {
    // Ignore if caller lacks root-admin grant permission
  }
}

export async function updateUserHospitalAssignment(
  userId: string,
  data: {
    assignedHospital: string;
    role?: 'coordinator' | 'admin';
    displayName?: string;
    accessStatus?: UserAccessStatus;
    permissions?: UserClaimPermissions;
  },
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      assignedHospital: clip(data.assignedHospital, 160),
      updatedAt: serverTimestamp(),
    };
    if (data.role) payload.role = data.role;
    if (data.accessStatus) {
      payload.accessStatus = data.accessStatus;
    } else if (data.role === 'admin') {
      payload.accessStatus = 'APPROVED';
    }
    if (data.permissions) payload.permissions = normalizeUserPermissions(data.permissions);
    if (data.displayName?.trim()) payload.displayName = clip(data.displayName, 120);
    await updateDoc(doc(db, 'users', userId), payload);
    if (data.role) {
      await syncAdminGrant(userId, data.role);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function updateUserAccessApproval(
  userId: string,
  data: {
    accessStatus: UserAccessStatus;
    assignedHospital?: string;
    role?: 'coordinator' | 'admin';
    permissions?: UserClaimPermissions;
  },
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      accessStatus: data.accessStatus,
      updatedAt: serverTimestamp(),
    };
    if (data.assignedHospital !== undefined) {
      payload.assignedHospital = clip(data.assignedHospital, 160);
    }
    if (data.role) {
      payload.role = data.role;
    }
    if (data.permissions) {
      payload.permissions = normalizeUserPermissions(data.permissions);
    }
    await updateDoc(doc(db, 'users', userId), payload);
    if (data.role) {
      await syncAdminGrant(userId, data.role);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function requestUserAccessAgain(userId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', userId), {
      accessStatus: 'PENDING',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function updateUserDisplayName(userId: string, displayName: string): Promise<void> {
  const cleaned = clip(displayName, 120);
  if (!cleaned) return;
  try {
    await updateDoc(doc(db, 'users', userId), {
      displayName: cleaned,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort sync if profile doc was not yet created
  }
}

export async function createUserAssignment(
  createdBy: string,
  data: {
    name: string;
    email: string;
    phone?: string;
    assignedHospital: string;
    role?: 'coordinator' | 'admin';
    permissions?: UserClaimPermissions;
  },
): Promise<string> {
  const assignmentId = makeId('asg');
  try {
    await setDoc(doc(db, 'userAssignments', assignmentId), {
      name: clip(data.name, 120),
      email: clip(data.email.toLowerCase(), 200),
      phone: clip(data.phone || '', 40),
      assignedHospital: clip(data.assignedHospital, 160),
      role: data.role === 'admin' ? 'admin' : 'coordinator',
      permissions: normalizeUserPermissions(data.permissions),
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return assignmentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `userAssignments/${assignmentId}`);
  }
}

export async function updateUserAssignment(
  assignmentId: string,
  data: {
    name: string;
    email: string;
    phone?: string;
    assignedHospital: string;
    role?: 'coordinator' | 'admin';
    permissions?: UserClaimPermissions;
  },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'userAssignments', assignmentId), {
      name: clip(data.name, 120),
      email: clip(data.email.toLowerCase(), 200),
      phone: clip(data.phone || '', 40),
      assignedHospital: clip(data.assignedHospital, 160),
      role: data.role === 'admin' ? 'admin' : 'coordinator',
      permissions: normalizeUserPermissions(data.permissions),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userAssignments/${assignmentId}`);
  }
}

export async function deleteUserAssignment(assignmentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'userAssignments', assignmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `userAssignments/${assignmentId}`);
  }
}

export async function seedSampleClaims(ownerId: string): Promise<void> {
  const c1 = await createClaim(ownerId, {
    claimNumber: 'CLM-2026-1041',
    patientId: 'UHID-88412',
    patientName: 'Rajesh Sharma',
    hospital: 'Apollo Spectra Hospital, Delhi',
    insuranceCompany: 'Star Health & Allied Insurance',
    tpaName: 'Medi Assist TPA',
    diagnosis: 'Acute Calculus Cholecystitis — Laparoscopic Cholecystectomy',
    admissionDate: '2026-12-10',
    policyHolderName: 'Rajesh Sharma',
    policyNumber: 'SH-DEL-9920144',
    memberId: 'MEM-8841201',
    estimatedClaimAmount: 145000,
    treatmentProcedure: 'Laparoscopic Cholecystectomy under GA',
    preAuthRequiredDocs: ['Pre-Auth Request Form', 'Patient KYC / Photo ID', 'Health Insurance Policy Card', 'Diagnostic & Lab Reports'],
    preAuthNotes: 'USG abdomen and LFT attached in initial submission.',
    startAtPreAuth: true,
  });
  await savePreAuthQueryAction(c1, ownerId, {
    action: 'RAISE_QUERY',
    queryNotes: 'TPA requested previous 2-year consultation history and surgeon indoor note for onset duration.',
    currentResubmitCount: 0,
    referenceNo: 'MA-QRY-4920',
  });

  const c2 = await createClaim(ownerId, {
    claimNumber: 'CLM-2026-1042',
    patientId: 'UHID-88459',
    patientName: 'Sunita Deshmukh',
    hospital: 'Sahyadri Super Speciality, Pune',
    insuranceCompany: 'HDFC ERGO General Insurance',
    tpaName: 'Vidal Health TPA',
    diagnosis: 'Right Knee Osteoarthritis — Total Knee Replacement',
    admissionDate: '2026-12-08',
    policyHolderName: 'Anil Deshmukh',
    policyNumber: 'HE-PUN-4482019',
    memberId: 'EMP-20419',
    estimatedClaimAmount: 295000,
    treatmentProcedure: 'Unilateral Total Knee Arthroplasty with Cobalt-Chrome Implant',
    preAuthRequiredDocs: ['Pre-Auth Request Form', 'Patient KYC / Photo ID', 'Estimated Cost Sheet', 'Diagnostic & Lab Reports'],
    preAuthNotes: 'X-ray bilateral knee AP/Lateral uploaded.',
    startAtPreAuth: true,
  });
  await approvePreAuth(c2, ownerId, {
    approvedAmount: 240000,
    approvalDate: '2026-12-09',
    approvalRef: 'VID-PA-77821',
    advanceToDischarge: true,
  });
  await saveDischargeBilling(c2, ownerId, {
    dischargeDate: '2026-12-13',
    finalBillAmount: 288500,
    pharmacyAmount: 42300,
    investigationAmount: 18200,
    implantAmount: 96000,
    dischargeSummaryReady: true,
    medicalRecordsReady: true,
    billingNotes: 'Implant sticker & invoice attached with final itemized bill.',
    advanceToFinalReview: true,
  });

  const c3 = await createClaim(ownerId, {
    claimNumber: 'CLM-2026-1043',
    patientId: 'UHID-88304',
    patientName: 'Mohammed Irfan Ansari',
    hospital: 'Fortis Memorial Research Institute, Gurugram',
    insuranceCompany: 'ICICI Lombard General Insurance',
    tpaName: 'Paramount Health Services TPA',
    diagnosis: 'Coronary Artery Disease (TVD) — PTCA with DES',
    admissionDate: '2026-12-02',
    policyHolderName: 'Mohammed Irfan Ansari',
    policyNumber: 'ICIL-GGN-7731092',
    memberId: 'MEM-773109',
    estimatedClaimAmount: 360000,
    treatmentProcedure: 'Coronary Angiography + PTCA with 2 Drug-Eluting Stents',
    preAuthRequiredDocs: ['Pre-Auth Request Form', 'Patient KYC / Photo ID', 'Health Insurance Policy Card', 'Indoor Case Paper / Doctor Notes'],
    preAuthNotes: 'Emergency cardiac admission.',
    startAtPreAuth: true,
  });
  await approvePreAuth(c3, ownerId, {
    approvedAmount: 320000,
    approvalDate: '2026-12-03',
    approvalRef: 'PHS-PA-99210',
    advanceToDischarge: true,
  });
  await saveDischargeBilling(c3, ownerId, {
    dischargeDate: '2026-12-06',
    finalBillAmount: 348000,
    pharmacyAmount: 54000,
    investigationAmount: 29000,
    implantAmount: 135000,
    dischargeSummaryReady: true,
    medicalRecordsReady: true,
    billingNotes: 'Stent batch stickers and Cath Lab report included.',
    advanceToFinalReview: true,
  });
  await approveFinalClaim(c3, ownerId, {
    totalBillAmount: 348000,
    discount: 5000,
    coPay: 5000,
    deductibles: 2000,
    otherDeductions: 4000,
    deductionNotes: 'Hospital MOU discount ₹5,000; 10% policy co-pay cap ₹5,000; Deductible ₹2,000; Non-medical consumables ₹4,000.',
    approvedAmount: 332000,
    approvalDate: '2026-12-07',
    approvalRef: 'PHS-FA-33104',
    advanceToDispatch: true,
  });
  await saveCourierDispatch(c3, ownerId, {
    courierPodNo: 'BLUDART-774129804',
    courierDate: '2026-12-09',
    courierName: 'Blue Dart Express',
    dispatchNotes: 'Original signed claim form, final bill, and discharge summary dispatched to Mumbai Hub.',
    advanceToSettlement: true,
  });

  const c4 = await createClaim(ownerId, {
    claimNumber: 'CLM-2026-1044',
    patientId: 'UHID-88211',
    patientName: 'Ananya Krishnan',
    hospital: 'Manipal Hospital, Bengaluru',
    insuranceCompany: 'Care Health Insurance',
    tpaName: 'In-House TPA (Direct Insurer)',
    diagnosis: 'Dengue Fever with Thrombocytopenia',
    admissionDate: '2026-11-25',
    policyHolderName: 'Raghav Krishnan',
    policyNumber: 'CARE-BLR-5519022',
    memberId: 'EMP-91044',
    estimatedClaimAmount: 78000,
    treatmentProcedure: 'Medical Management + Platelet Monitoring & IV Hydration',
    preAuthRequiredDocs: ['Pre-Auth Request Form', 'Diagnostic & Lab Reports', 'Indoor Case Paper / Doctor Notes'],
    preAuthNotes: 'NS1 positive report attached.',
    startAtPreAuth: true,
  });
  await approvePreAuth(c4, ownerId, {
    approvedAmount: 65000,
    approvalDate: '2026-11-26',
    approvalRef: 'CARE-PA-5540',
    advanceToDischarge: true,
  });
  await saveDischargeBilling(c4, ownerId, {
    dischargeDate: '2026-11-29',
    finalBillAmount: 74200,
    pharmacyAmount: 19400,
    investigationAmount: 14800,
    implantAmount: 0,
    dischargeSummaryReady: true,
    medicalRecordsReady: true,
    billingNotes: 'Daily CBC & vitals chart compiled.',
    advanceToFinalReview: true,
  });
  await approveFinalClaim(c4, ownerId, {
    totalBillAmount: 74200,
    discount: 1200,
    coPay: 0,
    deductibles: 0,
    otherDeductions: 2000,
    deductionNotes: 'MOU discount ₹1,200; Non-payable registration & diet charges ₹2,000.',
    approvedAmount: 71000,
    approvalDate: '2026-11-30',
    approvalRef: 'CARE-FA-8891',
    advanceToDispatch: true,
  });
  await savePortalDispatch(c4, ownerId, {
    portalDocRef: 'CARE-PORTAL-90211',
    portalUploadDate: '2026-12-01',
    portalQueryStatus: 'RESOLVED',
    currentResubmitCount: 0,
    isResubmit: false,
    dispatchNotes: 'All scanned PDFs verified on Care Health provider portal.',
    advanceToSettlement: true,
  });
  await saveSettlement(c4, ownerId, {
    settlementAmount: 67450,
    paymentDate: '2026-12-12',
    utrReference: 'HDFCN26346891204',
    outstandingBalance: 3550,
    settlementNotes: 'NEFT settled after ₹3,550 TDS deduction.',
    closeClaim: true,
  });

  await createClaim(ownerId, {
    claimNumber: 'CLM-2026-1045',
    patientId: 'UHID-88502',
    patientName: 'Vikramaditya Nair',
    hospital: 'KIMS Health, Kochi',
    insuranceCompany: 'Niva Bupa Health Insurance',
    tpaName: 'Heritage Health TPA',
    diagnosis: 'Right Inguinal Hernia — Mesh Hernioplasty',
    admissionDate: '2026-12-15',
    estimatedClaimAmount: 112000,
    treatmentProcedure: 'Laparoscopic TEP Inguinal Hernia Repair',
    preAuthRequiredDocs: ['Pre-Auth Request Form', 'Patient KYC / Photo ID', 'Health Insurance Policy Card'],
    preAuthNotes: 'Awaiting surgeon cost sheet confirmation.',
    startAtPreAuth: false,
  });
}

export async function importOldClaim(
  ownerId: string,
  input: {
    claimNumber: string;
    patientId: string;
    patientName: string;
    hospital: string;
    attendingDoctor: string;
    insuranceCompany: string;
    tpaName: string;
    diagnosis: string;
    admissionDate: string;
    estimatedClaimAmount: number;
    finalBillAmount: number;
    settledAmount: number;
    status: ClaimStatus;
    utrReference: string;
  },
): Promise<string> {
  const claimId = makeId('clm');
  const claimNumber = (input.claimNumber || generateClaimNumber()).replace(/[^a-zA-Z0-9_-]/g, '');

  let currentStage = 1;
  if (input.status === 'PRE_AUTH_PENDING' || input.status === 'PRE_AUTH_QUERY') currentStage = 2;
  else if (input.status === 'PRE_AUTH_APPROVED') currentStage = 3;
  else if (input.status === 'DISCHARGE_BILLING') currentStage = 4;
  else if (input.status === 'FINAL_APPROVAL_PENDING' || input.status === 'FINAL_APPROVAL_QUERY') currentStage = 5;
  else if (input.status === 'FINAL_APPROVAL_APPROVED') currentStage = 6;
  else if (input.status === 'DOCS_DISPATCHED_PORTAL' || input.status === 'DOCS_DISPATCHED_COURIER') currentStage = 6;
  else if (input.status === 'SETTLEMENT_PENDING') currentStage = 7;
  else if (input.status === 'CLOSED' || input.status === 'CASHLESS_WITHDRAWN' || input.status === 'DENIED') currentStage = 8;

  const claimPayload = {
    ownerId,
    claimNumber,
    currentStage,
    status: input.status,
    patientId: clip(input.patientId, FIELD_LIMITS.patientId),
    patientName: clip(input.patientName, FIELD_LIMITS.patientName),
    hospital: clip(input.hospital, FIELD_LIMITS.hospital),
    attendingDoctor: clip(input.attendingDoctor || '', FIELD_LIMITS.patientName),
    insuranceCompany: clip(input.insuranceCompany, FIELD_LIMITS.insuranceCompany),
    tpaName: clip(input.tpaName, FIELD_LIMITS.tpaName),
    diagnosis: clip(input.diagnosis, FIELD_LIMITS.diagnosis),
    admissionDate: sanitizeDate(input.admissionDate, todayISO()),
    preAuth: {
      policyHolderName: clip(input.patientName, FIELD_LIMITS.policyHolderName),
      policyNumber: 'POL-' + claimNumber,
      memberId: clip(input.patientId, FIELD_LIMITS.memberId),
      estimatedClaimAmount: input.estimatedClaimAmount,
      treatmentProcedure: 'Standard Treatment',
      requiredDocs: [],
      notes: 'Imported via Old Claims Bulk Loader',
      queryStatus: 'NONE' as QueryStatus,
      queryNotes: '',
      resubmitCount: 0,
      approvedAmount: input.estimatedClaimAmount,
      approvalDate: input.admissionDate,
      approvalRef: 'REF-' + claimNumber,
    },
    billing: {
      dischargeDate: input.admissionDate,
      finalBillAmount: input.finalBillAmount,
      pharmacyAmount: Math.round(input.finalBillAmount * 0.2),
      investigationAmount: Math.round(input.finalBillAmount * 0.1),
      ctMriUsgEchoAmount: 0,
      implantAmount: 0,
      imagingModalities: [],
      dischargeSummaryReady: true,
      medicalRecordsReady: true,
      notes: 'Imported discharge billing',
    },
    finalApproval: {
      queryStatus: 'NONE' as QueryStatus,
      queryNotes: '',
      resubmitCount: 0,
      totalBillAmount: input.finalBillAmount,
      discount: 0,
      coPay: 0,
      deductibles: 0,
      otherDeductions: 0,
      deductionNotes: '',
      approvedAmount: input.finalBillAmount,
      approvalDate: input.admissionDate,
      approvalRef: 'FIN-' + claimNumber,
    },
    dispatch: {
      mode: 'COURIER' as DispatchMode,
      portalDocRef: '',
      portalUploadDate: '',
      portalQueryStatus: 'NONE' as PortalQueryStatus,
      portalResubmitCount: 0,
      courierPodNo: 'POD-' + claimNumber,
      courierDate: input.admissionDate,
      courierName: 'Courier Partner',
      notes: 'Imported dispatch record',
    },
    settlement: {
      amount: input.settledAmount,
      tdsPercent: 10,
      tdsAmount: Math.round(input.settledAmount * 0.1),
      paymentDate: input.admissionDate,
      utrReference: input.utrReference || 'UTR-' + claimNumber,
      outstandingBalance: Math.max(0, input.finalBillAmount - input.settledAmount),
      notes: 'Imported settlement record',
      closedAt: input.admissionDate,
      settlementPayments: input.settledAmount > 0 ? [{
        id: makeId('pay'),
        utrReference: input.utrReference || 'UTR-' + claimNumber,
        paymentDate: input.admissionDate,
        netAmount: input.settledAmount,
        tdsPercent: 10,
        tdsAmount: Math.round(input.settledAmount * 0.1),
        notes: 'Initial settlement import',
      }] : [],
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'claims', claimId), claimPayload);
  return claimId;
}

