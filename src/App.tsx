import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  BillingCycle,
  ChatThreadDoc,
  CliRunSpec,
  ComputeBackendKind,
  ConnectedQpuNode,
  CouplingRegime,
  DispatchJournalEntry,
  FederatedNodeState,
  GateEnvelope,
  ModalityKind,
  MonteCarloAuditResult,
  NavTab,
  QpuConnectionProfile,
  QpuDispatchLogEntry,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumSolverResult,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  SealedWindowHeader,
  StepBatchReport,
  SubscriptionTier,
  TileFrame4D,
  UserProfileDoc,
  UserWorkspacePrefs,
  WgpuAdapterDiagnostics,
  WgpuTransportMode,
} from './types/workbench';
import { auth, googleProvider } from './lib/firebase';
import {
  appendChatTurnAtomic,
  createChatThread,
  createQuantumMesh,
  deleteChatThread,
  deleteResearchReport,
  ensureUserProfile,
  getTodayUtcDate,
  incrementDailyPromptUsage,
  joinQuantumMesh,
  loadOwnedMeshes,
  loadQuantumWorkspaces,
  loadResearchReports,
  loadThreadMessages,
  removeMeshQpuNode,
  saveQuantumWorkspace,
  saveResearchReport,
  subscribeMeshQpus,
  subscribeMeshState,
  subscribeUserThreads,
  syncMeshEnvelope,
  updateMeshQpuNodeTelemetry,
  updateUserDisplayName,
  updateUserTier,
  upsertMeshQpuNode,
} from './services/firestoreService';
import { TIER_DEFINITIONS } from './config/tiers';
import {
  computeEnvelopeHash,
  createDefaultEnvelope,
  ENVELOPE_PRESETS,
  generateProductionArtifacts,
} from './engine/leanSpecs';
import { QUANTUM_CIRCUIT_PRESETS, runQuantumCircuitSolver } from './engine/quantumSolver';
import {
  advanceTilesForTick,
  buildSyntheticTiles,
  chainWindowHash,
  HybridGaterEngine,
  parsePromptToSpec,
} from './engine/hybridEngine';
import { computeAbBenchmark } from './engine/compilerAndQec';
import {
  autoDistillWeightsQ15,
  createInitialFederatedNodes,
  DEFAULT_WEIGHTS_Q15,
  runMonteCarloStressAsync,
  sealChainWindow,
} from './engine/stressAndChain';
import {
  createInitialFreeWillState,
  evaluateFreeWillCompaction,
  FreeWillLearnerState,
  injectFreeWillAnomalyTiles,
} from './engine/freeWillAndGpuEngine';
import { createJournalEntry } from './engine/formalMath';
import { TopBar } from './components/TopBar';
import { AppSidebar } from './components/AppSidebar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { ChatFirstView, LocalChatMessage, ParsedWorkBenchAction } from './components/ChatFirstView';
import { OverviewView } from './components/OverviewView';
import { ResearchAssistantView } from './components/ResearchAssistantView';
import { ViewportView } from './components/ViewportView';
import { CompilerQpuView } from './components/CompilerQpuView';
import { NeuralEngineView } from './components/NeuralEngineView';
import { SweepsCliView } from './components/SweepsCliView';
import { AuditStressView } from './components/AuditStressView';
import { AccountSettingsView } from './components/AccountSettingsView';
import { CommandPalette, CommandPaletteAction } from './components/CommandPalette';
import { AuthModal } from './components/AuthModal';
import { PricingModal } from './components/PricingModal';
import { QpuConnectWizardModal } from './components/QpuConnectWizardModal';
import { MultiQpuMeshModal } from './components/MultiQpuMeshModal';
import { WorkBenchWordmark } from './components/WorkBenchLogo';

const GUEST_PROMPT_LIMIT = 3;
const PREFS_STORAGE_KEY = 'workbench_user_prefs_v1';
const DEFAULT_USER_PREFS: UserWorkspacePrefs = {
  defaultIncludeTelemetry: true,
  defaultViewMode3D: true,
  autoPlaySimulation: true,
  compactMetrics: false,
};

function loadSavedPrefs(): UserWorkspacePrefs {
  if (typeof window === 'undefined') return DEFAULT_USER_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserWorkspacePrefs>;
    return {
      defaultIncludeTelemetry: parsed.defaultIncludeTelemetry ?? true,
      defaultViewMode3D: parsed.defaultViewMode3D ?? true,
      autoPlaySimulation: parsed.autoPlaySimulation ?? true,
      compactMetrics: parsed.compactMetrics ?? false,
    };
  } catch {
    return DEFAULT_USER_PREFS;
  }
}

function makeFallbackProfile(user: User): UserProfileDoc {
  return {
    uid: user.uid,
    email: user.email || `${user.uid}@workbench.local`,
    displayName: (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 120),
    photoUrl: user.photoURL || undefined,
    tier: 'free',
    billingCycle: 'monthly',
    subscriptionStatus: 'active',
    dailyPromptCount: 0,
    usageDate: getTodayUtcDate(),
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseActionDirective(text: string): ParsedWorkBenchAction | null {
  const match = text.match(/\[\[WB_ACTION:([\s\S]*?)\]\]/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]) as ParsedWorkBenchAction;
    if (parsed && typeof parsed.type === 'string') return parsed;
  } catch {
    return null;
  }
  return null;
}

export default function App() {
  const engineRef = useRef<HybridGaterEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new HybridGaterEngine();
  }

  // Chat-first default screen
  const [userPrefs, setUserPrefs] = useState<UserWorkspacePrefs>(() => loadSavedPrefs());
  const [activeTab, setActiveTab] = useState<NavTab>('chat');
  const [backend, setBackend] = useState<ComputeBackendKind>('cpu');
  const [forceCpu, setForceCpu] = useState(false);
  const [isPlaying, setIsPlaying] = useState(() => loadSavedPrefs().autoPlaySimulation);
  const [viewMode3D, setViewMode3D] = useState(() => loadSavedPrefs().defaultViewMode3D);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Firebase Auth, Tiers & Cloud Persistence state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [pricingOpen, setPricingOpen] = useState(false);

  // Chat Threads & Messages
  const [threads, setThreads] = useState<ChatThreadDoc[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<LocalChatMessage[]>([]);
  const [chatStreaming, setChatStreaming] = useState(false);
  const [guestPromptsUsed, setGuestPromptsUsed] = useState(0);
  const [savedWorkspaces, setSavedWorkspaces] = useState<QuantumWorkspaceDoc[]>([]);
  const [savedReports, setSavedReports] = useState<SavedResearchReport[]>([]);
  const chatAbortRef = useRef<AbortController | null>(null);

  const [envelope, setEnvelope] = useState<GateEnvelope>(() => createDefaultEnvelope());
  const [dispatchJournal, setDispatchJournal] = useState<DispatchJournalEntry[]>(() => [
    createJournalEntry(
      null,
      'gate_envelope',
      'Initialized Q15 GateEnvelope & Rust/Wasm parity kernel',
      '51545345314d565a',
    ),
  ]);
  const dispatchJournalRef = useRef(dispatchJournal);
  dispatchJournalRef.current = dispatchJournal;
  const [regime, setRegime] = useState<CouplingRegime>('local');
  const [tileCount, setTileCount] = useState(128);
  const [weightsQ15, setWeightsQ15] = useState<number[]>(() => [...DEFAULT_WEIGHTS_Q15]);
  const [distillationGen, setDistillationGen] = useState(0);
  const [freeWillState, setFreeWillState] = useState<FreeWillLearnerState>(() =>
    createInitialFreeWillState(DEFAULT_WEIGHTS_Q15.length),
  );
  const freeWillStateRef = useRef(freeWillState);
  freeWillStateRef.current = freeWillState;
  const weightsQ15Ref = useRef(weightsQ15);
  weightsQ15Ref.current = weightsQ15;

  // Quantum Circuit Solver state
  const [selectedPresetId, setSelectedPresetId] = useState(QUANTUM_CIRCUIT_PRESETS[0].id);
  const [qasmSource, setQasmSource] = useState(QUANTUM_CIRCUIT_PRESETS[0].qasm);
  const [shots, setShots] = useState(1024);
  const [solverResult, setSolverResult] = useState<QuantumSolverResult>(() =>
    runQuantumCircuitSolver(
      QUANTUM_CIRCUIT_PRESETS[0].id,
      QUANTUM_CIRCUIT_PRESETS[0].qasm,
      1024,
      128,
    ),
  );

  // Mixed-vendor hardware & noise state
  const [modality, setModality] = useState<ModalityKind>('superconducting_50q');
  const [driftIntensity, setDriftIntensity] = useState(0.2);
  const [crosstalkActive, setCrosstalkActive] = useState(false);

  // WebGPU (wgpu) -> QPU step-through & Online Multi-QPU Fleet state
  const [qpuWizardOpen, setQpuWizardOpen] = useState(false);
  const [meshModalOpen, setMeshModalOpen] = useState(false);
  const [wgpuDiagnostics, setWgpuDiagnostics] = useState<WgpuAdapterDiagnostics | null>(null);
  const [localFleetNodes, setLocalFleetNodes] = useState<ConnectedQpuNode[]>([]);
  const [activeMesh, setActiveMesh] = useState<QuantumMeshDoc | null>(null);
  const [ownedMeshes, setOwnedMeshes] = useState<QuantumMeshDoc[]>([]);
  const [meshNodes, setMeshNodes] = useState<ConnectedQpuNode[]>([]);
  const [dispatchLogs, setDispatchLogs] = useState<QpuDispatchLogEntry[]>([]);
  const [qpuConnection, setQpuConnection] = useState<QpuConnectionProfile>({
    connected: false,
    providerId: 'ibm',
    providerName: 'IBM Quantum',
    backendId: 'ibm_torino',
    modality: 'superconducting_50q',
    transportMode: 'browser_webgpu',
    endpointUrl: 'https://quantum.ibm.com/',
    hasToken: false,
    wgpuVerified: false,
    lastHandshakeAt: null,
    lastWindowHash: null,
    measuredGpuUs: 0,
  });

  // 4D Tile Stream, History & Federated Statechain
  const tickRef = useRef(1);
  const [tiles, setTiles] = useState<TileFrame4D[]>(() =>
    buildSyntheticTiles(128, 1, 32, 'local', 5000),
  );
  const [selectedTileId, setSelectedTileId] = useState<number | null>(0);
  const [latestReport, setLatestReport] = useState<StepBatchReport | null>(null);
  const [history, setHistory] = useState<StepBatchReport[]>([]);
  const [sealedWindows, setSealedWindows] = useState<SealedWindowHeader[]>([]);
  const [federatedNodes, setFederatedNodes] = useState<FederatedNodeState[]>(() =>
    createInitialFederatedNodes(),
  );

  // 200k Monte Carlo stress test state
  const [stressResult, setStressResult] = useState<MonteCarloAuditResult | null>(null);
  const [stressRunning, setStressRunning] = useState(false);
  const [stressProgress, setStressProgress] = useState(0);
  const failureSamplesRef = useRef<Float32Array>(new Float32Array(0));
  const [hasFailureSamples, setHasFailureSamples] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  // Auth listener & profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setUserProfile(null);
        setThreads([]);
        setSavedWorkspaces([]);
        setSavedReports([]);
        setOwnedMeshes([]);
        setActiveMesh(null);
        setMeshNodes([]);
        return;
      }

      if (!user.emailVerified) {
        setUserProfile(makeFallbackProfile(user));
        return;
      }

      void ensureUserProfile(user)
        .then((profile) => {
          setUserProfile(profile);
        })
        .catch(() => {
          setUserProfile(makeFallbackProfile(user));
          showToast('Unable to sync user profile with Firestore.');
        });
      void loadQuantumWorkspaces(user.uid)
        .then((ws) => {
          setSavedWorkspaces(ws);
        })
        .catch(() => {});
      void loadResearchReports(user.uid)
        .then((reps) => {
          setSavedReports(reps);
        })
        .catch(() => {});
      void loadOwnedMeshes(user.uid)
        .then((meshes) => {
          setOwnedMeshes(meshes);
        })
        .catch(() => {});
    });
    return unsub;
  }, [showToast]);

  // Live Firestore threads subscription when authenticated & verified
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !firebaseUser.emailVerified) return;
    const unsub = subscribeUserThreads(firebaseUser.uid, (items) => {
      setThreads(items);
    });
    return unsub;
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified]);

  // Live Multi-QPU Mesh sync subscriptions
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !firebaseUser.emailVerified || !activeMesh?.id) return;
    const unsubMesh = subscribeMeshState(activeMesh.id, (mesh) => {
      if (mesh) setActiveMesh(mesh);
    });
    const unsubQpus = subscribeMeshQpus(activeMesh.id, (nodes) => {
      setMeshNodes(nodes);
    });
    return () => {
      unsubMesh();
      unsubQpus();
    };
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, activeMesh?.id]);

  const fleetNodes = activeMesh ? meshNodes : localFleetNodes;
  const hasConnectedQpu = fleetNodes.length > 0;

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
  }, []);

  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);
  const closePricingModal = useCallback(() => setPricingOpen(false), []);
  const closeQpuWizard = useCallback(() => setQpuWizardOpen(false), []);
  const closeMeshModal = useCallback(() => setMeshModalOpen(false), []);

  // Initialize WebGPU adapter + WGSL diagnostic probe on mount (zero sockets)
  useEffect(() => {
    let mounted = true;
    engineRef.current?.initWebGpu(512).then((kind) => {
      if (!mounted) return;
      setBackend(kind);
      void engineRef.current?.probeWebGpuAdapter(envelope, tileCount).then((diag) => {
        if (mounted) setWgpuDiagnostics(diag);
      });
    });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const anchorMap = useMemo(() => {
    const m = new Map<number, number>();
    solverResult.anchorTileIds.forEach((id, idx) => {
      m.set(id, solverResult.expectationQ15 + ((idx % 3) - 1) * 90);
    });
    return m;
  }, [solverResult]);

  const anchorSet = useMemo(() => new Set(solverResult.anchorTileIds), [solverResult.anchorTileIds]);

  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;
  const steppingRef = useRef(false);

  const executeSingleTick = useCallback(
    async (customTiles?: TileFrame4D[], customEnv?: GateEnvelope) => {
      if (!engineRef.current || steppingRef.current) return;
      steppingRef.current = true;
      try {
        const activeEnv = customEnv ?? envelope;
        const nextTick = tickRef.current + 1;
        tickRef.current = nextTick;

        const inputTiles =
          customTiles ?? advanceTilesForTick(tilesRef.current, nextTick, regime, anchorMap);

        const currentW = weightsQ15Ref.current;
        const { report, nextTiles } = await engineRef.current.stepBatch(
          nextTick,
          inputTiles,
          activeEnv,
          currentW,
          anchorSet,
          forceCpu,
        );

        const { nextState, updatedWeightsQ15 } = evaluateFreeWillCompaction(
          freeWillStateRef.current,
          inputTiles,
          currentW,
          activeEnv,
          nextTick,
        );
        freeWillStateRef.current = nextState;
        setFreeWillState(nextState);
        if (updatedWeightsQ15.some((val, i) => val !== currentW[i])) {
          weightsQ15Ref.current = updatedWeightsQ15;
          setWeightsQ15(updatedWeightsQ15);
        }

        tilesRef.current = nextTiles;
        setTiles(nextTiles);
        setLatestReport(report);
        setHistory((prev) => [...prev.slice(-63), report]);

        if (nextTick <= 2 || nextTick % 4 === 0) {
          setSealedWindows((prev) => {
            const last = prev[prev.length - 1] ?? null;
            const winId = (last?.windowId ?? 0) + 1;
            const header = sealChainWindow(last, report, activeEnv, winId);
            return [...prev.slice(-15), header];
          });
          setFederatedNodes((prev) =>
            prev.map((node) =>
              node.status === 'synchronized'
                ? {
                    ...node,
                    lastSyncedTick: report.tick,
                    acceptedWindows: node.acceptedWindows + 1,
                    wireBytesTotal: node.wireBytesTotal + report.readbackBytes,
                  }
                : node,
            ),
          );
        }
      } finally {
        steppingRef.current = false;
      }
    },
    [anchorMap, anchorSet, envelope, forceCpu, regime],
  );

  // Initial 16-tick warmup on startup
  useEffect(() => {
    let active = true;
    (async () => {
      for (let i = 0; i < 16; i++) {
        if (!active) return;
        await executeSingleTick();
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const executeSingleTickRef = useRef(executeSingleTick);
  executeSingleTickRef.current = executeSingleTick;

  // Live playback loop (stable interval unaffected by slider/envelope updates)
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      void executeSingleTickRef.current();
    }, 320);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const updateEnvelope = useCallback((patch: Partial<GateEnvelope>) => {
    setEnvelope((prev) => {
      const merged = { ...prev, ...patch };
      return {
        ...merged,
        envelopeHash: computeEnvelopeHash(merged),
      };
    });
  }, []);

  const handleApplyPreset = (key: 'tight' | 'balanced' | 'throughput') => {
    const p = ENVELOPE_PRESETS[key];
    updateEnvelope({
      epsQ15: p.epsQ15,
      maxDeltaQ15: p.maxDeltaQ15,
      maxResyncTicks: p.maxResyncTicks,
    });
    showToast(`Applied ${p.label} envelope`);
  };

  const handleReset = () => {
    tickRef.current = 1;
    const fresh = buildSyntheticTiles(tileCount, 1, envelope.maxResyncTicks, regime, 5000);
    setTiles(fresh);
    setHistory([]);
    setSealedWindows([]);
    setFederatedNodes(createInitialFederatedNodes());
    setFreeWillState(createInitialFreeWillState(DEFAULT_WEIGHTS_Q15.length));
    setWeightsQ15([...DEFAULT_WEIGHTS_Q15]);
    void executeSingleTick(fresh, envelope);
    showToast('Reset 4D tile stream and causal statechain');
  };

  const handleInjectFreeWillAnomaly = useCallback(() => {
    const targetTick = tickRef.current + 1;
    const spiked = injectFreeWillAnomalyTiles(tilesRef.current, targetTick, envelope);
    tilesRef.current = spiked;
    setTiles(spiked);
    if (steppingRef.current) {
      const { nextState, updatedWeightsQ15 } = evaluateFreeWillCompaction(
        { ...freeWillStateRef.current, anomalyTicksRemaining: 8 },
        spiked,
        weightsQ15Ref.current,
        envelope,
        targetTick,
      );
      freeWillStateRef.current = nextState;
      setFreeWillState(nextState);
      if (updatedWeightsQ15.some((val, i) => val !== weightsQ15Ref.current[i])) {
        weightsQ15Ref.current = updatedWeightsQ15;
        setWeightsQ15(updatedWeightsQ15);
      }
    } else {
      freeWillStateRef.current = { ...freeWillStateRef.current, anomalyTicksRemaining: 8 };
      void executeSingleTick(spiked, envelope);
    }
    showToast('Injected unpredicted Free-Will anomaly — emitting surprise packets only');
  }, [envelope, executeSingleTick, showToast]);

  const handleToggleFreeWillAutoAdapt = useCallback(() => {
    setFreeWillState((prev) => ({ ...prev, autoAdapt: !prev.autoAdapt }));
  }, []);

  const handleResetFreeWillHabit = useCallback(() => {
    setWeightsQ15([...DEFAULT_WEIGHTS_Q15]);
    setFreeWillState(createInitialFreeWillState(DEFAULT_WEIGHTS_Q15.length));
    showToast('Reset online Free-Will meta-learner baseline');
  }, [showToast]);

  const handleChangeTileCount = (count: number) => {
    const tier = userProfile?.tier ?? 'free';
    const maxAllowed = TIER_DEFINITIONS[tier].maxTiles;
    if (count > maxAllowed) {
      showToast(`${TIER_DEFINITIONS[tier].name} plan supports up to ${maxAllowed} tiles — upgrade for larger batches`);
      setPricingOpen(true);
      return;
    }
    setTileCount(count);
    const rebuilt = buildSyntheticTiles(count, tickRef.current, envelope.maxResyncTicks, regime, 5000);
    setTiles(rebuilt);
    const updatedSolver = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, count);
    setSolverResult(updatedSolver);
  };

  const handleRunSolver = () => {
    const res = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, tileCount);
    setSolverResult(res);
    showToast(`Executed ${res.numQubits}Q circuit · Pinned ${res.anchorTileIds.length} anchor tiles`);
  };

  const handleSelectPreset = (id: string) => {
    const found = QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setSelectedPresetId(found.id);
    setQasmSource(found.qasm);
    const res = runQuantumCircuitSolver(found.id, found.qasm, shots, tileCount);
    setSolverResult(res);
  };

  const handleRunQuickCommand = async (cmd: string) => {
    const parsed = parsePromptToSpec(cmd, {
      epsQ15: envelope.epsQ15,
      maxDeltaQ15: envelope.maxDeltaQ15,
      maxResyncTicks: envelope.maxResyncTicks,
      tileCount,
      ticksPerPrompt: 4,
      inputSource: 'quick-bar',
      assumeYes: true,
    });
    if (parsed.error || !parsed.spec) {
      showToast(parsed.error ?? 'Invalid command');
      return;
    }
    const nextEnv: GateEnvelope = {
      ...envelope,
      epsQ15: parsed.spec.epsQ15,
      maxDeltaQ15: parsed.spec.maxDeltaQ15,
      maxResyncTicks: parsed.spec.maxResyncTicks,
    };
    nextEnv.envelopeHash = computeEnvelopeHash(nextEnv);
    setEnvelope(nextEnv);
    if (parsed.spec.tileCount !== tileCount) {
      handleChangeTileCount(parsed.spec.tileCount);
    }
    await executeSingleTick(undefined, nextEnv);
    showToast(`Applied quick command · eps=${nextEnv.epsQ15} delta=${nextEnv.maxDeltaQ15}`);
    setActiveTab('viewport');
  };

  const handleExecuteBatchTicks = async (spec: CliRunSpec) => {
    const steps = Math.min(32, spec.ticksPerPrompt);
    for (let i = 0; i < steps; i++) {
      await executeSingleTick();
    }
  };

  const handleLoadTraceTiles = (loaded: TileFrame4D[], sourceLabel: string) => {
    setTileCount(loaded.length);
    setTiles(loaded);
    setSelectedTileId(loaded[0]?.tileId ?? null);
    void executeSingleTick(loaded, envelope);
    showToast(`Loaded ${loaded.length} tiles from ${sourceLabel}`);
  };

  const handleInjectTamper = () => {
    setSealedWindows((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const idx = copy.length - 1;
      const flippedHash =
        (copy[idx].windowHash.startsWith('f') ? '0' : 'f') + copy[idx].windowHash.slice(1);
      copy[idx] = {
        ...copy[idx],
        windowHash: flippedHash,
        tampered: true,
        verificationValid: false,
        snarkStatus: 'rejected',
      };
      return copy;
    });
    setFederatedNodes((prev) =>
      prev.map((n) =>
        n.id === 'auditor'
          ? { ...n, status: 'tamper_rejected', rejectedPackets: n.rejectedPackets + 1 }
          : n,
      ),
    );
    showToast('Injected bit-flip tamper: Causal SNARK Auditor rejected window');
  };

  const handleInjectByzantine = () => {
    setSealedWindows((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const idx = copy.length - 1;
      copy[idx] = {
        ...copy[idx],
        byzantineInjected: true,
        verificationValid: false,
        snarkStatus: 'rejected',
      };
      return copy;
    });
    setFederatedNodes((prev) =>
      prev.map((n) =>
        n.id === 'qpu_anchor' || n.id === 'auditor'
          ? { ...n, status: 'byzantine_dropped', rejectedPackets: n.rejectedPackets + 1 }
          : n,
      ),
    );
    showToast('Injected out-of-envelope Byzantine delta: dropped by 50Q Anchor & Auditor');
  };

  const handleRecoverChain = () => {
    setSealedWindows((prev) =>
      prev.map((w, i) => {
        if (w.verificationValid) return w;
        const prevHash = i > 0 ? prev[i - 1].windowHash : '0'.repeat(64);
        const restoredHash = chainWindowHash(
          prevHash,
          w.envelopeHash,
          w.tickStart,
          w.tickEnd,
          w.totalQpuCallsSaved,
          latestReport?.cpuDigestHex ?? '0'.repeat(64),
        );
        return {
          ...w,
          prevWindowHash: prevHash,
          windowHash: restoredHash,
          tampered: false,
          byzantineInjected: false,
          verificationValid: true,
          snarkStatus: 'verified',
        };
      }),
    );
    setFederatedNodes((prev) =>
      prev.map((n) => ({
        ...n,
        kemEpoch: n.kemEpoch + 1,
        status: 'synchronized',
      })),
    );
    showToast('Rolled back to verified anchor and rotated PQC KEM epoch');
  };

  const handleRunStressTest = async (customWeights?: number[]) => {
    if (stressRunning) return;
    setStressRunning(true);
    setStressProgress(0);
    try {
      const t0 = performance.now();
      const usedWeights = customWeights ?? weightsQ15;
      const nextGen = customWeights ? distillationGen + 1 : distillationGen;

      const { result, failureSamples } = await runMonteCarloStressAsync(
        200_000,
        2026 + nextGen,
        envelope,
        usedWeights,
        nextGen,
        (pct) => setStressProgress(pct),
      );
      result.durationMs = Math.round(performance.now() - t0);
      failureSamplesRef.current = failureSamples;
      setHasFailureSamples(failureSamples.length > 0);
      setStressResult(result);
      showToast(`Completed 200,000 adversarial trials in ${result.durationMs} ms`);
    } catch {
      showToast('Monte Carlo stress verification encountered an error.');
    } finally {
      setStressRunning(false);
    }
  };

  const handleAutoDistill = async () => {
    const evolved = autoDistillWeightsQ15(weightsQ15, failureSamplesRef.current);
    setWeightsQ15(evolved);
    setDistillationGen((g) => g + 1);
    await handleRunStressTest(evolved);
  };

  const handleExportFullBundle = () => {
    const artifacts = generateProductionArtifacts(envelope, weightsQ15);
    const bundle = {
      platform: 'WorkBench',
      exportedAt: new Date().toISOString(),
      account: userProfile ? { email: userProfile.email, tier: userProfile.tier } : null,
      backend: forceCpu ? 'cpu' : backend,
      envelope,
      weightsQ15,
      distillationGen,
      latestReport,
      quantumSolver: solverResult,
      sealedWindows,
      stressResult,
      artifacts,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbench_audit_tick_${latestReport?.tick ?? 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported complete WorkBench formal audit bundle');
  };

  // Auth, Profile & Workspace Preferences handlers
  const handleUpdatePrefs = useCallback((patch: Partial<UserWorkspacePrefs>) => {
    setUserPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore quota issues
        }
      }
      if (typeof patch.defaultViewMode3D === 'boolean') {
        setViewMode3D(patch.defaultViewMode3D);
      }
      if (typeof patch.autoPlaySimulation === 'boolean') {
        setIsPlaying(patch.autoPlaySimulation);
      }
      return next;
    });
  }, []);

  const handleResetPrefs = useCallback(() => {
    setUserPrefs(DEFAULT_USER_PREFS);
    setViewMode3D(DEFAULT_USER_PREFS.defaultViewMode3D);
    setIsPlaying(DEFAULT_USER_PREFS.autoPlaySimulation);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(DEFAULT_USER_PREFS));
      } catch {
        // ignore
      }
    }
    showToast('Reset workspace preferences to defaults');
  }, [showToast]);

  const handleGoogleAuth = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    const profile = cred.user.emailVerified
      ? await ensureUserProfile(cred.user).catch(() => makeFallbackProfile(cred.user))
      : makeFallbackProfile(cred.user);
    setUserProfile(profile);
    showToast(`Signed in as ${profile.displayName}`);
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const profile = cred.user.emailVerified
      ? await ensureUserProfile(cred.user).catch(() => makeFallbackProfile(cred.user))
      : makeFallbackProfile(cred.user);
    setUserProfile(profile);
    showToast(`Signed in as ${profile.displayName}`);
  };

  const handleEmailSignUp = async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name.slice(0, 120) });
    void sendEmailVerification(cred.user).catch(() => {});
    const profile: UserProfileDoc = {
      ...makeFallbackProfile(cred.user),
      displayName: name.slice(0, 120),
    };
    setUserProfile(profile);
    showToast('Account created — check your inbox to verify your email');
  };

  const handleResetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
    showToast(`Password reset email sent to ${email}`);
  };

  const handleUpdateDisplayName = async (displayName: string) => {
    if (!firebaseUser) return;
    try {
      await updateProfile(firebaseUser, { displayName });
      if (firebaseUser.emailVerified) {
        await updateUserDisplayName(firebaseUser.uid, displayName);
      }
      setUserProfile((prev) => (prev ? { ...prev, displayName } : prev));
      showToast('Updated account profile');
    } catch {
      showToast('Unable to update display name right now.');
    }
  };

  const handleSendVerification = async () => {
    if (!firebaseUser) return;
    try {
      await sendEmailVerification(firebaseUser);
      showToast(`Verification email sent to ${firebaseUser.email}`);
    } catch {
      showToast('Unable to send verification email right now.');
    }
  };

  const handleReloadAuthUser = async () => {
    if (!firebaseUser) return;
    try {
      await firebaseUser.reload();
      const refreshed = auth.currentUser;
      if (refreshed?.emailVerified) {
        const profile = await ensureUserProfile(refreshed);
        setFirebaseUser(refreshed);
        setUserProfile(profile);
        showToast('Email verified — cloud workspace sync unlocked!');
      } else {
        showToast('Verification not detected yet. Open the link in your inbox first.');
      }
    } catch {
      showToast('Unable to refresh verification status.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setUserProfile(null);
    setActiveThreadId(null);
    setChatMessages([]);
    setActiveTab('chat');
    showToast('Signed out of WorkBench');
  };

  const handleSelectPlan = async (tier: SubscriptionTier, cycle: BillingCycle) => {
    if (!firebaseUser) {
      setAuthModalMode('signin');
      setAuthModalOpen(true);
      return;
    }
    try {
      await updateUserTier(firebaseUser.uid, tier, cycle);
      setUserProfile((prev) =>
        prev ? { ...prev, tier, billingCycle: cycle, subscriptionStatus: 'active' } : prev,
      );
      showToast(`Activated ${TIER_DEFINITIONS[tier].name} (${cycle}) plan`);
    } catch {
      showToast('Plan upgrades require verified billing checkout or admin provisioning.');
    }
  };

  const handleSaveWorkspace = async (name: string) => {
    if (!firebaseUser) return;
    try {
      const id = makeId('ws');
      await saveQuantumWorkspace(firebaseUser.uid, {
        id,
        name,
        presetId: selectedPresetId,
        qasmSource,
        epsQ15: envelope.epsQ15,
        maxDeltaQ15: envelope.maxDeltaQ15,
        maxResyncTicks: envelope.maxResyncTicks,
        batchWindowTicks: envelope.batchWindowTicks,
        weightsQ15,
      });
      const list = await loadQuantumWorkspaces(firebaseUser.uid);
      setSavedWorkspaces(list);
      showToast(`Saved "${name}" to cloud workspace`);
    } catch {
      showToast('Unable to save workspace to Firestore.');
    }
  };

  const handleLoadWorkspace = (ws: QuantumWorkspaceDoc) => {
    setSelectedPresetId(ws.presetId);
    setQasmSource(ws.qasmSource);
    const nextEnv: GateEnvelope = {
      ...envelope,
      epsQ15: ws.epsQ15,
      maxDeltaQ15: ws.maxDeltaQ15,
      maxResyncTicks: ws.maxResyncTicks,
      batchWindowTicks: ws.batchWindowTicks,
    };
    nextEnv.envelopeHash = computeEnvelopeHash(nextEnv);
    setEnvelope(nextEnv);
    setWeightsQ15(ws.weightsQ15);
    const res = runQuantumCircuitSolver(ws.presetId, ws.qasmSource, shots, tileCount);
    setSolverResult(res);
    showToast(`Loaded workspace "${ws.name}"`);
  };

  const handleSelectThread = async (threadId: string) => {
    if (!firebaseUser) return;
    try {
      setActiveThreadId(threadId);
      const msgs = await loadThreadMessages(firebaseUser.uid, threadId);
      setChatMessages(
        msgs.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          action: parseActionDirective(m.content),
        })),
      );
    } catch {
      showToast('Unable to load conversation messages.');
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteChatThread(threadId);
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setChatMessages([]);
      }
      showToast('Deleted conversation');
    } catch {
      showToast('Unable to delete conversation.');
    }
  };

  const applyChatAction = useCallback(
    (action: ParsedWorkBenchAction) => {
      if (action.type === 'set_envelope') {
        updateEnvelope({
          ...(action.epsQ15 ? { epsQ15: action.epsQ15 } : {}),
          ...(action.maxDeltaQ15 ? { maxDeltaQ15: action.maxDeltaQ15 } : {}),
          ...(action.maxResyncTicks ? { maxResyncTicks: action.maxResyncTicks } : {}),
        });
      } else if (action.type === 'select_preset' && action.presetId) {
        const found = QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === action.presetId);
        if (found) {
          setSelectedPresetId(found.id);
          setQasmSource(found.qasm);
          setSolverResult(runQuantumCircuitSolver(found.id, found.qasm, shots, tileCount));
        }
      } else if (action.type === 'run_stress') {
        void handleRunStressTest();
      } else if (action.type === 'open_qpu_connect') {
        setQpuWizardOpen(true);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shots, tileCount, updateEnvelope],
  );

  const handleProbeWgpu = useCallback(async () => {
    if (!engineRef.current) {
      throw new Error('Hybrid engine unavailable.');
    }
    const diag = await engineRef.current.probeWebGpuAdapter(envelope, tileCount);
    setWgpuDiagnostics(diag);
    setBackend(diag.backend);
    return diag;
  }, [envelope, tileCount]);

  const handleCompleteQpuHandshake = useCallback(
    async (next: {
      providerId: QpuProviderId;
      providerName: string;
      backendId: string;
      modality: ModalityKind;
      transportMode: WgpuTransportMode;
      endpointUrl: string;
      hasToken: boolean;
      qubitCapacity: number;
    }): Promise<QpuConnectionProfile> => {
      const diag = await handleProbeWgpu();
      setModality(next.modality);
      setForceCpu(false);

      const res = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, tileCount);
      setSolverResult(res);
      await executeSingleTick();

      const handshakeTime = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const sealedHash =
        sealedWindows[sealedWindows.length - 1]?.windowHash ??
        latestReport?.traceHash ??
        diag.gpuDigestHex;

      const nodeId = makeId('qpu');
      const newNode: ConnectedQpuNode = {
        id: nodeId,
        ownerId: firebaseUser?.uid ?? 'local_operator',
        operatorName: userProfile?.displayName ?? 'Local Operator',
        providerId: next.providerId,
        providerName: next.providerName,
        backendId: next.backendId,
        modality: next.modality,
        transportMode: next.transportMode,
        endpointUrl: next.endpointUrl,
        qubitCapacity: next.qubitCapacity,
        status: 'synced',
        wgpuVerified: diag.supported,
        measuredGpuUs: diag.probeDispatchUs,
        t1Us: next.modality === 'trapped_ion_32q' ? 1200 : next.modality === 'neutral_atom_64q' ? 420 : 185,
        gateErr2Q: next.modality === 'trapped_ion_32q' ? 0.0021 : 0.0044,
        shotsAllocated: Math.round(shots * 0.14),
        shotsSavedByWgpu: Math.round(shots * 0.86),
        lastWindowHash: sealedHash,
        lastHeartbeatMs: Date.now(),
      };

      setLocalFleetNodes((prev) => [newNode, ...prev]);
      if (activeMesh && firebaseUser) {
        await upsertMeshQpuNode(activeMesh.id, newNode);
      }

      const profile: QpuConnectionProfile = {
        connected: true,
        providerId: next.providerId,
        providerName: next.providerName,
        backendId: next.backendId,
        modality: next.modality,
        transportMode: next.transportMode,
        endpointUrl: next.endpointUrl,
        hasToken: next.hasToken,
        wgpuVerified: diag.supported,
        lastHandshakeAt: handshakeTime,
        lastWindowHash: sealedHash,
        measuredGpuUs: diag.probeDispatchUs,
      };
      setQpuConnection(profile);
      showToast(`Connected ${next.providerName} (${next.backendId}) via wgpu`);
      return profile;
    },
    [
      activeMesh,
      executeSingleTick,
      firebaseUser,
      handleProbeWgpu,
      latestReport?.traceHash,
      qasmSource,
      sealedWindows,
      selectedPresetId,
      shots,
      showToast,
      tileCount,
      userProfile?.displayName,
    ],
  );

  const handleDisconnectQpu = useCallback(() => {
    setLocalFleetNodes([]);
    setActiveMesh(null);
    setMeshNodes([]);
    setQpuConnection((prev) => ({
      ...prev,
      connected: false,
      lastHandshakeAt: null,
    }));
    setActiveTab('chat');
    showToast('Disconnected all QPU bridges');
  }, [showToast]);

  const handleCreateOnlineMesh = useCallback(
    async (name: string) => {
      if (!firebaseUser || !userProfile) return;
      try {
        const meshId = makeId('mesh');
        const joinCode = `WB-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const winHash = latestReport?.traceHash ?? '00000000deadbeef';
        const created = await createQuantumMesh(
          firebaseUser.uid,
          userProfile.displayName,
          meshId,
          name,
          joinCode,
          selectedPresetId,
          envelope.epsQ15,
          envelope.maxDeltaQ15,
          envelope.maxResyncTicks,
          winHash,
        );
        for (const node of localFleetNodes) {
          await upsertMeshQpuNode(created.id, { ...node, ownerId: firebaseUser.uid });
        }
        setActiveMesh(created);
        setOwnedMeshes((prev) => [created, ...prev]);
        showToast(`Live Online Mesh created · Share ID ${created.id} (${created.joinCode})`);
      } catch {
        showToast('Unable to create online Multi-QPU Mesh.');
      }
    },
    [envelope, firebaseUser, latestReport?.traceHash, localFleetNodes, selectedPresetId, showToast, userProfile],
  );

  const handleJoinOnlineMesh = useCallback(
    async (meshId: string, joinCode: string) => {
      if (!firebaseUser || !userProfile) return;
      try {
        const joined = await joinQuantumMesh(
          firebaseUser.uid,
          userProfile.displayName,
          meshId,
          joinCode,
        );
        for (const node of localFleetNodes) {
          await upsertMeshQpuNode(joined.id, { ...node, ownerId: firebaseUser.uid });
        }
        setActiveMesh(joined);
        showToast(`Joined online Multi-QPU Mesh: ${joined.name}`);
      } catch {
        showToast('Unable to join mesh. Verify the Mesh ID and join code.');
      }
    },
    [firebaseUser, localFleetNodes, showToast, userProfile],
  );

  const handleDispatchDistributedRun = useCallback(async () => {
    const synced = fleetNodes.filter((n) => n.status === 'synced');
    if (synced.length === 0) {
      showToast('No healthy synced QPUs available for dispatch');
      return;
    }

    try {
      await executeSingleTick();
      const res = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, tileCount);
      setSolverResult(res);

      const savingsRatio = Math.min(0.96, Math.max(0.5, (latestReport?.savingsPct ?? 88) / 100));
      const totalNeeded = Math.max(16, Math.round(shots * (1 - savingsRatio)));
      const totalSaved = Math.max(0, shots - totalNeeded);
      const totalWeight = synced.reduce((acc, n) => acc + n.qubitCapacity / Math.max(0.001, n.gateErr2Q), 0) || 1;
      const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const winHash = latestReport?.traceHash ?? envelope.envelopeHash;

      const newLogs: QpuDispatchLogEntry[] = [];
      const updatedMap = new Map<string, { sent: number; saved: number }>();

      for (const node of synced) {
        const share = (node.qubitCapacity / Math.max(0.001, node.gateErr2Q)) / totalWeight;
        const nodeSent = Math.max(4, Math.round(totalNeeded * share));
        const nodeSaved = Math.max(0, Math.round(totalSaved * share));
        updatedMap.set(node.id, { sent: nodeSent, saved: nodeSaved });
        newLogs.push({
          id: makeId('disp'),
          timestamp,
          backendId: node.backendId,
          providerName: node.providerName,
          circuitName: selectedPresetId,
          shotsSent: nodeSent,
          shotsSaved: nodeSaved,
          gpuFilterUs: node.measuredGpuUs,
          windowHash: winHash,
          status: 'dispatched',
        });

        if (activeMesh && firebaseUser && node.ownerId === firebaseUser.uid) {
          await updateMeshQpuNodeTelemetry(activeMesh.id, node.id, {
            status: node.status,
            wgpuVerified: node.wgpuVerified,
            measuredGpuUs: node.measuredGpuUs,
            t1Us: node.t1Us,
            gateErr2Q: node.gateErr2Q,
            shotsAllocated: node.shotsAllocated + nodeSent,
            shotsSavedByWgpu: node.shotsSavedByWgpu + nodeSaved,
            lastWindowHash: winHash,
          });
        }
      }

      if (activeMesh && firebaseUser) {
        await syncMeshEnvelope(
          activeMesh.id,
          selectedPresetId,
          envelope.epsQ15,
          envelope.maxDeltaQ15,
          envelope.maxResyncTicks,
          winHash,
        );
      }

      setLocalFleetNodes((prev) =>
        prev.map((n) => {
          const delta = updatedMap.get(n.id);
          return delta
            ? {
                ...n,
                shotsAllocated: n.shotsAllocated + delta.sent,
                shotsSavedByWgpu: n.shotsSavedByWgpu + delta.saved,
                lastWindowHash: winHash,
              }
            : n;
        }),
      );

      setDispatchLogs((prev) => [...newLogs, ...prev].slice(0, 30));
      showToast(`Dispatched ${totalNeeded} shots across ${synced.length} synced QPUs (${totalSaved} cached on wgpu)`);
    } catch {
      showToast('Distributed dispatch failed while syncing mesh telemetry.');
    }
  }, [
    activeMesh,
    envelope,
    executeSingleTick,
    firebaseUser,
    fleetNodes,
    latestReport?.savingsPct,
    latestReport?.traceHash,
    qasmSource,
    selectedPresetId,
    shots,
    showToast,
    tileCount,
  ]);

  const handleToggleNodeDrift = useCallback(
    async (nodeId: string) => {
      const target = fleetNodes.find((n) => n.id === nodeId);
      if (!target) return;
      const nextStatus = target.status === 'synced' ? 'degraded' : 'synced';
      const nextT1 = nextStatus === 'degraded' ? Math.max(35, target.t1Us * 0.45) : 185;
      const nextErr = nextStatus === 'degraded' ? 0.0185 : 0.0042;

      setLocalFleetNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId ? { ...n, status: nextStatus, t1Us: nextT1, gateErr2Q: nextErr } : n,
        ),
      );
      try {
        if (activeMesh && firebaseUser && (target.ownerId === firebaseUser.uid || activeMesh.ownerId === firebaseUser.uid)) {
          await updateMeshQpuNodeTelemetry(activeMesh.id, nodeId, {
            status: nextStatus,
            wgpuVerified: target.wgpuVerified,
            measuredGpuUs: target.measuredGpuUs,
            t1Us: nextT1,
            gateErr2Q: nextErr,
            shotsAllocated: target.shotsAllocated,
            shotsSavedByWgpu: target.shotsSavedByWgpu,
            lastWindowHash: target.lastWindowHash,
          });
        }
        showToast(
          nextStatus === 'degraded'
            ? `${target.backendId} marked drifted — shots rerouted to healthy synced QPUs`
            : `${target.backendId} recalibrated & re-synced`,
        );
      } catch {
        showToast('Unable to update mesh node status.');
      }
    },
    [activeMesh, firebaseUser, fleetNodes, showToast],
  );

  const handleRemoveNode = useCallback(
    async (nodeId: string) => {
      setLocalFleetNodes((prev) => prev.filter((n) => n.id !== nodeId));
      try {
        if (activeMesh && firebaseUser) {
          await removeMeshQpuNode(activeMesh.id, nodeId);
        }
        showToast('Removed QPU node from mesh');
      } catch {
        showToast('Unable to remove QPU node from cloud mesh.');
      }
    },
    [activeMesh, firebaseUser, showToast],
  );

  const telemetryContext = useMemo(() => {
    const syncedCount = fleetNodes.filter((n) => n.status === 'synced').length;
    const totalQ = fleetNodes.reduce((acc, n) => acc + (n.status === 'synced' ? n.qubitCapacity : 0), 0);
    return [
      `Plan: ${userProfile ? TIER_DEFINITIONS[userProfile.tier].name : 'Guest'} | Backend: ${forceCpu ? 'CPU Q15 Fallback' : backend} | Regime: ${regime} | Modality: ${modality}`,
      `QPU Mesh: ${hasConnectedQpu ? `${syncedCount}/${fleetNodes.length} QPUs synced (${totalQ}Q pooled): ${fleetNodes.map((n) => n.backendId).join(', ')}` : 'No QPU connected yet (prompt user to run wgpu step-through)'}`,
      `Envelope: eps_q15=${envelope.epsQ15}, max_delta_q15=${envelope.maxDeltaQ15}, max_resync_ticks=${envelope.maxResyncTicks}, W=${envelope.batchWindowTicks}`,
      latestReport
        ? `Tick ${latestReport.tick}: QPU Savings=${latestReport.savingsPct}%, Divergent=${latestReport.divergentTileIds.length}/${latestReport.totalTiles}, RMSE=${latestReport.rmseQ15} Q15, GPU=${latestReport.gpuLatencyUs}us vs CPU=${latestReport.cpuLatencyUs}us`
        : 'Tick: initializing',
      `Active Circuit (${solverResult.presetId}): ${solverResult.numQubits}Q, ${solverResult.gateCount} gates, depth=${solverResult.depth}, <Z>=${solverResult.expectationZ.toFixed(4)}`,
    ].join('\n');
  }, [userProfile, backend, forceCpu, regime, modality, fleetNodes, hasConnectedQpu, envelope, latestReport, solverResult]);

  const recordJournalEvent = useCallback(
    (kind: DispatchJournalEntry['kind'], summary: string, digest: string): string => {
      const prev = dispatchJournalRef.current;
      const next = createJournalEntry(prev[prev.length - 1] ?? null, kind, summary, digest);
      const updated = [...prev.slice(-31), next];
      dispatchJournalRef.current = updated;
      setDispatchJournal(updated);
      return next.entryHash;
    },
    [],
  );

  const handleLoadQasmToComposer = useCallback(
    (qasm: string, openBloch?: boolean) => {
      const clean = qasm.trim();
      if (!clean) return;
      setQasmSource(clean);
      const res = runQuantumCircuitSolver('custom_chat', clean, shots, tileCount);
      setSolverResult(res);
      setActiveTab('compiler');
      showToast(
        openBloch
          ? `Loaded ${res.numQubits}Q QASM — click Inspect Bloch on any qubit card`
          : `Loaded ${res.numQubits}Q OpenQASM circuit into Composer`,
      );
    },
    [shots, showToast, tileCount],
  );

  const handleSaveResearchReport = useCallback(
    async (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        showToast('Verify your email & sign in to save reports to Firestore.');
        return;
      }
      try {
        await saveResearchReport(firebaseUser.uid, report);
        const list = await loadResearchReports(firebaseUser.uid);
        setSavedReports(list);
        showToast(`Saved "${report.title}" to Cloud Research Library`);
      } catch {
        showToast('Unable to save research report to Firestore.');
      }
    },
    [firebaseUser, showToast],
  );

  const handleDeleteResearchReport = useCallback(
    async (reportId: string) => {
      try {
        await deleteResearchReport(reportId);
        setSavedReports((prev) => prev.filter((r) => r.id !== reportId));
        showToast('Deleted saved research report');
      } catch {
        showToast('Unable to delete research report.');
      }
    },
    [showToast],
  );

  const handleSendChatMessage = async (
    text: string,
    includeTelemetry: boolean,
    thinkingModeOverride?: 'low' | 'medium' | 'high',
  ) => {
    // Enforce Guest & Tier Daily Quota
    if (!firebaseUser || !userProfile) {
      if (guestPromptsUsed >= GUEST_PROMPT_LIMIT) {
        setAuthReason(`You reached the ${GUEST_PROMPT_LIMIT}-message guest preview limit. Sign in or create an account for 15 free prompts/day or upgrade anytime.`);
        setAuthModalMode('signup');
        setAuthModalOpen(true);
        return;
      }
    } else {
      const today = getTodayUtcDate();
      const effectiveUsed = userProfile.usageDate === today ? userProfile.dailyPromptCount : 0;
      const limit = TIER_DEFINITIONS[userProfile.tier].dailyPromptLimit;
      if (effectiveUsed >= limit) {
        showToast(`Daily limit (${limit}) reached on ${TIER_DEFINITIONS[userProfile.tier].name} plan`);
        setPricingOpen(true);
        return;
      }
    }

    const turnBaseCount = chatMessages.length;
    const userMsgId = makeId('msg_u');
    const assistantMsgId = makeId('msg_a');
    const userMsg: LocalChatMessage = { id: userMsgId, role: 'user', content: text };
    const nextMsgs = [...chatMessages, userMsg, { id: assistantMsgId, role: 'assistant' as const, content: '' }];
    setChatMessages(nextMsgs);
    setChatStreaming(true);

    // Ensure Firestore thread exists when signed in and email-verified
    let threadId = activeThreadId;
    if (firebaseUser && firebaseUser.emailVerified && userProfile) {
      try {
        if (!threadId) {
          threadId = makeId('thr');
          setActiveThreadId(threadId);
          await createChatThread(firebaseUser.uid, threadId, text.slice(0, 72), 'gemini-4-hydrogen');
        }
        await appendChatTurnAtomic(
          firebaseUser.uid,
          threadId,
          userMsgId,
          'user',
          text,
          'gemini-4-hydrogen',
          turnBaseCount + 1,
          turnBaseCount === 0 ? text.slice(0, 72) : undefined,
        );
        const updatedUsage = await incrementDailyPromptUsage(
          firebaseUser.uid,
          userProfile.dailyPromptCount,
          userProfile.usageDate,
        );
        setUserProfile((prev) => (prev ? { ...prev, ...updatedUsage } : prev));
      } catch {
        showToast('Chat persistence temporarily unavailable; continuing locally.');
      }
    } else {
      setGuestPromptsUsed((g) => g + 1);
    }

    const controller = new AbortController();
    chatAbortRef.current = controller;
    const tierMode = thinkingModeOverride ?? TIER_DEFINITIONS[userProfile?.tier ?? 'free'].thinkingMode;
    let accumulated = '';

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: [...chatMessages, userMsg].map((m) => ({ role: m.role, content: m.content })),
          telemetryContext: includeTelemetry ? telemetryContext : undefined,
          thinkingMode: tierMode,
        }),
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || `Request failed with status ${response.status}`);
      }
      if (!response.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (dataStr === '[DONE]') continue;

          let parsed: { text?: string; error?: string };
          try {
            parsed = JSON.parse(dataStr) as { text?: string; error?: string };
          } catch {
            continue;
          }
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.text) {
            accumulated += parsed.text;
            setChatMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulated } : m)),
            );
          }
        }
      }

      const finalAction = parseActionDirective(accumulated);
      if (finalAction) {
        applyChatAction(finalAction);
      }

      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: accumulated || 'No response text returned.',
                action: finalAction,
              }
            : m,
        ),
      );

      if (firebaseUser && firebaseUser.emailVerified && threadId && accumulated.trim()) {
        await appendChatTurnAtomic(
          firebaseUser.uid,
          threadId,
          assistantMsgId,
          'assistant',
          accumulated,
          'gemini-4-hydrogen',
          turnBaseCount + 2,
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setChatMessages((prev) =>
          accumulated.trim()
            ? prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: `${accumulated}\n\n[Generation stopped]` } : m,
              )
            : prev.filter((m) => m.id !== assistantMsgId),
        );
        return;
      }
      const errMsg = err instanceof Error ? err.message : 'Unable to reach /api/chat.';
      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId ? { ...m, content: errMsg, error: true } : m,
        ),
      );
    } finally {
      chatAbortRef.current = null;
      setChatStreaming(false);
    }
  };

  const abBenchmark = useMemo(
    () => computeAbBenchmark(latestReport, envelope, regime),
    [latestReport, envelope, regime],
  );

  const commandActions: CommandPaletteAction[] = [
    { id: 'nav-chat', label: 'Go to WorkBench Chat', detail: 'AI Quantum Assistant', run: () => setActiveTab('chat') },
    { id: 'nav-research', label: 'Go to Deep Research', detail: 'Autonomous Web Investigation & Cited Reports', run: () => handleSelectTab('research') },
    { id: 'nav-overview', label: 'Go to Overview', detail: 'System Telemetry, D3 Charts & Heatmaps', run: () => handleSelectTab('overview') },
    { id: 'nav-viewport', label: 'Go to 4D Viewport', detail: 'WGSL 3D Lattice & Branch-Tree', run: () => handleSelectTab('viewport') },
    { id: 'nav-compiler', label: 'Go to Compiler & QPU', detail: 'OpenQASM, Cirq, Bloch Sphere & QEC', run: () => handleSelectTab('compiler') },
    { id: 'nav-neural', label: 'Go to Neural Engine', detail: 'SimSelect, OpenFermion, Qualtran, qsim & TorchLean', run: () => handleSelectTab('neural') },
    { id: 'nav-sweeps', label: 'Go to Sweeps & CLI', detail: 'Prompt, .bin/.json & Codegen', run: () => handleSelectTab('sweeps') },
    { id: 'nav-audit', label: 'Go to Audit & Stress', detail: 'Lean 4, 3-Node Chain & 200k', run: () => handleSelectTab('audit') },
    ...(userProfile
      ? [{ id: 'nav-account', label: 'Account, Systems & Settings', detail: 'Profile, Connected QPUs & Preferences', run: () => handleSelectTab('account') }]
      : []),
    { id: 'connect-qpu', label: 'Link External QPU (WebGPU / wgpu)', detail: 'Optional Cloud QPU or Hardware Bridge', run: () => setQpuWizardOpen(true) },
    { id: 'open-mesh', label: 'Multi-QPU Online Sync Mesh', detail: 'Sync multiple quantum computers online', run: () => setMeshModalOpen(true) },
    { id: 'preset-tight', label: 'Apply Tight Low-Drift Envelope', detail: 'eps=64 delta=2048 resync=16', run: () => handleApplyPreset('tight') },
    { id: 'run-200k', label: 'Run 200k Monte Carlo Stress Test', detail: 'Heavy-Tail Burst Audit', run: () => { handleSelectTab('audit'); void handleRunStressTest(); } },
    { id: 'export-bundle', label: 'Export Complete Audit Bundle', detail: 'JSON + Lean/Rust/WGSL', run: handleExportFullBundle },
    { id: 'open-pricing', label: 'View Monthly Plans', detail: 'Starter, Pro ($29), Quantum Lab ($149)', run: () => setPricingOpen(true) },
  ];

  const isSignedIn = Boolean(userProfile || firebaseUser);

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#F4F5F7]">
      <TopBar
        onSelectTab={handleSelectTab}
        hasConnectedQpu={hasConnectedQpu}
        connectedQpuCount={fleetNodes.filter((n) => n.status === 'synced').length}
        onOpenQpuConnect={() => setQpuWizardOpen(true)}
        onOpenMeshSync={() => setMeshModalOpen(true)}
        userProfile={userProfile}
        authReady={authReady}
        onOpenAuth={(mode) => {
          setAuthReason(null);
          setAuthModalMode(mode);
          setAuthModalOpen(true);
        }}
        onSignOut={() => void handleSignOut()}
        onOpenPricing={() => setPricingOpen(true)}
      />

      <div className="flex flex-1 min-w-0">
        {isSignedIn && (
          <AppSidebar
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            onSignOut={() => void handleSignOut()}
          />
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          {activeTab !== 'chat' && activeTab !== 'research' && activeTab !== 'account' && (
            <WorkspaceToolbar
              backend={backend}
              forceCpu={forceCpu}
              onToggleForceCpu={() => setForceCpu((f) => !f)}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onStepOnce={() => void executeSingleTick()}
              onReset={handleReset}
              envelope={envelope}
              onApplyPreset={handleApplyPreset}
              onChangeBatchWindow={(w) => updateEnvelope({ batchWindowTicks: w })}
              viewMode3D={viewMode3D}
              onToggleViewMode={() => setViewMode3D((v) => !v)}
              latestReport={latestReport}
              onOpenCommandPalette={() => setPaletteOpen(true)}
              fleetNodes={fleetNodes}
              onOpenQpuConnect={() => setQpuWizardOpen(true)}
              onOpenMeshSync={() => setMeshModalOpen(true)}
              onExportBundle={handleExportFullBundle}
            />
          )}

          <main className={`flex-1 min-w-0 ${isSignedIn ? 'pb-14 md:pb-0' : ''}`}>
            {activeTab === 'chat' && (
              <ChatFirstView
                userProfile={userProfile}
                threads={threads}
                activeThreadId={activeThreadId}
                messages={chatMessages}
                workspaces={savedWorkspaces}
                guestPromptsUsed={guestPromptsUsed}
                guestPromptLimit={GUEST_PROMPT_LIMIT}
                telemetryContext={telemetryContext}
                onSelectThread={handleSelectThread}
                onNewThread={() => {
                  setActiveThreadId(null);
                  setChatMessages([]);
                }}
                onDeleteThread={handleDeleteThread}
                onSendMessage={handleSendChatMessage}
                onStopStreaming={() => {
                  chatAbortRef.current?.abort();
                  setChatStreaming(false);
                }}
                streaming={chatStreaming}
                onOpenAuth={(reason) => {
                  setAuthReason(reason ?? null);
                  setAuthModalMode('signin');
                  setAuthModalOpen(true);
                }}
                onOpenPricing={() => setPricingOpen(true)}
                onSaveWorkspace={handleSaveWorkspace}
                onLoadWorkspace={handleLoadWorkspace}
                onNavigateTab={handleSelectTab}
                onLoadQasmToComposer={handleLoadQasmToComposer}
                fleetNodes={fleetNodes}
                activeMesh={activeMesh}
                onOpenQpuConnect={() => setQpuWizardOpen(true)}
                onOpenMeshSync={() => setMeshModalOpen(true)}
                backend={forceCpu ? 'cpu' : backend}
                latestReport={latestReport}
                wgpuDiagnostics={wgpuDiagnostics}
                onOpenCommandPalette={() => setPaletteOpen(true)}
                defaultIncludeTelemetry={userPrefs.defaultIncludeTelemetry}
              />
            )}

            {activeTab === 'research' && (
              <ResearchAssistantView
                onShowToast={showToast}
                userProfile={userProfile}
                savedReports={savedReports}
                onSaveReport={handleSaveResearchReport}
                onDeleteReport={handleDeleteResearchReport}
                onDiscussInChat={(summary) => {
                  setActiveTab('chat');
                  void handleSendChatMessage(summary, true, 'high');
                }}
                onLoadQasmToComposer={(qasm) => handleLoadQasmToComposer(qasm, false)}
              />
            )}

            {activeTab === 'account' && (
              <AccountSettingsView
                firebaseUser={firebaseUser}
                userProfile={userProfile}
                wgpuDiagnostics={wgpuDiagnostics}
                backend={backend}
                forceCpu={forceCpu}
                onToggleForceCpu={() => setForceCpu((f) => !f)}
                onProbeWgpu={handleProbeWgpu}
                fleetNodes={fleetNodes}
                activeMesh={activeMesh}
                ownedMeshes={ownedMeshes}
                savedWorkspaces={savedWorkspaces}
                envelope={envelope}
                onUpdateEnvelope={updateEnvelope}
                onApplyPreset={handleApplyPreset}
                regime={regime}
                onChangeRegime={setRegime}
                modality={modality}
                onChangeModality={setModality}
                tileCount={tileCount}
                onChangeTileCount={handleChangeTileCount}
                prefs={userPrefs}
                onUpdatePrefs={handleUpdatePrefs}
                onResetPrefs={handleResetPrefs}
                onUpdateDisplayName={handleUpdateDisplayName}
                onSendVerification={handleSendVerification}
                onReloadAuthUser={handleReloadAuthUser}
                onSendPasswordReset={handleResetPassword}
                onSignOut={handleSignOut}
                onOpenPricing={() => setPricingOpen(true)}
                onOpenQpuConnect={() => setQpuWizardOpen(true)}
                onOpenMeshSync={() => setMeshModalOpen(true)}
                onSelectMesh={(m) => setActiveMesh(m)}
                onToggleNodeDrift={handleToggleNodeDrift}
                onRemoveNode={handleRemoveNode}
                onSaveWorkspace={handleSaveWorkspace}
                onLoadWorkspace={handleLoadWorkspace}
              />
            )}

        {activeTab === 'overview' && (
          <OverviewView
            tiles={tiles}
            selectedTileId={selectedTileId}
            onSelectTile={setSelectedTileId}
            latestReport={latestReport}
            history={history}
            envelope={envelope}
            solverResult={solverResult}
            abBenchmark={abBenchmark}
            sealedWindows={sealedWindows}
            onNavigate={handleSelectTab}
            onRunQuickCommand={(cmd) => void handleRunQuickCommand(cmd)}
          />
        )}

        {activeTab === 'viewport' && (
          <ViewportView
            tiles={tiles}
            selectedTileId={selectedTileId}
            onSelectTile={setSelectedTileId}
            envelope={envelope}
            onUpdateEnvelope={updateEnvelope}
            regime={regime}
            onChangeRegime={setRegime}
            viewMode3D={viewMode3D}
            latestReport={latestReport}
            history={history}
            tileCount={tileCount}
            onChangeTileCount={handleChangeTileCount}
          />
        )}

        {activeTab === 'compiler' && (
          <CompilerQpuView
            selectedPresetId={selectedPresetId}
            qasmSource={qasmSource}
            shots={shots}
            solverResult={solverResult}
            onSelectPreset={handleSelectPreset}
            onChangeQasm={setQasmSource}
            onChangeShots={setShots}
            onRunSolver={handleRunSolver}
            modality={modality}
            onChangeModality={setModality}
            driftIntensity={driftIntensity}
            onChangeDrift={setDriftIntensity}
            crosstalkActive={crosstalkActive}
            onToggleCrosstalk={() => setCrosstalkActive((c) => !c)}
            abBenchmark={abBenchmark}
            qpuConnection={qpuConnection}
            fleetNodes={fleetNodes}
            envelope={envelope}
            tiles={tiles}
            parityVerified={latestReport?.parityVerified ?? true}
            onOpenQpuConnect={() => setQpuWizardOpen(true)}
            onOpenMeshSync={() => setMeshModalOpen(true)}
            onDispatchDistributedRun={handleDispatchDistributedRun}
            onRecordJournalEvent={recordJournalEvent}
            onNavigateNeural={() => handleSelectTab('neural')}
          />
        )}

        {activeTab === 'neural' && (
          <NeuralEngineView
            qasmSource={qasmSource}
            solverResult={solverResult}
            envelope={envelope}
            tiles={tiles}
            weightsQ15={weightsQ15}
            driftIntensity={driftIntensity}
            crosstalkActive={crosstalkActive}
            modality={modality}
            backendId={qpuConnection.backendId}
            wgpuDiagnostics={wgpuDiagnostics}
            freeWillState={freeWillState}
            onInjectFreeWillAnomaly={handleInjectFreeWillAnomaly}
            onToggleFreeWillAutoAdapt={handleToggleFreeWillAutoAdapt}
            onResetFreeWillHabit={handleResetFreeWillHabit}
            onLoadQasmToComposer={handleLoadQasmToComposer}
            onOpenCompiler={() => handleSelectTab('compiler')}
            onRunStressAudit={() => {
              handleSelectTab('audit');
              void handleRunStressTest();
            }}
          />
        )}

        {activeTab === 'sweeps' && (
          <SweepsCliView
            tiles={tiles}
            envelope={envelope}
            weightsQ15={weightsQ15}
            sealedWindows={sealedWindows}
            onApplyEnvelope={(eps, delta, resync) =>
              updateEnvelope({ epsQ15: eps, maxDeltaQ15: delta, maxResyncTicks: resync })
            }
            onExecuteBatchTicks={handleExecuteBatchTicks}
            onLoadTraceTiles={handleLoadTraceTiles}
          />
        )}

        {activeTab === 'audit' && (
          <AuditStressView
            envelope={envelope}
            tiles={tiles}
            dispatchJournal={dispatchJournal}
            onRecordJournalEvent={recordJournalEvent}
            sealedWindows={sealedWindows}
            federatedNodes={federatedNodes}
            onInjectTamper={handleInjectTamper}
            onInjectByzantine={handleInjectByzantine}
            onRecoverChain={handleRecoverChain}
            weightsQ15={weightsQ15}
            distillationGen={distillationGen}
            stressResult={stressResult}
            stressRunning={stressRunning}
            stressProgress={stressProgress}
            onRunStressTest={() => handleRunStressTest()}
            onAutoDistill={handleAutoDistill}
            hasFailureSamples={hasFailureSamples}
          />
        )}
          </main>

          {activeTab !== 'chat' && (
            <footer className="border-t border-white/[0.08] bg-[#14161B]/88 backdrop-blur-sm">
              <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-8 text-xs text-[#8C919F]">
                <div className="flex items-center gap-2.5">
                  <WorkBenchWordmark size={18} textSizeClass="text-xs" />
                  <span aria-hidden="true">·</span>
                  <span>Deterministic Q15 Neuro-Quantum Control &amp; Formal Audit</span>
                </div>
                <div className="flex items-center gap-5">
                  <button type="button" onClick={() => setActiveTab('chat')} className="hover:text-white">
                    Chat
                  </button>
                  <button type="button" onClick={() => handleSelectTab('research')} className="hover:text-white">
                    Research
                  </button>
                  <button type="button" onClick={() => handleSelectTab('overview')} className="hover:text-white">
                    Overview
                  </button>
                  <button type="button" onClick={() => handleSelectTab('viewport')} className="hover:text-white">
                    Viewport
                  </button>
                  <button type="button" onClick={() => handleSelectTab('compiler')} className="hover:text-white">
                    Compiler &amp; QPU
                  </button>
                  <button type="button" onClick={() => handleSelectTab('neural')} className="hover:text-white">
                    Neural Engine
                  </button>
                  <button type="button" onClick={() => setMeshModalOpen(true)} className="hover:text-white">
                    Online Mesh
                  </button>
                  <button type="button" onClick={() => setPricingOpen(true)} className="hover:text-white">
                    Monthly Plans
                  </button>
                </div>
              </div>
            </footer>
          )}
        </div>
      </div>

      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 rounded-md border border-white/[0.14] bg-[#0D0D10] px-4 py-2.5 font-mono text-xs text-white shadow-xl">
          {toastMsg}
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={closePalette}
        actions={commandActions}
      />

      <AuthModal
        open={authModalOpen}
        mode={authModalMode}
        onClose={closeAuthModal}
        onGoogleAuth={handleGoogleAuth}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onResetPassword={handleResetPassword}
        reasonText={authReason}
      />

      <PricingModal
        open={pricingOpen}
        onClose={closePricingModal}
        currentTier={userProfile?.tier ?? 'free'}
        currentCycle={userProfile?.billingCycle ?? 'monthly'}
        isSignedIn={Boolean(userProfile)}
        onRequireAuth={() => {
          setAuthReason('Sign in or create an account to activate or manage your WorkBench monthly tier.');
          setAuthModalMode('signin');
          setAuthModalOpen(true);
        }}
        onSelectPlan={handleSelectPlan}
      />

      <QpuConnectWizardModal
        open={qpuWizardOpen}
        onClose={closeQpuWizard}
        diagnostics={wgpuDiagnostics}
        onProbeWgpu={handleProbeWgpu}
        envelope={envelope}
        onUpdateEnvelope={updateEnvelope}
        tileCount={tileCount}
        solverResult={solverResult}
        modality={modality}
        onChangeModality={setModality}
        connection={qpuConnection}
        connectedCount={fleetNodes.length}
        onCompleteHandshake={handleCompleteQpuHandshake}
        onDisconnect={handleDisconnectQpu}
      />

      <MultiQpuMeshModal
        open={meshModalOpen}
        onClose={closeMeshModal}
        userProfile={userProfile}
        activeMesh={activeMesh}
        ownedMeshes={ownedMeshes}
        fleetNodes={fleetNodes}
        dispatchLogs={dispatchLogs}
        envelope={envelope}
        solverResult={solverResult}
        onOpenQpuWizard={() => setQpuWizardOpen(true)}
        onOpenAuth={(reason) => {
          setAuthReason(reason);
          setAuthModalMode('signin');
          setAuthModalOpen(true);
        }}
        onCreateOnlineMesh={handleCreateOnlineMesh}
        onJoinOnlineMesh={handleJoinOnlineMesh}
        onSelectOwnedMesh={(m) => setActiveMesh(m)}
        onDispatchDistributedRun={handleDispatchDistributedRun}
        onToggleNodeDrift={handleToggleNodeDrift}
        onRemoveNode={handleRemoveNode}
      />
    </div>
  );
}
