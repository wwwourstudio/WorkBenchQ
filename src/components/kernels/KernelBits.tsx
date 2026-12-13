import React from 'react';
import { Check, Minus } from 'lucide-react';
import {
  KERNEL_DOMAIN_LABEL,
  KERNEL_STATUS_LABEL,
  type KernelStatus,
  type PublicKernel,
} from '../../engine/kernelsOfTruth.ts';
import { StatusPill, type Tone } from '../neural/NeuralUi.tsx';

export const STATUS_TONE: Record<KernelStatus, Tone> = {
  open: 'neutral',
  in_progress: 'warning',
  solved: 'positive',
};

export const KernelStatusPill: React.FC<{ status: KernelStatus }> = ({ status }) => (
  <StatusPill tone={STATUS_TONE[status]}>{KERNEL_STATUS_LABEL[status]}</StatusPill>
);

export const DomainChip: React.FC<{ domain: PublicKernel['domain'] }> = ({ domain }) => (
  <span className="inline-flex items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10.5px] text-[#A3A8B6]">
    {KERNEL_DOMAIN_LABEL[domain]}
  </span>
);

const CheckRow: React.FC<{ ok: boolean; label: string; detail: string }> = ({ ok, label, detail }) => (
  <li className="flex items-start gap-2">
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
        ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-white/10 text-[#6B7080]'
      }`}
    >
      {ok ? <Check className="h-2.5 w-2.5" /> : <Minus className="h-2.5 w-2.5" />}
    </span>
    <span className="min-w-0">
      <span className={`text-[12.5px] font-medium ${ok ? 'text-fg' : 'text-[#7E8494]'}`}>{label}</span>
      <span className="block text-[11.5px] leading-snug text-[#8E94A4]">{detail}</span>
    </span>
  </li>
);

/** The three checks behind a solved kernel, in plain words. */
export const ProofChecks: React.FC<{ kernel: PublicKernel; compact?: boolean }> = ({ kernel, compact }) => {
  const p = kernel.proof;
  const verified = p.snark === 'verified';
  return (
    <ul className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-3'}`}>
      <CheckRow
        ok={verified && p.checks.q15}
        label="SNARK verified"
        detail={
          verified
            ? `Groth16 receipt, ${p.lanes} lanes, ${p.silentPct}% silent at ε=${p.envelope?.epsQ15}`
            : 'No receipt yet'
        }
      />
      <CheckRow
        ok={verified && p.checks.guardrail}
        label="Guardrail passed"
        detail={verified ? 'No tamper, no Byzantine packet, hash chain intact' : 'Checked when solved'}
      />
      <CheckRow
        ok={verified && p.checks.lean}
        label="Lean codec"
        detail={verified ? 'Residual codec proved in Q15Bounds.lean' : 'Checked when solved'}
      />
    </ul>
  );
};

export function shortHash(x: string | undefined, n = 10): string {
  if (!x) return '—';
  const hex = BigInt(x).toString(16);
  return `0x${hex.slice(0, n)}…`;
}

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
