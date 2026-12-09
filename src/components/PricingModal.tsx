import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { BillingCycle, SubscriptionTier } from '../types/workbench';
import { getTierPrice, TIER_DEFINITIONS } from '../config/tiers';

interface PricingModalProps {
  open: boolean;
  onClose: () => void;
  currentTier: SubscriptionTier;
  currentCycle: BillingCycle;
  isSignedIn: boolean;
  onRequireAuth: () => void;
  onSelectPlan: (tier: SubscriptionTier, cycle: BillingCycle) => Promise<void>;
}

export const PricingModal: React.FC<PricingModalProps> = ({
  open,
  onClose,
  currentTier,
  currentCycle,
  isSignedIn,
  onRequireAuth,
  onSelectPlan,
}) => {
  const [cycle, setCycle] = useState<BillingCycle>(currentCycle);
  const [savingTier, setSavingTier] = useState<SubscriptionTier | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setCycle(currentCycle);
  }, [currentCycle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const tiers: SubscriptionTier[] = ['free', 'pro', 'lab'];

  const handleChoose = async (tier: SubscriptionTier) => {
    if (!isSignedIn) {
      onClose();
      onRequireAuth();
      return;
    }
    setSavingTier(tier);
    try {
      await onSelectPlan(tier, cycle);
      onClose();
    } finally {
      setSavingTier(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-xl border border-white/[0.12] bg-[#09090C] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="WorkBench Monthly Plans"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
              WorkBench Monthly Plans
            </h2>
            <p className="mt-1 text-xs text-[#8E8E98]">
              Scale AI reasoning depth, WebGPU 4D tile capacity, OpenQASM qubit limits, and 200k formal auto-distillation.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#111114] p-1 text-xs">
              <button
                type="button"
                onClick={() => setCycle('monthly')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  cycle === 'monthly' ? 'bg-white text-[#050505]' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle('annual')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  cycle === 'annual' ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                Annual (Save 18%)
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
              aria-label="Close pricing modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          {tiers.map((tierId) => {
            const def = TIER_DEFINITIONS[tierId];
            const price = getTierPrice(tierId, cycle);
            const isActive = isSignedIn && currentTier === tierId;
            const isHighlighted = tierId === 'pro';

            return (
              <div
                key={tierId}
                className={`flex flex-col justify-between rounded-xl border p-5 ${
                  isHighlighted
                    ? 'border-[#FF5516]/60 bg-[#120D0B]'
                    : 'border-white/[0.08] bg-[#0E0E12]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-lg font-semibold text-white">{def.name}</h3>
                    {isActive && (
                      <span className="font-mono text-[11px] text-[#10B981]">Active</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#8E8E98]">{def.tagline}</p>

                  <div className="mt-5 flex items-baseline gap-1 font-display tabular-nums">
                    <span className="text-3xl font-semibold text-white">${price}</span>
                    <span className="text-xs text-[#8E8E98]">
                      /mo{cycle === 'annual' && price > 0 ? ' billed yearly' : ''}
                    </span>
                  </div>

                  <ul className="mt-5 space-y-2.5 border-t border-white/[0.08] pt-4 text-xs text-[#D4D4DC]">
                    {def.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={savingTier === tierId || (isActive && currentCycle === cycle)}
                  onClick={() => void handleChoose(tierId)}
                  className={`mt-6 w-full rounded-lg py-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    isHighlighted
                      ? 'bg-[#FF5516] text-white hover:bg-[#FF6A33]'
                      : isActive
                      ? 'border border-white/[0.14] bg-[#141418] text-[#8E8E98]'
                      : 'bg-white text-[#050505] hover:bg-[#E4E4EA]'
                  }`}
                >
                  {savingTier === tierId
                    ? 'Updating Plan...'
                    : !isSignedIn
                    ? 'Sign in to Continue'
                    : isActive && currentCycle === cycle
                    ? 'Current Plan'
                    : isActive
                    ? `Switch to ${cycle === 'annual' ? 'Annual' : 'Monthly'} Billing`
                    : tierId === 'free'
                    ? `Select ${def.name}`
                    : `Upgrade to ${def.name}`}
                </button>
              </div>
            );
          })}
        </div>

        <p className="mt-4 text-center text-[11px] text-[#7D8291]">
          Billing cycle changes update immediately; paid tier upgrades require verified checkout or workspace admin provisioning.
        </p>
      </div>
    </div>
  );
};
