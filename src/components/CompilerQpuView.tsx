import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Activity, Check, Copy, Cpu, Download, Globe, Network, Play, Plug, Send, ShieldCheck } from 'lucide-react';
import {
  AbBenchmarkComparison,
  CircuitGateKind,
  CircuitGateOp,
  ConnectedQpuNode,
  DialectKind,
  GateEnvelope,
  ModalityKind,
  QpuConnectionProfile,
  QpuJobRecord,
  QuantumSolverResult,
  TileFrame4D,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import { QUANTUM_CIRCUIT_PRESETS } from '../engine/quantumSolver';
import {
  computeQecThresholdMetrics,
  generateModalityTopology,
  MODALITY_PROFILES,
} from '../engine/compilerAndQec';
import {
  computeTwoQubitDensitySummary,
  gridToOpenQasm,
  parseQasmToGrid,
  synthesizeDragPulseEnvelope,
  transpileCircuitDialect,
} from '../engine/transpiler';
import {
  compileOpenQasmToQirArtifacts,
  mitigateBitstringDistribution,
  QirCompileArtifact,
  QirInlineMode,
  QirLoopUnrollMode,
  QirMitigationMode,
  triggerQirArtifactDownload,
} from '../engine/qirCompiler';
import {
  computeZeroFluxBalance,
  evaluateDispatchRisk,
  gramDetAndWedge,
  ivlExpQ15,
} from '../engine/formalMath';
import { runFullNeuroQuantumAnalysis } from '../engine/neuralQuantumEngine';
import { getWorkbenchSessionId } from '../lib/sessionId';

const BlochSphereModal = lazy(() =>
  import('./BlochSphereModal').then((m) => ({ default: m.BlochSphereModal })),
);

const DEFAULT_Q15_WEIGHTS = [320, -140, 210, 95];

interface CompilerQpuViewProps {
  selectedPresetId: string;
  qasmSource: string;
  shots: number;
  solverResult: QuantumSolverResult;
  onSelectPreset: (id: string) => void;
  onChangeQasm: (qasm: string) => void;
  onChangeShots: (shots: number) => void;
  onRunSolver: () => void;
  modality: ModalityKind;
  onChangeModality: (m: ModalityKind) => void;
  driftIntensity: number;
  onChangeDrift: (v: number) => void;
  crosstalkActive: boolean;
  onToggleCrosstalk: () => void;
  qirNoiseGateEnabled?: boolean;
  onToggleQirNoiseGate?: (enabled: boolean) => void;
  qirJitterThresholdRad?: number;
  onChangeQirJitterThreshold?: (rad: number) => void;
  qirMitigationMode?: QirMitigationMode;
  onChangeQirMitigationMode?: (mode: QirMitigationMode) => void;
  qirLoopUnrollMode?: QirLoopUnrollMode;
  onChangeQirLoopUnrollMode?: (mode: QirLoopUnrollMode) => void;
  qirInlineMode?: QirInlineMode;
  onChangeQirInlineMode?: (mode: QirInlineMode) => void;
  abBenchmark: AbBenchmarkComparison;
  qpuConnection: QpuConnectionProfile;
  fleetNodes: ConnectedQpuNode[];
  envelope: GateEnvelope;
  tiles: TileFrame4D[];
  weightsQ15?: number[];
  wgpuDiagnostics?: WgpuAdapterDiagnostics | null;
  parityVerified: boolean;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onDispatchDistributedRun: () => Promise<void>;
  onRecordJournalEvent: (kind: 'qpu_submit' | 'gate_envelope', summary: string, digest: string) => string;
  onExportQir?: (format?: 'both' | 'bc' | 'll') => Promise<QirCompileArtifact | null>;
  onNavigateNeural?: () => void;
}

const GATE_PALETTE: CircuitGateKind[] = ['H', 'X', 'Y', 'Z', 'S', 'T', 'Rx', 'Ry', 'Rz', 'CX', 'CZ', 'SWAP'];

export const CompilerQpuView: React.FC<CompilerQpuViewProps> = ({
  selectedPresetId,
  qasmSource,
  shots,
  solverResult,
  onSelectPreset,
  onChangeQasm,
  onChangeShots,
  onRunSolver,
  modality,
  onChangeModality,
  driftIntensity,
  onChangeDrift,
  crosstalkActive,
  onToggleCrosstalk,
  qirNoiseGateEnabled = true,
  onToggleQirNoiseGate,
  qirJitterThresholdRad = 0.06,
  onChangeQirJitterThreshold,
  qirMitigationMode = 'dd_zne',
  onChangeQirMitigationMode,
  qirLoopUnrollMode = 'full',
  onChangeQirLoopUnrollMode,
  qirInlineMode = 'aggressive',
  onChangeQirInlineMode,
  abBenchmark,
  qpuConnection,
  fleetNodes,
  envelope,
  tiles,
  weightsQ15,
  wgpuDiagnostics = null,
  parityVerified,
  onOpenQpuConnect,
  onOpenMeshSync,
  onDispatchDistributedRun,
  onRecordJournalEvent,
  onExportQir,
  onNavigateNeural,
}) => {
  const [physicalErrP, setPhysicalErrP] = useState(0.0055);
  const [codeDistance, setCodeDistance] = useState<3 | 5 | 7>(5);
  const [hoveredQubitId, setHoveredQubitId] = useState<number | null>(0);
  const [blochModalOpen, setBlochModalOpen] = useState(false);

  // Composer Grid & Transpiler state
  const [activeGate, setActiveGate] = useState<CircuitGateKind>('H');
  const [dialect, setDialect] = useState<DialectKind>('openqasm3');
  const [telemetryTab, setTelemetryTab] = useState<'shots' | 'density' | 'pulse'>('shots');
  const [copiedDialect, setCopiedDialect] = useState(false);
  const [exportingQir, setExportingQir] = useState(false);
  const [exportedQirLabel, setExportedQirLabel] = useState<string | null>(null);

  // Live REST QPU Job Queue
  const [qpuJobs, setQpuJobs] = useState<QpuJobRecord[]>([]);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [jobMessage, setJobMessage] = useState<string | null>(null);

  const gridData = useMemo(() => parseQasmToGrid(qasmSource), [qasmSource]);
  const transpiled = useMemo(
    () => transpileCircuitDialect(qasmSource, dialect, modality),
    [qasmSource, dialect, modality],
  );
  const qirArtifact = useMemo(
    () =>
      compileOpenQasmToQirArtifacts(
        qasmSource,
        selectedPresetId,
        modality,
        {
          enabled: qirNoiseGateEnabled,
          jitterThresholdRad: qirJitterThresholdRad,
          mitigationMode: qirMitigationMode,
          driftIntensity,
          crosstalkActive,
        },
        {
          loopUnrollMode: qirLoopUnrollMode,
          inlineMode: qirInlineMode,
          maxUnrollFactor: 16,
          inlineGateThreshold: 4,
        },
      ),
    [
      qasmSource,
      selectedPresetId,
      modality,
      qirNoiseGateEnabled,
      qirJitterThresholdRad,
      qirMitigationMode,
      qirLoopUnrollMode,
      qirInlineMode,
      driftIntensity,
      crosstalkActive,
    ],
  );
  const displayBitstrings = useMemo(
    () => mitigateBitstringDistribution(solverResult.topBitstrings, shots, qirArtifact.mitigation),
    [solverResult.topBitstrings, shots, qirArtifact.mitigation],
  );
  const densitySummary = useMemo(() => computeTwoQubitDensitySummary(qasmSource), [qasmSource]);
  const pulseSamples = useMemo(
    () => synthesizeDragPulseEnvelope(solverResult.gateCount, driftIntensity, modality),
    [solverResult.gateCount, driftIntensity, modality],
  );

  // BSD Ivl decoherence bounds + Gram-Λ² orthogonality + Zero-Flux conservation
  const ivlDecoherence = useMemo(
    () => ivlExpQ15(-driftIntensity * 0.22 - 0.04, -driftIntensity * 0.08),
    [driftIntensity],
  );
  const gramReport = useMemo(() => {
    const q0 = solverResult.qubitStates[0];
    const q1 = solverResult.qubitStates[1];
    const u = q0 ? [q0.x, q0.y, q0.z] : [1, 0, 0];
    const v = q1 ? [q1.x, q1.y, q1.z] : [0, 1, 0];
    return gramDetAndWedge(u, v);
  }, [solverResult.qubitStates]);

  const zeroFlux = useMemo(() => {
    const ampSum = pulseSamples.reduce((acc, s) => acc + s.envelopeAbs, 0) * 0.04;
    return computeZeroFluxBalance(tiles, driftIntensity, ampSum);
  }, [tiles, driftIntensity, pulseSamples]);

  const dispatchRisk = useMemo(
    () =>
      evaluateDispatchRisk({
        envelope,
        driftIntensity,
        crosstalkActive,
        gateCount: solverResult.gateCount,
        depth: solverResult.depth,
        expectationZ: solverResult.expectationZ,
        shots,
        parityVerified,
      }),
    [envelope, driftIntensity, crosstalkActive, solverResult, shots, parityVerified],
  );

  const topology = useMemo(
    () => generateModalityTopology(modality, driftIntensity, crosstalkActive, solverResult),
    [modality, driftIntensity, crosstalkActive, solverResult],
  );

  const qecMetrics = useMemo(
    () => computeQecThresholdMetrics(physicalErrP, modality, driftIntensity, codeDistance),
    [physicalErrP, modality, driftIntensity, codeDistance],
  );

  const effectiveWeights = weightsQ15 ?? DEFAULT_Q15_WEIGHTS;

  const inlineNeural = useMemo(
    () =>
      runFullNeuroQuantumAnalysis({
        qasmSource,
        solverResult,
        envelope,
        tiles,
        weightsQ15: effectiveWeights,
        driftIntensity,
        crosstalkActive,
        modality,
        wgpuDiagnostics,
        backendId: qpuConnection.backendId,
      }),
    [qasmSource, solverResult, envelope, tiles, effectiveWeights, driftIntensity, crosstalkActive, modality, wgpuDiagnostics, qpuConnection.backendId],
  );

  const selectedQubitId = hoveredQubitId ?? 0;
  const hoveredQubit =
    topology.nodes.find((n) => n.qubitId === selectedQubitId) ?? topology.nodes[0] ?? null;

  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const pooledQubits = syncedNodes.reduce((acc, n) => acc + n.qubitCapacity, 0);

  const hasActiveJobs = qpuJobs.some(
    (j) => j.status === 'queued' || j.status === 'calibrating' || j.status === 'running',
  );

  // Initial QPU job fetch on mount (with AbortController cleanup)
  useEffect(() => {
    const controller = new AbortController();
    const sessionId = getWorkbenchSessionId();
    void fetch('/api/qpu/jobs', {
      signal: controller.signal,
      headers: { 'x-wb-session-id': sessionId },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { jobs?: QpuJobRecord[] } | null) => {
        if (!controller.signal.aborted && data && Array.isArray(data.jobs)) {
          setQpuJobs(data.jobs);
        }
      })
      .catch(() => {
        // Ignore abort / network errors on initial hydration
      });
    return () => controller.abort();
  }, []);

  // Poll QPU job queue ONLY while active jobs are queued/calibrating/running and tab is visible
  useEffect(() => {
    if (!hasActiveJobs) return;
    let active = true;
    let timerId: number | null = null;
    let abortCtrl: AbortController | null = null;
    const sessionId = getWorkbenchSessionId();

    const pollOnce = async () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.hidden) {
        timerId = window.setTimeout(() => void pollOnce(), 2500);
        return;
      }
      abortCtrl?.abort();
      abortCtrl = new AbortController();
      try {
        const res = await fetch('/api/qpu/jobs', {
          signal: abortCtrl.signal,
          headers: { 'x-wb-session-id': sessionId },
        });
        if (res.ok) {
          const data = (await res.json()) as { jobs?: QpuJobRecord[] };
          if (active && Array.isArray(data.jobs)) {
            setQpuJobs(data.jobs);
          }
        }
      } catch {
        // Silent background poll fallback
      }
      if (active) {
        timerId = window.setTimeout(() => void pollOnce(), 2500);
      }
    };

    timerId = window.setTimeout(() => void pollOnce(), 2500);
    return () => {
      active = false;
      abortCtrl?.abort();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [hasActiveJobs]);

  const handleToggleGridCell = (qubit: number, col: number) => {
    const existing = gridData.ops.find(
      (op) => op.col === col && (op.qubit === qubit || op.targetQubit === qubit),
    );
    let nextOps: CircuitGateOp[];
    if (existing) {
      nextOps = gridData.ops.filter((op) => op.id !== existing.id);
    } else {
      const isTwoQ = activeGate === 'CX' || activeGate === 'CZ' || activeGate === 'SWAP';
      const targetQubit = isTwoQ ? (qubit + 1) % gridData.numQubits : undefined;
      nextOps = [
        ...gridData.ops,
        {
          id: `ui_${col}_${qubit}_${Date.now()}`,
          gate: activeGate,
          col,
          qubit,
          targetQubit,
          angleRad: activeGate === 'Rx' || activeGate === 'Ry' || activeGate === 'Rz' ? Math.PI / 4 : undefined,
        },
      ];
    }
    const nextQasm = gridToOpenQasm(gridData.numQubits, nextOps);
    onChangeQasm(nextQasm);
  };

  const handleSubmitQpuJob = async () => {
    setSubmittingJob(true);
    setJobMessage(null);
    try {
      const jHash = onRecordJournalEvent(
        'qpu_submit',
        `${qpuConnection.backendId} · ${dialect.toUpperCase()} · ${shots} shots (risk ${(dispatchRisk.riskScore * 100).toFixed(0)}%)`,
        envelope.envelopeHash,
      );
      const res = await fetch('/api/qpu/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-wb-session-id': getWorkbenchSessionId(),
        },
        body: JSON.stringify({
          providerId: qpuConnection.providerId,
          backendId: qpuConnection.backendId,
          dialect,
          program: dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code,
          shots,
          riskScore: dispatchRisk.riskScore,
          journalHash: jHash,
          expectationZ: solverResult.expectationZ,
          topBitstring: solverResult.topBitstrings[0]?.bitstring ?? '0000',
        }),
      });
      const data = (await res.json()) as { job?: QpuJobRecord; error?: string };
      if (!res.ok || !data.job) {
        setJobMessage(data.error ?? 'Failed to queue QPU job.');
      } else {
        setQpuJobs((prev) => [data.job!, ...prev.slice(0, 14)]);
        setJobMessage(`Queued ${data.job.jobId} (${data.job.executionMode.replace(/_/g, ' ')})`);
      }
    } catch {
      setJobMessage('Network error submitting job to QPU runner.');
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleExportQir = async (format: 'both' | 'bc' | 'll' = 'both') => {
    if (exportingQir) return;
    setExportingQir(true);
    try {
      let artifact: QirCompileArtifact | null = null;
      if (onExportQir) {
        artifact = await onExportQir(format);
      } else {
        artifact = qirArtifact;
        triggerQirArtifactDownload(artifact, format);
      }
      if (artifact) {
        const suffix = format === 'both' ? '.bc + .ll' : `.${format}`;
        setExportedQirLabel(`${suffix} (${artifact.byteLength}B)`);
        window.setTimeout(() => setExportedQirLabel(null), 2200);
      }
    } finally {
      setExportingQir(false);
    }
  };

  const composerCols = Math.min(12, Math.max(8, gridData.maxCols + 1));

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
      {/* Multi-QPU Operations & Neural Dispatch Advisor Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.085] bg-[#181A21]/92 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-white">
            <Network className="h-4 w-4 text-emerald-400" />
            <span>
              {syncedNodes.length} Online QPU{syncedNodes.length === 1 ? '' : 's'} Synced ({pooledQubits}Q pooled)
            </span>
          </div>
          <span className="font-mono text-[11px] text-[#8E8E98]">
            {fleetNodes.map((n) => n.backendId).join(' · ') || 'No QPUs linked'}
          </span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              dispatchRisk.level === 'high'
                ? 'text-rose-400'
                : dispatchRisk.level === 'elevated'
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            MLP Dispatch Risk: {(dispatchRisk.riskScore * 100).toFixed(0)}% ({dispatchRisk.recommendedAction})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenMeshSync}
            className="rounded-lg border border-white/[0.12] bg-[#111116] px-3 py-1.5 text-xs font-medium text-white hover:border-[#FF5516]"
          >
            Manage Online Mesh
          </button>
          <button
            type="button"
            onClick={() => void handleSubmitQpuJob()}
            disabled={submittingJob}
            className="flex items-center gap-1.5 rounded-lg border border-[#FF5516]/60 bg-[#FF5516]/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF5516] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{submittingJob ? 'Submitting...' : `Submit ${dialect.toUpperCase()} Job`}</span>
          </button>
          <button
            type="button"
            onClick={() => void onDispatchDistributedRun()}
            className="rounded-lg bg-[#FF5516] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
          >
            Dispatch {shots} Shots Across Fleet
          </button>
        </div>
      </div>

      {/* Inline Neural Predictor Strip (SimSelect · qsim Fusion · Qualtran · QuantumMemory) */}
      <div className="grid grid-cols-1 divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.085] bg-[#181A21]/92 md:grid-cols-5 md:divide-x md:divide-y-0 font-mono text-[11px] tabular-nums">
        <div className="px-4 py-3">
          <div className="text-[#8E8E98]">SimSelect Backend</div>
          <div className="mt-0.5 text-white">{inlineNeural.simSelect.recommendedLabel}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[#8E8E98]">qsim Gate Fusion</div>
          <div className="mt-0.5 text-[#FF5516]">
            -{inlineNeural.qsimFusion.compressionPct}% blocks · {inlineNeural.qsimFusion.avxWgslSpeedupX}×
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[#8E8E98]">QuantumMemory (2^N)</div>
          <div className="mt-0.5 text-emerald-400">
            {inlineNeural.quantumMemory.statevectorHuman} / WGSL {inlineNeural.quantumMemory.wgslQ15Human}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[#8E8E98]">Qualtran FTQC</div>
          <div className="mt-0.5 text-white">
            {inlineNeural.qualtranBloq.tGateCount} T · {inlineNeural.qualtranBloq.totalLogicalQubits}L
          </div>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <div className="text-[#8E8E98]">TorchLean IBP</div>
            <div className="mt-0.5 text-emerald-400">
              {inlineNeural.torchLean.soundnessCertified ? 'Certified' : 'Tight'}
            </div>
          </div>
          {onNavigateNeural && (
            <button
              type="button"
              onClick={onNavigateNeural}
              className="rounded border border-[#FF5516]/60 bg-[#FF5516]/15 px-2.5 py-1 font-sans text-[11px] font-medium text-white hover:bg-[#FF5516]"
            >
              Neural Hub
            </button>
          )}
        </div>
      </div>

      {/* Interactive Visual Quantum Circuit Composer Grid (Synced Bidirectional w/ OpenQASM 3.0) */}
      <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Visual Quantum Circuit Composer Grid
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              Select a gate in the palette and click any wire slot to insert or remove gates (live-synced to OpenQASM 3.0 &amp; multi-dialect transpiler).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white/[0.04] p-1 font-mono text-[11px]">
            {GATE_PALETTE.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setActiveGate(g)}
                className={`rounded px-2 py-1 transition-colors ${
                  activeGate === g ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded border border-white/[0.06] bg-[#111319] p-3 font-mono text-[11px] tabular-nums">
          <div className="min-w-[680px] space-y-2">
            {Array.from({ length: gridData.numQubits }, (_, qIdx) => (
              <div key={qIdx} className="flex items-center gap-2">
                <span className="w-10 text-[#8E8E98]">q[{qIdx}]</span>
                <div className="relative flex flex-1 items-center gap-1.5">
                  <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.12]" />
                  {Array.from({ length: composerCols }, (_, colIdx) => {
                    const op = gridData.ops.find(
                      (o) => o.col === colIdx && (o.qubit === qIdx || o.targetQubit === qIdx),
                    );
                    const isCtrl = op && op.qubit === qIdx;
                    const isTarget = op && op.targetQubit === qIdx;
                    return (
                      <button
                        key={colIdx}
                        type="button"
                        onClick={() => handleToggleGridCell(qIdx, colIdx)}
                        title={
                          op
                            ? `Click to remove ${op.gate}`
                            : `Place ${activeGate} at q[${qIdx}], step ${colIdx}`
                        }
                        className={`relative z-10 flex h-8 flex-1 items-center justify-center rounded border transition-colors ${
                          op
                            ? isTarget
                              ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-300'
                              : isCtrl && op.targetQubit !== undefined
                              ? 'border-[#FF5516] bg-[#FF5516]/25 text-white'
                              : 'border-white/25 bg-[#16161E] text-white hover:border-rose-400'
                            : 'border-transparent bg-transparent text-transparent hover:border-white/20 hover:bg-white/[0.04] hover:text-[#8E8E98]'
                        }`}
                      >
                        {op ? (isTarget ? '⊕' : op.gate) : '+'}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: OpenQASM 3.0 + Transpiler & Tabbed Telemetry Inspector + Hardware Topology */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Multi-Dialect Transpiler + Tabbed Telemetry (Shots / Density-Λ² / Pulse-ZeroFlux) */}
        <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Universal Dialect Transpiler &amp; Telemetry
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                OpenQASM 3.0 ↔ Quil ↔ LLVM QIR ↔ Native Basis + Quantum Hoare invariants.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportQir('both')}
                disabled={exportingQir}
                title={`Compile active OpenQASM 3.0 to QIR Bitcode (${qirArtifact.byteLength} B .bc) & LLVM IR (.ll)`}
                className="flex items-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/12 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exportedQirLabel ? `Exported ${exportedQirLabel}` : 'Export QIR (.bc + .ll)'}</span>
              </button>
              <button
                type="button"
                onClick={onRunSolver}
                className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Execute &amp; Pin</span>
              </button>
            </div>
          </div>

          <div className="mt-3 inline-flex flex-wrap gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
            {QUANTUM_CIRCUIT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPreset(p.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  selectedPresetId === p.id
                    ? 'bg-white text-[#050505]'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>

          {/* Dialect Tabs */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
              {(
                [
                  { id: 'openqasm3', label: 'OpenQASM 3.0' },
                  { id: 'cirq', label: 'Google Cirq' },
                  { id: 'quil', label: 'Rigetti Quil' },
                  { id: 'qir', label: 'LLVM QIR' },
                  { id: 'native', label: 'Native Basis' },
                ] as const
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDialect(d.id)}
                  className={`rounded px-2 py-1 transition-colors ${
                    dialect === d.id ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
              <button
                type="button"
                onClick={() => void handleExportQir('bc')}
                disabled={exportingQir}
                title={`Download LLVM QIR Bitcode (${qirArtifact.byteLength} bytes)`}
                className="flex items-center gap-1 rounded border border-cyan-500/35 bg-[#111114] px-2 py-1 text-cyan-300 hover:bg-cyan-500/15 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                <span>.bc</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportQir('ll')}
                disabled={exportingQir}
                title="Download LLVM QIR IR (.ll)"
                className="flex items-center gap-1 rounded border border-cyan-500/35 bg-[#111114] px-2 py-1 text-cyan-300 hover:bg-cyan-500/15 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                <span>.ll</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const textToCopy = dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code;
                  navigator.clipboard?.writeText(textToCopy).catch(() => {});
                  setCopiedDialect(true);
                  setTimeout(() => setCopiedDialect(false), 1200);
                }}
                className="flex items-center gap-1 rounded border border-white/[0.1] bg-[#111114] px-2 py-1 text-[#D4D4DC] hover:text-white"
              >
                {copiedDialect ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedDialect ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {dialect === 'openqasm3' ? (
            <textarea
              value={qasmSource}
              onChange={(e) => onChangeQasm(e.target.value)}
              rows={6}
              spellCheck={false}
              aria-label="OpenQASM 3.0 circuit editor"
              className="mt-2.5 w-full rounded border border-white/[0.08] bg-[#111319] p-3 font-mono text-[11.5px] leading-relaxed text-[#E4E4EA] focus:border-[#FF5516] focus:outline-none"
            />
          ) : (
            <pre className="mt-2.5 max-h-[155px] overflow-auto rounded border border-white/[0.08] bg-[#111319] p-3 font-mono text-[11px] leading-relaxed text-[#D4D4DC]">
              {dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code}
            </pre>
          )}

          {/* Quantum Hoare & Native Gate Summary */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#8E8E98] tabular-nums">
            <span>
              {solverResult.numQubits}Q · {transpiled.logicalGates}→{transpiled.nativeGates} native gates · -{transpiled.estimatedSwapSavingsPct}% SWAPs
            </span>
            <span className={transpiled.hoareMonotonic ? 'text-emerald-400' : 'text-amber-400'}>
              QHoare: {transpiled.hoarePostExpectation} ≤ {transpiled.hoarePreExpectation}
            </span>
          </div>

          <div className="mt-2 rounded-lg border border-cyan-500/20 bg-cyan-950/15 px-3 py-2 font-mono text-[10.5px] tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-cyan-300">
                QIR Opt: {qirArtifact.optimization.estimatedLatencyNs} ns
                {qirArtifact.optimization.latencyReductionPct > 0
                  ? ` (-${qirArtifact.optimization.latencyReductionPct}%)`
                  : ''}
                {' · '}
                {qirArtifact.optimization.scheduledLayers} ASAP layers · {qirArtifact.optimization.virtualZCount} virt-Z
              </span>
              <span className="text-[#A1A1AA]">
                .bc {qirArtifact.byteLength} B ({qirArtifact.optimization.abbreviatedRecords} abbrev)
                {qirArtifact.optimization.gatesEliminated > 0
                  ? ` · -${qirArtifact.optimization.gatesEliminated} gates`
                  : ''}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-1 gap-2 border-t border-cyan-500/15 pt-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-[#A1A1AA]">Loop Unrolling</span>
                  <span className="text-cyan-300">
                    {qirArtifact.optimization.loopBranchesEliminated > 0
                      ? `-${qirArtifact.optimization.loopBranchesEliminated} br (${qirArtifact.optimization.loopsUnrolled}/${qirArtifact.optimization.loopsDetected})`
                      : `${qirArtifact.optimization.loopsDetected} loop${qirArtifact.optimization.loopsDetected === 1 ? '' : 's'} rolled`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-0.5 rounded bg-[#0E1015] p-0.5 text-[10px]">
                  {(
                    [
                      { id: 'full', label: 'Full' },
                      { id: 'partial_4x', label: '4× Partial' },
                      { id: 'off', label: 'Off' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onChangeQirLoopUnrollMode?.(mode.id)}
                      className={`rounded px-1.5 py-0.5 transition-colors whitespace-nowrap ${
                        qirLoopUnrollMode === mode.id
                          ? 'bg-cyan-500/25 text-cyan-200 font-semibold'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-[#A1A1AA]">Subcircuit Inlining</span>
                  <span className="text-cyan-300">
                    {qirArtifact.optimization.callFramesEliminated > 0
                      ? `-${qirArtifact.optimization.callFramesEliminated} frames (${qirArtifact.optimization.subcircuitsInlined}/${qirArtifact.optimization.subcircuitsDetected})`
                      : `${qirArtifact.optimization.subcircuitsDetected} outlined`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-0.5 rounded bg-[#0E1015] p-0.5 text-[10px]">
                  {(
                    [
                      { id: 'aggressive', label: 'Aggressive' },
                      { id: 'threshold', label: 'Threshold' },
                      { id: 'outlined', label: 'Outlined' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onChangeQirInlineMode?.(mode.id)}
                      className={`rounded px-1.5 py-0.5 transition-colors whitespace-nowrap ${
                        qirInlineMode === mode.id
                          ? 'bg-cyan-500/25 text-cyan-200 font-semibold'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#8E8E98]">
              <span>
                {qirArtifact.optimization.controlOverheadSavedNs > 0
                  ? `Saved ${qirArtifact.optimization.controlOverheadSavedNs} ns controller branch/call latency`
                  : 'Controller branch & call-frame flattening disabled'}
                {qirArtifact.optimization.remainingControlOverheadNs > 0
                  ? ` (+${qirArtifact.optimization.remainingControlOverheadNs} ns remaining)`
                  : ' (0 ns control overhead)'}
              </span>
              {qirArtifact.optimization.crossBoundaryOptGain > 0 && (
                <span className="text-emerald-300">
                  +{qirArtifact.optimization.crossBoundaryOptGain} cross-boundary opt
                </span>
              )}
            </div>
          </div>

          {/* Real-Time Noise Gate & Error Mitigation Control */}
          <div
            className={`mt-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
              qirNoiseGateEnabled
                ? 'border-emerald-500/35 bg-emerald-950/15'
                : 'border-white/[0.08] bg-[#111319]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${qirNoiseGateEnabled ? 'text-emerald-400' : 'text-[#6B6B76]'}`}
                />
                <div>
                  <div className="text-[11.5px] font-medium text-white">
                    Real-Time Noise Gate &amp; Error Mitigation
                  </div>
                  <div className="font-mono text-[10px] text-[#8E8E98] tabular-nums">
                    {qirNoiseGateEnabled
                      ? `Fidelity ${qirArtifact.mitigation.rawFidelityPct}% → ${qirArtifact.mitigation.mitigatedFidelityPct}% (+${qirArtifact.mitigation.fidelityGainPct}%) · ${qirArtifact.mitigation.jitterRejectionDb} dB rejection`
                      : `Bypassed · Raw unmitigated QIR (${qirArtifact.mitigation.rawFidelityPct}% est. fidelity)`}
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={qirNoiseGateEnabled}
                aria-label="Toggle real-time QIR noise gate and error mitigation"
                onClick={() => onToggleQirNoiseGate?.(!qirNoiseGateEnabled)}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
                  qirNoiseGateEnabled
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    : 'border-white/[0.12] bg-[#181A21] text-[#8E8E98] hover:text-white'
                }`}
              >
                <span>{qirNoiseGateEnabled ? 'MITIGATION ON' : 'MITIGATION OFF'}</span>
              </button>
            </div>

            {qirNoiseGateEnabled && (
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-white/[0.07] pt-2.5 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    <span className="text-[#A1A1AA]">Jitter Gate Floor</span>
                    <span className="text-emerald-300">{qirJitterThresholdRad.toFixed(2)} rad</span>
                  </div>
                  <input
                    type="range"
                    min={0.02}
                    max={0.2}
                    step={0.01}
                    value={qirJitterThresholdRad}
                    onChange={(e) => onChangeQirJitterThreshold?.(Number(e.target.value))}
                    aria-label="Noise gate micro-rotation jitter threshold in radians"
                    className="mt-1 w-full accent-emerald-400"
                  />
                </div>

                <div className="flex flex-col justify-between gap-1">
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#A1A1AA]">
                    <span>Mitigation Pass</span>
                    <span className="text-cyan-300 tabular-nums">
                      -{qirArtifact.mitigation.jitterGatesFiltered} jitter · +{qirArtifact.mitigation.ddPulsesInserted} DD
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-0.5 rounded bg-[#0E1015] p-0.5 font-mono text-[10px]">
                    {(
                      [
                        { id: 'dd_zne', label: 'DD + ZNE' },
                        { id: 'dd_only', label: 'DD XY4' },
                        { id: 'zne_only', label: 'ZNE' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeQirMitigationMode?.(m.id)}
                        className={`rounded px-1.5 py-0.5 transition-colors whitespace-nowrap ${
                          qirMitigationMode === m.id
                            ? 'bg-emerald-500/25 text-emerald-200 font-semibold'
                            : 'text-[#8E8E98] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 font-mono text-[11px]">
              {[256, 1024, 4096].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeShots(s)}
                  className={`rounded px-2 py-1 tabular-nums ${
                    shots === s ? 'bg-[#FF5516] text-white' : 'bg-[#111114] text-[#8E8E98]'
                  }`}
                >
                  {s} shots
                </button>
              ))}
            </div>
            <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
              ⟨Z⟩={solverResult.expectationZ.toFixed(3)} ({solverResult.expectationQ15} Q15)
            </span>
          </div>

          {/* Tabbed Telemetry Switcher */}
          <div className="mt-4 border-t border-white/[0.08] pt-3">
            <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setTelemetryTab('shots')}
                className={`rounded px-2.5 py-1 ${
                  telemetryTab === 'shots' ? 'bg-white text-[#050505]' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                Bitstrings
              </button>
              <button
                type="button"
                onClick={() => setTelemetryTab('density')}
                className={`rounded px-2.5 py-1 ${
                  telemetryTab === 'density' ? 'bg-white text-[#050505]' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                Density ρ &amp; Λ²
              </button>
              <button
                type="button"
                onClick={() => setTelemetryTab('pulse')}
                className={`rounded px-2.5 py-1 ${
                  telemetryTab === 'pulse' ? 'bg-white text-[#050505]' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                DRAG Pulse &amp; Flux
              </button>
            </div>

            {telemetryTab === 'shots' && (
              <div className="mt-3 space-y-1.5">
                {displayBitstrings.slice(0, 6).map((row) => (
                  <div
                    key={row.bitstring}
                    className={`flex items-center gap-2.5 font-mono text-[11px] tabular-nums ${
                      row.filteredJitter ? 'opacity-45' : ''
                    }`}
                  >
                    <span className="w-20 text-white">|{row.bitstring}⟩</span>
                    <div className="h-2 flex-1 overflow-hidden rounded bg-[#141418]">
                      <div
                        className={`h-full ${
                          row.filteredJitter
                            ? 'bg-[#3F3F46]'
                            : qirNoiseGateEnabled
                              ? 'bg-emerald-400'
                              : 'bg-[#FF5516]'
                        }`}
                        style={{ width: `${row.filteredJitter ? 2 : Math.max(2, row.probability * 100)}%` }}
                      />
                    </div>
                    <span className="w-14 text-right text-[#D4D4DC]">
                      {row.filteredJitter ? 'gated' : `${(row.probability * 100).toFixed(1)}%`}
                    </span>
                    <span className="w-12 text-right text-[#6B6B76]">{row.shotCount}</span>
                  </div>
                ))}
              </div>
            )}

            {telemetryTab === 'density' && (
              <div className="mt-3 space-y-3 font-mono text-[11px] tabular-nums">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded border border-white/[0.06] bg-[#111114] p-2">
                    <div className="text-[#8E8E98]">Entropy S(ρ_0)</div>
                    <div className="mt-0.5 text-white">{densitySummary.vonNeumannEntropyBits} bits</div>
                  </div>
                  <div className="rounded border border-white/[0.06] bg-[#111114] p-2">
                    <div className="text-[#8E8E98]">Concurrence</div>
                    <div className="mt-0.5 text-[#FF5516]">{densitySummary.concurrence}</div>
                  </div>
                  <div className="rounded border border-white/[0.06] bg-[#111114] p-2">
                    <div className="text-[#8E8E98]">Gram Λ² Det</div>
                    <div className="mt-0.5 text-emerald-400">{gramReport.gramDet}</div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1 rounded border border-white/[0.06] bg-[#111319] p-2">
                  {densitySummary.rhoRe.flatMap((row, rIdx) =>
                    row.map((val, cIdx) => (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        className="rounded px-1.5 py-1 text-center text-[10.5px]"
                        style={{
                          backgroundColor: `rgba(255, 85, 22, ${Math.min(0.65, Math.abs(val) * 0.75)})`,
                          color: Math.abs(val) > 0.25 ? '#FFFFFF' : '#8E8E98',
                        }}
                      >
                        {val.toFixed(2)}
                      </div>
                    )),
                  )}
                </div>
              </div>
            )}

            {telemetryTab === 'pulse' && (
              <div className="mt-3 space-y-2.5 font-mono text-[11px] tabular-nums">
                <svg viewBox="0 0 360 90" className="h-[90px] w-full rounded border border-white/[0.06] bg-[#111319]">
                  <line x1="0" y1="45" x2="360" y2="45" stroke="rgba(255,255,255,0.08)" />
                  <polyline
                    fill="none"
                    stroke="#FF5516"
                    strokeWidth="1.8"
                    points={pulseSamples
                      .map((p, idx) => `${(idx / Math.max(1, pulseSamples.length - 1)) * 350 + 5},${45 - p.iAmp * 34}`)
                      .join(' ')}
                  />
                  <polyline
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    points={pulseSamples
                      .map((p, idx) => `${(idx / Math.max(1, pulseSamples.length - 1)) * 350 + 5},${45 - p.qAmp * 34}`)
                      .join(' ')}
                  />
                </svg>
                <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                  <div className="rounded border border-white/[0.06] bg-[#111114] p-2">
                    <div className="text-[#8E8E98]">BSD Ivl.expIv Bounds</div>
                    <div className="mt-0.5 text-white">
                      [{ivlDecoherence.lo.toFixed(4)}, {ivlDecoherence.hi.toFixed(4)}]
                    </div>
                  </div>
                  <div className="rounded border border-white/[0.06] bg-[#111114] p-2">
                    <div className="text-[#8E8E98]">Zero-Flux Residual</div>
                    <div className={zeroFlux.conservationValid ? 'mt-0.5 text-emerald-400' : 'mt-0.5 text-rose-400'}>
                      {zeroFlux.netFluxResidual} ({zeroFlux.conservationValid ? 'Conserved' : 'Drift'})
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Mixed-Vendor Topology & Self-Healing Router */}
        <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Mixed-Vendor Multi-QPU &amp; Self-Healing Noise Router
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Net B + Net C route around T1/T2 drift using exclusively Lean 4 equivalence templates.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.keys(MODALITY_PROFILES) as ModalityKind[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeModality(m)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    modality === m
                      ? 'bg-[#FF5516] text-white'
                      : 'border border-white/[0.08] bg-[#111114] text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {MODALITY_PROFILES[m].label}
                </button>
              ))}
              <button
                type="button"
                onClick={onOpenQpuConnect}
                className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  qpuConnection.connected
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                    : 'border-[#FF5516]/60 bg-[#FF5516]/15 text-white hover:bg-[#FF5516]'
                }`}
              >
                <Plug className="h-3 w-3" />
                <span>
                  {qpuConnection.connected ? `Linked: ${qpuConnection.backendId}` : 'Connect QPU (wgpu)'}
                </span>
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 rounded border border-white/[0.06] bg-[#111319] p-3.5 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-xs">
                <span className="text-[#D4D4DC]">Live T1 / T2 Calibration Drift</span>
                <span className="font-mono text-[#FF5516] tabular-nums">
                  {Math.round(driftIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={driftIntensity}
                onChange={(e) => onChangeDrift(Number(e.target.value))}
                className="mt-1.5 w-full accent-[#FF5516]"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[#D4D4DC]">Correlated Crosstalk Patch</div>
                <div className="font-mono text-[11px] text-[#6B6B76]">Qubits q12..q21 coupler spike</div>
              </div>
              <button
                type="button"
                onClick={onToggleCrosstalk}
                className={`rounded border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  crosstalkActive
                    ? 'border-rose-500 bg-rose-500/20 text-rose-300'
                    : 'border-white/[0.08] bg-[#111114] text-[#8E8E98] hover:text-white'
                }`}
              >
                {crosstalkActive ? 'Crosstalk Active' : 'Inject Crosstalk'}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="rounded border border-white/[0.06] bg-[#111319] p-3 md:col-span-8">
              <svg viewBox="0 0 420 210" className="h-[205px] w-full">
                {topology.edges.map((e, idx) => {
                  const a = topology.nodes[e.from];
                  const b = topology.nodes[e.to];
                  if (!a || !b) return null;
                  return (
                    <line
                      key={idx}
                      x1={26 + a.x * 368}
                      y1={24 + a.y * 162}
                      x2={26 + b.x * 368}
                      y2={24 + b.y * 162}
                      stroke={e.active ? '#FF5516' : 'rgba(255,255,255,0.12)'}
                      strokeWidth={e.active ? 1.8 : 1}
                    />
                  );
                })}
                {topology.nodes.map((node) => {
                  const fill =
                    node.role === 'anchor'
                      ? '#FF5516'
                      : node.role === 'recycled'
                      ? '#10B981'
                      : node.role === 'noisy'
                      ? '#EF4444'
                      : '#3F3F46';
                  return (
                    <g
                      key={node.qubitId}
                      onMouseEnter={() => setHoveredQubitId(node.qubitId)}
                      onClick={() => {
                        setHoveredQubitId(node.qubitId);
                        setBlochModalOpen(true);
                      }}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={26 + node.x * 368}
                        cy={24 + node.y * 162}
                        r={node.role === 'anchor' ? 7 : 5.5}
                        fill={fill}
                        stroke={selectedQubitId === node.qubitId ? '#FFFFFF' : '#050505'}
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-[10.5px] text-[#8E8E98]">
                <span className="text-[#FF5516]">Anchor Subgraph</span>
                <span className="text-emerald-400">Reset / Recycled</span>
                <span className="text-rose-400">Parked Noisy</span>
                <span className="text-[#6B6B76]">Idle</span>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 md:col-span-4">
              <div className="rounded border border-white/[0.08] bg-[#111114] p-3.5 font-mono text-[11px] tabular-nums">
                <div className="text-[#FF5516]">Lean-Verified Template</div>
                <div className="mt-1 font-medium text-white">{topology.selectedTemplate.name}</div>
                <div className="mt-2 space-y-1 text-[#8E8E98]">
                  <div>Theorem: {topology.selectedTemplate.leanTheorem}</div>
                  <div>
                    SWAPs: {topology.rawSwaps} → <span className="text-emerald-400">{topology.routedSwaps}</span> (-{topology.selectedTemplate.swapReductionPct}%)
                  </div>
                  <div>
                    Recycled Qubits: +{topology.recycledQubits} (Eff. {topology.effectiveCapacity}Q)
                  </div>
                </div>
              </div>

              {hoveredQubit && (
                <div className="rounded border border-white/[0.08] bg-[#111114] p-3.5 font-mono text-[11px] tabular-nums">
                  <div className="flex justify-between text-white">
                    <span>Physical q[{hoveredQubit.qubitId}]</span>
                    <span className="text-[#8E8E98]">{hoveredQubit.role}</span>
                  </div>
                  <div className="mt-2 space-y-1 text-[#8E8E98]">
                    <div>T1 / T2: {hoveredQubit.t1Us} µs / {hoveredQubit.t2Us} µs</div>
                    <div>2Q Err: {(hoveredQubit.gateErr2Q * 100).toFixed(2)}%</div>
                    <div>Health: {hoveredQubit.healthScoreQ15} Q15</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBlochModalOpen(true)}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded border border-[#FF5516]/60 bg-[#FF5516]/15 px-3 py-1.5 font-sans text-xs font-medium text-white transition-colors hover:bg-[#FF5516]"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>3D Optical Bloch Gimbal</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Live QPU REST Job Queue Monitor & Neural Risk Explanation */}
          <div className="mt-4 rounded border border-white/[0.06] bg-[#111319] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-white">
                <Cpu className="h-3.5 w-3.5 text-[#FF5516]" />
                <span>External QPU REST Queue Monitor (/api/qpu/submit)</span>
              </div>
              {jobMessage && <span className="font-mono text-[11px] text-emerald-400">{jobMessage}</span>}
            </div>
            <div className="mt-2 font-mono text-[10.5px] text-[#8E8E98]">
              MLP Risk Advisory ({dispatchRisk.level}): {dispatchRisk.reasons.join(' · ')}
            </div>
            {qpuJobs.length > 0 ? (
              <div className="mt-2.5 max-h-[120px] overflow-y-auto font-mono text-[11px] tabular-nums">
                <table className="w-full text-left">
                  <tbody className="divide-y divide-white/[0.05]">
                    {qpuJobs.slice(0, 6).map((j) => (
                      <tr key={j.jobId}>
                        <td className="py-1.5 text-white">{j.jobId}</td>
                        <td className="py-1.5 text-[#8E8E98]">{j.backendId}</td>
                        <td className="py-1.5 text-[#D4D4DC]">{j.dialect}</td>
                        <td className="py-1.5 text-right text-[#8E8E98]">{j.shots} shots</td>
                        <td
                          className={`py-1.5 text-right ${
                            j.status === 'completed'
                              ? 'text-emerald-400'
                              : j.status === 'running'
                              ? 'text-[#FF5516]'
                              : 'text-amber-400'
                          }`}
                        >
                          {j.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-2 font-mono text-[11px] text-[#6B6B76]">
                Click Submit {dialect.toUpperCase()} Job above to dispatch to local WebGPU / cloud QPU REST runner.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 3: QEC Threshold Cliff + Live A/B Benchmark Arena */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                QEC Threshold Cliff (p vs. p_th) &amp; T-Factory Scheduler
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Physical error rate vs. surface-code distance d=3,5,7 and 1 µs cycle deadline.
              </p>
            </div>
            <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
              {([3, 5, 7] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setCodeDistance(d)}
                  className={`rounded-md px-2.5 py-1 ${
                    codeDistance === d ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  d={d}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <div className="flex justify-between text-xs">
              <span className="text-[#D4D4DC]">
                Physical Gate Error Rate p (p_th = {(qecMetrics.thresholdPth * 100).toFixed(2)}%)
              </span>
              <span
                className={`font-mono tabular-nums ${
                  qecMetrics.aboveThreshold ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {(physicalErrP * 100).toFixed(2)}% · {qecMetrics.aboveThreshold ? 'Above Threshold Cliff' : 'Below Threshold'}
              </span>
            </div>
            <input
              type="range"
              min={0.002}
              max={0.02}
              step={0.0005}
              value={physicalErrP}
              onChange={(e) => setPhysicalErrP(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#FF5516]"
            />
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5 font-mono text-[11px] tabular-nums">
            {qecMetrics.curves.map((c) => (
              <div
                key={c.distance}
                className={`rounded-lg border p-3 ${
                  c.distance === codeDistance
                    ? 'border-[#FF5516]/60 bg-[#FF5516]/[0.07]'
                    : 'border-white/[0.06] bg-[#101014]'
                }`}
              >
                <div className="text-white">Distance d={c.distance}</div>
                <div className="mt-1 text-[#FF5516]">p_L = {c.logicalErrPl.toExponential(2)}</div>
                <div className="text-[#6B6B76]">{c.physicalQubitsPerLogical} phys/logical</div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-1 divide-y divide-white/[0.06] border-t border-white/[0.06] pt-4 sm:grid-cols-2 sm:divide-x sm:divide-y-0 font-mono text-xs tabular-nums">
            <div className="py-1 sm:pr-4">
              <div className="text-[11px] text-[#8E8E98]">Decoder Latency vs. Cycle Deadline</div>
              <div className="mt-1 text-white">
                Net 1 Speculative: <span className="text-emerald-400">{qecMetrics.speculativeNetLatencyNs} ns</span>
              </div>
              <div className="text-[#8E8E98]">
                Standard MWPM: <span className={qecMetrics.backlogDiverging ? 'text-rose-400' : 'text-white'}>{qecMetrics.standardDecoderLatencyNs} ns</span> / {qecMetrics.cycleDeadlineNs} ns
              </div>
            </div>
            <div className="py-1 sm:pl-4">
              <div className="text-[11px] text-[#8E8E98]">Magic-State T-Factory Pre-Allocator</div>
              <div className="mt-1 text-white">Buffer Ready: {qecMetrics.magicStateBufferPct}%</div>
              <div className="text-emerald-400">
                -{qecMetrics.tGateStallEliminatedPct}% teleportation stalls
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Live A/B Benchmark Arena (Un-Gated vs. WorkBench 500x)
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Side-by-side measurement on active {abBenchmark.regime} coupling workload.
              </p>
            </div>
            <Activity className="h-4 w-4 text-[#FF5516]" />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                  <th className="py-2 font-medium">Metric</th>
                  <th className="py-2 text-right font-medium">Un-Gated Baseline</th>
                  <th className="py-2 text-right font-medium text-[#FF5516]">WorkBench 500x</th>
                  <th className="py-2 text-right font-medium">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                <tr>
                  <td className="py-3 text-[#D4D4DC]">Execution Latency</td>
                  <td className="py-3 text-right text-[#8E8E98]">{abBenchmark.baselineTimeUs} µs</td>
                  <td className="py-3 text-right text-white">{abBenchmark.workbenchTimeUs} µs</td>
                  <td className="py-3 text-right text-emerald-400">{abBenchmark.speedupFactor}× faster</td>
                </tr>
                <tr>
                  <td className="py-3 text-[#D4D4DC]">Host Readback / Tick</td>
                  <td className="py-3 text-right text-[#8E8E98]">{abBenchmark.baselineReadbackBytes} B</td>
                  <td className="py-3 text-right text-white">{abBenchmark.workbenchReadbackBytes} B</td>
                  <td className="py-3 text-right text-emerald-400">-{abBenchmark.readbackReductionPct}%</td>
                </tr>
                <tr>
                  <td className="py-3 text-[#D4D4DC]">Exact / QPU Dispatches</td>
                  <td className="py-3 text-right text-[#8E8E98]">{abBenchmark.baselineQpuCalls}</td>
                  <td className="py-3 text-right text-white">{abBenchmark.workbenchQpuCalls}</td>
                  <td className="py-3 text-right text-emerald-400">-{abBenchmark.qpuSavedPct}%</td>
                </tr>
                <tr>
                  <td className="py-3 text-[#D4D4DC]">Bounded Drift RMSE</td>
                  <td className="py-3 text-right text-[#8E8E98]">{abBenchmark.baselineRmseQ15} Q15</td>
                  <td className="py-3 text-right text-white">{abBenchmark.workbenchRmseQ15} Q15</td>
                  <td className="py-3 text-right text-emerald-400">-{abBenchmark.errorReductionPct}%</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-4 rounded border border-white/[0.06] bg-[#111319] p-3 text-xs text-[#8E8E98]">
            Software eliminates host-device orchestration overhead and redundant evaluations; physical qubit fidelity remains bounded by hardware T1/T2 and p &lt; p_th.
          </div>
        </div>
      </div>

      {blochModalOpen && (
        <Suspense fallback={null}>
          <BlochSphereModal
            open={blochModalOpen}
            onClose={() => setBlochModalOpen(false)}
            qubitStates={solverResult.qubitStates}
            hardwareNodes={topology.nodes}
            selectedQubitId={selectedQubitId}
            onSelectQubit={(id) => setHoveredQubitId(id)}
          />
        </Suspense>
      )}
    </div>
  );
};
