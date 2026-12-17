import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { formatINR, type ClaimRecord } from '../types/claim';
import { StatusLabel } from './StatusLabel';

export type ClaimColumnId =
  | 'claimPatient'
  | 'policyDetails'
  | 'hospitalTpaInsurer'
  | 'doa'
  | 'dod'
  | 'preAuthDate'
  | 'diagnosis'
  | 'status'
  | 'billAmount'
  | 'finalDeductions'
  | 'approvedAmount'
  | 'tdsAmount'
  | 'settledAmount'
  | 'outstandingBalance'
  | 'dispatchUtr'
  | 'approvalRefs'
  | 'paymentDate';

export interface ClaimColumnDef {
  id: ClaimColumnId;
  label: string;
  align?: 'left' | 'right';
  defaultVisible: boolean;
  getCsvValue: (c: ClaimRecord) => string | number;
  renderCell: (c: ClaimRecord) => React.ReactNode;
}

export const CLAIM_TABLE_COLUMNS: ClaimColumnDef[] = [
  {
    id: 'claimPatient',
    label: 'Claim / Patient',
    defaultVisible: true,
    getCsvValue: (c) => `${c.claimNumber} | ${c.patientName} (${c.patientId})`,
    renderCell: (c) => (
      <div>
        <div className="font-semibold text-slate-900">{c.patientName}</div>
        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
          {c.claimNumber} · {c.patientId}
        </div>
      </div>
    ),
  },
  {
    id: 'policyDetails',
    label: 'Policy / Member ID',
    defaultVisible: false,
    getCsvValue: (c) =>
      [c.policyHolderName, c.policyNumber, c.memberId].filter(Boolean).join(' | '),
    renderCell: (c) => (
      <div className="max-w-[220px]">
        <div className="text-slate-900 truncate">{c.policyHolderName || '—'}</div>
        <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
          {[c.policyNumber, c.memberId].filter(Boolean).join(' · ') || '—'}
        </div>
      </div>
    ),
  },
  {
    id: 'hospitalTpaInsurer',
    label: 'Hospital · TPA · Insurer',
    defaultVisible: true,
    getCsvValue: (c) => `${c.hospital} | ${c.tpaName} | ${c.insuranceCompany}`,
    renderCell: (c) => (
      <div className="max-w-[260px]">
        <div className="text-slate-900 truncate">{c.hospital}</div>
        <div className="text-[11px] text-slate-500 truncate mt-0.5">
          {c.tpaName} · {c.insuranceCompany}
        </div>
      </div>
    ),
  },
  {
    id: 'doa',
    label: 'DOA',
    defaultVisible: true,
    getCsvValue: (c) => c.admissionDate || '',
    renderCell: (c) => (
      <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
        {c.admissionDate || '—'}
      </span>
    ),
  },
  {
    id: 'dod',
    label: 'DOD',
    defaultVisible: true,
    getCsvValue: (c) => c.dischargeDate || '',
    renderCell: (c) => (
      <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
        {c.dischargeDate || '—'}
      </span>
    ),
  },
  {
    id: 'preAuthDate',
    label: 'Pre-Auth Date',
    defaultVisible: false,
    getCsvValue: (c) => c.preAuthApprovalDate || '',
    renderCell: (c) => (
      <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
        {c.preAuthApprovalDate || '—'}
      </span>
    ),
  },
  {
    id: 'diagnosis',
    label: 'Diagnosis',
    defaultVisible: false,
    getCsvValue: (c) => c.diagnosis || '',
    renderCell: (c) => (
      <div className="max-w-[220px] truncate text-slate-700" title={c.diagnosis}>
        {c.diagnosis || '—'}
      </div>
    ),
  },
  {
    id: 'status',
    label: 'Status',
    defaultVisible: true,
    getCsvValue: (c) => c.status,
    renderCell: (c) => (
      <div className="whitespace-nowrap">
        <StatusLabel status={c.status} />
      </div>
    ),
  },
  {
    id: 'billAmount',
    label: 'Est. / Final Bill',
    align: 'right',
    defaultVisible: true,
    getCsvValue: (c) => c.finalBillAmount || c.estimatedClaimAmount || 0,
    renderCell: (c) => (
      <div className="text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
        {formatINR(c.finalBillAmount || c.estimatedClaimAmount)}
      </div>
    ),
  },
  {
    id: 'finalDeductions',
    label: 'TPA Deductions',
    align: 'right',
    defaultVisible: false,
    getCsvValue: (c) =>
      (c.finalDiscount || 0) +
      (c.finalCoPay || 0) +
      (c.finalDeductibles || 0) +
      (c.finalOtherDeductions || 0),
    renderCell: (c) => {
      const totalDed =
        (c.finalDiscount || 0) +
        (c.finalCoPay || 0) +
        (c.finalDeductibles || 0) +
        (c.finalOtherDeductions || 0);
      const parts = [
        c.finalDiscount > 0 ? `Disc ${formatINR(c.finalDiscount)}` : '',
        c.finalCoPay > 0 ? `Co-Pay ${formatINR(c.finalCoPay)}` : '',
        c.finalDeductibles > 0 ? `Ded ${formatINR(c.finalDeductibles)}` : '',
        c.finalOtherDeductions > 0 ? `Other ${formatINR(c.finalOtherDeductions)}` : '',
      ].filter(Boolean);
      return (
        <div
          className="text-right font-mono tabular-nums text-red-700 whitespace-nowrap"
          title={parts.join(' | ')}
        >
          {totalDed > 0 ? formatINR(totalDed) : '—'}
        </div>
      );
    },
  },
  {
    id: 'approvedAmount',
    label: 'Approved',
    align: 'right',
    defaultVisible: true,
    getCsvValue: (c) => c.finalApprovedAmount || c.preAuthApprovedAmount || 0,
    renderCell: (c) => (
      <div className="text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
        {formatINR(c.finalApprovedAmount || c.preAuthApprovedAmount)}
      </div>
    ),
  },
  {
    id: 'tdsAmount',
    label: 'TDS',
    align: 'right',
    defaultVisible: false,
    getCsvValue: (c) => c.tdsAmount || 0,
    renderCell: (c) => (
      <div className="text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
        {c.tdsAmount > 0 ? `${formatINR(c.tdsAmount)} (${c.tdsPercent}%)` : '—'}
      </div>
    ),
  },
  {
    id: 'settledAmount',
    label: 'Settled',
    align: 'right',
    defaultVisible: true,
    getCsvValue: (c) => c.settlementAmount || 0,
    renderCell: (c) => (
      <div className="text-right font-mono tabular-nums font-semibold text-teal-800 whitespace-nowrap">
        {formatINR(c.settlementAmount)}
      </div>
    ),
  },
  {
    id: 'outstandingBalance',
    label: 'Pending Due',
    align: 'right',
    defaultVisible: false,
    getCsvValue: (c) => c.outstandingBalance || 0,
    renderCell: (c) => (
      <div className="text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
        {formatINR(c.outstandingBalance)}
      </div>
    ),
  },
  {
    id: 'approvalRefs',
    label: 'Pre-Auth / Final Ref',
    defaultVisible: false,
    getCsvValue: (c) =>
      [c.preAuthApprovalRef, c.finalApprovalRef].filter(Boolean).join(' / '),
    renderCell: (c) => (
      <div className="font-mono text-[11px] text-slate-600 whitespace-nowrap">
        <div>PA: {c.preAuthApprovalRef || '—'}</div>
        <div className="text-slate-500">FA: {c.finalApprovalRef || '—'}</div>
      </div>
    ),
  },
  {
    id: 'paymentDate',
    label: 'Payment Date',
    defaultVisible: false,
    getCsvValue: (c) => c.paymentDate || '',
    renderCell: (c) => (
      <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
        {c.paymentDate || '—'}
      </span>
    ),
  },
  {
    id: 'dispatchUtr',
    label: 'Dispatch / UTR',
    defaultVisible: true,
    getCsvValue: (c) =>
      c.utrReference
        ? `UTR: ${c.utrReference}`
        : c.courierPodNo
          ? `POD: ${c.courierPodNo}`
          : c.portalDocRef
            ? `Portal: ${c.portalDocRef}`
            : '',
    renderCell: (c) => (
      <span className="font-mono text-[11px] text-slate-600 whitespace-nowrap">
        {c.utrReference
          ? `UTR: ${c.utrReference}`
          : c.courierPodNo
            ? `POD: ${c.courierPodNo}`
            : c.portalDocRef
              ? `Portal: ${c.portalDocRef}`
              : '—'}
      </span>
    ),
  },
];

export const DEFAULT_COLUMN_ORDER: ClaimColumnId[] = CLAIM_TABLE_COLUMNS.map((c) => c.id);
export const DEFAULT_VISIBLE_COLUMNS: ClaimColumnId[] = CLAIM_TABLE_COLUMNS.filter(
  (c) => c.defaultVisible,
).map((c) => c.id);

const STORAGE_KEY = 'hs_pipeline_columns_v1';

export interface StoredColumnPrefs {
  order: ClaimColumnId[];
  visible: ClaimColumnId[];
}

export function loadStoredColumnPrefs(): StoredColumnPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredColumnPrefs>;
      const validIds = new Set(DEFAULT_COLUMN_ORDER);
      const order = Array.isArray(parsed.order)
        ? [
            ...parsed.order.filter((id): id is ClaimColumnId => validIds.has(id)),
            ...DEFAULT_COLUMN_ORDER.filter((id) => !parsed.order!.includes(id)),
          ]
        : DEFAULT_COLUMN_ORDER;
      const visible = Array.isArray(parsed.visible)
        ? parsed.visible.filter((id): id is ClaimColumnId => validIds.has(id))
        : DEFAULT_VISIBLE_COLUMNS;
      if (visible.length > 0) {
        return { order, visible };
      }
    }
  } catch {
    // Ignore invalid storage
  }
  return {
    order: DEFAULT_COLUMN_ORDER,
    visible: DEFAULT_VISIBLE_COLUMNS,
  };
}

export function saveStoredColumnPrefs(prefs: StoredColumnPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage error
  }
}

interface ColumnSelectorPopoverProps {
  columnOrder: ClaimColumnId[];
  visibleColumns: ClaimColumnId[];
  onToggle: (id: ClaimColumnId) => void;
  onMove: (id: ClaimColumnId, direction: 'up' | 'down') => void;
  onReset: () => void;
}

export function ColumnSelectorPopover({
  columnOrder,
  visibleColumns,
  onToggle,
  onMove,
  onReset,
}: ColumnSelectorPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const colMap = new Map(CLAIM_TABLE_COLUMNS.map((c) => [c.id, c]));

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <SlidersHorizontal className="w-3.5 h-3.5 text-teal-700" />
        <span>
          Headers ({visibleColumns.length}/{CLAIM_TABLE_COLUMNS.length})
        </span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-2.5 z-40">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Select &amp; Order Headers
            </span>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-1 pr-0.5">
            {columnOrder.map((colId, idx) => {
              const col = colMap.get(colId);
              if (!col) return null;
              const checked = visibleColumns.includes(colId);
              const disableUncheck = checked && visibleColumns.length <= 1;

              return (
                <div
                  key={colId}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50"
                >
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disableUncheck}
                      onChange={() => onToggle(colId)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <span className="truncate font-medium">{col.label}</span>
                  </label>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMove(colId, 'up')}
                      className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                      aria-label={`Move ${col.label} up`}
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === columnOrder.length - 1}
                      onClick={() => onMove(colId, 'down')}
                      className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                      aria-label={`Move ${col.label} down`}
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
