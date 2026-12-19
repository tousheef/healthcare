import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FileCheck2,
  Lock,
  MessageSquarePlus,
  Pencil,
  Plus,
  Printer,
  Send,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  addClaimNote,
  approveFinalClaim,
  approvePreAuth,
  deleteClaim,
  saveCourierDispatch,
  saveDischargeBilling,
  saveFinalQueryAction,
  savePortalDispatch,
  savePreAuthEntry,
  savePreAuthQueryAction,
  saveSettlement,
  updatePatientEntry,
  updatePreAuthDecision,
  markClaimWithdrawn,
} from '../lib/claimsService';
import {
  COMMON_INSURERS,
  COMMON_TPAS,
  FIELD_LIMITS,
  IMAGING_MODALITIES,
  STANDARD_PREAUTH_DOCS,
  WORKFLOW_STAGES,
  formatINR,
  todayISO,
  type ClaimDocumentRecord,
  type ClaimEventRecord,
  type ClaimRecord,
  type MasterItem,
  type PortalQueryStatus,
  type SettlementPaymentEntry,
} from '../types/claim';
import { StatusLabel } from './StatusLabel';
import { ClaimDocumentsPanel } from './ClaimDocumentsPanel';
import { FinalApprovalPrintModal, type PrintFormatMode } from './FinalApprovalPrintModal';

interface ClaimWorkspaceProps {
  claim: ClaimRecord;
  stageCounts: Record<number, number>;
  masters: MasterItem[];
  currentUserId: string;
  isAdmin: boolean;
  canUpdateClaims?: boolean;
  canDeleteClaims?: boolean;
  assignedHospital?: string;
  onBack: () => void;
}

export function ClaimWorkspace({
  claim,
  stageCounts,
  masters,
  currentUserId,
  isAdmin,
  canUpdateClaims = true,
  canDeleteClaims = false,
  assignedHospital,
  onBack,
}: ClaimWorkspaceProps) {
  const [activeStage, setActiveStage] = useState<number>(
    Math.min(claim.currentStage, 7),
  );
  const [events, setEvents] = useState<ClaimEventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [documents, setDocuments] = useState<ClaimDocumentRecord[]>([]);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printMode, setPrintMode] = useState<PrintFormatMode>('LETTER');
  const [saving, setSaving] = useState(false);

  function openPrint(mode: PrintFormatMode) {
    setPrintMode(mode);
    setShowPrintModal(true);
  }
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isHospitalLocked = !isAdmin && Boolean(assignedHospital);

  // Stage 1 state
  const [patientId, setPatientId] = useState(claim.patientId);
  const [patientName, setPatientName] = useState(claim.patientName);
  const [hospital, setHospital] = useState(claim.hospital);
  const [insuranceCompany, setInsuranceCompany] = useState(claim.insuranceCompany);
  const [tpaName, setTpaName] = useState(claim.tpaName);
  const [diagnosis, setDiagnosis] = useState(claim.diagnosis);
  const [admissionDate, setAdmissionDate] = useState(claim.admissionDate);

  const hospitalOptions = useMemo(
    () => Array.from(new Set(masters.filter((m) => m.category === 'HOSPITAL').map((m) => m.name))),
    [masters],
  );
  const selectedHospitalMaster = useMemo(
    () => masters.find((m) => m.category === 'HOSPITAL' && m.name === hospital.trim()),
    [masters, hospital],
  );
  const hasMappedInsurers = Boolean(selectedHospitalMaster?.mappedInsurers?.length);
  const hasMappedTpas = Boolean(selectedHospitalMaster?.mappedTpas?.length);

  const insurerOptions = useMemo(() => {
    if (selectedHospitalMaster?.mappedInsurers && selectedHospitalMaster.mappedInsurers.length > 0) {
      return selectedHospitalMaster.mappedInsurers;
    }
    const fromMasters = masters.filter((m) => m.category === 'INSURANCE').map((m) => m.name);
    return Array.from(new Set([...fromMasters, ...(fromMasters.length === 0 ? COMMON_INSURERS : [])]));
  }, [masters, selectedHospitalMaster]);

  const tpaOptions = useMemo(() => {
    if (selectedHospitalMaster?.mappedTpas && selectedHospitalMaster.mappedTpas.length > 0) {
      return selectedHospitalMaster.mappedTpas;
    }
    const fromMasters = masters.filter((m) => m.category === 'TPA').map((m) => m.name);
    return Array.from(new Set([...fromMasters, ...(fromMasters.length === 0 ? COMMON_TPAS : [])]));
  }, [masters, selectedHospitalMaster]);

  const diagnosisOptions = useMemo(
    () => Array.from(new Set(masters.filter((m) => m.category === 'DIAGNOSIS').map((m) => m.name))),
    [masters],
  );

  function handleHospitalChange(nextHospital: string) {
    if (isHospitalLocked) return;
    setHospital(nextHospital);
    const nextMaster = masters.find(
      (m) => m.category === 'HOSPITAL' && m.name === nextHospital.trim(),
    );
    if (nextMaster?.mappedInsurers?.length && !nextMaster.mappedInsurers.includes(insuranceCompany)) {
      setInsuranceCompany('');
    }
    if (nextMaster?.mappedTpas?.length && !nextMaster.mappedTpas.includes(tpaName)) {
      setTpaName('');
    }
  }

  // Stage 2 state
  const [policyHolderName, setPolicyHolderName] = useState(claim.policyHolderName || '');
  const [policyNumber, setPolicyNumber] = useState(claim.policyNumber || '');
  const [memberId, setMemberId] = useState(claim.memberId || '');
  const [estimatedClaimAmount, setEstimatedClaimAmount] = useState(
    String(claim.estimatedClaimAmount || ''),
  );
  const [treatmentProcedure, setTreatmentProcedure] = useState(claim.treatmentProcedure);
  const [preAuthRequiredDocs, setPreAuthRequiredDocs] = useState<string[]>(
    claim.preAuthRequiredDocs || [],
  );
  const [customDoc, setCustomDoc] = useState('');
  const [preAuthNotes, setPreAuthNotes] = useState(claim.preAuthNotes);

  // Stage 3 state
  const [stage3Branch, setStage3Branch] = useState<'QUERY' | 'APPROVED'>(
    claim.preAuthQueryStatus === 'APPROVED' || claim.preAuthApprovedAmount > 0
      ? 'APPROVED'
      : 'QUERY',
  );
  const [preAuthQueryNotes, setPreAuthQueryNotes] = useState(claim.preAuthQueryNotes);
  const [preAuthQueryRef, setPreAuthQueryRef] = useState('');
  const [preAuthApprovedAmount, setPreAuthApprovedAmount] = useState(
    String(claim.preAuthApprovedAmount || claim.estimatedClaimAmount || ''),
  );
  const [preAuthApprovalDate, setPreAuthApprovalDate] = useState(
    claim.preAuthApprovalDate || todayISO(),
  );
  const [preAuthApprovalRef, setPreAuthApprovalRef] = useState(claim.preAuthApprovalRef);

  // Stage 4 state
  const [dischargeDate, setDischargeDate] = useState(claim.dischargeDate || todayISO());
  const [finalBillAmount, setFinalBillAmount] = useState(String(claim.finalBillAmount || ''));
  const [pharmacyAmount, setPharmacyAmount] = useState(String(claim.pharmacyAmount || ''));
  const [investigationAmount, setInvestigationAmount] = useState(
    String(claim.investigationAmount || ''),
  );
  const [ctMriUsgEchoAmount, setCtMriUsgEchoAmount] = useState(
    String(claim.ctMriUsgEchoAmount || ''),
  );
  const [implantAmount, setImplantAmount] = useState(String(claim.implantAmount || ''));
  const [imagingModalities, setImagingModalities] = useState<string[]>(
    claim.imagingModalities || [],
  );
  const [dischargeSummaryReady, setDischargeSummaryReady] = useState(claim.dischargeSummaryReady);
  const [medicalRecordsReady, setMedicalRecordsReady] = useState(claim.medicalRecordsReady);
  const [billingNotes, setBillingNotes] = useState(claim.billingNotes);

  // Stage 5 state
  const initialFinalBill = claim.finalTotalBillAmount > 0 ? claim.finalTotalBillAmount : claim.finalBillAmount;
  const initialTotalDeductions =
    (claim.finalDiscount || 0) +
    (claim.finalCoPay || 0) +
    (claim.finalDeductibles || 0) +
    (claim.finalOtherDeductions || 0);
  const [stage5Branch, setStage5Branch] = useState<'QUERY' | 'APPROVED'>(
    claim.finalQueryStatus === 'APPROVED' || claim.finalApprovedAmount > 0
      ? 'APPROVED'
      : claim.status === 'FINAL_APPROVAL_QUERY'
        ? 'QUERY'
        : 'APPROVED',
  );
  const [finalQueryNotes, setFinalQueryNotes] = useState(claim.finalQueryNotes);
  const [finalQueryRef, setFinalQueryRef] = useState('');
  const [finalTotalBillAmount, setFinalTotalBillAmount] = useState(String(initialFinalBill || ''));
  const [finalDiscount, setFinalDiscount] = useState(String(claim.finalDiscount || ''));
  const [finalCoPay, setFinalCoPay] = useState(String(claim.finalCoPay || ''));
  const [finalDeductibles, setFinalDeductibles] = useState(String(claim.finalDeductibles || ''));
  const [finalOtherDeductions, setFinalOtherDeductions] = useState(
    String(claim.finalOtherDeductions || ''),
  );
  const [finalDeductionNotes, setFinalDeductionNotes] = useState(claim.finalDeductionNotes || '');
  const [finalApprovedAmount, setFinalApprovedAmount] = useState(
    String(
      claim.finalApprovedAmount ||
        (initialFinalBill > 0 ? Math.max(0, initialFinalBill - initialTotalDeductions) : ''),
    ),
  );
  const [finalApprovalDate, setFinalApprovalDate] = useState(
    claim.finalApprovalDate || todayISO(),
  );
  const [finalApprovalRef, setFinalApprovalRef] = useState(claim.finalApprovalRef);

  // Stage 6 state
  const [dispatchTab, setDispatchTab] = useState<'PORTAL' | 'COURIER'>(
    claim.dispatchMode === 'COURIER' ? 'COURIER' : 'PORTAL',
  );
  const [portalDocRef, setPortalDocRef] = useState(claim.portalDocRef);
  const [portalUploadDate, setPortalUploadDate] = useState(
    claim.portalUploadDate || todayISO(),
  );
  const [portalQueryStatus, setPortalQueryStatus] = useState<PortalQueryStatus>(
    claim.portalQueryStatus === 'NONE' ? 'UPLOADED' : claim.portalQueryStatus,
  );
  const [courierPodNo, setCourierPodNo] = useState(claim.courierPodNo);
  const [courierDate, setCourierDate] = useState(claim.courierDate || todayISO());
  const [courierName, setCourierName] = useState(claim.courierName);
  const [dispatchNotes, setDispatchNotes] = useState(claim.dispatchNotes);

  // Stage 7/8 state (multi-UTR tranches + draft form)
  const [payments, setPayments] = useState<SettlementPaymentEntry[]>(
    claim.settlementPayments || [],
  );
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [tdsPercent, setTdsPercent] = useState('0');
  const [tdsAmount, setTdsAmount] = useState('0');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [utrReference, setUtrReference] = useState('');
  const [outstandingBalance, setOutstandingBalance] = useState(
    String(claim.outstandingBalance ?? ''),
  );
  const [settlementNotes, setSettlementNotes] = useState(claim.settlementNotes);

  // Manual audit note
  const [manualNote, setManualNote] = useState('');

  // Sync form state when claim changes externally
  useEffect(() => {
    setPatientId(claim.patientId);
    setPatientName(claim.patientName);
    setHospital(claim.hospital);
    setInsuranceCompany(claim.insuranceCompany);
    setTpaName(claim.tpaName);
    setDiagnosis(claim.diagnosis);
    setAdmissionDate(claim.admissionDate);
    setPolicyHolderName(claim.policyHolderName || '');
    setPolicyNumber(claim.policyNumber || '');
    setMemberId(claim.memberId || '');
    setEstimatedClaimAmount(String(claim.estimatedClaimAmount || ''));
    setTreatmentProcedure(claim.treatmentProcedure);
    setPreAuthRequiredDocs(claim.preAuthRequiredDocs || []);
    setPreAuthNotes(claim.preAuthNotes);
    setPreAuthQueryNotes(claim.preAuthQueryNotes);
    setPreAuthApprovedAmount(
      String(claim.preAuthApprovedAmount || claim.estimatedClaimAmount || ''),
    );
    setPreAuthApprovalDate(claim.preAuthApprovalDate || todayISO());
    setPreAuthApprovalRef(claim.preAuthApprovalRef);
    setDischargeDate(claim.dischargeDate || todayISO());
    setFinalBillAmount(String(claim.finalBillAmount || ''));
    setPharmacyAmount(String(claim.pharmacyAmount || ''));
    setInvestigationAmount(String(claim.investigationAmount || ''));
    setCtMriUsgEchoAmount(String(claim.ctMriUsgEchoAmount || ''));
    setImplantAmount(String(claim.implantAmount || ''));
    setImagingModalities(claim.imagingModalities || []);
    setDischargeSummaryReady(claim.dischargeSummaryReady);
    setMedicalRecordsReady(claim.medicalRecordsReady);
    setBillingNotes(claim.billingNotes);
    setFinalQueryNotes(claim.finalQueryNotes);
    const syncedBill = claim.finalTotalBillAmount > 0 ? claim.finalTotalBillAmount : claim.finalBillAmount;
    const syncedDeductions =
      (claim.finalDiscount || 0) +
      (claim.finalCoPay || 0) +
      (claim.finalDeductibles || 0) +
      (claim.finalOtherDeductions || 0);
    setFinalTotalBillAmount(String(syncedBill || ''));
    setFinalDiscount(String(claim.finalDiscount || ''));
    setFinalCoPay(String(claim.finalCoPay || ''));
    setFinalDeductibles(String(claim.finalDeductibles || ''));
    setFinalOtherDeductions(String(claim.finalOtherDeductions || ''));
    setFinalDeductionNotes(claim.finalDeductionNotes || '');
    setFinalApprovedAmount(
      String(
        claim.finalApprovedAmount ||
          (syncedBill > 0 ? Math.max(0, syncedBill - syncedDeductions) : ''),
      ),
    );
    setFinalApprovalDate(claim.finalApprovalDate || todayISO());
    setFinalApprovalRef(claim.finalApprovalRef);
    setDispatchTab(claim.dispatchMode === 'COURIER' ? 'COURIER' : 'PORTAL');
    setPortalDocRef(claim.portalDocRef);
    setPortalUploadDate(claim.portalUploadDate || todayISO());
    setPortalQueryStatus(claim.portalQueryStatus === 'NONE' ? 'UPLOADED' : claim.portalQueryStatus);
    setCourierPodNo(claim.courierPodNo);
    setCourierDate(claim.courierDate || todayISO());
    setCourierName(claim.courierName);
    setDispatchNotes(claim.dispatchNotes);
    setPayments(claim.settlementPayments || []);
    setEditingPaymentId(null);
    setSettlementAmount('');
    setTdsPercent('0');
    setTdsAmount('0');
    setPaymentDate(todayISO());
    setUtrReference('');
    setOutstandingBalance(String(claim.outstandingBalance ?? ''));
    setSettlementNotes(claim.settlementNotes);
  }, [claim.id, claim.updatedAt]);

  // Subscribe to claim audit events
  useEffect(() => {
    if (!currentUserId || !claim.id) return;
    setEventsLoading(true);
    const eventsPath = `claims/${claim.id}/events`;
    const q = query(
      collection(db, 'claims', claim.id, 'events'),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ClaimEventRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ClaimEventRecord, 'id'>),
        }));
        setEvents(rows);
        setEventsLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, eventsPath);
      },
    );
    return unsub;
  }, [claim.id, currentUserId]);

  // Subscribe to claim documents
  useEffect(() => {
    if (!currentUserId || !claim.id) return;
    const docsPath = `claims/${claim.id}/documents`;
    const q = query(
      collection(db, 'claims', claim.id, 'documents'),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ClaimDocumentRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ClaimDocumentRecord, 'id'>),
        }));
        setDocuments(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, docsPath);
      },
    );
    return unsub;
  }, [claim.id, currentUserId]);

  const canUpdate = isAdmin || canUpdateClaims;
  const canDelete = isAdmin || canDeleteClaims;
  const isLocked = (claim.status === 'CLOSED' && !isAdmin) || !canUpdate;
  const referenceCap = claim.finalBillAmount > 0
    ? Math.min(claim.finalApprovedAmount || claim.finalBillAmount, claim.finalBillAmount)
    : claim.finalApprovedAmount || claim.preAuthApprovedAmount || claim.estimatedClaimAmount || 0;
  const settlementMaxCap = claim.finalBillAmount > 0 ? claim.finalBillAmount : 0;

  const otherPayments = useMemo(
    () => (editingPaymentId ? payments.filter((p) => p.id !== editingPaymentId) : payments),
    [payments, editingPaymentId],
  );
  const otherNet = otherPayments.reduce((sum, p) => sum + p.netAmount, 0);
  const otherTds = otherPayments.reduce((sum, p) => sum + p.tdsAmount, 0);
  const otherGross = otherNet + otherTds;

  const savedTotalNet = payments.reduce((sum, p) => sum + p.netAmount, 0);
  const savedTotalTds = payments.reduce((sum, p) => sum + p.tdsAmount, 0);
  const savedTotalGross = savedTotalNet + savedTotalTds;

  const draftNetNum = Math.max(0, Number(settlementAmount) || 0);
  const draftTdsNum = Math.max(0, Number(tdsAmount) || 0);
  const draftPctNum = Math.max(0, Math.min(20, Number(tdsPercent) || 0));
  const hasDraftInput =
    utrReference.trim().length > 0 || draftNetNum > 0 || draftTdsNum > 0;
  const draftIsValid = utrReference.trim().length > 0 && draftNetNum > 0;

  const projectedNet = hasDraftInput ? otherNet + draftNetNum : savedTotalNet;
  const projectedTds = hasDraftInput ? otherTds + draftTdsNum : savedTotalTds;
  const projectedGross = projectedNet + projectedTds;
  const remainingBeforeDraft = Math.max(0, Math.round(referenceCap - otherGross));

  const exceedsFinalBill =
    settlementMaxCap > 0 &&
    (projectedNet > settlementMaxCap || projectedGross > settlementMaxCap);

  function buildEffectivePayments(): SettlementPaymentEntry[] {
    if (!hasDraftInput) return payments;
    const entry: SettlementPaymentEntry = {
      id: editingPaymentId || `utr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      utrReference: utrReference.trim().slice(0, 100),
      paymentDate: paymentDate || todayISO(),
      netAmount: draftNetNum,
      tdsPercent: draftPctNum,
      tdsAmount: draftTdsNum,
      notes: '',
    };
    if (editingPaymentId) {
      return payments.map((p) => (p.id === editingPaymentId ? entry : p));
    }
    if (payments.length >= 20) return payments;
    return [...payments, entry];
  }

  function clearDraftPayment() {
    setEditingPaymentId(null);
    setSettlementAmount('');
    setTdsPercent('0');
    setTdsAmount('0');
    setPaymentDate(todayISO());
    setUtrReference('');
  }

  function startEditPayment(entry: SettlementPaymentEntry) {
    setEditingPaymentId(entry.id);
    setUtrReference(entry.utrReference);
    setPaymentDate(entry.paymentDate || todayISO());
    setTdsPercent(String(entry.tdsPercent ?? 0));
    setTdsAmount(String(entry.tdsAmount ?? 0));
    setSettlementAmount(String(entry.netAmount || ''));
    const nextOtherGross = payments
      .filter((p) => p.id !== entry.id)
      .reduce((sum, p) => sum + p.netAmount + p.tdsAmount, 0);
    setOutstandingBalance(
      String(
        Math.max(
          0,
          Math.round(referenceCap - (nextOtherGross + entry.netAmount + entry.tdsAmount)),
        ),
      ),
    );
  }

  async function handleSaveUtrEntry() {
    if (!draftIsValid || exceedsFinalBill) return;
    const nextPayments = buildEffectivePayments();
    const nextNet = nextPayments.reduce((sum, p) => sum + p.netAmount, 0);
    const nextTds = nextPayments.reduce((sum, p) => sum + p.tdsAmount, 0);
    const nextOutstanding = Math.max(0, Math.round(referenceCap - (nextNet + nextTds)));
    const keepClosed = claim.status === 'CLOSED';
    await runAction(
      async () => {
        await saveSettlement(claim.id, currentUserId, {
          settlementAmount: nextNet,
          tdsPercent: 0,
          tdsAmount: nextTds,
          paymentDate,
          utrReference,
          outstandingBalance: nextOutstanding,
          settlementNotes,
          closeClaim: keepClosed,
          payments: nextPayments,
        });
        setPayments(nextPayments);
        setOutstandingBalance(String(nextOutstanding));
        clearDraftPayment();
      },
      editingPaymentId ? 'UTR payment entry updated.' : 'UTR payment entry added.',
      keepClosed ? 8 : 7,
    );
  }

  async function handleRemoveUtrEntry(entryId: string) {
    const nextPayments = payments.filter((p) => p.id !== entryId);
    const nextNet = nextPayments.reduce((sum, p) => sum + p.netAmount, 0);
    const nextTds = nextPayments.reduce((sum, p) => sum + p.tdsAmount, 0);
    const nextOutstanding = Math.max(0, Math.round(referenceCap - (nextNet + nextTds)));
    const keepClosed = claim.status === 'CLOSED' && nextPayments.length > 0;
    await runAction(
      async () => {
        await saveSettlement(claim.id, currentUserId, {
          settlementAmount: nextNet,
          tdsPercent: 0,
          tdsAmount: nextTds,
          paymentDate: nextPayments[nextPayments.length - 1]?.paymentDate || todayISO(),
          utrReference: nextPayments.map((p) => p.utrReference).join(', '),
          outstandingBalance: nextOutstanding,
          settlementNotes,
          closeClaim: keepClosed,
          payments: nextPayments,
        });
        setPayments(nextPayments);
        setOutstandingBalance(String(nextOutstanding));
        if (editingPaymentId === entryId) {
          clearDraftPayment();
        }
      },
      'UTR payment entry removed.',
      keepClosed ? 8 : 7,
    );
  }

  async function runAction(fn: () => Promise<void>, successMessage: string, nextStage?: number) {
    setSaving(true);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: 'ok', text: successMessage });
      if (nextStage) setActiveStage(nextStage);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save update.',
      });
    } finally {
      setSaving(false);
    }
  }

  function togglePreAuthDoc(label: string) {
    setPreAuthRequiredDocs((prev) =>
      prev.includes(label)
        ? prev.filter((d) => d !== label)
        : prev.length < FIELD_LIMITS.maxDocs
          ? [...prev, label]
          : prev,
    );
  }

  function addCustomPreAuthDoc() {
    const trimmed = customDoc.trim().slice(0, FIELD_LIMITS.docName);
    if (!trimmed) return;
    if (!preAuthRequiredDocs.includes(trimmed) && preAuthRequiredDocs.length < FIELD_LIMITS.maxDocs) {
      setPreAuthRequiredDocs((prev) => [...prev, trimmed]);
    }
    setCustomDoc('');
  }

  function toggleImagingModality(label: string) {
    setImagingModalities((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label],
    );
  }

  function autoCalcOutstanding(settledStr: string, tdsAmtStr = tdsAmount) {
    const settled = Number(settledStr) || 0;
    const tds = Number(tdsAmtStr) || 0;
    const totalUsed =
      settled > 0 || tds > 0 || utrReference.trim().length > 0
        ? otherGross + settled + tds
        : savedTotalGross;
    setOutstandingBalance(String(Math.max(0, Math.round(referenceCap - totalUsed))));
  }

  function applyTdsPercent(pctStr: string) {
    const raw = Number(pctStr);
    const clampedPct = Number.isFinite(raw) ? Math.max(0, Math.min(20, raw)) : 0;
    setTdsPercent(pctStr === '' ? '' : String(clampedPct));
    const base = remainingBeforeDraft;
    if (base > 0) {
      const calcTds = Math.round((base * clampedPct) / 100);
      const calcNet = Math.max(0, Math.round(base - calcTds));
      setTdsAmount(String(calcTds));
      setSettlementAmount(String(calcNet));
      setOutstandingBalance(
        String(Math.max(0, Math.round(referenceCap - (otherGross + calcNet + calcTds)))),
      );
    }
  }

  async function handleDelete() {
    setSaving(true);
    try {
      await deleteClaim(claim.id);
      onBack();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete claim.',
      });
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Claim Header Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                All Claims
              </button>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-mono text-xs font-semibold text-slate-900">
                {claim.claimNumber}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <StatusLabel status={claim.status} />
            </div>

            <h1 className="text-xl font-bold text-slate-900">
              {claim.patientName}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-mono">{claim.patientId}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.hospital}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.tpaName}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.insuranceCompany}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Admitted {claim.admissionDate}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 shrink-0">
            <div className="text-right">
              <div className="text-xs text-slate-500">Est. / Final Bill</div>
              <div className="text-base font-semibold font-mono tabular-nums text-slate-900">
                {formatINR(claim.finalBillAmount || claim.estimatedClaimAmount)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Approved</div>
              <div className="text-base font-semibold font-mono tabular-nums text-emerald-700">
                {formatINR(claim.finalApprovedAmount || claim.preAuthApprovedAmount)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Settled</div>
              <div className="text-base font-semibold font-mono tabular-nums text-teal-800">
                {formatINR(claim.settlementAmount)}
              </div>
            </div>

            {(claim.finalApprovedAmount > 0 ||
              claim.status === 'FINAL_APPROVAL_APPROVED' ||
              claim.currentStage >= 6) && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPrint('LETTER')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print A4 PDF
                </button>
                <button
                  type="button"
                  onClick={() => openPrint('COURIER_SLIP')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Truck className="w-3.5 h-3.5" />
                  Courier Label
                </button>
              </div>
            )}

            {canDelete && (!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="p-2 text-slate-400 hover:text-red-700 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                title="Delete claim record"
                aria-label="Delete claim record"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 8-Stage Interactive Stepper */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {WORKFLOW_STAGES.map((item) => {
            const isActive = activeStage === item.stage;
            const isCompleted =
              claim.status === 'CLOSED'
                ? true
                : item.stage < claim.currentStage;
            const isCurrent = item.stage === claim.currentStage;

            return (
              <button
                key={item.stage}
                type="button"
                onClick={() => setActiveStage(item.stage)}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-teal-700 text-white border-teal-700'
                    : isCurrent
                      ? 'bg-amber-50/70 text-slate-900 border-amber-300 hover:bg-amber-50'
                      : isCompleted
                        ? 'bg-emerald-50/50 text-slate-900 border-emerald-200 hover:bg-emerald-50'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      isActive ? 'text-teal-100' : 'text-slate-600'
                    }`}
                  >
                    {stageCounts[item.stage] ?? 0}{' '}
                    {(stageCounts[item.stage] ?? 0) === 1 ? 'Case' : 'Cases'}
                  </span>
                  {isCompleted && !isActive && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  )}
                </div>
                <div className="text-xs font-semibold truncate">{item.shortTitle}</div>
              </button>
            );
          })}
        </div>
      </div>

      {claim.status === 'CLOSED' ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-emerald-900">
            <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              <strong>Claim Settled / Closed</strong> —{' '}
              {claim.settlementPayments.length > 1
                ? `${claim.settlementPayments.length} UTRs (`
                : 'UTR '}
              <span className="font-mono">{claim.utrReference || 'Recorded'}</span>
              {claim.settlementPayments.length > 1 ? ')' : ''} · Settled Amount{' '}
              <span className="font-mono font-semibold">{formatINR(claim.settlementAmount)}</span> ·
              Outstanding{' '}
              <span className="font-mono font-semibold">{formatINR(claim.outstandingBalance)}</span>
            </span>
          </div>
          {isAdmin && (
            <span className="text-xs font-medium text-emerald-800 whitespace-nowrap">
              Admin Override Enabled
            </span>
          )}
        </div>
      ) : !isAdmin && !canUpdate ? (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-3.5 flex items-center gap-2.5 text-sm text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            <strong>View-Only Access</strong> — Admin has disabled claim updates for your account.
          </span>
        </div>
      ) : null}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Main Two-Column Stage Form & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
          {/* STAGE 1 */}
          {activeStage === 1 && (
            <div className="space-y-5">
              <div className="border-b border-slate-200 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Patient &amp; Claim Entry
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Patient ID · Hospital · Insurance · TPA · Diagnosis · Admission Date
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Patient ID / UHID
                  </label>
                  <input
                    type="text"
                    value={patientId}
                    disabled={isLocked}
                    onChange={(e) => setPatientId(e.target.value)}
                    maxLength={FIELD_LIMITS.patientId}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Patient Full Name
                  </label>
                  <input
                    type="text"
                    value={patientName}
                    disabled={isLocked}
                    onChange={(e) => setPatientName(e.target.value)}
                    maxLength={FIELD_LIMITS.patientName}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hospital {isHospitalLocked ? '(Assigned Hospital)' : ''}
                  </label>
                  <input
                    type="text"
                    list="ws-hospitals"
                    value={hospital}
                    disabled={isLocked || isHospitalLocked}
                    onChange={(e) => handleHospitalChange(e.target.value)}
                    maxLength={FIELD_LIMITS.hospital}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                  <datalist id="ws-hospitals">
                    {hospitalOptions.map((h) => (
                      <option key={h} value={h} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Insurance Company
                  </label>
                  {hasMappedInsurers ? (
                    <select
                      value={insuranceCompany}
                      disabled={isLocked}
                      onChange={(e) => setInsuranceCompany(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                    >
                      <option value="">Select mapped insurer...</option>
                      {insurerOptions.map((i) => (
                        <option key={i} value={i}>
                          {i}
                        </option>
                      ))}
                      {insuranceCompany && !insurerOptions.includes(insuranceCompany) && (
                        <option value={insuranceCompany}>{insuranceCompany}</option>
                      )}
                    </select>
                  ) : (
                    <>
                      <input
                        type="text"
                        list="ws-insurers"
                        value={insuranceCompany}
                        disabled={isLocked}
                        onChange={(e) => setInsuranceCompany(e.target.value)}
                        maxLength={FIELD_LIMITS.insuranceCompany}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                      <datalist id="ws-insurers">
                        {insurerOptions.map((i) => (
                          <option key={i} value={i} />
                        ))}
                      </datalist>
                    </>
                  )}
                  {hasMappedInsurers && (
                    <p className="text-[11px] text-teal-700 mt-1">
                      Filtered to {insurerOptions.length} insurer(s) mapped to this hospital.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    TPA
                  </label>
                  {hasMappedTpas ? (
                    <select
                      value={tpaName}
                      disabled={isLocked}
                      onChange={(e) => setTpaName(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                    >
                      <option value="">Select mapped TPA...</option>
                      {tpaOptions.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                      {tpaName && !tpaOptions.includes(tpaName) && (
                        <option value={tpaName}>{tpaName}</option>
                      )}
                    </select>
                  ) : (
                    <>
                      <input
                        type="text"
                        list="ws-tpas"
                        value={tpaName}
                        disabled={isLocked}
                        onChange={(e) => setTpaName(e.target.value)}
                        maxLength={FIELD_LIMITS.tpaName}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                      <datalist id="ws-tpas">
                        {tpaOptions.map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </>
                  )}
                  {hasMappedTpas && (
                    <p className="text-[11px] text-teal-700 mt-1">
                      Filtered to {tpaOptions.length} TPA(s) mapped to this hospital.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Admission Date
                  </label>
                  <input
                    type="date"
                    value={admissionDate}
                    disabled={isLocked}
                    onChange={(e) => setAdmissionDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Primary Diagnosis
                  </label>
                  <input
                    type="text"
                    list="ws-diagnoses"
                    value={diagnosis}
                    disabled={isLocked}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    maxLength={FIELD_LIMITS.diagnosis}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                  <datalist id="ws-diagnoses">
                    {diagnosisOptions.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
              </div>

              {!isLocked && (
                <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      runAction(
                        () =>
                          updatePatientEntry(claim.id, currentUserId, {
                            patientId,
                            patientName,
                            hospital,
                            insuranceCompany,
                            tpaName,
                            diagnosis,
                            admissionDate,
                          }),
                        'Patient & Claim Entry updated.',
                        claim.currentStage === 1 ? 2 : undefined,
                      )
                    }
                    className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {saving ? 'Saving...' : 'Save Patient Details'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE 2 */}
          {activeStage === 2 && (
            <div className="space-y-5">
              <div className="border-b border-slate-200 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Pre-Auth Entry
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Policy Holder · Policy No. · Employee / Member ID · Estimated claim amount · Treatment / Procedure · Required documents
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Policy Holder Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rajesh Sharma"
                    value={policyHolderName}
                    disabled={isLocked}
                    onChange={(e) => setPolicyHolderName(e.target.value)}
                    maxLength={FIELD_LIMITS.policyHolderName}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Policy Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. POL-2026-99214"
                    value={policyNumber}
                    disabled={isLocked}
                    onChange={(e) => setPolicyNumber(e.target.value)}
                    maxLength={FIELD_LIMITS.policyNumber}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Employee ID / Member ID
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. EMP-1042 / MEM-8831"
                    value={memberId}
                    disabled={isLocked}
                    onChange={(e) => setMemberId(e.target.value)}
                    maxLength={FIELD_LIMITS.memberId}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estimated Claim Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={estimatedClaimAmount}
                    disabled={isLocked}
                    onChange={(e) => setEstimatedClaimAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Treatment / Procedure
                  </label>
                  <input
                    type="text"
                    value={treatmentProcedure}
                    disabled={isLocked}
                    onChange={(e) => setTreatmentProcedure(e.target.value)}
                    maxLength={FIELD_LIMITS.treatmentProcedure}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">
                  Required Documents ({preAuthRequiredDocs.length}/{FIELD_LIMITS.maxDocs})
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                  {STANDARD_PREAUTH_DOCS.map((docLabel) => (
                    <label
                      key={docLabel}
                      className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={isLocked}
                        checked={preAuthRequiredDocs.includes(docLabel)}
                        onChange={() => togglePreAuthDoc(docLabel)}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                      />
                      <span>{docLabel}</span>
                    </label>
                  ))}
                  {preAuthRequiredDocs
                    .filter((d) => !STANDARD_PREAUTH_DOCS.includes(d))
                    .map((extra) => (
                      <label
                        key={extra}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked
                          onChange={() => togglePreAuthDoc(extra)}
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span>{extra}</span>
                      </label>
                    ))}
                </div>
                {!isLocked && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add custom required document..."
                      value={customDoc}
                      onChange={(e) => setCustomDoc(e.target.value)}
                      maxLength={FIELD_LIMITS.docName}
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={addCustomPreAuthDoc}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Add Document
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pre-Auth Submission Notes
                </label>
                <textarea
                  rows={2}
                  value={preAuthNotes}
                  disabled={isLocked}
                  onChange={(e) => setPreAuthNotes(e.target.value)}
                  maxLength={FIELD_LIMITS.notes}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                />
              </div>

              {!isLocked && (
                <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      runAction(
                        () =>
                          savePreAuthEntry(claim.id, currentUserId, {
                            policyHolderName,
                            policyNumber,
                            memberId,
                            estimatedClaimAmount: Number(estimatedClaimAmount) || 0,
                            treatmentProcedure,
                            preAuthRequiredDocs,
                            preAuthNotes,
                            advanceToReview: false,
                          }),
                        'Pre-Auth Entry saved.',
                      )
                    }
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      runAction(
                        () =>
                          savePreAuthEntry(claim.id, currentUserId, {
                            policyHolderName,
                            policyNumber,
                            memberId,
                            estimatedClaimAmount: Number(estimatedClaimAmount) || 0,
                            treatmentProcedure,
                            preAuthRequiredDocs,
                            preAuthNotes,
                            advanceToReview: true,
                          }),
                        'Pre-Auth submitted to TPA for Review (Stage 3).',
                        3,
                      )
                    }
                    className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Submit Pre-Auth to TPA →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE 3: PRE-AUTH REVIEW */}
          {activeStage === 3 && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Pre-Auth Review – TPA / Insurance Response
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Handle TPA Query & Resubmission loop or record Pre-Auth Approval amount.
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setStage3Branch('QUERY')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      stage3Branch === 'QUERY'
                        ? 'bg-white text-red-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Query Raised
                  </button>
                  <button
                    type="button"
                    onClick={() => setStage3Branch('APPROVED')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      stage3Branch === 'APPROVED'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Approved
                  </button>
                </div>
              </div>

              {stage3Branch === 'QUERY' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                    <span>
                      Current Pre-Auth Query State:{' '}
                      <strong className="text-slate-900">{claim.preAuthQueryStatus}</strong>
                    </span>
                    <span className="font-mono tabular-nums">
                      Resubmission Cycles: {claim.preAuthResubmitCount}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      TPA Query Details / Response & Document Summary *
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Enter TPA query reason or your response & uploaded document details..."
                      value={preAuthQueryNotes}
                      disabled={isLocked}
                      onChange={(e) => setPreAuthQueryNotes(e.target.value)}
                      maxLength={FIELD_LIMITS.notes}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      TPA Query / Portal Reference No.
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. MA-QRY-4920"
                      value={preAuthQueryRef}
                      disabled={isLocked}
                      onChange={(e) => setPreAuthQueryRef(e.target.value)}
                      maxLength={FIELD_LIMITS.refNo}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                    />
                  </div>

                  {!isLocked && (
                    <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={saving || !preAuthQueryNotes.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              updatePreAuthDecision(
                                claim.id,
                                currentUserId,
                                'CASHLESS_WITHDRAWN',
                                preAuthQueryNotes,
                              ),
                            'Pre-Auth marked as Cashless Withdrawn.',
                          )
                        }
                        className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Cashless Withdrawn
                      </button>
                      <button
                        type="button"
                        disabled={saving || !preAuthQueryNotes.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              updatePreAuthDecision(
                                claim.id,
                                currentUserId,
                                'DENIED',
                                preAuthQueryNotes,
                              ),
                            'Pre-Auth marked as Denied (Claim closed).',
                          )
                        }
                        className="px-3 py-2 text-xs font-semibold text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Pre-Auth Denied
                      </button>
                      <button
                        type="button"
                        disabled={saving || !preAuthQueryNotes.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              savePreAuthQueryAction(claim.id, currentUserId, {
                                action: 'RAISE_QUERY',
                                queryNotes: preAuthQueryNotes,
                                currentResubmitCount: claim.preAuthResubmitCount,
                                referenceNo: preAuthQueryRef,
                              }),
                            'Pre-Auth Query Raised logged.',
                          )
                        }
                        className="px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Log Query Raised
                      </button>
                      <button
                        type="button"
                        disabled={saving || !preAuthQueryNotes.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              savePreAuthQueryAction(claim.id, currentUserId, {
                                action: 'RESUBMIT',
                                queryNotes: preAuthQueryNotes,
                                currentResubmitCount: claim.preAuthResubmitCount,
                                referenceNo: preAuthQueryRef,
                              }),
                            'Query response resubmitted to TPA.',
                          )
                        }
                        className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Resubmit to TPA
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Pre-Auth Approval Amount (₹) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000000}
                        value={preAuthApprovedAmount}
                        disabled={isLocked}
                        onChange={(e) => setPreAuthApprovedAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Approval Date
                      </label>
                      <input
                        type="date"
                        value={preAuthApprovalDate}
                        disabled={isLocked}
                        onChange={(e) => setPreAuthApprovalDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Pre-Auth Approval Ref No.
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. VID-PA-77821"
                        value={preAuthApprovalRef}
                        disabled={isLocked}
                        onChange={(e) => setPreAuthApprovalRef(e.target.value)}
                        maxLength={FIELD_LIMITS.refNo}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  {!isLocked && (
                    <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={saving || Number(preAuthApprovedAmount) <= 0}
                        onClick={() =>
                          runAction(
                            () =>
                              approvePreAuth(claim.id, currentUserId, {
                                approvedAmount: Number(preAuthApprovedAmount) || 0,
                                approvalDate: preAuthApprovalDate,
                                approvalRef: preAuthApprovalRef,
                                advanceToDischarge: false,
                              }),
                            'Pre-Auth Approved status updated.',
                          )
                        }
                        className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Record Pre-Auth Approval
                      </button>
                      <button
                        type="button"
                        disabled={saving || Number(preAuthApprovedAmount) <= 0}
                        onClick={() =>
                          runAction(
                            () =>
                              approvePreAuth(claim.id, currentUserId, {
                                approvedAmount: Number(preAuthApprovedAmount) || 0,
                                approvalDate: preAuthApprovalDate,
                                approvalRef: preAuthApprovalRef,
                                advanceToDischarge: true,
                              }),
                            'Pre-Auth Approved & moved to Discharge & Billing (Stage 4).',
                            4,
                          )
                        }
                        className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Approve & Move to Discharge →
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STAGE 4: DISCHARGE & BILLING */}
          {activeStage === 4 && (
            <div className="space-y-5">
              <div className="border-b border-slate-200 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Discharge &amp; Billing
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Final bill · Pharmacy · Investigation · CT / MRI / USG / ECHO · Implant · Discharge summary · Medical records
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Discharge Date
                  </label>
                  <input
                    type="date"
                    value={dischargeDate}
                    disabled={isLocked}
                    onChange={(e) => setDischargeDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Final Bill Total (₹) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={finalBillAmount}
                    disabled={isLocked}
                    onChange={(e) => setFinalBillAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pharmacy (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={pharmacyAmount}
                    disabled={isLocked}
                    onChange={(e) => setPharmacyAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Investigation (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={investigationAmount}
                    disabled={isLocked}
                    onChange={(e) => setInvestigationAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    CT / MRI / USG / ECHO (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={ctMriUsgEchoAmount}
                    disabled={isLocked}
                    onChange={(e) => setCtMriUsgEchoAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Implant (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={implantAmount}
                    disabled={isLocked}
                    onChange={(e) => setImplantAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-8 border border-slate-200 rounded-lg p-3">
                  <div className="text-xs font-medium text-slate-700 mb-2">
                    Imaging Modalities Conducted (CT / MRI / USG / ECHO)
                  </div>
                  <div className="flex flex-wrap gap-4">
                    {IMAGING_MODALITIES.map((mod) => (
                      <label
                        key={mod}
                        className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked={imagingModalities.includes(mod)}
                          onChange={() => toggleImagingModality(mod)}
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span>{mod}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-4 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-500">Ancillary Subtotal</span>
                  <span className="text-sm font-mono font-semibold tabular-nums text-slate-900">
                    {formatINR(
                      (Number(pharmacyAmount) || 0) +
                        (Number(investigationAmount) || 0) +
                        (Number(ctMriUsgEchoAmount) || 0) +
                        (Number(implantAmount) || 0),
                    )}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={dischargeSummaryReady}
                    onChange={(e) => setDischargeSummaryReady(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Discharge Summary Ready
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Signed clinical summary compiled
                    </div>
                  </div>
                </label>
                <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={medicalRecordsReady}
                    onChange={(e) => setMedicalRecordsReady(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Medical Records Verified
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Indoor case sheets, OT notes & stickers
                    </div>
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Notes
                </label>
                <textarea
                  rows={2}
                  value={billingNotes}
                  disabled={isLocked}
                  onChange={(e) => setBillingNotes(e.target.value)}
                  maxLength={FIELD_LIMITS.notes}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                />
              </div>

              {!isLocked && (
                <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      runAction(
                        () => markClaimWithdrawn(claim.id, currentUserId, 4, 'Cashless Withdrawn at Stage 4 (Discharge & Billing)'),
                        'Claim marked as Cashless Withdrawn.',
                      )
                    }
                    className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Cashless Withdrawn
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      runAction(
                        () =>
                          saveDischargeBilling(claim.id, currentUserId, {
                            dischargeDate,
                            finalBillAmount: Number(finalBillAmount) || 0,
                            pharmacyAmount: Number(pharmacyAmount) || 0,
                            investigationAmount: Number(investigationAmount) || 0,
                            ctMriUsgEchoAmount: Number(ctMriUsgEchoAmount) || 0,
                            implantAmount: Number(implantAmount) || 0,
                            imagingModalities,
                            dischargeSummaryReady,
                            medicalRecordsReady,
                            billingNotes,
                            advanceToFinalReview: false,
                          }),
                        'Discharge & Billing details saved.',
                      )
                    }
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Save Billing Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving || Number(finalBillAmount) <= 0}
                    onClick={() =>
                      runAction(
                        () =>
                          saveDischargeBilling(claim.id, currentUserId, {
                            dischargeDate,
                            finalBillAmount: Number(finalBillAmount) || 0,
                            pharmacyAmount: Number(pharmacyAmount) || 0,
                            investigationAmount: Number(investigationAmount) || 0,
                            ctMriUsgEchoAmount: Number(ctMriUsgEchoAmount) || 0,
                            implantAmount: Number(implantAmount) || 0,
                            imagingModalities,
                            dischargeSummaryReady,
                            medicalRecordsReady,
                            billingNotes,
                            advanceToFinalReview: true,
                          }),
                        'Final Bill submitted for TPA Final Approval (Stage 5).',
                        5,
                      )
                    }
                    className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Submit for Final Approval →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE 5: FINAL APPROVAL */}
          {activeStage === 5 && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Final Approval – TPA / Insurance Response
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Resolve any final billing queries or record Final Approved Amount.
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setStage5Branch('QUERY')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      stage5Branch === 'QUERY'
                        ? 'bg-white text-red-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Query Raised
                  </button>
                  <button
                    type="button"
                    onClick={() => setStage5Branch('APPROVED')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      stage5Branch === 'APPROVED'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Approved
                  </button>
                </div>
              </div>

              {stage5Branch === 'QUERY' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                    <span>
                      Final Query State:{' '}
                      <strong className="text-slate-900">{claim.finalQueryStatus}</strong>
                    </span>
                    <span className="font-mono tabular-nums">
                      Resubmission Cycles: {claim.finalResubmitCount}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Final Approval Query / Response Summary *
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Describe TPA billing query or response documents..."
                      value={finalQueryNotes}
                      disabled={isLocked}
                      onChange={(e) => setFinalQueryNotes(e.target.value)}
                      maxLength={FIELD_LIMITS.notes}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Query Reference No.
                    </label>
                    <input
                      type="text"
                      value={finalQueryRef}
                      disabled={isLocked}
                      onChange={(e) => setFinalQueryRef(e.target.value)}
                      maxLength={FIELD_LIMITS.refNo}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                    />
                  </div>

                  {!isLocked && (
                    <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={saving || !finalQueryNotes.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              saveFinalQueryAction(claim.id, currentUserId, {
                                action: 'RAISE_QUERY',
                                queryNotes: finalQueryNotes,
                                currentResubmitCount: claim.finalResubmitCount,
                                referenceNo: finalQueryRef,
                              }),
                            'Final Approval Query Raised logged.',
                          )
                        }
                        className="px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Log Query Raised
                      </button>
                      <button
                        type="button"
                        disabled={saving || !finalQueryNotes.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              saveFinalQueryAction(claim.id, currentUserId, {
                                action: 'RESUBMIT',
                                queryNotes: finalQueryNotes,
                                currentResubmitCount: claim.finalResubmitCount,
                                referenceNo: finalQueryRef,
                              }),
                            'Final query response resubmitted to TPA.',
                          )
                        }
                        className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Resubmit to TPA
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                (() => {
                  const totalBillNum = Math.max(0, Number(finalTotalBillAmount) || 0);
                  const discountNum = Math.max(0, Number(finalDiscount) || 0);
                  const coPayNum = Math.max(0, Number(finalCoPay) || 0);
                  const deductiblesNum = Math.max(0, Number(finalDeductibles) || 0);
                  const otherDedNum = Math.max(0, Number(finalOtherDeductions) || 0);
                  const totalDeductionsNum = discountNum + coPayNum + deductiblesNum + otherDedNum;
                  const netCalculatedNum = Math.max(
                    0,
                    Math.round((totalBillNum - totalDeductionsNum) * 100) / 100,
                  );
                  const approvedNum = Math.max(0, Number(finalApprovedAmount) || 0);
                  const hasVariance =
                    totalBillNum > 0 && Math.abs(netCalculatedNum - approvedNum) > 0.5;

                  const syncNetFromBifurcation = (next: {
                    bill?: string;
                    disc?: string;
                    copay?: string;
                    ded?: string;
                    other?: string;
                  }) => {
                    const b = Math.max(0, Number(next.bill ?? finalTotalBillAmount) || 0);
                    const d = Math.max(0, Number(next.disc ?? finalDiscount) || 0);
                    const c = Math.max(0, Number(next.copay ?? finalCoPay) || 0);
                    const dd = Math.max(0, Number(next.ded ?? finalDeductibles) || 0);
                    const o = Math.max(0, Number(next.other ?? finalOtherDeductions) || 0);
                    if (b > 0) {
                      setFinalApprovedAmount(
                        String(Math.max(0, Math.round((b - (d + c + dd + o)) * 100) / 100)),
                      );
                    }
                  };

                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="block text-xs font-medium text-slate-700">
                              Total Bill Amount (₹)
                            </label>
                            {!isLocked &&
                              claim.finalBillAmount > 0 &&
                              totalBillNum !== claim.finalBillAmount && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextBill = String(claim.finalBillAmount);
                                    setFinalTotalBillAmount(nextBill);
                                    syncNetFromBifurcation({ bill: nextBill });
                                  }}
                                  className="text-[10px] font-medium text-teal-700 hover:underline cursor-pointer whitespace-nowrap"
                                >
                                  Use Discharge Bill
                                </button>
                              )}
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={100000000}
                            value={finalTotalBillAmount}
                            disabled={isLocked}
                            onChange={(e) => {
                              setFinalTotalBillAmount(e.target.value);
                              syncNetFromBifurcation({ bill: e.target.value });
                            }}
                            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                          />
                          {claim.finalBillAmount > 0 && (
                            <p className="text-[11px] text-slate-500 mt-1">
                              Discharge submitted: {formatINR(claim.finalBillAmount)}
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Final Approved Amount (₹) *
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100000000}
                            value={finalApprovedAmount}
                            disabled={isLocked}
                            onChange={(e) => setFinalApprovedAmount(e.target.value)}
                            className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold text-emerald-800 border border-slate-200 rounded-lg disabled:bg-slate-50"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Final Approval Date
                          </label>
                          <input
                            type="date"
                            value={finalApprovalDate}
                            disabled={isLocked}
                            onChange={(e) => setFinalApprovalDate(e.target.value)}
                            className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Final Approval Ref No.
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. PHS-FA-33104"
                            value={finalApprovalRef}
                            disabled={isLocked}
                            onChange={(e) => setFinalApprovalRef(e.target.value)}
                            maxLength={FIELD_LIMITS.refNo}
                            className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                          />
                        </div>
                      </div>

                      {/* TPA / Insurance Deduction Bifurcation */}
                      <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-semibold text-slate-900">
                              TPA / Insurance Deduction Bifurcation
                            </h3>
                            <p className="text-[11px] text-slate-500">
                              Itemized deductions applied against the submitted Discharge Final Bill
                            </p>
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-700">
                            Total Deductions:{' '}
                            <strong className="text-red-700">
                              {formatINR(totalDeductionsNum)}
                            </strong>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Discount (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100000000}
                              placeholder="0"
                              value={finalDiscount}
                              disabled={isLocked}
                              onChange={(e) => {
                                setFinalDiscount(e.target.value);
                                syncNetFromBifurcation({ disc: e.target.value });
                              }}
                              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Co-Pay (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100000000}
                              placeholder="0"
                              value={finalCoPay}
                              disabled={isLocked}
                              onChange={(e) => {
                                setFinalCoPay(e.target.value);
                                syncNetFromBifurcation({ copay: e.target.value });
                              }}
                              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Deductibles (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100000000}
                              placeholder="0"
                              value={finalDeductibles}
                              disabled={isLocked}
                              onChange={(e) => {
                                setFinalDeductibles(e.target.value);
                                syncNetFromBifurcation({ ded: e.target.value });
                              }}
                              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Other Deductions (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100000000}
                              placeholder="0"
                              value={finalOtherDeductions}
                              disabled={isLocked}
                              onChange={(e) => {
                                setFinalOtherDeductions(e.target.value);
                                syncNetFromBifurcation({ other: e.target.value });
                              }}
                              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                            />
                          </div>
                        </div>

                        {/* Live Bifurcation Summary Strip */}
                        <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                          <div>
                            <span className="text-[11px] text-slate-500 block">Total Bill</span>
                            <span className="font-mono font-semibold tabular-nums text-slate-900">
                              {formatINR(totalBillNum)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Discount</span>
                            <span className="font-mono font-medium tabular-nums text-slate-700">
                              -{formatINR(discountNum)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Co-Pay</span>
                            <span className="font-mono font-medium tabular-nums text-slate-700">
                              -{formatINR(coPayNum)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Deductibles</span>
                            <span className="font-mono font-medium tabular-nums text-slate-700">
                              -{formatINR(deductiblesNum)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Other Ded.</span>
                            <span className="font-mono font-medium tabular-nums text-slate-700">
                              -{formatINR(otherDedNum)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Net Approved</span>
                            <span className="font-mono font-semibold tabular-nums text-emerald-700">
                              {formatINR(netCalculatedNum)}
                            </span>
                          </div>
                        </div>

                        {hasVariance && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-[11px] text-amber-800">
                            <span>
                              Bill minus deductions ({formatINR(netCalculatedNum)}) differs from
                              Final Approved Amount ({formatINR(approvedNum)}) by{' '}
                              <strong className="font-mono">
                                {formatINR(Math.abs(netCalculatedNum - approvedNum))}
                              </strong>
                              .
                            </span>
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => setFinalApprovedAmount(String(netCalculatedNum))}
                                className="font-semibold text-amber-900 underline cursor-pointer whitespace-nowrap"
                              >
                                Sync to {formatINR(netCalculatedNum)}
                              </button>
                            )}
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Deduction Bifurcation / Disallowance Remarks
                          </label>
                          <textarea
                            rows={2}
                            placeholder="e.g. Non-medical consumables ₹2,200; Room rent capping ₹1,800; Hospital MOU discount ₹5,000..."
                            value={finalDeductionNotes}
                            disabled={isLocked}
                            onChange={(e) => setFinalDeductionNotes(e.target.value)}
                            maxLength={FIELD_LIMITS.notes}
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:bg-slate-100"
                          />
                        </div>
                      </div>

                      {!isLocked && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                          <div>
                            {(claim.finalApprovedAmount > 0 ||
                              claim.status === 'FINAL_APPROVAL_APPROVED' ||
                              claim.currentStage >= 6) && (
                              <button
                                type="button"
                                onClick={() => openPrint('LETTER')}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Print A4 Final Approval PDF
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap justify-end gap-3">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                runAction(
                                  () => markClaimWithdrawn(claim.id, currentUserId, 5, 'Cashless Withdrawn at Stage 5 (Final Approval Review)'),
                                  'Claim marked as Cashless Withdrawn.',
                                )
                              }
                              className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Cashless Withdrawn
                            </button>
                            <button
                              type="button"
                              disabled={saving || Number(finalApprovedAmount) <= 0}
                              onClick={() =>
                                runAction(
                                  () =>
                                    approveFinalClaim(claim.id, currentUserId, {
                                      totalBillAmount: totalBillNum,
                                      discount: discountNum,
                                      coPay: coPayNum,
                                      deductibles: deductiblesNum,
                                      otherDeductions: otherDedNum,
                                      deductionNotes: finalDeductionNotes,
                                      approvedAmount: Number(finalApprovedAmount) || 0,
                                      approvalDate: finalApprovalDate,
                                      approvalRef: finalApprovalRef,
                                      advanceToDispatch: false,
                                    }),
                                  'Final Approval & deduction bifurcation recorded. You can now print the A4 Cover Letter PDF.',
                                )
                              }
                              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Record Final Approval
                            </button>
                            <button
                              type="button"
                              disabled={saving || Number(finalApprovedAmount) <= 0}
                              onClick={() =>
                                runAction(
                                  () =>
                                    approveFinalClaim(claim.id, currentUserId, {
                                      totalBillAmount: totalBillNum,
                                      discount: discountNum,
                                      coPay: coPayNum,
                                      deductibles: deductiblesNum,
                                      otherDeductions: otherDedNum,
                                      deductionNotes: finalDeductionNotes,
                                      approvedAmount: Number(finalApprovedAmount) || 0,
                                      approvalDate: finalApprovalDate,
                                      approvalRef: finalApprovalRef,
                                      advanceToDispatch: true,
                                    }),
                                  'Final Approval recorded & moved to Document Dispatch (Stage 6).',
                                  6,
                                )
                              }
                              className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Approve &amp; Dispatch Docs →
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()
              )}
            </div>
          )}

          {/* STAGE 6: DOCUMENT DISPATCH */}
          {activeStage === 6 && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Documents Send To TPA / Insurance Company
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Choose dispatch channel: By Portal (upload & resubmit) or By Courier (POD tracking).
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setDispatchTab('PORTAL')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      dispatchTab === 'PORTAL'
                        ? 'bg-white text-sky-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    By Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispatchTab('COURIER')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      dispatchTab === 'COURIER'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Truck className="w-3.5 h-3.5" />
                    By Courier
                  </button>
                </div>
              </div>

              {dispatchTab === 'PORTAL' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Portal Upload Reference / Batch ID *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. CARE-PORTAL-90211"
                        value={portalDocRef}
                        disabled={isLocked}
                        onChange={(e) => setPortalDocRef(e.target.value)}
                        maxLength={FIELD_LIMITS.portalDocRef}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Upload Date
                      </label>
                      <input
                        type="date"
                        value={portalUploadDate}
                        disabled={isLocked}
                        onChange={(e) => setPortalUploadDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Portal Status
                      </label>
                      <select
                        value={portalQueryStatus}
                        disabled={isLocked}
                        onChange={(e) => setPortalQueryStatus(e.target.value as PortalQueryStatus)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                      >
                        <option value="UPLOADED">Uploaded to Portal</option>
                        <option value="RESUBMIT_NEEDED">Resubmission Needed</option>
                        <option value="RESOLVED">Resolved / Verified</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Portal Dispatch Notes (Resubmit cycles: {claim.portalResubmitCount})
                    </label>
                    <textarea
                      rows={2}
                      value={dispatchNotes}
                      disabled={isLocked}
                      onChange={(e) => setDispatchNotes(e.target.value)}
                      maxLength={FIELD_LIMITS.notes}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                    />
                  </div>

                  {!isLocked && (
                    <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={saving || !portalDocRef.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              savePortalDispatch(claim.id, currentUserId, {
                                portalDocRef,
                                portalUploadDate,
                                portalQueryStatus,
                                currentResubmitCount: claim.portalResubmitCount,
                                isResubmit: portalQueryStatus === 'RESUBMIT_NEEDED',
                                dispatchNotes,
                                advanceToSettlement: false,
                              }),
                            'Portal dispatch recorded.',
                          )
                        }
                        className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Save Portal Upload
                      </button>
                      <button
                        type="button"
                        disabled={saving || !portalDocRef.trim()}
                        onClick={() =>
                          runAction(
                            () =>
                              savePortalDispatch(claim.id, currentUserId, {
                                portalDocRef,
                                portalUploadDate,
                                portalQueryStatus: 'RESOLVED',
                                currentResubmitCount: claim.portalResubmitCount,
                                isResubmit: true,
                                dispatchNotes,
                                advanceToSettlement: true,
                              }),
                            'Portal docs verified & moved to Settlement Management (Stage 7).',
                            7,
                          )
                        }
                        className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Proceed to Settlement →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        POD No. *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. BLUDART-774129804"
                        value={courierPodNo}
                        disabled={isLocked}
                        onChange={(e) => setCourierPodNo(e.target.value)}
                        maxLength={FIELD_LIMITS.refNo}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Courier Date *
                      </label>
                      <input
                        type="date"
                        value={courierDate}
                        disabled={isLocked}
                        onChange={(e) => setCourierDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Courier Name *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Blue Dart / DTDC"
                        value={courierName}
                        disabled={isLocked}
                        onChange={(e) => setCourierName(e.target.value)}
                        maxLength={FIELD_LIMITS.courierName}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Physical Packet Contents / Dispatch Notes
                    </label>
                    <textarea
                      rows={2}
                      value={dispatchNotes}
                      disabled={isLocked}
                      onChange={(e) => setDispatchNotes(e.target.value)}
                      maxLength={FIELD_LIMITS.notes}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                    />
                  </div>

                  {!isLocked && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => openPrint('COURIER_SLIP')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print Courier Packing Slip
                      </button>
                      <div className="flex flex-wrap justify-end gap-3">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            runAction(
                              () => markClaimWithdrawn(claim.id, currentUserId, 6, 'Cashless Withdrawn at Stage 6 (Document Dispatch)'),
                              'Claim marked as Cashless Withdrawn.',
                            )
                          }
                          className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Cashless Withdrawn
                        </button>
                        <button
                          type="button"
                          disabled={saving || !courierPodNo.trim() || !courierName.trim()}
                          onClick={() =>
                            runAction(
                              () =>
                                saveCourierDispatch(claim.id, currentUserId, {
                                  courierPodNo,
                                  courierDate,
                                  courierName,
                                  dispatchNotes,
                                  advanceToSettlement: false,
                                }),
                              'Courier POD details saved.',
                            )
                          }
                          className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Save Courier POD
                        </button>
                        <button
                          type="button"
                          disabled={saving || !courierPodNo.trim() || !courierName.trim()}
                          onClick={() =>
                            runAction(
                              () =>
                                saveCourierDispatch(claim.id, currentUserId, {
                                  courierPodNo,
                                  courierDate,
                                  courierName,
                                  dispatchNotes,
                                  advanceToSettlement: true,
                                }),
                              'Courier dispatched & moved to Settlement Management (Stage 7).',
                              7,
                            )
                          }
                          className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Dispatch & Move to Settlement →
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STAGE 7 / 8: SETTLEMENT MANAGEMENT */}
          {(activeStage === 7 || activeStage === 8) && (
            <div className="space-y-5">
              <div className="border-b border-slate-200 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Settlement Management &amp; Closure
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Multiple UTR payment tranches · TDS deduction (0%–20%) · Payment date · Outstanding balance
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs">
                <div>
                  <span className="text-slate-500 block">Final Bill Billed</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 text-sm">
                    {formatINR(claim.finalBillAmount)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Final Approved</span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 text-sm">
                    {formatINR(claim.finalApprovedAmount || claim.preAuthApprovedAmount)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Settled (Net + TDS)</span>
                  <span className="font-mono font-semibold tabular-nums text-teal-800 text-sm">
                    {formatINR(savedTotalGross)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Remaining Payable</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 text-sm">
                    {formatINR(Math.max(0, Math.round(referenceCap - savedTotalGross)))}
                  </span>
                </div>
              </div>

              {/* Recorded UTR Payments Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Recorded UTR Payments ({payments.length}/20)
                  </span>
                  {payments.length > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-slate-600">
                      Net {formatINR(savedTotalNet)} · TDS {formatINR(savedTotalTds)}
                    </span>
                  )}
                </div>

                {payments.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-slate-500 bg-white">
                    No UTR payment tranches recorded yet. Add a UTR entry below.
                  </div>
                ) : (
                  <div className="overflow-x-auto bg-white">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/50">
                          <th className="py-2 px-3 font-medium">#</th>
                          <th className="py-2 px-3 font-medium">UTR / NEFT Ref</th>
                          <th className="py-2 px-3 font-medium">Date</th>
                          <th className="py-2 px-3 font-medium text-right">TDS</th>
                          <th className="py-2 px-3 font-medium text-right">Net Received</th>
                          <th className="py-2 px-3 font-medium text-right">Total (Net+TDS)</th>
                          {!isLocked && <th className="py-2 px-3 font-medium text-right">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {payments.map((entry, idx) => {
                          const isEditing = editingPaymentId === entry.id;
                          return (
                            <tr
                              key={entry.id}
                              className={isEditing ? 'bg-teal-50/60' : 'hover:bg-slate-50/60'}
                            >
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-medium text-slate-900">
                                {entry.utrReference || '—'}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                                {entry.paymentDate || '—'}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                                {formatINR(entry.tdsAmount)}
                                {entry.tdsPercent > 0 && (
                                  <span className="text-[11px] text-slate-400 ml-1">
                                    ({entry.tdsPercent}%)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-teal-800">
                                {formatINR(entry.netAmount)}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-medium text-slate-900">
                                {formatINR(entry.netAmount + entry.tdsAmount)}
                              </td>
                              {!isLocked && (
                                <td className="py-2.5 px-3 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => startEditPayment(entry)}
                                      title="Edit UTR entry"
                                      aria-label="Edit UTR entry"
                                      className="p-1 text-slate-500 hover:text-teal-800 hover:bg-teal-50 rounded transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => void handleRemoveUtrEntry(entry.id)}
                                      title="Remove UTR entry"
                                      aria-label="Remove UTR entry"
                                      className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                          <td colSpan={3} className="py-2 px-3">
                            Combined Total ({payments.length}{' '}
                            {payments.length === 1 ? 'UTR' : 'UTRs'})
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right">
                            {formatINR(savedTotalTds)}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-teal-800">
                            {formatINR(savedTotalNet)}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right">
                            {formatINR(savedTotalGross)}
                          </td>
                          {!isLocked && <td />}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              {/* Add / Edit UTR Tranche Panel */}
              {!isLocked && (
                <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-slate-800 block">
                        {editingPaymentId
                          ? 'Edit UTR Payment Entry'
                          : payments.length > 0
                            ? `Add UTR Entry #${payments.length + 1}`
                            : 'Add UTR Payment Entry & TDS Calculator'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Quick TDS % applies on remaining payable ({formatINR(remainingBeforeDraft)})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[0, 2, 5, 10, 15, 20].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => applyTdsPercent(String(pct))}
                          className={`px-2 py-1 text-[11px] font-mono font-semibold rounded border cursor-pointer transition-colors ${
                            Number(tdsPercent) === pct && settlementAmount !== ''
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                      {editingPaymentId && (
                        <button
                          type="button"
                          onClick={clearDraftPayment}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        TDS % (0–20%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={0.5}
                        value={tdsPercent}
                        onChange={(e) => applyTdsPercent(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        TDS Deducted (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={settlementMaxCap > 0 ? settlementMaxCap : 100000000}
                        value={tdsAmount}
                        onChange={(e) => {
                          setTdsAmount(e.target.value);
                          autoCalcOutstanding(settlementAmount, e.target.value);
                        }}
                        className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border rounded-lg ${
                          exceedsFinalBill
                            ? 'border-red-400 focus:outline-none focus:ring-2 focus:ring-red-500/20'
                            : 'border-slate-200'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Net Received for this UTR (₹) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={settlementMaxCap > 0 ? settlementMaxCap : 100000000}
                        placeholder="e.g. 50000"
                        value={settlementAmount}
                        onChange={(e) => {
                          setSettlementAmount(e.target.value);
                          autoCalcOutstanding(e.target.value, tdsAmount);
                        }}
                        className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border rounded-lg ${
                          exceedsFinalBill
                            ? 'border-red-400 focus:outline-none focus:ring-2 focus:ring-red-500/20'
                            : 'border-slate-200'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Payment Date *
                      </label>
                      <input
                        type="date"
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        UTR / NEFT Reference No. *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. HDFCN26346891204"
                        value={utrReference}
                        onChange={(e) => setUtrReference(e.target.value)}
                        maxLength={100}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <button
                        type="button"
                        disabled={
                          saving ||
                          !draftIsValid ||
                          exceedsFinalBill ||
                          (!editingPaymentId && payments.length >= 20)
                        }
                        onClick={() => void handleSaveUtrEntry()}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {editingPaymentId ? 'Update UTR Entry' : 'Add UTR Entry'}
                      </button>
                    </div>
                  </div>

                  {exceedsFinalBill && (
                    <div className="px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 font-medium">
                      Total settlement across all UTRs (Net + TDS: {formatINR(projectedGross)}) cannot
                      exceed Final Bill Amount ({formatINR(settlementMaxCap)}).
                    </div>
                  )}

                  {hasDraftInput && !draftIsValid && (
                    <div className="px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800 font-medium">
                      Enter both UTR Reference No. and Net Received amount (&gt; 0) to include this
                      UTR entry.
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Outstanding Balance (₹)
                    </label>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => autoCalcOutstanding(settlementAmount, tdsAmount)}
                        className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                      >
                        Auto-calculate
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    value={outstandingBalance}
                    disabled={isLocked}
                    onChange={(e) => setOutstandingBalance(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Settlement Reconciliation Notes (TDS, Co-pay, Non-payable deductions)
                  </label>
                  <textarea
                    rows={2}
                    value={settlementNotes}
                    disabled={isLocked}
                    onChange={(e) => setSettlementNotes(e.target.value)}
                    maxLength={FIELD_LIMITS.notes}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>

              {!isLocked && (
                <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving || exceedsFinalBill || (hasDraftInput && !draftIsValid)}
                    onClick={() => {
                      const nextPayments = buildEffectivePayments();
                      const nextNet = nextPayments.reduce((s, p) => s + p.netAmount, 0);
                      const nextTds = nextPayments.reduce((s, p) => s + p.tdsAmount, 0);
                      void runAction(
                        async () => {
                          await saveSettlement(claim.id, currentUserId, {
                            settlementAmount: nextNet,
                            tdsPercent: 0,
                            tdsAmount: nextTds,
                            paymentDate,
                            utrReference,
                            outstandingBalance: Number(outstandingBalance) || 0,
                            settlementNotes,
                            closeClaim: false,
                            payments: nextPayments,
                          });
                          setPayments(nextPayments);
                          clearDraftPayment();
                        },
                        'Settlement details saved (Pending Closure).',
                        7,
                      );
                    }}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Save Partial / Pending
                  </button>
                  <button
                    type="button"
                    disabled={
                      saving ||
                      exceedsFinalBill ||
                      (hasDraftInput && !draftIsValid) ||
                      projectedNet <= 0 ||
                      buildEffectivePayments().every((p) => !p.utrReference.trim())
                    }
                    onClick={() => {
                      const nextPayments = buildEffectivePayments();
                      const nextNet = nextPayments.reduce((s, p) => s + p.netAmount, 0);
                      const nextTds = nextPayments.reduce((s, p) => s + p.tdsAmount, 0);
                      void runAction(
                        async () => {
                          await saveSettlement(claim.id, currentUserId, {
                            settlementAmount: nextNet,
                            tdsPercent: 0,
                            tdsAmount: nextTds,
                            paymentDate,
                            utrReference,
                            outstandingBalance: Number(outstandingBalance) || 0,
                            settlementNotes,
                            closeClaim: true,
                            payments: nextPayments,
                          });
                          setPayments(nextPayments);
                          clearDraftPayment();
                        },
                        'Claim marked as Settled / Closed.',
                        8,
                      );
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileCheck2 className="w-4 h-4" />
                    End – Mark Claim Settled / Closed
                  </button>
                </div>
              )}
            </div>
          )}
          </div>

          <ClaimDocumentsPanel
            claimId={claim.id}
            currentUserId={currentUserId}
            activeStage={activeStage}
            documents={documents}
            isLocked={isLocked}
          />
        </div>

        {/* Right Panel: Immutable Workflow & Query Audit Trail */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Workflow & TPA Audit Log
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Chronological record of queries, resubmissions, approvals, and payments
            </p>
          </div>

          {!isLocked && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualNote.trim()) return;
                void runAction(
                  async () => {
                    await addClaimNote(claim.id, currentUserId, activeStage, manualNote);
                    setManualNote('');
                  },
                  'Coordinator note logged.',
                );
              }}
              className="space-y-2"
            >
              <textarea
                rows={2}
                placeholder="Log a TPA follow-up note or phone call update..."
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                maxLength={FIELD_LIMITS.summary}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
              <button
                type="submit"
                disabled={saving || !manualNote.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                Add Log Entry
              </button>
            </form>
          )}

          <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto pr-1">
            {eventsLoading ? (
              <div className="py-6 text-xs text-slate-400">Loading timeline...</div>
            ) : events.length === 0 ? (
              <div className="py-6 text-xs text-slate-500">No workflow events logged yet.</div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono font-semibold text-teal-800">
                      Stage 0{ev.stage} · {ev.eventType.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono tabular-nums">
                      {ev.createdAt?.toDate
                        ? ev.createdAt.toDate().toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                          })
                        : 'Now'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{ev.summary}</p>
                  {(ev.referenceNo || ev.amount > 0) && (
                    <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                      {ev.referenceNo && <span>Ref: {ev.referenceNo}</span>}
                      {ev.referenceNo && ev.amount > 0 && <span aria-hidden="true">·</span>}
                      {ev.amount > 0 && <span>{formatINR(ev.amount)}</span>}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {showPrintModal && (
        <FinalApprovalPrintModal
          claim={claim}
          masters={masters}
          documents={documents}
          initialMode={printMode}
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
}
