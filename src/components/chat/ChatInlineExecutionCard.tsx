import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Code2,
  Cpu,
  Layers,
  PanelRightOpen,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { experimentDossierStore } from '../../engine/experimentDossierStore';
import { jepaFunctionBus } from '../../engine/jepaFunctionBus';
import { simulateQasmStatevector } from '../../engine/quantumSolver';
import {
  extractChatArtifact,
  extractFirstLeanBlock,
  extractFirstQasmBlock,
  type ChatArtifactPayload,
} from './ChatArtifactSplitPane';

interface ChatInlineExecutionCardProps {
  markdown: string;
  artifactId?: string;
  onLoadQasmToComposer?: (qasm: string, runImmediately?: boolean) => void;
  onNavigateTab: (tab: string) => void;
  onOpenArtifactPane?: (artifact: ChatArtifactPayload) => void;
}

interface InlineSimSummary {
  numQubits: number;
  gateCount: number;
  depth: number;
  expectationZ: number;
  topStates: Array<{ bitstring: string; probPct: number }>;
  warningsCount: number;
}

export const ChatInlineExecutionCard: React.FC<ChatInlineExecutionCardProps> = React.memo(({
  markdown,
  artifactId,
  onLoadQasmToComposer,
  onNavigateTab,
  onOpenArtifactPane,
}) => {
  const qasmSource = useMemo(() => extractFirstQasmBlock(markdown), [markdown]);
  const leanBlock = useMemo(() => extractFirstLeanBlock(markdown), [markdown]);
  const leanTheoremName = leanBlock?.theoremName ?? null;
  const artifactPayload = useMemo(
    () => extractChatArtifact(markdown, artifactId),
    [artifactId, markdown],
  );

  const [simResult, setSimResult] = useState<InlineSimSummary | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [mpcNote, setMpcNote] = useState<string | null>(null);
  const [mpcBusy, setMpcBusy] = useState(false);
  const [queuedBatch, setQueuedBatch] = useState(false);
  const [savedDossier, setSavedDossier] = useState(false);

  if (!qasmSource && !leanTheoremName) return null;

  const handleRunInlineSim = () => {
    if (!qasmSource) return;
    setSimError(null);
    try {
      const out = simulateQasmStatevector(qasmSource);
      const ranked: Array<{ idx: number; p: number }> = [];
      for (let i = 0; i < out.probs.length; i++) {
        const p = out.probs[i];
        if (p > 1e-4) ranked.push({ idx: i, p });
      }
      ranked.sort((a, b) => b.p - a.p);
      const topStates = ranked.slice(0, 4).map(({ idx, p }) => ({
        bitstring: idx.toString(2).padStart(out.numQubits, '0'),
        probPct: Number((p * 100).toFixed(1)),
      }));
      setSimResult({
        numQubits: out.numQubits,
        gateCount: out.ops.length,
        depth: out.depth,
        expectationZ: Number(out.expectationZ.toFixed(3)),
        topStates,
        warningsCount: out.warnings.length,
      });
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Unable to simulate OpenQASM snippet.');
    }
  };

  const handleQueueBatch = () => {
    if (!qasmSource) return;
    jepaFunctionBus.enqueueBatchSubcircuits([
      {
        id: `chat_inline_${Date.now().toString(36)}`,
        label: `Chat Circuit (${simResult ? `${simResult.numQubits}Q` : 'OpenQASM'})`,
        source: 'custom',
        qasmSource,
        createdAtMs: Date.now(),
      },
    ]);
    setQueuedBatch(true);
    window.setTimeout(() => setQueuedBatch(false), 2600);
  };

  const handleRunMpc = async () => {
    if (mpcBusy) return;
    setMpcBusy(true);
    try {
      const plan = await jepaFunctionBus.runDeterministicMpcPlan();
      setMpcNote(
        `MPC 8×8 selected ${plan.bestCandidate.label} (−${plan.bestCandidate.energyDropPct}% energy · IBP ${
          plan.bestCandidate.ibpVerified ? 'verified' : 'clamped'
        })`,
      );
    } finally {
      setMpcBusy(false);
    }
  };

  const handleSaveDossier = async () => {
    await experimentDossierStore.captureCurrentDossier({
      title: leanTheoremName
        ? `Proof · ${leanTheoremName}`
        : `Chat Circuit (${simResult ? `${simResult.numQubits}Q` : 'OpenQASM'})`,
      qasmSource: qasmSource ?? undefined,
      sourceStudio: 'chat',
      leanWitnessStatus: leanTheoremName ? `Lean 4 · ${leanTheoremName}` : undefined,
      tags: ['chat_inline'],
    });
    setSavedDossier(true);
    window.setTimeout(() => setSavedDossier(false), 2600);
  };

  return (
    <div className="mt-3 rounded-[12px] border border-white/[0.085] bg-[#13151A]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {qasmSource ? (
            <Cpu className="h-3.5 w-3.5 shrink-0 text-[#ff7a3d]" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          )}
          <span className="truncate font-mono text-[11px] font-semibold text-[#E8EBF2]">
            {qasmSource
              ? 'Executable OpenQASM Circuit'
              : `Formal Lean 4 Witness · ${leanTheoremName}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenArtifactPane && artifactPayload && (
            <button
              type="button"
              onClick={() => onOpenArtifactPane(artifactPayload)}
              title="Open in side-by-side Artifact Preview"
              aria-label="Open in side-by-side Artifact Preview"
              className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2 text-[11px] font-medium text-[#E8EBF2] transition-colors hover:border-[#ff4d00]/55 hover:bg-[#1E222D] hover:text-white whitespace-nowrap"
            >
              <PanelRightOpen className="h-3 w-3 text-[#ff7a3d]" />
              <span>Preview</span>
            </button>
          )}

          {qasmSource && (
            <button
              type="button"
              onClick={handleRunInlineSim}
              className="wb-orange-cta inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-semibold text-white whitespace-nowrap"
            >
              <Play className="h-3 w-3" />
              <span>{simResult ? 'Re-run Statevector' : 'Run Inline'}</span>
            </button>
          )}

          {qasmSource && (
            <button
              type="button"
              onClick={handleQueueBatch}
              className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2.5 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-white/[0.2] hover:bg-[#1E222D] hover:text-white whitespace-nowrap"
            >
              {queuedBatch ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-300">Queued</span>
                </>
              ) : (
                <>
                  <Layers className="h-3 w-3 text-[#8E93A4]" />
                  <span>Batch QIR</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={mpcBusy}
            onClick={() => void handleRunMpc()}
            className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2.5 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-emerald-400/45 hover:bg-[#1E222D] hover:text-white whitespace-nowrap disabled:opacity-50"
          >
            <Sparkles className={`h-3 w-3 text-emerald-400 ${mpcBusy ? 'animate-spin' : ''}`} />
            <span>{mpcBusy ? 'MPC…' : '8×8 MPC'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveDossier()}
            className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2.5 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-white/[0.2] hover:bg-[#1E222D] hover:text-white whitespace-nowrap"
          >
            {savedDossier ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-300">Saved</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="h-3 w-3 text-[#8E93A4]" />
                <span>Dossier</span>
              </>
            )}
          </button>

          {qasmSource && onLoadQasmToComposer ? (
            <button
              type="button"
              onClick={() => {
                onLoadQasmToComposer(qasmSource, true);
                onNavigateTab('compiler');
              }}
              className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2.5 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-[#ff4d00]/55 hover:bg-[#1E222D] hover:text-white whitespace-nowrap"
            >
              <Code2 className="h-3 w-3 text-[#ff7a3d]" />
              <span>Compiler</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigateTab('audit')}
              className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2.5 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-[#ff4d00]/55 hover:bg-[#1E222D] hover:text-white whitespace-nowrap"
            >
              <ShieldCheck className="h-3 w-3 text-emerald-400" />
              <span>Proofs</span>
            </button>
          )}
        </div>
      </div>

      {simError && (
        <div className="mt-2.5 rounded-[8px] border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-200">
          {simError}
        </div>
      )}

      {simResult && (
        <div className="mt-2.5 space-y-2 border-t border-white/[0.08] pt-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[#8E93A4]">
            <span>
              Register <strong className="text-white">{simResult.numQubits}Q</strong>
            </span>
            <span>
              Gates <strong className="text-white">{simResult.gateCount}</strong>
            </span>
            <span>
              Depth <strong className="text-white">{simResult.depth}</strong>
            </span>
            <span>
              ⟨Z⟩ <strong className="text-emerald-300">{simResult.expectationZ.toFixed(3)}</strong>
            </span>
          </div>

          {simResult.topStates.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {simResult.topStates.map((st) => (
                <div
                  key={st.bitstring}
                  className="flex items-center gap-2 rounded-[8px] border border-white/[0.08] bg-[#0E1016] px-2.5 py-1.5 font-mono text-[10.5px] tabular-nums"
                >
                  <span className="shrink-0 font-semibold text-[#E8EBF2]">|{st.bitstring}⟩</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1C202B]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#ff4d00] to-[#ff874d]"
                      style={{ width: `${Math.min(100, Math.max(4, st.probPct))}%` }}
                    />
                  </div>
                  <span className="w-11 shrink-0 text-right text-[#9BA1B0]">{st.probPct.toFixed(1)}%</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mpcNote && (
        <div className="mt-2 border-t border-white/[0.08] pt-2 font-mono text-[10.5px] text-emerald-300">
          {mpcNote}
        </div>
      )}
    </div>
  );
});

ChatInlineExecutionCard.displayName = 'ChatInlineExecutionCard';
