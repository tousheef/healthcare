import { ArrowDown } from 'lucide-react';
import { formatINR, type ClaimRecord } from '../types/claim';

interface WorkflowBlueprintViewProps {
  claims: ClaimRecord[];
  onSelectStageFilter: (stage: number | 'QUERY') => void;
}

export function WorkflowBlueprintView({
  claims,
  onSelectStageFilter,
}: WorkflowBlueprintViewProps) {
  const stage1 = claims.filter((c) => c.currentStage === 1);
  const stage2 = claims.filter((c) => c.currentStage === 2);
  const stage3Query = claims.filter((c) => c.status === 'PRE_AUTH_QUERY');
  const stage3Approved = claims.filter(
    (c) => c.currentStage === 3 && c.status !== 'PRE_AUTH_QUERY',
  );
  const stage4 = claims.filter((c) => c.currentStage === 4);
  const stage5Query = claims.filter((c) => c.status === 'FINAL_APPROVAL_QUERY');
  const stage5Approved = claims.filter(
    (c) => c.currentStage === 5 && c.status !== 'FINAL_APPROVAL_QUERY',
  );
  const stage6Portal = claims.filter(
    (c) => c.currentStage === 6 && c.dispatchMode === 'PORTAL',
  );
  const stage6Courier = claims.filter(
    (c) => c.currentStage === 6 && c.dispatchMode !== 'PORTAL',
  );
  const stage7 = claims.filter((c) => c.currentStage === 7);
  const stage8 = claims.filter((c) => c.currentStage === 8 || c.status === 'CLOSED');

  const sumEst = (list: ClaimRecord[]) =>
    list.reduce(
      (acc, c) =>
        acc + (c.finalBillAmount || c.preAuthApprovedAmount || c.estimatedClaimAmount || 0),
      0,
    );

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Healthcare Solutions — Live SOP Workflow Map
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any workflow stage below to filter the active claims queue by that stage.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            Total Active + Closed: {claims.length} Claims
          </span>
        </div>

        <div className="mt-6 max-w-4xl mx-auto space-y-2">
          {/* 1. Patient & Claim Entry */}
          <button
            type="button"
            onClick={() => onSelectStageFilter(1)}
            className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-5 py-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-slate-900">
                1. PATIENT & CLAIM ENTRY
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-teal-800">
                {stage1.length} claims · {formatINR(sumEst(stage1))}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Patient ID · Hospital · Insurance · TPA · Diagnosis · Admission Date
            </p>
          </button>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* 2. Pre-Auth Entry */}
          <button
            type="button"
            onClick={() => onSelectStageFilter(2)}
            className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-5 py-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-slate-900">
                2. PRE-AUTH ENTRY
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-teal-800">
                {stage2.length} claims · {formatINR(sumEst(stage2))}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Estimated claim amount · Treatment / Procedure · Required documents
            </p>
          </button>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* 3. Pre-Auth Review */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => onSelectStageFilter(3)}
              className="w-full text-left bg-amber-50/60 hover:bg-amber-50 px-5 py-3 border-b border-slate-200 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  3. PRE-AUTH REVIEW – TPA / INSURANCE RESPONSE
                </span>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                  {stage3Query.length + stage3Approved.length} claims
                </span>
              </div>
            </button>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              <button
                type="button"
                onClick={() => onSelectStageFilter('QUERY')}
                className="text-left p-4 bg-red-50/40 hover:bg-red-50/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-red-800">QUERY RAISED</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-red-800">
                    {stage3Query.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Query response / document upload · Resubmit to TPA until resolved
                </p>
              </button>
              <button
                type="button"
                onClick={() => onSelectStageFilter(3)}
                className="text-left p-4 bg-emerald-50/40 hover:bg-emerald-50/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-emerald-800">APPROVED</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-emerald-800">
                    {stage3Approved.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Record approval amount · Update Pre-Auth Approved status
                </p>
              </button>
            </div>
          </div>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* 4. Discharge & Billing */}
          <button
            type="button"
            onClick={() => onSelectStageFilter(4)}
            className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-5 py-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-slate-900">
                4. DISCHARGE & BILLING
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-teal-800">
                {stage4.length} claims · {formatINR(sumEst(stage4))}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Final bill · Pharmacy · Investigation · Implant · Discharge summary · Medical records
            </p>
          </button>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* 5. Final Approval */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => onSelectStageFilter(5)}
              className="w-full text-left bg-amber-50/60 hover:bg-amber-50 px-5 py-3 border-b border-slate-200 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  5. FINAL APPROVAL – TPA / INSURANCE RESPONSE
                </span>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                  {stage5Query.length + stage5Approved.length} claims
                </span>
              </div>
            </button>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              <button
                type="button"
                onClick={() => onSelectStageFilter('QUERY')}
                className="text-left p-4 bg-red-50/40 hover:bg-red-50/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-red-800">QUERY RAISED</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-red-800">
                    {stage5Query.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Query response / document upload · Resubmit to TPA until resolved
                </p>
              </button>
              <button
                type="button"
                onClick={() => onSelectStageFilter(5)}
                className="text-left p-4 bg-emerald-50/40 hover:bg-emerald-50/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-emerald-800">APPROVED</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-emerald-800">
                    {stage5Approved.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Record final approval amount · Update Final Approval Approved status
                </p>
              </button>
            </div>
          </div>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* 6. Documents Send To TPA */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => onSelectStageFilter(6)}
              className="w-full text-left bg-amber-50/60 hover:bg-amber-50 px-5 py-3 border-b border-slate-200 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  6. DOCUMENTS SEND TO TPA / INSURANCE COMPANY
                </span>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                  {stage6Portal.length + stage6Courier.length} claims
                </span>
              </div>
            </button>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              <button
                type="button"
                onClick={() => onSelectStageFilter(6)}
                className="text-left p-4 bg-sky-50/30 hover:bg-sky-50/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-sky-900">BY PORTAL</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-sky-900">
                    {stage6Portal.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Document upload · Resubmit to TPA until resolved
                </p>
              </button>
              <button
                type="button"
                onClick={() => onSelectStageFilter(6)}
                className="text-left p-4 bg-emerald-50/30 hover:bg-emerald-50/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-emerald-900">BY COURIER</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-emerald-900">
                    {stage6Courier.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Detail: POD No., Date, Courier Name
                </p>
              </button>
            </div>
          </div>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* 8. Settlement Management */}
          <button
            type="button"
            onClick={() => onSelectStageFilter(7)}
            className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-5 py-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-slate-900">
                8. SETTLEMENT MANAGEMENT
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-teal-800">
                {stage7.length} claims · {formatINR(sumEst(stage7))}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Settlement amount · Payment date · UTR / reference · Outstanding balance
            </p>
          </button>

          <div className="flex justify-center text-slate-400">
            <ArrowDown className="w-4 h-4" />
          </div>

          {/* End */}
          <button
            type="button"
            onClick={() => onSelectStageFilter(8)}
            className="w-full text-left bg-slate-900 hover:bg-slate-800 text-white rounded-lg px-5 py-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold">
                END – CLAIM SETTLED / CLOSED
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-teal-300">
                {stage8.length} settled · {formatINR(stage8.reduce((acc, c) => acc + (c.settlementAmount || 0), 0))}
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
