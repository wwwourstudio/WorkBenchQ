import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Play, Upload } from 'lucide-react';
import {
  CliRunSpec,
  GateEnvelope,
  SealedWindowHeader,
  SweepCandidate,
  TileFrame4D,
} from '../types/workbench';
import {
  encodeTileFramesBinary,
  parsePromptToSpec,
  parseTileFramesBinary,
  parseTileFramesJson,
  runEnvelopeSweep,
} from '../engine/hybridEngine';
import { generateProductionArtifacts } from '../engine/leanSpecs';
import { buildRustWorkspaceBundle } from '../engine/rustWorkspaceExporter';

interface SweepsCliViewProps {
  tiles: TileFrame4D[];
  envelope: GateEnvelope;
  weightsQ15: number[];
  sealedWindows: SealedWindowHeader[];
  onApplyEnvelope: (epsQ15: number, maxDeltaQ15: number, maxResyncTicks: number) => void;
  onExecuteBatchTicks: (spec: CliRunSpec) => Promise<void>;
  onLoadTraceTiles: (loaded: TileFrame4D[], sourceLabel: string) => void;
}

const DRY_RUN_THRESHOLD = 16;

export const SweepsCliView: React.FC<SweepsCliViewProps> = ({
  tiles,
  envelope,
  weightsQ15,
  sealedWindows,
  onApplyEnvelope,
  onExecuteBatchTicks,
  onLoadTraceTiles,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [promptInput, setPromptInput] = useState('eps=128 delta=4096 resync=32 ticks=24');
  const [cliLog, setCliLog] = useState<string[]>([
    'WorkBench CLI ready. Commands: `eps=64 delta=2048 resync=16 ticks=32`, `tight drift`, `sweep`, `sweep-export`.',
  ]);
  const [spec, setSpec] = useState<CliRunSpec>({
    epsQ15: envelope.epsQ15,
    maxDeltaQ15: envelope.maxDeltaQ15,
    maxResyncTicks: envelope.maxResyncTicks,
    tileCount: tiles.length,
    ticksPerPrompt: 8,
    inputSource: 'synthetic-4d',
    assumeYes: false,
  });
  const [pendingDryRun, setPendingDryRun] = useState<CliRunSpec | null>(null);
  const [pruneInactive, setPruneInactive] = useState(true);
  const [sweepResults, setSweepResults] = useState<SweepCandidate[]>(() =>
    runEnvelopeSweep(tiles, 12, undefined, undefined, undefined, true),
  );
  const [artifactTab, setArtifactTab] = useState<'lean' | 'rust' | 'wgsl' | 'bundle'>('rust');
  const [bundleFileIdx, setBundleFileIdx] = useState(1);
  const [copiedCode, setCopiedCode] = useState(false);

  const rustBundle = useMemo(
    () => (artifactTab === 'bundle' ? buildRustWorkspaceBundle(envelope, weightsQ15) : []),
    [artifactTab, envelope, weightsQ15],
  );

  const artifacts = useMemo(
    () => (artifactTab !== 'bundle' ? generateProductionArtifacts(envelope, weightsQ15) : null),
    [artifactTab, envelope, weightsQ15],
  );

  const appendLog = (line: string) => {
    setCliLog((prev) => [...prev.slice(-24), line]);
  };

  const downloadBlob = (filename: string, content: BlobPart, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSweepJson = (ranked: SweepCandidate[]) => {
    const latestHeader = sealedWindows[sealedWindows.length - 1] ?? {
      windowId: 1,
      tickStart: 1,
      tickEnd: spec.ticksPerPrompt,
      totalQpuCallsSaved: ranked[0]?.savedCalls ?? 0,
      prevWindowHash: '0'.repeat(64),
      windowHash: envelope.envelopeHash,
    };
    const payload = {
      sealed_window: {
        tick_start: latestHeader.tickStart,
        tick_end: latestHeader.tickEnd,
        total_qpu_calls_saved: latestHeader.totalQpuCallsSaved,
        prev_window_hash: latestHeader.prevWindowHash,
        window_hash: latestHeader.windowHash,
      },
      ranked_candidates: ranked,
    };
    downloadBlob('workbench_sweep_audit.json', JSON.stringify(payload, null, 2), 'application/json');
    appendLog(`Exported ${ranked.length} sweep candidates to workbench_sweep_audit.json`);
  };

  const handleRunPrompt = async (overrideLine?: string) => {
    const line = overrideLine ?? promptInput;
    appendLog(`> ${line}`);
    const parsed = parsePromptToSpec(line, spec);

    if (parsed.action === 'help') {
      appendLog('Usage: `eps=64 delta=2048 resync=16 ticks=8`, `tight drift`, `fast resync`, `sweep`, `sweep-export`.');
      return;
    }
    if (parsed.error || !parsed.spec) {
      appendLog(`Parse error: ${parsed.error ?? 'invalid command'}`);
      return;
    }

    const nextSpec = parsed.spec;
    setSpec(nextSpec);

    if (parsed.action === 'sweep' || parsed.action === 'sweep-export') {
      const ranked = runEnvelopeSweep(tiles, nextSpec.ticksPerPrompt);
      setSweepResults(ranked);
      const top = ranked[0];
      appendLog(
        `Sweep complete (${ranked.length} configs): best eps=${top.epsQ15} delta=${top.maxDeltaQ15} resync=${top.maxResyncTicks} -> saved ${top.savedCalls}/${top.baselineCalls} (${top.savingsPct}%)`,
      );
      if (parsed.action === 'sweep-export') {
        exportSweepJson(ranked);
      }
      return;
    }

    if (nextSpec.ticksPerPrompt > DRY_RUN_THRESHOLD && !nextSpec.assumeYes) {
      setPendingDryRun(nextSpec);
      appendLog(`Dry-Run Preview required: ${nextSpec.ticksPerPrompt} ticks > threshold (${DRY_RUN_THRESHOLD}).`);
      return;
    }

    setPendingDryRun(null);
    onApplyEnvelope(nextSpec.epsQ15, nextSpec.maxDeltaQ15, nextSpec.maxResyncTicks);
    await onExecuteBatchTicks(nextSpec);
    appendLog(
      `Executed ${nextSpec.ticksPerPrompt} ticks on ${tiles.length} tiles (eps=${nextSpec.epsQ15}, delta=${nextSpec.maxDeltaQ15}, resync=${nextSpec.maxResyncTicks}).`,
    );
  };

  const handleConfirmDryRun = async () => {
    if (!pendingDryRun) return;
    const confirmed = { ...pendingDryRun, assumeYes: true };
    setPendingDryRun(null);
    onApplyEnvelope(confirmed.epsQ15, confirmed.maxDeltaQ15, confirmed.maxResyncTicks);
    await onExecuteBatchTicks(confirmed);
    appendLog(`Confirmed & executed ${confirmed.ticksPerPrompt} ticks (${confirmed.tileCount * confirmed.ticksPerPrompt} tile evals).`);
  };

  const handleFileUpload = async (file: File) => {
    try {
      const lower = file.name.toLowerCase();
      let loaded: TileFrame4D[];
      if (lower.endsWith('.json')) {
        const text = await file.text();
        loaded = parseTileFramesJson(text);
      } else {
        const buf = await file.arrayBuffer();
        loaded = parseTileFramesBinary(buf);
      }
      onLoadTraceTiles(loaded, file.name);
      setSpec((prev) => ({ ...prev, tileCount: loaded.length, inputSource: file.name }));
      setSweepResults(runEnvelopeSweep(loaded, 12));
      appendLog(`Loaded ${loaded.length} TileFrame records from ${file.name}`);
    } catch (err) {
      appendLog(`Trace load error: ${err instanceof Error ? err.message : 'invalid file'}`);
    }
  };

  const selectedBundleFile = rustBundle[bundleFileIdx] ?? rustBundle[0];

  const activeArtifactText =
    artifactTab === 'lean'
      ? artifacts?.leanSpec ?? ''
      : artifactTab === 'rust'
      ? artifacts?.rustSpec ?? ''
      : artifactTab === 'wgsl'
      ? artifacts?.wgslShader ?? ''
      : selectedBundleFile?.content ?? JSON.stringify({ files: rustBundle }, null, 2);

  const activeArtifactFilename =
    artifactTab === 'lean'
      ? 'GateEnvelopeSpec.lean'
      : artifactTab === 'rust'
      ? 'lean_envelope_spec.rs'
      : artifactTab === 'wgsl'
      ? 'gate_packed.wgsl'
      : selectedBundleFile?.path.split('/').pop() ?? 'workbench-qpu-rust-crate.json';

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Prompt-to-Envelope CLI & Trace I/O */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <h2 className="font-display text-base font-semibold text-white">
              Prompt-to-Envelope CLI Console
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              Deterministic parser mapping prompts to validated GateEnvelope batches.
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                'tight drift ticks=8',
                'fast resync eps=96 ticks=24',
                'sweep ticks=16',
                'sweep-export ticks=16',
              ].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => {
                    setPromptInput(cmd);
                    void handleRunPrompt(cmd);
                  }}
                  className="rounded border border-white/[0.08] bg-[#111114] px-2.5 py-1 font-mono text-[11px] text-[#D4D4DC] hover:border-[#FF5516]/60 hover:text-white"
                >
                  {cmd}
                </button>
              ))}
            </div>

            <div className="mt-3 flex items-center gap-2 rounded border border-white/[0.1] bg-[#111319] p-1.5">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleRunPrompt();
                }}
                aria-label="CLI prompt input"
                className="min-w-0 flex-1 bg-transparent px-2 py-1 font-mono text-xs text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleRunPrompt()}
                className="flex items-center gap-1 rounded bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
              >
                <Play className="h-3 w-3" />
                <span>Execute</span>
              </button>
            </div>

            {pendingDryRun && (
              <div className="mt-3 rounded border border-amber-500/40 bg-[#171109] p-3.5 text-xs">
                <div className="font-medium text-amber-300">
                  Dry-Run Preview ({pendingDryRun.ticksPerPrompt} ticks &gt; {DRY_RUN_THRESHOLD} threshold)
                </div>
                <div className="mt-1.5 font-mono text-[11px] text-[#D4D4DC] tabular-nums">
                  Total tile evals: {tiles.length * pendingDryRun.ticksPerPrompt} · Est. VRAM:{' '}
                  {((tiles.length * 12) / 1024).toFixed(2)} KB/tick · Bounds: eps={pendingDryRun.epsQ15}, delta=
                  {pendingDryRun.maxDeltaQ15}
                </div>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmDryRun()}
                    className="rounded bg-[#FF5516] px-3 py-1 text-xs font-medium text-white hover:bg-[#FF6A33]"
                  >
                    Confirm &amp; Execute
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDryRun(null);
                      appendLog('Cancelled dry-run batch.');
                    }}
                    className="rounded border border-white/[0.12] px-3 py-1 text-xs text-[#8E8E98] hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="mt-3 h-44 overflow-y-auto rounded border border-white/[0.06] bg-[#111319] p-3 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
              {cliLog.map((line, i) => (
                <div key={i} className={line.startsWith('>') ? 'text-[#FF5516]' : ''}>
                  {line}
                </div>
              ))}
            </div>
          </div>

          {/* Real Binary (.bin 16B LE) & JSON Trace Loader */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <h2 className="font-display text-base font-semibold text-white">
              TileFrame Trace Loader (.bin 16B LE / .json)
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              Packed record layout: [tile_id: u32][actual_q15: i32][pred_q15: i32][ticks_since_anchor: u32].
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.bin"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
              }}
              className="hidden"
            />

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded bg-white px-3.5 py-2 text-xs font-medium text-[#050505] hover:bg-[#E4E4EA]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import .bin / .json</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const bytes = encodeTileFramesBinary(tiles);
                  const copy = new Uint8Array(bytes.byteLength);
                  copy.set(bytes);
                  downloadBlob('workbench_trace.bin', copy.buffer, 'application/octet-stream');
                }}
                className="flex items-center gap-1.5 rounded border border-white/[0.12] bg-[#111114] px-3 py-2 text-xs text-[#D4D4DC] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Sample .bin</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const jsonArr = tiles.map((t) => ({
                    tile_id: t.tileId,
                    actual_q15: t.actualQ15,
                    pred_q15: t.predQ15,
                    ticks_since_anchor: t.ticksSinceAnchor,
                  }));
                  downloadBlob('workbench_trace.json', JSON.stringify(jsonArr, null, 2), 'application/json');
                }}
                className="flex items-center gap-1.5 rounded border border-white/[0.12] bg-[#111114] px-3 py-2 text-xs text-[#D4D4DC] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Sample .json</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Multi-Point Envelope Sweep Optimizer & Production Codegen */}
        <div className="flex flex-col gap-5 lg:col-span-7">
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Envelope Sweep Optimizer ({sweepResults.length}/24 Active Points)
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Ranked by QPU tile calls saved and bounded mean residual error.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextPrune = !pruneInactive;
                    setPruneInactive(nextPrune);
                    setSweepResults(runEnvelopeSweep(tiles, spec.ticksPerPrompt, undefined, undefined, undefined, nextPrune));
                  }}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] transition-colors ${
                    pruneInactive
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                      : 'border-white/[0.12] bg-[#111116] text-[#8E8E98]'
                  }`}
                >
                  CA Cutoff Prune: {pruneInactive ? `ON (-${24 - sweepResults.length})` : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setSweepResults(runEnvelopeSweep(tiles, spec.ticksPerPrompt, undefined, undefined, undefined, pruneInactive))}
                  className="rounded-lg border border-white/[0.12] bg-[#111116] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30"
                >
                  Re-Run Sweep
                </button>
                <button
                  type="button"
                  onClick={() => exportSweepJson(sweepResults)}
                  className="rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
                >
                  Export Sweep JSON
                </button>
              </div>
            </div>

            <div className="mt-4 max-h-[260px] overflow-y-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 bg-[#181A21]">
                  <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                    <th className="py-2 font-medium">Rank</th>
                    <th className="py-2 font-medium">eps_q15</th>
                    <th className="py-2 font-medium">max_delta</th>
                    <th className="py-2 font-medium">resync</th>
                    <th className="py-2 text-right font-medium">QPU Saved</th>
                    <th className="py-2 text-right font-medium">MAE Q15</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {sweepResults.slice(0, 10).map((row) => (
                    <tr key={`${row.epsQ15}-${row.maxDeltaQ15}-${row.maxResyncTicks}`} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 text-[#FF5516]">#{row.rank}</td>
                      <td className="py-2.5 text-white">{row.epsQ15}</td>
                      <td className="py-2.5 text-[#D4D4DC]">{row.maxDeltaQ15}</td>
                      <td className="py-2.5 text-[#D4D4DC]">{row.maxResyncTicks}</td>
                      <td className="py-2.5 text-right text-emerald-400">{row.savingsPct}%</td>
                      <td className="py-2.5 text-right text-[#8E8E98]">{row.meanAbsErrQ15}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onApplyEnvelope(row.epsQ15, row.maxDeltaQ15, row.maxResyncTicks)
                          }
                          className="rounded border border-white/[0.12] px-2 py-0.5 text-[11px] text-white hover:border-[#FF5516]"
                        >
                          Apply
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Production Rust / WGSL / Lean 4 Codegen Exporter */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Production Artifact Codegen (Synced to Live Envelope)
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Compile-ready Lean 4 specification, Rust const/+simd128 bindings, and Dawn WGSL compute kernels.
                </p>
              </div>
              <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                {(['rust', 'lean', 'wgsl', 'bundle'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setArtifactTab(t)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                      artifactTab === t
                        ? 'bg-[#FF5516] text-white'
                        : 'text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {t === 'lean' ? 'Lean 4' : t === 'rust' ? 'Rust Spec' : t === 'wgsl' ? 'WGSL' : 'Rust/Wasm Bundle'}
                  </button>
                ))}
              </div>
            </div>

            {artifactTab === 'bundle' && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {rustBundle.map((file, idx) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setBundleFileIdx(idx)}
                    className={`rounded border px-2 py-1 font-mono text-[10.5px] transition-colors ${
                      bundleFileIdx === idx
                        ? 'border-[#FF5516]/60 bg-[#FF5516]/15 text-white'
                        : 'border-white/[0.08] bg-[#111319] text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {file.path.split('/').pop()}
                  </button>
                ))}
              </div>
            )}

            <pre className="mt-3 max-h-[210px] overflow-auto rounded border border-white/[0.06] bg-[#111319] p-3.5 font-mono text-[11px] leading-relaxed text-[#D4D4DC]">
              {activeArtifactText}
            </pre>

            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(activeArtifactText).catch(() => {});
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1400);
                }}
                className="flex items-center gap-1.5 rounded border border-white/[0.12] bg-[#111114] px-3 py-1.5 text-xs text-white hover:border-white/30"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(activeArtifactFilename, activeArtifactText, 'text/plain')}
                className="flex items-center gap-1.5 rounded bg-white px-3 py-1.5 text-xs font-medium text-[#050505] hover:bg-[#E4E4EA]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download {activeArtifactFilename}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
