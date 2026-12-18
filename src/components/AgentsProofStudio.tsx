import React from 'react';
import { BrainCircuit, History, ShieldCheck, Zap } from 'lucide-react';
import type { NavTab } from '../types/workbench';

export type AgentsProofTab = 'neural' | 'audit' | 'releases';

interface AgentsProofStudioProps {
  activeTab: AgentsProofTab;
  onSelectTab: (tab: NavTab) => void;
  onQuickRunStress: () => void;
  stressRunning: boolean;
  stressProgress: number;
  jepaGeneration: number;
  releaseCount: number;
  chainValid: boolean;
  leanPassedLabel: string;
  leanAllPassed: boolean;
  /** The live discovery loop (control room) shown under the stage strip. */
  flywheel?: React.ReactNode;
  children: React.ReactNode;
}

const STUDIO_STAGES: Array<{
  id: AgentsProofTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'neural', label: 'Neural', shortLabel: 'Neural', icon: BrainCircuit },
  { id: 'audit', label: 'Proofs', shortLabel: 'Proofs', icon: ShieldCheck },
  { id: 'releases', label: 'Releases', shortLabel: 'Releases', icon: History },
];

export const AgentsProofStudio: React.FC<AgentsProofStudioProps> = React.memo(({
  activeTab,
  onSelectTab,
  onQuickRunStress,
  stressRunning,
  stressProgress,
  jepaGeneration,
  releaseCount,
  chainValid,
  leanPassedLabel,
  leanAllPassed,
  flywheel,
  children,
}) => {
  return (
    <div className="flex flex-col">
      {/* Compact Single-Row Agents & Proof Stage Bar */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-white/[0.08] bg-[#13151A]/95 backdrop-blur-md px-2.5 py-1 sm:px-4 sm:py-1.5">
        <div className="flex min-w-0 flex-1 sm:flex-none items-center gap-1.5 sm:gap-2">
          <div
            role="tablist"
            aria-label="Agents and Proof stages"
            className="no-scrollbar flex min-w-0 flex-1 sm:flex-none items-center gap-0.5 overflow-x-auto rounded-[10px] border border-white/[0.08] bg-[#0E1016]/95 p-0.5"
          >
            {STUDIO_STAGES.map((stage) => {
              const Icon = stage.icon;
              const isActive = activeTab === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectTab(stage.id)}
                  className={`flex h-8 sm:h-7 items-center gap-1 sm:gap-1.5 rounded-[7px] px-2.5 text-[11.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#1F232E] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'text-[#8E93A4] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-[#ff6e30]' : ''}`} />
                  <span>{stage.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quiet Live Cross-Stage Status & Primary Stress Action */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-[#8E93A4] tabular-nums whitespace-nowrap">
            <button
              type="button"
              onClick={() => onSelectTab('audit')}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-white"
              title="Open Lean 4 Formal Proof & Audit Verifier"
            >
              <span className={leanAllPassed ? 'text-emerald-300' : 'text-[#ff6e30]'}>
                {leanPassedLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>Gen {jepaGeneration}</span>
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onSelectTab('releases')}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-white"
              title="Open hash-chained Releases & Backups vault"
            >
              <span className={chainValid ? 'text-emerald-300' : 'text-rose-400'}>
                {chainValid ? 'Chain OK' : 'Chain Warn'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{releaseCount} saved</span>
            </button>
          </div>

          <button
            type="button"
            disabled={stressRunning}
            onClick={onQuickRunStress}
            className="wb-orange-cta inline-flex h-8 sm:h-7 items-center gap-1 rounded-[8px] px-2.5 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60"
            title="Jump to Stress Lab and run 200,000-trial Monte Carlo verification"
          >
            <Zap className="h-3.5 w-3.5 shrink-0" />
            {stressRunning ? (
              <span>{stressProgress}%</span>
            ) : (
              <>
                <span className="sm:hidden">Stress</span>
                <span className="hidden sm:inline">200k Stress</span>
              </>
            )}
          </button>
        </div>
      </div>

      {flywheel}

      {/* Active Stage Content */}
      <div
        key={activeTab}
        className="wb-stage-enter mx-auto w-full max-w-[1440px] space-y-4 px-3 py-3 sm:space-y-5 sm:px-6 sm:py-5"
      >
        {children}
      </div>
    </div>
  );
});

AgentsProofStudio.displayName = 'AgentsProofStudio';
