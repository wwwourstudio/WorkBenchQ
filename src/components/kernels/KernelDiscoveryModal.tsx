import React, { useEffect, useRef, useState } from 'react';
import { Lock, Sparkles, X } from 'lucide-react';
import { formatUsd, totalPledgedCents, type KernelCreditMode } from '../../engine/kernelsOfTruth.ts';
import { setKernelCredit, type KernelDiscovery } from '../../services/kernelsService.ts';
import { Button } from '../neural/NeuralUi.tsx';
import { DomainChip, ProofChecks } from './KernelBits.tsx';
import { KernelConfetti } from './KernelConfetti.tsx';

interface Props {
  discovery: KernelDiscovery;
  /** Name shown when the user picks "Show my username". */
  displayName: string | null;
  onClose(): void;
  onOpenHub(kernelId: string): void;
  onRequireAuth(): void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

export const KernelDiscoveryModal: React.FC<Props> = ({ discovery, displayName, onClose, onOpenHub, onRequireAuth }) => {
  const { kernel, outcome, canUseUsername, claimSecret } = discovery;
  const usernameAllowed = canUseUsername && Boolean(displayName);
  const [mode, setMode] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const pledged = totalPledgedCents(kernel);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async (thenOpenHub: boolean) => {
    setBusy(true);
    setError(null);
    try {
      // Credit starts anonymous on the server; only send a change when the user asks for their name.
      if (mode === 'username') await setKernelCredit(kernel.id, claimSecret, 'username', displayName ?? undefined);
      if (thenOpenHub) onOpenHub(kernel.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your credit choice.');
    } finally {
      setBusy(false);
    }
  };

  const option = (value: KernelCreditMode, title: string, hint: string, disabled = false) => {
    const active = mode === value;
    return (
      <label
        className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
          disabled
            ? 'cursor-not-allowed border-white/[0.06] opacity-60'
            : active
              ? 'border-line-strong bg-tint'
              : 'border-white/[0.08] hover:border-accent/50'
        }`}
      >
        <input
          type="radio"
          name="kernel-credit"
          value={value}
          checked={active}
          disabled={disabled}
          onChange={() => setMode(value)}
          className="mt-0.5 h-3.5 w-3.5 accent-[#a8836f]"
        />
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-white">{title}</span>
          <span className="block text-[11.5px] text-[#8E94A4]">{hint}</span>
        </span>
      </label>
    );
  };

  return (
    <>
      <KernelConfetti burstKey={kernel.id} />
      <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="kernel-discovery-title"
          onClick={(e) => e.stopPropagation()}
          className="relative max-h-[96dvh] w-full max-w-[480px] overflow-y-auto rounded-t-2xl border border-white/[0.09] bg-[#121318] px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] outline-none motion-safe:animate-[wb-sheet-in_260ms_cubic-bezier(.2,.8,.2,1)] sm:rounded-2xl sm:px-6 sm:pb-6"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`absolute right-3 top-3 rounded-md p-1.5 text-[#8E94A4] hover:bg-white/[0.05] hover:text-white ${FOCUS}`}
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-tint text-emphasis">
            <Sparkles className="h-5 w-5" />
          </div>
          <h2 id="kernel-discovery-title" className="mt-3 font-display text-xl font-semibold tracking-tight text-white">
            Congrats! You've uncovered a Kernel of Truth
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[#A3A8B6]">
            {outcome === 'solved'
              ? 'Your run solved an open kernel from the hub.'
              : 'Your run proved something no one had recorded yet.'}
            {pledged > 0 && ` ${formatUsd(pledged)} in bounty pledges are now credited to the solver. They are pledges only: no money moves until payments go live.`}
          </p>

          <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#181A21] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <DomainChip domain={kernel.domain} />
              <span className="font-mono text-[10.5px] text-[#7E8494]">{kernel.fingerprint}</span>
            </div>
            <h3 className="mt-2 font-display text-[15px] font-semibold text-white">{kernel.title}</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#9499A8]">{kernel.statement}</p>
            <div className="mt-3 border-t border-white/[0.06] pt-3">
              <ProofChecks kernel={kernel} compact />
            </div>
          </div>

          <p className="mt-3 flex items-start gap-2 text-[11.5px] leading-snug text-[#8E94A4]">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Only the proof and the 3-bit packets were shared. Your true states and the run itself stayed on this device.
          </p>

          <fieldset className="mt-4">
            <legend className="text-[12px] font-medium text-emphasis">How should the hub credit you?</legend>
            <div className="mt-2 grid gap-2">
              {option(
                'username',
                usernameAllowed ? `Show my username (${displayName})` : 'Show my username',
                usernameAllowed ? 'Your name appears on the kernel and any bounty.' : 'Sign in before your next discovery to put your name on it.',
                !usernameAllowed,
              )}
              {option('anonymous', 'Stay anonymous', 'The kernel is listed as solved by Anonymous.')}
            </div>
            {!usernameAllowed && !canUseUsername && (
              <button
                type="button"
                onClick={onRequireAuth}
                className={`mt-2 text-[11.5px] text-[#A3A8B6] underline decoration-white/20 underline-offset-2 hover:text-accent ${FOCUS}`}
              >
                Sign in
              </button>
            )}
          </fieldset>

          {error && <p role="alert" className="mt-3 text-[12px] text-rose-300">{error}</p>}

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => void save(false)} disabled={busy}>
              Save
            </Button>
            <Button variant="primary" onClick={() => void save(true)} busy={busy}>
              Save and open Kernels of Truth
            </Button>
          </div>
        </div>
      </div>
    </>
  );
};
