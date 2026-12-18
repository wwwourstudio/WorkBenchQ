import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { experimentDossierStore } from '../engine/experimentDossierStore';
import type { NavTab } from '../types/workbench';

interface OnboardingTourStripProps {
  onSendSamplePrompt: (prompt: string) => void;
  onNavigateTab: (tab: NavTab) => void;
}

const DISMISS_STORAGE_KEY = 'wb_quickstart_tour_dismissed_v1';

function readDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export const OnboardingTourStrip: React.FC<OnboardingTourStripProps> = ({
  onSendSamplePrompt,
  onNavigateTab,
}) => {
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed());
  const [mpcResult, setMpcResult] = useState<string | null>(null);
  const [mpcBusy, setMpcBusy] = useState(false);
  const [dossierSaved, setDossierSaved] = useState(false);

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore storage failure
    }
  };

  const handleRunMpcSample = async () => {
    if (mpcBusy) return;
    setMpcBusy(true);
    try {
      const plan = await jepaFunctionBus.runDeterministicMpcPlan();
      setMpcResult(`${plan.bestCandidate.shortLabel} (−${plan.bestCandidate.energyDropPct}%)`);
      await experimentDossierStore.captureCurrentDossier({
        title: 'Quick-Start 8×8 MPC Baseline',
        sourceStudio: 'chat',
        tags: ['quickstart'],
      });
      setDossierSaved(true);
    } finally {
      setMpcBusy(false);
    }
  };

  return (
    <section
      aria-label="Interactive Quick-Start Walkthrough"
      className="mt-3 sm:mt-4 rounded-[14px] border border-white/[0.085] bg-[#13151A]/95 p-3 sm:p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#ff7a3d]" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-white">
            Quick-Start Lab
          </span>
          <span className="hidden font-mono text-[10.5px] text-[#8E93A4] sm:inline">
            · 3 live actions to explore WorkBenchQ
          </span>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss quick-start lab"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#8E93A4] transition-colors hover:bg-[#1E222D] hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() =>
            onSendSamplePrompt(
              'Generate a clean 4-qubit GHZ OpenQASM 3.0 circuit and explain its stabilizer parity.',
            )
          }
          className="flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] border border-white/[0.08] bg-[#181B23]/90 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/55 hover:bg-[#1E222D]"
        >
          <div className="min-w-0">
            <div className="truncate text-[11.5px] font-medium text-white">
              1. Generate &amp; Run 4Q GHZ
            </div>
            <div className="truncate text-[10.5px] text-[#8E93A4]">
              Simulate inline inside Chat
            </div>
          </div>
          <Play className="h-3.5 w-3.5 shrink-0 text-[#ff7a3d]" aria-hidden="true" />
        </button>

        <button
          type="button"
          disabled={mpcBusy}
          onClick={() => void handleRunMpcSample()}
          className="flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] border border-white/[0.08] bg-[#181B23]/90 px-3 py-2 text-left transition-colors hover:border-emerald-400/50 hover:bg-[#1E222D] disabled:opacity-60"
        >
          <div className="min-w-0">
            <div className="truncate text-[11.5px] font-medium text-white">
              {mpcResult ? '2. MPC Solved & Saved' : '2. Run 8×8 Q15 MPC'}
            </div>
            <div className="truncate font-mono text-[10.5px] text-[#8E93A4]">
              {mpcBusy
                ? 'Rolling out H=6 horizon…'
                : mpcResult
                  ? `${mpcResult}${dossierSaved ? ' · Dossier saved' : ''}`
                  : 'Zero-LLM deterministic planner'}
            </div>
          </div>
          {mpcResult ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('qpus')}
          className="flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] border border-white/[0.08] bg-[#181B23]/90 px-3 py-2 text-left transition-colors hover:border-white/[0.2] hover:bg-[#1E222D]"
        >
          <div className="min-w-0">
            <div className="truncate text-[11.5px] font-medium text-white">
              3. Live Multi-Vendor QPUs
            </div>
            <div className="truncate text-[10.5px] text-[#8E93A4]">
              IBM, IonQ, Quantinuum, QuEra &amp; AWS
            </div>
          </div>
          <Cpu className="h-3.5 w-3.5 shrink-0 text-[#8E93A4]" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};
