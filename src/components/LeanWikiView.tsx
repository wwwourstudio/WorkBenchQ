import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  FilePlus2,
  List,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  GateEnvelope,
  NavTab,
  StepBatchReport,
  UserProfileDoc,
  WikiChatMessage,
  WikiDomainId,
  WikiPaperDoc,
  WikiSortMode,
} from '../types/workbench';
import type { AgentJepaFabricState, UniversalDomainId } from '../engine/agentJepaFabric';
import type { JepaWorldModelState } from '../engine/jepaEngine';
import {
  compileAndRepairLeanApi,
  draftVerifyAndTeachPaper,
  JepaTeachResult,
  LeanCompileRepairResponse,
  processLocalWikiChat,
  sortWikiPapers,
  WIKI_DOMAIN_META,
  WIKI_DOMAINS,
} from '../engine/leanWikiEngine';

interface LeanWikiViewProps {
  papers: WikiPaperDoc[];
  onPublishPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdatePaper: (paper: WikiPaperDoc) => void;
  onDeletePaper: (paperId: string) => Promise<void>;
  onTeachJepa: (domain: UniversalDomainId, repairedLean: string) => JepaTeachResult;
  envelope: GateEnvelope;
  jepaState: JepaWorldModelState;
  fabric: AgentJepaFabricState;
  latestReport: StepBatchReport | null;
  userProfile: UserProfileDoc | null;
  cloudSynced: boolean;
  onNavigate: (tab: NavTab) => void;
}

const AUTO_WRITE_INTERVAL_SEC = 12;
const MAX_AUTO_PAPERS = 64;

const UPCOMING_AUTO_TOPICS: string[] = [
  'Surface-Code Syndrome Crosstalk Envelope',
  'Q15 Saturating Contraction under Burst Shock',
  'IBP Torque-Margin Bounds for Servo Actuators',
  'Spin-Lattice Transition Safety & Regge Stability',
  'Freivalds 64-Round Matmul Parity Certificate',
  'Adaptive Sub-Epsilon Phase Drift Gating',
];

const BROKEN_REPAIRABLE_LEAN = `import Library.Core.Q15Bounds
open WorkBench.Core

theorem wiki_stress_broken_draft :
    envelopeValid {
      epsQ15 := 144,
      maxSqErrQ15 := 2048,
      minMarginQ15 := 512,
      clampAlphaQ15 := 12,
      subEpsDriftCapQ15 := 576,
      maxResyncTicks := 0
    } := by
  nlinarith
  sorry`;

const UNSOUND_QUARANTINE_LEAN = `import Library.Core.Q15Bounds
open WorkBench.Core

theorem unsound_contradiction_attempt : 0 = 1 := by
  sorry`;

function formatTimeAgo(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const LeanWikiView: React.FC<LeanWikiViewProps> = ({
  papers,
  onPublishPaper,
  onUpdatePaper,
  onDeletePaper,
  onTeachJepa,
  envelope,
  jepaState,
  fabric,
  latestReport,
  userProfile,
  cloudSynced,
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<WikiDomainId | 'all'>('all');
  const [sortMode, setSortMode] = useState<WikiSortMode>('newest');
  const [indexMode, setIndexMode] = useState<'articles' | 'qa'>('articles');
  const [viewMode, setViewMode] = useState<'article' | 'compiler'>('article');
  const [mobileIndexOpen, setMobileIndexOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

  const [selectedPaperId, setSelectedPaperId] = useState<string>(papers[0]?.id ?? '');
  const [expandedQaIds, setExpandedQaIds] = useState<Record<string, boolean>>({});
  const [showProofCode, setShowProofCode] = useState<boolean>(true);

  // Continuous Self-Writing Engine state
  const [autoEvolve, setAutoEvolve] = useState<boolean>(true);
  const [isDrafting, setIsDrafting] = useState<boolean>(false);
  const [draftStage, setDraftStage] = useState<string>('');
  const [secondsToNextWrite, setSecondsToNextWrite] = useState<number>(AUTO_WRITE_INTERVAL_SEC);
  const [evolveEpoch, setEvolveEpoch] = useState<number>(papers.length + 1);
  const [latestPublishedPaper, setLatestPublishedPaper] = useState<WikiPaperDoc | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Compiler & Self-Repair Studio state
  const [studioLeanSource, setStudioLeanSource] = useState<string>(BROKEN_REPAIRABLE_LEAN);
  const [studioWitnessSource, setStudioWitnessSource] = useState<string>('');
  const [studioTitle, setStudioTitle] = useState<string>(
    'Auto-Repaired Q15 Envelope Bound Certification',
  );
  const [studioDomain, setStudioDomain] = useState<WikiDomainId>('quantum_control');
  const [studioRunning, setStudioRunning] = useState<boolean>(false);
  const [studioResult, setStudioResult] = useState<LeanCompileRepairResponse | null>(null);

  // Zero-AI Local Wiki Chat state (in slide-over drawer)
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<WikiChatMessage[]>([
    {
      id: 'wiki_welcome',
      role: 'assistant',
      content:
        'Local Wiki Agent ready (100% deterministic Q15 · zero external AI). Ask any question grounded in Lean-verified articles, sort or filter the encyclopedia, summarize the current entry, or say **"Write a paper on surface-code crosstalk"** to compile, auto-repair, and teach JEPA.',
      createdAtMs: Date.now(),
    },
  ]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const draftingRef = useRef<boolean>(false);
  const articleTopRef = useRef<HTMLDivElement | null>(null);

  // Keep selectedPaperId valid when papers list changes
  useEffect(() => {
    if (papers.length === 0) return;
    if (!papers.some((p) => p.id === selectedPaperId)) {
      setSelectedPaperId(papers[0].id);
    }
  }, [papers, selectedPaperId]);

  const filteredPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const byDomain =
      domainFilter === 'all' ? papers : papers.filter((p) => p.domain === domainFilter);
    const bySearch = !q
      ? byDomain
      : byDomain.filter((p) => {
          const qaBlob = p.qaPairs.map((item) => `${item.question} ${item.answer}`).join(' ');
          return `${p.title} ${p.abstract} ${p.theoremName} ${p.domain} ${qaBlob}`
            .toLowerCase()
            .includes(q);
        });
    return sortWikiPapers(bySearch, sortMode);
  }, [papers, domainFilter, searchQuery, sortMode]);

  const allQaEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = filteredPapers.flatMap((paper) =>
      paper.qaPairs.map((qa) => ({
        ...qa,
        paperId: paper.id,
        paperTitle: paper.title,
        domain: paper.domain,
        shaPrefix: paper.statementSha256.slice(0, 10),
      })),
    );
    if (!q) return list;
    return list.filter((item) =>
      `${item.question} ${item.answer} ${item.citedTheorem} ${item.paperTitle}`
        .toLowerCase()
        .includes(q),
    );
  }, [filteredPapers, searchQuery]);

  const activePaper = useMemo(
    () => papers.find((p) => p.id === selectedPaperId) ?? filteredPapers[0] ?? papers[0] ?? null,
    [papers, selectedPaperId, filteredPapers],
  );

  const totalQaCount = useMemo(
    () => papers.reduce((acc, p) => acc + p.qaPairs.length, 0),
    [papers],
  );

  const nextUpcomingTopic = UPCOMING_AUTO_TOPICS[evolveEpoch % UPCOMING_AUTO_TOPICS.length];

  const handleDraftAndVerify = useCallback(
    async (opts?: {
      topic?: string;
      domainOverride?: WikiDomainId;
      exerciseAutoRepair?: boolean;
      focusNewPaper?: boolean;
    }) => {
      if (draftingRef.current) return null;
      draftingRef.current = true;
      setIsDrafting(true);
      const nextSeq = evolveEpoch;
      setEvolveEpoch((prev) => prev + 1);

      try {
        setDraftStage('Drafting Lean 4 theorem & Q15 witness…');
        await new Promise((r) => setTimeout(r, 220));
        setDraftStage('Compiling & running CEGIS self-repair…');

        const { paper, compileResult } = await draftVerifyAndTeachPaper({
          ownerId: userProfile?.uid ?? 'local_operator',
          topic: opts?.topic,
          domainOverride: opts?.domainOverride,
          seq: nextSeq,
          envelope,
          jepaState,
          fabric,
          latestReport,
          exerciseAutoRepair: opts?.exerciseAutoRepair ?? nextSeq % 2 === 0,
          onTeachJepa,
        });

        if (!paper) {
          setStatusNotice(
            `Quarantined unverified draft (${compileResult.diagnostics[0] ?? 'failed Tier-1 gate'}). Nothing added to Wiki.`,
          );
          return null;
        }

        setDraftStage(`Distilling into JEPA Gen-${paper.jepaGeneration}…`);
        await onPublishPaper(paper);
        setLatestPublishedPaper(paper);
        setSecondsToNextWrite(AUTO_WRITE_INTERVAL_SEC);

        if (opts?.focusNewPaper) {
          setSelectedPaperId(paper.id);
          setViewMode('article');
        }
        return paper;
      } finally {
        draftingRef.current = false;
        setIsDrafting(false);
        setDraftStage('');
      }
    },
    [envelope, evolveEpoch, fabric, jepaState, latestReport, onPublishPaper, onTeachJepa, userProfile?.uid],
  );

  // Continuous visible self-writing countdown + auto-draft loop
  useEffect(() => {
    if (!autoEvolve) return;
    if (papers.length >= MAX_AUTO_PAPERS) return;

    const tick = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (draftingRef.current) return;

      setSecondsToNextWrite((prev) => {
        if (prev <= 1) {
          void handleDraftAndVerify({ focusNewPaper: false });
          return AUTO_WRITE_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(tick);
  }, [autoEvolve, handleDraftAndVerify, papers.length]);

  useEffect(() => {
    if (chatDrawerOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [chatMessages, chatDrawerOpen]);

  const handleSelectArticle = (paperId: string) => {
    setSelectedPaperId(paperId);
    setViewMode('article');
    setMobileIndexOpen(false);
    articleTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleRunStudioCompile = async () => {
    if (studioRunning) return;
    setStudioRunning(true);
    try {
      const res = await compileAndRepairLeanApi({
        leanSource: studioLeanSource,
        witnessSource: studioWitnessSource,
        maxIterations: 5,
        domain: studioDomain,
      });
      setStudioResult(res);
      if (res.verified) {
        setStudioLeanSource(res.repairedLeanSource);
        setStudioWitnessSource(res.repairedWitnessSource);
      }
    } finally {
      setStudioRunning(false);
    }
  };

  const handlePublishStudioPaper = async () => {
    if (!studioResult || !studioResult.verified) return;
    const teachResult = onTeachJepa(
      WIKI_DOMAIN_META[studioDomain].fabricDomain,
      studioResult.repairedLeanSource,
    );
    const now = Date.now();
    const newPaper: WikiPaperDoc = {
      id: `wiki_studio_${now.toString(36)}`,
      ownerId: userProfile?.uid ?? 'local_operator',
      title: studioTitle.trim() || `Verified Proof: ${studioResult.theoremName}`,
      domain: studioDomain,
      abstract: `Custom Lean 4 specification compiled through the Hybrid Auto-Repair Studio (${studioResult.repairIterations} CEGIS repair pass${studioResult.repairIterations === 1 ? '' : 'es'}) with Tier 1 axioms only and distilled into the live Q15 JEPA curriculum.`,
      methodology: `Direct formal submission verified by ${studioResult.compilerMode === 'lean4_kernel' ? 'native Lean 4 kernel' : 'Pure Lean 4 Core AST + Q15 bound verifier'} with SHA-256 commitment ${studioResult.statementSha256.slice(0, 16)}.`,
      empiricalTelemetry: `Compile duration ${studioResult.compileDurationMs} ms · JEPA Gen-${teachResult.generation} · OOD MSE ${teachResult.oodBeforeQ15}→${teachResult.oodAfterQ15} Q15.`,
      summaryPoints: [
        `Formally verified theorem \`${studioResult.theoremName}\` under Tier 1 axioms (\`propext\`, \`Quot.sound\`).`,
        `Auto-repair loop resolved all diagnostics in ${studioResult.repairIterations} pass${studioResult.repairIterations === 1 ? '' : 'es'}.`,
        `Distilled into JEPA Gen-${teachResult.generation} with Freivalds ${teachResult.freivaldsPassed ? 'PASS' : 'GUARDED'}.`,
      ],
      theoremName: studioResult.theoremName,
      leanSource: studioResult.repairedLeanSource,
      witnessSource: studioResult.repairedWitnessSource,
      statementSha256: studioResult.statementSha256,
      axiomTier: 'tier1',
      compilerMode: studioResult.compilerMode,
      repairIterations: studioResult.repairIterations,
      repairLog: studioResult.repairLog,
      qaPairs: [
        {
          id: `qa_studio_${now}_1`,
          question: `What did the Lean Auto-Repair Studio verify for \`${studioResult.theoremName}\`?`,
          answer: `It verified the theorem and its concrete NonVacuityAudit witness with zero forbidden tokens (\`sorry\`, \`native_decide\`, raw \`axiom\`) and Tier 1 axioms only, then fed its Q15 bounds to the local JEPA agents.`,
          citedTheorem: studioResult.theoremName,
        },
      ],
      jepaTaught: teachResult.taught,
      jepaGeneration: teachResult.generation,
      jepaOodBeforeQ15: teachResult.oodBeforeQ15,
      jepaOodAfterQ15: teachResult.oodAfterQ15,
      freivaldsPassed: teachResult.freivaldsPassed,
      citationsCount: 1,
      createdAtMs: now,
      updatedAtMs: now,
    };

    await onPublishPaper(newPaper);
    setSelectedPaperId(newPaper.id);
    setViewMode('article');
    setStatusNotice(`Published ${newPaper.theoremName} and taught JEPA Gen-${teachResult.generation}`);
  };

  const handleReteachActivePaper = () => {
    if (!activePaper) return;
    const teachResult = onTeachJepa(
      WIKI_DOMAIN_META[activePaper.domain].fabricDomain,
      activePaper.leanSource,
    );
    const updated: WikiPaperDoc = {
      ...activePaper,
      jepaTaught: true,
      jepaGeneration: teachResult.generation,
      jepaOodBeforeQ15: teachResult.oodBeforeQ15,
      jepaOodAfterQ15: teachResult.oodAfterQ15,
      freivaldsPassed: teachResult.freivaldsPassed,
      citationsCount: activePaper.citationsCount + 1,
      updatedAtMs: Date.now(),
    };
    onUpdatePaper(updated);
    setStatusNotice(
      `Re-taught JEPA from ${activePaper.theoremName} · Gen-${teachResult.generation} · OOD ${teachResult.oodBeforeQ15}→${teachResult.oodAfterQ15} Q15`,
    );
  };

  const submitChatPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setChatInput('');

    const userMsg: WikiChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: clean,
      createdAtMs: Date.now(),
    };
    setChatMessages((prev) => [...prev.slice(-24), userMsg]);

    const result = processLocalWikiChat({
      prompt: clean,
      papers,
      activePaper,
    });

    if (result.nextSortMode) setSortMode(result.nextSortMode);
    if (result.nextDomainFilter) setDomainFilter(result.nextDomainFilter);
    if (result.selectPaperId) {
      setSelectedPaperId(result.selectPaperId);
      setViewMode('article');
    }

    const replyId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setChatMessages((prev) => [
      ...prev.slice(-24),
      {
        id: replyId,
        role: 'assistant',
        content: result.reply,
        createdAtMs: Date.now(),
        citedPaperIds: result.citedPaperIds,
        actionNote: result.actionNote,
      },
    ]);

    if (result.requestDraftTopic) {
      const published = await handleDraftAndVerify({
        topic: result.requestDraftTopic,
        domainOverride: result.requestDraftDomain,
        exerciseAutoRepair: true,
        focusNewPaper: true,
      });
      setChatMessages((prev) => [
        ...prev.slice(-24),
        {
          id: `a_done_${Date.now()}`,
          role: 'assistant',
          content: published
            ? `Published **${published.title}**.\n\n• **Theorem:** \`${published.theoremName}\` (Tier 1 · ${published.repairIterations} repair pass${published.repairIterations === 1 ? '' : 'es'} · SHA \`${published.statementSha256.slice(0, 12)}\`)\n• **JEPA:** Gen-${published.jepaGeneration} · OOD MSE ${published.jepaOodBeforeQ15}→${published.jepaOodAfterQ15} Q15 · Freivalds ${published.freivaldsPassed ? 'PASS' : 'GUARDED'}\n• **Q&A Added:** ${published.qaPairs.length} Lean-grounded answers indexed.`
            : 'Candidate draft failed the Lean 4 Tier-1 gate and was quarantined.',
          createdAtMs: Date.now(),
          citedPaperIds: published ? [published.id] : [],
          actionNote: published ? `Published & taught JEPA Gen-${published.jepaGeneration}` : 'Quarantined draft',
        },
      ]);
    }
  };

  const renderIndexRailContent = () => (
    <div className="flex h-full min-w-0 flex-col">
      {/* Minimal Wikipedia Index Mode Tabs */}
      <div className="flex items-center border-b border-white/[0.08] px-3 pt-2">
        <button
          type="button"
          onClick={() => setIndexMode('articles')}
          className={`flex-1 border-b-2 pb-2 text-[12px] font-medium transition-colors ${
            indexMode === 'articles'
              ? 'border-[#FF5516] text-white'
              : 'border-transparent text-[#858B9C] hover:text-white'
          }`}
        >
          Articles ({filteredPapers.length})
        </button>
        <button
          type="button"
          onClick={() => setIndexMode('qa')}
          className={`flex-1 border-b-2 pb-2 text-[12px] font-medium transition-colors ${
            indexMode === 'qa'
              ? 'border-[#FF5516] text-white'
              : 'border-transparent text-[#858B9C] hover:text-white'
          }`}
        >
          Q&amp;A ({allQaEntries.length})
        </button>
      </div>

      {/* Quiet Category & Sort Filters */}
      <div className="border-b border-white/[0.07] px-3 py-2.5 space-y-2">
        <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11.5px]">
          <button
            type="button"
            onClick={() => setDomainFilter('all')}
            className={`transition-colors ${
              domainFilter === 'all'
                ? 'font-semibold text-[#FF7A45]'
                : 'text-[#8B91A3] hover:text-white'
            }`}
          >
            All
          </button>
          {WIKI_DOMAINS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDomainFilter(d)}
              className={`transition-colors ${
                domainFilter === d
                  ? 'font-semibold text-[#FF7A45]'
                  : 'text-[#8B91A3] hover:text-white'
              }`}
            >
              {WIKI_DOMAIN_META[d].shortLabel}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="wiki-sort-select"
            className="text-[10.5px] uppercase tracking-[0.08em] text-[#757B8C]"
          >
            Sort
          </label>
          <select
            id="wiki-sort-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as WikiSortMode)}
            className="min-w-0 flex-1 rounded border border-white/[0.09] bg-[#0F1117] px-2 py-1 text-[11.5px] text-[#D8DCE8] focus:border-[#FF5516]/60 focus:outline-none"
          >
            <option value="newest">Newest verified</option>
            <option value="jepa_impact">Highest JEPA gain</option>
            <option value="citations">Most cited</option>
            <option value="repairs">Most CEGIS repairs</option>
          </select>
        </div>
      </div>

      {/* Flat Wikipedia Navigation List (strict min-w-0 + zero card clutter + zero clipping) */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-1.5">
        {indexMode === 'articles' ? (
          filteredPapers.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-[#808698]">
              No verified articles match this filter.
            </p>
          ) : (
            <nav aria-label="Encyclopedia articles" className="divide-y divide-white/[0.04]">
              {filteredPapers.map((paper) => {
                const selected = activePaper?.id === paper.id && viewMode === 'article';
                const isJustPublished = latestPublishedPaper?.id === paper.id;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => handleSelectArticle(paper.id)}
                    className={`group flex w-full min-w-0 flex-col border-l-2 px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-l-[#FF5516] bg-white/[0.05]'
                        : 'border-l-transparent hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex w-full min-w-0 items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                      />
                      <span
                        className={`min-w-0 flex-1 line-clamp-2 break-words text-[12.5px] leading-snug ${
                          selected
                            ? 'font-medium text-white'
                            : 'text-[#CDD1DC] group-hover:text-white'
                        }`}
                      >
                        {paper.title}
                      </span>
                    </div>
                    <div className="mt-1 flex w-full min-w-0 items-center justify-between gap-2 pl-3.5 font-mono text-[10.5px] tabular-nums text-[#787E90]">
                      <span className="truncate">
                        {WIKI_DOMAIN_META[paper.domain].shortLabel} · Gen-{paper.jepaGeneration}
                      </span>
                      {isJustPublished ? (
                        <span className="shrink-0 text-emerald-400">new</span>
                      ) : (
                        <span className="shrink-0">{paper.qaPairs.length} Q&amp;A</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </nav>
          )
        ) : allQaEntries.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12px] text-[#808698]">
            No verified Q&amp;A entries match this search.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {allQaEntries.map((item) => {
              const open = Boolean(expandedQaIds[item.id]);
              return (
                <div key={item.id} className="min-w-0 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedQaIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                    }
                    className="flex w-full min-w-0 items-start gap-1.5 text-left"
                  >
                    {open ? (
                      <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                    ) : (
                      <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7A8092]" />
                    )}
                    <span className="min-w-0 flex-1 break-words text-[12px] leading-snug text-[#DCE0EB]">
                      {item.question}
                    </span>
                  </button>
                  {open && (
                    <div className="mt-2 space-y-1.5 pl-5 text-[12px] leading-relaxed text-[#B6BCCB]">
                      <p className="break-words">{item.answer}</p>
                      <button
                        type="button"
                        onClick={() => handleSelectArticle(item.paperId)}
                        className="inline-flex items-center gap-1 font-mono text-[10.5px] text-cyan-300 hover:text-white"
                      >
                        <span className="truncate">Read full article</span>
                        <ArrowRight className="h-3 w-3 shrink-0" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const isSeededPaper = (id: string) =>
    id.startsWith('wiki_q15_') ||
    id.startsWith('wiki_quantum_') ||
    id.startsWith('wiki_ibp_') ||
    id.startsWith('wiki_semigroup_') ||
    id.startsWith('wiki_materials_') ||
    id.startsWith('wiki_quadratic_');

  return (
    <div className="mx-auto flex w-full max-w-[1380px] flex-col overflow-x-clip px-3 py-3 sm:px-6 sm:py-5">
      {/* Calm Wikipedia-style Top Editorial Bar */}
      <header className="flex flex-col gap-3 border-b border-white/[0.1] pb-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BookOpen className="h-5 w-5 shrink-0 text-[#FF5516]" />
            <div className="min-w-0">
              <h1 className="truncate text-[18px] font-semibold tracking-tight text-white">
                Lean Scientific Wiki
              </h1>
              <p className="truncate font-mono text-[11px] tabular-nums text-[#858B9D]">
                {papers.length} verified articles · {totalQaCount} Q&amp;A · JEPA Gen-{fabric.generation} ·{' '}
                {cloudSynced ? 'Cloud synced' : 'Local archive'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileIndexOpen((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161D] px-3 text-[12px] font-medium text-white lg:hidden"
          >
            <List className="h-4 w-4 text-[#FF5516]" />
            <span>Index</span>
          </button>
        </div>

        {/* Encyclopedia Search */}
        <div className="relative w-full lg:max-w-[340px] lg:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767C8E]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search encyclopedia, theorems, Q&A…"
            aria-label="Search Lean Scientific Wiki"
            className="w-full rounded-lg border border-white/[0.1] bg-[#111319] py-2 pl-8 pr-3 text-[12.5px] text-white placeholder-[#6D7384] focus:border-[#FF5516]/60 focus:outline-none sm:py-1.5"
          />
        </div>

        {/* Quiet Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoEvolve((v) => !v)}
            className={`inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11.5px] tabular-nums transition-colors ${
              autoEvolve
                ? 'border-emerald-400/30 bg-emerald-500/[0.08] text-emerald-200 hover:bg-emerald-500/15'
                : 'border-white/[0.12] bg-[#14161D] text-[#A2A8B8] hover:text-white'
            }`}
            title="Toggle continuous self-writing Lean-verified paper loop"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                autoEvolve ? 'animate-pulse bg-emerald-400' : 'bg-[#6E7485]'
              }`}
            />
            {autoEvolve ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>
              {!autoEvolve
                ? 'Auto-Write Paused'
                : isDrafting
                ? 'Writing Paper…'
                : `Auto-Write · ${secondsToNextWrite}s`}
            </span>
          </button>

          <button
            type="button"
            disabled={isDrafting}
            onClick={() => void handleDraftAndVerify({ focusNewPaper: true })}
            className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#ff6933] disabled:opacity-60"
          >
            {isDrafting ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FilePlus2 className="h-3.5 w-3.5" />
            )}
            <span>Write Paper</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'article' ? 'compiler' : 'article'))}
            className={`inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
              viewMode === 'compiler'
                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                : 'border-white/[0.12] bg-[#14161D] text-[#D0D4DF] hover:text-white'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>{viewMode === 'compiler' ? 'Article View' : 'Compiler'}</span>
          </button>

          <button
            type="button"
            onClick={() => setChatDrawerOpen(true)}
            className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161D] px-2.5 py-1.5 text-[12px] font-medium text-[#D0D4DF] transition-colors hover:border-[#FF5516]/60 hover:text-white"
          >
            <MessageSquare className="h-3.5 w-3.5 text-[#FF5516]" />
            <span>Wiki Chat</span>
          </button>
        </div>
      </header>

      {/* Mobile Collapsible Encyclopedia Index */}
      {mobileIndexOpen && (
        <div className="mt-3 max-h-[380px] overflow-hidden rounded-xl border border-white/[0.1] bg-[#13151C] lg:hidden">
          {renderIndexRailContent()}
        </div>
      )}

      {/* Clean 2-Column Wikipedia Body */}
      <div className="mt-4 flex min-w-0 flex-1 items-start gap-6 lg:gap-8">
        {/* Left Calm Wiki Sidebar (Desktop) */}
        <aside className="hidden lg:flex lg:sticky lg:top-[72px] lg:h-[calc(100vh-152px)] lg:w-[260px] lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.08] lg:pr-2">
          {renderIndexRailContent()}
        </aside>

        {/* Main Spacious Encyclopedia Reading Column */}
        <main ref={articleTopRef} className="min-w-0 flex-1 pb-10">
          {/* Live Continuous Self-Writing Ticker (calm editorial line) */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#13151C]/90 px-3.5 py-2 text-[12px]">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isDrafting
                    ? 'animate-ping bg-[#FF5516]'
                    : autoEvolve
                    ? 'bg-emerald-400'
                    : 'bg-[#6B7183]'
                }`}
              />
              {isDrafting ? (
                <span className="truncate font-mono text-[11.5px] text-[#FF9970]">
                  {draftStage || 'Auto-writing & verifying next Lean 4 article…'}
                </span>
              ) : autoEvolve ? (
                <span className="truncate text-[#C4C9D6]">
                  <span className="font-mono text-[11px] tabular-nums text-emerald-300">
                    Next auto-article in {secondsToNextWrite}s
                  </span>
                  <span className="mx-1.5 text-[#646A7B]">·</span>
                  <span className="text-[#9FA5B5]">{nextUpcomingTopic}</span>
                </span>
              ) : (
                <span className="text-[#8E94A6]">
                  Self-writing loop paused — resume to continuously compile new Lean-verified papers.
                </span>
              )}
            </div>

            {latestPublishedPaper && latestPublishedPaper.id !== activePaper?.id && (
              <button
                type="button"
                onClick={() => handleSelectArticle(latestPublishedPaper.id)}
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-emerald-300 hover:text-white"
              >
                <span>New paper ready</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>

          {statusNotice && (
            <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/[0.07] px-3.5 py-2 font-mono text-[11.5px] text-emerald-100">
              <span className="min-w-0 break-words">{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className="shrink-0 text-emerald-300 hover:text-white"
                aria-label="Dismiss notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {viewMode === 'compiler' ? (
            /* Hybrid Lean 4 Compiler & CEGIS Auto-Repair Studio */
            <article className="max-w-[860px] space-y-5">
              <div className="border-b border-white/[0.12] pb-3">
                <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#858B9D]">
                  Lean Scientific Wiki · Verification Gate
                </div>
                <h2 className="mt-1 text-[24px] font-semibold tracking-tight text-white">
                  Lean 4 Compiler &amp; CEGIS Auto-Repair Studio
                </h2>
                <p className="mt-1 text-[13.5px] text-[#9EA4B5]">
                  Every file is verified against Pure Lean 4 Core Tier-1 axioms and a concrete non-vacuity witness before entering the Wiki or teaching JEPA.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStudioLeanSource(BROKEN_REPAIRABLE_LEAN);
                    setStudioWitnessSource('');
                    setStudioTitle('Self-Repaired Q15 Sub-Epsilon Envelope Certification');
                    setStudioResult(null);
                  }}
                  className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[12px] font-medium text-amber-200 hover:bg-amber-500/20"
                >
                  Load Broken Draft (Auto-Repairable)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudioLeanSource(UNSOUND_QUARANTINE_LEAN);
                    setStudioWitnessSource('');
                    setStudioTitle('Unsound Goal Quarantine Test');
                    setStudioResult(null);
                  }}
                  className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[12px] font-medium text-rose-200 hover:bg-rose-500/20"
                >
                  Test Unsound Proof (Quarantine)
                </button>
                {activePaper && (
                  <button
                    type="button"
                    onClick={() => {
                      setStudioLeanSource(activePaper.leanSource);
                      setStudioWitnessSource(activePaper.witnessSource);
                      setStudioTitle(activePaper.title);
                      setStudioDomain(activePaper.domain);
                      setStudioResult(null);
                    }}
                    className="rounded-lg border border-white/[0.12] bg-[#14161D] px-3 py-1.5 text-[12px] text-[#D2D6E2] hover:text-white"
                  >
                    Load Current Article
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#7D8394]">
                    Article Title
                  </label>
                  <input
                    type="text"
                    value={studioTitle}
                    onChange={(e) => setStudioTitle(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-[13px] text-white focus:border-[#FF5516]/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#7D8394]">
                    Domain
                  </label>
                  <select
                    value={studioDomain}
                    onChange={(e) => setStudioDomain(e.target.value as WikiDomainId)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 py-2 text-[13px] text-white focus:border-[#FF5516]/60 focus:outline-none"
                  >
                    {WIKI_DOMAINS.map((d) => (
                      <option key={d} value={d}>
                        {WIKI_DOMAIN_META[d].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#7D8394]">
                  Lean 4 Theorem Source
                </label>
                <textarea
                  value={studioLeanSource}
                  onChange={(e) => setStudioLeanSource(e.target.value)}
                  rows={9}
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed text-[#E3E6F0] focus:border-cyan-400/50 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#7D8394]">
                  NonVacuityAudit Witness (auto-synthesized if empty)
                </label>
                <textarea
                  value={studioWitnessSource}
                  onChange={(e) => setStudioWitnessSource(e.target.value)}
                  rows={4}
                  spellCheck={false}
                  placeholder="Leave blank to let CEGIS synthesize and verify a concrete witness…"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed text-[#D8DCE8] placeholder-[#5F6576] focus:border-cyan-400/50 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={studioRunning}
                  onClick={() => void handleRunStudioCompile()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-4 py-2 text-[12.5px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-60"
                >
                  {studioRunning ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Code2 className="h-3.5 w-3.5" />
                  )}
                  <span>{studioRunning ? 'Compiling & Repairing…' : 'Compile & Auto-Repair'}</span>
                </button>

                {studioResult?.verified && (
                  <button
                    type="button"
                    onClick={() => void handlePublishStudioPaper()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#ff6933]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Publish to Wiki &amp; Teach JEPA</span>
                  </button>
                )}
              </div>

              {studioResult && (
                <div
                  className={`rounded-lg border p-4 space-y-3 ${
                    studioResult.verified
                      ? 'border-emerald-400/30 bg-emerald-500/[0.06]'
                      : 'border-rose-400/35 bg-rose-500/[0.07]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {studioResult.verified ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-rose-400" />
                      )}
                      <span className="text-[13.5px] font-semibold text-white">
                        {studioResult.verified
                          ? `Tier-1 Verified (${studioResult.theoremName})`
                          : 'Quarantined — Failed Lean 4 Gate'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#A6ACBD]">
                      {studioResult.compileDurationMs} ms · SHA {studioResult.statementSha256.slice(0, 12)}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {studioResult.repairLog.map((step) => (
                      <div
                        key={step.pass}
                        className="rounded border border-white/[0.08] bg-[#0F1117] p-2.5 text-[11.5px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                          <span className={step.passed ? 'text-emerald-300' : 'text-amber-300'}>
                            Pass {step.pass} · {step.passed ? 'PASS' : 'REPAIRING'}
                          </span>
                          <span className="text-[#8E94A6]">{step.appliedFix}</span>
                        </div>
                        {step.diagnostics.length > 0 && (
                          <ul className="mt-1.5 space-y-0.5 font-mono text-[10.5px] text-rose-200/90">
                            {step.diagnostics.map((d, idx) => (
                              <li key={idx}>• {d}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ) : activePaper ? (
            /* Authentic Wikipedia / nLab Editorial Article Layout */
            <article className="max-w-[920px]">
              {/* Wikipedia Masthead */}
              <div className="border-b border-white/[0.12] pb-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#8B91A3]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span>Lean Scientific Wiki</span>
                    <span className="text-[#5C6273]">/</span>
                    <button
                      type="button"
                      onClick={() => setDomainFilter(activePaper.domain)}
                      className="text-[#D2D6E2] hover:text-[#FF7A45]"
                    >
                      {WIKI_DOMAIN_META[activePaper.domain].label}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
                    <button
                      type="button"
                      onClick={handleReteachActivePaper}
                      className="inline-flex items-center gap-1 text-cyan-300 hover:text-white"
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      <span>Teach JEPA</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioLeanSource(activePaper.leanSource);
                        setStudioWitnessSource(activePaper.witnessSource);
                        setStudioTitle(activePaper.title);
                        setStudioDomain(activePaper.domain);
                        setStudioResult(null);
                        setViewMode('compiler');
                      }}
                      className="inline-flex items-center gap-1 text-[#A7ADBE] hover:text-white"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      <span>Edit in Compiler</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChatDrawerOpen(true);
                        void submitChatPrompt(`Summarize ${activePaper.theoremName}`);
                      }}
                      className="inline-flex items-center gap-1 text-[#A7ADBE] hover:text-white"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>Summarize</span>
                    </button>
                    {!isSeededPaper(activePaper.id) && (
                      <button
                        type="button"
                        onClick={() => void onDeletePaper(activePaper.id)}
                        className="inline-flex items-center gap-1 text-rose-300/80 hover:text-rose-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>

                <h1 className="mt-2 break-words text-[24px] font-semibold leading-[1.2] tracking-[-0.02em] text-white sm:text-[30px]">
                  {activePaper.title}
                </h1>

                <p className="mt-1.5 text-[12px] text-[#83899B]">
                  From the Lean-Verified Scientific Encyclopedia · Updated{' '}
                  {formatTimeAgo(activePaper.updatedAtMs)} · Certified with Tier-1 axioms only (
                  <code className="font-mono text-[#B9C0D2]">propext</code>,{' '}
                  <code className="font-mono text-[#B9C0D2]">Quot.sound</code>)
                </p>
              </div>

              {/* Article Body with Classic Right-Floated Wikipedia Infobox */}
              <div className="mt-5">
                {/* Wikipedia Infobox */}
                <aside className="mb-5 w-full rounded-lg border border-white/[0.1] bg-[#13151C] text-[12px] lg:float-right lg:mb-4 lg:ml-6 lg:w-[276px]">
                  <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5">
                    <span className="font-semibold text-white">Formal Certificate</span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      TIER 1 PASS
                    </span>
                  </div>
                  <dl className="divide-y divide-white/[0.06] px-3.5">
                    <div className="py-2">
                      <dt className="font-mono text-[10px] uppercase tracking-[0.07em] text-[#7D8394]">
                        Theorem
                      </dt>
                      <dd className="mt-0.5 break-all font-mono text-[11px] text-[#E3E7F2]">
                        {activePaper.theoremName}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">SHA-256</dt>
                      <dd className="font-mono text-[11px] tabular-nums text-[#D4D8E4]">
                        {activePaper.statementSha256.slice(0, 12)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">Verifier</dt>
                      <dd className="font-mono text-[11px] text-[#D4D8E4]">
                        {activePaper.compilerMode === 'lean4_kernel' ? 'Lean 4 Kernel' : 'Core AST'}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">JEPA Taught</dt>
                      <dd className="font-mono text-[11px] tabular-nums text-white">
                        Gen-{activePaper.jepaGeneration}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">OOD MSE (Q15)</dt>
                      <dd className="font-mono text-[11px] tabular-nums text-emerald-300">
                        {activePaper.jepaOodBeforeQ15} → {activePaper.jepaOodAfterQ15}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">Freivalds 64-Rd</dt>
                      <dd className="font-mono text-[11px] text-cyan-300">
                        {activePaper.freivaldsPassed ? 'PASS' : 'GUARDED'}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">CEGIS Repairs</dt>
                      <dd className="font-mono text-[11px] tabular-nums text-[#D4D8E4]">
                        {activePaper.repairIterations} pass
                        {activePaper.repairIterations === 1 ? '' : 'es'}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="text-[#858B9D]">Citations</dt>
                      <dd className="font-mono text-[11px] tabular-nums text-[#D4D8E4]">
                        {activePaper.citationsCount}
                      </dd>
                    </div>
                  </dl>
                  <div className="border-t border-white/[0.08] px-3.5 py-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('neural')}
                      className="inline-flex w-full items-center justify-between text-[11.5px] text-[#9EA4B5] hover:text-white"
                    >
                      <span>Inspect in Neural Engine</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </aside>

                {/* Lead Abstract */}
                <p className="text-[15px] leading-[1.72] text-[#E2E5EE]">{activePaper.abstract}</p>

                {/* Classic Wikipedia Table of Contents */}
                <nav
                  aria-label="Article contents"
                  className="my-5 inline-block min-w-[230px] rounded-lg border border-white/[0.09] bg-[#13151C] px-4 py-3 text-[12.5px]"
                >
                  <div className="mb-1.5 font-semibold text-white">Contents</div>
                  <ol className="space-y-1 text-[#9AB8E8]">
                    <li>
                      <a href="#wiki-sec-findings" className="hover:text-white hover:underline">
                        1 Key Findings
                      </a>
                    </li>
                    <li>
                      <a href="#wiki-sec-methodology" className="hover:text-white hover:underline">
                        2 Methodology &amp; Telemetry
                      </a>
                    </li>
                    <li>
                      <a href="#wiki-sec-proof" className="hover:text-white hover:underline">
                        3 Formal Lean 4 Proof &amp; Witness
                      </a>
                    </li>
                    {activePaper.repairLog.length > 0 && (
                      <li>
                        <a href="#wiki-sec-repairs" className="hover:text-white hover:underline">
                          4 CEGIS Auto-Repair Log
                        </a>
                      </li>
                    )}
                    <li>
                      <a href="#wiki-sec-qa" className="hover:text-white hover:underline">
                        {activePaper.repairLog.length > 0 ? '5' : '4'} Questions &amp; Answers (
                        {activePaper.qaPairs.length})
                      </a>
                    </li>
                  </ol>
                </nav>

                {/* Section 1: Key Findings */}
                <section id="wiki-sec-findings" className="mt-6">
                  <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                    Key Findings
                  </h2>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-[14.5px] leading-[1.68] text-[#D7DBE6]">
                    {activePaper.summaryPoints.map((pt, idx) => (
                      <li key={idx} className="break-words">
                        {pt}
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Section 2: Methodology & Telemetry */}
                <section id="wiki-sec-methodology" className="mt-7">
                  <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                    Methodology &amp; Empirical Telemetry
                  </h2>
                  <p className="mt-3 text-[14.5px] leading-[1.7] text-[#D7DBE6]">
                    {activePaper.methodology}
                  </p>
                  <p className="mt-2.5 font-mono text-[12px] leading-relaxed text-[#9FA6B8]">
                    {activePaper.empiricalTelemetry}
                  </p>
                </section>

                {/* Section 3: Formal Lean 4 Proof & Concrete Witness */}
                <section id="wiki-sec-proof" className="clear-both mt-7">
                  <div className="flex items-center justify-between border-b border-white/[0.09] pb-1.5">
                    <h2 className="text-[18px] font-semibold tracking-tight text-white">
                      Formal Lean 4 Proof &amp; NonVacuity Witness
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowProofCode((v) => !v)}
                      className="font-mono text-[11px] text-[#9EA4B5] hover:text-white"
                    >
                      {showProofCode ? 'Collapse' : 'Expand'}
                    </button>
                  </div>

                  {showProofCode && (
                    <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                      <div className="min-w-0">
                        <div className="mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.07em] text-[#7D8394]">
                          Verified Theorem
                        </div>
                        <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#E3E7F2]">
                          {activePaper.leanSource}
                        </pre>
                      </div>
                      <div className="min-w-0">
                        <div className="mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.07em] text-[#7D8394]">
                          NonVacuityAudit Concrete Witness
                        </div>
                        <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#C4CBE0]">
                          {activePaper.witnessSource}
                        </pre>
                      </div>
                    </div>
                  )}
                </section>

                {/* Section 4: CEGIS Auto-Repair Log */}
                {activePaper.repairLog.length > 0 && (
                  <section id="wiki-sec-repairs" className="mt-7">
                    <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                      CEGIS Auto-Repair Log
                    </h2>
                    <div className="mt-3 divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111319]">
                      {activePaper.repairLog.map((step) => (
                        <div
                          key={step.pass}
                          className="flex flex-wrap items-baseline justify-between gap-2 px-3.5 py-2.5 font-mono text-[11.5px]"
                        >
                          <span className={step.passed ? 'text-emerald-300' : 'text-amber-300'}>
                            Pass {step.pass} · {step.passed ? 'PASS' : 'REPAIRED'}
                          </span>
                          <span className="min-w-0 break-words text-[#B5BCCB]">
                            {step.appliedFix}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Section 5: Questions & Answers */}
                <section id="wiki-sec-qa" className="mt-7">
                  <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                    Verified Questions &amp; Answers
                  </h2>
                  <div className="mt-3 divide-y divide-white/[0.07]">
                    {activePaper.qaPairs.map((qa) => (
                      <div key={qa.id} className="py-3.5 first:pt-1">
                        <h3 className="text-[14.5px] font-medium leading-snug text-white">
                          {qa.question}
                        </h3>
                        <p className="mt-1.5 text-[14px] leading-[1.68] text-[#C8CDD9]">
                          {qa.answer}
                        </p>
                        <div className="mt-1.5 font-mono text-[11px] text-[#7D8496]">
                          Cited theorem: <span className="text-cyan-300/90">{qa.citedTheorem}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Recently Self-Written Articles Footer */}
                {papers.length > 1 && (
                  <section className="mt-8 border-t border-white/[0.1] pt-5">
                    <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#7D8394]">
                      Recently Self-Written &amp; Verified Articles
                    </div>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {papers.slice(0, 4).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectArticle(p.id)}
                          className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#13151C]/70 px-3 py-2 text-left transition-colors hover:border-white/[0.16] hover:bg-[#171A23]"
                        >
                          <span className="min-w-0 truncate text-[12.5px] text-[#DCE0EB]">
                            {p.title}
                          </span>
                          <span className="shrink-0 font-mono text-[10.5px] text-emerald-300">
                            Gen-{p.jepaGeneration}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </article>
          ) : (
            <div className="py-16 text-center text-[14px] text-[#8D93A4]">
              Select an article from the index or click Write Paper to generate a Lean-verified entry.
            </div>
          )}
        </main>
      </div>

      {/* Slide-Over Local Zero-AI Wiki Agent Chat Drawer */}
      {chatDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]"
          onClick={() => setChatDrawerOpen(false)}
        >
          <aside
            className="flex h-full w-full max-w-[420px] flex-col border-l border-white/[0.1] bg-[#12141B] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.09] px-4 py-3">
              <div>
                <h2 className="text-[14px] font-semibold text-white">Local Wiki Agent</h2>
                <p className="font-mono text-[10.5px] text-[#858B9D]">
                  100% local Q15 engine · sort, summarize, or write Lean papers
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatDrawerOpen(false)}
                aria-label="Close Wiki Chat"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9BA1B2] hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-white/[0.07] px-4 py-2.5">
              {[
                'Sort by JEPA impact',
                activePaper ? `Summarize ${activePaper.theoremName}` : 'Summarize latest',
                'Write a paper on surface-code crosstalk',
                'How does Q15 prevent overflow?',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => void submitChatPrompt(preset)}
                  className="rounded border border-white/[0.1] bg-[#181B24] px-2 py-1 text-[11px] text-[#CFD3DF] transition-colors hover:border-[#FF5516]/50 hover:text-white"
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg px-3 py-2.5 text-[12.5px] leading-relaxed ${
                    msg.role === 'user'
                      ? 'ml-6 border border-[#FF5516]/30 bg-[#FF5516]/12 text-white'
                      : 'border border-white/[0.08] bg-[#171A23] text-[#D7DBE6]'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                  {msg.actionNote && (
                    <div className="mt-1.5 font-mono text-[10.5px] text-emerald-300">
                      {msg.actionNote}
                    </div>
                  )}
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitChatPrompt(chatInput);
              }}
              className="border-t border-white/[0.09] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask, sort, summarize, or draft a Lean paper…"
                  className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 text-[12.5px] text-white placeholder-[#6D7384] focus:border-[#FF5516]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send wiki prompt"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FF5516] text-white hover:bg-[#ff6933]"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
};
