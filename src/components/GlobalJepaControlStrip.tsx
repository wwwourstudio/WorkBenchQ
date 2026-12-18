import React, { memo, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  AlertTriangle,
  Command,
  FileArchive,
  OctagonX,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { experimentDossierStore } from '../engine/experimentDossierStore';
import { hilbertJepaController } from '../engine/hilbertJepaController';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { jepaWatchdog } from '../engine/jepaWatchdog';
import { useLiveSseClient } from '../engine/liveSseClient';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

interface GlobalJepaControlStripProps {
  onOpenCommandConsole: () => void;
  onOpenHilbertInspector: () => void;
  onOpenDossiers?: () => void;
  onShowToast?: (msg: string) => void;
  /** 'inline' embeds cleanly inside TopBar on md+; 'bar' renders a full-width strip (e.g. mobile). */
  variant?: 'bar' | 'inline';
  className?: string;
}

const ICON_BTN_CLASS =
  'relative inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#181B23]/90 text-[#A5ABB9] transition-colors hover:border-white/[0.18] hover:bg-[#202430] hover:text-white active:scale-[0.96] disabled:opacity-45';

const INLINE_ICON_BTN_CLASS =
  'relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent bg-transparent text-[#9BA1B0] transition-colors hover:border-white/[0.1] hover:bg-[#1C202B] hover:text-white active:scale-[0.96] disabled:opacity-45';

export const GlobalJepaControlStrip: React.FC<GlobalJepaControlStripProps> = memo(({
  onOpenCommandConsole,
  onOpenHilbertInspector,
  onOpenDossiers,
  onShowToast,
  variant = 'bar',
  className = '',
}) => {
  const snap = useHilbertJepaSnapshot();
  const sse = useLiveSseClient();
  const watchdog = useSyncExternalStore(
    jepaWatchdog.subscribe,
    jepaWatchdog.getSnapshot,
    jepaWatchdog.getSnapshot,
  );
  const dossierSnap = useSyncExternalStore(
    experimentDossierStore.subscribe,
    experimentDossierStore.getSnapshot,
    experimentDossierStore.getSnapshot,
  );
  const [planningMpc, setPlanningMpc] = useState(false);

  const hasMeasuredSignal = snap.channels.some((c) => c.actualReQ15 !== 0 || c.actualImQ15 !== 0);
  const isHalted = snap.killSwitchEngaged;
  const latestUndo = snap.undoTrail.find((u) => !u.reverted) ?? null;

  const handleQuickMpc = async () => {
    if (planningMpc) return;
    setPlanningMpc(true);
    try {
      const plan = await jepaFunctionBus.runDeterministicMpcPlan();
      onShowToast?.(
        `MPC 8×8 Q15: ${plan.bestCandidate.label} (−${plan.bestCandidate.energyDropPct}% energy · IBP ${plan.bestCandidate.ibpVerified ? 'verified' : 'clamped'})`,
      );
    } finally {
      setPlanningMpc(false);
    }
  };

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

  const fidelityTone =
    snap.hilbertFidelityPct >= 92
      ? 'text-emerald-400'
      : snap.hilbertFidelityPct >= 75
        ? 'text-amber-300'
        : 'text-rose-400';

  const statusDotClass = isHalted
    ? 'bg-rose-400'
    : watchdog.activeCount > 0
      ? 'bg-amber-400'
      : snap.activeChainStatus?.running
        ? 'bg-[#FF7A3D]'
        : sse.connectionStatus === 'live'
          ? 'bg-emerald-400'
          : sse.connectionStatus === 'reconnecting'
            ? 'bg-amber-400'
            : 'bg-[#6F7586]';

  const statusTooltip = isHalted
    ? 'JEPA Halted — click to open Inspector'
    : snap.activeChainStatus?.running
      ? `JEPA Chain running (${snap.activeChainStatus.completedSteps + 1}/${snap.activeChainStatus.totalSteps}) — click to inspect`
      : snap.autopilotEnabled
        ? `JEPA Autopilot active · SSE ${sse.connectionStatus}${hasMeasuredSignal ? ` · Hilbert ${snap.hilbertFidelityPct.toFixed(1)}%` : ''}`
        : `JEPA Manual mode · SSE ${sse.connectionStatus}`;

  const btnClass = variant === 'inline' ? INLINE_ICON_BTN_CLASS : ICON_BTN_CLASS;

  const innerContent = (
    <div
      className={`relative z-10 flex items-center ${
        variant === 'inline' ? 'gap-1' : 'justify-between gap-2'
      }`}
    >
      {/* Left: Minimal icon-first status trigger */}
      <button
        type="button"
        onClick={onOpenHilbertInspector}
        title={statusTooltip}
        aria-label={statusTooltip}
        className="inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-md border border-transparent px-1.5 text-left transition-colors hover:border-white/[0.08] hover:bg-[#181B23]/80"
      >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
            aria-hidden="true"
          />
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
          {hasMeasuredSignal && (
            <span className={`font-mono text-[11px] font-semibold tabular-nums ${fidelityTone}`}>
              {snap.hilbertFidelityPct.toFixed(1)}%
            </span>
          )}
          {snap.activeChainStatus?.running && (
            <span className="font-mono text-[10.5px] font-medium tabular-nums text-[#FF7A3D]">
              {snap.activeChainStatus.completedSteps + 1}/{snap.activeChainStatus.totalSteps}
            </span>
          )}
          {watchdog.activeCount > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-md border border-amber-400/30 bg-amber-500/12 px-1 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-amber-300"
              title={`${watchdog.activeCount} active watchdog alert${watchdog.activeCount === 1 ? '' : 's'}`}
            >
              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{watchdog.activeCount}</span>
            </span>
          )}
        </button>

        {/* Right: Clean icon-only precision toolbar */}
        <div className={`flex shrink-0 items-center ${variant === 'inline' ? 'gap-0.5' : 'gap-1'}`}>
          {variant === 'inline' && (
            <span className="mx-0.5 h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />
          )}

          {onOpenDossiers && (
            <button
              type="button"
              onClick={onOpenDossiers}
              title={
                dossierSnap.dossiers.length > 0
                  ? `Experiment Dossiers (${dossierSnap.dossiers.length})`
                  : 'Experiment Dossiers'
              }
              aria-label="Open Experiment Dossiers"
              className={btnClass}
            >
              <FileArchive className="h-3.5 w-3.5" aria-hidden="true" />
              {dossierSnap.dossiers.length > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-[#242834] px-0.5 font-mono text-[8.5px] font-semibold tabular-nums text-[#E4E6EE] ring-1 ring-[#13151A]"
                >
                  {dossierSnap.dossiers.length > 9 ? '9+' : dossierSnap.dossiers.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={planningMpc || isHalted}
            onClick={() => void handleQuickMpc()}
            title={planningMpc ? 'Running 8×8 Q15 MPC…' : 'Run 8×8 Q15 MPC Planner'}
            aria-label="Run 8×8 Q15 MPC Planner"
            className={btnClass}
          >
            <Sparkles
              className={`h-3.5 w-3.5 text-emerald-400 ${planningMpc ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={onOpenCommandConsole}
            title="JEPA Command Chain (⌘J)"
            aria-label="Open JEPA Command Chain"
            className={btnClass}
          >
            <Command className="h-3.5 w-3.5 text-[#FF7A3D]" aria-hidden="true" />
          </button>

          {latestUndo && (
            <button
              type="button"
              onClick={handleUndo}
              title={`Undo: ${latestUndo.label} (⌘⇧Z)`}
              aria-label={`Undo ${latestUndo.label}`}
              className={btnClass}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenHilbertInspector}
            title="JEPA Inspector & Watchdog"
            aria-label="Open JEPA Inspector"
            className={btnClass}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <span className="mx-0.5 h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />

          <button
            type="button"
            onClick={handleToggleKillSwitch}
            aria-pressed={isHalted}
            title={isHalted ? 'Resume JEPA Autopilot (Shift+Esc)' : 'Engage JEPA Kill-Switch (Shift+Esc)'}
            aria-label={isHalted ? 'Resume JEPA Autopilot' : 'Engage JEPA Kill-Switch'}
            className={`inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border transition-colors active:scale-[0.96] ${
              isHalted
                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                : 'border-rose-500/30 bg-rose-500/12 text-rose-300 hover:border-rose-400/55 hover:bg-rose-500/20 hover:text-rose-200'
            }`}
          >
            {isHalted ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <OctagonX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
  );

  if (variant === 'inline') {
    return (
      <div
        role="region"
        aria-label="JEPA Autopilot Controls"
        className={`inline-flex items-center rounded-[10px] border px-1.5 py-0.5 ${
          isHalted
            ? 'border-rose-500/35 bg-[#1B1014]/90'
            : 'border-white/[0.08] bg-[#0E1016]/90'
        } ${className}`}
      >
        {innerContent}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="JEPA Autopilot Controls"
      className={`wb-killswitch-bar shrink-0 px-3 py-1 sm:px-4 ${
        isHalted ? 'wb-killswitch-bar--halted' : ''
      } ${className}`}
    >
      {innerContent}
    </div>
  );
});

GlobalJepaControlStrip.displayName = 'GlobalJepaControlStrip';
