import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { formatINR, todayISO, type ClaimRecord } from '../types/claim';

interface DashboardViewProps {
  claims: ClaimRecord[];
  assignedHospital?: string;
  isAdmin: boolean;
  onOpenClaim: (claimId: string) => void;
  onOpenPipeline: () => void;
}

type GroupDimension = 'HOSPITAL' | 'INSURANCE' | 'TPA';
type SlaFilter =
  | 'ALL'
  | 'PENDING_OVERDUE'
  | 'PENDING_IN_WINDOW'
  | 'PAID_ON_TIME'
  | 'PAID_DELAYED';

type SlaBucket =
  | 'PAID_ON_TIME'
  | 'PAID_DELAYED'
  | 'PENDING_IN_WINDOW'
  | 'PENDING_OVERDUE'
  | 'MISSING_DATE';

interface SlaClaimRow {
  claim: ClaimRecord;
  approvalDate: string;
  dueDate: string;
  paymentDate: string;
  isPaid: boolean;
  daysValue: number | null; // days taken if paid, or days elapsed if pending
  bucket: SlaBucket;
}

interface DimensionSummaryRow {
  name: string;
  totalClaims: number;
  activeCount: number;
  queryCount: number;
  finalApprovedCount: number;
  finalApprovedAmount: number;
  settledAmount: number;
  tdsAmount: number;
  outstandingAmount: number;
  paidOnTimeCount: number;
  paidDelayedCount: number;
  overduePendingCount: number;
}

const SLA_DAYS = 15;

function parseUTCDate(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return Number.isFinite(ms) ? ms : null;
}

function diffDaysUTC(startIso: string, endIso: string): number | null {
  const start = parseUTCDate(startIso);
  const end = parseUTCDate(endIso);
  if (start === null || end === null) return null;
  return Math.floor((end - start) / 86400000);
}

function addDaysISO(isoDate: string, days: number): string {
  const ms = parseUTCDate(isoDate);
  if (ms === null) return '';
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

function evaluateSla(claim: ClaimRecord, todayStr: string): SlaClaimRow | null {
  const isFinalApproved =
    claim.finalApprovedAmount > 0 ||
    claim.status === 'FINAL_APPROVAL_APPROVED' ||
    claim.currentStage >= 6 ||
    Boolean(claim.finalApprovalDate);

  if (!isFinalApproved) return null;

  const approvalDate = claim.finalApprovalDate || '';
  const dueDate = approvalDate ? addDaysISO(approvalDate, SLA_DAYS) : '';
  const isPaid =
    claim.settlementAmount > 0 ||
    claim.status === 'CLOSED' ||
    Boolean(claim.paymentDate);
  const paymentDate =
    claim.paymentDate || (claim.closedAt ? claim.closedAt.slice(0, 10) : '');

  if (!approvalDate) {
    return {
      claim,
      approvalDate: '',
      dueDate: '',
      paymentDate,
      isPaid,
      daysValue: null,
      bucket: 'MISSING_DATE',
    };
  }

  if (isPaid) {
    const taken = paymentDate ? diffDaysUTC(approvalDate, paymentDate) : null;
    if (taken === null) {
      return {
        claim,
        approvalDate,
        dueDate,
        paymentDate,
        isPaid: true,
        daysValue: null,
        bucket: 'MISSING_DATE',
      };
    }
    const safeTaken = Math.max(0, taken);
    return {
      claim,
      approvalDate,
      dueDate,
      paymentDate,
      isPaid: true,
      daysValue: safeTaken,
      bucket: safeTaken <= SLA_DAYS ? 'PAID_ON_TIME' : 'PAID_DELAYED',
    };
  }

  const elapsed = diffDaysUTC(approvalDate, todayStr);
  if (elapsed === null) {
    return {
      claim,
      approvalDate,
      dueDate,
      paymentDate: '',
      isPaid: false,
      daysValue: null,
      bucket: 'MISSING_DATE',
    };
  }

  const safeElapsed = Math.max(0, elapsed);
  return {
    claim,
    approvalDate,
    dueDate,
    paymentDate: '',
    isPaid: false,
    daysValue: safeElapsed,
    bucket: safeElapsed > SLA_DAYS ? 'PENDING_OVERDUE' : 'PENDING_IN_WINDOW',
  };
}

export function DashboardView({
  claims,
  assignedHospital,
  isAdmin,
  onOpenClaim,
  onOpenPipeline,
}: DashboardViewProps) {
  const [dimension, setDimension] = useState<GroupDimension>('HOSPITAL');
  const [hospitalFilter, setHospitalFilter] = useState<string>('ALL');
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('ALL');
  const [showVerticalSliders, setShowVerticalSliders] = useState<boolean>(false);
  const [maxAmountFilter, setMaxAmountFilter] = useState<number>(10000000);
  const [maxDaysFilter, setMaxDaysFilter] = useState<number>(365);

  const todayStr = useMemo(() => todayISO(), []);

  const hospitalList = useMemo(
    () =>
      Array.from(new Set(claims.map((c) => c.hospital).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [claims],
  );

  const scopedClaims = useMemo(() => {
    let list = hospitalFilter === 'ALL' ? claims : claims.filter((c) => c.hospital === hospitalFilter);
    return list.filter((c) => {
      const amt = c.finalApprovedAmount || c.finalBillAmount || c.estimatedClaimAmount || 0;
      return amt <= maxAmountFilter;
    });
  }, [claims, hospitalFilter, maxAmountFilter]);

  const slaRows = useMemo(() => {
    const list: SlaClaimRow[] = [];
    for (const c of scopedClaims) {
      const row = evaluateSla(c, todayStr);
      if (row) {
        if (row.daysValue !== null && row.daysValue > maxDaysFilter) continue;
        list.push(row);
      }
    }
    // Sort overdue first, then pending in window, then paid delayed, then paid on time
    const order: Record<SlaBucket, number> = {
      PENDING_OVERDUE: 0,
      PENDING_IN_WINDOW: 1,
      PAID_DELAYED: 2,
      PAID_ON_TIME: 3,
      MISSING_DATE: 4,
    };
    list.sort((a, b) => {
      const diff = order[a.bucket] - order[b.bucket];
      if (diff !== 0) return diff;
      return (b.daysValue ?? -1) - (a.daysValue ?? -1);
    });
    return list;
  }, [scopedClaims, todayStr]);

  const slaStats = useMemo(() => {
    let paidOnTimeCount = 0;
    let paidOnTimeAmount = 0;
    let paidDelayedCount = 0;
    let paidDelayedAmount = 0;
    let pendingWindowCount = 0;
    let pendingWindowAmount = 0;
    let pendingOverdueCount = 0;
    let pendingOverdueAmount = 0;
    let missingDateCount = 0;

    for (const r of slaRows) {
      const approved = r.claim.finalApprovedAmount || r.claim.finalBillAmount || 0;
      const settled = r.claim.settlementAmount || 0;
      if (r.bucket === 'PAID_ON_TIME') {
        paidOnTimeCount += 1;
        paidOnTimeAmount += settled;
      } else if (r.bucket === 'PAID_DELAYED') {
        paidDelayedCount += 1;
        paidDelayedAmount += settled;
      } else if (r.bucket === 'PENDING_IN_WINDOW') {
        pendingWindowCount += 1;
        pendingWindowAmount += approved;
      } else if (r.bucket === 'PENDING_OVERDUE') {
        pendingOverdueCount += 1;
        pendingOverdueAmount += approved;
      } else {
        missingDateCount += 1;
      }
    }

    const totalPaidMeasured = paidOnTimeCount + paidDelayedCount;
    const onTimeRate =
      totalPaidMeasured > 0
        ? Math.round((paidOnTimeCount / totalPaidMeasured) * 100)
        : 0;

    return {
      paidOnTimeCount,
      paidOnTimeAmount,
      paidDelayedCount,
      paidDelayedAmount,
      pendingWindowCount,
      pendingWindowAmount,
      pendingOverdueCount,
      pendingOverdueAmount,
      missingDateCount,
      totalPaidMeasured,
      onTimeRate,
    };
  }, [slaRows]);

  const filteredSlaRows = useMemo(() => {
    if (slaFilter === 'ALL') return slaRows;
    return slaRows.filter((r) => r.bucket === slaFilter);
  }, [slaRows, slaFilter]);

  const overallTotals = useMemo(() => {
    let totalBilled = 0;
    let finalApprovedCount = 0;
    let finalApprovedAmount = 0;
    let settledAmount = 0;
    let tdsAmount = 0;
    let pendingDueAmount = 0;

    for (const c of scopedClaims) {
      totalBilled += c.finalBillAmount || c.estimatedClaimAmount || 0;
      if (c.finalApprovedAmount > 0 || c.currentStage >= 6 || c.status === 'FINAL_APPROVAL_APPROVED') {
        finalApprovedCount += 1;
        finalApprovedAmount += c.finalApprovedAmount || c.finalBillAmount || 0;
      }
      settledAmount += c.settlementAmount || 0;
      tdsAmount += c.tdsAmount || 0;
      if (c.status !== 'CLOSED' && c.currentStage >= 5) {
        const due =
          c.outstandingBalance ||
          Math.max(
            0,
            (c.finalApprovedAmount || c.finalBillAmount || 0) -
              ((c.settlementAmount || 0) + (c.tdsAmount || 0)),
          );
        pendingDueAmount += due;
      }
    }

    return {
      totalClaims: scopedClaims.length,
      totalBilled,
      finalApprovedCount,
      finalApprovedAmount,
      settledAmount,
      tdsAmount,
      pendingDueAmount,
    };
  }, [scopedClaims]);

  const dimensionRows = useMemo(() => {
    const map = new Map<string, DimensionSummaryRow>();

    for (const c of scopedClaims) {
      const key =
        dimension === 'HOSPITAL'
          ? c.hospital || 'Unspecified Hospital'
          : dimension === 'INSURANCE'
            ? c.insuranceCompany || 'Unspecified Insurer'
            : c.tpaName || 'Unspecified TPA';

      let entry = map.get(key);
      if (!entry) {
        entry = {
          name: key,
          totalClaims: 0,
          activeCount: 0,
          queryCount: 0,
          finalApprovedCount: 0,
          finalApprovedAmount: 0,
          settledAmount: 0,
          tdsAmount: 0,
          outstandingAmount: 0,
          paidOnTimeCount: 0,
          paidDelayedCount: 0,
          overduePendingCount: 0,
        };
        map.set(key, entry);
      }

      entry.totalClaims += 1;
      if (c.status !== 'CLOSED') entry.activeCount += 1;
      if (
        c.status === 'PRE_AUTH_QUERY' ||
        c.status === 'FINAL_APPROVAL_QUERY' ||
        c.portalQueryStatus === 'RESUBMIT_NEEDED'
      ) {
        entry.queryCount += 1;
      }

      const isFinalApproved =
        c.finalApprovedAmount > 0 ||
        c.status === 'FINAL_APPROVAL_APPROVED' ||
        c.currentStage >= 6;
      if (isFinalApproved) {
        entry.finalApprovedCount += 1;
        entry.finalApprovedAmount += c.finalApprovedAmount || c.finalBillAmount || 0;
      }

      entry.settledAmount += c.settlementAmount || 0;
      entry.tdsAmount += c.tdsAmount || 0;
      if (c.status !== 'CLOSED' && c.currentStage >= 5) {
        entry.outstandingAmount +=
          c.outstandingBalance ||
          Math.max(
            0,
            (c.finalApprovedAmount || c.finalBillAmount || 0) -
              ((c.settlementAmount || 0) + (c.tdsAmount || 0)),
          );
      }

      const sla = evaluateSla(c, todayStr);
      if (sla) {
        if (sla.bucket === 'PAID_ON_TIME') entry.paidOnTimeCount += 1;
        else if (sla.bucket === 'PAID_DELAYED') entry.paidDelayedCount += 1;
        else if (sla.bucket === 'PENDING_OVERDUE') entry.overduePendingCount += 1;
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.finalApprovedAmount - a.finalApprovedAmount || b.totalClaims - a.totalClaims,
    );
  }, [scopedClaims, dimension, todayStr]);

  const dimensionFooterTotals = useMemo(() => {
    return dimensionRows.reduce(
      (acc, r) => ({
        totalClaims: acc.totalClaims + r.totalClaims,
        activeCount: acc.activeCount + r.activeCount,
        queryCount: acc.queryCount + r.queryCount,
        finalApprovedCount: acc.finalApprovedCount + r.finalApprovedCount,
        finalApprovedAmount: acc.finalApprovedAmount + r.finalApprovedAmount,
        settledAmount: acc.settledAmount + r.settledAmount,
        tdsAmount: acc.tdsAmount + r.tdsAmount,
        outstandingAmount: acc.outstandingAmount + r.outstandingAmount,
        paidOnTimeCount: acc.paidOnTimeCount + r.paidOnTimeCount,
        paidDelayedCount: acc.paidDelayedCount + r.paidDelayedCount,
        overduePendingCount: acc.overduePendingCount + r.overduePendingCount,
      }),
      {
        totalClaims: 0,
        activeCount: 0,
        queryCount: 0,
        finalApprovedCount: 0,
        finalApprovedAmount: 0,
        settledAmount: 0,
        tdsAmount: 0,
        outstandingAmount: 0,
        paidOnTimeCount: 0,
        paidDelayedCount: 0,
        overduePendingCount: 0,
      },
    );
  }, [dimensionRows]);

  return (
    <div className="space-y-6">
      {/* Header & Optional Hospital Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Hospital, Insurance &amp; TPA Payment Dashboard
          </h1>
          {!isAdmin && assignedHospital && (
            <p className="text-xs text-slate-500 mt-0.5">
              Scoped to your assigned hospital: {assignedHospital}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {(isAdmin || hospitalList.length > 1) && (
            <select
              value={hospitalFilter}
              onChange={(e) => setHospitalFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            >
              <option value="ALL">All Hospitals ({claims.length})</option>
              {hospitalList.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowVerticalSliders((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              showVerticalSliders
                ? 'bg-teal-700 text-white shadow-md'
                : 'text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200'
            }`}
          >
            <span>🎚️ Vertical Sliders</span>
          </button>
          <button
            type="button"
            onClick={onOpenPipeline}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Open Claims Pipeline
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showVerticalSliders && (
        <div className="bg-gradient-to-r from-teal-950 via-slate-900 to-indigo-950 text-white rounded-2xl p-6 shadow-xl border border-teal-800/40 space-y-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-teal-200 flex items-center gap-2">
                <span>🎚️ Interactive Vertical Sliders Filter Panel</span>
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Drag vertical sliders up and down to dynamically filter claims by max amount and SLA days threshold.
              </p>
            </div>
            <button
              onClick={() => {
                setMaxAmountFilter(10000000);
                setMaxDaysFilter(365);
              }}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-xs font-semibold rounded-lg transition text-slate-200 self-start sm:self-auto cursor-pointer"
            >
              Reset Filters
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            {/* Slider 1: Max Amount */}
            <div className="bg-slate-900/80 p-5 rounded-xl border border-slate-700/80 flex items-center gap-6">
              <div className="h-36 w-12 flex items-center justify-center shrink-0">
                <input
                  type="range"
                  min={10000}
                  max={10000000}
                  step={50000}
                  value={maxAmountFilter}
                  onChange={(e) => setMaxAmountFilter(Number(e.target.value))}
                  className="w-32 h-2 cursor-pointer accent-teal-400 transform -rotate-90 origin-center"
                />
              </div>
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Max Claim Amount Filter</div>
                <div className="text-xl font-bold font-mono text-teal-300 truncate">{formatINR(maxAmountFilter)}</div>
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  Showing claims with approved/billed amount ≤ {formatINR(maxAmountFilter)}.
                </div>
              </div>
            </div>

            {/* Slider 2: Max SLA Days */}
            <div className="bg-slate-900/80 p-5 rounded-xl border border-slate-700/80 flex items-center gap-6">
              <div className="h-36 w-12 flex items-center justify-center shrink-0">
                <input
                  type="range"
                  min={5}
                  max={365}
                  step={5}
                  value={maxDaysFilter}
                  onChange={(e) => setMaxDaysFilter(Number(e.target.value))}
                  className="w-32 h-2 cursor-pointer accent-amber-400 transform -rotate-90 origin-center"
                />
              </div>
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Max SLA Days Filter</div>
                <div className="text-xl font-bold font-mono text-amber-300 truncate">{maxDaysFilter} Days</div>
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  Showing SLA cases where duration/elapsed days ≤ {maxDaysFilter} days.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Claims &amp; Billed</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {overallTotals.totalClaims}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {formatINR(overallTotals.totalBilled)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Final Approved Claims</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {overallTotals.finalApprovedCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-emerald-700 font-medium">
              {formatINR(overallTotals.finalApprovedAmount)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Net Settled &amp; TDS</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-teal-800">
              {formatINR(overallTotals.settledAmount)}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              TDS {formatINR(overallTotals.tdsAmount)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">15-Day Payment On-Time Rate</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {slaStats.totalPaidMeasured > 0 ? `${slaStats.onTimeRate}%` : '—'}
            </span>
            <span className="text-xs font-mono tabular-nums text-red-700 font-medium">
              {slaStats.pendingOverdueCount} overdue &gt;15d
            </span>
          </div>
        </div>
      </div>

      {/* Section 1: Hospital / Insurance / TPA Wise Summary */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Hospital, Insurance Company &amp; TPA Wise Summary
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare claim volume, Final Approved value, Net Settled, TDS, Outstanding Due, and 15-day SLA performance.
            </p>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setDimension('HOSPITAL')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                dimension === 'HOSPITAL'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Hospital Wise
            </button>
            <button
              type="button"
              onClick={() => setDimension('INSURANCE')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                dimension === 'INSURANCE'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Insurance Wise
            </button>
            <button
              type="button"
              onClick={() => setDimension('TPA')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                dimension === 'TPA'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              TPA Wise
            </button>
          </div>
        </div>

        {dimensionRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No claims available for the selected hospital filter.
          </div>
        ) : (
          <div className="overflow-x-auto [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-slate-400">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    {dimension === 'HOSPITAL'
                      ? 'Hospital Name'
                      : dimension === 'INSURANCE'
                        ? 'Insurance Company'
                        : 'TPA Name'}
                  </th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Claims</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Active / Queries</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Final Approved</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Settled Net</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">TDS Deducted</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Pending Due</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Paid ≤15d / Overdue</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Recovery %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {dimensionRows.map((row) => {
                  const recoveryPct =
                    row.finalApprovedAmount > 0
                      ? Math.min(
                          100,
                          Math.round(
                            ((row.settledAmount + row.tdsAmount) / row.finalApprovedAmount) *
                              100,
                          ),
                        )
                      : 0;
                  return (
                    <tr key={row.name} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900 max-w-[260px] truncate">
                        {row.name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {row.totalClaims}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className="text-slate-700">{row.activeCount}</span>
                        {row.queryCount > 0 && (
                          <span className="text-red-700 font-semibold">
                            {' '}
                            / {row.queryCount}Q
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium whitespace-nowrap">
                        {formatINR(row.finalApprovedAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-800 font-semibold whitespace-nowrap">
                        {formatINR(row.settledAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatINR(row.tdsAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 font-medium whitespace-nowrap">
                        {formatINR(row.outstandingAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="text-emerald-700 font-semibold">
                          {row.paidOnTimeCount}
                        </span>
                        <span className="text-slate-400"> / </span>
                        <span
                          className={
                            row.overduePendingCount > 0
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {row.overduePendingCount}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2 justify-end">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                            <div
                              className="h-full bg-teal-700"
                              style={{ width: `${recoveryPct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-slate-700 w-9 text-right">
                            {recoveryPct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                  <td className="py-3 px-4">Total ({dimensionRows.length})</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {dimensionFooterTotals.totalClaims}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {dimensionFooterTotals.activeCount} / {dimensionFooterTotals.queryCount}Q
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                    {formatINR(dimensionFooterTotals.finalApprovedAmount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-800 whitespace-nowrap">
                    {formatINR(dimensionFooterTotals.settledAmount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {formatINR(dimensionFooterTotals.tdsAmount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                    {formatINR(dimensionFooterTotals.outstandingAmount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {dimensionFooterTotals.paidOnTimeCount} /{' '}
                    {dimensionFooterTotals.overduePendingCount}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {dimensionFooterTotals.finalApprovedAmount > 0
                      ? `${Math.min(
                          100,
                          Math.round(
                            ((dimensionFooterTotals.settledAmount +
                              dimensionFooterTotals.tdsAmount) /
                              dimensionFooterTotals.finalApprovedAmount) *
                              100,
                          ),
                        )}%`
                      : '0%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Section 2: 15-Day Payment SLA Tracker after Final Approval */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                15-Day Payment SLA Summary (After Final Approval)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Payment must be received within 15 days of Final Approval Date. Click any bucket card to filter cases.
              </p>
            </div>
            {slaFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSlaFilter('ALL')}
                className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer whitespace-nowrap"
              >
                Show All Final Approved ({slaRows.length})
              </button>
            )}
          </div>

          {/* 4 SLA Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() =>
                setSlaFilter((prev) => (prev === 'PAID_ON_TIME' ? 'ALL' : 'PAID_ON_TIME'))
              }
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                slaFilter === 'PAID_ON_TIME'
                  ? 'bg-emerald-50 border-emerald-400'
                  : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
                <span>Paid ≤ 15 Days (On-Time)</span>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                  {slaStats.paidOnTimeCount}
                </span>
                <span className="text-xs font-mono tabular-nums text-emerald-800 font-semibold">
                  {formatINR(slaStats.paidOnTimeAmount)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setSlaFilter((prev) => (prev === 'PAID_DELAYED' ? 'ALL' : 'PAID_DELAYED'))
              }
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                slaFilter === 'PAID_DELAYED'
                  ? 'bg-amber-50 border-amber-400'
                  : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-amber-800">
                <span>Paid &gt; 15 Days (Delayed)</span>
                <Clock className="w-4 h-4 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                  {slaStats.paidDelayedCount}
                </span>
                <span className="text-xs font-mono tabular-nums text-amber-800 font-semibold">
                  {formatINR(slaStats.paidDelayedAmount)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setSlaFilter((prev) =>
                  prev === 'PENDING_IN_WINDOW' ? 'ALL' : 'PENDING_IN_WINDOW',
                )
              }
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                slaFilter === 'PENDING_IN_WINDOW'
                  ? 'bg-sky-50 border-sky-400'
                  : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-sky-800">
                <span>Pending ≤ 15 Days (Due Soon)</span>
                <Clock className="w-4 h-4 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                  {slaStats.pendingWindowCount}
                </span>
                <span className="text-xs font-mono tabular-nums text-sky-800 font-semibold">
                  {formatINR(slaStats.pendingWindowAmount)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setSlaFilter((prev) =>
                  prev === 'PENDING_OVERDUE' ? 'ALL' : 'PENDING_OVERDUE',
                )
              }
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                slaFilter === 'PENDING_OVERDUE'
                  ? 'bg-red-50 border-red-400'
                  : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-red-800">
                <span>Pending &gt; 15 Days (Overdue)</span>
                <AlertTriangle className="w-4 h-4 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-xl font-bold font-mono tabular-nums text-red-700">
                  {slaStats.pendingOverdueCount}
                </span>
                <span className="text-xs font-mono tabular-nums text-red-800 font-semibold">
                  {formatINR(slaStats.pendingOverdueAmount)}
                </span>
              </div>
            </button>
          </div>
        </div>

        {filteredSlaRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No Final Approved claims match this 15-day SLA filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-slate-400">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Claim / Patient</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Hospital · TPA · Insurer</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Final Approval Date</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">15-Day Due Date</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Payment Date / UTR</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Days</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Approved / Settled</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">15-Day SLA Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSlaRows.map((row) => {
                  const c = row.claim;
                  const approvedAmt = c.finalApprovedAmount || c.finalBillAmount || 0;
                  let slaLabel = 'Date Missing';
                  let slaClass = 'text-slate-600 bg-slate-100 border-slate-200';
                  if (row.bucket === 'PAID_ON_TIME') {
                    slaLabel = 'Paid Within 15d';
                    slaClass = 'text-emerald-800 bg-emerald-50 border-emerald-200';
                  } else if (row.bucket === 'PAID_DELAYED') {
                    slaLabel = 'Paid After 15d';
                    slaClass = 'text-amber-800 bg-amber-50 border-amber-200';
                  } else if (row.bucket === 'PENDING_IN_WINDOW') {
                    const left = Math.max(0, SLA_DAYS - (row.daysValue ?? 0));
                    slaLabel = `Due in ${left}d`;
                    slaClass = 'text-sky-800 bg-sky-50 border-sky-200';
                  } else if (row.bucket === 'PENDING_OVERDUE') {
                    const late = Math.max(1, (row.daysValue ?? SLA_DAYS) - SLA_DAYS);
                    slaLabel = `Overdue +${late}d`;
                    slaClass = 'text-red-800 bg-red-50 border-red-200';
                  }

                  return (
                    <tr
                      key={c.id}
                      onClick={() => onOpenClaim(c.id)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{c.patientName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {c.claimNumber} · {c.patientId}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[240px]">
                        <div className="text-slate-900 truncate">{c.hospital}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {c.tpaName} · {c.insuranceCompany}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        <div>{row.approvalDate || 'Not set'}</div>
                        {c.finalApprovalRef && (
                          <div className="text-slate-500">{c.finalApprovalRef}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {row.dueDate || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        <div>{row.isPaid ? row.paymentDate || 'Paid' : 'Pending'}</div>
                        {c.utrReference && (
                          <div className="text-slate-500">{c.utrReference}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {row.daysValue !== null ? `${row.daysValue}d` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-emerald-700">{formatINR(approvedAmt)}</div>
                        <div className="text-teal-800 font-semibold">
                          {c.settlementAmount > 0 ? formatINR(c.settlementAmount) : '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${slaClass}`}
                        >
                          {slaLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
