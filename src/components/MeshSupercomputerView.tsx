import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Code2,
  Copy,
  Flame,
  Globe,
  Layers,
  Network,
  Plus,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  ConnectedQpuNode,
  GateEnvelope,
  MeshBitFlipMode,
  MeshDecoderMode,
  PauliBasis,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumSolverResult,
  UserProfileDoc,
} from '../types/workbench';
import {
  JEPA_AXIS_LABELS,
  MeshSupercomputerState,
  WGSL_MESH_SUPERQPU_JEPA_KERNEL,
} from '../engine/meshSupercomputerEngine';
import { MeshNeuralTopologyCanvas } from './MeshNeuralTopologyCanvas';

interface MeshSupercomputerViewProps {
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  fleetNodes: ConnectedQpuNode[];
  meshOps: QuantumMeshOpDoc[];
  superState: MeshSupercomputerState;
  envelope: GateEnvelope;
  solverResult: QuantumSolverResult;
  onChangeBitFlipMode: (mode: MeshBitFlipMode) => void;
  onChangePauliBasis: (pauli: PauliBasis) => void;
  onChangeDecoderMode: (mode: MeshDecoderMode) => void;
  onStepDecodeNow: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onSyncAllOnline: () => Promise<void>;
  onTriggerBitFlip: (nodeId: string, opts?: { qubitIndex?: number; burstCount?: number }) => Promise<void>;
  onFlipAllLogicalX: () => Promise<void>;
  onOpenQpuWizard: () => void;
  onOpenMeshSync: () => void;
  onOpenCompiler: () => void;
}

type InspectorTab = 'lattice' | 'decoder' | 'stream';

export const MeshSupercomputerView: React.FC<MeshSupercomputerViewProps> = ({
  activeMesh,
  fleetNodes,
  meshOps,
  superState,
  envelope,
  solverResult,
  onChangeBitFlipMode,
  onChangePauliBasis,
  onChangeDecoderMode,
  onStepDecodeNow,
  onSelectNode,
  onSyncAllOnline,
  onTriggerBitFlip,
  onFlipAllLogicalX,
  onOpenQpuWizard,
  onOpenMeshSync,
  onOpenCompiler,
}) => {
  const [syncBusy, setSyncBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showWgsl, setShowWgsl] = useState(false);
  const [chainOverlay, setChainOverlay] = useState<'both' | 'mwpm' | 'jepa'>('both');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('lattice');

  const selectedPatch = useMemo(
    () =>
      superState.patches.find((p) => p.nodeId === superState.selectedNodeId) ??
      superState.patches[0] ??
      null,
    [superState.patches, superState.selectedNodeId],
  );

  const selectedFleetNode = useMemo(
    () => (selectedPatch ? fleetNodes.find((n) => n.id === selectedPatch.nodeId) ?? null : null),
    [fleetNodes, selectedPatch],
  );

  const handleSyncAll = async () => {
    setSyncBusy(true);
    try {
      await onSyncAllOnline();
    } finally {
      setSyncBusy(false);
    }
  };

  const handleCopyJoin = () => {
    if (!activeMesh) return;
    const text = `Mesh ID: ${activeMesh.id} | Join Code: ${activeMesh.joinCode}`;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
    });
  };

  const chartPaths = useMemo(() => {
    const pts = superState.history;
    if (pts.length < 2) return null;
    const w = 360;
    const h = 104;
    const maxVal = Math.max(
      1,
      ...pts.map((p) => Math.max(p.physicalErrorPct, p.mwpmLogicalErrorPct, p.jepaLogicalErrorPct)),
    );
    const toPath = (pick: (p: (typeof pts)[number]) => number) =>
      pts
        .map((p, i) => {
          const x = (i / Math.max(1, pts.length - 1)) * (w - 8) + 4;
          const norm = Math.min(1, Math.max(0, pick(p) / maxVal));
          const y = h - 8 - norm * (h - 18);
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    return {
      w,
      h,
      jepa: toPath((p) => p.jepaLogicalErrorPct),
      mwpm: toPath((p) => p.mwpmLogicalErrorPct),
      phys: toPath((p) => p.physicalErrorPct),
    };
  }, [superState.history]);

  const bitFlipMode = superState.bitFlipMode;
  const hasAnyFaults = superState.anySyndromeDecoding || superState.anyThresholdBreached;

  return (
    <div className="mx-auto grid max-w-[1560px] grid-cols-1 gap-4 px-4 py-4 sm:px-6">
      {/* ROW 1: Unified Command Header + 5-Cell Hairline Telemetry Grid */}
      <header className="grid grid-cols-1 gap-3">
        <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#FF5516]/35 bg-[#FF5516]/12 text-[#FF5516]">
              <Network className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-white whitespace-nowrap">
                  Mesh Supercomputer
                </h1>
                {activeMesh && (
                  <button
                    type="button"
                    onClick={handleCopyJoin}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                  >
                    <span>{activeMesh.name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeMesh.joinCode}</span>
                    {copiedCode ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3 opacity-75" />
                    )}
                  </button>
                )}
              </div>
              <p className="truncate font-mono text-[11px] text-[#8C919F]">
                Unified JEPA Neural Net · Distributed Surface Code · Hash #{superState.windowHash.slice(0, 8)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-start md:justify-end">
            {hasAnyFaults && (
              <button
                type="button"
                onClick={() => void handleSyncAll()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                QEC Heal
              </button>
            )}
            <button
              type="button"
              onClick={onOpenQpuWizard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#16181F] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.08] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 text-cyan-400" />
              Link QPU
            </button>
            <button
              type="button"
              onClick={onOpenMeshSync}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#16181F] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.08] whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5 text-[#FF5516]" />
              {activeMesh ? 'Mesh Room' : 'Cloud Mesh'}
            </button>
            <button
              type="button"
              onClick={() => void handleSyncAll()}
              disabled={syncBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#e5490e] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
              {fleetNodes.length === 0 ? 'Bootstrap Online QPUs' : 'Sync All Online'}
            </button>
          </div>
        </div>

        {/* 5-Cell Hairline Telemetry Strip (Always Visible, Zero Overlap) */}
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3 lg:grid-cols-5">
          <div className="bg-[#151820] px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C919F]">
              Online QPUs
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-white">
              {superState.syncedNodeCount}
              <span className="text-[#8C919F]">/{superState.totalNodesCount}</span>
            </div>
          </div>
          <div className="bg-[#151820] px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C919F]">
              Mapped Register
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-cyan-300">
              {superState.totalPhysicalQubits} → {superState.logicalRegister.length}Q_L
            </div>
          </div>
          <div className="bg-[#151820] px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C919F]">
              Composite Distance
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-white">
              d={superState.compositeDistance}
            </div>
          </div>
          <div className="bg-[#151820] px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C919F]">
              {superState.decoderMode === 'mwpm' ? 'MWPM Logical p_L' : 'JEPA Logical p_L'}
            </div>
            <div
              className={`mt-0.5 font-mono tabular-nums text-sm font-semibold ${
                superState.anyThresholdBreached ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {superState.decoderMode === 'mwpm'
                ? superState.mwpmLogicalErrPct
                : superState.jepaLogicalErrPct}
              %
            </div>
          </div>
          <div className="col-span-2 bg-[#151820] px-3.5 py-2.5 sm:col-span-1">
            <div className="flex items-center justify-between gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8C919F]">
              <span>
                {superState.gpuTelemetry.executionPath === 'webgpu_hardware'
                  ? 'WebGPU JEPA'
                  : 'Q15 JEPA'}
              </span>
              <span
                className={
                  superState.gpuTelemetry.shaderCacheStatus === 'cached'
                    ? 'text-emerald-400'
                    : superState.gpuTelemetry.shaderCacheStatus === 'warming'
                      ? 'text-amber-300'
                      : 'text-[#8C919F]'
                }
              >
                {superState.gpuTelemetry.shaderCacheStatus === 'cached'
                  ? 'CACHED'
                  : superState.gpuTelemetry.shaderCacheStatus === 'warming'
                    ? 'WARMING'
                    : superState.gpuTelemetry.shaderCacheStatus === 'cpu_fallback'
                      ? 'CPU'
                      : 'COLD'}
              </span>
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-[#FF875A]">
              {superState.gpuTelemetry.dispatchLatencyUs} µs
            </div>
          </div>
        </div>
      </header>

      {/* ROW 2: Primary Split CSS Grid (3D WebGL Neural Stage + Unified QEC Inspector Rail) */}
      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(390px,1fr)]">
        {/* 3D WebGL Constellation (Dedicated Non-Overlapping Grid Frame) */}
        <MeshNeuralTopologyCanvas
          superState={superState}
          selectedNodeId={superState.selectedNodeId}
          onSelectNode={onSelectNode}
          onSyncAllOnline={() => void handleSyncAll()}
          onOpenQpuWizard={onOpenQpuWizard}
        />

        {/* Right QEC & Bit-Flip Inspector Console */}
        <aside className="grid grid-rows-[auto_1fr] overflow-hidden rounded-xl border border-white/[0.08] bg-[#151820]">
          {/* Section A: Target Control & Bit-Flip Dispatch */}
          <div className="grid grid-cols-1 gap-3 border-b border-white/[0.07] p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">
                  {selectedPatch ? selectedPatch.backendId : 'No Node Selected'}
                </div>
                {selectedPatch && (
                  <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#8C919F]">
                    {selectedPatch.providerName} · [[{selectedPatch.dataQubitCount},1,{selectedPatch.distance}]]
                    {selectedFleetNode ? ` · T1 ${selectedFleetNode.t1Us}µs` : ''}
                  </p>
                )}
              </div>
              {selectedPatch && (
                <span
                  className={`font-mono text-xs font-semibold whitespace-nowrap ${
                    selectedPatch.thresholdBreached
                      ? 'text-rose-400'
                      : selectedPatch.violatedCount > 0
                        ? 'text-amber-300'
                        : selectedPatch.logicalParity === 1
                          ? 'text-[#FF875A]'
                          : 'text-emerald-400'
                  }`}
                >
                  {selectedPatch.thresholdBreached
                    ? '✖ BREACH'
                    : selectedPatch.violatedCount > 0
                      ? `▲ ${selectedPatch.violatedCount} SYN`
                      : `● |${selectedPatch.logicalParity}⟩_L`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <div className="grid grid-cols-2 rounded-lg border border-white/10 bg-[#101217] p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeBitFlipMode('fault_injection')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    bitFlipMode === 'fault_injection'
                      ? 'bg-amber-600/90 text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Fault Inject
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBitFlipMode('logical_x_flip')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    bitFlipMode === 'logical_x_flip'
                      ? 'bg-[#FF5516] text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Logical X_L
                </button>
              </div>

              {bitFlipMode === 'fault_injection' && (
                <div className="grid grid-cols-3 rounded-lg border border-white/10 bg-[#101217] p-0.5 font-mono text-[11px]">
                  {(['X', 'Z', 'Y'] as PauliBasis[]).map((basis) => (
                    <button
                      key={basis}
                      type="button"
                      onClick={() => onChangePauliBasis(basis)}
                      className={`rounded px-2.5 py-0.5 font-semibold transition-colors ${
                        superState.pauliBasis === basis
                          ? basis === 'X'
                            ? 'bg-rose-500/85 text-white'
                            : basis === 'Z'
                              ? 'bg-cyan-600 text-white'
                              : 'bg-amber-500 text-black'
                          : 'text-[#8C919F] hover:text-white'
                      }`}
                    >
                      {basis}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedPatch && (
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <button
                  type="button"
                  onClick={() => void onTriggerBitFlip(selectedPatch.nodeId, { burstCount: 1 })}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                    bitFlipMode === 'fault_injection'
                      ? 'bg-amber-600 hover:bg-amber-500'
                      : 'bg-[#FF5516] hover:bg-[#e5490e]'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  {bitFlipMode === 'fault_injection'
                    ? `Inject Pauli-${superState.pauliBasis}`
                    : 'Flip Logical X_L'}
                </button>

                {bitFlipMode === 'fault_injection' ? (
                  <button
                    type="button"
                    onClick={() => void onTriggerBitFlip(selectedPatch.nodeId, { burstCount: 4 })}
                    title="Inject 4-qubit threshold stress burst"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                  >
                    <Flame className="h-3.5 w-3.5" />
                    4× Burst
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onFlipAllLogicalX()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#FF5516]/40 bg-[#FF5516]/15 px-3 py-2 text-xs font-medium text-[#FF875A] hover:bg-[#FF5516]/25 whitespace-nowrap"
                  >
                    Flip All
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Section B: Tabbed Stabilizer Lattice / JEPA vs MWPM / Live Stream */}
          <div className="grid grid-rows-[auto_1fr]">
            <nav className="grid grid-cols-3 border-b border-white/[0.07] bg-[#13151B]">
              {(
                [
                  { id: 'lattice', label: '2D Lattice' },
                  { id: 'decoder', label: 'JEPA vs MWPM' },
                  { id: 'stream', label: `Live Ops (${meshOps.length})` },
                ] as Array<{ id: InspectorTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`border-b-2 px-3 py-2.5 text-center text-xs font-medium whitespace-nowrap transition-colors ${
                    inspectorTab === tab.id
                      ? 'border-cyan-400 text-white bg-white/[0.02]'
                      : 'border-transparent text-[#8C919F] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            <div className="p-4">
              {inspectorTab === 'lattice' && (
                <>
                  {selectedPatch ? (
                    <div className="grid grid-cols-1 gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] text-[#8C919F]">
                          Click qubit to inject {superState.pauliBasis}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <div className="grid grid-cols-3 rounded border border-white/10 bg-[#101217] p-0.5 font-mono text-[10px]">
                            {(['both', 'mwpm', 'jepa'] as const).map((ov) => (
                              <button
                                key={ov}
                                type="button"
                                onClick={() => setChainOverlay(ov)}
                                className={`rounded px-2 py-0.5 uppercase transition-colors ${
                                  chainOverlay === ov
                                    ? 'bg-white/15 text-white font-semibold'
                                    : 'text-[#8C919F] hover:text-white'
                                }`}
                              >
                                {ov}
                              </button>
                            ))}
                          </div>
                          {selectedPatch.violatedCount > 0 && (
                            <button
                              type="button"
                              onClick={() => onStepDecodeNow(selectedPatch.nodeId)}
                              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap"
                            >
                              Decode
                            </button>
                          )}
                        </div>
                      </div>

                      {(() => {
                        const d = selectedPatch.distance;
                        const cell = 38;
                        const pad = 28;
                        const size = (d - 1) * cell + pad * 2;
                        const qPos = (qIdx: number): [number, number] => {
                          const r = Math.floor(qIdx / d);
                          const c = qIdx % d;
                          return [pad + c * cell, pad + r * cell];
                        };
                        const stabPos = (row: number, col: number): [number, number] => [
                          pad + (col + 0.5) * cell,
                          pad + (row + 0.5) * cell,
                        ];

                        const buildChainPolyline = (
                          ch: (typeof selectedPatch.mwpmChains)[number],
                        ): string => {
                          const pts: Array<[number, number]> = [stabPos(ch.from[0], ch.from[1])];
                          for (const q of ch.recoveryQubits) {
                            pts.push(qPos(q));
                          }
                          if (ch.to !== 'boundary') {
                            pts.push(stabPos(ch.to[0], ch.to[1]));
                          } else if (ch.recoveryQubits.length > 0) {
                            const lastQ = ch.recoveryQubits[ch.recoveryQubits.length - 1];
                            const lr = Math.floor(lastQ / d);
                            const lc = lastQ % d;
                            const [lx, ly] = qPos(lastQ);
                            const ex =
                              ch.type === 'Z'
                                ? lr === 0 || lr === d - 1
                                  ? lx
                                  : lc === 0
                                    ? lx - 14
                                    : lx + 14
                                : lc === 0
                                  ? lx - 14
                                  : lc === d - 1
                                    ? lx + 14
                                    : lx;
                            const ey =
                              ch.type === 'Z'
                                ? lr === 0
                                  ? ly - 14
                                  : lr === d - 1
                                    ? ly + 14
                                    : ly
                                : lr === 0
                                  ? ly - 14
                                  : lr === d - 1
                                    ? ly + 14
                                    : ly;
                            pts.push([ex, ey]);
                          }
                          return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
                        };

                        return (
                          <div className="grid place-items-center rounded-lg border border-white/[0.07] bg-[#101217] p-2.5">
                            <svg
                              viewBox={`0 0 ${size} ${size}`}
                              className="w-full max-w-[260px] select-none"
                              aria-label="Rotated 2D Surface Code Stabilizer Lattice"
                            >
                              {selectedPatch.plaquettes.map((pl) => {
                                const [sx, sy] = stabPos(pl.row, pl.col);
                                const fill = pl.violated
                                  ? pl.type === 'Z'
                                    ? 'rgba(244, 63, 94, 0.34)'
                                    : 'rgba(6, 182, 212, 0.34)'
                                  : pl.type === 'Z'
                                    ? 'rgba(244, 63, 94, 0.08)'
                                    : 'rgba(16, 185, 129, 0.08)';
                                const stroke = pl.violated
                                  ? pl.type === 'Z'
                                    ? '#FB7185'
                                    : '#22D3EE'
                                  : pl.type === 'Z'
                                    ? 'rgba(244, 63, 94, 0.25)'
                                    : 'rgba(16, 185, 129, 0.25)';

                                if (pl.isBoundaryStabilizer && pl.qubits.length === 2) {
                                  const [ax, ay] = qPos(pl.qubits[0]);
                                  const [bx, by] = qPos(pl.qubits[1]);
                                  const cx = (ax + bx) / 2;
                                  const cy = (ay + by) / 2;
                                  const rx =
                                    pl.row < 0 ? 0 : pl.row >= d - 1 ? 0 : pl.col < 0 ? -12 : 12;
                                  const ry = pl.row < 0 ? -12 : pl.row >= d - 1 ? 12 : 0;
                                  return (
                                    <g key={pl.id}>
                                      <polygon
                                        points={`${ax},${ay} ${bx},${by} ${cx + rx},${cy + ry}`}
                                        fill={fill}
                                        stroke={stroke}
                                        strokeWidth={pl.violated ? 1.5 : 1}
                                      />
                                      <text
                                        x={cx + rx * 0.55}
                                        y={cy + ry * 0.55 + 3}
                                        textAnchor="middle"
                                        fontSize="8"
                                        fontFamily="monospace"
                                        fontWeight={pl.violated ? '700' : '500'}
                                        fill={pl.violated ? '#FFFFFF' : '#94A3B8'}
                                      >
                                        {pl.type}
                                        {pl.violated ? '!' : ''}
                                      </text>
                                    </g>
                                  );
                                }

                                return (
                                  <g key={pl.id}>
                                    <rect
                                      x={sx - cell / 2}
                                      y={sy - cell / 2}
                                      width={cell}
                                      height={cell}
                                      fill={fill}
                                      stroke={stroke}
                                      strokeWidth={pl.violated ? 1.5 : 1}
                                    />
                                    <text
                                      x={sx}
                                      y={sy + 3}
                                      textAnchor="middle"
                                      fontSize="9"
                                      fontFamily="monospace"
                                      fontWeight={pl.violated ? '700' : '500'}
                                      fill={
                                        pl.violated ? '#FFFFFF' : pl.type === 'Z' ? '#FDA4AF' : '#6EE7B7'
                                      }
                                    >
                                      {pl.type}
                                      {pl.boundaryCrossQpu ? '↔' : ''}
                                      {pl.violated ? '!' : ''}
                                    </text>
                                  </g>
                                );
                              })}

                              {(chainOverlay === 'both' || chainOverlay === 'mwpm') &&
                                selectedPatch.mwpmChains.map((ch, idx) => (
                                  <polyline
                                    key={`mwpm_${idx}`}
                                    points={buildChainPolyline(ch)}
                                    fill="none"
                                    stroke="#F59E0B"
                                    strokeWidth="2.1"
                                    strokeDasharray="4 2.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                ))}

                              {(chainOverlay === 'both' || chainOverlay === 'jepa') &&
                                selectedPatch.jepaChains.map((ch, idx) => (
                                  <polyline
                                    key={`jepa_${idx}`}
                                    points={buildChainPolyline(ch)}
                                    fill="none"
                                    stroke="#10B981"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    opacity="0.92"
                                  />
                                ))}

                              {selectedPatch.dataErrorsX.map((errX, qIdx) => {
                                const errZ = selectedPatch.dataErrorsZ[qIdx] ?? 0;
                                const recMwpm =
                                  (selectedPatch.mwpmRecoveryX[qIdx] ?? 0) ||
                                  (selectedPatch.mwpmRecoveryZ[qIdx] ?? 0);
                                const recJepa =
                                  (selectedPatch.jepaRecoveryX[qIdx] ?? 0) ||
                                  (selectedPatch.jepaRecoveryZ[qIdx] ?? 0);
                                const [qx, qy] = qPos(qIdx);
                                const fill =
                                  errX && errZ
                                    ? '#F59E0B'
                                    : errX
                                      ? '#F43F5E'
                                      : errZ
                                        ? '#06B6D4'
                                        : selectedPatch.logicalParity === 1
                                          ? '#FF5516'
                                          : '#1E2430';
                                const ringColor =
                                  chainOverlay === 'mwpm' && recMwpm
                                    ? '#F59E0B'
                                    : chainOverlay !== 'mwpm' && recJepa
                                      ? '#10B981'
                                      : recMwpm
                                        ? '#F59E0B'
                                        : null;
                                return (
                                  <g
                                    key={qIdx}
                                    onClick={() =>
                                      void onTriggerBitFlip(selectedPatch.nodeId, {
                                        qubitIndex: qIdx,
                                        burstCount: 1,
                                      })
                                    }
                                    className="cursor-pointer"
                                  >
                                    {ringColor && (
                                      <circle
                                        cx={qx}
                                        cy={qy}
                                        r={d === 5 ? 11.5 : 13.5}
                                        fill="none"
                                        stroke={ringColor}
                                        strokeWidth="1.5"
                                      />
                                    )}
                                    <circle
                                      cx={qx}
                                      cy={qy}
                                      r={d === 5 ? 8.5 : 10.5}
                                      fill={fill}
                                      stroke={errX || errZ ? '#FFFFFF' : '#475569'}
                                      strokeWidth="1.2"
                                    />
                                    <text
                                      x={qx}
                                      y={qy + 2.8}
                                      textAnchor="middle"
                                      fontSize={d === 5 ? '7' : '7.5'}
                                      fontFamily="monospace"
                                      fontWeight="700"
                                      fill="#FFFFFF"
                                    >
                                      {errX && errZ ? 'Y' : errX ? 'X' : errZ ? 'Z' : qIdx}
                                    </text>
                                  </g>
                                );
                              })}
                            </svg>
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-1 gap-1.5 font-mono text-[10.5px]">
                        <div className="flex items-center justify-between text-[#8C919F]">
                          <span>
                            {selectedPatch.violatedCount} active · w_MWPM={selectedPatch.mwpmDefectWeight} ·
                            w_JEPA={selectedPatch.jepaDefectWeight}
                          </span>
                          <span className="text-[#C8CCD6]">t={Math.floor((selectedPatch.distance - 1) / 2)}</span>
                        </div>

                        {selectedPatch.mwpmChains.length > 0 || selectedPatch.jepaChains.length > 0 ? (
                          <div className="grid grid-cols-1 gap-1 border-t border-white/[0.06] pt-2">
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                              <span className="truncate text-amber-300">
                                MWPM:{' '}
                                {selectedPatch.mwpmChains
                                  .slice(0, 2)
                                  .map((ch) =>
                                    ch.to === 'boundary'
                                      ? `${ch.type}→edge[d${ch.recoveryQubits.join(',')}]`
                                      : `${ch.type}↔[d${ch.recoveryQubits.join(',')}]`,
                                  )
                                  .join(' · ')}
                              </span>
                              <span
                                className={
                                  selectedPatch.mwpmLogicalFailX || selectedPatch.mwpmLogicalFailZ
                                    ? 'text-rose-400 font-semibold whitespace-nowrap'
                                    : 'text-emerald-400 whitespace-nowrap'
                                }
                              >
                                {selectedPatch.mwpmLogicalFailX || selectedPatch.mwpmLogicalFailZ
                                  ? '✖ FAIL'
                                  : '● PASS'}
                              </span>
                            </div>
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                              <span className="truncate text-emerald-300">
                                JEPA:{' '}
                                {selectedPatch.jepaChains
                                  .slice(0, 2)
                                  .map((ch) =>
                                    ch.to === 'boundary'
                                      ? `${ch.type}→edge[d${ch.recoveryQubits.join(',')}]`
                                      : `${ch.type}↔[d${ch.recoveryQubits.join(',')}]`,
                                  )
                                  .join(' · ')}
                              </span>
                              <span
                                className={
                                  selectedPatch.jepaLogicalFailX || selectedPatch.jepaLogicalFailZ
                                    ? 'text-rose-400 font-semibold whitespace-nowrap'
                                    : 'text-emerald-400 whitespace-nowrap'
                                }
                              >
                                {selectedPatch.jepaLogicalFailX || selectedPatch.jepaLogicalFailZ
                                  ? '✖ FAIL'
                                  : '● PASS'}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="text-[#8C919F]">
                            Status:{' '}
                            <span className="text-white">
                              {selectedPatch.lastDecodeOutcome === 'idle'
                                ? 'Zero syndrome · Lattice synchronized'
                                : selectedPatch.lastDecodeOutcome.replace(/_/g, ' ')}
                            </span>
                          </div>
                        )}

                        {superState.crossQpuBridges.length > 0 && (
                          <div className="border-t border-white/[0.06] pt-1.5 text-cyan-300 truncate">
                            Bridge:{' '}
                            {superState.crossQpuBridges
                              .slice(0, 2)
                              .map((b) => `${b.fromBackendId}↔${b.toBackendId} (${b.type} w=${b.bridgeWeight})`)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="py-10 text-center text-xs text-[#8C919F]">
                      Select an online QPU below to inspect its stabilizer lattice.
                    </div>
                  )}
                </>
              )}

              {inspectorTab === 'decoder' && (
                <div className="grid grid-cols-1 gap-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="grid grid-cols-2 rounded border border-white/10 bg-[#101217] p-0.5 font-mono text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => onChangeDecoderMode('jepa')}
                        className={`rounded px-2.5 py-1 font-semibold whitespace-nowrap transition-colors ${
                          superState.decoderMode === 'jepa'
                            ? 'bg-emerald-600 text-white'
                            : 'text-[#8C919F] hover:text-white'
                        }`}
                      >
                        JEPA Latent
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeDecoderMode('mwpm')}
                        className={`rounded px-2.5 py-1 font-semibold whitespace-nowrap transition-colors ${
                          superState.decoderMode === 'mwpm'
                            ? 'bg-amber-600 text-white'
                            : 'text-[#8C919F] hover:text-white'
                        }`}
                      >
                        Exact MWPM
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowWgsl((v) => !v)}
                      className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10.5px] text-[#C8CCD6] hover:text-white whitespace-nowrap"
                    >
                      <Code2 className="h-3 w-3 text-cyan-400" />
                      {showWgsl ? 'Chart' : 'WGSL'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.07] font-mono tabular-nums text-xs">
                    <div className="bg-[#101217] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">JEPA p_L</div>
                      <div className="font-semibold text-emerald-400">
                        {superState.jepaLogicalErrPct}%
                      </div>
                      <div className="text-[10px] text-[#8C919F]">
                        {superState.jepaLogicalFailures}/{superState.jepaDecodedCycles} fail
                      </div>
                    </div>
                    <div className="bg-[#101217] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">MWPM p_L</div>
                      <div className="font-semibold text-amber-300">
                        {superState.mwpmLogicalErrPct}%
                      </div>
                      <div className="text-[10px] text-[#8C919F]">
                        {superState.mwpmLogicalFailures}/{superState.mwpmDecodedCycles} fail
                      </div>
                    </div>
                    <div className="bg-[#101217] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">Gain</div>
                      <div className="font-semibold text-cyan-300">
                        {superState.jepaSpeedupFactor}×
                      </div>
                      <div className="text-[10px] text-[#8C919F]">
                        {superState.totalFaultsHealed} healed
                      </div>
                    </div>
                  </div>

                  {showWgsl ? (
                    <div className="grid grid-cols-1 gap-1.5">
                      <div className="flex items-center justify-between font-mono text-[10px] text-[#8C919F]">
                        <span>{superState.gpuTelemetry.shaderCacheKey}</span>
                        <span className="text-cyan-300">
                          {superState.gpuTelemetry.shaderCacheStatus === 'cached'
                            ? `Cached (${superState.gpuTelemetry.shaderCompileMs}ms async compile)`
                            : superState.gpuTelemetry.shaderCacheStatus}
                        </span>
                      </div>
                      <pre className="max-h-48 overflow-auto rounded-lg border border-white/10 bg-[#0D0F14] p-2.5 font-mono text-[10px] leading-relaxed text-cyan-200">
                        {WGSL_MESH_SUPERQPU_JEPA_KERNEL}
                      </pre>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-white/[0.07] bg-[#101217] p-2.5">
                      <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#8C919F]">
                        <span>LIVE p_L DECAY</span>
                        <span>
                          ε={envelope.epsQ15} · {superState.gpuTelemetry.digestHex}
                        </span>
                      </div>
                      {chartPaths ? (
                        <svg viewBox={`0 0 ${chartPaths.w} ${chartPaths.h}`} className="h-28 w-full">
                          <path
                            d={chartPaths.phys}
                            fill="none"
                            stroke="#EF4444"
                            strokeWidth="1.4"
                            strokeDasharray="3 3"
                          />
                          <path d={chartPaths.mwpm} fill="none" stroke="#F59E0B" strokeWidth="1.7" />
                          <path d={chartPaths.jepa} fill="none" stroke="#10B981" strokeWidth="2.1" />
                        </svg>
                      ) : (
                        <div className="flex h-28 items-center justify-center font-mono text-[10.5px] text-[#8C919F]">
                          Sampling live decoder telemetry…
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-3 font-mono text-[9.5px] text-[#8C919F]">
                        <span className="text-emerald-400">— JEPA</span>
                        <span className="text-amber-300">— MWPM</span>
                        <span className="text-rose-400">-- Phys Error</span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-1.5 font-mono text-[9.5px]">
                    {JEPA_AXIS_LABELS.slice(0, 4).map((lbl, idx) => (
                      <div key={lbl} className="rounded bg-[#101217] px-1.5 py-1 text-center">
                        <div className="truncate text-[#8C919F]">{lbl}</div>
                        <div className="text-cyan-300">
                          {superState.globalLatentHubVectorQ15[idx] ?? 0}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {inspectorTab === 'stream' && (
                <div className="grid grid-cols-1 gap-2">
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8C919F]">
                    <span>{activeMesh ? 'Firestore Realtime Stream' : 'Local Cluster Log'}</span>
                    <span>
                      Flips: {superState.totalLogicalFlips} · Faults: {superState.totalFaultsInjected}
                    </span>
                  </div>

                  <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                    {meshOps.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-white/10 bg-[#101217] px-3 py-8 text-center text-xs text-[#8C919F]">
                        <Activity className="mx-auto mb-2 h-4 w-4 text-cyan-400" />
                        Sync nodes or inject faults to record live cluster operations.
                      </div>
                    ) : (
                      meshOps.map((op) => {
                        const badgeCls =
                          op.opType === 'fault_burst' || op.opType === 'fault_injection'
                            ? 'text-amber-300'
                            : op.opType === 'logical_x_flip' || op.opType === 'logical_all_x'
                              ? 'text-[#FF875A]'
                              : 'text-emerald-400';
                        return (
                          <div
                            key={op.id}
                            className="border-b border-white/[0.06] pb-2 last:border-b-0 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                              <span className={`font-semibold uppercase ${badgeCls}`}>
                                {op.opType.replace(/_/g, ' ')}
                              </span>
                              <span className="text-[#8C919F]">
                                0b{op.resultingParityMask.toString(2).padStart(4, '0')}
                              </span>
                            </div>
                            <div className="mt-0.5 text-white">{op.targetLabel}</div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[#8C919F]">
                              <span className="truncate">{op.detail}</span>
                              <span className="shrink-0">{op.actorName}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* ROW 3: Streamlined Multi-QPU Fleet & Logical Circuit Register CSS Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* Online Quantum Nodes Auto-Fit CSS Grid */}
        <section className="rounded-xl border border-white/[0.08] bg-[#151820] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#C8CCD6]">
              Online Quantum Systems ({superState.patches.length})
            </h2>
            <span className="font-mono text-[10.5px] text-[#8C919F]">
              {superState.cuts.filter((c) => c.cutCount > 0).length} QASM bridges ·{' '}
              {superState.cuts.length} JEPA synapses
            </span>
          </div>

          {superState.patches.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-white/10 bg-[#101217] px-4 py-5 text-center text-xs text-[#8C919F]">
              Click <strong className="text-white">Bootstrap Online QPUs</strong> in the top bar to unify systems.
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(205px,1fr))]">
              {superState.patches.map((patch) => {
                const fn = fleetNodes.find((n) => n.id === patch.nodeId);
                const isSel = patch.nodeId === selectedPatch?.nodeId;
                return (
                  <button
                    key={patch.nodeId}
                    type="button"
                    onClick={() => onSelectNode(patch.nodeId)}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      isSel
                        ? 'border-cyan-400/55 bg-[#1D222D]'
                        : 'border-white/[0.07] bg-[#101217] hover:border-white/20'
                    }`}
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <span className="truncate text-xs font-semibold text-white">
                        {patch.backendId}
                      </span>
                      <span
                        className={`font-mono text-[10.5px] font-semibold whitespace-nowrap ${
                          patch.thresholdBreached
                            ? 'text-rose-400'
                            : patch.violatedCount > 0
                              ? 'text-amber-300'
                              : patch.logicalParity === 1
                                ? 'text-[#FF875A]'
                                : 'text-emerald-400'
                        }`}
                      >
                        {patch.thresholdBreached
                          ? '✖ BREACH'
                          : patch.violatedCount > 0
                            ? `▲ ${patch.violatedCount}`
                            : `|${patch.logicalParity}⟩_L`}
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-[#8C919F]">
                      {patch.providerName} · [[{patch.dataQubitCount},1,{patch.distance}]]
                    </div>
                    <div className="mt-1 flex items-center justify-between font-mono tabular-nums text-[10px] text-[#8C919F]">
                      <span>
                        {fn ? `T1 ${fn.t1Us}µs · ${(fn.gateErr2Q * 100).toFixed(2)}%` : `d=${patch.distance}`}
                      </span>
                      {typeof patch.probeRttMs === 'number' && patch.probeReachable && (
                        <span className="text-cyan-300">{patch.probeRttMs}ms</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Partitioned Logical Qubit Register Auto-Fit CSS Grid */}
        <section className="rounded-xl border border-white/[0.08] bg-[#151820] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-cyan-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#C8CCD6]">
                Partitioned Logical Register
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenCompiler}
              className="font-mono text-[10.5px] text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
            >
              {solverResult.presetId} ↗
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(125px,1fr))]">
            {superState.logicalRegister.map((lq) => (
              <button
                key={lq.logicalIndex}
                type="button"
                onClick={() => {
                  if (lq.hostNodeId !== 'unassigned') {
                    void onTriggerBitFlip(lq.hostNodeId, { qubitIndex: lq.logicalIndex });
                  }
                }}
                title={`Trigger ${bitFlipMode === 'fault_injection' ? `Pauli-${superState.pauliBasis} fault` : 'Logical X_L flip'} on ${lq.hostBackendId}`}
                className={`rounded-lg border px-2.5 py-2 text-left font-mono transition-colors ${
                  lq.corruptedByThreshold
                    ? 'border-rose-500/45 bg-rose-500/12 hover:bg-rose-500/20'
                    : lq.parity === 1
                      ? 'border-[#FF5516]/45 bg-[#FF5516]/12 hover:bg-[#FF5516]/20'
                      : 'border-white/[0.07] bg-[#101217] hover:border-cyan-400/45'
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-white">q[{lq.logicalIndex}]</span>
                  <span
                    className={
                      lq.corruptedByThreshold
                        ? 'text-rose-300'
                        : lq.parity === 1
                          ? 'text-[#FF875A]'
                          : 'text-emerald-400'
                    }
                  >
                    |{lq.parity}⟩
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[9.5px] text-[#8C919F]">
                  {lq.hostBackendId}
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[9.5px] tabular-nums">
                  <span className="truncate text-cyan-300">
                    {lq.propagatedFromQubit !== undefined
                      ? `←${lq.causalGate} q${lq.propagatedFromQubit}`
                      : lq.phaseFlipped
                        ? 'Zφ kick'
                        : '⟨Z_L⟩'}
                  </span>
                  <span className={lq.corruptedByThreshold ? 'text-rose-300' : 'text-[#C8CCD6]'}>
                    {lq.effectiveExpectationZ >= 0 ? '+' : ''}
                    {lq.effectiveExpectationZ.toFixed(2)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
