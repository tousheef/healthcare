import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Package, Printer, X } from 'lucide-react';
import {
  todayISO,
  type ClaimDocumentRecord,
  type ClaimRecord,
  type MasterItem,
} from '../types/claim';

export type PrintFormatMode = 'LETTER' | 'COURIER_SLIP';

interface FinalApprovalPrintModalProps {
  claim: ClaimRecord;
  masters: MasterItem[];
  documents: ClaimDocumentRecord[];
  initialMode?: PrintFormatMode;
  onClose: () => void;
}

function findMaster(masters: MasterItem[], category: MasterItem['category'], name: string) {
  const target = name.trim().toLowerCase();
  if (!target) return null;
  return (
    masters.find((m) => m.category === category && m.name.trim().toLowerCase() === target) ||
    masters.find(
      (m) =>
        m.category === category &&
        (m.name.toLowerCase().includes(target) || target.includes(m.name.toLowerCase())),
    ) ||
    null
  );
}

export function FinalApprovalPrintModal({
  claim,
  masters,
  documents,
  initialMode = 'LETTER',
  onClose,
}: FinalApprovalPrintModalProps) {
  const hospitalMaster = useMemo(
    () => findMaster(masters, 'HOSPITAL', claim.hospital),
    [masters, claim.hospital],
  );
  const tpaMaster = useMemo(
    () => findMaster(masters, 'TPA', claim.tpaName),
    [masters, claim.tpaName],
  );
  const insurerMaster = useMemo(
    () => findMaster(masters, 'INSURANCE', claim.insuranceCompany),
    [masters, claim.insuranceCompany],
  );

  const [printMode, setPrintMode] = useState<PrintFormatMode>(initialMode);
  const [receiverType, setReceiverType] = useState<'TPA' | 'INSURANCE'>(
    tpaMaster || !insurerMaster ? 'TPA' : 'INSURANCE',
  );

  const receiverMaster = receiverType === 'TPA' ? tpaMaster : insurerMaster;
  const receiverName = receiverType === 'TPA' ? claim.tpaName : claim.insuranceCompany;

  const [letterDate, setLetterDate] = useState(todayISO());

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex flex-col items-center p-4 overflow-y-auto print-only-root">
      {/* Toolbar (hidden during print) */}
      <div className="no-print w-full max-w-[210mm] bg-white border border-slate-200 rounded-xl px-5 py-3 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setPrintMode('LETTER')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                printMode === 'LETTER' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              A4 Cover Letter
            </button>
            <button
              type="button"
              onClick={() => setPrintMode('COURIER_SLIP')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                printMode === 'COURIER_SLIP' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Courier Packing Slip
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setReceiverType('TPA')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                receiverType === 'TPA' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Receiver: TPA
            </button>
            <button
              type="button"
              onClick={() => setReceiverType('INSURANCE')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                receiverType === 'INSURANCE'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              Receiver: Insurer
            </button>
          </div>

          {printMode === 'LETTER' && (
            <input
              type="date"
              value={letterDate}
              onChange={(e) => setLetterDate(e.target.value)}
              className="px-2.5 py-1 text-xs font-mono border border-slate-200 rounded-lg"
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            {printMode === 'COURIER_SLIP' ? 'Print Packing Slip' : 'Print / Save A4 PDF'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            aria-label="Close print preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* A4 Sheet */}
      {printMode === 'LETTER' ? (
        <div className="print-a4-sheet w-full max-w-[210mm] min-h-[297mm] bg-white border border-slate-200 rounded-xl p-10 text-slate-900 text-xs leading-relaxed">
          {/* Letterhead / Sender Header */}
          <div className="border-b-2 border-slate-900 pb-4 flex items-start justify-between gap-6">
            <div>
              <div className="text-lg font-bold text-slate-900 uppercase tracking-tight">
                {hospitalMaster?.name || claim.hospital}
              </div>
              {hospitalMaster?.code && (
                <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                  Hospital / ROHINI ID: {hospitalMaster.code}
                </div>
              )}
              <div className="text-[11px] text-slate-600 mt-1 max-w-md">
                {hospitalMaster?.address || 'Hospital Billing & TPA Desk (Update full address in Master Data)'}
              </div>
              {(hospitalMaster?.phone || hospitalMaster?.email) && (
                <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                  {[
                    hospitalMaster.phone ? `Tel: ${hospitalMaster.phone}` : '',
                    hospitalMaster.email ? `Email: ${hospitalMaster.email}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
                Final Claim Dispatch
              </div>
              <div className="font-mono text-xs font-bold mt-1">
                Claim No: {claim.claimNumber}
              </div>
              <div className="font-mono text-[11px] text-slate-600 mt-0.5">
                Date: {letterDate}
              </div>
            </div>
          </div>

          {/* Receiver & Sender Two-Column Block */}
          <div className="grid grid-cols-2 gap-6 mt-5 border border-slate-300 rounded-lg p-4 bg-slate-50/40">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                To (Receiver Details — Master Data)
              </div>
              <div className="text-sm font-bold text-slate-900">{receiverName}</div>
              {receiverMaster?.code && (
                <div className="text-[11px] font-mono text-slate-600">
                  Code: {receiverMaster.code}
                </div>
              )}
              {receiverMaster?.contactPerson && (
                <div className="text-[11px] font-medium text-slate-700 mt-0.5">
                  Attn: {receiverMaster.contactPerson}
                </div>
              )}
              <div className="text-[11px] text-slate-600 mt-1">
                {receiverMaster?.address || 'Address not configured in Master Data'}
              </div>
              {(receiverMaster?.phone || receiverMaster?.email) && (
                <div className="text-[11px] font-mono text-slate-600 mt-1">
                  {[
                    receiverMaster.phone ? `Tel: ${receiverMaster.phone}` : '',
                    receiverMaster.email ? `Email: ${receiverMaster.email}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              <div className="text-[11px] text-slate-600 mt-1.5">
                Insurer: <span className="font-semibold text-slate-800">{claim.insuranceCompany}</span>
                {' · '}
                TPA: <span className="font-semibold text-slate-800">{claim.tpaName}</span>
              </div>
            </div>

            <div className="border-l border-slate-300 pl-6">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                From (Sender Details — Master Data)
              </div>
              <div className="text-sm font-bold text-slate-900">
                {hospitalMaster?.name || claim.hospital}
              </div>
              {hospitalMaster?.contactPerson && (
                <div className="text-[11px] font-medium text-slate-700 mt-0.5">
                  Dept: {hospitalMaster.contactPerson}
                </div>
              )}
              <div className="text-[11px] text-slate-600 mt-1">
                {hospitalMaster?.address || 'Address not configured in Master Data'}
              </div>
              {(hospitalMaster?.phone || hospitalMaster?.email) && (
                <div className="text-[11px] font-mono text-slate-600 mt-1">
                  {[
                    hospitalMaster.phone ? `Tel: ${hospitalMaster.phone}` : '',
                    hospitalMaster.email ? `Email: ${hospitalMaster.email}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          </div>

          {/* Subject */}
          <div className="mt-5 font-semibold text-slate-900">
            Subject: Submission of Final Hospitalization Documents — Patient{' '}
            {claim.patientName} (UHID: {claim.patientId})
          </div>
          <p className="mt-1.5 text-slate-700">
            Dear Sir/Madam, please find enclosed the complete set of final hospitalization documents, clinical discharge summary, diagnostic reports, and authorization references for the patient detailed below following Final Approval.
          </p>

          {/* Patient & Approval Reference Table (Amounts, Diagnosis & Treatment removed per request) */}
          <div className="mt-5 border border-slate-300 rounded-lg overflow-hidden">
            <table className="w-full border-collapse text-xs">
              <tbody>
                <tr className="border-b border-slate-200">
                  <td className="py-2.5 px-3 bg-slate-50 font-semibold w-1/4">Patient Name</td>
                  <td className="py-2.5 px-3 w-1/4">{claim.patientName}</td>
                  <td className="py-2.5 px-3 bg-slate-50 font-semibold w-1/4">Patient ID / UHID</td>
                  <td className="py-2.5 px-3 font-mono w-1/4">{claim.patientId}</td>
                </tr>
                {(claim.policyHolderName || claim.policyNumber || claim.memberId) && (
                  <tr className="border-b border-slate-200">
                    <td className="py-2.5 px-3 bg-slate-50 font-semibold">Policy Holder / Policy No.</td>
                    <td className="py-2.5 px-3 font-mono">
                      {[claim.policyHolderName, claim.policyNumber].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="py-2.5 px-3 bg-slate-50 font-semibold">Employee / Member ID</td>
                    <td className="py-2.5 px-3 font-mono">{claim.memberId || '—'}</td>
                  </tr>
                )}
                <tr className="border-b border-slate-200">
                  <td className="py-2.5 px-3 bg-slate-50 font-semibold">Admission Date</td>
                  <td className="py-2.5 px-3 font-mono">{claim.admissionDate}</td>
                  <td className="py-2.5 px-3 bg-slate-50 font-semibold">Discharge Date</td>
                  <td className="py-2.5 px-3 font-mono">{claim.dischargeDate || '—'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 bg-slate-50 font-semibold">Pre-Auth Approval Ref No.</td>
                  <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                    {claim.preAuthApprovalRef || '—'}
                  </td>
                  <td className="py-2.5 px-3 bg-slate-50 font-semibold">Final Approval Ref No.</td>
                  <td className="py-2.5 px-3 font-mono font-bold text-teal-900">
                    {claim.finalApprovalRef || '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Enclosed Documents */}
          <div className="mt-5 border border-slate-300 rounded-lg p-3.5">
            <div className="font-bold uppercase text-[11px] tracking-wider mb-2">
              Enclosed / Submitted Documents Checklist
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
              <div>[ {claim.dischargeSummaryReady ? '✓' : ' '} ] Signed Clinical Discharge Summary</div>
              <div>[ {claim.medicalRecordsReady ? '✓' : ' '} ] Complete Indoor Case Papers &amp; Stickers</div>
              {claim.preAuthRequiredDocs.map((d) => (
                <div key={d}>[ ✓ ] {d}</div>
              ))}
              {Array.from(
                new Set(
                  documents
                    .map((docItem) => docItem.docCategory)
                    .filter((cat) => cat && !claim.preAuthRequiredDocs.includes(cat)),
                ),
              ).map((cat) => (
                <div key={cat}>[ ✓ ] {cat}</div>
              ))}
            </div>

            {(claim.courierPodNo || claim.portalDocRef) && (
              <div className="mt-3 pt-2 border-t border-slate-200 text-[11px] font-mono text-slate-700">
                {claim.portalDocRef && (
                  <span>
                    Portal Ref: {claim.portalDocRef} ({claim.portalUploadDate}) ·{' '}
                  </span>
                )}
                {claim.courierPodNo && (
                  <span>
                    Courier: {claim.courierName} · POD No: {claim.courierPodNo} ({claim.courierDate})
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Signatory */}
          <div className="mt-12 pt-4 flex items-end justify-between">
            <div className="text-[11px] text-slate-500">
              Generated via HEALTHCARE SOLUTIONS · Claim Ref:{' '}
              <span className="font-mono">{claim.claimNumber}</span>
            </div>
            <div className="text-right">
              <div className="h-10" />
              <div className="border-t border-slate-400 pt-1 px-6 text-[11px] font-semibold text-slate-900">
                Authorized Signatory &amp; Hospital Seal
              </div>
              <div className="text-[10px] text-slate-500">
                {hospitalMaster?.contactPerson || 'Billing & TPA Department'}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* COURIER PACKING SLIP (Only Receiver, Sender & Final Approval Ref No.) */
        <div className="print-a4-sheet w-full max-w-[210mm] min-h-[297mm] bg-white border border-slate-200 rounded-xl p-10 text-slate-900">
          <div className="border-2 border-slate-900 rounded-lg overflow-hidden">
            {/* Top Reference Strip */}
            <div className="bg-slate-100 border-b-2 border-slate-900 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-slate-600">
                  Final Approval Ref No.
                </div>
                <div className="text-xl font-bold font-mono text-slate-900 mt-0.5">
                  {claim.finalApprovalRef || '—'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-bold uppercase tracking-widest text-slate-600">
                  Medical Claim Packet
                </div>
              </div>
            </div>

            {/* Receiver Block (Prominent for Courier Label) */}
            <div className="p-6 border-b-2 border-dashed border-slate-400">
              <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">
                To (Receiver Details)
              </div>
              <div className="text-lg font-bold text-slate-900">{receiverName}</div>
              {receiverMaster?.code && (
                <div className="text-xs font-mono text-slate-700 mt-0.5">
                  Code: {receiverMaster.code}
                </div>
              )}
              {receiverMaster?.contactPerson && (
                <div className="text-sm font-semibold text-slate-800 mt-1">
                  Attn: {receiverMaster.contactPerson}
                </div>
              )}
              <div className="text-sm text-slate-800 mt-2 leading-relaxed max-w-xl">
                {receiverMaster?.address || 'Address not configured in Master Data'}
              </div>
              {(receiverMaster?.phone || receiverMaster?.email) && (
                <div className="text-xs font-mono text-slate-700 mt-2">
                  {[
                    receiverMaster.phone ? `Tel: ${receiverMaster.phone}` : '',
                    receiverMaster.email ? `Email: ${receiverMaster.email}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>

            {/* Patient Reference Box */}
            <div className="px-6 py-4 bg-amber-50/60 border-b-2 border-dashed border-slate-400 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-900">
                  Patient Name *
                </div>
                <div className="text-base font-bold text-slate-900 mt-0.5">
                  {claim.patientName}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-900">
                  Patient ID / UHID *
                </div>
                <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                  {claim.patientId}
                </div>
              </div>
              {(claim.policyHolderName || claim.policyNumber) && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-amber-900">
                    Policy No.
                  </div>
                  <div className="text-xs font-mono text-slate-800 mt-0.5">
                    {claim.policyNumber || claim.policyHolderName}
                  </div>
                </div>
              )}
            </div>

            {/* Sender Block */}
            <div className="p-6 bg-slate-50/40">
              <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">
                From (Sender Details)
              </div>
              <div className="text-base font-bold text-slate-900">
                {hospitalMaster?.name || claim.hospital}
              </div>
              {hospitalMaster?.code && (
                <div className="text-xs font-mono text-slate-600 mt-0.5">
                  Hospital / ROHINI ID: {hospitalMaster.code}
                </div>
              )}
              {hospitalMaster?.contactPerson && (
                <div className="text-xs font-semibold text-slate-700 mt-1">
                  Dept: {hospitalMaster.contactPerson}
                </div>
              )}
              <div className="text-xs text-slate-700 mt-1.5 leading-relaxed max-w-xl">
                {hospitalMaster?.address || 'Address not configured in Master Data'}
              </div>
              {(hospitalMaster?.phone || hospitalMaster?.email) && (
                <div className="text-xs font-mono text-slate-700 mt-1.5">
                  {[
                    hospitalMaster.phone ? `Tel: ${hospitalMaster.phone}` : '',
                    hospitalMaster.email ? `Email: ${hospitalMaster.email}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 text-center text-[11px] text-slate-400 no-print">
            Cut along outer border and paste on top of courier packet / envelope.
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
