import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Coins, Crosshair, Download, Gem, Lock, Plus, Search, ShieldCheck, Sparkles, Upload, X } from 'lucide-react';
import {
  formatUsd,
  totalPledgedCents,
  type KernelCreditMode,
  type KernelStatus,
  type PublicKernel,
} from '../../engine/kernelsOfTruth.ts';
import {
  claimCandidate,
  claimSecretFor,
  dismissCandidate,
  exportClaimKeys,
  huntKernel,
  importClaimKeys,
  listCandidates,
  listKernels,
  listMySolvedKernelIds,
  onCandidatesChanged,
  onKernelDiscovered,
  type KernelCandidate,
  pledgeBounty,
  postKernel,
  setKernelCredit,
} from '../../services/kernelsService.ts';
import {
  Button,
  Disclosure,
  EmptyState,
  InlineNotice,
  Panel,
  PanelHeader,
  Segmented,
  Stat,
  StatRow,
} from '../neural/NeuralUi.tsx';
import { DomainChip, KernelStatusPill, ProofChecks, shortHash, timeAgo } from './KernelBits.tsx';

interface Props {
  isSignedIn: boolean;
  displayName: string | null;
  onRequireAuth(reason: string): void;
  onOpenAudit(): void;
  /** Hunt an open kernel: set the simulation to its envelope and open the lattice. */
  onHunt(kernel: PublicKernel): void;
  /** Kernel to scroll to and expand (from the discovery modal). */
  focusKernelId?: string | null;
}

type Filter = 'all' | KernelStatus;

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';
const INPUT = `w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-[13px] text-white placeholder:text-[#6B7080] hover:border-white/20 focus:border-accent/70 ${FOCUS}`;

const CreditPicker: React.FC<{
  value: KernelCreditMode;
  onChange(v: KernelCreditMode): void;
  displayName: string | null;
}> = ({ value, onChange, displayName }) => (
  <Segmented
    ariaLabel="Credit"
    size="sm"
    value={value}
    onChange={onChange}
    options={[
      { value: 'anonymous', label: 'Anonymous' },
      { value: 'username', label: displayName ? `As ${displayName}` : 'Username', title: displayName ? undefined : 'Add a display name in Account' },
    ]}
  />
);

const PledgeForm: React.FC<{
  kernel: PublicKernel;
  displayName: string | null;
  onDone(k: PublicKernel): void;
}> = ({ kernel, displayName, onDone }) => {
  const [amount, setAmount] = useState('50');
  const [note, setNote] = useState('');
  const [credit, setCredit] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = Math.round(Number(amount) * 100);
  const valid = Number.isFinite(cents) && cents >= 100 && cents <= 10_000_000;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await pledgeBounty(kernel.id, { amountCents: cents, note: note.trim() || undefined, credit, displayName: displayName ?? undefined }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the pledge.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-3 rounded-lg border border-white/[0.08] bg-[#14161C] p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-28">
          <span className="text-[11.5px] text-[#8E94A4]">Amount (USD)</span>
          <input
            className={`${INPUT} mt-1 font-mono`}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
            aria-invalid={!valid}
          />
        </label>
        <label className="min-w-[12rem] flex-1">
          <span className="text-[11.5px] text-[#8E94A4]">Note (optional)</span>
          <input className={`${INPUT} mt-1`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this kernel matters" />
        </label>
        <CreditPicker value={credit} onChange={setCredit} displayName={displayName} />
        <Button type="submit" variant="primary" busy={busy} disabled={!valid}>
          Pledge {valid ? formatUsd(cents) : ''}
        </Button>
      </div>
      <p className="mt-2 text-[11.5px] text-[#8E94A4]">
        This is a pledge, not a payment. Nothing is charged: payments aren't live yet, and you'll be asked to confirm before anything is.
      </p>
      {error && <p role="alert" className="mt-1 text-[12px] text-rose-300">{error}</p>}
    </form>
  );
};

const KernelCard: React.FC<{
  kernel: PublicKernel;
  focused: boolean;
  isSignedIn: boolean;
  displayName: string | null;
  /** The signed-in account solved this kernel (credit works without this browser's claim key). */
  solvedByMe: boolean;
  onUpdate(k: PublicKernel): void;
  onRequireAuth(reason: string): void;
  onHunt(k: PublicKernel): void;
}> = ({ kernel, focused, isSignedIn, displayName, solvedByMe, onUpdate, onRequireAuth, onHunt }) => {
  const [pledging, setPledging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = React.useRef<HTMLElement | null>(null);
  const pledged = totalPledgedCents(kernel);
  const secret = claimSecretFor(kernel.id);
  const canCredit = Boolean(secret) || solvedByMe;
  const solved = kernel.status === 'solved';

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focused]);

  const act = async (fn: () => Promise<PublicKernel>) => {
    setBusy(true);
    setError(null);
    try {
      onUpdate(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      ref={ref}
      aria-labelledby={`kernel-${kernel.id}`}
      className={`rounded-xl border bg-[#181A21]/92 p-4 transition-colors ${
        focused ? 'border-line-strong' : 'border-white/[0.08] hover:border-white/[0.14]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <KernelStatusPill status={kernel.status} />
            <DomainChip domain={kernel.domain} />
            {pledged > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] text-amber-300">
                <Coins className="h-3 w-3" />
                {formatUsd(pledged)} {solved ? 'awarded' : 'pledged'}
              </span>
            )}
          </div>
          <h3 id={`kernel-${kernel.id}`} className="mt-2 font-display text-[15px] font-semibold tracking-tight text-white">
            {kernel.title}
          </h3>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-[#9499A8]">{kernel.statement}</p>
        </div>
        <div className="shrink-0 text-right text-[12px] text-[#8E94A4]">
          {solved ? (
            <>
              <div>
                Solved by <span className="font-medium text-white">{kernel.solvedBy}</span>
              </div>
              <div className="font-mono text-[11px]">{kernel.solvedAtMs ? timeAgo(kernel.solvedAtMs) : ''}</div>
            </>
          ) : (
            <>
              <div>
                Posted by <span className="text-[#D6DAE4]">{kernel.postedBy}</span>
              </div>
              <div className="font-mono text-[11px]">
                {kernel.hunters > 0 ? `${kernel.hunters} hunting` : 'no one hunting yet'}
              </div>
            </>
          )}
        </div>
      </div>

      {kernel.target && !solved && (
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11.5px] text-[#A3A8B6]">
          <div>
            <dt className="inline text-[#7E8494]">silent ≥ </dt>
            <dd className="inline">{kernel.target.minSilentPct}%</dd>
          </div>
          <div>
            <dt className="inline text-[#7E8494]">ε ≤ </dt>
            <dd className="inline">{kernel.target.maxEpsQ15}</dd>
          </div>
          <div>
            <dt className="inline text-[#7E8494]">lanes ≥ </dt>
            <dd className="inline">{kernel.target.minLanes}</dd>
          </div>
          {kernel.target.maxDeltaQ15 !== undefined && (
            <div>
              <dt className="inline text-[#7E8494]">m = </dt>
              <dd className="inline">{kernel.target.maxDeltaQ15}</dd>
            </div>
          )}
        </dl>
      )}

      {!solved && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" icon={<Crosshair className="h-3.5 w-3.5" />} busy={busy} onClick={() =>
              void act(async () => {
                const k = await huntKernel(kernel.id);
                onHunt(k);
                return k;
              })
            }
            title="Set the simulation to this target's envelope and open the lattice"
          >
            Hunt this
          </Button>
          <Button
            size="sm"
            icon={<Coins className="h-3.5 w-3.5" />}
            onClick={() => (isSignedIn ? setPledging((p) => !p) : onRequireAuth('Sign in to pledge a bounty on a kernel.'))}
            aria-expanded={pledging}
          >
            Pledge a bounty
          </Button>
        </div>
      )}
      {pledging && !solved && (
        <PledgeForm
          kernel={kernel}
          displayName={displayName}
          onDone={(k) => {
            setPledging(false);
            onUpdate(k);
          }}
        />
      )}

      {solved && (
        <div className="mt-3 border-t border-white/[0.06] pt-3">
          <ProofChecks kernel={kernel} />
        </div>
      )}

      <Disclosure
        className="mt-3"
        title={solved ? 'Proof and bounties' : 'Bounties'}
        summary={
          solved && kernel.proof.commitments
            ? `codes ${shortHash(kernel.proof.commitments.codes)}`
            : `${kernel.bounties.length} pledge${kernel.bounties.length === 1 ? '' : 's'}`
        }
        defaultOpen={focused}
      >
        {solved && kernel.proof.commitments && (
          <dl className="grid gap-x-6 gap-y-1 font-mono text-[11.5px] text-[#A3A8B6] sm:grid-cols-2">
            {(['prev', 'next', 'codes', 'truth'] as const).map((key) => (
              <div key={key} className="flex gap-2">
                <dt className="w-14 text-[#7E8494]">{key}</dt>
                <dd className="truncate">{shortHash(kernel.proof.commitments?.[key], 16)}</dd>
              </div>
            ))}
            <div className="flex gap-2">
              <dt className="w-14 text-[#7E8494]">window</dt>
              <dd>
                seq {kernel.proof.seq} · m={kernel.proof.envelope?.maxDeltaQ15} · ε={kernel.proof.envelope?.epsQ15}
              </dd>
            </div>
          </dl>
        )}
        {kernel.bounties.length > 0 ? (
          <ul className="mt-3 space-y-1.5">
            {kernel.bounties.map((b) => (
              <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
                <span className="text-[#D6DAE4]">
                  <span className="font-mono text-white">{formatUsd(b.amountCents)}</span> from {b.sponsor}
                  {b.note && <span className="text-[#8E94A4]"> · {b.note}</span>}
                </span>
                <span className="font-mono text-[11px] text-[#7E8494]">
                  {b.state === 'awarded' ? `owed to ${kernel.solvedBy ?? 'solver'}` : 'pledged'} · not charged
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[12.5px] text-[#8E94A4]">No pledges yet.</p>
        )}
        {solved && canCredit && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-[#A3A8B6]">
            <span>You solved this. Credit:</span>
            <CreditPicker
              value={kernel.solvedBy === 'Anonymous' ? 'anonymous' : 'username'}
              displayName={displayName}
              onChange={(mode) => {
                if (mode === 'username' && (!isSignedIn || !displayName)) {
                  onRequireAuth('Sign in with the account that solved this kernel to show your name.');
                  return;
                }
                void act(() => setKernelCredit(kernel.id, secret ?? '', mode, displayName ?? undefined));
              }}
            />
          </div>
        )}
      </Disclosure>
      {error && <p role="alert" className="mt-2 text-[12px] text-rose-300">{error}</p>}
    </article>
  );
};

const CandidatesPanel: React.FC<{ onClaimed(): void }> = ({ onClaimed }) => {
  const [candidates, setCandidates] = useState<KernelCandidate[]>(() => listCandidates());
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => onCandidatesChanged(setCandidates), []);
  if (candidates.length === 0) return null;

  const claim = async (fp: string) => {
    setBusy(fp);
    setNote(null);
    try {
      const r = await claimCandidate(fp);
      if (r.outcome === 'known') setNote(`Already recorded${r.kernel ? ` as “${r.kernel.title}”` : ''}. Nothing new was added.`);
      else if (r.outcome === 'not_a_kernel') setNote('That window no longer counts as a kernel.');
      onClaimed();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not claim it.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel>
      <PanelHeader
        icon={<Sparkles className="h-4 w-4" />}
        title={`Your candidates (${candidates.length})`}
        description="Verified windows from your runs that could solve or discover a kernel. They stay on this device until you claim one."
      />
      <ul className="mt-3 divide-y divide-white/[0.06]">
        {candidates.map((c) => (
          <li key={c.fingerprint} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[13px] text-white">
                {c.silentPct}% silent at ε={c.envelope.epsQ15}, m={c.envelope.maxDeltaQ15}
              </div>
              <div className="font-mono text-[11px] text-[#7E8494]">
                {c.lanes} lanes · window {c.seq} · {timeAgo(c.foundAtMs)}
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" busy={busy === c.fingerprint} onClick={() => void claim(c.fingerprint)}>
                Claim
              </Button>
              <Button size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => dismissCandidate(c.fingerprint)} aria-label="Dismiss candidate">
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {note && <p className="mt-2 text-[12px] text-[#A3A8B6]">{note}</p>}
    </Panel>
  );
};

const ClaimKeysTools: React.FC = () => {
  const [note, setNote] = useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const download = () => {
    const blob = new Blob([exportClaimKeys()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'workbenchq-kernel-claims.json';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-[#8E94A4]">
      <span>Claim keys let this browser change your credit. Signed-in solvers can do it from any device.</span>
      <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={download}>
        Export keys
      </Button>
      <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
        Import keys
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const n = importClaimKeys(await f.text());
            setNote(`Added ${n} claim key${n === 1 ? '' : 's'}.`);
          } catch (err) {
            setNote(err instanceof Error ? err.message : 'Could not read that file.');
          }
        }}
      />
      {note && <span className="text-[#A3A8B6]">{note}</span>}
    </div>
  );
};

const PostKernelForm: React.FC<{ displayName: string | null; onPosted(k: PublicKernel): void }> = ({ displayName, onPosted }) => {
  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [eps, setEps] = useState('64');
  const [silent, setSilent] = useState('85');
  const [lanes, setLanes] = useState('32');
  const [m, setM] = useState('');
  const [credit, setCredit] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const k = await postKernel({
        title: title.trim(),
        statement: statement.trim(),
        target: {
          maxEpsQ15: Number(eps),
          minSilentPct: Number(silent),
          minLanes: Number(lanes),
          ...(m.trim() ? { maxDeltaQ15: Number(m) } : {}),
        },
        credit,
        displayName: displayName ?? undefined,
      });
      setTitle('');
      setStatement('');
      onPosted(k);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the kernel.');
    } finally {
      setBusy(false);
    }
  };

  const num = (label: string, value: string, set: (v: string) => void, hint: string) => (
    <label className="w-28">
      <span className="text-[11.5px] text-[#8E94A4]" title={hint}>
        {label}
      </span>
      <input className={`${INPUT} mt-1 font-mono`} inputMode="numeric" value={value} onChange={(e) => set(e.target.value.replace(/\D/g, ''))} />
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        <span className="text-[11.5px] text-[#8E94A4]">Title</span>
        <input className={`${INPUT} mt-1`} maxLength={90} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="95% silent at ε ≤ 32" />
      </label>
      <label className="block">
        <span className="text-[11.5px] text-[#8E94A4]">What it would show</span>
        <textarea
          className={`${INPUT} mt-1 min-h-[72px]`}
          maxLength={600}
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
          placeholder="A world model sharp enough that almost every lane needs no correction under a tight error budget."
        />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        {num('ε at most', eps, setEps, 'The run’s eps (Q15) must be at most this')}
        {num('Silent % at least', silent, setSilent, '50 to 100')}
        {num('Lanes at least', lanes, setLanes, '16 to 64')}
        {num('m (optional)', m, setM, 'Fix the clamp, or leave empty for any')}
        <CreditPicker value={credit} onChange={setCredit} displayName={displayName} />
        <Button type="submit" variant="primary" busy={busy} disabled={title.trim().length < 4 || statement.trim().length < 10}>
          Post kernel
        </Button>
      </div>
      {error && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
    </form>
  );
};

export const KernelsOfTruthView: React.FC<Props> = ({ isSignedIn, displayName, onRequireAuth, onOpenAudit, onHunt, focusKernelId }) => {
  const [kernels, setKernels] = useState<PublicKernel[] | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const refresh = useCallback(async () => {
    try {
      setKernels(await listKernels());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load kernels.');
    }
  }, []);

  useEffect(() => {
    if (!isSignedIn) {
      setMine(new Set());
      return;
    }
    listMySolvedKernelIds().then(setMine, () => setMine(new Set()));
  }, [isSignedIn, kernels?.length]);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 15_000);
    const off = onKernelDiscovered(() => void refresh());
    return () => {
      window.clearInterval(t);
      off();
    };
  }, [refresh]);

  const upsert = (k: PublicKernel) =>
    setKernels((prev) => (prev ? (prev.some((x) => x.id === k.id) ? prev.map((x) => (x.id === k.id ? k : x)) : [k, ...prev]) : [k]));

  const counts = useMemo(() => {
    const ks = kernels ?? [];
    return {
      open: ks.filter((k) => k.status === 'open').length,
      in_progress: ks.filter((k) => k.status === 'in_progress').length,
      solved: ks.filter((k) => k.status === 'solved').length,
      pledged: ks.filter((k) => k.status !== 'solved').reduce((s, k) => s + totalPledgedCents(k), 0),
      awarded: ks.filter((k) => k.status === 'solved').reduce((s, k) => s + totalPledgedCents(k), 0),
    };
  }, [kernels]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (kernels ?? []).filter(
      (k) =>
        (filter === 'all' || k.status === filter) &&
        (!q || `${k.title} ${k.statement} ${k.solvedBy ?? ''} ${k.postedBy} ${k.fingerprint ?? ''}`.toLowerCase().includes(q)),
    );
  }, [kernels, filter, query]);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-emphasis">
            <Gem className="h-4 w-4" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em]">Discovery hub</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-white">Kernels of Truth</h1>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[#9499A8]">
            Small facts that local runs prove. Your raw work stays on your device; only a verified kernel and its SNARK receipt are
            shared. Hunt an open kernel, pledge a bounty on one, or find one nobody has recorded yet.
          </p>
        </div>
        <Button variant="secondary" icon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={onOpenAudit}>
          See receipts in Audit
        </Button>
      </header>

      <Panel>
        <StatRow cols={4}>
          <Stat label="Open" value={counts.open} />
          <Stat label="In progress" value={counts.in_progress} tone={counts.in_progress ? 'warning' : 'neutral'} />
          <Stat label="Solved" value={counts.solved} tone={counts.solved ? 'positive' : 'neutral'} />
          <Stat
            label="Bounties pledged"
            value={formatUsd(counts.pledged)}
            hint={counts.awarded ? `${formatUsd(counts.awarded)} awarded · not charged` : 'pledges only · not charged'}
          />
        </StatRow>
      </Panel>

      <Panel>
        <PanelHeader
          icon={<Crosshair className="h-4 w-4" />}
          title="How a kernel is found"
          description="Run the simulation from any tab. Every sealed window that gets a Groth16 receipt and passes the guardrail auditor becomes a candidate on this device. Claim one that meets a target and you solve it; claim a regime nobody has recorded and you discover a new one."
        />
        <p className="mt-3 flex items-start gap-2 text-[12px] text-[#8E94A4]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          A claim sends the proof, the 3-bit packets and the predicted states a receiver already holds. True states, the salt and your
          run never leave the device.
        </p>
        <ClaimKeysTools />
        <Disclosure title="Post an open kernel" summary={isSignedIn ? 'Q15 world-model target' : 'sign in to post'} className="mt-3">
          {isSignedIn ? (
            <PostKernelForm displayName={displayName} onPosted={upsert} />
          ) : (
            <Button variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onRequireAuth('Sign in to post an open kernel.')}>
              Sign in to post
            </Button>
          )}
        </Disclosure>
      </Panel>

      <CandidatesPanel onClaimed={() => void refresh()} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Filter kernels"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All ${kernels?.length ?? ''}` },
            { value: 'open', label: `Open ${counts.open}` },
            { value: 'in_progress', label: `In progress ${counts.in_progress}` },
            { value: 'solved', label: `Solved ${counts.solved}` },
          ]}
        />
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search kernels</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E8494]" />
          <input className={`${INPUT} pl-8`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, solver, regime" />
        </label>
      </div>

      {loadError && <InlineNotice tone="danger">{loadError}</InlineNotice>}

      {kernels === null && !loadError ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.02]" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Gem className="h-6 w-6" />}
          title={filter === 'solved' ? 'No kernels solved yet' : 'Nothing matches'}
          body={filter === 'solved' ? 'Run the simulation: the first verified window that meets a target solves it.' : 'Try another filter or search.'}
        />
      ) : (
        <div className="space-y-3">
          {visible.map((k) => (
            <KernelCard
              key={k.id}
              kernel={k}
              focused={k.id === focusKernelId}
              isSignedIn={isSignedIn}
              displayName={displayName}
              solvedByMe={mine.has(k.id)}
              onUpdate={upsert}
              onRequireAuth={onRequireAuth}
              onHunt={onHunt}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default KernelsOfTruthView;
