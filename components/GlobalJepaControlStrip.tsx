import React from 'react';
import {
  Activity,
  Command,
  OctagonX,
  Play,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { hilbertJepaController } from '../engine/hilbertJepaController';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

interface GlobalJepaControlStripProps {
  onOpenCommandConsole: () => void;
  onOpenHilbertInspector: () => void;
  onShowToast?: (msg: string) => void;
}

export const GlobalJepaControlStrip: React.FC<GlobalJepaControlStripProps> = ({
  onOpenCommandConsole,
  onOpenHilbertInspector,
  onShowToast,
}) => {
  const snap = useHilbertJepaSnapshot();
  const isHalted = snap.killSwitchEngaged;
  const latestUndo = snap.undoTrail.find((u) => !u.reverted) ?? null;
  const vaultBytes = snap.vaultFrames.reduce((acc, f) => acc + f.zeptoWireBytes, 0);

  const handleToggleKillSwitch = () => {
    const nextEngaged = hilbertJepaController.toggleKillSwitch();
    onShowToast?.(
      nextEngaged
        ? 'JEPA Kill-Switch engaged — autopilot, chains, evolution, and Agent Army halted.'
        : 'JEPA Autopilot resumed.',
    );
  };

  const handleUndo = () => {
    const res = hilbertJepaController.undoLastMove();
    if (res.ok) {
      onShowToast?.(res.message);
    }
  };

  return (
    <div
      role="region"
      aria-label="Global Hilbert-Space JEPA Controller"
      className={`shrink-0 border-b px-3 py-1.5 sm:px-4 ${
        isHalted
          ? 'border-rose-500/35 bg-[#1C1014]'
          : 'border-white/[0.07] bg-[#111216]/95'
      }`}
    >
      <div className="no-scrollbar flex items-center justify-between gap-2 overflow-x-auto">
        {/* Left: Unboxed Tabular Hilbert & 3-Bit Telemetry */}
        <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] tabular-nums whitespace-nowrap">
          <button
            type="button"
            onClick={onOpenHilbertInspector}
            className="inline-flex items-center gap-1.5 text-left transition-colors hover:text-white"
            title="Open Hilbert-Space JEPA & Zeptoverse 3-Bit Vault Inspector"
          >
            <Activity
              className={`h-3.5 w-3.5 shrink-0 ${
                isHalted
                  ? 'text-rose-400'
                  : snap.activeChainStatus?.running
                    ? 'text-[#FF7A3D]'
                    : 'text-emerald-400'
              }`}
              aria-hidden="true"
            />
            <span className={`font-semibold ${isHalted ? 'text-rose-200' : 'text-white'}`}>
              {isHalted
                ? 'JEPA HALTED'
                : snap.activeChainStatus?.running
                  ? `Chain ${snap.activeChainStatus.completedSteps + 1}/${snap.activeChainStatus.totalSteps}`
                  : snap.autopilotEnabled
                    ? 'JEPA Autopilot'
                    : 'JEPA Manual'}
            </span>
          </button>

          <span className="text-white/20" aria-hidden="true">·</span>

          <span className="text-[#9BA1B0]">
            Hilbert{' '}
            <strong
              className={
                snap.hilbertFidelityPct >= 92
                  ? 'text-emerald-300'
                  : snap.hilbertFidelityPct >= 75
                    ? 'text-amber-300'
                    : 'text-rose-300'
              }
            >
              {snap.hilbertFidelityPct.toFixed(1)}%
            </strong>
          </span>

          <span className="hidden text-white/20 sm:inline" aria-hidden="true">·</span>

          <span className="hidden text-[#9BA1B0] sm:inline">
            3-Bit Saved{' '}
            <strong className="text-[#DCE2EE]">{snap.bandwidthSavedPct.toFixed(1)}%</strong>
          </span>

          <span className="hidden text-white/20 md:inline" aria-hidden="true">·</span>

          <span className="hidden text-[#9BA1B0] md:inline">
            Free-Will{' '}
            <strong className="text-[#FF7A3D]">{snap.totalEmittedComponents}</strong>
            <span className="text-[#72798C]"> ({snap.totalSilentTicksSkipped} silent)</span>
          </span>

          <span className="hidden text-white/20 lg:inline" aria-hidden="true">·</span>

          <span className="hidden text-[#8B91A2] lg:inline">
            Vault {snap.vaultFrames.length} frames ({vaultBytes}B)
          </span>
        </div>

        {/* Right: Single-Line Universal Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenCommandConsole}
            title="Universal JEPA Cross-App Command Chainer (Cmd/Ctrl+J)"
            className="inline-flex h-6 items-center gap-1 rounded-md border border-white/[0.11] bg-white/[0.04] px-2 font-mono text-[10.5px] font-medium text-[#E4E6EC] whitespace-nowrap transition-colors hover:border-[#FF4D00]/55 hover:bg-[#FF4D00]/12 hover:text-white"
          >
            <Command className="h-3 w-3 text-[#FF7A3D]" />
            <span>Chain</span>
            <kbd className="hidden text-[9.5px] text-[#7E8598] sm:inline">⌘J</kbd>
          </button>

          {latestUndo && (
            <button
              type="button"
              onClick={handleUndo}
              title={`Undo last JEPA move: ${latestUndo.label} (Cmd/Ctrl+Shift+Z)`}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-white/[0.11] bg-white/[0.04] px-2 font-mono text-[10.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
            >
              <RotateCcw className="h-3 w-3 text-[#9BA1B0]" />
              <span>Undo</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenHilbertInspector}
            title="Inspect Hilbert-Space Manifold, 3-Bit Vault, and Undo Trail"
            className="inline-flex h-6 items-center gap-1 rounded-md border border-white/[0.11] bg-white/[0.04] px-2 font-mono text-[10.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
          >
            <Sliders className="h-3 w-3 text-[#9BA1B0]" />
            <span className="hidden sm:inline">Hilbert</span>
          </button>

          <button
            type="button"
            onClick={handleToggleKillSwitch}
            aria-pressed={isHalted}
            title="Instant JEPA Kill-Switch (Shift+Esc)"
            className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 font-mono text-[10.5px] font-semibold whitespace-nowrap transition-colors ${
              isHalted
                ? 'border-emerald-400/50 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/28'
                : 'border-rose-500/40 bg-rose-500/12 text-rose-200 hover:bg-rose-500/22'
            }`}
          >
            {isHalted ? (
              <>
                <Play className="h-3 w-3 shrink-0" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <OctagonX className="h-3 w-3 shrink-0" />
                <span>Kill-Switch</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
