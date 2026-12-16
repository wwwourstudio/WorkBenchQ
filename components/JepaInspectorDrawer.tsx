import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowUpRight,
  Check,
  Command,
  Cpu,
  Download,
  History,
  Lock,
  OctagonX,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { ModulePolicy, StudioModuleId } from '../types/workbench';
import {
  DiagnosticProbeKind,
  jepaModuleEvolution,
} from '../engine/jepaModuleEvolution';
import {
  COMMAND_CHAIN_RECIPES,
  decodeFrameCodesForDisplay,
  hilbertJepaController,
} from '../engine/hilbertJepaController';
import {
  MODULE_DISPLAY_NAMES,
  STUDIO_MODULE_IDS,
  STUDIO_MODULE_REGISTRY,
} from '../engine/jepaModuleRegistry';
import { useJepaEvolutionSnapshot } from './JepaModuleShell';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

export type JepaInspectorTab = 'telemetry' | 'hilbert' | 'chains' | 'policy' | 'fleet';

interface JepaInspectorDrawerProps {
  open: boolean;
  moduleId: StudioModuleId;
  initialView?: JepaInspectorTab;
  onSelectModule: (moduleId: StudioModuleId) => void;
  onNavigateModule?: (moduleId: StudioModuleId) => void;
  onOpenCommandConsole?: () => void;
  onClose: () => void;
  onOpenReleases: () => void;
}

const Q15_WEIGHT_LABELS = [
  'Commit p95',
  'Frame Δ',
  'Drops',
  'Overflow',
  'GPU Cold',
  'Sanitizer',
  'Faults',
  'Commit Avg',
];

function formatAge(ms: number | null): string {
  if (!ms) return 'Never';
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.round(min / 60)}h ago`;
}

interface SparklineProps {
  values: number[];
  threshold: number;
  stroke: string;
  label: string;
  currentText: string;
  subText: string;
}

const CompactSparkline: React.FC<SparklineProps> = ({
  values,
  threshold,
  stroke,
  label,
  currentText,
  subText,
}) => {
  const width = 180;
  const height = 34;
  const samples = values.length > 0 ? values : [0];
  const maxVal = Math.max(threshold * 1.35, ...samples, 1);
  const thresholdY = Math.max(
    3,
    Math.min(height - 3, height - (threshold / maxVal) * (height - 6) - 3),
  );

  const points = samples
    .map((v, idx) => {
      const x =
        samples.length === 1
          ? width - 3
          : (idx / (samples.length - 1)) * (width - 6) + 3;
      const y =
        height - (Math.min(maxVal, Math.max(0, v)) / maxVal) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const areaPath =
    samples.length > 1
      ? `M 3,${height - 1} L ${points.replace(/ /g, ' L ')} L ${width - 3},${height - 1} Z`
      : '';

  return (
    <div className="px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-1.5 font-mono text-[10.5px]">
        <span className="text-[#8E95A7]">{label}</span>
        <span className="truncate tabular-nums text-[#72798C]">{subText}</span>
      </div>
      <div className="mt-0.5 font-mono text-[15px] font-semibold leading-tight tabular-nums text-white">
        {currentText}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-1.5 h-8 w-full overflow-visible"
        role="img"
        aria-label={`${label} sparkline`}
      >
        <line
          x1="0"
          y1={thresholdY}
          x2={width}
          y2={thresholdY}
          stroke="rgba(255, 77, 0, 0.45)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        {areaPath && <path d={areaPath} fill={stroke} fillOpacity="0.14" />}
        {samples.length > 1 ? (
          <polyline
            fill="none"
            stroke={stroke}
            strokeWidth="1.7"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={points}
          />
        ) : (
          <line
            x1="3"
            y1={height - 4}
            x2={width - 3}
            y2={height - 4}
            stroke={stroke}
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
        )}
      </svg>
    </div>
  );
};

export const JepaInspectorDrawer: React.FC<JepaInspectorDrawerProps> = ({
  open,
  moduleId,
  initialView = 'telemetry',
  onSelectModule,
  onNavigateModule,
  onOpenCommandConsole,
  onClose,
  onOpenReleases,
}) => {
  const snapshot = useJepaEvolutionSnapshot();
  const hilbert = useHilbertJepaSnapshot();
  const [view, setView] = useState<JepaInspectorTab>(initialView);
  const [fleetScope, setFleetScope] = useState<'studio' | 'backend'>('studio');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [fleetSearch, setFleetSearch] = useState('');
  const [serverCyclePending, setServerCyclePending] = useState(false);
  const [sealingZk, setSealingZk] = useState(false);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  useEffect(() => {
    if (open) {
      setView(initialView);
    }
  }, [initialView, open]);

  const mod = snapshot.modules[moduleId];
  const desc = STUDIO_MODULE_REGISTRY[moduleId];
  const [draftPolicy, setDraftPolicy] = useState<ModulePolicy>(mod.policy);

  // Sync policy draft when module changes or live policy evolves
  useEffect(() => {
    setDraftPolicy(mod.policy);
  }, [
    moduleId,
    mod.generation,
    mod.policy.density,
    mod.policy.motionMode,
    mod.policy.collapseSecondaryPanels,
    mod.policy.tickThrottleMs,
    mod.policy.renderWindowSize,
    mod.policy.streamFlushMs,
    mod.policy.prewarmWebGpu,
    mod.policy.maxPayloadChars,
  ]);

  // Escape key closes drawer
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Live 1s countdown & telemetry refresh while open
  useEffect(() => {
    if (!open) return;
    setNowTickMs(Date.now());
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    setNotice(null);
  }, [moduleId, open]);

  const series = useMemo(
    () => jepaModuleEvolution.getModuleTelemetrySeries(moduleId),
    [moduleId, snapshot.lastEvaluatedAtMs, mod.metrics.commitsCount, nowTickMs],
  );

  const policyDirtyKeys = useMemo(() => {
    const keys: Array<keyof ModulePolicy> = [
      'density',
      'motionMode',
      'collapseSecondaryPanels',
      'tickThrottleMs',
      'renderWindowSize',
      'streamFlushMs',
      'prewarmWebGpu',
      'maxPayloadChars',
    ];
    return keys.filter((k) => String(draftPolicy[k]) !== String(mod.policy[k]));
  }, [draftPolicy, mod.policy]);

  const filteredModules = useMemo(() => {
    const q = fleetSearch.trim().toLowerCase();
    if (!q) return STUDIO_MODULE_IDS;
    return STUDIO_MODULE_IDS.filter((id) => {
      const d = STUDIO_MODULE_REGISTRY[id];
      return (
        d.label.toLowerCase().includes(q) ||
        d.shortLabel.toLowerCase().includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [fleetSearch]);

  if (!open) return null;

  const activeRelease = snapshot.releases[0];
  const canaryTotalMs = mod.canary
    ? Math.max(1000, mod.canary.expiresAtMs - mod.canary.startedAtMs)
    : snapshot.canaryWindowSec * 1000;
  const canaryRemainingMs = mod.canary?.active
    ? Math.max(0, mod.canary.expiresAtMs - nowTickMs)
    : 0;
  const canaryRemainingSec = Math.ceil(canaryRemainingMs / 1000);
  const canaryProgressPct = mod.canary?.active
    ? Math.min(100, Math.max(0, ((canaryTotalMs - canaryRemainingMs) / canaryTotalMs) * 100))
    : 0;

  const allModuleHistory = snapshot.releases.flatMap((rel) =>
    rel.changes
      .filter((c) => c.moduleId === moduleId)
      .map((c) => ({ rel, change: c })),
  );
  const moduleHistory = allModuleHistory.slice(0, 3);

  const commitBudgetPct = Math.min(
    100,
    Math.round((mod.metrics.p95CommitMs / Math.max(1, desc.commitBudgetMs)) * 100),
  );

  const isModuleAutoActive = mod.autoEvolveEnabled && snapshot.autoEvolveEnabled;

  const handleRunProbe = (kind: DiagnosticProbeKind) => {
    const res = jepaModuleEvolution.injectDiagnosticProbe(moduleId, kind);
    setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
  };

  const handleApplyPolicyDraft = () => {
    const res = jepaModuleEvolution.updateModulePolicy(moduleId, draftPolicy);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Policy update rejected.' });
      return;
    }
    if (res.changesCount === 0) {
      setNotice({ tone: 'ok', text: 'No policy changes to apply.' });
      return;
    }
    setNotice({
      tone: 'ok',
      text: `Applied ${res.changesCount} policy ${res.changesCount === 1 ? 'change' : 'changes'} (${res.release?.versionLabel ?? 'sealed'}).`,
    });
  };

  const handleResetModuleDefaults = () => {
    const res = jepaModuleEvolution.updateModulePolicy(
      moduleId,
      desc.defaultPolicy,
      `Restored certified baseline defaults for ${desc.label}.`,
    );
    if (res.ok) {
      setDraftPolicy(desc.defaultPolicy);
      setNotice({
        tone: 'ok',
        text:
          res.changesCount > 0
            ? `Restored ${desc.shortLabel} defaults (${res.release?.versionLabel ?? 'sealed'}).`
            : `${desc.shortLabel} is already at baseline defaults.`,
      });
    }
  };

  const handleServerCycle = async () => {
    if (serverCyclePending) return;
    setServerCyclePending(true);
    const res = await jepaModuleEvolution.triggerBackendEvolutionCycle();
    setServerCyclePending(false);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Server check failed.' });
    } else {
      setNotice({
        tone: 'ok',
        text:
          res.changesCount > 0
            ? `Server JEPA recorded ${res.changesCount} tuning update${res.changesCount === 1 ? '' : 's'}.`
            : 'All 5 API domains nominal within guardrails.',
      });
    }
  };

  const statusToneClass =
    mod.status === 'nominal'
      ? 'text-emerald-400'
      : mod.status === 'canary' || mod.status === 'adapting'
        ? 'text-amber-300'
        : mod.status === 'contained'
          ? 'text-rose-400'
          : 'text-[#8E94A4]';

  return (
    <div
      className="wb-jepa-backdrop fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="JEPA Module Inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="wb-jepa-drawer flex h-full w-full max-w-[448px] flex-col text-[#F4F5F7]">
        {/* Ambient Drifting Gradient Blurs (Grid-Free Glass Backdrop) */}
        <div aria-hidden="true" className="wb-jepa-blur-a" />
        <div aria-hidden="true" className="wb-jepa-blur-b" />

        {/* Compact Frosted Header: Meta + Module Switcher + Unified Segmented Tabs */}
        <header className="relative z-10 shrink-0 border-b border-white/[0.08] bg-[#10121A]/55 px-4 pt-3.5 pb-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-[#8E95A7]">
              <span className="truncate font-semibold text-white">JEPA Inspector</span>
              <span className="text-white/20">·</span>
              <span className="text-[#ff7a3d]">{activeRelease?.versionLabel ?? 'v1.0.1'}</span>
              <span className="text-white/20">·</span>
              <span className={statusToneClass}>{mod.status}</span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close JEPA inspector"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-[#9BA1B0] transition-colors hover:border-white/[0.12] hover:bg-white/[0.07] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Module Selector + Direct Jump */}
          <div className="flex items-center gap-2">
            <select
              aria-label="Select studio module to inspect"
              value={moduleId}
              onChange={(e) => onSelectModule(e.target.value as StudioModuleId)}
              title={desc.description}
              className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.1] bg-[#161923]/85 px-2.5 py-1.5 font-display text-[13px] font-semibold text-white transition-colors hover:border-white/[0.2] focus:border-[#ff4d00]/70 focus:outline-none"
            >
              {STUDIO_MODULE_IDS.map((id) => (
                <option key={id} value={id} className="bg-[#12141B] text-white">
                  {MODULE_DISPLAY_NAMES[id]} · Gen {snapshot.modules[id].generation}
                </option>
              ))}
            </select>

            {onNavigateModule && (
              <button
                type="button"
                onClick={() => {
                  onNavigateModule(moduleId);
                  onClose();
                }}
                title={`Switch workspace to ${desc.label}`}
                className="wb-jepa-card wb-jepa-card--interactive inline-flex h-[34px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#D6DAE4] hover:text-white whitespace-nowrap"
              >
                <span className="relative z-10 inline-flex items-center gap-1">
                  <span>Open</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#ff6e30]" />
                </span>
              </button>
            )}
          </div>

          {/* Segmented Navigation + Releases Trigger */}
          <div className="flex items-center justify-between gap-2">
            <nav
              aria-label="JEPA Inspector views"
              className="no-scrollbar inline-flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D13]/80 p-0.5 text-[11px] font-medium"
            >
              {(
                [
                  { id: 'telemetry', label: 'Overview', icon: Activity },
                  { id: 'hilbert', label: 'Hilbert 3b', icon: Sparkles },
                  { id: 'chains', label: 'Chains', icon: Command },
                  { id: 'policy', label: 'Policy', icon: Sliders },
                  { id: 'fleet', label: 'Fleet', icon: Cpu },
                ] as const
              ).map(({ id, label, icon: TabIcon }) => {
                const active = view === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setView(id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1F2330] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                        : 'text-[#8D93A3] hover:text-white'
                    }`}
                  >
                    <TabIcon className={`h-3 w-3 ${active ? 'text-[#ff6e30]' : ''}`} />
                    <span>{label}</span>
                    {id === 'policy' && policyDirtyKeys.length > 0 && (
                      <span className="font-mono text-[9.5px] text-[#ff7a3d]">
                        ·{policyDirtyKeys.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenReleases();
              }}
              className="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-[#ff7a3d] transition-colors hover:text-[#ff9c6e] whitespace-nowrap"
            >
              <History className="h-3 w-3" />
              <span>{snapshot.releases.length}</span>
            </button>
          </div>
        </header>

        {/* Main Panel Body — Engineered to Fit Cleanly Above the Fold */}
        <div className="relative z-10 flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
          {notice && (
            <div
              className={`wb-jepa-tab-enter flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11.5px] ${
                notice.tone === 'err'
                  ? 'border-rose-500/35 bg-rose-500/[0.1] text-rose-200'
                  : 'border-emerald-500/30 bg-emerald-500/[0.1] text-emerald-200'
              }`}
            >
              <span className="truncate">{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="shrink-0 text-white/60 transition-colors hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 1: OVERVIEW (COMPACT ABOVE-THE-FOLD WORKFLOW)               */}
          {/* =============================================================== */}
          {view === 'telemetry' && (
            <div key="tab-overview" className="wb-jepa-tab-enter space-y-3">
              {/* Single-Line Proof Strip (Tooltip keeps full module description) */}
              <div
                title={desc.description}
                className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-[#8F96A8]"
              >
                <span>
                  OOD <strong className="text-white">{mod.oodBeforeQ15}</strong>→
                  <strong className="text-emerald-400">{mod.oodAfterQ15}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <span className={mod.ibpVerified ? 'text-emerald-400' : 'text-rose-400'}>
                    IBP {mod.ibpVerified ? '✓' : '✕'}
                  </span>
                  <span className="text-white/20">·</span>
                  <span className={mod.freivaldsPassed ? 'text-emerald-400' : 'text-rose-400'}>
                    Freivalds {mod.freivaldsPassed ? '✓' : '✕'}
                  </span>
                </div>
              </div>

              {/* Active Canary Watch Bar (Appears only during 20s canary window) */}
              {mod.canary?.active && (
                <div className="wb-jepa-card wb-jepa-card--active p-3 text-xs space-y-2">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[11px] text-amber-300">
                    <span>
                      Canary · <strong className="text-white">{mod.canary.parameter}</strong>{' '}
                      <span className="text-[#9AA1B2]">
                        ({mod.canary.previousValue}→{mod.canary.promotedValue})
                      </span>
                    </span>
                    <span className="tabular-nums font-semibold">{canaryRemainingSec}s</span>
                  </div>
                  <div className="relative z-10 h-1.5 w-full overflow-hidden rounded-full bg-black/45">
                    <div
                      className="h-full bg-gradient-to-r from-[#ff4d00] to-amber-400 transition-[width] duration-500"
                      style={{ width: `${canaryProgressPct}%` }}
                    />
                  </div>
                  <div className="relative z-10 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (jepaModuleEvolution.forcePromoteCanary(moduleId)) {
                          setNotice({ tone: 'ok', text: `Locked in ${mod.canary?.parameter}.` });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500"
                    >
                      <Check className="h-3 w-3" />
                      Lock In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (jepaModuleEvolution.abortCanary(moduleId)) {
                          setNotice({ tone: 'ok', text: `Reverted ${desc.shortLabel} canary.` });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition-colors hover:bg-rose-500/20"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Revert
                    </button>
                  </div>
                </div>
              )}

              {/* Unified Single-Row Action Bar (1 Dominant CTA + 3 Sleek Glass Actions) */}
              <div className="grid grid-cols-[1.35fr_1fr_1fr_1fr] gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const res = jepaModuleEvolution.runManualEvolutionCycle(moduleId);
                    setNotice({
                      tone: 'ok',
                      text: res.release
                        ? `Evolved ${desc.shortLabel} → Canary (${res.release.versionLabel})`
                        : `${desc.shortLabel} already optimal.`,
                    });
                  }}
                  className="wb-orange-cta inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-white whitespace-nowrap transition-transform active:scale-[0.98]"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                  <span>Evolve</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !mod.autoEvolveEnabled;
                    jepaModuleEvolution.setModuleAutoEvolve(moduleId, next);
                    setNotice({
                      tone: 'ok',
                      text: next
                        ? `Resumed auto-evolve for ${desc.shortLabel}.`
                        : `Paused auto-evolve for ${desc.shortLabel}.`,
                    });
                  }}
                  title={isModuleAutoActive ? 'Pause module evolution' : 'Resume module evolution'}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[#D6DAE4] hover:text-white whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    {isModuleAutoActive ? (
                      <>
                        <Pause className="h-3 w-3 text-[#ff7a3d]" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 text-emerald-400" />
                        <span>Resume</span>
                      </>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!mod.previousPolicy}
                  onClick={() => {
                    const ok = jepaModuleEvolution.rollbackModuleGeneration(moduleId);
                    if (ok) {
                      setNotice({ tone: 'ok', text: `Rolled back ${desc.shortLabel}.` });
                    }
                  }}
                  title="Rollback to previous generation"
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-9 items-center justify-center gap-1 rounded-lg px-2 text-[11.5px] font-medium text-[#D6DAE4] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <RotateCcw className="h-3 w-3 text-[#9AA2B5]" />
                    <span>Undo</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const rel = jepaModuleEvolution.createManualBackup(
                      `Pinned checkpoint from ${desc.shortLabel}`,
                    );
                    setNotice({ tone: 'ok', text: `Pinned backup ${rel.versionLabel}.` });
                  }}
                  title="Pin encrypted local checkpoint"
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-9 items-center justify-center gap-1 rounded-lg px-2 text-[11.5px] font-medium text-[#D6DAE4] hover:text-white whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <Archive className="h-3 w-3 text-[#9AA2B5]" />
                    <span>Backup</span>
                  </span>
                </button>
              </div>

              {/* Live Telemetry Glass Card (Sparklines + 4-Stat Strip) */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">Telemetry</h3>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#858B9D]">
                    Load <strong className="text-white">{commitBudgetPct}%</strong>
                  </span>
                </div>

                <div className="wb-jepa-card">
                  <div className="relative z-10 grid grid-cols-2 divide-x divide-white/[0.06]">
                    <CompactSparkline
                      values={series.commits}
                      threshold={desc.commitBudgetMs}
                      stroke={mod.metrics.p95CommitMs > desc.commitBudgetMs ? '#ff6e30' : '#34D399'}
                      label="Commit p95"
                      currentText={`${mod.metrics.p95CommitMs}ms`}
                      subText={`/ ${desc.commitBudgetMs}ms`}
                    />
                    <CompactSparkline
                      values={series.frameDeltas}
                      threshold={24}
                      stroke={mod.metrics.avgFrameDeltaMs > 24 ? '#ff6e30' : '#CBD5E1'}
                      label="Frame Δ"
                      currentText={`${mod.metrics.avgFrameDeltaMs}ms`}
                      subText={`${mod.metrics.droppedFrames} drops`}
                    />
                  </div>
                  <div className="relative z-10 grid grid-cols-4 divide-x divide-white/[0.06] border-t border-white/[0.07] bg-[#0D0F16]/60 font-mono text-[10.5px] tabular-nums">
                    <div className="px-2.5 py-2">
                      <div className="text-[9.5px] text-[#7D8496]">Overflow</div>
                      <div className="mt-0.5 font-semibold text-white">{mod.metrics.overflowEvents}</div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="text-[9.5px] text-[#7D8496]">Faults</div>
                      <div className="mt-0.5 font-semibold text-white">{mod.metrics.errorBoundaryRecoveries}</div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="text-[9.5px] text-[#7D8496]">GPU Warm</div>
                      <div className="mt-0.5 font-semibold text-emerald-400">{mod.metrics.gpuWarmHitRatePct}%</div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="text-[9.5px] text-[#7D8496]">Blocked</div>
                      <div className="mt-0.5 font-semibold text-white">{mod.metrics.sanitizerBlocks}</div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Quick Self-Healing Probes */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">Quick Probes</h3>
                  <span className="font-mono text-[10.5px] text-[#7E8598]">Test self-healing</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleRunProbe('latency_spike')}
                    title="Inject a commit latency spike to test JEPA auto-tuning"
                    className="wb-jepa-card wb-jepa-card--interactive px-2.5 py-2 text-left"
                  >
                    <div className="relative z-10 flex items-center gap-1.5 text-[11.5px] font-medium text-white">
                      <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>Latency</span>
                    </div>
                    <div className="relative z-10 mt-0.5 truncate text-[10.5px] text-[#8E95A7]">
                      Commit spike
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunProbe('layout_overflow')}
                    title="Simulate layout overflow to test density compaction"
                    className="wb-jepa-card wb-jepa-card--interactive px-2.5 py-2 text-left"
                  >
                    <div className="relative z-10 flex items-center gap-1.5 text-[11.5px] font-medium text-white">
                      <Zap className="h-3.5 w-3.5 shrink-0 text-[#ff6e30]" />
                      <span>Layout</span>
                    </div>
                    <div className="relative z-10 mt-0.5 truncate text-[10.5px] text-[#8E95A7]">
                      UI clip
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunProbe('payload_threat')}
                    title="Simulate payload burst to verify immutable sanitizer floor"
                    className="wb-jepa-card wb-jepa-card--interactive px-2.5 py-2 text-left"
                  >
                    <div className="relative z-10 flex items-center gap-1.5 text-[11.5px] font-medium text-white">
                      <Zap className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span>Security</span>
                    </div>
                    <div className="relative z-10 mt-0.5 truncate text-[10.5px] text-[#8E95A7]">
                      Payload burst
                    </div>
                  </button>
                </div>
              </section>

              {/* Compact Recent Changes (Max 3 Above the Fold) */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">Recent Changes</h3>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#7E8598]">
                    {formatAge(mod.lastEvolvedAtMs)}
                  </span>
                </div>

                {moduleHistory.length === 0 ? (
                  <div className="wb-jepa-card px-3 py-2.5 text-[11.5px] text-[#8E95A7]">
                    <span className="relative z-10">
                      Nominal. Click <strong className="text-white">Evolve</strong> or run a probe above to see live updates.
                    </span>
                  </div>
                ) : (
                  <div className="wb-jepa-card divide-y divide-white/[0.06]">
                    {moduleHistory.map(({ rel, change }, idx) => (
                      <div
                        key={`${rel.id}_${idx}`}
                        title={change.reason}
                        className="relative z-10 px-3 py-2 text-[11.5px] transition-colors hover:bg-white/[0.025]"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                          <span className="truncate">
                            <span className="text-[#ff7a3d]">{rel.versionLabel}</span>
                            <span className="mx-1.5 text-white/20">·</span>
                            <span className="text-[#C8D0E0]">{change.parameter}</span>
                          </span>
                          <span className="shrink-0 text-white">
                            <span className="text-[#858B9D]">{change.beforeValue}</span>
                            <span className="mx-1 text-[#ff6e30]">→</span>
                            <span>{change.afterValue}</span>
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[#8E95A7]">
                          {change.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB: HILBERT-SPACE PREDICTOR & ZEPTOVERSE 3-BIT FREE-WILL VAULT */}
          {/* =============================================================== */}
          {view === 'hilbert' && (
            <div key="tab-hilbert" className="wb-jepa-tab-enter space-y-3">
              {/* Unboxed Tabular Hilbert Metrics */}
              <div className="wb-jepa-card grid grid-cols-4 divide-x divide-white/[0.06] font-mono text-[10.5px] tabular-nums">
                <div className="relative z-10 px-2.5 py-2">
                  <div className="text-[9.5px] text-[#7D8496]">Fidelity</div>
                  <div className="mt-0.5 font-semibold text-emerald-300">
                    {hilbert.hilbertFidelityPct.toFixed(1)}%
                  </div>
                </div>
                <div className="relative z-10 px-2.5 py-2">
                  <div className="text-[9.5px] text-[#7D8496]">3-Bit Saved</div>
                  <div className="mt-0.5 font-semibold text-white">
                    {hilbert.bandwidthSavedPct.toFixed(1)}%
                  </div>
                </div>
                <div className="relative z-10 px-2.5 py-2">
                  <div className="text-[9.5px] text-[#7D8496]">Phase Δ</div>
                  <div className="mt-0.5 font-semibold text-[#DCE2EE]">
                    {hilbert.meanPhaseDriftDeg.toFixed(1)}°
                  </div>
                </div>
                <div className="relative z-10 px-2.5 py-2">
                  <div className="text-[9.5px] text-[#7D8496]">Silent Ticks</div>
                  <div className="mt-0.5 font-semibold text-[#FF7A3D]">
                    {hilbert.totalSilentTicksSkipped}
                  </div>
                </div>
              </div>

              {/* Interactive SVG Hilbert-Space Complex Unit Disk */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8E95A7]">
                  <span className="font-semibold text-[#D8DCE6]">Q15 Complex Hilbert Manifold</span>
                  <span className="tabular-nums">{hilbert.activeChannelCount} channels · ε={hilbert.epsQ15}</span>
                </div>
                <div className="wb-jepa-card p-3">
                  <div className="relative z-10 flex items-center gap-3">
                    <svg
                      viewBox="0 0 180 180"
                      className="h-36 w-36 shrink-0"
                      role="img"
                      aria-label="Hilbert-space Q15 complex phase constellation"
                    >
                      <circle cx="90" cy="90" r="78" fill="rgba(9,11,17,0.75)" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                      <circle cx="90" cy="90" r="52" fill="none" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                      <circle cx="90" cy="90" r="26" fill="none" stroke="rgba(255,255,255,0.06)" strokeDasharray="2 3" />
                      <line x1="12" y1="90" x2="168" y2="90" stroke="rgba(255,255,255,0.08)" />
                      <line x1="90" y1="12" x2="90" y2="168" stroke="rgba(255,255,255,0.08)" />
                      {hilbert.channels.slice(0, 18).map((ch) => {
                        const px = 90 + (ch.predReQ15 / 32768) * 72;
                        const py = 90 - (ch.predImQ15 / 32768) * 72;
                        const ax = 90 + (ch.actualReQ15 / 32768) * 72;
                        const ay = 90 - (ch.actualImQ15 / 32768) * 72;
                        const color =
                          ch.kind === 'mesh_node'
                            ? '#FF7A3D'
                            : ch.kind === 'entanglement_cut'
                              ? '#34D399'
                              : ch.kind === 'circuit'
                                ? '#60A5FA'
                                : '#94A3B8';
                        return (
                          <g key={ch.id}>
                            {!ch.silent && (
                              <line
                                x1={px}
                                y1={py}
                                x2={ax}
                                y2={ay}
                                stroke="#FF4D00"
                                strokeWidth="1.4"
                                strokeDasharray="2 2"
                              />
                            )}
                            <circle cx={px} cy={py} r="2.2" fill="none" stroke={color} strokeOpacity="0.65" />
                            <circle cx={ax} cy={ay} r={ch.silent ? 2.6 : 4} fill={ch.silent ? color : '#FF4D00'}>
                              <title>{`${ch.label} (${ch.silent ? '0-bit silent' : `free-will c=${ch.codeRe}/${ch.codeIm}`})`}</title>
                            </circle>
                          </g>
                        );
                      })}
                    </svg>
                    <div className="min-w-0 flex-1 space-y-1.5 font-mono text-[10px] text-[#9BA1B0]">
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#FF7A3D]" />
                        <span>Mesh QPU patches</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        <span>Entanglement cuts</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-sky-400" />
                        <span>Circuit observable</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-slate-400" />
                        <span>Studio modules</span>
                      </div>
                      <div className="border-t border-white/[0.07] pt-1.5 text-[9.5px] text-[#787F92]">
                        Strict 3-Bit Free-Will Gate: expected channels emit 0B wire &amp; 0B disk.
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Live Threshold & Rhythm Controls */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="wb-jepa-card px-3 py-2">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <span className="text-[#9BA2B4]">Free-Will ε</span>
                    <span className="font-semibold text-[#ff7a3d]">{hilbert.epsQ15} Q15</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Hilbert free-will epsilon threshold Q15"
                    min={16}
                    max={1024}
                    step={16}
                    value={hilbert.epsQ15}
                    onChange={(e) => hilbertJepaController.setEnvelope(Number(e.target.value))}
                    className="relative z-10 mt-1.5 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                  />
                </div>

                <div className="wb-jepa-card flex items-center justify-between gap-2 px-3 py-2">
                  <div className="relative z-10 min-w-0">
                    <div className="text-[11px] font-medium text-white">Rhythm Silencing</div>
                    <div className="truncate font-mono text-[9.5px] text-[#7E8598]">
                      0-bit periodic drift
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => hilbertJepaController.setRhythmSilencing(!hilbert.rhythmSilencingEnabled)}
                    className={`relative z-10 shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                      hilbert.rhythmSilencingEnabled
                        ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.12] bg-[#0D0F14] text-[#8E95A7]'
                    }`}
                  >
                    {hilbert.rhythmSilencingEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void hilbertJepaController.executeCommandChain(
                      'Inject Unexpected Move',
                      [
                        {
                          id: `inj_${Date.now()}`,
                          command: 'inject_freewill_anomaly',
                          label: 'Inject Unexpected Free-Will Move',
                          detail: 'Perturb Hilbert phase > ε',
                        },
                      ],
                      'manual',
                    );
                    setNotice({ tone: 'ok', text: 'Injected unexpected free-will move (> ε).' });
                  }}
                  className="wb-orange-cta inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-white whitespace-nowrap"
                >
                  <Zap className="h-3 w-3 shrink-0" />
                  <span>Inject Move</span>
                </button>

                <button
                  type="button"
                  disabled={sealingZk}
                  onClick={async () => {
                    setSealingZk(true);
                    const res = await hilbertJepaController.sealGroth16Receipt();
                    setSealingZk(false);
                    setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                  }}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#D6DAE4] hover:text-white whitespace-nowrap disabled:opacity-50"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    <span>{sealingZk ? 'Proving…' : `Seal ZK (${hilbert.pendingZkTransitionsCount})`}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([hilbertJepaController.exportZeptoVaultJson()], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `workbenchq-zepto-3bit-vault-${Date.now()}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    setNotice({ tone: 'ok', text: 'Exported Zeptoverse 3-Bit Vault JSON.' });
                  }}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#D6DAE4] hover:text-white whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <Download className="h-3 w-3 text-[#9AA2B5]" />
                    <span>Export 3b</span>
                  </span>
                </button>
              </div>

              {hilbert.lastZkReceiptNote && (
                <div className="rounded-lg border border-white/[0.08] bg-[#0D0F14] px-3 py-2 font-mono text-[10.5px] text-[#C8D0E0]">
                  ZK Receipt: {hilbert.lastZkReceiptNote}
                </div>
              )}

              {/* Zeptoverse 3-Bit Free-Will Vault Frames */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">
                    Zeptoverse 3-Bit Save Vault ({hilbert.vaultFrames.length})
                  </h3>
                  <span className="font-mono text-[10px] tabular-nums text-[#7E8598]">
                    Codes 1..7 only
                  </span>
                </div>
                {hilbert.vaultFrames.length === 0 ? (
                  <div className="wb-jepa-card px-3 py-2.5 text-[11px] text-[#8E95A7]">
                    <span className="relative z-10">
                      0 frames saved — workspace is 100% predicted (0 bytes written). Click{' '}
                      <strong className="text-white">Inject Move</strong> to observe a 3-bit free-will frame.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {hilbert.vaultFrames.slice(0, 6).map((frame) => {
                      const decoded = decodeFrameCodesForDisplay(frame).slice(0, 6);
                      return (
                        <div key={frame.id} className="wb-jepa-card px-3 py-2 font-mono text-[10.5px] tabular-nums">
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <span className="truncate text-white">
                              #{frame.seq} · {frame.emittedCount}×3b ({frame.zeptoWireBytes}B / {frame.denseBaselineBytes}B)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const res = hilbertJepaController.restoreZeptoFrame(frame.id);
                                setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                              }}
                              className="shrink-0 rounded border border-white/[0.12] bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#DCE2EE] hover:border-[#FF4D00]/55 hover:text-white"
                            >
                              Restore
                            </button>
                          </div>
                          <div className="relative z-10 mt-1 flex flex-wrap items-center gap-x-2 text-[9.5px] text-[#8B91A2]">
                            <span className="text-emerald-300">-{frame.compressionSavedPct}% wire</span>
                            <span>·</span>
                            <span>Fidelity {frame.hilbertFidelityPct.toFixed(1)}%</span>
                            <span>·</span>
                            <span>ZK: {frame.zkStatus}</span>
                          </div>
                          {decoded.length > 0 && (
                            <div className="relative z-10 mt-1.5 flex flex-wrap gap-1 text-[9.5px] text-[#FF9B6B]">
                              {decoded.map((d, i) => (
                                <span
                                  key={`${frame.id}_${i}`}
                                  className="rounded border border-[#FF4D00]/25 bg-[#FF4D00]/10 px-1.5 py-0.5"
                                >
                                  ch{d.compIdx}:c{d.code3} ({d.decodedQ15 >= 0 ? `+${d.decodedQ15}` : d.decodedQ15})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB: CROSS-APP CHAINS, KILL-SWITCH & REVERSIBLE UNDO TRAIL      */}
          {/* =============================================================== */}
          {view === 'chains' && (
            <div key="tab-chains" className="wb-jepa-tab-enter space-y-3">
              {/* Kill-Switch & Autopilot Card */}
              <div className="wb-jepa-card flex items-center justify-between gap-2 px-3 py-2.5">
                <div className="relative z-10 min-w-0">
                  <div className="text-xs font-semibold text-white">
                    {hilbert.killSwitchEngaged ? 'Kill-Switch Engaged' : 'Full Autopilot Active'}
                  </div>
                  <div className="truncate text-[10.5px] text-[#8E95A7]">
                    {hilbert.lastAutopilotNote ?? 'Instant halt stops autopilot, chains, evolution & Agent Army.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const engaged = hilbertJepaController.toggleKillSwitch();
                    setNotice({
                      tone: engaged ? 'err' : 'ok',
                      text: engaged ? 'Atomic Kill-Switch engaged.' : 'Autopilot resumed.',
                    });
                  }}
                  className={`relative z-10 inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    hilbert.killSwitchEngaged
                      ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                      : 'border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                  }`}
                >
                  {hilbert.killSwitchEngaged ? <Play className="h-3 w-3" /> : <OctagonX className="h-3 w-3" />}
                  <span>{hilbert.killSwitchEngaged ? 'Resume' : 'Kill-Switch'}</span>
                </button>
              </div>

              {/* Open Cmd+J Command Chainer */}
              {onOpenCommandConsole && (
                <button
                  type="button"
                  onClick={onOpenCommandConsole}
                  className="wb-orange-cta flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-white"
                >
                  <Command className="h-3.5 w-3.5" />
                  <span>Open Universal Command Chainer (⌘J)</span>
                </button>
              )}

              {/* Quick Curated Multi-Studio Recipes */}
              <section className="space-y-1.5">
                <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">Quick Cross-App Recipes</h3>
                <div className="space-y-1.5">
                  {COMMAND_CHAIN_RECIPES.map((recipe) => (
                    <button
                      key={recipe.id}
                      type="button"
                      onClick={async () => {
                        const res = await hilbertJepaController.executeCommandChain(
                          recipe.title,
                          recipe.steps,
                          'chain',
                        );
                        setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                      }}
                      className="wb-jepa-card wb-jepa-card--interactive w-full px-3 py-2 text-left"
                    >
                      <div className="relative z-10 flex items-center justify-between gap-2 text-[11.5px] font-medium text-white">
                        <span className="truncate">{recipe.title}</span>
                        <span className="shrink-0 font-mono text-[10px] text-[#FF7A3D]">
                          {recipe.steps.length} steps
                        </span>
                      </div>
                      <div className="relative z-10 mt-0.5 truncate text-[10.5px] text-[#8E95A7]">
                        {recipe.summary}
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Reversible Undo Trail */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">
                    Reversible Undo Trail ({hilbert.undoTrail.filter((u) => !u.reverted).length})
                  </h3>
                  {hilbert.undoTrail.some((u) => !u.reverted) && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = hilbertJepaController.undoLastMove();
                        setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                      }}
                      className="font-mono text-[10.5px] text-[#FF7A3D] hover:text-[#ff9c6e]"
                    >
                      Undo Latest
                    </button>
                  )}
                </div>
                {hilbert.undoTrail.length === 0 ? (
                  <div className="wb-jepa-card px-3 py-2.5 text-[11px] text-[#8E95A7]">
                    <span className="relative z-10">
                      No JEPA actions executed yet. Every autopilot, chain, and chat action records a reversible rollback here.
                    </span>
                  </div>
                ) : (
                  <div className="wb-jepa-card divide-y divide-white/[0.06]">
                    {hilbert.undoTrail.slice(0, 10).map((entry) => (
                      <div key={entry.id} className="relative z-10 flex items-start justify-between gap-2 px-3 py-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#8B91A2]">
                            <span className="uppercase text-[#FF7A3D]">{entry.source}</span>
                            <span>·</span>
                            <span>{formatAge(entry.atMs)}</span>
                            {entry.reverted && (
                              <>
                                <span>·</span>
                                <span className="text-emerald-400">Reverted</span>
                              </>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-medium text-white">{entry.label}</div>
                          <div className="truncate text-[10.5px] text-[#8E95A7]">{entry.detail}</div>
                        </div>
                        {!entry.reverted && (
                          <button
                            type="button"
                            onClick={() => {
                              const res = hilbertJepaController.undoEntry(entry.id);
                              setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-white/[0.12] bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-[#DCE2EE] hover:border-[#FF4D00]/55 hover:text-white"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: POLICY & 8D GENOME (COMPACT 2-COL SLIDERS)               */}
          {/* =============================================================== */}
          {view === 'policy' && (
            <div key="tab-policy" className="wb-jepa-tab-enter space-y-3">
              {/* Header + Reset */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">Policy Controls</h3>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                    <Lock className="h-2.5 w-2.5" />
                    Sanitizer locked
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleResetModuleDefaults}
                  className="font-mono text-[10.5px] text-[#8E95A7] transition-colors hover:text-white"
                >
                  Reset defaults
                </button>
              </div>

              {/* 4 Compact Toggle Rows */}
              <div className="wb-jepa-card divide-y divide-white/[0.06] text-xs">
                <div className="relative z-10 flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-[11.5px] text-[#D8DCE6]" title="density">
                    Density
                  </span>
                  <div className="flex items-center gap-0.5 rounded-md border border-white/[0.07] bg-[#0D0F16] p-0.5 font-mono text-[10.5px]">
                    {(['comfortable', 'compact'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDraftPolicy((p) => ({ ...p, density: opt }))}
                        className={`rounded px-2 py-0.5 capitalize transition-colors ${
                          draftPolicy.density === opt
                            ? 'bg-[#ff4d00] text-white'
                            : 'text-[#8E95A7] hover:text-white'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative z-10 flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-[11.5px] text-[#D8DCE6]" title="motionMode">
                    Motion
                  </span>
                  <div className="flex items-center gap-0.5 rounded-md border border-white/[0.07] bg-[#0D0F16] p-0.5 font-mono text-[10.5px]">
                    {(['normal', 'reduced'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDraftPolicy((p) => ({ ...p, motionMode: opt }))}
                        className={`rounded px-2 py-0.5 capitalize transition-colors ${
                          draftPolicy.motionMode === opt
                            ? 'bg-[#ff4d00] text-white'
                            : 'text-[#8E95A7] hover:text-white'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative z-10 flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-[11.5px] text-[#D8DCE6]" title="collapseSecondaryPanels">
                    Side Panels
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftPolicy((p) => ({
                        ...p,
                        collapseSecondaryPanels: !p.collapseSecondaryPanels,
                      }))
                    }
                    className={`rounded-md border px-2.5 py-0.5 font-mono text-[10.5px] transition-colors ${
                      draftPolicy.collapseSecondaryPanels
                        ? 'border-[#ff4d00]/50 bg-[#ff4d00]/15 text-[#ff8a4c]'
                        : 'border-white/[0.1] bg-[#0D0F16] text-[#9AA1B2] hover:text-white'
                    }`}
                  >
                    {draftPolicy.collapseSecondaryPanels ? 'Auto-fold' : 'Expanded'}
                  </button>
                </div>

                <div className="relative z-10 flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-[11.5px] text-[#D8DCE6]" title="prewarmWebGpu">
                    WebGPU Warmup
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftPolicy((p) => ({ ...p, prewarmWebGpu: !p.prewarmWebGpu }))
                    }
                    className={`rounded-md border px-2.5 py-0.5 font-mono text-[10.5px] transition-colors ${
                      draftPolicy.prewarmWebGpu
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.1] bg-[#0D0F16] text-[#9AA1B2] hover:text-white'
                    }`}
                  >
                    {draftPolicy.prewarmWebGpu ? 'Priority' : 'Lazy'}
                  </button>
                </div>
              </div>

              {/* 2×2 Numeric Guardrail Sliders */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="wb-jepa-card px-3 py-2" title="tickThrottleMs [60–400]">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <span className="text-[#9BA2B4]">Throttle</span>
                    <span className="font-semibold text-[#ff7a3d]">{draftPolicy.tickThrottleMs}ms</span>
                  </div>
                  <input
                    type="range"
                    aria-label="tickThrottleMs"
                    min={60}
                    max={400}
                    step={10}
                    value={draftPolicy.tickThrottleMs}
                    onChange={(e) =>
                      setDraftPolicy((p) => ({ ...p, tickThrottleMs: Number(e.target.value) }))
                    }
                    className="relative z-10 mt-1.5 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                  />
                </div>

                <div className="wb-jepa-card px-3 py-2" title="renderWindowSize [12–120]">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <span className="text-[#9BA2B4]">Window</span>
                    <span className="font-semibold text-[#ff7a3d]">{draftPolicy.renderWindowSize} rows</span>
                  </div>
                  <input
                    type="range"
                    aria-label="renderWindowSize"
                    min={12}
                    max={120}
                    step={4}
                    value={draftPolicy.renderWindowSize}
                    onChange={(e) =>
                      setDraftPolicy((p) => ({ ...p, renderWindowSize: Number(e.target.value) }))
                    }
                    className="relative z-10 mt-1.5 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                  />
                </div>

                <div className="wb-jepa-card px-3 py-2" title="streamFlushMs [16–120]">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <span className="text-[#9BA2B4]">Flush</span>
                    <span className="font-semibold text-[#ff7a3d]">{draftPolicy.streamFlushMs}ms</span>
                  </div>
                  <input
                    type="range"
                    aria-label="streamFlushMs"
                    min={16}
                    max={120}
                    step={4}
                    value={draftPolicy.streamFlushMs}
                    onChange={(e) =>
                      setDraftPolicy((p) => ({ ...p, streamFlushMs: Number(e.target.value) }))
                    }
                    className="relative z-10 mt-1.5 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                  />
                </div>

                <div className="wb-jepa-card px-3 py-2" title="maxPayloadChars [2k–24k]">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <span className="text-[#9BA2B4]">Payload</span>
                    <span className="font-semibold text-[#ff7a3d]">
                      {(draftPolicy.maxPayloadChars / 1000).toFixed(1)}k
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="maxPayloadChars"
                    min={2000}
                    max={24000}
                    step={500}
                    value={draftPolicy.maxPayloadChars}
                    onChange={(e) =>
                      setDraftPolicy((p) => ({ ...p, maxPayloadChars: Number(e.target.value) }))
                    }
                    className="relative z-10 mt-1.5 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                  />
                </div>
              </div>

              {/* Sticky Unsaved Changes Apply Bar */}
              {policyDirtyKeys.length > 0 && (
                <div className="wb-jepa-card wb-jepa-card--active flex items-center justify-between gap-2 px-3 py-2">
                  <span className="relative z-10 font-mono text-[11px] text-[#ffb085]">
                    {policyDirtyKeys.length} unsaved
                  </span>
                  <div className="relative z-10 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDraftPolicy(mod.policy)}
                      className="rounded-md border border-white/[0.14] px-2.5 py-1 text-[11px] text-[#D6DAE4] transition-colors hover:text-white"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyPolicyDraft}
                      className="wb-orange-cta rounded-md px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      Apply &amp; Seal
                    </button>
                  </div>
                </div>
              )}

              {/* Compact 2-Column 8D Q15 Genome */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold text-[#D8DCE6]">Q15 Genome (8D)</h3>
                  <span className="font-mono text-[10px] tabular-nums text-[#7E8598]">±16384</span>
                </div>
                <div className="wb-jepa-card grid grid-cols-2 gap-x-3 gap-y-2 p-3">
                  {mod.weightsQ15.map((w, idx) => {
                    const normPct = Math.min(100, Math.round((Math.abs(w) / 16384) * 100));
                    const positive = w >= 0;
                    return (
                      <div key={idx} className="relative z-10 space-y-1 font-mono text-[10px] tabular-nums">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[#8E95A7]">
                            {Q15_WEIGHT_LABELS[idx] ?? `w${idx}`}
                          </span>
                          <span className="text-[#DCE2EE]">{w > 0 ? `+${w}` : w}</span>
                        </div>
                        <div className="relative flex h-1.5 items-center overflow-hidden rounded-full bg-white/[0.06]">
                          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/[0.16]" />
                          <div
                            className={`absolute top-0 bottom-0 rounded-full ${
                              positive ? 'bg-[#ff6e30]' : 'bg-[#94A3B8]'
                            }`}
                            style={{
                              left: positive ? '50%' : `${50 - normPct / 2}%`,
                              width: `${normPct / 2}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: FLEET (CLEAN SEGMENTED STUDIO VS SERVER VIEW)            */}
          {/* =============================================================== */}
          {view === 'fleet' && (
            <div key="tab-fleet" className="wb-jepa-tab-enter space-y-3">
              {/* Global Auto-Evolve Bar */}
              <div className="wb-jepa-card flex items-center justify-between gap-2 px-3 py-2.5">
                <div className="relative z-10 min-w-0">
                  <div className="text-xs font-semibold text-white">Auto-Evolve Fleet</div>
                  <div className="truncate text-[10.5px] text-[#8E95A7]">
                    {snapshot.autoEvolveEnabled
                      ? `${snapshot.totalGenerations} gens · live Q15 optimization`
                      : 'Paused globally · manual controls active'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => jepaModuleEvolution.setGlobalAutoEvolve(!snapshot.autoEvolveEnabled)}
                  className={`relative z-10 shrink-0 rounded-lg px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                    snapshot.autoEvolveEnabled
                      ? 'wb-orange-cta text-white'
                      : 'border border-white/[0.14] bg-[#161922] text-[#D4D8E2] hover:text-white'
                  }`}
                >
                  {snapshot.autoEvolveEnabled ? 'Active' : 'Paused'}
                </button>
              </div>

              {/* Scope Switcher (Studio 11 vs Server 5) + Contextual Action */}
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0B0D13]/80 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    aria-pressed={fleetScope === 'studio'}
                    onClick={() => setFleetScope('studio')}
                    className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                      fleetScope === 'studio'
                        ? 'bg-[#1F2330] text-white'
                        : 'text-[#8D93A3] hover:text-white'
                    }`}
                  >
                    Studio ({STUDIO_MODULE_IDS.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={fleetScope === 'backend'}
                    onClick={() => setFleetScope('backend')}
                    className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                      fleetScope === 'backend'
                        ? 'bg-[#1F2330] text-white'
                        : 'text-[#8D93A3] hover:text-white'
                    }`}
                  >
                    API ({snapshot.backendTelemetry?.domains.length ?? 5})
                  </button>
                </div>

                {fleetScope === 'studio' ? (
                  <div className="relative flex-1 max-w-[190px]">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#6F7586]" />
                    <input
                      type="text"
                      value={fleetSearch}
                      onChange={(e) => setFleetSearch(e.target.value)}
                      placeholder="Filter..."
                      aria-label="Filter studio modules"
                      className="h-7 w-full rounded-lg border border-white/[0.09] bg-[#12141C]/90 pl-7 pr-2.5 text-[11.5px] text-white placeholder-[#6D7384] focus:border-[#ff4d00]/70 focus:outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={serverCyclePending}
                    onClick={() => void handleServerCycle()}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#ff7a3d] transition-colors hover:text-[#ff9c6e] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Cpu className={`h-3 w-3 ${serverCyclePending ? 'animate-spin' : ''}`} />
                    <span>{serverCyclePending ? 'Checking...' : 'Evaluate API'}</span>
                  </button>
                )}
              </div>

              {fleetScope === 'studio' ? (
                <div className="space-y-1.5">
                  {filteredModules.map((id) => {
                    const m = snapshot.modules[id];
                    const d = STUDIO_MODULE_REGISTRY[id];
                    const selected = id === moduleId;
                    const loadPct = Math.min(
                      100,
                      Math.round((m.metrics.p95CommitMs / Math.max(1, d.commitBudgetMs)) * 100),
                    );
                    return (
                      <div
                        key={id}
                        className={`wb-jepa-card wb-jepa-card--interactive flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                          selected ? 'wb-jepa-card--active' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectModule(id);
                            setView('telemetry');
                          }}
                          className="relative z-10 min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-white">
                              {MODULE_DISPLAY_NAMES[id]}
                            </span>
                            {selected && (
                              <span className="font-mono text-[10px] text-[#ff7a3d]">Active</span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#858B9D]">
                            <span>{m.metrics.p95CommitMs}/{d.commitBudgetMs}ms</span>
                            <div className="h-1 w-12 overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className={`h-full ${
                                  loadPct > 90
                                    ? 'bg-rose-400'
                                    : loadPct > 70
                                      ? 'bg-amber-400'
                                      : 'bg-emerald-400'
                                }`}
                                style={{ width: `${Math.max(4, loadPct)}%` }}
                              />
                            </div>
                          </div>
                        </button>

                        <div className="relative z-10 flex shrink-0 items-center gap-2">
                          <div className="text-right font-mono text-[10.5px] tabular-nums">
                            <div className="text-[#D2D6E2]">G{m.generation}</div>
                            <div
                              className={
                                m.status === 'nominal'
                                  ? 'text-emerald-400'
                                  : m.status === 'canary' || m.status === 'adapting'
                                    ? 'text-amber-300'
                                    : m.status === 'contained'
                                      ? 'text-rose-400'
                                      : 'text-[#7A8091]'
                              }
                            >
                              {m.status}
                            </div>
                          </div>
                          {onNavigateModule && (
                            <button
                              type="button"
                              onClick={() => {
                                onNavigateModule(id);
                                onClose();
                              }}
                              aria-label={`Open ${MODULE_DISPLAY_NAMES[id]}`}
                              title={`Open ${MODULE_DISPLAY_NAMES[id]}`}
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-[#8E94A4] transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : !snapshot.backendTelemetry ? (
                <div className="wb-jepa-card px-3 py-3 text-xs text-[#8E95A7]">
                  <span className="relative z-10">Connecting to API telemetry...</span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {snapshot.backendTelemetry.domains.map((dom) => (
                    <div key={dom.domainId} className="wb-jepa-card px-3 py-2 text-xs">
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-white">{dom.label}</span>
                        <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[#D2D6E2]">
                          G{dom.generation} ·{' '}
                          <span
                            className={
                              dom.status === 'nominal'
                                ? 'text-emerald-400'
                                : dom.status === 'guarded'
                                  ? 'text-amber-300'
                                  : 'text-[#DCE2EE]'
                            }
                          >
                            {dom.status}
                          </span>
                        </span>
                      </div>
                      <div className="relative z-10 mt-0.5 flex flex-wrap items-center gap-x-2.5 font-mono text-[10px] tabular-nums text-[#83899B]">
                        <span>{dom.requestCount} req</span>
                        <span>
                          {dom.isStreamingSse
                            ? `TTFB ${dom.p95TtfbMs}ms`
                            : `p95 ${dom.p95LatencyMs}ms`}
                        </span>
                        <span>TTL {dom.tunedCacheTtlMs}ms</span>
                        <span>429: {dom.rateLimited429Count}</span>
                      </div>
                      <div className="relative z-10 mt-1 flex items-center gap-1 text-[10px] text-emerald-400/85">
                        <ShieldCheck className="h-3 w-3 shrink-0" />
                        <span className="truncate">{dom.immutableSecurityFloor}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Minimal Frosted Footer */}
        <footer className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0D0F16]/75 px-4 py-2.5 font-mono text-[10.5px] text-[#8E95A7]">
          <span className="truncate">{snapshot.cloudSyncNote ?? 'Local vault'}</span>
          <span className={`shrink-0 ${snapshot.chainValid ? 'text-emerald-400' : 'text-rose-400'}`}>
            {snapshot.chainValid ? 'Chain Verified' : 'Chain Warning'}
          </span>
        </footer>
      </aside>
    </div>
  );
};
