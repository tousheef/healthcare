import type { Timestamp } from 'firebase/firestore';

export type ClaimStatus =
  | 'PATIENT_ENTRY'
  | 'PRE_AUTH_PENDING'
  | 'PRE_AUTH_QUERY'
  | 'PRE_AUTH_APPROVED'
  | 'DISCHARGE_BILLING'
  | 'FINAL_APPROVAL_PENDING'
  | 'FINAL_APPROVAL_QUERY'
  | 'FINAL_APPROVAL_APPROVED'
  | 'DOCS_DISPATCHED_PORTAL'
  | 'DOCS_DISPATCHED_COURIER'
  | 'SETTLEMENT_PENDING'
  | 'CASHLESS_WITHDRAWN'
  | 'DENIED'
  | 'CLOSED';

export type QueryStatus = 'NONE' | 'QUERY_RAISED' | 'RESUBMITTED' | 'APPROVED' | 'CASHLESS_WITHDRAWN' | 'DENIED';
export type PortalQueryStatus = 'NONE' | 'UPLOADED' | 'RESUBMIT_NEEDED' | 'RESOLVED';
export type DispatchMode = 'NONE' | 'PORTAL' | 'COURIER';

export type ClaimEventType =
  | 'CLAIM_CREATED'
  | 'PRE_AUTH_SUBMITTED'
  | 'PRE_AUTH_QUERY_RAISED'
  | 'PRE_AUTH_RESUBMITTED'
  | 'PRE_AUTH_APPROVED'
  | 'DISCHARGE_BILLED'
  | 'FINAL_QUERY_RAISED'
  | 'FINAL_RESUBMITTED'
  | 'FINAL_APPROVED'
  | 'DOCS_SENT_PORTAL'
  | 'PORTAL_RESUBMITTED'
  | 'DOCS_SENT_COURIER'
  | 'SETTLEMENT_RECORDED'
  | 'CLAIM_CLOSED'
  | 'NOTE_ADDED';

export interface ClaimRecord {
  id: string;
  ownerId: string;
  claimNumber: string;
  currentStage: number; // 1 to 8
  status: ClaimStatus;

  // Stage 1: Patient & Claim Entry
  patientId: string;
  patientName: string;
  hospital: string;
  attendingDoctor: string;
  insuranceCompany: string;
  tpaName: string;
  diagnosis: string;
  admissionDate: string; // YYYY-MM-DD

  // Stage 2: Pre-Auth Entry
  policyHolderName: string;
  policyNumber: string;
  memberId: string;
  estimatedClaimAmount: number;
  treatmentProcedure: string;
  preAuthRequiredDocs: string[];
  preAuthNotes: string;

  // Stage 3: Pre-Auth Review – TPA / Insurance Response
  preAuthQueryStatus: QueryStatus;
  preAuthQueryNotes: string;
  preAuthResubmitCount: number;
  preAuthApprovedAmount: number;
  preAuthApprovalDate: string;
  preAuthApprovalRef: string;

  // Stage 4: Discharge & Billing
  dischargeDate: string;
  finalBillAmount: number;
  pharmacyAmount: number;
  investigationAmount: number;
  ctMriUsgEchoAmount: number;
  implantAmount: number;
  imagingModalities: string[];
  dischargeSummaryReady: boolean;
  medicalRecordsReady: boolean;
  billingNotes: string;

  // Stage 5: Final Approval – TPA / Insurance Response
  finalQueryStatus: QueryStatus;
  finalQueryNotes: string;
  finalResubmitCount: number;
  finalTotalBillAmount: number;
  finalDiscount: number;
  finalCoPay: number;
  finalDeductibles: number;
  finalOtherDeductions: number;
  finalDeductionNotes: string;
  finalApprovedAmount: number;
  finalApprovalDate: string;
  finalApprovalRef: string;

  // Stage 6: Documents Send To TPA / Insurance Company
  dispatchMode: DispatchMode;
  portalDocRef: string;
  portalUploadDate: string;
  portalQueryStatus: PortalQueryStatus;
  portalResubmitCount: number;
  courierPodNo: string;
  courierDate: string;
  courierName: string;
  dispatchNotes: string;

  // Stage 7/8: Settlement Management & End State
  settlementAmount: number;
  tdsPercent: number;
  tdsAmount: number;
  paymentDate: string;
  utrReference: string;
  outstandingBalance: number;
  settlementNotes: string;
  closedAt: string;
  settlementPayments: SettlementPaymentEntry[];

  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SettlementPaymentEntry {
  id: string;
  utrReference: string;
  paymentDate: string;
  netAmount: number;
  tdsPercent: number;
  tdsAmount: number;
  notes?: string;
}

export interface ClaimEventRecord {
  id: string;
  claimId: string;
  ownerId: string;
  stage: number;
  eventType: ClaimEventType;
  summary: string;
  referenceNo: string;
  amount: number;
  createdAt?: Timestamp | null;
}

export interface ClaimDocumentRecord {
  id: string;
  claimId: string;
  ownerId: string;
  stage: number;
  docCategory: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  notes: string;
  createdAt?: Timestamp | null;
}

export type MasterCategory = 'INSURANCE' | 'TPA' | 'HOSPITAL' | 'DIAGNOSIS' | 'DOCTOR' | 'TREATMENT';

export interface MasterItem {
  id: string;
  category: MasterCategory;
  name: string;
  code: string;
  contactPerson: string;
  address: string;
  phone: string;
  email: string;
  mappedInsurers?: string[];
  mappedTpas?: string[];
  mappedDiagnosis?: string[];
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type UserAccessStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface UserClaimPermissions {
  canView: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}

export const DEFAULT_USER_PERMISSIONS: UserClaimPermissions = {
  canView: true,
  canUpdate: true,
  canDelete: false,
};

export interface UserProfile {
  uid: string;
  displayName: string;
  role: 'coordinator' | 'admin';
  accessStatus?: UserAccessStatus;
  assignedHospital: string;
  assignmentId?: string;
  permissions?: UserClaimPermissions;
  email?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserAssignmentRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  assignedHospital: string;
  role: 'coordinator' | 'admin';
  permissions?: UserClaimPermissions;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const WORKFLOW_STAGES = [
  { stage: 1, shortTitle: 'Patient & Claim', fullTitle: 'Patient & Claim Entry' },
  { stage: 2, shortTitle: 'Pre-Auth Entry', fullTitle: 'Pre-Auth Entry' },
  { stage: 3, shortTitle: 'Pre-Auth Review', fullTitle: 'Pre-Auth Review – TPA / Insurance Response' },
  { stage: 4, shortTitle: 'Discharge & Billing', fullTitle: 'Discharge & Billing' },
  { stage: 5, shortTitle: 'Final Approval', fullTitle: 'Final Approval – TPA / Insurance Response' },
  { stage: 6, shortTitle: 'Doc Dispatch', fullTitle: 'Documents Send To TPA / Insurance Company' },
  { stage: 7, shortTitle: 'Settlement', fullTitle: 'Settlement Management & Closure' },
  { stage: 8, shortTitle: 'Settled / Closed', fullTitle: 'Claim Settled / Closed' },
] as const;

export const IMAGING_MODALITIES = ['CT Scan', 'MRI', 'USG', 'ECHO'] as const;

export const STATUS_META: Record<
  ClaimStatus,
  { label: string; tone: 'neutral' | 'amber' | 'crimson' | 'emerald' | 'sky'; stage: number }
> = {
  PATIENT_ENTRY: { label: 'Patient Entry', tone: 'neutral', stage: 1 },
  PRE_AUTH_PENDING: { label: 'Pre-Auth Submitted', tone: 'amber', stage: 2 },
  PRE_AUTH_QUERY: { label: 'Pre-Auth Query Raised', tone: 'crimson', stage: 3 },
  PRE_AUTH_APPROVED: { label: 'Pre-Auth Approved', tone: 'emerald', stage: 3 },
  DISCHARGE_BILLING: { label: 'Discharge & Billing', tone: 'sky', stage: 4 },
  FINAL_APPROVAL_PENDING: { label: 'Final Approval Pending', tone: 'amber', stage: 5 },
  FINAL_APPROVAL_QUERY: { label: 'Final Query Raised', tone: 'crimson', stage: 5 },
  FINAL_APPROVAL_APPROVED: { label: 'Final Approved', tone: 'emerald', stage: 5 },
  DOCS_DISPATCHED_PORTAL: { label: 'Sent By Portal', tone: 'sky', stage: 6 },
  DOCS_DISPATCHED_COURIER: { label: 'Sent By Courier', tone: 'sky', stage: 6 },
  SETTLEMENT_PENDING: { label: 'Settlement Pending', tone: 'amber', stage: 7 },
  CASHLESS_WITHDRAWN: { label: 'Cashless Withdrawn', tone: 'amber', stage: 3 },
  DENIED: { label: 'Pre-Auth Denied', tone: 'crimson', stage: 3 },
  CLOSED: { label: 'Settled / Closed', tone: 'emerald', stage: 8 },
};

export const STANDARD_PREAUTH_DOCS = [
  'Pre-Auth Request Form',
  'Patient KYC / Photo ID',
  'Health Insurance Policy Card',
  'Indoor Case Paper / Doctor Notes',
  'Diagnostic & Lab Reports',
  'CT / MRI / USG / ECHO Reports',
  'Estimated Cost Sheet',
  'Attending Consultant Prescription',
];

export const DOCUMENT_UPLOAD_CATEGORIES = [
  'Pre-Auth Request Form',
  'Patient KYC / Aadhaar / PAN',
  'Policy Copy / E-Card',
  'Query Response & Justification',
  'Final Itemized Hospital Bill',
  'Discharge Summary (Signed)',
  'CT / MRI / USG / ECHO Report',
  'Pharmacy & Implant Invoice / Stickers',
  'Indoor Case Papers (ICP)',
  'TPA Final Approval Letter',
  'Courier POD / Dispatch Slip',
  'Other Supporting Document',
];

export const COMMON_TPAS = [
  'Medi Assist TPA',
  'Vidal Health TPA',
  'Paramount Health Services TPA',
  'MDIndia Health Insurance TPA',
  'Heritage Health TPA',
  'Raksha Health Insurance TPA',
  'FHPL (Family Health Plan TPA)',
  'In-House TPA (Direct Insurer)',
];

export const COMMON_INSURERS = [
  'Star Health & Allied Insurance',
  'HDFC ERGO General Insurance',
  'ICICI Lombard General Insurance',
  'Niva Bupa Health Insurance',
  'Care Health Insurance',
  'Bajaj Allianz General Insurance',
  'New India Assurance',
  'United India Insurance',
];

export const DEFAULT_MASTERS: Array<{
  category: MasterCategory;
  name: string;
  code: string;
  contactPerson: string;
  address: string;
  phone: string;
  email: string;
}> = [
  {
    category: 'HOSPITAL',
    name: 'Apollo Spectra Hospital, Delhi',
    code: 'ROHINI-DEL-44102',
    contactPerson: 'TPA & Insurance Billing Desk',
    address: 'Plot 66A, Kailash Colony, East of Kailash, New Delhi - 110048',
    phone: '+91-11-4040-8800',
    email: 'tpa.delhi@apollospectra.example',
  },
  {
    category: 'HOSPITAL',
    name: 'Fortis Memorial Research Institute, Gurugram',
    code: 'ROHINI-GGN-11904',
    contactPerson: 'Corporate & TPA Cell',
    address: 'Sector 44, Opposite HUDA City Centre, Gurugram, Haryana - 122002',
    phone: '+91-124-496-2200',
    email: 'tpacell.fmri@fortis.example',
  },
  {
    category: 'TPA',
    name: 'Medi Assist TPA',
    code: 'IRDAI-TPA-003',
    contactPerson: 'Claims Processing Department (Cashless & Post-Discharge)',
    address: 'Tower D, 4th Floor, IBC Knowledge Park, Bannerghatta Road, Bengaluru - 560029',
    phone: '1800-425-9449',
    email: 'claims@mediassist.example',
  },
  {
    category: 'TPA',
    name: 'Vidal Health TPA',
    code: 'IRDAI-TPA-016',
    contactPerson: 'Central Claims Hub',
    address: 'No. 15, Tower B, SJR I-Park, EPIP Zone, Whitefield, Bengaluru - 560066',
    phone: '1800-425-8888',
    email: 'hospitalclaims@vidalhealth.example',
  },
  {
    category: 'TPA',
    name: 'Paramount Health Services TPA',
    code: 'IRDAI-TPA-006',
    contactPerson: 'Final Claim Document Processing Cell',
    address: 'Plot A-442, Road No. 28, Wagle Industrial Estate, Thane West, Mumbai - 400604',
    phone: '+91-22-6662-0808',
    email: 'claims@paramounttpa.example',
  },
  {
    category: 'INSURANCE',
    name: 'Star Health & Allied Insurance',
    code: 'IRDAI-129',
    contactPerson: 'Health Claims Settlement Desk',
    address: 'No. 15, Sri Balaji Complex, Whites Lane, Royapettah, Chennai - 600014',
    phone: '1800-425-2255',
    email: 'claims@starhealth.example',
  },
  {
    category: 'INSURANCE',
    name: 'HDFC ERGO General Insurance',
    code: 'IRDAI-146',
    contactPerson: 'Health Claims Processing Unit',
    address: '6th Floor, Leela Business Park, Andheri-Kurla Road, Mumbai - 400059',
    phone: '022-6234-6234',
    email: 'healthclaims@hdfcergo.example',
  },
  {
    category: 'INSURANCE',
    name: 'ICICI Lombard General Insurance',
    code: 'IRDAI-115',
    contactPerson: 'Provider Claims Reconciliation Desk',
    address: 'Interface 16, New Linking Road, Malad West, Mumbai - 400064',
    phone: '1800-2666',
    email: 'healthcare@icicilombard.example',
  },
  {
    category: 'DIAGNOSIS',
    name: 'Acute Calculus Cholecystitis — Laparoscopic Cholecystectomy',
    code: 'ICD-K80.0',
    contactPerson: 'General & Laparoscopic Surgery',
    address: '',
    phone: '',
    email: '',
  },
  {
    category: 'DIAGNOSIS',
    name: 'Coronary Artery Disease (TVD) — PTCA with DES',
    code: 'ICD-I25.1',
    contactPerson: 'Interventional Cardiology',
    address: '',
    phone: '',
    email: '',
  },
  {
    category: 'DIAGNOSIS',
    name: 'Right Knee Osteoarthritis — Total Knee Replacement',
    code: 'ICD-M17.1',
    contactPerson: 'Orthopedics & Joint Replacement',
    address: '',
    phone: '',
    email: '',
  },
];

export const FIELD_LIMITS = {
  patientId: 64,
  patientName: 120,
  policyHolderName: 120,
  policyNumber: 80,
  memberId: 80,
  hospital: 160,
  insuranceCompany: 160,
  tpaName: 160,
  diagnosis: 400,
  treatmentProcedure: 400,
  notes: 1000,
  refNo: 100,
  portalDocRef: 160,
  courierName: 120,
  utrReference: 240,
  maxDocs: 15,
  docName: 120,
  summary: 500,
} as const;

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}
