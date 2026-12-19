import React, { useEffect, useMemo, useState } from 'react';
import { X, Plus } from 'lucide-react';
import {
  COMMON_INSURERS,
  COMMON_TPAS,
  FIELD_LIMITS,
  STANDARD_PREAUTH_DOCS,
  todayISO,
  type MasterItem,
} from '../types/claim';
import { createClaim, generateClaimNumber } from '../lib/claimsService';

interface NewClaimModalProps {
  ownerId: string;
  masters: MasterItem[];
  assignedHospital?: string;
  isAdmin: boolean;
  onClose: () => void;
  onCreated: (claimId: string) => void;
}

export function NewClaimModal({
  ownerId,
  masters,
  assignedHospital,
  isAdmin,
  onClose,
  onCreated,
}: NewClaimModalProps) {
  const isHospitalLocked = !isAdmin && Boolean(assignedHospital);

  const [claimNumber, setClaimNumber] = useState(() => generateClaimNumber());
  const [patientId, setPatientId] = useState('');
  const [patientName, setPatientName] = useState('');
  const [hospital, setHospital] = useState(() => (isHospitalLocked ? (assignedHospital || '').trim() : ''));
  const [attendingDoctor, setAttendingDoctor] = useState('');
  const [insuranceCompany, setInsuranceCompany] = useState('');
  const [tpaName, setTpaName] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [admissionDate, setAdmissionDate] = useState(() => todayISO());

  useEffect(() => {
    if (isHospitalLocked && assignedHospital) {
      setHospital(assignedHospital.trim());
    }
  }, [isHospitalLocked, assignedHospital]);

  // Optional Stage 2 Pre-Auth immediate entry
  const [includePreAuth, setIncludePreAuth] = useState(true);
  const [policyHolderName, setPolicyHolderName] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [memberId, setMemberId] = useState('');
  const [estimatedClaimAmount, setEstimatedClaimAmount] = useState('');
  const [treatmentProcedure, setTreatmentProcedure] = useState('');
  const [selectedDocs, setSelectedDocs] = useState<string[]>([
    'Pre-Auth Request Form',
    'Patient KYC / Photo ID',
    'Health Insurance Policy Card',
  ]);
  const [customDoc, setCustomDoc] = useState('');
  const [preAuthNotes, setPreAuthNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const doctorOptions = useMemo(
    () => Array.from(new Set(masters.filter((m) => m.category === 'DOCTOR').map((m) => m.name))),
    [masters],
  );

  const treatmentOptions = useMemo(() => {
    const treatments = masters.filter((m) => m.category === 'TREATMENT');
    if (!diagnosis.trim()) {
      return Array.from(new Set(treatments.map((t) => t.name)));
    }
    const matched = treatments.filter(
      (t) => t.mappedDiagnosis && t.mappedDiagnosis.includes(diagnosis.trim()),
    );
    if (matched.length > 0) {
      return matched.map((t) => t.name);
    }
    return Array.from(new Set(treatments.map((t) => t.name)));
  }, [masters, diagnosis]);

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

  function toggleDoc(docLabel: string) {
    setSelectedDocs((prev) =>
      prev.includes(docLabel)
        ? prev.filter((d) => d !== docLabel)
        : prev.length < FIELD_LIMITS.maxDocs
          ? [...prev, docLabel]
          : prev,
    );
  }

  function addCustomDoc() {
    const trimmed = customDoc.trim().slice(0, FIELD_LIMITS.docName);
    if (!trimmed) return;
    if (!selectedDocs.includes(trimmed) && selectedDocs.length < FIELD_LIMITS.maxDocs) {
      setSelectedDocs((prev) => [...prev, trimmed]);
    }
    setCustomDoc('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const effectiveHospital = isHospitalLocked
      ? (assignedHospital || hospital).trim()
      : hospital.trim();

    if (!patientId.trim() || !patientName.trim() || !effectiveHospital.trim() || !insuranceCompany.trim() || !tpaName.trim() || !diagnosis.trim()) {
      setError('Please complete all required Patient & Claim Entry fields.');
      return;
    }

    if (includePreAuth && (!treatmentProcedure.trim() || Number(estimatedClaimAmount) <= 0)) {
      setError('Please enter Estimated Claim Amount and Treatment / Procedure for Pre-Auth submission, or save at Stage 1.');
      return;
    }

    setSubmitting(true);
    try {
      const id = await createClaim(ownerId, {
        claimNumber,
        patientId,
        patientName,
        hospital: effectiveHospital,
        attendingDoctor,
        insuranceCompany,
        tpaName,
        diagnosis,
        admissionDate,
        policyHolderName: includePreAuth ? policyHolderName : '',
        policyNumber: includePreAuth ? policyNumber : '',
        memberId: includePreAuth ? memberId : '',
        estimatedClaimAmount: includePreAuth ? Number(estimatedClaimAmount) || 0 : 0,
        treatmentProcedure: includePreAuth ? treatmentProcedure : '',
        preAuthRequiredDocs: includePreAuth ? selectedDocs : [],
        preAuthNotes: includePreAuth ? preAuthNotes : '',
        startAtPreAuth: includePreAuth,
      });
      onCreated(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create claim.');
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-8 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              New Patient & Claim Entry
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stage 1 intake with optional immediate Stage 2 Pre-Auth submission
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="p-3 border border-red-200 bg-red-50 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Patient &amp; Claim Entry
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Claim Reference No.
                </label>
                <input
                  type="text"
                  value={claimNumber}
                  onChange={(e) => setClaimNumber(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                  maxLength={64}
                  required
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Admission Date *
                </label>
                <input
                  type="date"
                  value={admissionDate}
                  onChange={(e) => setAdmissionDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Patient ID / UHID *
                </label>
                <input
                  type="text"
                  placeholder="e.g. UHID-88412"
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  maxLength={FIELD_LIMITS.patientId}
                  required
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Patient Full Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Rajesh Sharma"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  maxLength={FIELD_LIMITS.patientName}
                  required
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hospital Name &amp; City * {isHospitalLocked ? '(Assigned Hospital)' : ''}
                </label>
                <input
                  type="text"
                  list="hospitals-datalist"
                  placeholder="Select from Master or type hospital name"
                  value={hospital}
                  disabled={isHospitalLocked}
                  onChange={(e) => handleHospitalChange(e.target.value)}
                  maxLength={FIELD_LIMITS.hospital}
                  required
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 disabled:bg-slate-50 disabled:text-slate-700"
                />
                <datalist id="hospitals-datalist">
                  {hospitalOptions.map((h) => (
                    <option key={h} value={h} />
                  ))}
                </datalist>
                {isHospitalLocked && (
                  <p className="text-[11px] text-teal-700 mt-1">
                    Your account is scoped to {assignedHospital}.
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Attending Doctor / Consultant
                </label>
                <input
                  type="text"
                  list="doctors-datalist"
                  placeholder="Select from Master or type doctor name"
                  value={attendingDoctor}
                  onChange={(e) => setAttendingDoctor(e.target.value)}
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <datalist id="doctors-datalist">
                  {doctorOptions.map((doc) => (
                    <option key={doc} value={doc} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Insurance Company *
                </label>
                {hasMappedInsurers ? (
                  <select
                    value={insuranceCompany}
                    onChange={(e) => setInsuranceCompany(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  >
                    <option value="">Select mapped insurer...</option>
                    {insurerOptions.map((ins) => (
                      <option key={ins} value={ins}>
                        {ins}
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <input
                      type="text"
                      list="insurers-datalist"
                      placeholder="Select from Master or type insurer"
                      value={insuranceCompany}
                      onChange={(e) => setInsuranceCompany(e.target.value)}
                      maxLength={FIELD_LIMITS.insuranceCompany}
                      required
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                    <datalist id="insurers-datalist">
                      {insurerOptions.map((ins) => (
                        <option key={ins} value={ins} />
                      ))}
                    </datalist>
                  </>
                )}
                {hasMappedInsurers && (
                  <p className="text-[11px] text-teal-700 mt-1">
                    Showing {insurerOptions.length} insurer(s) mapped to this hospital.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  TPA Name *
                </label>
                {hasMappedTpas ? (
                  <select
                    value={tpaName}
                    onChange={(e) => setTpaName(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  >
                    <option value="">Select mapped TPA...</option>
                    {tpaOptions.map((tpa) => (
                      <option key={tpa} value={tpa}>
                        {tpa}
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <input
                      type="text"
                      list="tpas-datalist"
                      placeholder="Select from Master or type TPA"
                      value={tpaName}
                      onChange={(e) => setTpaName(e.target.value)}
                      maxLength={FIELD_LIMITS.tpaName}
                      required
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                    <datalist id="tpas-datalist">
                      {tpaOptions.map((tpa) => (
                        <option key={tpa} value={tpa} />
                      ))}
                    </datalist>
                  </>
                )}
                {hasMappedTpas && (
                  <p className="text-[11px] text-teal-700 mt-1">
                    Showing {tpaOptions.length} TPA(s) mapped to this hospital.
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Diagnosis *
                </label>
                <input
                  type="text"
                  list="diagnoses-datalist"
                  placeholder="Select from Master or type primary diagnosis"
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  maxLength={FIELD_LIMITS.diagnosis}
                  required
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <datalist id="diagnoses-datalist">
                  {diagnosisOptions.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Pre-Auth Entry
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePreAuth}
                  onChange={(e) => setIncludePreAuth(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                Submit Pre-Auth immediately
              </label>
            </div>

            {includePreAuth && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Policy Holder Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Rajesh Sharma"
                      value={policyHolderName}
                      onChange={(e) => setPolicyHolderName(e.target.value)}
                      maxLength={FIELD_LIMITS.policyHolderName}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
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
                      onChange={(e) => setPolicyNumber(e.target.value)}
                      maxLength={FIELD_LIMITS.policyNumber}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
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
                      onChange={(e) => setMemberId(e.target.value)}
                      maxLength={FIELD_LIMITS.memberId}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Estimated Claim Amount (₹) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000000}
                      step="1"
                      placeholder="145000"
                      value={estimatedClaimAmount}
                      onChange={(e) => setEstimatedClaimAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Treatment / Procedure * {diagnosis.trim() ? `(Filtered for ${diagnosis})` : ''}
                    </label>
                    <input
                      type="text"
                      list="treatments-datalist"
                      placeholder="Select from Master or type procedure"
                      value={treatmentProcedure}
                      onChange={(e) => setTreatmentProcedure(e.target.value)}
                      maxLength={FIELD_LIMITS.treatmentProcedure}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                    <datalist id="treatments-datalist">
                      {treatmentOptions.map((tr) => (
                        <option key={tr} value={tr} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-2">
                    Required Documents Checklist ({selectedDocs.length}/{FIELD_LIMITS.maxDocs})
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                    {STANDARD_PREAUTH_DOCS.map((docLabel) => (
                      <label
                        key={docLabel}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedDocs.includes(docLabel)}
                          onChange={() => toggleDoc(docLabel)}
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span>{docLabel}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add another required document..."
                      value={customDoc}
                      onChange={(e) => setCustomDoc(e.target.value)}
                      maxLength={FIELD_LIMITS.docName}
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                    <button
                      type="button"
                      onClick={addCustomDoc}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Doc
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pre-Auth Notes
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Initial clinical notes or attached report summary..."
                    value={preAuthNotes}
                    onChange={(e) => setPreAuthNotes(e.target.value)}
                    maxLength={FIELD_LIMITS.notes}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? 'Saving Claim...'
                : includePreAuth
                  ? 'Save & Submit Pre-Auth'
                  : 'Save Patient Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
