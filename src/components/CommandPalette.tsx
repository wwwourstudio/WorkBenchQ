import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, CornerDownLeft, OctagonX, Search, Sparkles, X } from 'lucide-react';
import { hilbertJepaController } from '../engine/hilbertJepaController';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import {
  matchPlainLanguageCommandLocal,
  resolvePlainLanguageCommand,
  type PlainLanguageCommandMatch,
} from '../engine/plainLanguageCommands';
import { getLocalLlmStatus, subscribeLocalLlm } from '../services/localLlm';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

export interface CommandPaletteAction {
  id: string;
  label: string;
  detail: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: CommandPaletteAction[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, actions }) => {
  const [query, setQuery] = useState('');
  const [llmMatch, setLlmMatch] = useState<PlainLanguageCommandMatch | null>(null);
  const [resolvingLlm, setResolvingLlm] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const busSnap = useSyncExternalStore(
    jepaFunctionBus.subscribe,
    jepaFunctionBus.getSnapshot,
    jepaFunctionBus.getSnapshot,
  );
  const llmStatus = useSyncExternalStore(
    subscribeLocalLlm,
    getLocalLlmStatus,
    getLocalLlmStatus,
  );
  const hilbertSnap = useHilbertJepaSnapshot();

  useEffect(() => {
    if (!open) {
      setQuery('');
      setLlmMatch(null);
      setResolvingLlm(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const allActions = useMemo<CommandPaletteAction[]>(() => {
    const jepaBuiltins: CommandPaletteAction[] = [
      {
        id: 'jepa-toggle-killswitch',
        label: hilbertSnap.killSwitchEngaged
          ? 'JEPA: Resume Autopilot'
          : 'JEPA: Engage Kill-Switch',
        detail: hilbertSnap.killSwitchEngaged ? 'Autopilot halted' : 'Halt autopilot & chains',
        run: () => {
          hilbertJepaController.toggleKillSwitch();
        },
      },
      {
        id: 'jepa-sync-backend',
        label: 'JEPA: Sync Backend Evolution',
        detail: `${busSnap.totalInvocations} routed · ${busSnap.backendSyncStatus}`,
        run: () => {
          void jepaFunctionBus.syncWithBackendEvolution();
        },
      },
    ];
    return [...actions, ...jepaBuiltins];
  }, [actions, busSnap.backendSyncStatus, busSnap.totalInvocations, hilbertSnap.killSwitchEngaged]);

  const candidates = useMemo(
    () =>
      allActions.map((a) => ({
        id: a.id,
        label: a.label,
        section: a.id.startsWith('jepa-') ? 'JEPA' : 'Workspace',
        hint: a.detail,
      })),
    [allActions],
  );

  // Instant deterministic plain-language match (0 ms)
  const instantPlainMatch = useMemo(() => {
    if (query.trim().length < 3) return null;
    return matchPlainLanguageCommandLocal(query, candidates);
  }, [candidates, query]);

  // Debounced local WebLLM refinement when the local on-device model is ready
  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 4 || llmStatus.phase !== 'ready') {
      setLlmMatch(null);
      setResolvingLlm(false);
      return;
    }
    let cancelled = false;
    setResolvingLlm(true);
    const timer = window.setTimeout(() => {
      void resolvePlainLanguageCommand(trimmed, candidates).then((res) => {
        if (!cancelled) {
          setLlmMatch(res);
          setResolvingLlm(false);
        }
      });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [candidates, llmStatus.phase, open, query]);

  const activePlainMatch = llmMatch ?? instantPlainMatch;

  const rankedActions = useMemo(() => {
    const predictedMods = new Map<string, number>();
    busSnap.predictedNextActions.forEach((p, idx) => {
      if (!predictedMods.has(p.moduleId)) {
        predictedMods.set(p.moduleId, p.confidencePct + (4 - idx) * 5);
      }
    });

    const q = query.trim().toLowerCase();
    const filtered = allActions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q),
    );

    if (q.length > 0) return filtered;

    return [...filtered].sort((a, b) => {
      const scoreA =
        Array.from(predictedMods.entries()).reduce(
          (best, [mod, sc]) =>
            a.id.toLowerCase().includes(mod) || a.label.toLowerCase().includes(mod)
              ? Math.max(best, sc)
              : best,
          0,
        ) + (a.id.startsWith('jepa-') ? 12 : 0);
      const scoreB =
        Array.from(predictedMods.entries()).reduce(
          (best, [mod, sc]) =>
            b.id.toLowerCase().includes(mod) || b.label.toLowerCase().includes(mod)
              ? Math.max(best, sc)
              : best,
          0,
        ) + (b.id.startsWith('jepa-') ? 12 : 0);
      return scoreB - scoreA;
    });
  }, [allActions, busSnap.predictedNextActions, query]);

  const executeAction = (item: CommandPaletteAction, source = 'palette') => {
    jepaFunctionBus.invoke(
      busSnap.activeModuleId,
      `${source}:${item.id}`,
      () => item.run(),
      { summary: `Command Palette: ${item.label}` },
    );
    onClose();
  };

  if (!open) return null;

  const plainActionObj = activePlainMatch
    ? allActions.find((a) => a.id === activePlainMatch.actionId) ?? null
    : null;

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-start justify-center px-3 pt-4 sm:px-4 sm:pt-[10vh]"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface w-full max-w-lg overflow-hidden rounded-2xl border"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
      >
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        <div className="relative z-10 flex items-center gap-2.5 border-b border-white/[0.08] bg-[#0D1018]/55 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#FF7A3D]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (plainActionObj) {
                  executeAction(plainActionObj, 'plain_language');
                } else if (rankedActions[0]) {
                  executeAction(rankedActions[0]);
                }
              }
            }}
            placeholder='Type a command in plain English, e.g. "run 200k proof audit" or "open hardware"...'
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-[#6E7891] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8E98B0] transition-colors hover:bg-white/[0.07] hover:text-white"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative z-10 max-h-[68dvh] sm:max-h-96 overflow-y-auto p-2.5 space-y-1.5">
          {query.trim().length >= 3 && plainActionObj && activePlainMatch && (
            <button
              type="button"
              onClick={() => executeAction(plainActionObj, 'plain_language')}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#ff4d00]/45 bg-[#ff4d00]/[0.09] px-3 py-2.5 text-left transition-colors hover:bg-[#ff4d00]/[0.15]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-[#ff9362]">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>
                    {resolvingLlm ? 'Refining with local model…' : activePlainMatch.engineLabel}
                  </span>
                  <span className="text-white/25">·</span>
                  <span>{Math.round(activePlainMatch.confidence * 100)}% match</span>
                </div>
                <div className="mt-0.5 truncate text-xs font-semibold text-white">
                  Run: {plainActionObj.label}
                </div>
                <div className="truncate text-[11px] text-[#B8BECB]">{activePlainMatch.reason}</div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#ff4d00]/40 bg-black/30 px-2 py-1 font-mono text-[10px] text-[#ffb592]">
                <CornerDownLeft className="h-3 w-3" />
                Enter
              </span>
            </button>
          )}

          {rankedActions.length === 0 && !plainActionObj ? (
            <div className="px-3 py-6 text-center text-xs text-[#8E98B0]">
              No matching command yet. Try plain English like &ldquo;open compiler&rdquo;, &ldquo;open hardware fleet&rdquo;, or &ldquo;run proof audit&rdquo;.
            </div>
          ) : (
            rankedActions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => executeAction(item)}
                className="wb-jepa-card wb-jepa-card--interactive flex min-h-[42px] w-full flex-col justify-center gap-0.5 px-3 py-2 text-left sm:min-h-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <span className="relative z-10 truncate text-xs font-medium text-white">{item.label}</span>
                <span className="relative z-10 shrink-0 font-mono text-[10.5px] text-[#8E98B0] sm:text-right">{item.detail}</span>
              </button>
            ))
          )}
        </div>

        <div className="relative z-10 flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0B0D14]/65 px-4 py-2 font-mono text-[10.5px] text-[#858B9D] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            {hilbertSnap.killSwitchEngaged ? (
              <OctagonX className="h-3 w-3 text-rose-400" />
            ) : (
              <Activity className="h-3 w-3 text-emerald-400" />
            )}
            <span>{hilbertSnap.killSwitchEngaged ? 'JEPA Halted' : 'JEPA Active'}</span>
            <span className="text-white/20">·</span>
            <span>
              {llmStatus.phase === 'ready' ? 'Local LLM Ready' : 'Local NLU Active'}
            </span>
          </span>
          <span className="text-[#6E7588]">Enter Run · Esc Close</span>
        </div>
      </div>
    </div>
  );
};
