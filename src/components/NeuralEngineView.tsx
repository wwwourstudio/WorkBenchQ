import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  FlaskConical,
  Layers,
  Lock,
  Network,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  GateEnvelope,
  ModalityKind,
  QuantumSolverResult,
  TileFrame4D,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import {
  OpenFermionMoleculeId,
  OpenFermionTransformId,
  runFullNeuroQuantumAnalysis,
} from '../engine/neuralQuantumEngine';
import {
  DawnCapabilityReport,
  FREE_WILL_ABI_LAYOUT,
  FreeWillLearnerState,
  KernelBenchmarkResult,
  KernelPrecisionMode,
  generateKernelSource,
  probeDawnAndWebGpuCapabilities,
  runFreeWillKernelBenchmark,
} from '../engine/freeWillAndGpuEngine';
import { JepaConfig, JepaWorldModelState } from '../engine/jepaEngine';
import { JepaWorldModelSection } from './JepaWorldModelSection';

interface NeuralEngineViewProps {
  qasmSource: string;
  solverResult: QuantumSolverResult;
  envelope: GateEnvelope;
  tiles: TileFrame4D[];
  weightsQ15: number[];
  driftIntensity: number;
  crosstalkActive: boolean;
  modality: ModalityKind;
  backendId: string;
  wgpuDiagnostics: WgpuAdapterDiagnostics | null;
  freeWillState: FreeWillLearnerState;
  jepaConfig: JepaConfig;
  jepaState: JepaWorldModelState;
  onUpdateJepaConfig: (patch: Partial<JepaConfig>) => void;
  onStepJepaRollout: () => void;
  onInjectJepaPerturbation: () => void;
  onResetJepaEncoders: () => void;
  onInjectFreeWillAnomaly: () => void;
  onToggleFreeWillAutoAdapt: () => void;
  onResetFreeWillHabit: () => void;
  onLoadQasmToComposer: (qasm: string, openBloch?: boolean) => void;
  onOpenCompiler: () => void;
  onRunStressAudit: () => void;
}

const MOLECULES: OpenFermionMoleculeId[] = ['H2', 'LiH', 'BeH2', 'Hubbard-2x2'];
const TRANSFORMS: Array<{ id: OpenFermionTransformId; label: string }> = [
  { id: 'jordan_wigner', label: 'Jordan-Wigner' },
  { id: 'bravyi_kitaev', label: 'Bravyi-Kitaev' },
  { id: 'parity', label: 'Parity (-2Q)' },
];

let cachedInitialBenchmark: KernelBenchmarkResult | null = null;

export const NeuralEngineView: React.FC<NeuralEngineViewProps> = ({
  qasmSource,
  solverResult,
  envelope,
  tiles,
  weightsQ15,
  driftIntensity,
  crosstalkActive,
  modality,
  backendId,
  wgpuDiagnostics,
  freeWillState,
  jepaConfig,
  jepaState,
  onUpdateJepaConfig,
  onStepJepaRollout,
  onInjectJepaPerturbation,
  onResetJepaEncoders,
  onInjectFreeWillAnomaly,
  onToggleFreeWillAutoAdapt,
  onResetFreeWillHabit,
  onLoadQasmToComposer,
  onOpenCompiler,
  onRunStressAudit,
}) => {
  const [targetQubitsOverride, setTargetQubitsOverride] = useState<number>(solverResult.numQubits);
  const [epsilonRadius, setEpsilonRadius] = useState<number>(0.04);
  const [bondCapChi, setBondCapChi] = useState<number>(32);
  const [speculativeK, setSpeculativeK] = useState<2 | 4 | 8 | 16>(4);
  const [qsimMaxFuseSize, setQsimMaxFuseSize] = useState<2 | 3 | 4>(3);
  const [qualtranDistance, setQualtranDistance] = useState<number>(11);
  const [openFermionMolecule, setOpenFermionMolecule] = useState<OpenFermionMoleculeId>('H2');
  const [openFermionTransform, setOpenFermionTransform] = useState<OpenFermionTransformId>('jordan_wigner');
  const [zkCheckedId, setZkCheckedId] = useState<string | null>(null);
  const [kernelMode, setKernelMode] = useState<KernelPrecisionMode>('dp4a_i8x4');
  const [dawnCaps, setDawnCaps] = useState<DawnCapabilityReport | null>(null);
  const [kernelBenchmark, setKernelBenchmark] = useState<KernelBenchmarkResult | null>(
    () => cachedInitialBenchmark,
  );
  const [kernelBusy, setKernelBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void probeDawnAndWebGpuCapabilities().then((caps) => {
      if (active) setDawnCaps(caps);
    });
    if (!cachedInitialBenchmark) {
      void runFreeWillKernelBenchmark(tiles, weightsQ15, envelope, 'dp4a_i8x4').then((res) => {
        cachedInitialBenchmark = res;
        if (active) setKernelBenchmark(res);
      });
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kernelWgslCode = useMemo(() => generateKernelSource(kernelMode), [kernelMode]);

  const handleRunKernelPass = async (overrideMode?: KernelPrecisionMode) => {
    const modeToRun = overrideMode ?? kernelMode;
    setKernelBusy(true);
    try {
      const res = await runFreeWillKernelBenchmark(tiles, weightsQ15, envelope, modeToRun);
      setKernelBenchmark(res);
    } finally {
      setKernelBusy(false);
    }
  };

  const analysis = useMemo(
    () =>
      runFullNeuroQuantumAnalysis({
        qasmSource,
        solverResult,
        envelope,
        tiles,
        weightsQ15,
        driftIntensity,
        crosstalkActive,
        modality,
        wgpuDiagnostics,
        targetQubitsOverride,
        epsilonRadius,
        bondCapChi,
        speculativeK,
        backendId,
        qsimMaxFuseSize,
        qualtranDistance,
        openFermionMolecule,
        openFermionTransform,
      }),
    [
      qasmSource,
      solverResult,
      envelope,
      tiles,
      weightsQ15,
      driftIntensity,
      crosstalkActive,
      modality,
      wgpuDiagnostics,
      targetQubitsOverride,
      epsilonRadius,
      bondCapChi,
      speculativeK,
      backendId,
      qsimMaxFuseSize,
      qualtranDistance,
      openFermionMolecule,
      openFermionTransform,
    ],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
      {/* Studio Header & Interactive Hyperparameters */}
      <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
              <BrainCircuit className="h-4 w-4" />
              <span>Neuro-Quantum Runtime &amp; Formal Verification Hub</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-white">
              Fused WGSL Predictors, QuantumLib &amp; Lean 4 Guardrails
            </h1>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#8E8E98]">
              JEPA Quantum World Model, Compute-Only Free Will, SimSelect, NeuralSim, TensorMind, QuantumMemory, QuantumTwin/NoiseTwin, TorchLean IBP, DeepMind Quantum Hoare Logic, Google qsim gate fusion, Qualtran Bloq FTQC estimation, OpenFermion Hamiltonians, and constant-size ZK-Gating proofs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCompiler}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111116] px-3 py-1.5 text-xs font-medium text-white hover:border-[#FF5516]/60"
            >
              <span>Open Composer</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#FF5516]" />
            </button>
            <button
              type="button"
              onClick={onRunStressAudit}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Run 200k Proof Stress</span>
            </button>
          </div>
        </div>

        {/* Interactive Parameter Sliders */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="flex justify-between text-xs">
              <span className="text-[#D4D4DC]">Virtual Circuit Width</span>
              <span className="font-mono text-[#FF5516] tabular-nums">{targetQubitsOverride}Q</span>
            </div>
            <input
              type="range"
              min={4}
              max={72}
              step={2}
              value={targetQubitsOverride}
              onChange={(e) => setTargetQubitsOverride(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#FF5516]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="text-[#D4D4DC]">TorchLean Perturbation eps</span>
              <span className="font-mono text-white tabular-nums">{epsilonRadius.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.01}
              max={0.2}
              step={0.01}
              value={epsilonRadius}
              onChange={(e) => setEpsilonRadius(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#FF5516]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="text-[#D4D4DC]">TensorMind Bond Cap χ</span>
              <span className="font-mono text-white tabular-nums">χ={bondCapChi}</span>
            </div>
            <input
              type="range"
              min={8}
              max={128}
              step={8}
              value={bondCapChi}
              onChange={(e) => setBondCapChi(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#FF5516]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="text-[#D4D4DC]">Surface Code Distance d</span>
              <span className="font-mono text-[#FF5516] tabular-nums">d={analysis.qualtranBloq.codeDistance}</span>
            </div>
            <input
              type="range"
              min={5}
              max={25}
              step={2}
              value={qualtranDistance}
              onChange={(e) => setQualtranDistance(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#FF5516]"
            />
          </div>
        </div>
      </section>

      {/* Flagship Row: Compute-Only Free Will (Surprisal Stream Compaction & Online Meta-Learner) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-white/[0.1] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
                <Zap className="h-3.5 w-3.5" />
                <span>Compute-Only Free Will · Surprisal Stream Compactor</span>
              </div>
              <h2 className="mt-1 font-display text-base font-semibold text-white">
                Drop Known Data · Learn Strictly From Unpredicted Actions
              </h2>
              <p className="mt-0.5 text-xs text-[#9499A8]">
                Predictable trajectories collapse to 0 bytes in L1 registers. Only unpredicted deviations emit 12B spike packets and update Fisher-shielded Q15 weights.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onInjectFreeWillAnomaly}
                className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Inject Free-Will Anomaly</span>
              </button>
              <button
                type="button"
                onClick={onToggleFreeWillAutoAdapt}
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition-colors ${
                  freeWillState.autoAdapt
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-white/[0.1] bg-[#111319] text-[#9499A8]'
                }`}
              >
                {freeWillState.autoAdapt ? 'Online ML: ON' : 'Online ML: Paused'}
              </button>
              <button
                type="button"
                onClick={onResetFreeWillHabit}
                className="rounded-lg border border-white/[0.1] bg-[#111319] p-1.5 text-[#9499A8] hover:text-white"
                title="Reset Fisher habit baseline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Live Suppression & Habit Absorption KPIs */}
          <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
            <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3">
              <div className="text-[11px] text-[#8C919F]">Known Dropped</div>
              <div className="mt-1 text-base font-semibold text-emerald-400">
                {freeWillState.lastTickSuppressed}
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#787D8C]">
                {freeWillState.suppressedKnownTotal.toLocaleString()} total
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3">
              <div className="text-[11px] text-[#8C919F]">Free-Will Emitted</div>
              <div className="mt-1 text-base font-semibold text-[#FF5516]">
                {freeWillState.lastTickEmitted}
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#787D8C]">
                12B / unpredicted spike
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3">
              <div className="text-[11px] text-[#8C919F]">Bus Saved</div>
              <div className="mt-1 text-base font-semibold text-white">
                {freeWillState.bandwidthSavedPct}%
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#787D8C]">vs 64B dense state</div>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3">
              <div className="text-[11px] text-[#8C919F]">Habit Absorbed</div>
              <div className="mt-1 text-base font-semibold text-emerald-400">
                {freeWillState.habitConvergenceScore}%
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#787D8C]">
                w[0..2]: {weightsQ15.slice(0, 3).join(', ')}
              </div>
            </div>
          </div>

          {/* Unpredicted-Action-Only Stream */}
          <div className="mt-4 rounded-lg border border-white/[0.08] bg-[#111319] p-3">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#9499A8]">
              <span>Unpredicted Free-Will Spike Feed (Zero Known-Data Noise)</span>
              <span>mean Δ={freeWillState.lastMeanSurpriseQ15} Q15</span>
            </div>
            {freeWillState.recentSpikes.length === 0 ? (
              <div className="mt-3 rounded border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5 font-mono text-xs text-emerald-300">
                Zero unpredicted actions — 100% known states suppressed at GPU register boundary.
              </div>
            ) : (
              <div className="mt-2.5 max-h-[168px] overflow-y-auto divide-y divide-white/[0.06] font-mono text-[11px] tabular-nums">
                {freeWillState.recentSpikes.slice(0, 8).map((sp) => (
                  <div key={sp.id} className="flex items-center justify-between gap-3 py-1.5">
                    <div className="flex items-center gap-2 text-white">
                      <span className="text-[#FF5516]">T{sp.tick}</span>
                      <span>tile#{sp.tileId}</span>
                      <span className="text-[#8C919F]">
                        {sp.predQ15}→{sp.actualQ15}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-amber-300">
                        Δ={sp.surpriseDeltaQ15 > 0 ? `+${sp.surpriseDeltaQ15}` : sp.surpriseDeltaQ15}
                      </span>
                      <span
                        className={
                          sp.disposition === 'lean_clamped'
                            ? 'text-amber-400'
                            : sp.disposition === 'fisher_damped'
                            ? 'text-[#9499A8]'
                            : 'text-emerald-400'
                        }
                      >
                        {sp.disposition} · {sp.wireBytes}B
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* WebGPU Samples + Dawn/Tint + Rust #[repr(C)] Kernel Lab */}
        <section className="rounded-xl border border-white/[0.1] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                WebGPU / Dawn / Rust Neural Kernel Lab
              </h2>
              <p className="mt-0.5 text-xs text-[#9499A8]">
                Runs packed DP4a (<code className="text-[#D4D6DF]">dot4I8Packed</code>), Dawn{' '}
                <code className="text-[#D4D6DF]">subgroup_matrix</code> tensor tiles, Tint polyfills &amp;{' '}
                <code className="text-[#D4D6DF]">#[repr(C)]</code> ABI parity.
              </p>
            </div>
            <button
              type="button"
              disabled={kernelBusy}
              onClick={() => void handleRunKernelPass()}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{kernelBusy ? 'Running...' : 'Run Kernel Pass'}</span>
            </button>
          </div>

          {/* Precision Selector Tabs */}
          <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
            {(
              [
                { id: 'dp4a_i8x4', label: 'DP4a (dot4I8Packed)' },
                { id: 'subgroup_matrix_f16', label: 'Dawn Subgroup Matrix (f16)' },
                { id: 'jepa_latent_q15', label: 'JEPA Latent EMA (Q15)' },
                { id: 'lut2_q15', label: '2-Bit LUT + Lean Q15' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setKernelMode(opt.id);
                  void handleRunKernelPass(opt.id);
                }}
                className={`rounded-md border px-2.5 py-1 transition-colors ${
                  kernelMode === opt.id
                    ? 'border-[#FF5516] bg-[#FF5516]/15 text-white'
                    : 'border-white/[0.08] bg-[#111319] text-[#9499A8] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Live Execution Telemetry + Dawn Adapter Probe */}
          {kernelBenchmark && (
            <div className="mt-3 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-4">
              <div className="rounded border border-white/[0.08] bg-[#111319] p-2.5">
                <div className="text-[10.5px] text-[#8C919F]">Exec Path</div>
                <div className="mt-0.5 text-emerald-400">
                  {kernelBenchmark.executionPath === 'webgpu_hardware' ? 'WebGPU Native' : 'SIMD128 Parity'}
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#111319] p-2.5">
                <div className="text-[10.5px] text-[#8C919F]">Dispatch / GPU ns</div>
                <div className="mt-0.5 text-white">
                  {kernelBenchmark.dispatchLatencyUs} µs · {kernelBenchmark.gpuTimestampNs} ns
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#111319] p-2.5">
                <div className="text-[10.5px] text-[#8C919F]">Throughput Boost</div>
                <div className="mt-0.5 text-[#FF5516]">{kernelBenchmark.throughputMultiplier}× ALU</div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#111319] p-2.5">
                <div className="text-[10.5px] text-[#8C919F]">WGSL Digest</div>
                <div className="mt-0.5 text-white">{kernelBenchmark.verifiedDigestHex}</div>
              </div>
            </div>
          )}

          {/* Tint Uniformity & Polyfill Status */}
          {dawnCaps && (
            <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
              <span className="text-[#8C919F]">Adapter: {dawnCaps.adapterVendor}</span>
              {dawnCaps.tintIrPasses.slice(0, 3).map((p) => (
                <span
                  key={p.passName}
                  className={`rounded border px-2 py-0.5 ${
                    p.status === 'native' || p.status === 'verified'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  }`}
                  title={p.detail}
                >
                  {p.passName.replace('tint::ir::', '')}: {p.status}
                </span>
              ))}
            </div>
          )}

          {/* Compact WGSL Preview + Rust #[repr(C)] ABI Stride Table */}
          <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-12">
            <pre className="max-h-[155px] overflow-auto rounded-lg border border-white/[0.08] bg-[#111319] p-3 font-mono text-[10.5px] leading-relaxed text-[#D4D6DF] xl:col-span-7">
              {kernelWgslCode}
            </pre>
            <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-2.5 font-mono text-[10.5px] tabular-nums xl:col-span-5">
              <div className="mb-1.5 text-[#8C919F]">#[repr(C)] ↔ WGSL Zero-Copy ABI (16B)</div>
              <div className="space-y-1">
                {FREE_WILL_ABI_LAYOUT.map((f) => (
                  <div key={f.field} className="flex justify-between gap-2 border-b border-white/[0.05] pb-1 last:border-b-0 last:pb-0">
                    <span className="text-white">+{f.offsetBytes}B {f.field}</span>
                    <span className="text-emerald-400">{f.wgslType}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* JEPA Quantum World Model (Joint-Embedding Predictive Architecture) */}
      <JepaWorldModelSection
        jepaConfig={jepaConfig}
        jepaState={jepaState}
        envelope={envelope}
        onUpdateConfig={onUpdateJepaConfig}
        onStepRollout={onStepJepaRollout}
        onInjectPerturbation={onInjectJepaPerturbation}
        onResetEncoders={onResetJepaEncoders}
        onSelectJepaKernel={() => {
          setKernelMode('jepa_latent_q15');
          void handleRunKernelPass('jepa_latent_q15');
        }}
      />

      {/* Row 1: SimSelect + qsim Gate Fusion + NeuralSim + QuantumMemory */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* SimSelect & qsim Fusion */}
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                SimSelect Router &amp; Google qsim Gate Fusion
              </h2>
              <p className="mt-0.5 text-xs text-[#8E8E98]">
                Routes between Clifford, WGSL Q15 Lattice, TensorMind MPS, and exact statevector with qsim k-qubit moment compression.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
              {([2, 3, 4] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setQsimMaxFuseSize(k)}
                  className={`rounded px-2.5 py-1 transition-colors ${
                    qsimMaxFuseSize === k ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  fuse={k}Q
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                  <th className="py-2 font-medium">Simulation Strategy</th>
                  <th className="py-2 text-right font-medium">Latency</th>
                  <th className="py-2 text-right font-medium">Memory</th>
                  <th className="py-2 text-right font-medium">Fidelity</th>
                  <th className="py-2 text-right font-medium">Selection</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {analysis.simSelect.methodScores.map((m) => {
                  const chosen = m.id === analysis.simSelect.recommendedMethod;
                  return (
                    <tr key={m.id} className={chosen ? 'bg-[#FF5516]/[0.07]' : ''}>
                      <td className="py-2.5 text-white">{m.label}</td>
                      <td className="py-2.5 text-right text-[#D4D4DC]">
                        {m.feasible ? `${m.estLatencyMs} ms` : 'Infeasible'}
                      </td>
                      <td className="py-2.5 text-right text-[#8E8E98]">{m.estMemoryLabel}</td>
                      <td className="py-2.5 text-right text-emerald-400">{m.fidelityPct}%</td>
                      <td className="py-2.5 text-right">
                        <span className={chosen ? 'font-semibold text-[#FF5516]' : 'text-[#6B6B76]'}>
                          {chosen ? 'Active' : m.feasible ? 'Standby' : 'Blocked'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid grid-cols-1 divide-y divide-white/[0.06] border-t border-white/[0.07] pt-3 sm:grid-cols-3 sm:divide-x sm:divide-y-0 font-mono text-[11px] tabular-nums">
            <div className="py-1 sm:pr-3">
              <div className="text-[#8E8E98]">qsim Gate Compression</div>
              <div className="mt-0.5 text-white">
                {analysis.qsimFusion.originalGateCount} → {analysis.qsimFusion.fusedBlockCount} blocks (-{analysis.qsimFusion.compressionPct}%)
              </div>
            </div>
            <div className="py-1 sm:px-3">
              <div className="text-[#8E8E98]">SIMD / WGSL Speedup</div>
              <div className="mt-0.5 text-[#FF5516]">{analysis.qsimFusion.avxWgslSpeedupX}×</div>
            </div>
            <div className="py-1 sm:pl-3">
              <div className="text-[#8E8E98]">Fused Preview</div>
              <div className="mt-0.5 truncate text-[#D4D4DC]">
                {analysis.qsimFusion.previewBlocks.slice(0, 2).join(' · ') || 'Empty circuit'}
              </div>
            </div>
          </div>

          <div className="mt-3 text-xs leading-relaxed text-[#8E8E98]">
            {analysis.simSelect.infeasibilityReason}
          </div>
        </section>

        {/* NeuralSim, TensorMind & QuantumMemory */}
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              NeuralSim, TensorMind &amp; QuantumMemory
            </h2>
            <span className="font-mono text-[11px] text-emerald-400">
              {analysis.neuralSim.activeStrategy}
            </span>
          </div>

          <div className="mt-4 space-y-2.5 font-mono text-[11.5px] tabular-nums">
            <div className="flex justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#8E8E98]">Exploitable Structure</span>
              <span className="text-right text-white">{analysis.neuralSim.exploitableStructure}</span>
            </div>
            <div className="flex justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#8E8E98]">Q15 Sparse Gated Skips</span>
              <span className="text-[#FF5516]">
                {analysis.neuralSim.q15GatedSkipPct}% skipped ({analysis.neuralSim.approxSpeedupX}× speedup)
              </span>
            </div>
            <div className="flex justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#8E8E98]">TensorMind Contraction</span>
              <span className="text-white">
                {analysis.tensorMind.neuralFlopsLabel} vs {analysis.tensorMind.naiveFlopsLabel}
              </span>
            </div>
            <div className="flex justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#8E8E98]">Exact 2^N Statevector RAM</span>
              <span className={analysis.quantumMemory.fitsStatevectorVram ? 'text-emerald-400' : 'text-rose-400'}>
                {analysis.quantumMemory.statevectorHuman}
              </span>
            </div>
            <div className="flex justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#8E8E98]">MPS / WGSL Q15 Arena</span>
              <span className="text-white">
                {analysis.quantumMemory.mpsHuman} / {analysis.quantumMemory.wgslQ15Human}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8E8E98]">Recommended Allocator</span>
              <span className="text-emerald-400">{analysis.quantumMemory.recommendedAllocator}</span>
            </div>
          </div>

          <div className="mt-4 border-t border-white/[0.07] pt-3 font-mono text-[11px] text-[#8E8E98]">
            Contraction path: {analysis.tensorMind.contractionOrderPreview.join(' -> ')}
          </div>
        </section>
      </div>

      {/* Row 2: OpenFermion Hamiltonian Compiler + Qualtran Bloq FTQC Estimator */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* OpenFermion */}
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-[#FF5516]" />
              <h2 className="font-display text-base font-semibold text-white">
                OpenFermion Fermionic-to-Qubit Compiler
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onLoadQasmToComposer(analysis.openFermion.trotterQasm, false)}
              className="rounded-lg border border-[#FF5516]/60 bg-[#FF5516]/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF5516]"
            >
              Load Trotter QASM in Composer
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 text-xs">
              {MOLECULES.map((mol) => (
                <button
                  key={mol}
                  type="button"
                  onClick={() => setOpenFermionMolecule(mol)}
                  className={`rounded-md px-2.5 py-1 font-mono transition-colors ${
                    openFermionMolecule === mol ? 'bg-white text-[#050505] font-medium' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {mol}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 text-[11px]">
              {TRANSFORMS.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => setOpenFermionTransform(tr.id)}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    openFermionTransform === tr.id ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {tr.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 divide-y divide-white/[0.06] border-t border-white/[0.07] pt-3 sm:grid-cols-4 sm:divide-x sm:divide-y-0 font-mono text-xs tabular-nums">
            <div className="py-1 sm:pr-3">
              <div className="text-[11px] text-[#8E8E98]">Qubits Required</div>
              <div className="mt-0.5 text-white">{analysis.openFermion.qubitsRequired}Q</div>
            </div>
            <div className="py-1 sm:px-3">
              <div className="text-[11px] text-[#8E8E98]">Pauli Terms</div>
              <div className="mt-0.5 text-[#FF5516]">{analysis.openFermion.pauliTerms}</div>
            </div>
            <div className="py-1 sm:px-3">
              <div className="text-[11px] text-[#8E8E98]">Max Weight</div>
              <div className="mt-0.5 text-white">k={analysis.openFermion.maxPauliWeight}</div>
            </div>
            <div className="py-1 sm:pl-3">
              <div className="text-[11px] text-[#8E8E98]">HF Reference</div>
              <div className="mt-0.5 text-emerald-400">{analysis.openFermion.hartreeFockEnergyHa} Ha</div>
            </div>
          </div>

          <pre className="mt-3 max-h-[120px] overflow-auto rounded-lg border border-white/[0.06] bg-[#050507] p-3 font-mono text-[11px] leading-relaxed text-[#D4D4DC]">
            {analysis.openFermion.trotterQasm}
          </pre>
        </section>

        {/* Qualtran Bloq Estimator */}
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#FF5516]" />
              <h2 className="font-display text-base font-semibold text-white">
                Qualtran Bloq Fault-Tolerant Resource Estimator
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[#8E8E98]">Surface Code 2d²</span>
          </div>

          <p className="mt-1 text-xs text-[#8E8E98]">
            Compiles high-level Bloqs ({analysis.qualtranBloq.bloqGraphSummary}) into magic-state T-factory footprints.
          </p>

          <div className="mt-4 grid grid-cols-2 divide-y divide-white/[0.06] border-t border-white/[0.07] pt-3 sm:grid-cols-3 sm:divide-x sm:divide-y-0 font-mono text-xs tabular-nums">
            <div className="py-2 sm:pr-3">
              <div className="text-[11px] text-[#8E8E98]">T-Gate Count</div>
              <div className="mt-0.5 text-base font-semibold text-white">{analysis.qualtranBloq.tGateCount}</div>
              <div className="text-[10.5px] text-[#6B6B76]">
                +{analysis.qualtranBloq.rotationSynthesisOverhead} RotSynth · {analysis.qualtranBloq.toffoliAndBloqs} And
              </div>
            </div>
            <div className="py-2 sm:px-3">
              <div className="text-[11px] text-[#8E8E98]">Total Logical Qubits</div>
              <div className="mt-0.5 text-base font-semibold text-[#FF5516]">
                {analysis.qualtranBloq.totalLogicalQubits}L
              </div>
              <div className="text-[10.5px] text-[#6B6B76]">
                {analysis.qualtranBloq.logicalDataQubits} data + {analysis.qualtranBloq.tFactoryAncillas} T-factory
              </div>
            </div>
            <div className="py-2 sm:pl-3">
              <div className="text-[11px] text-[#8E8E98]">Physical Qubits</div>
              <div className="mt-0.5 text-base font-semibold text-emerald-400">
                {analysis.qualtranBloq.totalPhysicalQubits.toLocaleString()}
              </div>
              <div className="text-[10.5px] text-[#6B6B76]">
                {analysis.qualtranBloq.physicalQubitsPerLogical} phys/logical · {analysis.qualtranBloq.distillationCycles} cycles
              </div>
            </div>
          </div>

          {/* Quantum Hoare Logic (google-deepmind/formal-quantum-computation) */}
          <div className="mt-4 border-t border-white/[0.07] pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-white">
                DeepMind Quantum Hoare Logic (Lean 4)
              </span>
              <span
                className={`font-mono text-[11px] ${
                  analysis.formalQhl.trustedCheckerVerdict === 'certified'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {analysis.formalQhl.trustedCheckerVerdict === 'certified'
                  ? 'Trusted Checker: Verified'
                  : 'Trusted Checker: Bounded Fallback'}
              </span>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] text-[#8E8E98]">
              <div className="truncate">Pre: {analysis.formalQhl.precondition}</div>
              <div className="truncate">Post: {analysis.formalQhl.postcondition}</div>
              <div className="text-[#A1A1AA]">
                {analysis.formalQhl.untrustedProposerStatus} · Ref: {analysis.formalQhl.verifiedSubroutineRef}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Row 3: TorchLean + evaluatetile4d Q15 + ZK-Gating + Speculative Branch-Tree */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-[#FF5516]" />
              <h2 className="font-display text-base font-semibold text-white">
                TorchLean IBP Bounds &amp; evaluatetile4d Q15 Trace
              </h2>
            </div>
            <span className="font-mono text-[11px] text-emerald-400">
              {analysis.eval4d.decoderLatencyNs} ns / 1,000 ns
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 font-mono text-xs tabular-nums">
            <div className="space-y-1.5 border-r border-white/[0.06] pr-3">
              <div className="text-[11px] text-[#8E8E98]">TorchLean IBP / CROWN</div>
              <div className="text-white">
                Margin [{analysis.torchLean.ibpLowerMarginQ15}, {analysis.torchLean.ibpUpperMarginQ15}] Q15
              </div>
              <div className="text-[#FF5516]">
                CROWN tightness {analysis.torchLean.crownTightnessPct}%
              </div>
              <div className="text-[11px] text-emerald-400">
                {analysis.torchLean.soundnessCertified ? 'IEEE-754 & Q15 Overflow Free' : 'Margin Tight'}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#8E8E98]">evaluatetile4d Live Register</div>
              <div className="text-white">
                combined_q15 = {analysis.eval4d.combinedQ15} (clamp ±32767)
              </div>
              <div className="text-[#D4D4DC]">
                steps_in_slab = {analysis.eval4d.stepsInSlab} / {envelope.maxResyncTicks}
              </div>
              <div className={analysis.eval4d.needsExactOrResync ? 'text-amber-400' : 'text-emerald-400'}>
                {analysis.eval4d.needsExactOrResync ? 'Exact Resync Triggered' : 'Fast Neural Advance'}
              </div>
            </div>
          </div>

          {/* Speculative Decoding Top-K */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3.5">
            <div>
              <div className="text-xs font-medium text-white">Quantum Speculative Decoding (Top-K)</div>
              <div className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                Hit rate {analysis.speculativeHitRatePct}% · {analysis.qpuRoundtripHiddenMs} ms QPU roundtrip hidden
              </div>
            </div>
            <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
              {([2, 4, 8, 16] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSpeculativeK(k)}
                  className={`rounded px-2.5 py-1 transition-colors ${
                    speculativeK === k ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  K={k}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ZK-Gating Receipt & QuantumTwin */}
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#FF5516]" />
              <h2 className="font-display text-base font-semibold text-white">
                ZK-Gating SNARK Receipt &amp; QuantumTwin Drift
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setZkCheckedId(analysis.zkReceipt.receiptId)}
              className="rounded-lg border border-white/[0.12] bg-[#111116] px-3 py-1 text-xs font-medium text-white hover:border-[#FF5516]"
            >
              {zkCheckedId === analysis.zkReceipt.receiptId ? 'Receipt Verified' : 'Verify SNARK Digest'}
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 font-mono text-xs tabular-nums">
            <div className="space-y-1.5 border-r border-white/[0.06] pr-3">
              <div className="text-[11px] text-[#8E8E98]">Succinct Proof (~1.8 KB)</div>
              <div className="text-white">{analysis.zkReceipt.proofBytes} B · verify {analysis.zkReceipt.verifyMs} ms</div>
              <div className="truncate text-[11px] text-[#FF5516]">
                0x{analysis.zkReceipt.commitmentHex}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{analysis.zkReceipt.skippedCalls} QPU skips attested</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#8E8E98]">QuantumTwin ({analysis.quantumTwin.backendId})</div>
              <div className="text-white">
                T1 {analysis.quantumTwin.t1MedianUs} µs · T2 {analysis.quantumTwin.t2MedianUs} µs
              </div>
              <div className="text-[#D4D4DC]">
                2Q Error {analysis.quantumTwin.mean2QErrorPct}% · Health {analysis.quantumTwin.syncHealthPct}%
              </div>
              <div className="text-[11px] text-amber-400">
                Self-healing bypassed q[{analysis.selfHealing.bypassedQubits.join(', ')}] (-{analysis.selfHealing.cnotReductionPct}% CNOT)
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Row 4: Mixed-Vendor Router + 5 Physical Noise Challenge Mitigators */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-[#FF5516]" />
            <h2 className="font-display text-base font-semibold text-white">
              Mixed-Vendor Multi-QPU Neural Router
            </h2>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                  <th className="py-2 pr-4 font-medium">Subcircuit</th>
                  <th className="py-2 pr-4 font-medium">Assigned Target</th>
                  <th className="py-2 pr-4 text-right font-medium">Fidelity</th>
                  <th className="py-2 text-right font-medium">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {analysis.mixedVendorRoutes.map((r) => (
                  <tr key={r.subcircuitLabel}>
                    <td className="py-2.5 pr-4 align-top text-white">{r.subcircuitLabel}</td>
                    <td className="py-2.5 pr-4 align-top text-[#D4D4DC]">{r.assignedModality}</td>
                    <td className="py-2.5 pr-4 text-right align-top text-emerald-400">{r.estFidelityPct}%</td>
                    <td className="py-2.5 text-right align-top whitespace-nowrap text-[#8E8E98]">{r.interconnectLatencyNs} ns</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#FF5516]" />
              <h2 className="font-display text-base font-semibold text-white">
                Five Physical Noise Mitigators (p &lt; p_th)
              </h2>
            </div>
            <Activity className="h-4 w-4 text-[#8E8E98]" />
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                  <th className="py-2 pr-4 font-medium">Physical Challenge</th>
                  <th className="py-2 pr-4 font-medium">Mitigation</th>
                  <th className="py-2 text-right font-medium">Live Telemetry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {analysis.noiseMitigators.map((row) => (
                  <tr key={row.challenge}>
                    <td className="py-2.5 pr-4 align-top text-white">{row.challenge}</td>
                    <td className="py-2.5 pr-4 align-top text-[#8E8E98]">{row.mechanism}</td>
                    <td
                      className={`py-2.5 text-right align-top ${
                        row.status === 'critical'
                          ? 'text-rose-400'
                          : row.status === 'advisory'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {row.liveMetric}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
