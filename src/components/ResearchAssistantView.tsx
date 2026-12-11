import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Loader2,
  MessageSquare,
  Play,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  ResearchAgentModel,
  ResearchFollowupTurn,
  ResearchInteractionSnapshot,
  ResearchToolScope,
  SavedResearchReport,
  TokenActionKey,
  UserProfileDoc,
} from '../types/workbench';
import { TOKEN_FEE_SCHEDULE } from '../config/tiers';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ResearchAssistantViewProps {
  onShowToast?: (msg: string) => void;
  userProfile?: UserProfileDoc | null;
  savedReports?: SavedResearchReport[];
  onSaveReport?: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport?: (reportId: string) => Promise<void>;
  onDiscussInChat?: (summary: string) => void;
  onLoadQasmToComposer?: (qasm: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
}

const RESEARCH_PRESETS = [
  {
    title: 'QPU Hardware Benchmarks (2025–2026)',
    subtitle: 'IBM Heron r2 vs IonQ Forte vs QuEra Aquila fidelities & connectivity',
    prompt:
      'Compare the measured two-qubit gate error rates, coherence times (T1/T2), qubit topologies, and recent error-correction milestones across IBM Heron r2, IonQ Forte, QuEra Aquila, and Rigetti Ankaa-3. Include a structured comparison table and cite primary vendor or peer-reviewed sources.',
  },
  {
    title: 'Fault-Tolerant qLDPC & Surface Codes',
    subtitle: 'Break-even thresholds, syndrome extraction latency & decoder scaling',
    prompt:
      'Investigate the latest experimental demonstrations and architectural trade-offs between surface codes and qLDPC codes (including bivariate bicycle codes) for real-time syndrome decoding latency and physical-to-logical qubit overhead.',
  },
  {
    title: 'Lean 4 & Formal Hardware Verification',
    subtitle: 'Theorem proving for quantum compilers & fixed-point DSP/GPU kernels',
    prompt:
      'Survey current industrial and academic uses of Lean 4 and Coq/Rocq for formally verifying quantum circuit compilers, ZX-calculus rewrites, and deterministic fixed-point GPU/DSP kernels.',
  },
  {
    title: 'DeepMind FQC & Ecosystem Audit',
    subtitle: 'Audit google-deepmind/formal-quantum-computation & core JAX/Lean repos',
    prompt:
      'Perform a comprehensive technical audit of https://github.com/google-deepmind/formal-quantum-computation (QuantumComputation, QuantumComputationSpecs, discoveries branch, Lean 4 QHL with classical variables, resource counting) and the broader https://github.com/google-deepmind ecosystem (formal-papers, alphageometry, ferminet, torax, optax, chex, mctx, penzai, mujoco, alphafold3, WeatherNext), detailing architecture, verification guarantees, and gaps.',
  },
];

const REPORT_TEMPLATES = [
  {
    id: 'structured',
    label: 'Executive + Data Table + Citations',
    instruction:
      'Structure the report with: 1. Executive Summary, 2. Comparative Technical Analysis (include a markdown data table), 3. Key Quantitative Findings & Risks, 4. Cited Sources.',
  },
  {
    id: 'literature',
    label: 'Technical Literature Survey',
    instruction:
      'Structure the report as a rigorous literature & engineering survey with methodology comparisons, empirical benchmarks, open limitations, and inline source citations.',
  },
  {
    id: 'brief',
    label: 'Concise Decision Brief',
    instruction:
      'Keep the report crisp and decision-oriented: Summary Verdict, Evidence Matrix, Trade-Offs, and Verified References.',
  },
];

function safeParseCitationDomain(url?: string): string {
  if (!url) return 'Web Source';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Web Source';
  }
}

const ElapsedTimerText: React.FC<{ active: boolean; startedAtMs: number; prefix?: string }> = memo(
  ({ active, startedAtMs, prefix = '' }) => {
    const [elapsedSec, setElapsedSec] = useState(0);

    useEffect(() => {
      if (!active || startedAtMs <= 0) {
        setElapsedSec(0);
        return;
      }
      const update = () => {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)));
      };
      update();
      const id = window.setInterval(update, 1000);
      return () => window.clearInterval(id);
    }, [active, startedAtMs]);

    if (!active) return null;
    return <>{prefix}{elapsedSec}s</>;
  },
);

ElapsedTimerText.displayName = 'ElapsedTimerText';

export const ResearchAssistantView: React.FC<ResearchAssistantViewProps> = ({
  onShowToast,
  userProfile = null,
  savedReports = [],
  onSaveReport,
  onDeleteReport,
  onDiscussInChat,
  onLoadQasmToComposer,
  onBillTokenAction,
}) => {
  const [question, setQuestion] = useState('');
  const [agentModel, setAgentModel] = useState<ResearchAgentModel>('deep-research-preview-04-2026');
  const [toolScope, setToolScope] = useState<ResearchToolScope>('all');
  const [collaborativePlanning, setCollaborativePlanning] = useState(true);
  const [templateId, setTemplateId] = useState(REPORT_TEMPLATES[0].id);

  const [session, setSession] = useState<ResearchInteractionSnapshot | null>(null);
  const [phase, setPhase] = useState<
    'idle' | 'starting' | 'polling_plan' | 'awaiting_plan_approval' | 'polling_report' | 'completed' | 'failed'
  >('idle');
  const [planFeedback, setPlanFeedback] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [runStartedAtMs, setRunStartedAtMs] = useState(0);
  const [copiedReport, setCopiedReport] = useState(false);
  const [savingToCloud, setSavingToCloud] = useState(false);

  const [followupInput, setFollowupInput] = useState('');
  const [followupBusy, setFollowupBusy] = useState(false);
  const [followups, setFollowups] = useState<ResearchFollowupTurn[]>([]);
  const [lastFollowupInteractionId, setLastFollowupInteractionId] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const activePollIdRef = useRef<string | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);

  const stopPolling = () => {
    activePollIdRef.current = null;
    if (pollAbortRef.current) {
      pollAbortRef.current.abort();
      pollAbortRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const startElapsedClock = () => {
    setRunStartedAtMs(Date.now());
  };

  const pollInteraction = async (
    interactionId: string,
    targetMode: 'plan' | 'report',
    usedAgent: ResearchAgentModel,
    isCollabPlan: boolean,
  ) => {
    activePollIdRef.current = interactionId;

    const tick = async () => {
      if (activePollIdRef.current !== interactionId) return;
      if (typeof document !== 'undefined' && document.hidden) {
        pollTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 4500);
        return;
      }

      if (pollAbortRef.current) {
        pollAbortRef.current.abort();
      }
      const controller = new AbortController();
      pollAbortRef.current = controller;

      try {
        const res = await fetch(`/api/research/${encodeURIComponent(interactionId)}`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as Partial<ResearchInteractionSnapshot> & { error?: string };

        if (activePollIdRef.current !== interactionId) return;

        if (!res.ok) {
          throw new Error(data.error || `Research status check failed (${res.status}).`);
        }

        const snapshot: ResearchInteractionSnapshot = {
          interactionId: data.interactionId || interactionId,
          status: data.status || 'in_progress',
          agent: usedAgent,
          collaborativePlanning: isCollabPlan,
          reportMarkdown: data.reportMarkdown || '',
          thoughts: Array.isArray(data.thoughts) ? data.thoughts : [],
          searchSteps: Array.isArray(data.searchSteps) ? data.searchSteps : [],
          visitedUrls: Array.isArray(data.visitedUrls) ? data.visitedUrls : [],
          citations: Array.isArray(data.citations) ? data.citations : [],
          codeSteps: Array.isArray(data.codeSteps) ? data.codeSteps : [],
          images: Array.isArray(data.images) ? data.images : [],
          error: data.error,
        };

        setSession(snapshot);

        if (snapshot.status === 'completed') {
          stopPolling();
          if (targetMode === 'plan') {
            setPhase('awaiting_plan_approval');
          } else {
            setPhase('completed');
            setLastFollowupInteractionId(snapshot.interactionId);
            onShowToast?.('Compiled autonomous research report');
          }
          return;
        }

        if (snapshot.status === 'failed' || snapshot.status === 'cancelled') {
          stopPolling();
          setPhase('failed');
          setErrorBanner(
            snapshot.error || `Research task ended with status "${snapshot.status}".`,
          );
          return;
        }

        pollTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 4500);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        stopPolling();
        setPhase('failed');
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to poll autonomous research progress.',
        );
      }
    };

    await tick();
  };

  const handleLaunchResearch = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? question).trim();
    if (!prompt) return;

    if (onBillTokenAction) {
      const approved = await onBillTokenAction('research_launch');
      if (!approved) return;
    }

    stopPolling();
    setErrorBanner(null);
    setFollowups([]);
    setLastFollowupInteractionId(null);
    setPlanFeedback('');
    setPhase('starting');
    startElapsedClock();

    const template = REPORT_TEMPLATES.find((t) => t.id === templateId);

    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          agent: agentModel,
          collaborativePlanning,
          toolScope,
          reportFormat: template?.instruction,
        }),
      });
      const data = (await res.json()) as Partial<ResearchInteractionSnapshot> & { error?: string };
      if (!res.ok || !data.interactionId) {
        throw new Error(data.error || `Failed to start Deep Research (${res.status}).`);
      }

      const initialSnapshot: ResearchInteractionSnapshot = {
        interactionId: data.interactionId,
        status: data.status || 'in_progress',
        agent: agentModel,
        collaborativePlanning,
        reportMarkdown: data.reportMarkdown || '',
        thoughts: data.thoughts ?? [],
        searchSteps: data.searchSteps ?? [],
        visitedUrls: data.visitedUrls ?? [],
        citations: data.citations ?? [],
        codeSteps: data.codeSteps ?? [],
        images: data.images ?? [],
        error: data.error,
      };
      setSession(initialSnapshot);

      const targetMode = collaborativePlanning ? 'plan' : 'report';
      setPhase(collaborativePlanning ? 'polling_plan' : 'polling_report');
      await pollInteraction(data.interactionId, targetMode, agentModel, collaborativePlanning);
    } catch (err) {
      stopPolling();
      setPhase('failed');
      setErrorBanner(err instanceof Error ? err.message : 'Unable to start Deep Research.');
    }
  };

  const handleContinuePlan = async (approveAndRun: boolean) => {
    if (!session?.interactionId) return;
    const promptText = approveAndRun
      ? planFeedback.trim() || 'Plan looks good. Proceed with the investigation and compile the full report.'
      : planFeedback.trim();

    if (!approveAndRun && !promptText) return;

    const parentId = session.interactionId;
    stopPolling();
    setErrorBanner(null);
    setPhase('starting');
    startElapsedClock();

    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          agent: agentModel,
          collaborativePlanning: !approveAndRun,
          previousInteractionId: parentId,
          toolScope,
        }),
      });

      const data = (await res.json()) as Partial<ResearchInteractionSnapshot> & { error?: string };
      if (!res.ok || !data.interactionId) {
        throw new Error(data.error || `Failed to continue research plan (${res.status}).`);
      }

      // Critical: always update active interactionId to newly returned child ID
      const nextSnapshot: ResearchInteractionSnapshot = {
        interactionId: data.interactionId,
        status: data.status || 'in_progress',
        agent: agentModel,
        collaborativePlanning: !approveAndRun,
        reportMarkdown: data.reportMarkdown || '',
        thoughts: data.thoughts ?? [],
        searchSteps: data.searchSteps ?? [],
        visitedUrls: data.visitedUrls ?? [],
        citations: data.citations ?? [],
        codeSteps: data.codeSteps ?? [],
        images: data.images ?? [],
        error: data.error,
      };
      setSession(nextSnapshot);
      if (!approveAndRun) setPlanFeedback('');

      const targetMode = approveAndRun ? 'report' : 'plan';
      setPhase(approveAndRun ? 'polling_report' : 'polling_plan');
      await pollInteraction(data.interactionId, targetMode, agentModel, !approveAndRun);
    } catch (err) {
      stopPolling();
      setPhase('failed');
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to advance collaborative research plan.',
      );
    }
  };

  const handleAskFollowup = async () => {
    const q = followupInput.trim();
    const prevId = lastFollowupInteractionId || session?.interactionId;
    if (!q || !prevId || followupBusy) return;

    if (onBillTokenAction) {
      const approved = await onBillTokenAction('research_followup');
      if (!approved) return;
    }

    setFollowupInput('');
    const userTurn: ResearchFollowupTurn = {
      id: `rf_u_${Date.now()}`,
      role: 'user',
      content: q,
    };
    setFollowups((prev) => [...prev, userTurn]);
    setFollowupBusy(true);

    try {
      const res = await fetch('/api/research/followup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          previousInteractionId: prevId,
        }),
      });
      const data = (await res.json()) as {
        interactionId?: string;
        answer?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Follow-up request failed (${res.status}).`);
      }

      if (data.interactionId) {
        setLastFollowupInteractionId(data.interactionId);
      }
      setFollowups((prev) => [
        ...prev,
        {
          id: `rf_a_${Date.now()}`,
          role: 'assistant',
          content: data.answer || 'No additional output returned.',
          interactionId: data.interactionId,
        },
      ]);
    } catch (err) {
      setFollowups((prev) => [
        ...prev,
        {
          id: `rf_e_${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to complete follow-up.',
          error: true,
        },
      ]);
    } finally {
      setFollowupBusy(false);
    }
  };

  const handleCopyMarkdown = () => {
    if (!session?.reportMarkdown) return;
    navigator.clipboard?.writeText(session.reportMarkdown).catch(() => {});
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 1500);
  };

  const handleDownloadMarkdown = () => {
    if (!session?.reportMarkdown) return;
    const sourcesBlock =
      session.citations.length > 0
        ? `\n\n---\n\n## Verified Sources\n\n${session.citations
            .map((c, idx) => `${idx + 1}. [${c.title}](${c.url})`)
            .join('\n')}`
        : '';
    const content = `${session.reportMarkdown}${sourcesBlock}`;
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbench_research_${session.interactionId.slice(0, 12)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.('Exported research report (.md)');
  };

  const handleSaveCloudReport = async () => {
    if (!session?.reportMarkdown) return;
    if (!userProfile || !onSaveReport) {
      onShowToast?.('Sign in with a verified account to save reports to Firestore Cloud Library.');
      return;
    }
    setSavingToCloud(true);
    try {
      const firstHeading = session.reportMarkdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
      const derivedTitle = firstHeading || question.trim().slice(0, 96) || 'Deep Research Report';
      await onSaveReport({
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: derivedTitle.slice(0, 160),
        prompt: question.trim() || derivedTitle,
        agent: session.agent,
        interactionId: session.interactionId,
        reportMarkdown: session.reportMarkdown,
        citations: session.citations.slice(0, 50),
      });
    } finally {
      setSavingToCloud(false);
    }
  };

  const handleLoadSavedReport = (rep: SavedResearchReport) => {
    stopPolling();
    setErrorBanner(null);
    setQuestion(rep.prompt);
    setAgentModel(rep.agent);
    setFollowups([]);
    setLastFollowupInteractionId(rep.interactionId);
    setSession({
      interactionId: rep.interactionId,
      status: 'completed',
      agent: rep.agent,
      collaborativePlanning: false,
      reportMarkdown: rep.reportMarkdown,
      thoughts: [],
      searchSteps: [],
      visitedUrls: rep.citations.map((c) => c.url),
      citations: rep.citations,
      codeSteps: [],
      images: [],
    });
    setPhase('completed');
    onShowToast?.(`Loaded saved report "${rep.title}"`);
  };

  const isRunning = phase === 'starting' || phase === 'polling_plan' || phase === 'polling_report';

  const stageStatus = {
    plan:
      phase === 'polling_plan'
        ? 'active'
        : phase === 'awaiting_plan_approval' || phase === 'polling_report' || phase === 'completed'
        ? 'done'
        : 'idle',
    search:
      (phase === 'polling_report' && (session?.searchSteps.length ?? 0) > 0)
        ? 'active'
        : phase === 'completed' || (session?.citations.length ?? 0) > 0
        ? 'done'
        : phase === 'polling_report'
        ? 'active'
        : 'idle',
    verify:
      (phase === 'polling_report' && (session?.codeSteps.length ?? 0) > 0)
        ? 'active'
        : phase === 'completed'
        ? 'done'
        : 'idle',
    report: phase === 'completed' ? 'done' : phase === 'polling_report' ? 'active' : 'idle',
  } as const;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 sm:space-y-6 px-4 py-4 sm:px-6 sm:py-7">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4 sm:pb-5">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#FF5516]">
            <Compass className="h-3.5 w-3.5" />
            <span>Autonomous Deep Research</span>
          </div>
          <h1 className="mt-1.5 font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
            Multi-Step Web Investigation &amp; Cited Reports
          </h1>
          <p className="mt-1 text-xs text-[#8E8E98]">
            Plans multi-query web searches, inspects primary technical sources, executes quantitative checks, and compiles structured reports.
          </p>
        </div>

        <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
          <div className="flex flex-1 sm:flex-none items-center rounded-lg border border-white/[0.08] bg-[#0B0B0F] p-1 text-xs">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setAgentModel('deep-research-preview-04-2026')}
              className={`min-h-[38px] sm:min-h-0 flex-1 sm:flex-none rounded-md px-3 py-1.5 font-medium transition-colors ${
                agentModel === 'deep-research-preview-04-2026'
                  ? 'bg-[#FF5516] text-white'
                  : 'text-[#8E8E98] hover:text-white'
              }`}
            >
              Interactive Fast
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setAgentModel('deep-research-max-preview-04-2026')}
              className={`min-h-[38px] sm:min-h-0 flex-1 sm:flex-none rounded-md px-3 py-1.5 font-medium transition-colors ${
                agentModel === 'deep-research-max-preview-04-2026'
                  ? 'bg-[#FF5516] text-white'
                  : 'text-[#8E8E98] hover:text-white'
              }`}
            >
              Max Depth
            </button>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={() => setCollaborativePlanning((c) => !c)}
            className={`min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              collaborativePlanning
                ? 'border-[#FF5516]/60 bg-[#FF5516]/12 text-white'
                : 'border-white/[0.08] bg-[#0B0B0F] text-[#8E8E98] hover:text-white'
            }`}
          >
            {collaborativePlanning ? 'Plan Review: On' : 'Plan Review: Auto-Run'}
          </button>
        </div>
      </div>

      {/* Research Question Composer */}
      <div className="rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#8E8E98]">Tools:</span>
            {(
              [
                { id: 'all', label: 'Search + URLs + Code' },
                { id: 'web_only', label: 'Web Search + URLs' },
                { id: 'code_only', label: 'Code Analysis Only' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRunning}
                onClick={() => setToolScope(opt.id)}
                className={`rounded-md border px-2.5 py-1 text-[11.5px] transition-colors ${
                  toolScope === opt.id
                    ? 'border-white/25 bg-white/[0.08] text-white'
                    : 'border-white/[0.07] text-[#8E8E98] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#8E8E98]">Output Structure:</span>
            <select
              value={templateId}
              disabled={isRunning}
              onChange={(e) => setTemplateId(e.target.value)}
              className="rounded-md border border-white/[0.1] bg-[#111116] px-2.5 py-1 text-xs text-white focus:border-[#FF5516] focus:outline-none"
            >
              {REPORT_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <textarea
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a complex research question (e.g., compare quantum processor error rates, investigate real-time QEC decoder latency, or synthesize primary research across the web)..."
          className="w-full resize-none rounded-lg border border-white/[0.09] bg-[#111319] p-3.5 text-[14px] leading-relaxed text-white placeholder-[#6B6B76] focus:border-[#FF5516] focus:outline-none"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[11px] text-[#6B6B76] tabular-nums">
            {session?.interactionId ? (
              <span>
                Session {session.interactionId.slice(0, 18)}... · Status: {session.status}
                <ElapsedTimerText active={isRunning} startedAtMs={runStartedAtMs} prefix=" · " />
              </span>
            ) : (
              <span>Background execution · Multi-step web &amp; code verification</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setPhase('idle');
                }}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#141418] px-3.5 py-2 text-xs font-medium text-[#D4D4DC] hover:text-white"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop Polling</span>
              </button>
            )}
            <button
              type="button"
              disabled={!question.trim() || isRunning}
              onClick={() => void handleLaunchResearch()}
              className="flex items-center gap-2 rounded-lg bg-[#FF5516] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#FF6A33] disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
            >
              {isRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {isRunning
                  ? 'Investigating...'
                  : `Start Research · ${TOKEN_FEE_SCHEDULE.research_launch.tokens.toLocaleString('en-US')} tok`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Starter Prompt Grid + Cloud Report Library (before first run) */}
      {phase === 'idle' && !session && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {RESEARCH_PRESETS.map((preset) => (
              <button
                key={preset.title}
                type="button"
                onClick={() => {
                  setQuestion(preset.prompt);
                  void handleLaunchResearch(preset.prompt);
                }}
                className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 text-left transition-colors hover:border-[#FF5516]/60 hover:bg-[#1E212B]"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                  <span>{preset.title}</span>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#8E8E98]">
                  {preset.subtitle}
                </p>
              </button>
            ))}
          </div>

          {savedReports.length > 0 && (
            <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <FolderOpen className="h-3.5 w-3.5 text-[#FF5516]" />
                  <span>Cloud Research Library ({savedReports.length})</span>
                </div>
                <span className="font-mono text-[10.5px] text-[#8E8E98]">Synced via Firestore</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                {savedReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] p-3"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadSavedReport(rep)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-medium text-white hover:text-[#FF8C5A]">
                        {rep.title}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-[#6B6B76] tabular-nums">
                        {rep.citations.length} citations · {new Date(rep.updatedAtMs).toLocaleDateString()}
                      </div>
                    </button>
                    {onDeleteReport && (
                      <button
                        type="button"
                        onClick={() => void onDeleteReport(rep.id)}
                        className="rounded p-1 text-[#6B6B76] hover:text-rose-400"
                        title="Delete saved report"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-[#180B0E] px-4 py-3 text-xs text-rose-200">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => void handleLaunchResearch()}
            className="flex items-center gap-1.5 rounded-md border border-rose-400/40 px-2.5 py-1 font-medium text-white hover:bg-rose-500/20"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Main Split Workspace: Live Proof-of-Work Telemetry + Report / Plan */}
      {session && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Live Sub-Steps, Reasoning, Searches & Citations */}
          <div className="space-y-4 lg:col-span-4">
            {/* 4-Stage Research Pipeline & Live Progress Card */}
            <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Investigation Telemetry</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    phase === 'completed'
                      ? 'text-emerald-400'
                      : phase === 'failed'
                      ? 'text-rose-400'
                      : phase === 'awaiting_plan_approval'
                      ? 'text-amber-400'
                      : 'text-[#FF5516]'
                  }`}
                >
                  {isRunning ? (
                    <>
                      Running · <ElapsedTimerText active={isRunning} startedAtMs={runStartedAtMs} />
                    </>
                  ) : phase === 'awaiting_plan_approval' ? (
                    'Awaiting Plan Approval'
                  ) : (
                    session.status
                  )}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-1 font-mono text-[10.5px] sm:text-[10px]">
                {(
                  [
                    { key: 'plan', label: '1. Plan', state: stageStatus.plan },
                    { key: 'search', label: '2. Search', state: stageStatus.search },
                    { key: 'verify', label: '3. Verify', state: stageStatus.verify },
                    { key: 'report', label: '4. Report', state: stageStatus.report },
                  ] as const
                ).map((st) => (
                  <div
                    key={st.key}
                    className={`rounded border px-1.5 py-1 text-center ${
                      st.state === 'done'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : st.state === 'active'
                        ? 'border-[#FF5516]/60 bg-[#FF5516]/15 text-white'
                        : 'border-white/[0.06] bg-[#111319] text-[#6B6B76]'
                    }`}
                  >
                    {st.label}
                  </div>
                ))}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div className="rounded-lg border border-white/[0.06] bg-[#111319] p-2.5">
                  <div className="text-[#6B6B76]">Searches</div>
                  <div className="mt-0.5 text-sm font-semibold text-white">
                    {session.searchSteps.reduce((acc, s) => acc + s.queries.length, 0)}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111319] p-2.5">
                  <div className="text-[#6B6B76]">Sources</div>
                  <div className="mt-0.5 text-sm font-semibold text-white">
                    {session.citations.length}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111319] p-2.5">
                  <div className="text-[#6B6B76]">Thoughts</div>
                  <div className="mt-0.5 text-sm font-semibold text-white">
                    {session.thoughts.length}
                  </div>
                </div>
              </div>
            </div>

            {/* Thought Summaries */}
            {session.thoughts.length > 0 && (
              <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-4">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-white">
                  <Sparkles className="h-3.5 w-3.5 text-[#FF5516]" />
                  <span>Agent Reasoning Trace</span>
                </div>
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1 text-xs leading-relaxed text-[#A1A1AA]">
                  {session.thoughts.map((th) => (
                    <div
                      key={th.id}
                      className="rounded-lg border border-white/[0.06] bg-[#111319] p-2.5"
                    >
                      {th.text}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Search Queries & Code Steps */}
            {(session.searchSteps.length > 0 || session.codeSteps.length > 0) && (
              <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-4 space-y-3">
                {session.searchSteps.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-white">
                      <Globe className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Web Search Queries</span>
                    </div>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto font-mono text-[11px] text-[#D4D4DC]">
                      {session.searchSteps.flatMap((step) =>
                        step.queries.map((q, idx) => (
                          <div
                            key={`${step.id}_${idx}`}
                            className="rounded border border-white/[0.06] bg-[#111319] px-2.5 py-1.5"
                          >
                            {q}
                          </div>
                        )),
                      )}
                    </div>
                  </div>
                )}

                {session.codeSteps.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-white">
                      <Code2 className="h-3.5 w-3.5 text-amber-400" />
                      <span>Code Execution Verification</span>
                    </div>
                    <div className="max-h-48 space-y-2 overflow-y-auto font-mono text-[11px]">
                      {session.codeSteps.map((cs) => (
                        <div
                          key={cs.id}
                          className="rounded border border-white/[0.06] bg-[#050507] p-2.5 text-[#D4D4DC]"
                        >
                          {cs.code && (
                            <pre className="overflow-x-auto text-[10.5px] text-[#A1A1AA]">
                              <code>{cs.code}</code>
                            </pre>
                          )}
                          {cs.output && (
                            <div className="mt-1.5 border-t border-white/[0.06] pt-1.5 text-emerald-300">
                              {cs.output}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Cited Sources Panel */}
            {session.citations.length > 0 && (
              <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-4">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-white">
                  <BookOpen className="h-3.5 w-3.5 text-[#FF5516]" />
                  <span>Cited Sources ({session.citations.length})</span>
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {session.citations.map((src, idx) => {
                    let safeHref: string | null = null;
                    try {
                      const parsed = new URL(src.url);
                      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                        safeHref = parsed.toString();
                      }
                    } catch {
                      safeHref = null;
                    }
                    if (!safeHref) {
                      return (
                        <div
                          key={`${src.url}-${idx}`}
                          className="block rounded-lg border border-white/[0.06] bg-[#111319] p-2.5"
                        >
                          <div className="text-xs font-medium text-white line-clamp-2">
                            {idx + 1}. {src.title}
                          </div>
                          <div className="mt-1 truncate font-mono text-[10.5px] text-[#6B6B76]">
                            {src.url}
                          </div>
                        </div>
                      );
                    }
                    return (
                      <a
                        key={`${safeHref}-${idx}`}
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block rounded-lg border border-white/[0.06] bg-[#111319] p-2.5 transition-colors hover:border-[#FF5516]/50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-medium text-white line-clamp-2">
                            {idx + 1}. {src.title}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-[#8E8E98]" />
                        </div>
                        <div className="mt-1 truncate font-mono text-[10.5px] text-[#6B6B76]">
                          {safeHref}
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Plan Approval or Compiled Structured Report */}
          <div className="space-y-4 lg:col-span-8">
            {/* Collaborative Planning Controls */}
            {phase === 'awaiting_plan_approval' && (
              <div className="rounded-xl border border-amber-500/40 bg-[#151109] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                    <Terminal className="h-4 w-4" />
                    <span>Research Plan Ready for Review</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleContinuePlan(true)}
                    className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-4 py-2 text-xs font-semibold text-white hover:bg-[#FF6A33]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Approve &amp; Compile Report</span>
                  </button>
                </div>

                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={planFeedback}
                    onChange={(e) => setPlanFeedback(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && planFeedback.trim()) {
                        e.preventDefault();
                        void handleContinuePlan(false);
                      }
                    }}
                    placeholder="Optional: adjust scope, add sub-questions, or emphasize specific benchmarks..."
                    className="min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-[#070709] px-3 py-2 text-xs text-white placeholder-[#6B6B76] focus:border-[#FF5516] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!planFeedback.trim()}
                    onClick={() => void handleContinuePlan(false)}
                    className="rounded-lg border border-white/[0.14] bg-[#141418] px-3.5 py-2 text-xs font-medium text-white hover:border-white/30 disabled:opacity-40"
                  >
                    Refine Plan
                  </button>
                </div>
              </div>
            )}

            {/* Main Report Surface */}
            <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                <div className="flex items-center gap-2">
                  {phase === 'completed' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <FileText className="h-4 w-4 text-[#FF5516]" />
                  )}
                  <span className="font-display text-base font-semibold text-white">
                    {phase === 'awaiting_plan_approval'
                      ? 'Proposed Investigation Plan'
                      : 'Compiled Research Report'}
                  </span>
                </div>

                {session.reportMarkdown && (
                  <div className="flex flex-wrap items-center gap-2">
                    {phase === 'completed' && onSaveReport && (
                      <button
                        type="button"
                        disabled={savingToCloud}
                        onClick={() => void handleSaveCloudReport()}
                        className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{savingToCloud ? 'Saving...' : 'Save to Cloud'}</span>
                      </button>
                    )}
                    {phase === 'completed' && onDiscussInChat && (
                      <button
                        type="button"
                        onClick={() => {
                          const excerpt = session.reportMarkdown.slice(0, 1400);
                          onDiscussInChat(
                            `Discuss and derive actionable OpenQASM / Q15 envelope recommendations from this Deep Research report:\n\nQuestion: ${question}\n\nSummary Excerpt:\n${excerpt}`,
                          );
                        }}
                        className="flex items-center gap-1.5 rounded-lg border border-[#FF5516]/50 bg-[#FF5516]/12 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF5516]/25"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-[#FF5516]" />
                        <span>Discuss in Copilot</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111116] px-3 py-1.5 text-xs text-[#D4D4DC] hover:text-white"
                    >
                      {copiedReport ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedReport ? 'Copied' : 'Copy MD'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadMarkdown}
                      className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111116] px-3 py-1.5 text-xs text-[#D4D4DC] hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export .md</span>
                    </button>
                  </div>
                )}
              </div>

              {session.reportMarkdown ? (
                <article className="mt-4">
                  <MarkdownRenderer
                    markdown={session.reportMarkdown}
                    onLoadQasmToComposer={onLoadQasmToComposer}
                    compact={true}
                  />
                </article>
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-[#FF5516]" />
                  <div className="mt-3 text-sm font-medium text-white">
                    {phase === 'polling_plan'
                      ? 'Drafting structured research plan...'
                      : 'Executing autonomous web searches & compiling report...'}
                  </div>
                  <div className="mt-1 font-mono text-xs text-[#6B6B76] tabular-nums">
                    Elapsed <ElapsedTimerText active={isRunning} startedAtMs={runStartedAtMs} /> · Interaction {session.interactionId.slice(0, 14)}...
                  </div>
                </div>
              )}

              {/* Generated Visualization Charts */}
              {session.images.length > 0 && (
                <div className="mt-6 space-y-4 border-t border-white/[0.08] pt-5">
                  <div className="text-xs font-semibold text-white">
                    Generated Figures ({session.images.length})
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    {session.images.map((img) => {
                      const src = img.data
                        ? `data:${img.mimeType};base64,${img.data}`
                        : img.uri;
                      if (!src) return null;
                      return (
                        <div
                          key={img.id}
                          className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#050507] p-2"
                        >
                          <img
                            src={src}
                            alt="Research data visualization"
                            className="max-h-[420px] w-full object-contain"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Follow-up Clarification Thread */}
            {phase === 'completed' && (
              <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5">
                <div className="text-xs font-semibold text-white">
                  Follow-Up on Compiled Report
                </div>

                {followups.length > 0 && (
                  <div className="mt-3 space-y-3">
                    {followups.map((turn) => (
                      <div
                        key={turn.id}
                        className={`rounded-lg border p-3.5 text-xs ${
                          turn.role === 'user'
                            ? 'border-white/[0.08] bg-[#14141A] text-white'
                            : turn.error
                            ? 'border-rose-500/40 bg-[#180B0E] text-rose-200'
                            : 'border-white/[0.07] bg-[#111319] text-[#D4D4DC]'
                        }`}
                      >
                        {turn.role === 'user' ? (
                          <div>{turn.content}</div>
                        ) : (
                          <div>
                            <MarkdownRenderer
                              markdown={turn.content}
                              onLoadQasmToComposer={onLoadQasmToComposer}
                              compact={true}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    value={followupInput}
                    onChange={(e) => setFollowupInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && followupInput.trim()) {
                        e.preventDefault();
                        void handleAskFollowup();
                      }
                    }}
                    placeholder={`Ask a follow-up (${TOKEN_FEE_SCHEDULE.research_followup.unitLabel})...`}
                    className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#111319] px-3.5 py-2 text-xs text-white placeholder-[#6B6B76] focus:border-[#FF5516] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!followupInput.trim() || followupBusy}
                    onClick={() => void handleAskFollowup()}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FF5516] text-white hover:bg-[#FF6A33] disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
                    aria-label="Send follow-up question"
                  >
                    {followupBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowUp className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
