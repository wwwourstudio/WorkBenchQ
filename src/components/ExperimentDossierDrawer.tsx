import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  BookmarkPlus,
  Check,
  Cloud,
  Download,
  FileJson,
  FileText,
  HardDrive,
  Play,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  experimentDossierStore,
  type ExperimentDossierRecord,
} from '../engine/experimentDossierStore';

interface ExperimentDossierDrawerProps {
  open: boolean;
  activeStudio: string;
  activeQasm?: string;
  onClose: () => void;
  onReplayQasm?: (qasm: string, runImmediately?: boolean) => void;
  onNavigateCompiler?: () => void;
  onShowToast?: (msg: string) => void;
}

function formatShortTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Just now';
  }
}

export const ExperimentDossierDrawer: React.FC<ExperimentDossierDrawerProps> = ({
  open,
  activeStudio,
  activeQasm,
  onClose,
  onReplayQasm,
  onNavigateCompiler,
  onShowToast,
}) => {
  const snap = useSyncExternalStore(
    experimentDossierStore.subscribe,
    experimentDossierStore.getSnapshot,
    experimentDossierStore.getSnapshot,
  );
  const [titleInput, setTitleInput] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedDossier: ExperimentDossierRecord | null =
    snap.dossiers.find((d) => d.id === selectedId) ?? snap.dossiers[0] ?? null;

  const handleCapture = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const created = await experimentDossierStore.captureCurrentDossier({
        title: titleInput.trim() || undefined,
        qasmSource: activeQasm,
        sourceStudio: activeStudio,
      });
      setTitleInput('');
      setSelectedId(created.id);
      onShowToast?.(
        created.cloudSynced
          ? `Captured "${created.title}" and synced to Firestore.`
          : `Captured "${created.title}" to local Dossier vault.`,
      );
    } finally {
      setCapturing(false);
    }
  };

  const handleDownload = (dossier: ExperimentDossierRecord, format: 'md' | 'json') => {
    const content =
      format === 'md'
        ? experimentDossierStore.formatMarkdownDossier(dossier)
        : JSON.stringify(dossier, null, 2);
    const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dossier.id}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.(`Exported ${dossier.title} (.${format}).`);
  };

  const handleCopyDigest = async (dossier: ExperimentDossierRecord) => {
    try {
      await navigator.clipboard.writeText(dossier.digestSha256);
      setCopiedId(dossier.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      className="wb-jepa-backdrop fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Unified Experiment Dossiers"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="wb-jepa-drawer flex h-full w-full max-w-[460px] flex-col text-[#F4F6FB]">
        <div aria-hidden="true" className="wb-jepa-blur-a" />
        <div aria-hidden="true" className="wb-jepa-blur-b" />

        <header className="relative z-10 shrink-0 border-b border-white/[0.08] bg-[#13151A]/90 px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#ff7a3d]" />
                <h2 className="font-display text-sm font-semibold tracking-tight text-white">
                  Experiment Dossiers
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-[#8E93A4]">
                  {snap.dossiers.length}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-[#8E93A4]">
                Reproducible OpenQASM, Hilbert Q15, 8×8 MPC &amp; QPU provenance snapshots
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Experiment Dossiers"
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-transparent text-[#9BA1B0] transition-colors hover:border-white/[0.12] hover:bg-[#1C1F29] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCapture();
                }
              }}
              placeholder="Name this experiment snapshot (optional)…"
              aria-label="Experiment dossier title"
              className="h-9 min-w-0 flex-1 rounded-[10px] border border-white/[0.1] bg-[#0E1016]/90 px-3 text-xs text-white placeholder-[#737888] focus:border-[#ff4d00]/70 focus:outline-none"
            />
            <button
              type="button"
              disabled={capturing}
              onClick={() => void handleCapture()}
              className="wb-orange-cta inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>{capturing ? 'Saving…' : 'Capture'}</span>
            </button>
          </div>
        </header>

        <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {snap.dossiers.length === 0 ? (
            <div className="wb-jepa-card p-5 text-center space-y-2">
              <div className="relative z-10 text-sm font-medium text-white">
                No Experiment Dossiers captured yet
              </div>
              <p className="relative z-10 text-xs leading-relaxed text-[#929EB8]">
                Click <strong className="text-white">Capture</strong> above to snapshot your active OpenQASM circuit,
                Hilbert Q15 overlap, 8×8 MPC rollout, and live QPU feed status into a signed, replayable bundle.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                {snap.dossiers.map((dossier) => {
                  const isSelected = selectedDossier?.id === dossier.id;
                  return (
                    <div
                      key={dossier.id}
                      className={`wb-jepa-card wb-jepa-card--interactive flex items-center justify-between gap-2 px-3 py-2.5 ${
                        isSelected ? 'wb-jepa-card--active' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(dossier.id)}
                        className="relative z-10 min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-white">
                            {dossier.title}
                          </span>
                          {dossier.cloudSynced ? (
                            <Cloud
                              className="h-3 w-3 shrink-0 text-emerald-400"
                              aria-label="Synced to Firestore"
                            />
                          ) : (
                            <HardDrive
                              className="h-3 w-3 shrink-0 text-[#8693B0]"
                              aria-label="Saved locally"
                            />
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[#8F9BB6]">
                          {formatShortTime(dossier.createdAtMs)} · Hilbert {dossier.hilbertFidelityPct.toFixed(1)}% ·{' '}
                          {dossier.liveQpuCount} live QPU
                        </div>
                      </button>

                      <div className="relative z-10 flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const res = experimentDossierStore.replayDossier(dossier.id, onReplayQasm);
                            onShowToast?.(res.message);
                            if (res.ok && onNavigateCompiler) {
                              onNavigateCompiler();
                              onClose();
                            }
                          }}
                          title="Replay this experiment across Compiler & JEPA"
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B23] px-2 font-mono text-[10.5px] font-medium text-[#E4E6EE] transition-colors hover:border-[#ff4d00]/60 hover:text-white"
                        >
                          <Play className="h-3 w-3 text-[#ff7a3d]" />
                          <span>Replay</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => experimentDossierStore.deleteDossier(dossier.id)}
                          aria-label={`Delete ${dossier.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#7E8AA6] transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {selectedDossier && (
                <section className="wb-jepa-card p-3.5 space-y-3">
                  <div className="relative z-10 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {selectedDossier.title}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyDigest(selectedDossier)}
                        className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#8E9BB7] hover:text-white"
                        title="Copy SHA-256 digest"
                      >
                        {copiedId === selectedDossier.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            <span className="text-emerald-300">Digest copied</span>
                          </>
                        ) : (
                          <span>SHA-256 · {selectedDossier.digestSha256.slice(0, 16)}…</span>
                        )}
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownload(selectedDossier, 'md')}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B23] px-2 font-mono text-[10.5px] text-[#D7DBE6] hover:border-white/[0.2] hover:text-white"
                      >
                        <FileText className="h-3 w-3 text-[#ff7a3d]" />
                        <span>.md</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(selectedDossier, 'json')}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B23] px-2 font-mono text-[10.5px] text-[#D7DBE6] hover:border-white/[0.2] hover:text-white"
                      >
                        <FileJson className="h-3 w-3 text-emerald-400" />
                        <span>.json</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative z-10 grid grid-cols-2 gap-2 font-mono text-[10.5px] tabular-nums">
                    <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016]/90 px-2.5 py-2">
                      <div className="text-[#8E93A4]">Hilbert Overlap</div>
                      <div className="mt-0.5 font-semibold text-emerald-300">
                        {selectedDossier.hilbertFidelityPct.toFixed(2)}% (ε={selectedDossier.epsQ15})
                      </div>
                    </div>
                    <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016]/90 px-2.5 py-2">
                      <div className="text-[#8E93A4]">8×8 Q15 MPC</div>
                      <div className="mt-0.5 truncate font-semibold text-white">
                        {selectedDossier.mpcBestCandidate ?? 'Nominal'}
                      </div>
                    </div>
                    <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016]/90 px-2.5 py-2">
                      <div className="text-[#8E93A4]">Formal Witness</div>
                      <div className="mt-0.5 truncate text-[#DCE0EA]">
                        {selectedDossier.leanWitnessStatus}
                      </div>
                    </div>
                    <div className="rounded-[10px] border border-white/[0.08] bg-[#0E1016]/90 px-2.5 py-2">
                      <div className="text-[#8E93A4]">QPU Fleet</div>
                      <div className="mt-0.5 truncate text-[#DCE0EA]">
                        <span className="text-emerald-300">{selectedDossier.liveQpuCount} live</span> ·{' '}
                        {selectedDossier.modeledQpuCount} modeled
                      </div>
                    </div>
                  </div>

                  <div className="relative z-10">
                    <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#8E93A4]">
                      <span>Captured OpenQASM</span>
                      <button
                        type="button"
                        onClick={() => handleDownload(selectedDossier, 'md')}
                        className="inline-flex items-center gap-1 text-[#A5ABB9] hover:text-white"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download Report</span>
                      </button>
                    </div>
                    <pre className="max-h-36 overflow-auto rounded-[10px] border border-white/[0.08] bg-[#0E1016] p-2.5 font-mono text-[10.5px] leading-relaxed text-[#CBD0DC]">
                      {selectedDossier.qasmSource}
                    </pre>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <footer className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.08] bg-[#101218]/90 px-4 py-2.5 font-mono text-[10.5px] text-[#8E93A4]">
          <span>Signed SHA-256 experiment bundles</span>
          <span className="text-emerald-300">Local + Firestore ready</span>
        </footer>
      </aside>
    </div>
  );
};
