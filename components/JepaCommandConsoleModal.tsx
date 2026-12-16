import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  OctagonX,
  Play,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  COMMAND_CHAIN_RECIPES,
  UNIVERSAL_COMMAND_CATALOG,
  hilbertJepaController,
  parseNaturalCommandChain,
  type JepaCommandCatalogItem,
  type UniversalCommandStep,
} from '../engine/hilbertJepaController';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

interface JepaCommandConsoleModalProps {
  open: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

export const JepaCommandConsoleModal: React.FC<JepaCommandConsoleModalProps> = ({
  open,
  onClose,
  onShowToast,
}) => {
  const snap = useHilbertJepaSnapshot();
  const [query, setQuery] = useState('');
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const parsedSteps = useMemo<UniversalCommandStep[]>(() => {
    if (!query.trim()) return [];
    return parseNaturalCommandChain(query);
  }, [query]);

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return UNIVERSAL_COMMAND_CATALOG;
    return UNIVERSAL_COMMAND_CATALOG.filter((cmd) => {
      const hay = `${cmd.label} ${cmd.detail} ${cmd.command} ${cmd.category}`.toLowerCase();
      return hay.includes(q);
    });
  }, [query]);

  const groupedCatalog = useMemo(() => {
    const map = new Map<JepaCommandCatalogItem['category'], JepaCommandCatalogItem[]>();
    for (const cmd of filteredCatalog) {
      const list = map.get(cmd.category) ?? [];
      list.push(cmd);
      map.set(cmd.category, list);
    }
    return Array.from(map.entries());
  }, [filteredCatalog]);

  const reversibleUndoCount = useMemo(
    () => snap.undoTrail.filter((u) => !u.reverted).length,
    [snap.undoTrail],
  );

  if (!open) return null;

  const runSteps = async (title: string, steps: readonly UniversalCommandStep[]) => {
    if (steps.length === 0) {
      setFeedback('Type a multi-step command (e.g. "deploy google willow then run 200k stress").');
      return;
    }
    setRunning(true);
    setFeedback(null);
    try {
      const result = await hilbertJepaController.executeCommandChain(title, steps, 'chain');
      if (result.ok) {
        onShowToast?.(
          `JEPA executed ${result.executedCount} step${result.executedCount === 1 ? '' : 's'}: ${title}`,
        );
        setQuery('');
        onClose();
      } else {
        setFeedback(result.message);
      }
    } finally {
      setRunning(false);
    }
  };

  const toStep = (item: JepaCommandCatalogItem): UniversalCommandStep => ({
    id: `cat_${item.id}_${Date.now()}`,
    command: item.command,
    label: item.label,
    detail: item.detail,
    targetTab: item.targetTab,
    params: item.params,
  });

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedSteps.length > 0) {
      void runSteps(query.trim(), parsedSteps);
      return;
    }
    if (filteredCatalog.length > 0) {
      const first = filteredCatalog[0];
      void runSteps(first.label, [toStep(first)]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-[8vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Universal JEPA Command Chainer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#141519] text-[#E4E6EC] shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)]">
        {/* Top Input Bar */}
        <form
          onSubmit={handleSubmitForm}
          className="flex items-center gap-2.5 border-b border-white/[0.08] bg-[#0D0F14] px-4 py-3"
        >
          <Command className="h-4 w-4 shrink-0 text-[#FF7A3D]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Chain commands across studios (e.g. "deploy google willow then stabilize hilbert then seal zk")'
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-[#666D7E] focus:outline-none"
          />
          {parsedSteps.length > 0 && (
            <button
              type="submit"
              disabled={running}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[#FF4D00] px-2.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-50"
            >
              <Play className="h-3 w-3 shrink-0" />
              <span>Run {parsedSteps.length} {parsedSteps.length === 1 ? 'Step' : 'Steps'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close JEPA Command Console"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#8B91A2] hover:bg-white/[0.07] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </form>

        {/* Kill-Switch Warning Banner */}
        {snap.killSwitchEngaged && (
          <div className="flex items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-500/12 px-4 py-2 text-xs text-rose-200">
            <span className="inline-flex items-center gap-1.5">
              <OctagonX className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>JEPA Kill-Switch engaged — autonomous autopilot is halted (manual chains still allowed).</span>
            </span>
            <button
              type="button"
              onClick={() => {
                hilbertJepaController.resumeFromKillSwitch();
                onShowToast?.('JEPA Autopilot resumed.');
              }}
              className="shrink-0 rounded-md border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
            >
              Resume Autopilot
            </button>
          </div>
        )}

        {/* Live Parsed Chain Preview */}
        {parsedSteps.length > 0 && (
          <div className="border-b border-white/[0.08] bg-[#181A21] px-4 py-2.5">
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[#8B91A2]">
              <span>Parsed Multi-Studio Chain ({parsedSteps.length} reversible steps)</span>
              <span className="text-[#FF7A3D]">Free-Will-Only 3-Bit Save</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              {parsedSteps.map((step, idx) => (
                <React.Fragment key={step.id}>
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#0D0F14] px-2 py-1 text-[#E4E6EC]">
                    <span className="text-[#FF7A3D]">{idx + 1}.</span>
                    <span>{step.label}</span>
                  </span>
                  {idx < parsedSteps.length - 1 && (
                    <ArrowRight className="h-3 w-3 shrink-0 text-[#666D7E]" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}

        {feedback && (
          <div className="border-b border-amber-400/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            {feedback}
          </div>
        )}

        {/* Scrollable Body: Curated Multi-Studio Recipes + Full Command Catalog */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {!query.trim() && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-[#8B91A2]">
                  Curated Cross-App Recipes
                </h3>
                <span className="font-mono text-[10px] text-[#666D7E]">
                  1-click multi-studio orchestration
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {COMMAND_CHAIN_RECIPES.map((recipe) => (
                  <button
                    key={recipe.id}
                    type="button"
                    disabled={running}
                    onClick={() => void runSteps(recipe.title, recipe.steps)}
                    className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0F1116] p-3 text-left transition-colors hover:border-[#FF4D00]/50 hover:bg-[#161922] disabled:opacity-50"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FF7A3D]" />
                          <span className="truncate">{recipe.title}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#7E8598] tabular-nums">
                          {recipe.steps.length} steps
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#9BA1B0]">
                        {recipe.summary}
                      </p>
                    </div>
                    <div className="mt-2 truncate font-mono text-[10px] text-[#787F92]">
                      {recipe.steps.map((s) => s.label).join(' → ')}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Action Catalog */}
          <div className="space-y-3">
            {groupedCatalog.map(([category, commands]) => (
              <section key={category} className="space-y-1">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#787F92]">
                  {category}
                </div>
                <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.07] bg-[#0F1116]">
                  {commands.map((cmd) => (
                    <button
                      key={cmd.id}
                      type="button"
                      disabled={running}
                      onClick={() => void runSteps(cmd.label, [toStep(cmd)])}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-white/[0.04] disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-white">{cmd.label}</div>
                        <div className="truncate text-[11px] text-[#8B91A2]">{cmd.detail}</div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-[#787F92]">
                        {cmd.command !== 'nav_tab' && <Zap className="h-3 w-3 text-[#FF7A3D]" />}
                        <span>Run</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>

        {/* Footer Telemetry & Shortcuts */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0D0F14] px-4 py-2 font-mono text-[10.5px] tabular-nums text-[#8B91A2]">
          <div className="flex items-center gap-2">
            <span>Hilbert {snap.hilbertFidelityPct.toFixed(1)}%</span>
            <span className="text-white/20">·</span>
            <span>3-Bit Saved {snap.bandwidthSavedPct.toFixed(1)}%</span>
            <span className="text-white/20">·</span>
            <span>Undo Trail {reversibleUndoCount}</span>
          </div>
          <div className="flex items-center gap-3">
            {reversibleUndoCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  const res = hilbertJepaController.undoLastMove();
                  if (res.ok) onShowToast?.(res.message);
                }}
                className="inline-flex items-center gap-1 text-[#DCE2EE] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Undo Last</span>
              </button>
            )}
            <span className="text-[#666D7E]">Shift+Esc Kill-Switch · ⌘⇧Z Undo</span>
          </div>
        </div>
      </div>
    </div>
  );
};
