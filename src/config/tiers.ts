import { BillingCycle, SubscriptionTier } from '../types/workbench';

export interface TierDefinition {
  id: SubscriptionTier;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  annualMonthlyPriceUsd: number;
  dailyPromptLimit: number;
  maxTiles: number;
  maxQubits: number;
  allowWebGpu: boolean;
  allowCodegen: boolean;
  allowMonteCarloDistill: boolean;
  thinkingMode: 'low' | 'medium' | 'high';
  ctaLabel: string;
  features: string[];
}

export const TIER_DEFINITIONS: Record<SubscriptionTier, TierDefinition> = {
  free: {
    id: 'free',
    name: 'Starter',
    tagline: 'Explore WorkBench chat, core Q15 gating, and 6Q simulation.',
    monthlyPriceUsd: 0,
    annualMonthlyPriceUsd: 0,
    dailyPromptLimit: 15,
    maxTiles: 128,
    maxQubits: 6,
    allowWebGpu: false,
    allowCodegen: false,
    allowMonteCarloDistill: false,
    thinkingMode: 'low',
    ctaLabel: 'Current Free Plan',
    features: [
      '15 AI Chat prompts / day (Fast reasoning)',
      'Up to 128 4D tiles on CPU Q15 fallback',
      '6-qubit statevector OpenQASM 3.0 solver',
      'Local JSON trace & sweep exports',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Full WebGPU acceleration, 10Q Bloch inspection & cloud history.',
    monthlyPriceUsd: 29,
    annualMonthlyPriceUsd: 24,
    dailyPromptLimit: 500,
    maxTiles: 512,
    maxQubits: 10,
    allowWebGpu: true,
    allowCodegen: true,
    allowMonteCarloDistill: false,
    thinkingMode: 'medium',
    ctaLabel: 'Upgrade to Pro',
    features: [
      '500 AI Chat prompts / day (Balanced reasoning)',
      'WebGPU WGSL compute up to 512 4D tiles',
      '10-qubit solver + interactive 3D Bloch sphere',
      'Cloud-saved chat threads & quantum workspaces',
      'Rust, WGSL & Lean 4 codegen export',
    ],
  },
  lab: {
    id: 'lab',
    name: 'Quantum Lab',
    tagline: 'Unlimited research capacity, 200k auto-distill & PQC audits.',
    monthlyPriceUsd: 149,
    annualMonthlyPriceUsd: 119,
    dailyPromptLimit: 10000,
    maxTiles: 1024,
    maxQubits: 10,
    allowWebGpu: true,
    allowCodegen: true,
    allowMonteCarloDistill: true,
    thinkingMode: 'high',
    ctaLabel: 'Upgrade to Quantum Lab',
    features: [
      'Unlimited AI Chat prompts (Deep reasoning)',
      '1,024+ tile batches & 64-tick D3/WebGPU telemetry',
      '200,000-trial Monte Carlo + Q15 Auto-Distiller',
      'Full 3-node Causal PQC & SNARK audit exports',
      'Priority workspace sync across devices',
    ],
  },
};

export function getTierPrice(tier: SubscriptionTier, cycle: BillingCycle): number {
  const def = TIER_DEFINITIONS[tier];
  return cycle === 'annual' ? def.annualMonthlyPriceUsd : def.monthlyPriceUsd;
}
