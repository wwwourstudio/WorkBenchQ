/**
 * Shared, read-only view of the Kernels of Truth hub for other pages (the control room
 * strip, Neural Engine guardrails, Releases). One poll for the whole app.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { PublicKernel } from '../engine/kernelsOfTruth.ts';
import { listCandidates, listKernels, onCandidatesChanged, type KernelCandidate } from './kernelsService.ts';

interface HubState {
  kernels: PublicKernel[];
  candidates: KernelCandidate[];
  loaded: boolean;
  offline: boolean;
}

const POLL_MS = 60_000;
let state: HubState = { kernels: [], candidates: [], loaded: false, offline: false };
const listeners = new Set<() => void>();
let subscribers = 0;
let timer: number | null = null;
let unsubCandidates: (() => void) | null = null;

function set(patch: Partial<HubState>): void {
  const next: HubState = { ...state, ...patch };
  if (!Array.isArray(next.kernels)) next.kernels = [];
  if (!Array.isArray(next.candidates)) next.candidates = [];
  state = next;
  listeners.forEach((l) => l());
}

export async function refreshKernelHub(): Promise<void> {
  try {
    const kernels = await listKernels();
    set({ kernels: Array.isArray(kernels) ? kernels : [], loaded: true, offline: false });
  } catch {
    set({ loaded: true, offline: true });
  }
}

function start(): void {
  if (typeof window === 'undefined') return;
  set({ candidates: listCandidates() });
  unsubCandidates = onCandidatesChanged((c) => set({ candidates: c }));
  void refreshKernelHub();
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshKernelHub();
  }, POLL_MS);
}

function stop(): void {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  unsubCandidates?.();
  unsubCandidates = null;
}

export function useKernelHub(): HubState {
  useEffect(() => {
    subscribers += 1;
    if (subscribers === 1) start();
    return () => {
      subscribers -= 1;
      if (subscribers === 0) stop();
    };
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export interface HubTotals {
  solved: number;
  open: number;
  waitingOnDevice: number;
  openBountyCents: number;
  openBountyShotsK: number;
  awardedCents: number;
}

export function hubTotals(s: Pick<HubState, 'kernels' | 'candidates'>): HubTotals {
  const kernels = Array.isArray(s?.kernels) ? s.kernels : [];
  const candidates = Array.isArray(s?.candidates) ? s.candidates : [];
  let openBountyCents = 0;
  let openBountyShotsK = 0;
  let awardedCents = 0;
  for (const k of kernels) {
    const bounties = Array.isArray(k?.bounties) ? k.bounties : [];
    for (const b of bounties) {
      if (k.status !== 'solved' && (b.state === 'pledged' || b.state === 'held')) {
        openBountyCents += b.amountCents;
        openBountyShotsK += b.shotsK ?? 0;
      }
      if (b.state === 'awarded' || b.state === 'released') awardedCents += b.amountCents;
    }
  }
  return {
    solved: kernels.filter((k) => k.status === 'solved').length,
    open: kernels.filter((k) => k.status !== 'solved').length,
    waitingOnDevice: candidates.length,
    openBountyCents,
    openBountyShotsK,
    awardedCents,
  };
}
