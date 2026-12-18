import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, KeyRound, Layers, Loader2, Play, ShieldCheck } from 'lucide-react';
import { buildApiHeaders } from '../lib/authHeaders';
import { QPU_CATALOG_SYSTEMS } from '../engine/qpuCatalogAndPricing';

interface TileExecutionResult {
  ok: true;
  executionMode: 'live_hardware' | 'hybrid_live_sim' | 'simulated_local';
  logicalCircuitQubits: number;
  maxSubcircuitWidth: number;
  partitionCount: number;
  cutGatesCount: number;
  samplingOverheadGamma: number;
  classicalStitchTerms: number;
  totalShotsRequested: number;
  jepaAllocatedShots: number;
  naiveUniformShotsForSameError: number;
  jepaShotSavingsPct: number;
  stitchedExpectationZ: number;
  stitchedStdError: number;
  referenceExactExpectationZ: number | null;
  stitchAbsErrorVsExact: number | null;
  topStitchedBitstrings: Array<{ bitstring: string; probability: number }>;
  estimatedCostUsd: number;
  naiveCostUsd: number;
  costPerEffectiveShotUsd: number;
  jepaResidualFeedbackQ15: number;
  partitions: Array<{
    partitionIndex: number;
    globalQubits: number[];
    localWidth: number;
    internalGateCount: number;
    assignedTile: { systemId: string; name: string; backendId: string; twoQubitErrorPct: number };
  }>;
  receiptSha256: string;
  honestyNote: string;
}

const CIRCUIT_PRESETS: Array<{ id: string; label: string; qasm: string }> = [
  {
    id: 'bell_pair_chain',
    label: '4Q Bell-Pair Stitched Chain',
    qasm: `OPENQASM 3.0;\ninclude "stdgates.inc";\nqubit[4] q;\nh q[0];\ncx q[0], q[1];\ncx q[1], q[2];\ncx q[2], q[3];`,
  },
  {
    id: 'qaoa_6q',
    label: '6Q QAOA Ring (Cuttable)',
    qasm: `OPENQASM 3.0;\ninclude "stdgates.inc";\nqubit[6] q;\nh q[0]; h q[1]; h q[2]; h q[3]; h q[4]; h q[5];\ncx q[0], q[1]; rz(0.7854) q[1]; cx q[0], q[1];\ncx q[1], q[2]; rz(0.7854) q[2]; cx q[1], q[2];\ncx q[2], q[3]; rz(0.7854) q[3]; cx q[2], q[3];\ncx q[3], q[4]; rz(0.7854) q[4]; cx q[3], q[4];\ncx q[4], q[5]; rz(0.7854) q[5]; cx q[4], q[5];\nrx(0.6283) q[0]; rx(0.6283) q[1]; rx(0.6283) q[2]; rx(0.6283) q[3]; rx(0.6283) q[4]; rx(0.6283) q[5];`,
  },
  {
    id: 'ghz_8q',
    label: '8Q GHZ Entanglement Bridge',
    qasm: `OPENQASM 3.0;\ninclude "stdgates.inc";\nqubit[8] q;\nh q[0];\ncx q[0], q[1]; cx q[1], q[2]; cx q[2], q[3];\ncx q[3], q[4]; cx q[4], q[5]; cx q[5], q[6]; cx q[6], q[7];`,
  },
];

const TILE_CANDIDATES = QPU_CATALOG_SYSTEMS.filter((s) => s.hardwareModality !== 'annealing').slice(0, 8);

export interface QuantumTileDispatcherPanelProps {
  activeCircuitQasm?: string;
}

export const QuantumTileDispatcherPanel: React.FC<QuantumTileDispatcherPanelProps> = ({
  activeCircuitQasm,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('bell_pair_chain');
  const [qasm, setQasm] = useState<string>(activeCircuitQasm?.trim() || CIRCUIT_PRESETS[0].qasm);
  const [selectedTileIds, setSelectedTileIds] = useState<string[]>([
    'ionq_forte_enterprise_36q',
    'ibm_marrakesh_156q',
  ]);
  const [totalShots, setTotalShots] = useState<number>(2048);
  const [dispatchLive, setDispatchLive] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TileExecutionResult | null>(null);
  const [vendorKeys, setVendorKeys] = useState<Record<string, boolean> | null>(null);

  useEffect(() => {
    void fetch('/api/qpu/vendor-keys-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { configuredKeys?: Record<string, boolean> } | null) => {
        if (data?.configuredKeys) setVendorKeys(data.configuredKeys);
      })
      .catch(() => undefined);
  }, []);

  const toggleTile = (id: string) => {
    setSelectedTileIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 2 ? prev.filter((x) => x !== id) : prev;
      }
      return prev.length < 4 ? [...prev, id] : [...prev.slice(1), id];
    });
  };

  const handleRunTileExecute = async () => {
    setRunning(true);
    setError(null);
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/qpu/tile-execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          qasm,
          systemIds: selectedTileIds,
          totalShots,
          dispatchLiveIfConfigured: dispatchLive,
        }),
      });
      const json = (await res.json().catch(() => null)) as (TileExecutionResult & { error?: string }) | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error ?? 'Tile execution failed.');
        return;
      }
      setResult(json);
    } catch {
      setError('Unable to reach /api/qpu/tile-execute.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/[0.08] bg-[#10131C] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Layers className="h-4 w-4 text-[#ff6e30]" />
              Real Multi-QPU Circuit Cutter &amp; Quasi-Probability Stitcher
            </h3>
            <p className="mt-1 text-xs text-[#9BA1B2]">
              Cuts cross-partition CNOT/CZ gates into smaller subcircuits, allocates shots with JEPA variance weighting, and classically stitches bitstring histograms into one verifiable expectation value.
            </p>
          </div>
          {vendorKeys && (
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
              <span className="inline-flex items-center gap-1 text-[#8E94A4]">
                <KeyRound className="h-3 w-3" />
                API Keys:
              </span>
              {(['ibm', 'aws_braket', 'google_quantum', 'ionq'] as const).map((k) => (
                <span
                  key={k}
                  className={`rounded-md border px-2 py-0.5 ${
                    vendorKeys[k]
                      ? 'border-emerald-500/35 bg-emerald-500/[0.1] text-emerald-300'
                      : 'border-white/[0.08] bg-white/[0.02] text-[#858B9C]'
                  }`}
                >
                  {k === 'aws_braket'
                    ? 'AWS Braket'
                    : k === 'google_quantum'
                      ? 'Google'
                      : k.toUpperCase()}
                  : {vendorKeys[k] ? 'Live API' : 'Set Secret'}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#9EA4B5]">OpenQASM 3.0 Circuit</span>
              <div className="flex flex-wrap gap-1">
                {CIRCUIT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPresetId(p.id);
                      setQasm(p.qasm);
                    }}
                    className={`rounded-md border px-2 py-1 font-mono text-[10px] transition-colors ${
                      selectedPresetId === p.id
                        ? 'border-[#ff4d00]/50 bg-[#ff4d00]/15 text-white'
                        : 'border-white/[0.08] bg-white/[0.02] text-[#9BA1B2] hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={qasm}
              onChange={(e) => setQasm(e.target.value)}
              rows={7}
              className="w-full rounded-xl border border-white/[0.1] bg-[#090B10] p-3 font-mono text-[11.5px] text-[#E4E7F2] focus:border-[#ff4d00]/55 focus:outline-none"
            />
          </div>

          <div className="space-y-3">
            <div>
              <div className="font-mono text-[11px] text-[#9EA4B5]">
                Target QPU Tiles (select 2–4 backends)
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {TILE_CANDIDATES.map((sys) => {
                  const active = selectedTileIds.includes(sys.id);
                  return (
                    <button
                      key={sys.id}
                      type="button"
                      onClick={() => toggleTile(sys.id)}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#ff4d00]/50 bg-[#ff4d00]/[0.11] text-white'
                          : 'border-white/[0.08] bg-[#0B0D14] text-[#9EA4B5] hover:border-white/[0.18] hover:text-white'
                      }`}
                    >
                      <span className="min-w-0 truncate text-xs font-medium">{sys.name}</span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] text-[#8E94A4]">
                        {sys.physicalQubits}Q · {sys.twoQubitErrorPct}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0B0D14] px-3 py-2.5">
              <label className="flex items-center gap-2 font-mono text-[11px] text-[#B8BECB]">
                <span>Shot Budget:</span>
                <select
                  value={totalShots}
                  onChange={(e) => setTotalShots(Number(e.target.value))}
                  className="rounded-md border border-white/[0.12] bg-[#121622] px-2 py-1 text-white"
                >
                  <option value={1024}>1,024</option>
                  <option value={2048}>2,048</option>
                  <option value={4096}>4,096</option>
                  <option value={8192}>8,192</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#B8BECB]">
                <input
                  type="checkbox"
                  checked={dispatchLive}
                  onChange={(e) => setDispatchLive(e.target.checked)}
                  className="accent-[#ff4d00]"
                />
                <span>Use Live Vendor APIs if configured</span>
              </label>
            </div>

            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunTileExecute()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff4d00] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#ff6220] disabled:opacity-60"
            >
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Cutting &amp; Stitching Circuit…
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Cut, Allocate Shots &amp; Stitch Across {selectedTileIds.length} Tiles
                </>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>

      {result && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#10131C] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span className="text-sm font-semibold text-white">Stitched Execution Receipt</span>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase ${
                  result.executionMode === 'live_hardware'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : result.executionMode === 'hybrid_live_sim'
                      ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                }`}
              >
                {result.executionMode.replace(/_/g, ' ')}
              </span>
            </div>
            <span className="font-mono text-[10.5px] text-[#8E94A4]">
              SHA-256: {result.receiptSha256.slice(0, 16)}…
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[#B8BECB]">{result.honestyNote}</p>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-white/[0.07] bg-[#0B0D14] p-3">
              <div className="font-mono text-[10px] text-[#8E94A4]">Stitched ⟨Z⟩</div>
              <div className="mt-1 font-mono text-base font-semibold text-white">
                {result.stitchedExpectationZ} ± {result.stitchedStdError}
              </div>
              {result.referenceExactExpectationZ !== null && (
                <div className="mt-0.5 font-mono text-[10px] text-emerald-300">
                  Exact ref: {result.referenceExactExpectationZ}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#0B0D14] p-3">
              <div className="font-mono text-[10px] text-[#8E94A4]">Circuit Cut Topology</div>
              <div className="mt-1 font-mono text-base font-semibold text-white">
                {result.logicalCircuitQubits}Q → {result.maxSubcircuitWidth}Q/tile
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#9EA4B5]">
                {result.cutGatesCount} cut(s) · γ={result.samplingOverheadGamma}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#0B0D14] p-3">
              <div className="font-mono text-[10px] text-[#8E94A4]">JEPA Shot Savings</div>
              <div className="mt-1 font-mono text-base font-semibold text-emerald-300">
                -{result.jepaShotSavingsPct}% shots
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#9EA4B5]">
                {result.jepaAllocatedShots.toLocaleString()} vs {result.naiveUniformShotsForSameError.toLocaleString()} naive
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#0B0D14] p-3">
              <div className="font-mono text-[10px] text-[#8E94A4]">Estimated Shot Cost</div>
              <div className="mt-1 font-mono text-base font-semibold text-white">
                ${result.estimatedCostUsd.toFixed(3)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#9EA4B5]">
                Naive: ${result.naiveCostUsd.toFixed(3)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {result.partitions.map((p) => (
              <div
                key={p.partitionIndex}
                className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#0B0D14] px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-[#ff6e30]" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-white">
                      Tile {p.partitionIndex + 1}: {p.assignedTile.name}
                    </div>
                    <div className="font-mono text-[10px] text-[#8E94A4]">
                      Qubits [{p.globalQubits.join(', ')}] · {p.internalGateCount} internal gates
                    </div>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {p.localWidth}Q
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
