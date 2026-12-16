import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Send,
} from 'lucide-react';
import { STATUS_META, type ClaimStatus } from '../types/claim';

interface StatusLabelProps {
  status: ClaimStatus;
}

export function StatusLabel({ status }: StatusLabelProps) {
  const meta = STATUS_META[status] || STATUS_META.PATIENT_ENTRY;

  const toneClasses: Record<typeof meta.tone, string> = {
    neutral: 'text-slate-700',
    amber: 'text-amber-700',
    crimson: 'text-red-700',
    emerald: 'text-emerald-700',
    sky: 'text-sky-700',
  };

  const Icon =
    meta.tone === 'emerald'
      ? CheckCircle2
      : meta.tone === 'crimson'
        ? AlertCircle
        : meta.tone === 'amber'
          ? Clock
          : meta.tone === 'sky'
            ? Send
            : FileText;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${toneClasses[meta.tone]}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
