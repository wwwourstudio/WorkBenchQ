import React from 'react';
import { ArrowRight, BookOpen, Check, Cpu, FileCheck2, MessageSquare, Network, PackageCheck } from 'lucide-react';
import type { NavTab } from '../types/workbench';

export interface GuidedWorkflowBarProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  onOpenGuide: () => void;
  hasChatActivity: boolean;
  activeCircuitLabel?: string;
  liveQpuCount: number;
  hasVerifiedAudit: boolean;
  releaseCount: number;
}

interface WorkflowStep {
  id: NavTab;
  stepNum: number;
  label: string;
  shortHint: string;
  icon: React.ComponentType<{ className?: string }>;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  { id: 'chat', stepNum: 1, label: 'Chat', shortHint: 'Scope & draft', icon: MessageSquare },
  { id: 'compiler', stepNum: 2, label: 'Compiler', shortHint: 'Build QASM', icon: Cpu },
  { id: 'mesh', stepNum: 3, label: 'Mesh', shortHint: 'Tile & run', icon: Network },
  { id: 'audit', stepNum: 4, label: 'Proofs', shortHint: 'Verify bounds', icon: FileCheck2 },
  { id: 'releases', stepNum: 5, label: 'Releases', shortHint: 'Lock snapshot', icon: PackageCheck },
];

export const GuidedWorkflowBar: React.FC<GuidedWorkflowBarProps> = ({
  activeTab,
  onNavigate,
  onOpenGuide,
  hasChatActivity,
  activeCircuitLabel,
  liveQpuCount,
  hasVerifiedAudit,
  releaseCount,
}) => {
  // Map qpus/viewport to step 3 (Mesh) visually so hardware/mesh tabs stay in the guided flow
  const normalizedTab: NavTab =
    activeTab === 'qpus' || activeTab === 'viewport'
      ? 'mesh'
      : activeTab === 'overview' || activeTab === 'research'
        ? 'audit'
        : activeTab;

  const currentIdx = WORKFLOW_STEPS.findIndex((s) => s.id === normalizedTab);
  const nextStep =
    currentIdx >= 0 && currentIdx < WORKFLOW_STEPS.length - 1
      ? WORKFLOW_STEPS[currentIdx + 1]
      : null;

  const completedMap: Record<string, boolean> = {
    chat: hasChatActivity,
    compiler: Boolean(activeCircuitLabel),
    mesh: liveQpuCount > 0,
    audit: hasVerifiedAudit,
    releases: releaseCount > 0,
  };

  return (
    <div
      aria-label="Guided workspace workflow"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0B0D13]/90 px-3 py-1.5 backdrop-blur-sm sm:px-4"
    >
      <ol className="flex flex-wrap items-center gap-1 sm:gap-1.5">
        {WORKFLOW_STEPS.map((step, idx) => {
          const Icon = step.icon;
          const isActive = step.id === normalizedTab;
          const isDone = completedMap[step.id] && !isActive;
          return (
            <li key={step.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onNavigate(step.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'border border-[#ff4d00]/45 bg-[#ff4d00]/[0.12] text-white'
                    : isDone
                      ? 'border border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-200 hover:border-emerald-400/40 hover:text-white'
                      : 'border border-transparent text-[#8B92A3] hover:bg-white/[0.04] hover:text-white'
                }`}
                title={`Step ${step.stepNum}: ${step.label} — ${step.shortHint}`}
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/[0.06] font-mono text-[9.5px]">
                  {isDone ? <Check className="h-2.5 w-2.5 text-emerald-400" /> : step.stepNum}
                </span>
                <Icon className="h-3 w-3 shrink-0 opacity-80" />
                <span>{step.label}</span>
              </button>
              {idx < WORKFLOW_STEPS.length - 1 && (
                <ArrowRight className="h-3 w-3 shrink-0 text-white/20" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex items-center gap-2">
        {nextStep && (
          <button
            type="button"
            onClick={() => onNavigate(nextStep.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#ff4d00]/35 bg-[#ff4d00]/[0.1] px-2.5 py-1 font-mono text-[10.5px] text-[#ffb08d] transition-colors hover:bg-[#ff4d00]/[0.18] hover:text-white"
          >
            <span>Next: {nextStep.label}</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onOpenGuide}
          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[10.5px] text-[#9EA4B5] transition-colors hover:border-white/[0.18] hover:text-white"
          title="Open the shared How-to-use guide"
        >
          <BookOpen className="h-3 w-3" />
          <span>How to use</span>
        </button>
      </div>
    </div>
  );
};
