import React, { useMemo, useState } from 'react';
import {
  CouplingRegime,
  GateEnvelope,
  StepBatchReport,
  TileFrame4D,
  TileStatus,
} from '../types/workbench';
import { ConstellationCanvas } from './ConstellationCanvas';
import { computeReggeCurvature, verifyErEprMeshIntegrity } from '../engine/formalMath';

interface ViewportViewProps {
  tiles: TileFrame4D[];
  selectedTileId: number | null;
  onSelectTile: (id: number) => void;
  envelope: GateEnvelope;
  onUpdateEnvelope: (patch: Partial<GateEnvelope>) => void;
  regime: CouplingRegime;
  onChangeRegime: (r: CouplingRegime) => void;
  viewMode3D: boolean;
  latestReport: StepBatchReport | null;
  history: StepBatchReport[];
  tileCount: number;
  onChangeTileCount: (count: number) => void;
}

const FILTER_OPTIONS: Array<{ id: 'all' | TileStatus; label: string }> = [
  { id: 'all', label: 'All Tiles' },
  { id: 'divergent', label: 'Divergent' },
  { id: 'resync', label: 'Resync Due' },
  { id: 'anchored', label: '50Q Anchored' },
  { id: 'rolled_back', label: 'Rolled Back' },
];

export const ViewportView: React.FC<ViewportViewProps> = ({
  tiles,
  selectedTileId,
  onSelectTile,
  envelope,
  onUpdateEnvelope,
  regime,
  onChangeRegime,
  viewMode3D,
  latestReport,
  history,
  tileCount,
  onChangeTileCount,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | TileStatus>('all');
  const [slabFilter, setSlabFilter] = useState<number | null>(null);

  const selectedTile = useMemo(
    () => tiles.find((t) => t.tileId === selectedTileId) ?? tiles[0] ?? null,
    [tiles, selectedTileId],
  );

  const anchorTiles = useMemo(
    () => tiles.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null),
    [tiles],
  );

  const handleSelectNextAnchor = () => {
    if (anchorTiles.length === 0) return;
    const idx = anchorTiles.findIndex((t) => t.tileId === selectedTile?.tileId);
    const next = anchorTiles[(idx + 1) % anchorTiles.length];
    if (next) onSelectTile(next.tileId);
  };

  const selectedProximity = useMemo(() => {
    if (!selectedTile) return null;
    const res = Math.abs(selectedTile.actualQ15 - selectedTile.predQ15);
    const resRatio = res / Math.max(1, envelope.epsQ15);
    const syncRatio = selectedTile.ticksSinceAnchor / Math.max(1, envelope.maxResyncTicks);
    const pct = Math.round(Math.max(resRatio, syncRatio) * 100);
    const isAnchor =
      selectedTile.status === 'anchored' || selectedTile.anchorSourceQubit !== null;
    return {
      pct,
      isAnchor,
      pulsing: isAnchor && Math.max(resRatio, syncRatio) >= 0.65,
    };
  }, [selectedTile, envelope.epsQ15, envelope.maxResyncTicks]);

  const availableSlabs = useMemo(() => {
    const set = new Set<number>();
    tiles.forEach((t) => set.add(t.coord[3]));
    return Array.from(set).sort((a, b) => a - b);
  }, [tiles]);

  const recentHistory = history.slice(-32);

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Control & Inspector Column */}
        <aside className="flex flex-col gap-5 lg:col-span-4">
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <h2 className="font-display text-base font-semibold text-white">
              GateEnvelope Tuner
            </h2>
            <p className="mt-1 text-xs text-[#8E8E98]">
              Bounds enforced on GPU bitmask pass and Lean 4 invariants.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">eps_q15 (Residual Tolerance)</span>
                  <span className="font-mono text-[#FF5516] tabular-nums">{envelope.epsQ15}</span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={1024}
                  step={16}
                  value={envelope.epsQ15}
                  onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                  className="mt-1.5 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">max_delta_q15 (Step Clamp)</span>
                  <span className="font-mono text-white tabular-nums">{envelope.maxDeltaQ15}</span>
                </div>
                <input
                  type="range"
                  min={512}
                  max={16384}
                  step={512}
                  value={envelope.maxDeltaQ15}
                  onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                  className="mt-1.5 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">max_resync_ticks (Horizon)</span>
                  <span className="font-mono text-white tabular-nums">{envelope.maxResyncTicks}</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={128}
                  step={4}
                  value={envelope.maxResyncTicks}
                  onChange={(e) => onUpdateEnvelope({ maxResyncTicks: Number(e.target.value) })}
                  className="mt-1.5 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">Active 4D Tiles (5,000 ch)</span>
                  <span className="font-mono text-white tabular-nums">{tileCount}</span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={512}
                  step={32}
                  value={tileCount}
                  onChange={(e) => onChangeTileCount(Number(e.target.value))}
                  className="mt-1.5 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="mb-1.5 text-xs text-[#D4D4DC]">Entanglement / Coupling Regime</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['local', 'balanced', 'chaotic'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onChangeRegime(r)}
                      className={`rounded border py-1.5 text-xs font-medium capitalize transition-colors ${
                        regime === r
                          ? 'border-[#FF5516] bg-[#FF5516]/15 text-white'
                          : 'border-white/[0.08] bg-[#111114] text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Precision Tile Register Inspector */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-semibold text-white">
                  Tile Register Inspector
                </h2>
                {selectedTile && (
                  <span className="font-mono text-xs text-[#FF5516] tabular-nums">
                    #{selectedTile.tileId}
                  </span>
                )}
              </div>
              {anchorTiles.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectNextAnchor}
                  className="rounded-lg border border-white/[0.1] bg-[#111116] px-2.5 py-1 font-mono text-[11px] text-[#D4D4DC] hover:border-[#10B981]/60 hover:text-white"
                >
                  Next Anchor
                </button>
              )}
            </div>

            {selectedTile ? (
              <div className="mt-4 space-y-2.5 font-mono text-xs tabular-nums">
                {selectedProximity && (
                  <div className="rounded border border-white/[0.06] bg-[#111319] p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#8E8E98]">
                        Threshold Proximity ({selectedProximity.isAnchor ? '50Q Anchor' : 'Tile'})
                      </span>
                      <span
                        className={
                          selectedProximity.pct >= 92
                            ? 'text-[#FF5516]'
                            : selectedProximity.pct >= 65
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }
                      >
                        {selectedProximity.pct}%{' '}
                        {selectedProximity.pct >= 92
                          ? '· Near Bound'
                          : selectedProximity.pct >= 65
                          ? '· Drifting'
                          : '· Nominal'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded bg-[#141418]">
                      <div
                        className={`h-full transition-all duration-150 ${
                          selectedProximity.pct >= 92
                            ? 'bg-[#FF5516]'
                            : selectedProximity.pct >= 65
                            ? 'bg-amber-400'
                            : 'bg-[#10B981]'
                        }`}
                        style={{ width: `${Math.min(100, selectedProximity.pct)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-between border-b border-white/[0.06] pb-1.5">
                  <span className="text-[#8E8E98]">4D Slab (x,y,z,t)</span>
                  <span className="text-white">({selectedTile.coord.join(', ')})</span>
                </div>
                <div className="flex justify-between border-b border-white/[0.06] pb-1.5">
                  <span className="text-[#8E8E98]">State Classification</span>
                  <span className="text-white">{selectedTile.status}</span>
                </div>
                <div className="flex justify-between border-b border-white/[0.06] pb-1.5">
                  <span className="text-[#8E8E98]">actual_q15 / pred_q15</span>
                  <span className="text-white">
                    {selectedTile.actualQ15} / {selectedTile.predQ15}
                  </span>
                </div>
                <div className="flex justify-between border-b border-white/[0.06] pb-1.5">
                  <span className="text-[#8E8E98]">Clamped Residual</span>
                  <span className="text-[#FF5516]">{selectedTile.clampedDeltaQ15} Q15</span>
                </div>
                <div className="flex justify-between border-b border-white/[0.06] pb-1.5">
                  <span className="text-[#8E8E98]">3-Bit Wire Packet</span>
                  <span className="text-white">
                    {selectedTile.residualBits3 === 0
                      ? '0b000 (Silent Skip)'
                      : `0b${selectedTile.residualBits3.toString(2).padStart(3, '0')} (Delta)`}
                  </span>
                </div>
                <div className="flex justify-between border-b border-white/[0.06] pb-1.5">
                  <span className="text-[#8E8E98]">ticks_since_anchor</span>
                  <span className="text-white">
                    {selectedTile.ticksSinceAnchor} / {envelope.maxResyncTicks}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">Digital Channel Span</span>
                  <span className="text-white">
                    ch[{selectedTile.channelStart}..{selectedTile.channelStart + selectedTile.channelLen - 1}]
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#8E8E98]">Select any node in the lattice to inspect registers.</p>
            )}
          </div>

          <ReggeTelemetryCard tiles={tiles} envelope={envelope} />
        </aside>

        {/* Main 3D / 2D Viewport + Speculative Branch-Tree */}
        <div className="flex flex-col gap-5 lg:col-span-8">
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      statusFilter === opt.id
                        ? 'bg-[#FF5516] text-white'
                        : 'text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {availableSlabs.length > 0 && (
                <div className="flex items-center gap-2 font-mono text-[11px] text-[#8E8E98]">
                  <span>t-Slab:</span>
                  <button
                    type="button"
                    onClick={() => setSlabFilter(null)}
                    className={`rounded px-2 py-0.5 ${
                      slabFilter === null ? 'bg-white text-[#050505]' : 'bg-[#111114] text-[#8E8E98]'
                    }`}
                  >
                    All
                  </button>
                  {availableSlabs.slice(-4).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSlabFilter(s)}
                      className={`rounded px-2 py-0.5 tabular-nums ${
                        slabFilter === s ? 'bg-white text-[#050505]' : 'bg-[#111114] text-[#8E8E98]'
                      }`}
                    >
                      t={s}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded border border-white/[0.06]">
              <ConstellationCanvas
                tiles={tiles}
                selectedTileId={selectedTileId}
                onSelectTile={onSelectTile}
                statusFilter={statusFilter}
                viewMode3D={viewMode3D}
                epsQ15={envelope.epsQ15}
                maxResyncTicks={envelope.maxResyncTicks}
                slabSliceT={slabFilter}
                heightClass="h-[390px]"
              />
            </div>

            {/* Top-4 Quantum Speculative Decoding Branch-Tree */}
            <div className="mt-4 border-t border-white/[0.08] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-white">
                  Quantum Speculative Decoding (Top-4 Syndrome Futures)
                </span>
                <span className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                  {latestReport?.rollbackCount ?? 0} slab rollbacks this tick
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(latestReport?.branches ?? []).map((b) => (
                  <div
                    key={b.branchId}
                    className={`rounded border p-3 font-mono text-[11px] tabular-nums ${
                      b.committed
                        ? 'border-[#10B981]/50 bg-[#0A1410]'
                        : b.rolledBack
                        ? 'border-rose-500/50 bg-[#160B0D]'
                        : 'border-white/[0.08] bg-[#111114]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-white">{b.syndromePattern}</span>
                      <span
                        className={
                          b.committed
                            ? 'text-emerald-400'
                            : b.rolledBack
                            ? 'text-rose-400'
                            : 'text-[#8E8E98]'
                        }
                      >
                        {b.committed ? 'Committed' : b.rolledBack ? 'Rolled Back' : 'Discarded'}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[#8E8E98]">
                      P={(b.probabilityQ15 / 32768).toFixed(2)} · Save {b.predictedSavingsPct}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom Time-Series Telemetry Tray */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  QPU Savings &amp; Bounded Drift Telemetry
                </h3>
                <div className="mt-0.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8E8E98] tabular-nums">
                  <span>Saved: {latestReport?.savingsPct ?? 0}%</span>
                  <span aria-hidden="true">·</span>
                  <span>RMSE: {latestReport?.rmseQ15 ?? 0} Q15</span>
                  <span aria-hidden="true">·</span>
                  <span>L_inf: {latestReport?.lInfErrQ15 ?? 0} Q15</span>
                  <span aria-hidden="true">·</span>
                  <span>Readback: {latestReport?.readbackBytes ?? 0} B vs {latestReport?.baselineBytes ?? 0} B</span>
                </div>
              </div>
              <div className="flex items-center gap-4 font-mono text-[11px]">
                <span className="text-[#FF5516]">— QPU Savings %</span>
                <span className="text-emerald-400">— RMSE / 10</span>
              </div>
            </div>

            <div className="mt-3">
              <svg viewBox="0 0 640 115" className="h-[115px] w-full">
                <line x1="0" y1="20" x2="640" y2="20" stroke="rgba(255,255,255,0.06)" />
                <line x1="0" y1="60" x2="640" y2="60" stroke="rgba(255,255,255,0.06)" />
                <line x1="0" y1="100" x2="640" y2="100" stroke="rgba(255,255,255,0.06)" />
                {recentHistory.length > 1 && (
                  <>
                    <polyline
                      fill="none"
                      stroke="#FF5516"
                      strokeWidth="2"
                      points={recentHistory
                        .map((r, i) => {
                          const x = (i / (recentHistory.length - 1)) * 630 + 5;
                          const y = 100 - Math.min(100, Math.max(0, r.savingsPct)) * 0.85;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ')}
                    />
                    <polyline
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="1.75"
                      points={recentHistory
                        .map((r, i) => {
                          const x = (i / (recentHistory.length - 1)) * 630 + 5;
                          const y = 100 - Math.min(100, r.rmseQ15 / 12) * 0.85;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ')}
                    />
                  </>
                )}
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const ReggeTelemetryCard: React.FC<{ tiles: TileFrame4D[]; envelope: GateEnvelope }> = ({
  tiles,
  envelope,
}) => {
  const anchorIds = useMemo(
    () => tiles.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null).map((t) => t.tileId),
    [tiles],
  );
  const regge = useMemo(() => computeReggeCurvature(tiles, anchorIds, 420), [tiles, anchorIds]);
  const erEpr = useMemo(() => verifyErEprMeshIntegrity(tiles, envelope, false), [tiles, envelope]);

  return (
    <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 font-mono text-[11px] tabular-nums">
      <div className="flex items-center justify-between">
        <span className="font-sans text-xs font-semibold text-white">
          Regge Curvature &amp; ER=EPR Integrity
        </span>
        <span className={erEpr.passed ? 'text-emerald-400' : 'text-amber-400'}>
          {erEpr.passed ? 'Admissible' : 'Residual Drift'}
        </span>
      </div>
      <div className="mt-3 space-y-1.5 text-[#8E8E98]">
        <div className="flex justify-between">
          <span>Regge Action S_R</span>
          <span className="text-white">{regge.totalAction}</span>
        </div>
        <div className="flex justify-between">
          <span>Mean Ricci R_p</span>
          <span className="text-[#FF5516]">{regge.meanRicciScalar}</span>
        </div>
        <div className="flex justify-between">
          <span>ER=EPR 64-Pair Integrity</span>
          <span className="text-emerald-400">{erEpr.integrityPct}%</span>
        </div>
        <div className="flex justify-between">
          <span>Zeno Step Horizon</span>
          <span className="text-white">420 ns &lt; {regge.zenoHorizonBoundNs * 2} ns</span>
        </div>
      </div>
    </div>
  );
};
