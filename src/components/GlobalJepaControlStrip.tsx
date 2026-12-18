import React, { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Command,
  FileArchive,
  Network,
  OctagonX,
  Play,
  Plug,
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

export interface SidebarJepaMenuProps {
  sidebarExpanded: boolean;
  onOpenCommandConsole: () => void;
  onOpenHilbertInspector: () => void;
  onOpenDossiers?: () => void;
  onOpenMeshSync?: () => void;
  onOpenQpuConnect?: () => void;
  hasConnectedQpu?: boolean;
  connectedQpuCount?: number;
  isSignedIn?: boolean;
  onShowToast?: (msg: string) => void;
}

const SIDEBAR_JEPA_OPEN_KEY = 'workbench_sidebar_jepa_open_v1';

function useJepaControlActions(onShowToast?: (msg: string) => void) {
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

  const chartIconTone = isHalted
    ? 'text-rose-400'
    : watchdog.activeCount > 0
      ? 'text-amber-300'
      : snap.activeChainStatus?.running
        ? 'text-[#FF7A3D]'
        : sse.connectionStatus === 'live'
          ? 'text-emerald-400'
          : 'text-[#8C919F]';

  const statusLabel = isHalted
    ? 'Halted'
    : snap.activeChainStatus?.running
      ? `Chain ${snap.activeChainStatus.completedSteps + 1}/${snap.activeChainStatus.totalSteps}`
      : snap.autopilotEnabled
        ? 'Autopilot'
        : 'Manual';

  return {
    snap,
    sse,
    watchdog,
    dossierSnap,
    planningMpc,
    hasMeasuredSignal,
    isHalted,
    latestUndo,
    fidelityTone,
    chartIconTone,
    statusLabel,
    handleQuickMpc,
    handleToggleKillSwitch,
    handleUndo,
  };
}

/**
 * Collapsible JEPA & Telemetry menu anchored directly above the Account divider
 * in the desktop sidebar. Uses the chart/activity waveform icon as its collapse toggle.
 */
export const SidebarJepaMenu: React.FC<SidebarJepaMenuProps> = memo(({
  sidebarExpanded,
  onOpenCommandConsole,
  onOpenHilbertInspector,
  onOpenDossiers,
  onOpenMeshSync,
  onOpenQpuConnect,
  hasConnectedQpu = false,
  connectedQpuCount = 0,
  isSignedIn = false,
  onShowToast,
}) => {
  const {
    snap,
    watchdog,
    dossierSnap,
    planningMpc,
    hasMeasuredSignal,
    isHalted,
    latestUndo,
    fidelityTone,
    chartIconTone,
    statusLabel,
    handleQuickMpc,
    handleToggleKillSwitch,
    handleUndo,
  } = useJepaControlActions(onShowToast);

  const [menuOpen, setMenuOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_JEPA_OPEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [hovered, setHovered] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_JEPA_OPEN_KEY, menuOpen ? '1' : '0');
    } catch {
      // ignore storage failure
    }
  }, [menuOpen]);

  // Close menu on Escape or outside click in both expanded and collapsed sidebar modes
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  const menuPanelContent = (
    <div className="flex flex-col gap-0.5">
      {/* Compact live status header row (opens Hilbert Inspector) */}
      <button
        type="button"
        onClick={() => {
          closeMenu();
          onOpenHilbertInspector();
        }}
        className="mb-1 flex w-full items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-[#161922]/90 px-2.5 py-1.5 text-left transition-colors hover:border-white/[0.14] hover:bg-[#1C202C]"
        title="Open Hilbert-Space JEPA Inspector"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[#D6D9E2]">
          <Activity className={`h-3.5 w-3.5 shrink-0 ${chartIconTone}`} aria-hidden="true" />
          <span className="truncate">{statusLabel}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-semibold tabular-nums">
          {hasMeasuredSignal ? (
            <span className={fidelityTone}>{snap.hilbertFidelityPct.toFixed(1)}%</span>
          ) : (
            <span className="text-[#7C8293]">—</span>
          )}
          {watchdog.activeCount > 0 && (
            <span className="inline-flex items-center gap-0.5 text-amber-300">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {watchdog.activeCount}
            </span>
          )}
        </span>
      </button>

      {onOpenDossiers && (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenDossiers();
          }}
          className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <span className="flex min-w-0 items-center gap-2">
            <FileArchive className="h-3.5 w-3.5 shrink-0 text-[#8E93A4]" aria-hidden="true" />
            <span className="truncate">Dossiers</span>
          </span>
          {dossierSnap.dossiers.length > 0 && (
            <span className="font-mono text-[10.5px] tabular-nums text-[#8E93A4]">
              {dossierSnap.dossiers.length}
            </span>
          )}
        </button>
      )}

      <button
        type="button"
        disabled={planningMpc || isHalted}
        onClick={() => void handleQuickMpc()}
        className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-45"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Sparkles
            className={`h-3.5 w-3.5 shrink-0 text-emerald-400 ${planningMpc ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span className="truncate">{planningMpc ? 'Planning MPC…' : '8×8 Q15 MPC'}</span>
        </span>
        <span className="font-mono text-[10px] text-[#6E7485]">Run</span>
      </button>

      <button
        type="button"
        onClick={() => {
          closeMenu();
          onOpenCommandConsole();
        }}
        className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Command className="h-3.5 w-3.5 shrink-0 text-[#FF7A3D]" aria-hidden="true" />
          <span className="truncate">Command Chain</span>
        </span>
        <span className="font-mono text-[10px] text-[#6E7485]">⌘J</span>
      </button>

      <button
        type="button"
        onClick={() => {
          closeMenu();
          onOpenHilbertInspector();
        }}
        className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        <span className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#8E93A4]" aria-hidden="true" />
          <span className="truncate">JEPA Inspector</span>
        </span>
        {watchdog.activeCount > 0 && (
          <span className="font-mono text-[10.5px] tabular-nums text-amber-300">
            {watchdog.activeCount}
          </span>
        )}
      </button>

      {latestUndo && (
        <button
          type="button"
          onClick={handleUndo}
          title={`Undo: ${latestUndo.label}`}
          className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <span className="flex min-w-0 items-center gap-2">
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[#8E93A4]" aria-hidden="true" />
            <span className="truncate">Undo Move</span>
          </span>
          <span className="font-mono text-[10px] text-[#6E7485]">⌘⇧Z</span>
        </button>
      )}

      {isSignedIn && (onOpenMeshSync || (!hasConnectedQpu && onOpenQpuConnect)) && (
        <div className="my-1 flex flex-col gap-0.5 border-t border-white/[0.07] pt-1">
          {onOpenMeshSync && (
            <button
              type="button"
              onClick={() => {
                closeMenu();
                onOpenMeshSync();
              }}
              className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Network
                  className={`h-3.5 w-3.5 shrink-0 ${hasConnectedQpu ? 'text-emerald-400' : 'text-[#FF7A3D]'}`}
                  aria-hidden="true"
                />
                <span className="truncate">Online Mesh</span>
              </span>
              {hasConnectedQpu && (
                <span className="font-mono text-[10.5px] tabular-nums text-emerald-400">
                  {connectedQpuCount}
                </span>
              )}
            </button>
          )}
          {!hasConnectedQpu && onOpenQpuConnect && (
            <button
              type="button"
              onClick={() => {
                closeMenu();
                onOpenQpuConnect();
              }}
              className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] font-medium text-[#C5C9D4] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Plug className="h-3.5 w-3.5 shrink-0 text-[#FF7A3D]" aria-hidden="true" />
                <span className="truncate">Link QPU</span>
              </span>
            </button>
          )}
        </div>
      )}

      <div className="mt-1 border-t border-white/[0.07] pt-1.5">
        <button
          type="button"
          onClick={handleToggleKillSwitch}
          aria-pressed={isHalted}
          className={`flex h-8 w-full items-center justify-between rounded-md border px-2 text-left text-[12px] font-medium transition-colors ${
            isHalted
              ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              : 'border-rose-500/25 bg-rose-500/10 text-rose-300 hover:border-rose-400/45 hover:bg-rose-500/20 hover:text-rose-200'
          }`}
        >
          <span className="flex min-w-0 items-center gap-2">
            {isHalted ? (
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <OctagonX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{isHalted ? 'Resume Autopilot' : 'Kill-Switch'}</span>
          </span>
          <span className="font-mono text-[10px] opacity-75">⇧Esc</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`relative flex flex-col ${sidebarExpanded ? 'w-full' : 'items-center'}`}
    >
      {/* Expanded-sidebar upward menu card directly above the chart toggle */}
      {sidebarExpanded && menuOpen && (
        <div
          role="dialog"
          aria-label="JEPA & Telemetry Controls"
          className={`absolute bottom-[calc(100%+6px)] left-0 right-0 z-50 rounded-[12px] border p-2 shadow-2xl backdrop-blur-xl ${
            isHalted
              ? 'border-rose-500/35 bg-[#180E12]/98'
              : 'border-white/[0.12] bg-[#14171F]/98'
          }`}
        >
          {menuPanelContent}
        </div>
      )}

      {/* Collapsed-rail floating popover anchored to the right of the chart icon */}
      {!sidebarExpanded && menuOpen && (
        <div
          role="dialog"
          aria-label="JEPA & Telemetry Controls"
          className={`absolute bottom-0 left-[52px] z-50 w-[236px] rounded-[12px] border p-2 shadow-2xl backdrop-blur-xl ${
            isHalted
              ? 'border-rose-500/35 bg-[#180E12]/98'
              : 'border-white/[0.12] bg-[#14171F]/98'
          }`}
        >
          {menuPanelContent}
        </div>
      )}

      {/* Chart-icon collapse toggle sitting directly above the Account divider line */}
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        onMouseEnter={() => {
          if (!sidebarExpanded) setHovered(true);
        }}
        onMouseLeave={() => setHovered(false)}
        onFocus={(e) => {
          if (!sidebarExpanded && e.currentTarget.matches(':focus-visible')) setHovered(true);
        }}
        onBlur={() => setHovered(false)}
        aria-expanded={menuOpen}
        aria-label={
          menuOpen
            ? 'Collapse JEPA & telemetry controls'
            : 'Expand JEPA & telemetry controls'
        }
        className={`relative flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent ${
          sidebarExpanded
            ? 'h-9 w-full justify-between px-2.5 text-left'
            : 'h-10 w-10 justify-center'
        } ${
          isHalted
            ? 'bg-rose-500/12 text-rose-200 hover:bg-rose-500/20'
            : menuOpen
              ? 'bg-white/[0.09] text-white'
              : 'text-[#8C919F] hover:bg-white/[0.06] hover:text-white'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Activity className={`h-[18px] w-[18px] shrink-0 ${chartIconTone}`} aria-hidden="true" />
          {sidebarExpanded && (
            <span className="truncate whitespace-nowrap text-[13px] font-medium">
              Telemetry
            </span>
          )}
        </span>

        {sidebarExpanded && (
          <span className="ml-2 flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
            {isHalted ? (
              <span className="text-rose-300">Halted</span>
            ) : hasMeasuredSignal ? (
              <span className={fidelityTone}>{snap.hilbertFidelityPct.toFixed(1)}%</span>
            ) : null}
            {menuOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#7C8293]" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[#7C8293]" aria-hidden="true" />
            )}
          </span>
        )}
      </button>

      {/* Hover tooltip when rail is collapsed and menu popover is closed */}
      {!sidebarExpanded && !menuOpen && hovered && (
        <span
          role="tooltip"
          className="pointer-events-none absolute left-[50px] top-1/2 z-50 flex -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-md border border-white/[0.14] bg-[#181B23] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl"
        >
          <span>Telemetry &amp; JEPA</span>
          {isHalted ? (
            <span className="font-mono text-[10.5px] text-rose-300">· Halted</span>
          ) : hasMeasuredSignal ? (
            <span className={`font-mono text-[10.5px] tabular-nums ${fidelityTone}`}>
              · {snap.hilbertFidelityPct.toFixed(1)}%
            </span>
          ) : null}
        </span>
      )}
    </div>
  );
});

SidebarJepaMenu.displayName = 'SidebarJepaMenu';

interface GlobalJepaControlStripProps {
  onOpenCommandConsole: () => void;
  onOpenHilbertInspector: () => void;
  onOpenDossiers?: () => void;
  onShowToast?: (msg: string) => void;
  variant?: 'bar' | 'inline';
  className?: string;
}

const ICON_BTN_CLASS =
  'relative inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#181B23]/90 text-[#A5ABB9] transition-colors hover:border-white/[0.18] hover:bg-[#202430] hover:text-white active:scale-[0.96] disabled:opacity-45';

export const GlobalJepaControlStrip: React.FC<GlobalJepaControlStripProps> = memo(({
  onOpenCommandConsole,
  onOpenHilbertInspector,
  onOpenDossiers,
  onShowToast,
  className = '',
}) => {
  const {
    snap,
    watchdog,
    dossierSnap,
    planningMpc,
    hasMeasuredSignal,
    isHalted,
    latestUndo,
    fidelityTone,
    chartIconTone,
    statusLabel,
    handleQuickMpc,
    handleToggleKillSwitch,
    handleUndo,
  } = useJepaControlActions(onShowToast);

  return (
    <div
      role="region"
      aria-label="JEPA Autopilot Controls"
      className={`rounded-[11px] border p-2 ${
        isHalted
          ? 'border-rose-500/35 bg-[#1B1014]/90'
          : 'border-white/[0.08] bg-[#12151C]/90'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenHilbertInspector}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-1.5 text-left transition-colors hover:bg-white/[0.05]"
        >
          <Activity className={`h-3.5 w-3.5 shrink-0 ${chartIconTone}`} aria-hidden="true" />
          <span className="text-[11.5px] font-medium text-[#D6D9E2]">{statusLabel}</span>
          {hasMeasuredSignal && (
            <span className={`font-mono text-[11px] font-semibold tabular-nums ${fidelityTone}`}>
              {snap.hilbertFidelityPct.toFixed(1)}%
            </span>
          )}
          {watchdog.activeCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold tabular-nums text-amber-300">
              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
              {watchdog.activeCount}
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {onOpenDossiers && (
            <button
              type="button"
              onClick={onOpenDossiers}
              aria-label="Open Experiment Dossiers"
              className={ICON_BTN_CLASS}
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
            aria-label="Run 8×8 Q15 MPC Planner"
            className={ICON_BTN_CLASS}
          >
            <Sparkles
              className={`h-3.5 w-3.5 text-emerald-400 ${planningMpc ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={onOpenCommandConsole}
            aria-label="Open JEPA Command Chain"
            className={ICON_BTN_CLASS}
          >
            <Command className="h-3.5 w-3.5 text-[#FF7A3D]" aria-hidden="true" />
          </button>
          {latestUndo && (
            <button
              type="button"
              onClick={handleUndo}
              aria-label={`Undo ${latestUndo.label}`}
              className={ICON_BTN_CLASS}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenHilbertInspector}
            aria-label="Open JEPA Inspector"
            className={ICON_BTN_CLASS}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleToggleKillSwitch}
            aria-pressed={isHalted}
            aria-label={isHalted ? 'Resume JEPA Autopilot' : 'Engage JEPA Kill-Switch'}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              isHalted
                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/12 text-rose-300'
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
    </div>
  );
});

GlobalJepaControlStrip.displayName = 'GlobalJepaControlStrip';
