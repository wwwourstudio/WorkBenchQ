import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Check,
  Command,
  Copy,
  Cpu,
  FolderOpen,
  Menu,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  ChatThreadDoc,
  ComputeBackendKind,
  ConnectedQpuNode,
  NavTab,
  QuantumMeshDoc,
  QuantumWorkspaceDoc,
  StepBatchReport,
  SubscriptionTier,
  UserProfileDoc,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import {
  formatTokenCount,
  getTotalAvailableTokens,
  getTrialDaysRemaining,
  hasActiveMembership,
  TIER_DEFINITIONS,
  TOKEN_FEE_SCHEDULE,
} from '../config/tiers';
import { shallowEqualObject, useSimSelector } from '../store/simulationStore';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface ParsedWorkBenchAction {
  type: 'set_envelope' | 'select_preset' | 'navigate' | 'run_stress' | 'open_qpu_connect';
  epsQ15?: number;
  maxDeltaQ15?: number;
  maxResyncTicks?: number;
  presetId?: string;
  tab?: NavTab;
}

export interface LocalChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  action?: ParsedWorkBenchAction | null;
  error?: boolean;
}

interface ChatFirstViewProps {
  userProfile: UserProfileDoc | null;
  threads: ChatThreadDoc[];
  activeThreadId: string | null;
  messages: LocalChatMessage[];
  workspaces: QuantumWorkspaceDoc[];
  guestTokensUsed: number;
  guestTokenLimit: number;
  telemetryContext?: string;
  onSelectThread: (threadId: string) => Promise<void>;
  onNewThread: () => void;
  onDeleteThread: (threadId: string) => Promise<void>;
  onSendMessage: (
    text: string,
    includeTelemetry: boolean,
    thinkingMode?: 'low' | 'medium' | 'high',
  ) => Promise<void>;
  onStopStreaming: () => void;
  streaming: boolean;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onSaveWorkspace: (name: string) => Promise<void>;
  onLoadWorkspace: (ws: QuantumWorkspaceDoc) => void;
  onNavigateTab: (tab: NavTab) => void;
  onLoadQasmToComposer?: (qasm: string, openBloch?: boolean) => void;
  fleetNodes: ConnectedQpuNode[];
  activeMesh?: QuantumMeshDoc | null;
  onOpenQpuConnect: () => void;
  onOpenMeshSync?: () => void;
  backend?: ComputeBackendKind;
  latestReport?: StepBatchReport | null;
  wgpuDiagnostics?: WgpuAdapterDiagnostics | null;
  onOpenCommandPalette: () => void;
  defaultIncludeTelemetry?: boolean;
}

const PRE_CONNECT_SUGGESTIONS = [
  {
    icon: Cpu,
    title: '6-Qubit QAOA MaxCut',
    label: 'Generate OpenQASM 3.0 & ZZ couplers',
    prompt:
      'Generate a 6-qubit QAOA MaxCut OpenQASM 3.0 circuit and explain how its ZZ phase couplers behave.',
  },
  {
    icon: ShieldCheck,
    title: 'Q15 Divergence Gating',
    label: 'Cut redundant QPU shots with bounded drift',
    prompt:
      'Explain how WorkBench uses fixed-point Q15 gating and Lean 4 bounds to minimize redundant hardware QPU shots.',
  },
];

const CONNECTED_SUGGESTIONS = [
  {
    icon: Sliders,
    title: 'Tighten GateEnvelope',
    label: 'Set eps_q15 = 64 & check savings',
    prompt:
      'Tighten eps_q15 to 64 in the live GateEnvelope and analyze our current QPU savings vs RMSE drift.',
  },
  {
    icon: Cpu,
    title: 'Inspect 6Q QAOA',
    label: 'Load ring & open Composer',
    prompt:
      'Load the QAOA MaxCut 6Q circuit, explain its entanglement structure, and open the Compiler.',
  },
  {
    icon: ShieldCheck,
    title: '200k Stress Audit',
    label: 'Verify Lean 4 bounds & burst shock',
    prompt:
      'Summarize how our Lean 4 bounds prevent Q15 overflow and run the 200k Monte Carlo stress test.',
  },
];

const DEPTH_OPTIONS: Array<{
  id: 'low' | 'medium' | 'high';
  shortLabel: string;
  costLabel: string;
}> = [
  { id: 'low', shortLabel: 'Fast', costLabel: '150t' },
  { id: 'medium', shortLabel: 'Balanced', costLabel: '350t' },
  { id: 'high', shortLabel: 'Deep', costLabel: '800t' },
];

function formatRelativeTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function deriveFollowupPrompts(lastContent: string, hasConnectedQpu: boolean): string[] {
  const lower = lastContent.toLowerCase();
  if (lower.includes('openqasm') || lower.includes('qaoa') || lower.includes('cirq') || lower.includes('circuit')) {
    return [
      'Transpile this circuit to Google Cirq and check qsim fusion speedup',
      'Estimate Qualtran surface-code physical qubits at distance d=11',
      'Compute the two-qubit reduced density matrix and concurrence',
    ];
  }
  if (lower.includes('torchlean') || lower.includes('q15') || lower.includes('envelope') || lower.includes('lean')) {
    return [
      'Run the 200k Monte Carlo burst audit and check IBP margins',
      'Compare tight eps_q15=64 against throughput eps_q15=512',
      'Generate a 1.8 KB ZK-Gating SNARK proof receipt summary',
    ];
  }
  if (lower.includes('fermion') || lower.includes('hamiltonian') || lower.includes('vqe') || lower.includes('h2')) {
    return [
      'Compare Jordan-Wigner vs Bravyi-Kitaev Pauli weights for LiH',
      'Estimate T-factory ancillas in Qualtran for this ansatz',
      'Load VQE H2 ansatz and inspect DRAG pulse envelopes',
    ];
  }
  return hasConnectedQpu
    ? [
        'Tighten eps_q15 to 64 and measure projected QPU shot savings',
        'Inspect mixed-vendor routing across trapped-ion and superconducting nodes',
        'Verify QHoare preconditions against our current tile drift',
      ]
    : [
        'Show a 4-qubit GHZ state in OpenQASM 3.0 and explain its entanglement entropy',
        'Explain how TorchLean IBP certificates bound Q15 neural predictions',
        'Estimate fault-tolerant footprint for an 8-qubit surface code patch',
      ];
}

interface ChatMessageRowProps {
  msg: LocalChatMessage;
  precedingUserPrompt: string | null;
  isCopied: boolean;
  streaming: boolean;
  hasSignedInProfile: boolean;
  hasConnectedQpu: boolean;
  onCopy: (id: string, cleanContent: string) => void;
  onRetryPrompt: (prompt: string) => void;
  onEditUserPrompt: (prompt: string) => void;
  onOpenQpuConnect: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onLoadQasmToComposer?: (qasm: string, openBloch?: boolean) => void;
}

const ChatMessageRow: React.FC<ChatMessageRowProps> = memo(
  ({
    msg,
    precedingUserPrompt,
    isCopied,
    streaming,
    hasSignedInProfile,
    hasConnectedQpu,
    onCopy,
    onRetryPrompt,
    onEditUserPrompt,
    onOpenQpuConnect,
    onNavigateTab,
    onLoadQasmToComposer,
  }) => {
    const cleanMarkdown = useMemo(
      () => msg.content.replace(/\[\[WB_ACTION:[\s\S]*?\]\]/g, '').trim(),
      [msg.content],
    );

    if (msg.role === 'user') {
      return (
        <div className="group flex flex-col items-end">
          <div className="max-w-[88%] sm:max-w-[82%] rounded-2xl rounded-tr-sm border border-white/[0.08] bg-[#161820] px-4 py-2.5 text-[14px] leading-relaxed text-white break-words">
            {msg.content}
          </div>
          {!streaming && (
            <button
              type="button"
              onClick={() => onEditUserPrompt(msg.content)}
              className="mt-1 flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-[#787D8C] opacity-75 transition-opacity hover:text-white md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              title="Edit in composer"
            >
              <Pencil className="h-3 w-3" />
              <span>Edit</span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col items-start">
        <div className="w-full min-w-0">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[#FF5516]">WorkBench</span>
            <div className="flex items-center gap-1">
              {precedingUserPrompt && !streaming && (msg.content || msg.error) && (
                <button
                  type="button"
                  onClick={() => onRetryPrompt(precedingUserPrompt)}
                  className="flex items-center gap-1 rounded px-2 py-1 font-mono text-[10.5px] text-[#8E8E98] transition-colors hover:bg-white/[0.05] hover:text-white"
                  title={msg.error ? 'Retry failed prompt' : 'Regenerate response'}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{msg.error ? 'Retry' : 'Regenerate'}</span>
                </button>
              )}
              {cleanMarkdown && !msg.error && (
                <button
                  type="button"
                  onClick={() => onCopy(msg.id, cleanMarkdown)}
                  className="flex items-center gap-1 rounded px-2 py-1 font-mono text-[10.5px] text-[#8E8E98] transition-colors hover:bg-white/[0.05] hover:text-white"
                >
                  {isCopied ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{isCopied ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 text-[14px] ${
              msg.error
                ? 'border-rose-500/40 bg-[#241217] text-rose-200'
                : 'border-white/[0.09] bg-[#181A21]/95 text-[#E8EAF0]'
            }`}
          >
            {cleanMarkdown ? (
              <MarkdownRenderer
                markdown={cleanMarkdown}
                onLoadQasmToComposer={onLoadQasmToComposer}
              />
            ) : (
              <span className="font-mono text-xs text-[#8C919F]">Synthesizing...</span>
            )}

            {msg.error && precedingUserPrompt && !streaming && (
              <div className="mt-3 flex items-center justify-end border-t border-rose-500/25 pt-2.5">
                <button
                  type="button"
                  onClick={() => onRetryPrompt(precedingUserPrompt)}
                  className="flex items-center gap-1.5 rounded-md bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retry Prompt</span>
                </button>
              </div>
            )}

            {msg.action && hasSignedInProfile && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                <span className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-400">
                  <Activity className="h-3.5 w-3.5" />
                  {msg.action.type === 'open_qpu_connect' || !hasConnectedQpu
                    ? 'Ready to configure QPU bridge'
                    : 'Applied to live workspace'}
                </span>
                {msg.action.type === 'open_qpu_connect' || !hasConnectedQpu ? (
                  <button
                    type="button"
                    onClick={onOpenQpuConnect}
                    className="rounded-lg bg-[#FF5516] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#FF6A33]"
                  >
                    Link QPU
                  </button>
                ) : (
                  msg.action.tab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(msg.action!.tab!)}
                      className="rounded-lg bg-[#FF5516] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#FF6A33]"
                    >
                      Inspect in {msg.action.tab}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  },
);

ChatMessageRow.displayName = 'ChatMessageRow';

export const ChatFirstView: React.FC<ChatFirstViewProps> = ({
  userProfile,
  threads,
  activeThreadId,
  messages,
  workspaces,
  guestTokensUsed,
  guestTokenLimit,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onSendMessage,
  onStopStreaming,
  streaming,
  onOpenAuth,
  onOpenPricing,
  onSaveWorkspace,
  onLoadWorkspace,
  onNavigateTab,
  onLoadQasmToComposer,
  fleetNodes,
  activeMesh,
  onOpenQpuConnect,
  onOpenCommandPalette,
  defaultIncludeTelemetry = true,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [input, setInput] = useState('');
  const [includeTelemetry, setIncludeTelemetry] = useState(defaultIncludeTelemetry);
  const [thinkingMode, setThinkingMode] = useState<'low' | 'medium' | 'high'>('medium');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [wsName, setWsName] = useState('');
  const [savingWs, setSavingWs] = useState(false);
  const [threadQuery, setThreadQuery] = useState('');
  const [showAllWorkspaces, setShowAllWorkspaces] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const copyTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Pull lightweight live workspace summary for transparent "Context ON" preview
  const liveCtx = useSimSelector(
    (s) => ({
      epsQ15: s.envelope.epsQ15,
      numQubits: s.solverResult.numQubits,
      backend: s.backend,
    }),
    shallowEqualObject,
  );

  useEffect(() => {
    setIncludeTelemetry(defaultIncludeTelemetry);
  }, [defaultIncludeTelemetry]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileDrawerOpen]);

  const handleCopyMessage = useCallback((id: string, cleanContent: string) => {
    navigator.clipboard?.writeText(cleanContent).catch(() => {});
    setCopiedId(id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1400);
  }, []);

  const handleScrollMessages = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(distFromBottom > 200);
  }, []);

  const scrollToLatest = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setShowScrollToBottom(false);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (!streaming || distFromBottom < 260) {
        el.scrollTop = el.scrollHeight;
        setShowScrollToBottom(false);
      }
    });
  }, [messages, streaming]);

  // Only auto-focus on desktop fine-pointer devices so mobile doesn't pop up the keyboard
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches) {
      inputRef.current?.focus();
    }
  }, [activeThreadId]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(144, Math.max(28, el.scrollHeight))}px`;
  }, [input]);

  const activeTier: SubscriptionTier = userProfile?.tier ?? 'free';
  const tierDef = TIER_DEFINITIONS[activeTier];
  const memberActive = hasActiveMembership(userProfile);
  const trialDaysLeft = getTrialDaysRemaining(userProfile);
  const availableTokens = userProfile
    ? getTotalAvailableTokens(userProfile)
    : Math.max(0, guestTokenLimit - guestTokensUsed);
  const includedPool = userProfile ? tierDef.includedMonthlyTokens : guestTokenLimit;
  const activeChatAction =
    thinkingMode === 'low' ? 'chat_low' : thinkingMode === 'high' ? 'chat_high' : 'chat_medium';
  const activeTurnFee = TOKEN_FEE_SCHEDULE[activeChatAction].tokens;
  const guestLowTokens = !userProfile && availableTokens <= Math.round(guestTokenLimit * 0.4);

  const hasConnectedQpu = fleetNodes.length > 0;
  const contextSummary = useMemo(() => {
    const parts = [
      `${liveCtx.numQubits}Q circuit`,
      `eps ${liveCtx.epsQ15}`,
      hasConnectedQpu
        ? `${fleetNodes.length} QPU${fleetNodes.length > 1 ? 's' : ''}`
        : liveCtx.backend === 'webgpu'
        ? 'WebGPU'
        : 'CPU Q15',
    ];
    if (activeMesh?.name) parts.push(activeMesh.name);
    return parts.join(' · ');
  }, [liveCtx.numQubits, liveCtx.epsQ15, liveCtx.backend, hasConnectedQpu, fleetNodes.length, activeMesh?.name]);

  const activeThreadTitle = useMemo(() => {
    if (!activeThreadId) return 'New chat';
    return threads.find((t) => t.id === activeThreadId)?.title ?? 'Conversation';
  }, [activeThreadId, threads]);

  const filteredThreads = useMemo(() => {
    const q = threadQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [threads, threadQuery]);

  const visibleWorkspaces = showAllWorkspaces ? workspaces : workspaces.slice(0, 5);

  const submitPrompt = useCallback(
    async (overrideText?: string) => {
      const txt = (overrideText ?? input).trim();
      if (!txt || streaming) return;
      if (!overrideText) setInput('');
      await onSendMessage(txt, includeTelemetry, thinkingMode);
    },
    [input, streaming, onSendMessage, includeTelemetry, thinkingMode],
  );

  const handleEditUserPrompt = useCallback((prompt: string) => {
    setInput(prompt);
    inputRef.current?.focus();
  }, []);

  const handleSaveWs = async () => {
    if (!userProfile) {
      onOpenAuth('Sign in to save workspaces.');
      return;
    }
    const clean =
      wsName.trim() ||
      `Workspace ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    setSavingWs(true);
    try {
      await onSaveWorkspace(clean);
      setWsName('');
    } finally {
      setSavingWs(false);
    }
  };

  const hasMessages = messages.length > 0;
  const starterList = hasConnectedQpu && userProfile ? CONNECTED_SUGGESTIONS : PRE_CONNECT_SUGGESTIONS;
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const showFollowupRow = Boolean(
    !streaming && lastMsg && lastMsg.role === 'assistant' && lastMsg.content && !lastMsg.error,
  );
  const followupPrompts = useMemo(
    () => (lastMsg ? deriveFollowupPrompts(lastMsg.content, hasConnectedQpu) : []),
    [lastMsg, hasConnectedQpu],
  );

  // Shared sidebar body used by both desktop rail and mobile slide-over drawer
  const renderRailContent = (isMobileDrawer: boolean) => (
    <>
      <div className="flex items-center gap-2 p-3.5">
        <button
          type="button"
          onClick={() => {
            onNewThread();
            if (isMobileDrawer) setMobileDrawerOpen(false);
          }}
          className="flex flex-1 items-center gap-2 rounded-lg border border-white/[0.11] bg-[#191B22] px-3 py-2.5 text-xs font-medium text-white transition-colors duration-150 hover:border-white/25 hover:bg-[#1F222C]"
        >
          <Plus className="h-3.5 w-3.5 text-[#FF5516]" />
          <span>New chat</span>
        </button>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close threads drawer"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-[#191B22] text-[#9A9AA6] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="mb-2 flex items-center justify-between px-1.5">
          <span className="text-[11px] font-medium text-[#7D8291]">
            Conversations ({threads.length})
          </span>
        </div>

        {threads.length > 3 && (
          <div className="relative mb-2 px-0.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6B76]" />
            <input
              type="text"
              value={threadQuery}
              onChange={(e) => setThreadQuery(e.target.value)}
              placeholder="Filter threads..."
              className="w-full rounded-lg border border-white/[0.08] bg-[#0B0C10] py-1.5 pl-8 pr-2.5 text-[11.5px] text-white placeholder-[#5C6070] focus:border-[#FF5516] focus:outline-none"
            />
          </div>
        )}

        {filteredThreads.length === 0 ? (
          <div className="px-1.5 py-2 text-xs text-[#6B6F7D]">
            {threads.length === 0 ? 'No saved threads yet.' : 'No matching conversations.'}
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredThreads.map((t) => {
              const active = activeThreadId === t.id;
              const relTime = formatRelativeTime(t.updatedAtMs);
              return (
                <div
                  key={t.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    active
                      ? 'bg-white/[0.08] text-white'
                      : 'text-[#8E8E98] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      void onSelectThread(t.id);
                      if (isMobileDrawer) setMobileDrawerOpen(false);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#6B6B76]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{t.title}</div>
                      {relTime && (
                        <div className="mt-0.5 font-mono text-[10px] text-[#6B6F7D] tabular-nums">
                          {relTime}
                        </div>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteThread(t.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#6B6B76] opacity-70 transition-opacity hover:bg-white/[0.06] hover:text-rose-400 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100"
                    title="Delete thread"
                    aria-label={`Delete ${t.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Saved Quantum Workspaces */}
        <div className="mt-4 border-t border-white/[0.06] pt-3.5">
          <div className="mb-2 flex items-center justify-between px-1.5 text-[11px] font-medium text-[#7D8291]">
            <span>Saved Workspaces</span>
            {workspaces.length > 0 && (
              <span className="font-mono text-[10.5px] tabular-nums">{workspaces.length}</span>
            )}
          </div>
          <div className="flex gap-1.5 px-0.5">
            <input
              type="text"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveWs();
                }
              }}
              placeholder="Snapshot name..."
              className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#0B0B0F] px-2.5 py-2 text-[11.5px] text-white placeholder-[#52525B] focus:border-[#FF5516] focus:outline-none"
            />
            <button
              type="button"
              disabled={savingWs}
              onClick={() => void handleSaveWs()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#111116] text-[#D4D4DC] hover:border-white/25 hover:text-white"
              title="Save active OpenQASM & GateEnvelope"
              aria-label="Save workspace snapshot"
            >
              <Save className="h-3.5 w-3.5" />
            </button>
          </div>
          {visibleWorkspaces.length > 0 && (
            <div className="mt-2 space-y-0.5">
              {visibleWorkspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    onLoadWorkspace(ws);
                    if (isMobileDrawer) setMobileDrawerOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11.5px] text-[#8E8E98] hover:bg-white/[0.04] hover:text-white"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                  <span className="truncate">{ws.name}</span>
                </button>
              ))}
              {workspaces.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllWorkspaces((v) => !v)}
                  className="mt-1 w-full rounded-md px-2.5 py-1.5 text-left font-mono text-[10.5px] text-[#9A9AA6] hover:bg-white/[0.04] hover:text-white"
                >
                  {showAllWorkspaces
                    ? 'Show fewer'
                    : `Show all ${workspaces.length} workspaces`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Billing & Token Summary */}
      <div className="border-t border-white/[0.06] px-4 py-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#D4D4DC]">
            {tierDef.name}
            {trialDaysLeft > 0 ? ` (${trialDaysLeft}d trial)` : !memberActive ? ' (Inactive)' : ''}
          </span>
          <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
            {formatTokenCount(availableTokens)} tok
          </span>
        </div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="h-full bg-[#FF5516] transition-all duration-300"
            style={{
              width: `${Math.min(100, (availableTokens / Math.max(1, includedPool)) * 100)}%`,
            }}
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#7D8291] tabular-nums">
          <span>{formatTokenCount(userProfile?.paygTokenBalance ?? 0)} PAYG</span>
          <span>{formatTokenCount(userProfile?.tokensUsed ?? 0)} used</span>
        </div>
        <button
          type="button"
          onClick={() => {
            onOpenPricing();
            if (isMobileDrawer) setMobileDrawerOpen(false);
          }}
          className="mt-3 w-full rounded-lg border border-white/[0.09] bg-[#0E0E13] py-2 text-[11.5px] font-medium text-white transition-colors hover:border-[#FF5516]/60 hover:bg-[#14141A]"
        >
          {memberActive ? 'Add PAYG Tokens / Plan' : 'Activate Membership'}
        </button>
      </div>
    </>
  );

  // Unified composer used cleanly in both empty state and active conversation
  const renderUnifiedComposer = (variant: 'hero' | 'docked') => (
    <div className="w-full">
      <div
        className={`rounded-2xl border border-white/[0.12] bg-[#181A22]/95 transition-colors duration-150 focus-within:border-[#FF5516]/65 ${
          variant === 'hero'
            ? 'p-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.35)]'
            : 'p-3'
        }`}
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submitPrompt();
            }
          }}
          placeholder={
            variant === 'hero'
              ? 'Describe a circuit, Hamiltonian, or verification check...'
              : 'Ask a follow-up...'
          }
          className="max-h-36 w-full resize-none bg-transparent px-2 py-1 text-[15px] leading-relaxed text-white placeholder-[#7C8292] focus:outline-none"
        />

        {/* Live Context Preview Strip when Context is ON */}
        {includeTelemetry && (
          <div className="mt-1.5 flex items-center gap-2 px-2 font-mono text-[10.5px] text-[#8C919F] tabular-nums">
            <span className="truncate">Attached: {contextSummary}</span>
          </div>
        )}

        {/* Responsive Control Bar (wraps cleanly on narrow mobile viewports) */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-1 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIncludeTelemetry((t) => !t)}
              className={`flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                includeTelemetry
                  ? 'border-[#FF5516]/45 bg-[#FF5516]/12 text-[#FF8C5A] hover:bg-[#FF5516]/20'
                  : 'border-white/[0.09] bg-[#111319] text-[#8C919F] hover:text-white'
              }`}
              title={
                includeTelemetry
                  ? `Workspace context attached (${contextSummary})`
                  : 'Attach live circuit & GateEnvelope context'
              }
            >
              <Sliders className="h-3.5 w-3.5 shrink-0" />
              <span>{includeTelemetry ? 'Context ON' : 'Context OFF'}</span>
            </button>

            <div
              className="inline-flex items-center rounded-lg border border-white/[0.09] bg-[#111319] p-0.5 font-mono text-[11px]"
              role="group"
              aria-label="Reasoning depth"
            >
              {DEPTH_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setThinkingMode(m.id)}
                  className={`min-h-[30px] rounded-md px-2.5 py-1 whitespace-nowrap transition-colors ${
                    thinkingMode === m.id
                      ? 'bg-[#FF5516] text-white'
                      : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  <span>{m.shortLabel}</span>
                  <span className="hidden sm:inline opacity-80"> · {m.costLabel}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2.5">
            <span className="hidden sm:inline font-mono text-[11px] text-[#8C919F] tabular-nums whitespace-nowrap">
              {formatTokenCount(availableTokens)} tok
            </span>

            {streaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generating"
                title="Stop generating"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-[#050505] transition-colors hover:bg-[#E4E4EA]"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => void submitPrompt()}
                aria-label="Send message"
                title="Send message"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FF5516] text-white transition-colors duration-150 hover:bg-[#FF6A33] disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quiet Token & Guest Status Line */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px] text-[#7D8291] tabular-nums">
        <span>
          {userProfile
            ? `${tierDef.name}${trialDaysLeft > 0 ? ` (${trialDaysLeft}d trial)` : ''} · ${formatTokenCount(availableTokens)} tok left · ${activeTurnFee}t/turn`
            : `Guest · ${formatTokenCount(availableTokens)}/${formatTokenCount(guestTokenLimit)} free tok · ${activeTurnFee}t/turn`}
        </span>
        {guestLowTokens && (
          <button
            type="button"
            onClick={() => onOpenAuth('Sign in to unlock your full monthly token balance and save chat threads.')}
            className="font-sans text-[11.5px] font-medium text-[#FF8C5A] hover:text-white"
          >
            Sign in for more tokens
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-110px)] md:h-[calc(100dvh-57px)] bg-transparent text-[#F4F5F7]">
      {/* Desktop Signed-in Left Thread & Saved Workspaces Rail */}
      {userProfile && sidebarOpen && (
        <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[#13151B]/85 backdrop-blur-sm">
          {renderRailContent(false)}
        </aside>
      )}

      {/* Mobile Slide-Over Drawer for Threads, Workspaces & Plan */}
      {userProfile && mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Conversations and workspaces"
        >
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[82vw] max-w-[300px] flex-col border-r border-white/[0.1] bg-[#13151B] shadow-2xl">
            {renderRailContent(true)}
          </aside>
        </div>
      )}

      {/* Main Studio Chat Canvas */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Purposeful Responsive Chat Sub-Header (never empty on mobile!) */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2 md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            {userProfile ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#161820] px-2.5 text-xs font-medium text-[#D4D4DC] hover:text-white md:hidden"
                  aria-label="Open conversations and workspaces"
                >
                  <Menu className="h-3.5 w-3.5" />
                  <span>Threads</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen((s) => !s)}
                  className="hidden md:flex items-center gap-2 rounded-md px-2 py-1 text-xs text-[#8E8E98] transition-colors hover:bg-white/[0.06] hover:text-white"
                  title="Toggle threads panel"
                  aria-label="Toggle sidebar"
                >
                  <Menu className="h-3.5 w-3.5" />
                  <span>{sidebarOpen ? 'Hide threads' : 'Threads'}</span>
                </button>
              </>
            ) : (
              <span className="truncate text-xs font-medium text-[#9A9AA6]">
                WorkBench Studio Chat
              </span>
            )}

            {hasMessages && (
              <>
                <span aria-hidden="true" className="hidden sm:inline text-white/20">·</span>
                <span className="hidden sm:inline truncate text-xs text-[#9A9AA6] max-w-[240px]">
                  {activeThreadTitle}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasMessages && (
              <button
                type="button"
                onClick={onNewThread}
                className="flex h-9 md:h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#161820] px-2.5 text-xs font-medium text-[#D4D4DC] whitespace-nowrap hover:border-white/25 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5 text-[#FF5516]" />
                <span>New chat</span>
              </button>
            )}

            {!userProfile && (
              <button
                type="button"
                onClick={() => onOpenAuth('Sign in to save threads and workspaces.')}
                className="flex h-9 md:h-7 items-center rounded-md border border-white/[0.1] bg-[#161820] px-2.5 text-xs font-medium text-white whitespace-nowrap hover:border-[#FF5516]/60"
              >
                Sign in
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden sm:flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#0B0B0F] px-2.5 font-mono text-[11px] text-[#8E8E98] hover:border-white/25 hover:text-white"
              title="Command Palette (Cmd/Ctrl+K)"
            >
              <Command className="h-3 w-3" />
              <span>K</span>
            </button>
          </div>
        </div>

        {!hasMessages ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-6 sm:px-5">
            <div className="w-full max-w-[680px]">
              <h1 className="text-center font-display text-[28px] font-semibold leading-[1.12] tracking-[-0.03em] text-white sm:text-[38px] [text-wrap:balance]">
                What are we computing today?
              </h1>
              <p className="mt-2.5 text-center text-[14px] text-[#8E8E98]">
                {hasConnectedQpu && userProfile
                  ? 'Orchestrate connected QPUs, inspect OpenQASM circuits, or tune live bounds.'
                  : 'Design quantum circuits, simulate observables, and verify formal gate bounds.'}
              </p>

              <div className="mt-7">{renderUnifiedComposer('hero')}</div>

              {/* Clean Starter Prompts */}
              <div
                className={`mt-4 grid grid-cols-1 gap-2.5 ${
                  starterList.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                }`}
              >
                {starterList.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      disabled={streaming}
                      onClick={() => void submitPrompt(item.prompt)}
                      className="rounded-xl border border-white/[0.1] bg-[#181A21]/90 p-3.5 text-left transition-colors duration-150 hover:border-white/25 hover:bg-[#1E212B] disabled:opacity-50"
                    >
                      <div className="flex items-center gap-2 text-[12.5px] font-medium text-white">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                        <span className="truncate">{item.title}</span>
                      </div>
                      <div className="mt-1 text-[11.5px] leading-snug text-[#9499A8]">
                        {item.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              onScroll={handleScrollMessages}
              className="relative flex-1 overflow-y-auto px-4 py-5 sm:px-5 sm:py-6"
            >
              <div className="mx-auto max-w-3xl space-y-6">
                {messages.map((msg, idx) => {
                  let precedingUserPrompt: string | null = null;
                  if (msg.role === 'assistant') {
                    for (let j = idx - 1; j >= 0; j--) {
                      if (messages[j].role === 'user') {
                        precedingUserPrompt = messages[j].content;
                        break;
                      }
                    }
                  }
                  return (
                    <ChatMessageRow
                      key={msg.id}
                      msg={msg}
                      precedingUserPrompt={precedingUserPrompt}
                      isCopied={copiedId === msg.id}
                      streaming={streaming}
                      hasSignedInProfile={Boolean(userProfile)}
                      hasConnectedQpu={hasConnectedQpu}
                      onCopy={handleCopyMessage}
                      onRetryPrompt={(prompt) => void submitPrompt(prompt)}
                      onEditUserPrompt={handleEditUserPrompt}
                      onOpenQpuConnect={onOpenQpuConnect}
                      onNavigateTab={onNavigateTab}
                      onLoadQasmToComposer={onLoadQasmToComposer}
                    />
                  );
                })}

                {/* Contextual Follow-up Suggested Prompts beneath last completed reply */}
                {showFollowupRow && followupPrompts.length > 0 && (
                  <div className="pt-1">
                    <div className="mb-2 text-[11px] font-medium text-[#8C919F]">
                      Suggested next
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {followupPrompts.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void submitPrompt(suggestion)}
                          className="rounded-lg border border-white/[0.11] bg-[#181A21]/95 px-3 py-2 text-left text-[12px] text-[#D4D6DF] transition-colors duration-150 hover:border-[#FF5516]/60 hover:bg-[#1E212B] hover:text-white"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Floating Jump-to-Latest Button when Scrolled Up */}
            {showScrollToBottom && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[164px] z-20 flex justify-center px-4">
                <button
                  type="button"
                  onClick={scrollToLatest}
                  className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/[0.16] bg-[#14161D]/95 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-sm transition-colors hover:border-[#FF5516] hover:bg-[#1B1E28]"
                >
                  <ArrowDown className="h-3.5 w-3.5 text-[#FF5516]" />
                  <span>Jump to latest</span>
                </button>
              </div>
            )}

            {/* Bottom Docked Unified Composer */}
            <div className="border-t border-white/[0.08] bg-[#14161B]/92 px-4 py-3 backdrop-blur-sm sm:px-5">
              <div className="mx-auto max-w-3xl">{renderUnifiedComposer('docked')}</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
