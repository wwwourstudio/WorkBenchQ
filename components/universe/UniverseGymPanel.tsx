import React, { useMemo, useState } from 'react';
import { Dices, Dumbbell, Gem, Link2, LogIn, RotateCcw } from 'lucide-react';
import {
  describeLaws,
  gymKernelProposal,
  parseUniverseCode,
  pickGymProposalRun,
  randomUniverseSeed,
  summarizeGym,
  type UniverseGymRun,
  type UniverseSpec,
} from '../../engine/universeGym';
import type { UniverseLink } from '../../engine/surpriseSpacetime';
import { Button, Segmented } from '../neural/NeuralUi';
import { submitKernelProposal } from '../../services/kernelProposals';

interface UniverseGymPanelProps {
  universe: UniverseSpec | null;
  runs: UniverseGymRun[];
  links: UniverseLink[];
  running: boolean;
  progress: number;
  savedAt?: number | null;
  envelope?: { epsQ15: number; maxDeltaQ15: number };
  onLoadUniverse: (seed: number | null) => void;
  onRunGym: (opts: { count: number; ticks: number; baseSeed: number }) => void;
}

const COUNT_OPTIONS = [4, 8, 16] as const;
const TICK_OPTIONS = [12, 24, 48] as const;

export const UniverseGymPanel: React.FC<UniverseGymPanelProps> = ({
  universe,
  runs,
  links,
  running,
  progress,
  savedAt = null,
  envelope,
  onLoadUniverse,
  onRunGym,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [count, setCount] = useState<(typeof COUNT_OPTIONS)[number]>(8);
  const [ticks, setTicks] = useState<(typeof TICK_OPTIONS)[number]>(24);

  const summary = useMemo(() => summarizeGym(runs, links), [runs, links]);
  const codeBySeed = useMemo(() => new Map(runs.map((r) => [r.seed, r.code])), [runs]);
  const proposalRun = useMemo(() => pickGymProposalRun(runs), [runs]);
  const [proposing, setProposing] = useState(false);
  const [proposalNote, setProposalNote] = useState<{ ok: boolean; text: string } | null>(null);

  const proposeKernel = async () => {
    if (!proposalRun || !envelope || proposing) return;
    setProposing(true);
    setProposalNote(null);
    try {
      const k = await submitKernelProposal('universe_gym', gymKernelProposal(proposalRun, envelope));
      setProposalNote({ ok: true, text: `Posted "${k.title}" to Kernels of Truth.` });
    } catch (err) {
      setProposalNote({ ok: false, text: err instanceof Error ? err.message : 'Could not post kernel.' });
    } finally {
      setProposing(false);
    }
  };

  const loadFromInput = () => {
    const seed = parseUniverseCode(codeInput);
    if (seed === null) {
      setCodeError('Enter a seed like U-4F2A9C or a number.');
      return;
    }
    setCodeError(null);
    onLoadUniverse(seed);
  };

  return (
    <div className="space-y-3.5">
      <div>
        <div className="font-display text-sm font-semibold text-white">Universe Gym</div>
        <p className="mt-0.5 text-[11px] text-[#8E98B0]">
          Train across procedural physics seeds and evaluate held-out transfer.
        </p>
      </div>

      <div className="wb-lattice-subcard p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10.5px] text-[#8E98B0]">Environment</div>
            <div className="truncate text-[13px] font-semibold text-white">
              {universe ? universe.name : 'Default universe'}
              {universe && <span className="ml-2 font-mono text-[11px] font-normal text-[#9AA4BA]">{universe.code}</span>}
            </div>
          </div>
          {universe && (
            <Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => onLoadUniverse(null)} disabled={running}>
              Default
            </Button>
          )}
        </div>
        {universe && (
          <div className="mt-1.5 font-mono text-[10.5px] leading-snug text-[#7E89A1]">
            {universe.regime} · drift {universe.driftIntensity} · crosstalk {universe.crosstalk ? 'on' : 'off'}
            <br />
            {describeLaws(universe.laws)}
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadFromInput()}
            placeholder="U-4F2A9C"
            aria-label="Universe code"
            className="h-7 w-24 rounded-md border border-white/[0.1] bg-[#0B1020] px-2 font-mono text-[11.5px] text-white placeholder:text-[#5E6372] focus:border-[#ff4d00] focus:outline-none"
          />
          <Button size="sm" icon={<LogIn className="h-3.5 w-3.5" />} onClick={loadFromInput} disabled={running}>
            Enter
          </Button>
          <Button size="sm" icon={<Dices className="h-3.5 w-3.5" />} onClick={() => onLoadUniverse(randomUniverseSeed())} disabled={running}>
            Random
          </Button>
        </div>
        {codeError && <div className="mt-1.5 text-[11px] text-rose-300">{codeError}</div>}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            ariaLabel="Universes per run"
            size="sm"
            mono
            value={count}
            onChange={(v) => setCount(v)}
            options={COUNT_OPTIONS.map((c) => ({ value: c, label: `${c} seeds` }))}
          />
          <Segmented
            ariaLabel="Ticks per universe"
            size="sm"
            mono
            value={ticks}
            onChange={(v) => setTicks(v)}
            options={TICK_OPTIONS.map((t) => ({ value: t, label: `${t} ticks` }))}
          />
        </div>
        <button
          type="button"
          disabled={running}
          onClick={() => onRunGym({ count, ticks, baseSeed: universe?.seed ?? randomUniverseSeed() })}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white shadow-[0_8px_20px_-8px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f] disabled:opacity-60"
        >
          <Dumbbell className="h-3.5 w-3.5" />
          {running ? `Training… ${progress}%` : 'Run Gym'}
        </button>
        {running && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div className="h-full bg-[#ff4d00] transition-all" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>

      {runs.length > 0 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="wb-lattice-subcard px-2.5 py-2">
              <div className="text-[10.5px] text-[#8E98B0]">Flattened</div>
              <div className="font-mono text-base font-semibold tabular-nums text-white">
                {summary.meanFlatteningPct >= 0 ? '' : '+'}
                {Math.abs(summary.meanFlatteningPct).toFixed(0)}%
              </div>
              <div className="font-mono text-[10px] text-[#78829A]">mean training</div>
            </div>
            <div className="wb-lattice-subcard px-2.5 py-2">
              <div className="text-[10.5px] text-[#8E98B0]">Zero-shot</div>
              <div className="font-mono text-base font-semibold tabular-nums text-white">
                {summary.heldOut ? summary.heldOutStartCurvature.toFixed(2) : '—'}
              </div>
              <div className="font-mono text-[10px] text-[#78829A]">vs {summary.trainStartCurvature.toFixed(2)}</div>
            </div>
            <div className="wb-lattice-subcard px-2.5 py-2">
              <div className="text-[10.5px] text-[#8E98B0]">Transfer gain</div>
              <div className="font-mono text-base font-semibold tabular-nums text-emerald-300">
                {summary.heldOutTransferGainPct === null
                  ? '—'
                  : `${summary.heldOutTransferGainPct >= 0 ? '−' : '+'}${Math.abs(summary.heldOutTransferGainPct).toFixed(0)}%`}
              </div>
              <div className="font-mono text-[10px] text-[#78829A]">
                {summary.heldOutTransferGainPct === null ? 'predictor off' : `${summary.transferWins}/${summary.heldOut} better`}
              </div>
            </div>
            <div className="wb-lattice-subcard px-2.5 py-2">
              <div className="text-[10.5px] text-[#8E98B0]">Hardest</div>
              <div className="truncate font-mono text-[13px] font-semibold text-white">{summary.hardest?.code ?? '—'}</div>
              <div className="font-mono text-[10px] text-[#78829A]">{summary.hardest?.endCurvature.toFixed(2)} end</div>
            </div>
          </div>

          <div className="wb-lattice-subcard overflow-x-auto">
            <table className="w-full min-w-[260px] font-mono text-[11px] tabular-nums">
              <thead className="border-b border-white/[0.06] bg-[#0C1223] text-[#7E89A1]">
                <tr>
                  <th className="px-2 py-1.5 text-left font-normal">Seed</th>
                  <th className="px-2 py-1.5 text-right font-normal">Curv.</th>
                  <th className="px-2 py-1.5 text-right font-normal">Δ</th>
                  <th className="px-2 py-1.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {runs.map((r) => (
                  <tr key={r.seed}>
                    <td className="px-2 py-1.5 text-[#C8CCD8]">
                      {r.code}
                      {r.heldOut && <span className="ml-1 text-[10px] text-[#ff6e30]">· held</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right text-white">
                      {r.startCurvature.toFixed(1)}→{r.endCurvature.toFixed(1)}
                    </td>
                    <td className="px-2 py-1.5 text-right text-[#B4BAC8]">
                      {r.flatteningPct >= 0 ? '−' : '+'}
                      {Math.abs(r.flatteningPct).toFixed(0)}%
                    </td>
                    <td className="px-1 py-1 text-right">
                      <button
                        type="button"
                        onClick={() => onLoadUniverse(r.seed)}
                        disabled={running}
                        className="rounded px-1.5 py-0.5 text-[10.5px] text-[#9AA4BA] hover:text-[#ff6e30] disabled:opacity-40"
                      >
                        Load
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="wb-lattice-subcard space-y-1.5 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-[11.5px] text-[#C8CCD8]">
                {proposalRun ? (
                  <>
                    Hardest: <span className="font-mono text-white">{proposalRun.code}</span>
                  </>
                ) : (
                  'No seed yet.'
                )}
              </div>
              <Button
                variant="secondary"
                onClick={() => void proposeKernel()}
                disabled={!proposalRun || !envelope || proposing || running}
              >
                <Gem className="h-3.5 w-3.5 text-[#ff6e30]" />
                {proposing ? 'Posting…' : 'Propose kernel'}
              </Button>
            </div>
            {proposalNote && (
              <p role="status" className={`text-[10.5px] ${proposalNote.ok ? 'text-emerald-300' : 'text-[#ff6e30]'}`}>
                {proposalNote.text}
              </p>
            )}
            {savedAt !== null && (
              <p className="font-mono text-[10px] text-[#78829A]">Saved {new Date(savedAt).toLocaleTimeString()}</p>
            )}
          </div>

          {links.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                  <Link2 className="h-3.5 w-3.5 text-[#ff6e30]" />
                  Linked universes
                </div>
                <span className="font-mono text-[10.5px] text-[#7E89A1]">|r| ≥ 0.5</span>
              </div>
              <ul className="wb-lattice-subcard divide-y divide-white/[0.05]">
                {links.slice(0, 5).map((l) => (
                  <li
                    key={`${l.seedA}-${l.seedB}`}
                    className="flex items-center justify-between px-3 py-1.5 font-mono text-[11px] tabular-nums"
                  >
                    <span className="text-[#C8CCD8]">
                      {codeBySeed.get(l.seedA)} ⟷ {codeBySeed.get(l.seedB)}
                    </span>
                    <span className="text-white">r = {l.correlation.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
