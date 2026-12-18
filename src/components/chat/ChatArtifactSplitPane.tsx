import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Code2,
  Copy,
  Cpu,
  Layers,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { experimentDossierStore } from '../../engine/experimentDossierStore';
import { jepaFunctionBus } from '../../engine/jepaFunctionBus';
import { simulateQasmStatevector } from '../../engine/quantumSolver';

export interface ChatArtifactPayload {
  id: string;
  kind: 'qasm' | 'lean';
  title: string;
  code: string;
  markdown: string;
}

export function extractFirstQasmBlock(markdown: string): string | null {
  const fenceRe = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null = fenceRe.exec(markdown);
  while (match) {
    const lang = (match[1] ?? '').toLowerCase().trim();
    const body = (match[2] ?? '').trim();
    if (
      lang === 'qasm' ||
      lang === 'openqasm' ||
      lang === 'qasm3' ||
      /^OPENQASM\s+[23]\.0/i.test(body) ||
      (/\bqubit\[\d+\]/.test(body) && /\b(h|x|y|z|cx|cz|rx|ry|rz)\s+q\[/i.test(body))
    ) {
      return body;
    }
    match = fenceRe.exec(markdown);
  }
  return null;
}

export function extractFirstLeanBlock(
  markdown: string,
): { theoremName: string; code: string } | null {
  const fenceRe = /```(lean4?|lean)\n([\s\S]*?)```/i;
  const match = fenceRe.exec(markdown);
  if (!match) return null;
  const body = (match[2] ?? '').trim();
  const thm = /\b(?:theorem|lemma)\s+([a-zA-Z0-9_'.]+)/.exec(body);
  return {
    theoremName: thm?.[1] ?? 'lean4_witness',
    code: body,
  };
}

export function extractChatArtifact(
  markdown: string,
  id = 'artifact',
): ChatArtifactPayload | null {
  const qasm = extractFirstQasmBlock(markdown);
  if (qasm) {
    const qubitMatch = /qubit\[(\d+)\]/.exec(qasm) ?? /qreg\s+\w+\[(\d+)\]/.exec(qasm);
    const qLabel = qubitMatch ? `${qubitMatch[1]}Q OpenQASM Circuit` : 'OpenQASM 3.0 Circuit';
    return {
      id,
      kind: 'qasm',
      title: qLabel,
      code: qasm,
      markdown,
    };
  }
  const lean = extractFirstLeanBlock(markdown);
  if (lean) {
    return {
      id,
      kind: 'lean',
      title: lean.theoremName,
      code: lean.code,
      markdown,
    };
  }
  return null;
}

interface ChatArtifactSplitPaneProps {
  artifact: ChatArtifactPayload;
  onClose: () => void;
  onLoadQasmToComposer?: (qasm: string, runImmediately?: boolean) => void;
  onNavigateTab: (tab: string) => void;
}

export const ChatArtifactSplitPane: React.FC<ChatArtifactSplitPaneProps> = React.memo(
  ({ artifact, onClose, onLoadQasmToComposer, onNavigateTab }) => {
    const [activeView, setActiveView] = useState<'preview' | 'code'>(
      artifact.kind === 'qasm' ? 'preview' : 'code',
    );
    const [runNonce, setRunNonce] = useState(0);
    const [copied, setCopied] = useState(false);
    const [queuedBatch, setQueuedBatch] = useState(false);
    const [savedDossier, setSavedDossier] = useState(false);
    const [mpcBusy, setMpcBusy] = useState(false);
    const [mpcNote, setMpcNote] = useState<string | null>(null);

    const simComputation = useMemo(() => {
      if (artifact.kind !== 'qasm') return { summary: null, error: null };
      // Reference runNonce so explicit re-runs recompute cleanly
      void runNonce;
      try {
        const out = simulateQasmStatevector(artifact.code);
        const ranked: Array<{ idx: number; p: number }> = [];
        for (let i = 0; i < out.probs.length; i++) {
          const p = out.probs[i];
          if (p > 1e-4) ranked.push({ idx: i, p });
        }
        ranked.sort((a, b) => b.p - a.p);
        const topStates = ranked.slice(0, 8).map(({ idx, p }) => ({
          bitstring: idx.toString(2).padStart(out.numQubits, '0'),
          probPct: Number((p * 100).toFixed(1)),
        }));
        return {
          summary: {
            numQubits: out.numQubits,
            gateCount: out.ops.length,
            depth: out.depth,
            expectationZ: Number(out.expectationZ.toFixed(3)),
            topStates,
            warnings: out.warnings,
          },
          error: null,
        };
      } catch (err) {
        return {
          summary: null,
          error: err instanceof Error ? err.message : 'Unable to simulate OpenQASM snippet.',
        };
      }
    }, [artifact.code, artifact.kind, runNonce]);

    const leanDeclarations = useMemo(() => {
      if (artifact.kind !== 'lean') return [];
      const matches: Array<{ kind: string; name: string }> = [];
      const re = /^\s*(theorem|lemma|def|structure|inductive)\s+([a-zA-Z0-9_'.]+)/gm;
      let m: RegExpExecArray | null = re.exec(artifact.code);
      while (m && matches.length < 8) {
        matches.push({ kind: m[1], name: m[2] });
        m = re.exec(artifact.code);
      }
      return matches;
    }, [artifact.code, artifact.kind]);

    const handleCopyCode = () => {
      navigator.clipboard?.writeText(artifact.code).catch(() => {});
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    };

    const handleQueueBatch = () => {
      if (artifact.kind !== 'qasm') return;
      jepaFunctionBus.enqueueBatchSubcircuits([
        {
          id: `chat_split_${Date.now().toString(36)}`,
          label: artifact.title,
          source: 'custom',
          qasmSource: artifact.code,
          createdAtMs: Date.now(),
        },
      ]);
      setQueuedBatch(true);
      window.setTimeout(() => setQueuedBatch(false), 2400);
    };

    const handleRunMpc = async () => {
      if (mpcBusy) return;
      setMpcBusy(true);
      try {
        const plan = await jepaFunctionBus.runDeterministicMpcPlan();
        setMpcNote(
          `MPC 8×8 · ${plan.bestCandidate.label} (−${plan.bestCandidate.energyDropPct}% · IBP ${
            plan.bestCandidate.ibpVerified ? 'verified' : 'clamped'
          })`,
        );
      } finally {
        setMpcBusy(false);
      }
    };

    const handleSaveDossier = async () => {
      await experimentDossierStore.captureCurrentDossier({
        title: artifact.kind === 'lean' ? `Proof · ${artifact.title}` : artifact.title,
        qasmSource: artifact.kind === 'qasm' ? artifact.code : undefined,
        sourceStudio: 'chat',
        leanWitnessStatus: artifact.kind === 'lean' ? `Lean 4 · ${artifact.title}` : undefined,
        tags: ['chat_artifact_pane'],
      });
      setSavedDossier(true);
      window.setTimeout(() => setSavedDossier(false), 2400);
    };

    const codeLines = useMemo(() => artifact.code.split('\n'), [artifact.code]);

    return (
      <>
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
        <aside
          aria-label="Live Artifact Preview"
          className="fixed inset-y-0 right-0 z-50 flex w-[92vw] max-w-[420px] flex-col border-l border-white/[0.08] bg-[#13151A] shadow-2xl lg:static lg:z-auto lg:w-[360px] xl:w-[410px] lg:shrink-0 lg:shadow-none"
        >
          {/* Header */}
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3">
            <div className="flex min-w-0 items-center gap-2">
              {artifact.kind === 'qasm' ? (
                <Cpu className="h-3.5 w-3.5 shrink-0 text-[#ff7a3d]" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              )}
              <span className="truncate font-mono text-[11.5px] font-semibold text-white">
                {artifact.title}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <div className="inline-flex items-center rounded-[8px] border border-white/[0.08] bg-[#0E1016] p-0.5">
                <button
                  type="button"
                  onClick={() => setActiveView('preview')}
                  className={`rounded-[6px] px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                    activeView === 'preview'
                      ? 'bg-[#1D212B] text-white'
                      : 'text-[#8E93A4] hover:text-white'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('code')}
                  className={`rounded-[6px] px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                    activeView === 'code'
                      ? 'bg-[#1D212B] text-white'
                      : 'text-[#8E93A4] hover:text-white'
                  }`}
                >
                  Code
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                title="Close artifact preview"
                aria-label="Close artifact preview"
                className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#8E93A4] transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 space-y-3">
            {activeView === 'preview' && artifact.kind === 'qasm' && (
              <>
                {simComputation.error ? (
                  <div className="rounded-[10px] border border-rose-500/35 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-200">
                    {simComputation.error}
                  </div>
                ) : simComputation.summary ? (
                  <>
                    <div className="grid grid-cols-4 gap-1.5">
                      <div className="rounded-[9px] border border-white/[0.08] bg-[#0E1016] px-2 py-1.5">
                        <div className="font-mono text-[9.5px] uppercase text-[#7E8494]">Qubits</div>
                        <div className="font-mono text-[13px] font-semibold tabular-nums text-white">
                          {simComputation.summary.numQubits}Q
                        </div>
                      </div>
                      <div className="rounded-[9px] border border-white/[0.08] bg-[#0E1016] px-2 py-1.5">
                        <div className="font-mono text-[9.5px] uppercase text-[#7E8494]">Gates</div>
                        <div className="font-mono text-[13px] font-semibold tabular-nums text-white">
                          {simComputation.summary.gateCount}
                        </div>
                      </div>
                      <div className="rounded-[9px] border border-white/[0.08] bg-[#0E1016] px-2 py-1.5">
                        <div className="font-mono text-[9.5px] uppercase text-[#7E8494]">Depth</div>
                        <div className="font-mono text-[13px] font-semibold tabular-nums text-white">
                          {simComputation.summary.depth}
                        </div>
                      </div>
                      <div className="rounded-[9px] border border-white/[0.08] bg-[#0E1016] px-2 py-1.5">
                        <div className="font-mono text-[9.5px] uppercase text-[#7E8494]">⟨Z⟩</div>
                        <div className="font-mono text-[13px] font-semibold tabular-nums text-emerald-300">
                          {simComputation.summary.expectationZ.toFixed(3)}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016] p-2.5">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8E93A4]">
                          Statevector Distribution
                        </span>
                        <button
                          type="button"
                          onClick={() => setRunNonce((n) => n + 1)}
                          title="Re-run statevector simulation"
                          className="inline-flex items-center gap-1 rounded-[6px] border border-white/[0.08] bg-[#181B23] px-2 py-0.5 font-mono text-[10px] text-[#D6D9E2] transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                        >
                          <Play className="h-2.5 w-2.5 text-[#ff7a3d]" />
                          Re-run
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {simComputation.summary.topStates.map((st) => (
                          <div
                            key={st.bitstring}
                            className="flex items-center gap-2 font-mono text-[11px] tabular-nums"
                          >
                            <span className="w-16 shrink-0 font-semibold text-[#E8EBF2]">
                              |{st.bitstring}⟩
                            </span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#181B23]">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#ff4d00] to-[#ff874d]"
                                style={{ width: `${Math.min(100, Math.max(4, st.probPct))}%` }}
                              />
                            </div>
                            <span className="w-11 shrink-0 text-right text-[#9BA1B0]">
                              {st.probPct.toFixed(1)}%
                            </span>
                          </div>
                        ))}
                      </div>

                      {simComputation.summary.warnings.length > 0 && (
                        <div className="mt-2.5 border-t border-white/[0.08] pt-2 font-mono text-[10px] text-amber-300/90">
                          {simComputation.summary.warnings[0]}
                        </div>
                      )}
                    </div>

                    <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016] p-2.5">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8E93A4]">
                          OpenQASM Source ({codeLines.length} lines)
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="inline-flex items-center gap-1 rounded-[6px] border border-white/[0.08] bg-[#181B23] px-2 py-0.5 font-mono text-[10px] text-[#D6D9E2] transition-colors hover:text-white"
                        >
                          {copied ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-emerald-400" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5 text-[#8E93A4]" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-[#D6D9E2]">
                        {artifact.code}
                      </pre>
                    </div>
                  </>
                ) : null}
              </>
            )}

            {activeView === 'preview' && artifact.kind === 'lean' && (
              <>
                <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-emerald-400">
                      Formal Lean 4 Witness
                    </span>
                    <span className="font-mono text-[10px] text-[#8E93A4]">
                      {codeLines.length} lines
                    </span>
                  </div>
                  <div className="font-mono text-[12px] font-semibold text-white">
                    {artifact.title}
                  </div>
                  {leanDeclarations.length > 0 && (
                    <div className="space-y-1 border-t border-white/[0.08] pt-2">
                      {leanDeclarations.map((decl) => (
                        <div
                          key={`${decl.kind}-${decl.name}`}
                          className="flex items-center gap-2 font-mono text-[11px]"
                        >
                          <span className="rounded bg-[#181B23] px-1.5 py-0.5 text-[10px] text-emerald-300">
                            {decl.kind}
                          </span>
                          <span className="truncate text-[#E8EBF2]">{decl.name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016] p-2.5">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8E93A4]">
                      Proof Source
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-1 rounded-[6px] border border-white/[0.08] bg-[#181B23] px-2 py-0.5 font-mono text-[10px] text-[#D6D9E2] hover:text-white"
                    >
                      {copied ? (
                        <>
                          <Check className="h-2.5 w-2.5 text-emerald-400" />
                          <span className="text-emerald-300">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-2.5 w-2.5 text-[#8E93A4]" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="max-h-72 overflow-auto font-mono text-[11px] leading-relaxed text-[#D6D9E2]">
                    {artifact.code}
                  </pre>
                </div>
              </>
            )}

            {activeView === 'code' && (
              <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016] p-2.5">
                <div className="mb-2 flex items-center justify-between border-b border-white/[0.08] pb-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8E93A4]">
                    {artifact.kind === 'qasm' ? 'OpenQASM 3.0' : 'Lean 4'} · {codeLines.length} lines
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-white/[0.08] bg-[#181B23] px-2 py-0.5 font-mono text-[10px] text-[#D6D9E2] transition-colors hover:text-white"
                  >
                    {copied ? (
                      <>
                        <Check className="h-2.5 w-2.5 text-emerald-400" />
                        <span className="text-emerald-300">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-2.5 w-2.5 text-[#8E93A4]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="overflow-x-auto font-mono text-[11px] leading-relaxed">
                  {codeLines.map((line, i) => (
                    <div key={i} className="flex gap-3">
                      <span className="w-6 shrink-0 select-none text-right text-[#565B6B]">
                        {i + 1}
                      </span>
                      <span className="whitespace-pre text-[#E2E6F0]">{line || ' '}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {mpcNote && (
              <div className="rounded-[9px] border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-emerald-300">
                {mpcNote}
              </div>
            )}
          </div>

          {/* Compact Action Footer */}
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-white/[0.08] bg-[#101218] px-3 py-2">
            {artifact.kind === 'qasm' && onLoadQasmToComposer ? (
              <button
                type="button"
                onClick={() => {
                  onLoadQasmToComposer(artifact.code, true);
                  onNavigateTab('compiler');
                }}
                className="wb-orange-cta inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[11px] font-semibold text-white"
              >
                <Code2 className="h-3 w-3" />
                <span>Compiler</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateTab('audit')}
                className="wb-orange-cta inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[11px] font-semibold text-white"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>Proofs</span>
              </button>
            )}

            {artifact.kind === 'qasm' && (
              <button
                type="button"
                onClick={handleQueueBatch}
                title="Enqueue subcircuit into Batch QIR"
                className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-white/[0.2] hover:text-white"
              >
                {queuedBatch ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span className="text-emerald-300">Queued</span>
                  </>
                ) : (
                  <>
                    <Layers className="h-3 w-3 text-[#8E93A4]" />
                    <span>Batch</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={mpcBusy}
              onClick={() => void handleRunMpc()}
              title="Run deterministic 8x8 JEPA MPC rollout"
              className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-emerald-400/45 hover:text-white disabled:opacity-50"
            >
              <Sparkles className={`h-3 w-3 text-emerald-400 ${mpcBusy ? 'animate-spin' : ''}`} />
              <span>MPC</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveDossier()}
              title="Save experiment dossier snapshot"
              className="ml-auto inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-[#181B23] px-2 text-[11px] font-medium text-[#D6D9E2] transition-colors hover:border-white/[0.2] hover:text-white"
            >
              {savedDossier ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-300">Saved</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="h-3 w-3 text-[#8E93A4]" />
                  <span>Save</span>
                </>
              )}
            </button>
          </div>
        </aside>
      </>
    );
  },
);

ChatArtifactSplitPane.displayName = 'ChatArtifactSplitPane';
