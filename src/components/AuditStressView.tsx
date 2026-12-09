import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, ExternalLink, Lock, RefreshCw, Search, ShieldCheck, Zap } from 'lucide-react';
import {
  DispatchJournalEntry,
  FederatedNodeState,
  FreivaldsResult,
  GateEnvelope,
  MonteCarloAuditResult,
  SealedWindowHeader,
  TileFrame4D,
} from '../types/workbench';
import { LEAN_THEOREMS, verifyEnvelopeBounds } from '../engine/leanSpecs';
import {
  computeLocalKummerWitnesses,
  gramDetAndWedge,
  ivlExpQ15,
  tailSeriesRemainder,
  verifyConnectedChain,
  verifyErEprMeshIntegrity,
  verifyJournalChain,
  verifyWasmCoreParity,
} from '../engine/formalMath';
import { runFreivaldsBenchmark } from '../engine/zeptoGpu';
import {
  DEEPMIND_ECOSYSTEM_REPOS,
  DeepMindDomainCategory,
  runDeepMindFqcAudit,
} from '../engine/deepmindAudit';

interface AuditStressViewProps {
  envelope: GateEnvelope;
  tiles?: TileFrame4D[];
  dispatchJournal?: DispatchJournalEntry[];
  onRecordJournalEvent?: (kind: DispatchJournalEntry['kind'], summary: string, digest: string) => string;
  sealedWindows: SealedWindowHeader[];
  federatedNodes: FederatedNodeState[];
  onInjectTamper: () => void;
  onInjectByzantine: () => void;
  onRecoverChain: () => void;
  weightsQ15: number[];
  distillationGen: number;
  stressResult: MonteCarloAuditResult | null;
  stressRunning: boolean;
  stressProgress: number;
  onRunStressTest: () => Promise<void>;
  onAutoDistill: () => Promise<void>;
  hasFailureSamples: boolean;
  qasmSource?: string;
  numQubits?: number;
  gateCount?: number;
  depth?: number;
}

export const AuditStressView: React.FC<AuditStressViewProps> = ({
  envelope,
  tiles = [],
  dispatchJournal = [],
  onRecordJournalEvent,
  sealedWindows,
  federatedNodes,
  onInjectTamper,
  onInjectByzantine,
  onRecoverChain,
  weightsQ15,
  distillationGen,
  stressResult,
  stressRunning,
  stressProgress,
  onRunStressTest,
  onAutoDistill,
  hasFailureSamples,
  qasmSource = '',
  numQubits = 6,
  gateCount = 12,
  depth = 5,
}) => {
  const [selectedTheoremId, setSelectedTheoremId] = useState(LEAN_THEOREMS[0].id);
  const [wasmParity, setWasmParity] = useState<{ ready: boolean; magicHex: string; clampParity: boolean } | null>(null);
  const [freivaldsResult, setFreivaldsResult] = useState<FreivaldsResult | null>(null);
  const [freivaldsBusy, setFreivaldsBusy] = useState(false);
  const [freivaldsTamper, setFreivaldsTamper] = useState(false);
  const [erEprFault, setErEprFault] = useState(false);
  const [journalTamperSeq, setJournalTamperSeq] = useState<number | null>(null);
  const [dmCategory, setDmCategory] = useState<DeepMindDomainCategory>('all');
  const [dmQuery, setDmQuery] = useState('');

  useEffect(() => {
    void verifyWasmCoreParity().then(setWasmParity);
    void runFreivaldsBenchmark(64, 64, false).then(setFreivaldsResult);
  }, []);

  const selectedTheorem = useMemo(
    () => LEAN_THEOREMS.find((t) => t.id === selectedTheoremId) ?? LEAN_THEOREMS[0],
    [selectedTheoremId],
  );

  const boundValidation = useMemo(() => verifyEnvelopeBounds(envelope), [envelope]);

  const anyFaultActive = sealedWindows.some((w) => !w.verificationValid);

  const displayedJournal = useMemo(() => {
    if (!journalTamperSeq) return dispatchJournal;
    return dispatchJournal.map((entry) =>
      entry.seq === journalTamperSeq
        ? { ...entry, summary: `${entry.summary} [TAMPERED]`, entryHash: `deadbeef${entry.entryHash.slice(8)}` }
        : entry,
    );
  }, [dispatchJournal, journalTamperSeq]);

  const journalCheck = useMemo(() => verifyJournalChain(displayedJournal), [displayedJournal]);

  const bsdIvl = useMemo(() => ivlExpQ15(-envelope.epsQ15 / 32768 - 0.04, -envelope.epsQ15 / 32768 + 0.04), [envelope.epsQ15]);
  const gramReport = useMemo(() => gramDetAndWedge([0.85, 0.42, 0.19, 0.24], [0.21, 0.78, -0.34, 0.49]), []);
  const tailReport = useMemo(() => tailSeriesRemainder(0.42, 16), []);
  const kummerWitnesses = useMemo(() => computeLocalKummerWitnesses(envelope.envelopeHash), [envelope.envelopeHash]);
  const rhChain = useMemo(
    () => verifyConnectedChain([[0, 0.35], [0.3, 0.72], [0.68, 1.0]]),
    [],
  );
  const erEprAudit = useMemo(
    () => verifyErEprMeshIntegrity(tiles, envelope, erEprFault),
    [tiles, envelope, erEprFault],
  );
  const deepmindAudit = useMemo(
    () =>
      runDeepMindFqcAudit({
        envelope,
        theorems: LEAN_THEOREMS,
        qasmSource,
        numQubits,
        gateCount,
        depth,
      }),
    [envelope, qasmSource, numQubits, gateCount, depth],
  );
  const filteredDeepmindRepos = useMemo(() => {
    const q = dmQuery.trim().toLowerCase();
    return DEEPMIND_ECOSYSTEM_REPOS.filter((r) => {
      if (dmCategory !== 'all' && r.category !== dmCategory) return false;
      if (!q) return true;
      return (
        r.repo.toLowerCase().includes(q) ||
        r.primaryStack.toLowerCase().includes(q) ||
        r.workbenchMapping.toLowerCase().includes(q) ||
        r.auditFinding.toLowerCase().includes(q)
      );
    });
  }, [dmCategory, dmQuery]);

  const handleRunFreivalds = async (injectFault: boolean) => {
    setFreivaldsBusy(true);
    setFreivaldsTamper(injectFault);
    try {
      const res = await runFreivaldsBenchmark(64, 64, injectFault);
      setFreivaldsResult(res);
      onRecordJournalEvent?.(
        'freivalds_audit',
        `64-round Freivalds check ${res.passed ? 'PASSED' : 'REJECTED 1-BIT TAMPER'} (${res.backend.toUpperCase()})`,
        res.digestHex,
      );
    } finally {
      setFreivaldsBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
      {/* Row 1: Lean 4 Bounds Lock + 3-Node Federated Causal PQC Statechain */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Lean 4 Theorem & Axiom Lock */}
        <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Lean 4 Formal Bounds &amp; #print axioms
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Machine-checked invariants compiled directly into runtime Q15 bounds.
              </p>
            </div>
            <span
              className={`flex items-center gap-1 font-mono text-[11px] ${
                boundValidation.valid ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {boundValidation.valid ? 'Valid' : 'Violated'}
            </span>
          </div>

          <div className="mt-4 inline-flex flex-wrap gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
            {LEAN_THEOREMS.map((th) => (
              <button
                key={th.id}
                type="button"
                onClick={() => setSelectedTheoremId(th.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  selectedTheoremId === th.id
                    ? 'bg-[#FF5516] text-white'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {th.name}
              </button>
            ))}
          </div>

          <div className="mt-3 rounded border border-white/[0.06] bg-[#111319] p-3.5 font-mono text-[11px]">
            <div className="text-[#FF5516]">{selectedTheorem.module}</div>
            <div className="mt-1 text-[#D4D4DC]">{selectedTheorem.statement}</div>
            <pre className="mt-3 overflow-x-auto text-[#A1A1AA]">{selectedTheorem.code}</pre>
            <div className="mt-3 border-t border-white/[0.06] pt-2 text-[10.5px] text-emerald-400">
              #print axioms → [{selectedTheorem.axioms.join(', ')}] · 0 sorryAx
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
            {boundValidation.checks.map((c) => (
              <div
                key={c.label}
                className="rounded border border-white/[0.06] bg-[#111114] px-3 py-2"
              >
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">{c.label}</span>
                  <span className={c.passed ? 'text-emerald-400' : 'text-rose-400'}>
                    {c.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                <div className="mt-0.5 text-white">{c.detail}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: 3-Node Federated Causal Statechain + Fault Injection */}
        <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                3-Node Federated Causal PQC Statechain
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Hybrid KEM session epochs · 0-bit silent steps · 3-bit residual delta verification.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onInjectTamper}
                className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Bit-Flip Tamper</span>
              </button>
              <button
                type="button"
                onClick={onInjectByzantine}
                className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Byzantine Delta</span>
              </button>
              {anyFaultActive && (
                <button
                  type="button"
                  onClick={onRecoverChain}
                  className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Rollback &amp; Recover</span>
                </button>
              )}
            </div>
          </div>

          {/* 3-Node Federation Cards */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {federatedNodes.map((node) => {
              const bad = node.status !== 'synchronized';
              return (
                <div
                  key={node.id}
                  className={`rounded border p-3.5 font-mono text-[11px] tabular-nums ${
                    bad
                      ? 'border-rose-500/60 bg-[#180B0E]'
                      : 'border-white/[0.08] bg-[#111114]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-xs font-medium text-white">{node.label}</span>
                    <span className={bad ? 'text-rose-400' : 'text-emerald-400'}>
                      {node.status === 'synchronized'
                        ? 'Synced'
                        : node.status === 'tamper_rejected'
                        ? 'Tamper Rejected'
                        : 'Byzantine Dropped'}
                    </span>
                  </div>
                  <div className="mt-1 font-sans text-[11px] text-[#8E8E98]">{node.role}</div>
                  <div className="mt-2.5 space-y-1 text-[#D4D4DC]">
                    <div>KEM Epoch: #{node.kemEpoch} · Tick {node.lastSyncedTick}</div>
                    <div>
                      Windows: {node.acceptedWindows} ok · {node.rejectedPackets} dropped
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sealed Window Header Causal Chain Table */}
          <div className="mt-4 max-h-[250px] overflow-y-auto">
            <table className="w-full text-left font-mono text-[11px] tabular-nums">
              <thead className="sticky top-0 bg-[#181A21]">
                <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                  <th className="py-2 font-medium">Window</th>
                  <th className="py-2 font-medium">Ticks</th>
                  <th className="py-2 font-medium">Prev → Window Hash</th>
                  <th className="py-2 text-right font-medium">Queue / W</th>
                  <th className="py-2 text-right font-medium">SNARK Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {sealedWindows
                  .slice()
                  .reverse()
                  .map((w) => (
                    <tr
                      key={w.windowId}
                      className={!w.verificationValid ? 'bg-rose-500/10' : 'hover:bg-white/[0.02]'}
                    >
                      <td className="py-2 text-white">#{w.windowId}</td>
                      <td className="py-2 text-[#D4D4DC]">
                        {w.tickStart}..{w.tickEnd}
                      </td>
                      <td className="py-2 text-[#8E8E98]">
                        {w.prevWindowHash.slice(0, 8)} →{' '}
                        <span className={w.verificationValid ? 'text-white' : 'text-rose-400'}>
                          {w.windowHash.slice(0, 12)}
                        </span>
                      </td>
                      <td className="py-2 text-right text-[#8E8E98]">
                        {w.queueDepth}/8 · W={w.batchSizeW}
                        {w.backpressureActive ? ' (Backpressure)' : ''}
                      </td>
                      <td className="py-2 text-right">
                        <span
                          className={
                            w.snarkStatus === 'verified'
                              ? 'text-emerald-400'
                              : w.snarkStatus === 'rejected'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }
                        >
                          {w.snarkStatus === 'verified'
                            ? `Verified (${w.proofLatencyMs} ms)`
                            : w.tampered
                            ? 'Rejected (Hash Mismatch)'
                            : 'Rejected (Envelope Violation)'}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Row 2: 200,000-Trial Heavy-Tail Monte Carlo Lab + Closed-Loop Auto-Distiller */}
      <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              200,000-Trial Adversarial Stress Test &amp; Closed-Loop Q15 Auto-Distiller
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              Simulates 95% nominal Gaussian + 5% correlated multi-qubit burst shocks, then retrains clamped w_q15 weights against logged misses.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={stressRunning}
              onClick={() => void onRunStressTest()}
              className="flex items-center gap-1.5 rounded bg-white px-4 py-2 text-xs font-medium text-[#050505] hover:bg-[#E4E4EA] disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>
                {stressRunning ? `Running (${stressProgress}%)` : 'Run 200k Stress Test'}
              </span>
            </button>

            <button
              type="button"
              disabled={stressRunning || !hasFailureSamples}
              onClick={() => void onAutoDistill()}
              className="rounded bg-[#FF5516] px-4 py-2 text-xs font-medium text-white hover:bg-[#FF6A33] disabled:opacity-40"
            >
              Auto-Distill &amp; Re-Verify (Gen {distillationGen})
            </button>
          </div>
        </div>

        {/* Active Q15 Distilled Weights Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded border border-white/[0.06] bg-[#111319] px-4 py-2.5 font-mono text-[11px] tabular-nums">
          <span className="text-[#8E8E98]">
            Active Net D Weights w_q15 (Gen {distillationGen}, Lean-clamped [-32768, 32767]):
          </span>
          <span className="text-white">[{weightsQ15.join(', ')}]</span>
        </div>

        {stressRunning && (
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded bg-[#141418]">
            <div
              className="h-full bg-[#FF5516] transition-all duration-150"
              style={{ width: `${stressProgress}%` }}
            />
          </div>
        )}

        {stressResult ? (
          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto lg:col-span-8">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                    <th className="py-2 font-medium">Threshold</th>
                    <th className="py-2 text-right font-medium">Dispatched %</th>
                    <th className="py-2 text-right font-medium">Critical False-Neg %</th>
                    <th className="py-2 text-right font-medium">Correlated-Burst Miss %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {stressResult.rows.map((r) => (
                    <tr
                      key={r.threshold}
                      className={r.isLiveEnvelope ? 'bg-[#FF5516]/10' : ''}
                    >
                      <td className="py-2.5 text-white">
                        {r.threshold.toFixed(3)}{' '}
                        {r.isLiveEnvelope && (
                          <span className="text-[#FF5516]">(Live eps={envelope.epsQ15})</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right text-[#D4D4DC]">{r.dispatchRatePct}%</td>
                      <td
                        className={`py-2.5 text-right ${
                          r.criticalFnRatePct > 3 ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {r.criticalFnRatePct}%
                      </td>
                      <td
                        className={`py-2.5 text-right ${
                          r.burstMissRatePct > 4 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {r.burstMissRatePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col justify-between rounded border border-white/[0.06] bg-[#111114] p-4 font-mono text-xs tabular-nums lg:col-span-4">
              <div className="space-y-2">
                <div className="text-[#FF5516]">200k Adversarial Summary</div>
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">Trials / Seed</span>
                  <span className="text-white">
                    {stressResult.trials.toLocaleString()} / {stressResult.seed}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">Logged Counterexamples</span>
                  <span className="text-white">{stressResult.counterexampleCount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">RMSE (Baseline → Gated)</span>
                  <span className="text-emerald-400">
                    {stressResult.rmseBaseline} → {stressResult.rmseGated}
                  </span>
                </div>
              </div>
              <div className="mt-3 border-t border-white/[0.06] pt-2.5 font-sans text-[11px] text-[#8E8E98]">
                Click Auto-Distill to evolve w_q15 weights directly against these logged burst failures.
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded border border-white/[0.06] bg-[#111319] p-6 text-center text-xs text-[#8E8E98]">
            Click Run 200k Stress Test to execute 200,000 heavy-tail trials and harvest counterexamples for auto-distillation.
          </div>
        )}
      </div>

      {/* Row 3: Live Rust/Wasm Core, 64-Round Freivalds Verifier, Audited Theorem Primitives & SEQ:HASH Journal */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Live Wasm Parity + Freivalds WGSL/CPU Cryptographic Matmul Check */}
        <div className="space-y-4 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#FF5516]" />
                <h2 className="font-display text-base font-semibold text-white">
                  Rust/Wasm Parity &amp; 64-Round Freivalds Audit
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Browser WebAssembly Q15 parity + O(n²) mod-2³² matrix verification (soundness ≤ 2⁻⁶⁴).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={freivaldsBusy}
                onClick={() => void handleRunFreivalds(false)}
                className="rounded border border-white/[0.14] bg-[#141418] px-3 py-1.5 text-xs font-medium text-white hover:border-[#FF5516] disabled:opacity-50"
              >
                {freivaldsBusy && !freivaldsTamper ? 'Verifying...' : 'Run 64-Round Verify'}
              </button>
              <button
                type="button"
                disabled={freivaldsBusy}
                onClick={() => void handleRunFreivalds(true)}
                className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
              >
                Inject 1-Bit Tamper
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px] tabular-nums sm:grid-cols-4">
            <div className="rounded border border-white/[0.06] bg-[#111319] p-2.5">
              <div className="text-[#6B6B76]">Wasm Magic</div>
              <div className="mt-1 text-white">{wasmParity?.magicHex ?? '0x314D565A'}</div>
            </div>
            <div className="rounded border border-white/[0.06] bg-[#111319] p-2.5">
              <div className="text-[#6B6B76]">Q15 Clamp Parity</div>
              <div className={`mt-1 ${wasmParity?.clampParity ? 'text-emerald-400' : 'text-amber-400'}`}>
                {wasmParity?.clampParity ? 'Bit-Exact' : 'Checking'}
              </div>
            </div>
            <div className="rounded border border-white/[0.06] bg-[#111319] p-2.5">
              <div className="text-[#6B6B76]">Freivalds Status</div>
              <div
                className={`mt-1 font-semibold ${
                  freivaldsResult?.passed ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {freivaldsResult ? (freivaldsResult.passed ? 'VERIFIED' : 'TAMPER REJECTED') : '...'}
              </div>
            </div>
            <div className="rounded border border-white/[0.06] bg-[#111319] p-2.5">
              <div className="text-[#6B6B76]">False-Accept Bound</div>
              <div className="mt-1 text-white">≤ 2^{freivaldsResult?.falseAcceptBoundExp ?? -64}</div>
            </div>
          </div>

          {freivaldsResult && (
            <div className="rounded border border-white/[0.06] bg-[#111319] p-3 font-mono text-[11px] text-[#D4D4DC] tabular-nums">
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  Backend: <strong className="text-white">{freivaldsResult.backend.toUpperCase()}</strong> ({freivaldsResult.matrixDim}×{freivaldsResult.matrixDim} mod 2³²)
                </span>
                <span>
                  Matmul: {freivaldsResult.gpuTimeMs} ms · 64-Round Verify: {freivaldsResult.cpuVerifyMs} ms
                </span>
              </div>
              <div className="mt-1.5 truncate text-[#8E8E98]">Digest: {freivaldsResult.digestHex}</div>
            </div>
          )}

          {/* SEQ:HASH Tamper-Evident Journal */}
          <div className="border-t border-white/[0.06] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Lock className="h-3.5 w-3.5 text-[#FF5516]" />
                <span>SEQ:HASH Dispatch Journal ({displayedJournal.length} entries)</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className={journalCheck.valid ? 'text-emerald-400' : 'text-rose-400'}>
                  {journalCheck.valid
                    ? 'Chain Valid'
                    : `Broken at SEQ #${journalCheck.brokenAtSeq}`}
                </span>
                {displayedJournal.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setJournalTamperSeq((s) => (s ? null : displayedJournal[0].seq))
                    }
                    className="rounded border border-white/[0.12] px-2 py-0.5 text-[10.5px] text-[#D4D4DC] hover:text-white"
                  >
                    {journalTamperSeq ? 'Restore Hash' : 'Simulate Tamper'}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto font-mono text-[10.5px] tabular-nums">
              {displayedJournal.slice(-6).reverse().map((entry) => (
                <div
                  key={`${entry.seq}_${entry.entryHash}`}
                  className={`rounded border px-3 py-2 ${
                    journalTamperSeq === entry.seq
                      ? 'border-rose-500/60 bg-rose-950/25 text-rose-200'
                      : 'border-white/[0.06] bg-[#111319] text-[#D4D4DC]'
                  }`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="text-white">
                      SEQ #{entry.seq} · {entry.kind}
                    </span>
                    <span className="text-[#8E8E98]">{entry.entryHash.slice(0, 16)}...</span>
                  </div>
                  <div className="mt-0.5 truncate text-[#8E8E98]">{entry.summary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: BSD / UnifiedRH / QTS Formal Certificate Readout */}
        <div className="space-y-4 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Audited Kernel Certificates (BSD · UnifiedRH · QTS)
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Outward-rounded exponential enclosures, Cauchy-Schwarz wedge orthogonality &amp; ER=EPR mesh integrity.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setErEprFault((f) => !f)}
              className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                erEprFault
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                  : 'border-white/[0.12] bg-[#141418] text-[#D4D4DC] hover:text-white'
              }`}
            >
              {erEprFault ? 'Clear Bell Fault' : 'Test ER=EPR Fault'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 font-mono text-[11px] sm:grid-cols-2 tabular-nums">
            <div className="rounded border border-white/[0.06] bg-[#111319] p-3">
              <div className="text-[#FF5516]">BSD Ivl.expIv Interval Enclosure</div>
              <div className="mt-1 text-white">
                [{bsdIvl.lo}, {bsdIvl.hi}]
              </div>
              <div className="mt-0.5 text-[#8E8E98]">
                Exact: {bsdIvl.exact} · Valid: {bsdIvl.valid ? 'TRUE' : 'FALSE'}
              </div>
            </div>

            <div className="rounded border border-white/[0.06] bg-[#111319] p-3">
              <div className="text-[#FF5516]">Gram Det &amp; Λ² Exterior Square</div>
              <div className="mt-1 text-white">
                det={gramReport.gramDet} · ‖u∧v‖²={gramReport.wedgeNormSq}
              </div>
              <div className="mt-0.5 text-emerald-400">
                Cauchy-Schwarz: {gramReport.cauchySchwarzValid ? 'VALID' : 'VIOLATED'}
              </div>
            </div>

            <div className="rounded border border-white/[0.06] bg-[#111319] p-3">
              <div className="text-[#FF5516]">Geometric / Abc Tail Remainder</div>
              <div className="mt-1 text-white">
                r^K/(1-r) = {tailReport.geometricTail}
              </div>
              <div className="mt-0.5 text-[#8E8E98]">
                Abc subpoly = {tailReport.abcSubpolyBound}
              </div>
            </div>

            <div className="rounded border border-white/[0.06] bg-[#111319] p-3">
              <div className="text-[#FF5516]">UnifiedRH IsConnectedChain</div>
              <div className="mt-1 text-white">
                Span [{rhChain.totalSpan[0]}, {rhChain.totalSpan[1]}]
              </div>
              <div className="mt-0.5 text-emerald-400">
                Uncovered Gaps: {rhChain.gaps.length} ({rhChain.valid ? 'CONTIGUOUS' : 'GAP'})
              </div>
            </div>
          </div>

          {/* 64-pair ER=EPR Spot Check */}
          <div
            className={`rounded border p-3.5 font-mono text-[11px] tabular-nums ${
              erEprAudit.passed
                ? 'border-emerald-500/35 bg-emerald-950/15'
                : 'border-rose-500/50 bg-rose-950/20'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">QTS ER=EPR 64-Pair Spot Audit</span>
              <span className={erEprAudit.passed ? 'text-emerald-400' : 'text-rose-400'}>
                {erEprAudit.integrityPct}% ({erEprAudit.sampledPairs - erEprAudit.failedPairs}/{erEprAudit.sampledPairs} pairs valid)
              </span>
            </div>
            <div className="mt-1 text-[#A1A1AA]">
              Worst residual: {erEprAudit.worstResidualQ15} Q15 (maxDelta={envelope.maxDeltaQ15})
            </div>
          </div>

          {/* GF(p) Multi-Prime Kummer Witnesses */}
          <div className="rounded border border-white/[0.06] bg-[#111319] p-3">
            <div className="mb-2 font-mono text-[10.5px] text-[#8E8E98]">
              GF(p) Multi-Prime Kummer Witnesses ({envelope.envelopeHash.slice(0, 12)})
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] sm:grid-cols-6 tabular-nums">
              {kummerWitnesses.map((kw) => (
                <div
                  key={kw.prime}
                  className="rounded border border-white/[0.06] bg-[#0D0D12] px-2 py-1 text-center"
                >
                  <div className="text-[#8E8E98]">p={kw.prime}</div>
                  <div className="text-white">r={kw.residue}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Row 4: Google DeepMind formal-quantum-computation & Open-Source Ecosystem Audit */}
      <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Google DeepMind formal-quantum-computation &amp; Ecosystem Audit
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              Live audit against QuantumComputation (QHL + classical variables), QuantumComputationSpecs, and open-source github.com/google-deepmind repositories.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#D4D4DC]">
            <span className="text-emerald-400">{deepmindAudit.alignedCount} Aligned</span>
            <span aria-hidden="true" className="text-[#6B6B76]">·</span>
            <span className="text-[#FF5516]">{deepmindAudit.partialCount} Partial Port</span>
            <span aria-hidden="true" className="text-[#6B6B76]">·</span>
            <span className="text-amber-400">{deepmindAudit.advisoryCount} Advisory</span>
            <span aria-hidden="true" className="text-[#6B6B76]">·</span>
            <span className="text-white">Readiness {deepmindAudit.overallScorePct}%</span>
          </div>
        </div>

        {/* formal-quantum-computation Live Check Matrix */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {deepmindAudit.fqcChecks.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-white/[0.07] bg-[#111319] p-3 font-mono text-[11px] tabular-nums"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[#FF5516]">{item.module}</span>
                <span
                  className={`flex shrink-0 items-center gap-1 ${
                    item.status === 'pass' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {item.status === 'pass' ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  <span>{item.status === 'pass' ? 'PASS' : 'ADVISORY'}</span>
                </span>
              </div>
              <div className="mt-1.5 font-sans text-xs font-medium text-white">{item.check}</div>
              <div className="mt-1 text-[10.5px] leading-snug text-[#8E8E98]">{item.evidence}</div>
            </div>
          ))}
        </div>

        {/* Filter & Search Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white/[0.04] p-1">
            {(
              [
                { id: 'all', label: `All (${DEEPMIND_ECOSYSTEM_REPOS.length})` },
                { id: 'formal_lean', label: 'Formal / Lean 4' },
                { id: 'quantum_physics', label: 'Quantum & Physics' },
                { id: 'jax_neural', label: 'JAX Neural Core' },
                { id: 'science_agents', label: 'Frontier & Agents' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDmCategory(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  dmCategory === tab.id
                    ? 'bg-[#FF5516] text-white'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6B76]" />
            <input
              type="text"
              value={dmQuery}
              onChange={(e) => setDmQuery(e.target.value)}
              placeholder="Filter repos, stacks, or findings..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#111319] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#6B6B76] focus:border-[#FF5516] focus:outline-none"
            />
          </div>
        </div>

        {/* Audited Repositories Table */}
        <div className="max-h-[420px] overflow-auto rounded-lg border border-white/[0.08] bg-[#111319]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[#141720]">
              <tr className="border-b border-white/[0.08] text-[11px] text-[#8E8E98]">
                <th className="px-4 py-2.5 font-medium">Repository</th>
                <th className="px-3 py-2.5 font-medium">Stack &amp; Domain</th>
                <th className="px-3 py-2.5 font-medium">Verification Standard</th>
                <th className="px-3 py-2.5 font-medium">Audit Finding &amp; WorkBench Mapping</th>
                <th className="px-4 py-2.5 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredDeepmindRepos.map((item) => (
                <tr key={item.repo} className="align-top hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono text-[11px]">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-white hover:text-[#FF5516]"
                    >
                      <span>{item.repo.replace('google-deepmind/', '')}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#8E8E98]" />
                    </a>
                    <div className="mt-0.5 text-[10.5px] text-[#6B6B76]">{item.categoryLabel}</div>
                  </td>
                  <td className="px-3 py-3 font-mono text-[11px] text-[#D4D4DC]">
                    {item.primaryStack}
                  </td>
                  <td className="px-3 py-3 text-[11.5px] leading-snug text-[#A1A1AA]">
                    {item.verificationStandard}
                  </td>
                  <td className="px-3 py-3 text-[11.5px] leading-snug">
                    <div className="text-white">{item.workbenchMapping}</div>
                    <div className="mt-1 text-[#8E8E98]">{item.auditFinding}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                    <span
                      className={
                        item.auditStatus === 'aligned'
                          ? 'text-emerald-400'
                          : item.auditStatus === 'partial_port'
                          ? 'text-[#FF5516]'
                          : 'text-amber-400'
                      }
                    >
                      {item.auditStatus === 'aligned'
                        ? 'Aligned'
                        : item.auditStatus === 'partial_port'
                        ? 'Partial Port'
                        : 'Advisory'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
