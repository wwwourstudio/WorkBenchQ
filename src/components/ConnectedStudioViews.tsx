import React, { Suspense, lazy, useCallback, useEffect } from 'react';
import {
  ChatKnowledgeAttachment,
  CliRunSpec,
  ConnectedQpuNode,
  JepaMeshRecommendation,
  KnowledgeStudioStage,
  ModalityKind,
  NavTab,
  PaygTokenPack,
  QpuCatalogSystem,
  QpuConnectionProfile,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  TokenActionKey,
  TokenPurchaseSettlementReceipt,
  UserProfileDoc,
  UserWorkspacePrefs,
  WgpuTransportMode,
  WikiPaperDoc,
} from '../types/workbench';
import type { User } from 'firebase/auth';
import { shallowEqualObject, simulationStore, useSimSelector } from '../store/simulationStore';
import { TopBar } from './TopBar';
import { WorkspaceToolbar } from './WorkspaceToolbar';
import { AccountSettingsView } from './AccountSettingsView';
import type { LocalChatMessage } from './ChatFirstView';
import type {
  ArchitectureSolution,
  BackwardsTargetSpec,
} from '../engine/megascaleArchitectEngine';

async function retryImport<T>(loader: () => Promise<T>): Promise<T> {
  const delays = [300, 700, 1200, 1800, 2500];
  for (let i = 0; i <= delays.length; i += 1) {
    try {
      return await loader();
    } catch (err) {
      if (i === delays.length) throw err;
      await new Promise((resolve) => globalThis.setTimeout(resolve, delays[i]));
    }
  }
  return loader();
}

const KnowledgeStudioView = lazy(() =>
  retryImport(() =>
    import('./KnowledgeStudioView').then((m) => ({ default: m.KnowledgeStudioView })),
  ),
);
const LeanWikiView = lazy(() =>
  retryImport(() => import('./LeanWikiView').then((m) => ({ default: m.LeanWikiView }))),
);
const ViewportView = lazy(() =>
  retryImport(() => import('./ViewportView').then((m) => ({ default: m.ViewportView }))),
);
const CompilerQpuView = lazy(() =>
  retryImport(() => import('./CompilerQpuView').then((m) => ({ default: m.CompilerQpuView }))),
);
const NeuralEngineView = lazy(() =>
  retryImport(() => import('./NeuralEngineView').then((m) => ({ default: m.NeuralEngineView }))),
);
const MeshSupercomputerView = lazy(() =>
  retryImport(() =>
    import('./MeshSupercomputerView').then((m) => ({ default: m.MeshSupercomputerView })),
  ),
);
const QuantumHardwareView = lazy(() =>
  retryImport(() =>
    import('./QuantumHardwareView').then((m) => ({ default: m.QuantumHardwareView })),
  ),
);
const AuditStressView = lazy(() =>
  retryImport(() => import('./AuditStressView').then((m) => ({ default: m.AuditStressView }))),
);
const ResearchAssistantView = lazy(() =>
  retryImport(() =>
    import('./ResearchAssistantView').then((m) => ({ default: m.ResearchAssistantView })),
  ),
);
const QpuConnectWizardModal = lazy(() =>
  retryImport(() =>
    import('./QpuConnectWizardModal').then((m) => ({ default: m.QpuConnectWizardModal })),
  ),
);
const MultiQpuMeshModal = lazy(() =>
  retryImport(() =>
    import('./MultiQpuMeshModal').then((m) => ({ default: m.MultiQpuMeshModal })),
  ),
);

export const StudioViewSkeleton: React.FC = () => (
  <div className="mx-auto max-w-[1440px] space-y-5 px-4 py-4 sm:px-6 sm:py-5">
    <div className="h-24 animate-pulse rounded-xl border border-white/[0.08] bg-[#181A21]/85" />
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="h-72 animate-pulse rounded-xl border border-white/[0.08] bg-[#181A21]/85 lg:col-span-5" />
      <div className="h-72 animate-pulse rounded-xl border border-white/[0.08] bg-[#181A21]/85 lg:col-span-7" />
    </div>
  </div>
);

export const KnowledgeStudioSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Loading Knowledge Studio"
    className="flex h-full min-h-0 flex-1 w-full min-w-0 flex-col overflow-hidden bg-[#0D0F14]"
  >
    {/* Top Unified Stage Header Skeleton */}
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#13151B] px-3 py-2 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <div className="h-9 w-9 sm:w-20 animate-pulse rounded-lg border border-white/[0.08] bg-[#181B24] lg:hidden" />
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5">
          <div className="h-8 w-16 sm:w-28 animate-pulse rounded-md bg-[#FF5516]/25" />
          <div className="h-8 w-12 sm:w-24 animate-pulse rounded-md bg-[#181B24]" />
          <div className="h-8 w-12 sm:w-24 animate-pulse rounded-md bg-[#181B24]" />
          <div className="h-8 w-12 sm:w-24 animate-pulse rounded-md bg-[#181B24]" />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="hidden lg:block h-4 w-44 animate-pulse rounded bg-white/[0.06]" />
        <div className="h-9 w-9 sm:w-20 animate-pulse rounded-lg border border-white/[0.08] bg-[#181B24]" />
      </div>
    </div>

    {/* 3-Pane Workspace Body Skeleton */}
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {/* Left Library Rail Skeleton (iPad Landscape lg+ & Desktop) */}
      <aside className="hidden lg:flex w-[252px] xl:w-[272px] 2xl:w-[292px] shrink-0 flex-col border-r border-white/[0.08] bg-[#13151B]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-3">
          <div className="space-y-1.5">
            <div className="h-3.5 w-28 animate-pulse rounded bg-white/[0.09]" />
            <div className="h-2.5 w-24 animate-pulse rounded bg-white/[0.05]" />
          </div>
          <div className="h-8 w-14 animate-pulse rounded-lg bg-[#FF5516]/25" />
        </div>
        <div className="space-y-2 border-b border-white/[0.08] px-3 py-2.5">
          <div className="h-8 w-full animate-pulse rounded-lg border border-white/[0.08] bg-[#0D0F14]" />
          <div className="h-7 w-full animate-pulse rounded-lg border border-white/[0.08] bg-[#0D0F14]" />
          <div className="flex gap-1.5">
            <div className="h-7 flex-1 animate-pulse rounded-md bg-[#0D0F14]" />
            <div className="h-7 w-24 animate-pulse rounded-md bg-[#0D0F14]" />
          </div>
        </div>
        <div className="flex-1 space-y-2 p-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="space-y-2 rounded-lg border border-white/[0.06] bg-[#161922]/80 px-2.5 py-2.5"
            >
              <div className="h-3.5 w-11/12 animate-pulse rounded bg-white/[0.08]" />
              <div className="h-2.5 w-2/3 animate-pulse rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>
      </aside>

      {/* Center Stage Canvas Skeleton */}
      <div className="min-w-0 flex-1 overflow-hidden px-3.5 py-4 sm:px-5 lg:px-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <div className="rounded-xl border border-white/[0.08] bg-[#151821] p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2 flex-1">
                <div className="h-5 w-56 sm:w-72 animate-pulse rounded bg-white/[0.09]" />
                <div className="h-3.5 w-full max-w-md animate-pulse rounded bg-white/[0.05]" />
              </div>
              <div className="h-8 w-20 shrink-0 animate-pulse rounded-lg border border-white/[0.08] bg-[#0F1117]" />
            </div>

            <div className="rounded-xl border border-white/[0.09] bg-[#0D0F14] p-3 space-y-3">
              <div className="h-16 w-full animate-pulse rounded bg-white/[0.04]" />
              <div className="flex items-center justify-between border-t border-white/[0.07] pt-2.5">
                <div className="h-3 w-36 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-9 w-36 animate-pulse rounded-lg bg-[#FF5516]/25" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-lg border border-white/[0.07] bg-[#101218] p-3"
                >
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.08]" />
                  <div className="h-3 w-5/6 animate-pulse rounded bg-white/[0.05]" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Copilot & Inspector Dock Skeleton (Desktop xl+) */}
      <aside className="hidden xl:flex w-[320px] 2xl:w-[356px] shrink-0 flex-col border-l border-white/[0.08] bg-[#13151B]">
        <div className="flex items-center gap-2 border-b border-white/[0.08] px-3 py-2.5">
          <div className="h-8 flex-1 animate-pulse rounded-lg border border-white/[0.08] bg-[#0D0F14]" />
          <div className="h-8 w-8 shrink-0 animate-pulse rounded-lg border border-white/[0.08] bg-[#181B24]" />
        </div>
        <div className="border-b border-white/[0.07] bg-[#161922] px-3 py-2.5 space-y-2">
          <div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.07]" />
          <div className="h-7 w-full animate-pulse rounded-lg bg-[#0D0F14]" />
        </div>
        <div className="flex-1 space-y-3 p-3">
          <div className="h-16 w-11/12 animate-pulse rounded-lg border border-white/[0.07] bg-[#181B24]" />
          <div className="ml-6 h-12 animate-pulse rounded-lg border border-[#FF5516]/20 bg-[#FF5516]/10" />
          <div className="h-24 w-11/12 animate-pulse rounded-lg border border-white/[0.07] bg-[#181B24]" />
        </div>
        <div className="border-t border-white/[0.08] bg-[#111319] p-2.5">
          <div className="h-16 w-full animate-pulse rounded-lg border border-white/[0.09] bg-[#181B24]" />
        </div>
      </aside>
    </div>
  </div>
);

export const ConnectedTopBar: React.FC<{
  onSelectTab: (tab: NavTab) => void;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  userProfile: UserProfileDoc | null;
  authReady: boolean;
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onSignOut: () => void;
  onOpenPricing: () => void;
}> = ({
  onSelectTab,
  activeMesh,
  meshNodes,
  onOpenQpuConnect,
  onOpenMeshSync,
  userProfile,
  authReady,
  onOpenAuth,
  onSignOut,
  onOpenPricing,
}) => {
  const localFleetNodes = useSimSelector((s) => s.localFleetNodes);
  const fleetNodes = activeMesh ? meshNodes : localFleetNodes;
  const connectedQpuCount = fleetNodes.filter((n) => n.status === 'synced').length;

  return (
    <TopBar
      onSelectTab={onSelectTab}
      hasConnectedQpu={fleetNodes.length > 0}
      connectedQpuCount={connectedQpuCount}
      onOpenQpuConnect={onOpenQpuConnect}
      onOpenMeshSync={onOpenMeshSync}
      userProfile={userProfile}
      authReady={authReady}
      onOpenAuth={onOpenAuth}
      onSignOut={onSignOut}
      onOpenPricing={onOpenPricing}
    />
  );
};

export const ConnectedWorkspaceToolbar: React.FC<{
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  viewMode3D: boolean;
  onToggleViewMode: () => void;
  onOpenCommandPalette: () => void;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  userProfile: UserProfileDoc | null;
}> = ({
  activeMesh,
  meshNodes,
  viewMode3D,
  onToggleViewMode,
  onOpenCommandPalette,
  onOpenQpuConnect,
  onOpenMeshSync,
  userProfile,
}) => {
  const slice = useSimSelector(
    (s) => ({
      backend: s.backend,
      forceCpu: s.forceCpu,
      isPlaying: s.isPlaying,
      envelope: s.envelope,
      latestReport: s.latestReport,
      localFleetNodes: s.localFleetNodes,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <WorkspaceToolbar
      backend={slice.backend}
      forceCpu={slice.forceCpu}
      onToggleForceCpu={simulationStore.toggleForceCpu}
      isPlaying={slice.isPlaying}
      onTogglePlay={simulationStore.togglePlay}
      onStepOnce={() => void simulationStore.executeSingleTick()}
      onReset={simulationStore.resetStream}
      envelope={slice.envelope}
      onApplyPreset={simulationStore.applyPreset}
      onChangeBatchWindow={(w) => simulationStore.updateEnvelope({ batchWindowTicks: w })}
      viewMode3D={viewMode3D}
      onToggleViewMode={onToggleViewMode}
      latestReport={slice.latestReport}
      onOpenCommandPalette={onOpenCommandPalette}
      fleetNodes={fleetNodes}
      onOpenQpuConnect={onOpenQpuConnect}
      onOpenMeshSync={onOpenMeshSync}
      onExportBundle={() => simulationStore.exportFullBundle(userProfile)}
    />
  );
};

export const ConnectedKnowledgeStudioTab: React.FC<{
  userProfile: UserProfileDoc | null;
  onNavigate: (tab: NavTab) => void;
  wikiPapers: WikiPaperDoc[];
  savedReports: SavedResearchReport[];
  stage: KnowledgeStudioStage;
  onChangeStage: (stage: KnowledgeStudioStage) => void;
  selectedPaperId: string;
  onSelectPaperId: (paperId: string) => void;
  onPublishWikiPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdateWikiPaper: (paper: WikiPaperDoc) => void;
  onDeleteWikiPaper: (paperId: string) => Promise<void>;
  onSaveReport: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
  cloudSynced: boolean;
  onShowToast: (msg: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
  chatMessages: LocalChatMessage[];
  chatStreaming: boolean;
  onSendGroundedChat: (prompt: string, attachments: ChatKnowledgeAttachment[]) => Promise<void>;
  onStopChatStreaming: () => void;
  onOpenChatWithAttachment: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
}> = ({
  userProfile,
  onNavigate,
  wikiPapers,
  savedReports,
  stage,
  onChangeStage,
  selectedPaperId,
  onSelectPaperId,
  onPublishWikiPaper,
  onUpdateWikiPaper,
  onDeleteWikiPaper,
  onSaveReport,
  onDeleteReport,
  cloudSynced,
  onShowToast,
  onBillTokenAction,
  chatMessages,
  chatStreaming,
  onSendGroundedChat,
  onStopChatStreaming,
  onOpenChatWithAttachment,
}) => {
  const slice = useSimSelector(
    (s) => ({
      envelope: s.envelope,
      jepaState: s.jepaState,
      agentJepaFabric: s.agentJepaFabric,
      latestReport: s.latestReport,
    }),
    shallowEqualObject,
  );

  return (
    <Suspense fallback={<KnowledgeStudioSkeleton />}>
      <KnowledgeStudioView
        papers={wikiPapers}
        savedReports={savedReports}
        stage={stage}
        onChangeStage={onChangeStage}
        selectedPaperId={selectedPaperId}
        onSelectPaperId={onSelectPaperId}
        onPublishPaper={onPublishWikiPaper}
        onUpdatePaper={onUpdateWikiPaper}
        onDeletePaper={onDeleteWikiPaper}
        onSaveReport={onSaveReport}
        onDeleteReport={onDeleteReport}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        envelope={slice.envelope}
        jepaState={slice.jepaState}
        fabric={slice.agentJepaFabric}
        latestReport={slice.latestReport}
        userProfile={userProfile}
        cloudSynced={cloudSynced}
        onNavigate={onNavigate}
        onShowToast={onShowToast}
        onBillTokenAction={onBillTokenAction}
        onLoadQasmToComposer={(qasm) => simulationStore.loadQasmToComposer(qasm, false)}
        chatMessages={chatMessages}
        chatStreaming={chatStreaming}
        onSendGroundedChat={onSendGroundedChat}
        onStopChatStreaming={onStopChatStreaming}
        onOpenChatWithAttachment={onOpenChatWithAttachment}
      />
    </Suspense>
  );
};

export const ConnectedOverviewTab: React.FC<{
  userProfile: UserProfileDoc | null;
  onNavigate: (tab: NavTab) => void;
  wikiPapers: WikiPaperDoc[];
  onPublishWikiPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdateWikiPaper: (paper: WikiPaperDoc) => void;
  onDeleteWikiPaper: (paperId: string) => Promise<void>;
  cloudSynced: boolean;
}> = ({
  userProfile,
  onNavigate,
  wikiPapers,
  onPublishWikiPaper,
  onUpdateWikiPaper,
  onDeleteWikiPaper,
  cloudSynced,
}) => {
  const slice = useSimSelector(
    (s) => ({
      envelope: s.envelope,
      jepaState: s.jepaState,
      agentJepaFabric: s.agentJepaFabric,
      latestReport: s.latestReport,
    }),
    shallowEqualObject,
  );

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <LeanWikiView
        papers={wikiPapers}
        onPublishPaper={onPublishWikiPaper}
        onUpdatePaper={onUpdateWikiPaper}
        onDeletePaper={onDeleteWikiPaper}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        envelope={slice.envelope}
        jepaState={slice.jepaState}
        fabric={slice.agentJepaFabric}
        latestReport={slice.latestReport}
        userProfile={userProfile}
        cloudSynced={cloudSynced}
        onNavigate={onNavigate}
      />
    </Suspense>
  );
};

export const ConnectedViewportTab: React.FC<{
  userProfile: UserProfileDoc | null;
  viewMode3D: boolean;
  onToggleViewMode3D: () => void;
}> = ({ userProfile, viewMode3D, onToggleViewMode3D }) => {
  const slice = useSimSelector(
    (s) => ({
      tiles: s.tiles,
      selectedTileId: s.selectedTileId,
      envelope: s.envelope,
      regime: s.regime,
      latestReport: s.latestReport,
      history: s.history,
      tileCount: s.tileCount,
      crosstalkActive: s.crosstalkActive,
      driftIntensity: s.driftIntensity,
      circuitDepth: s.solverResult.depth,
      gateCount: s.solverResult.gateCount,
      isPlaying: s.isPlaying,
      backend: s.backend,
      forceCpu: s.forceCpu,
      modality: s.modality,
      wgpuDiagnostics: s.wgpuDiagnostics,
    }),
    shallowEqualObject,
  );

  const wgpuAdapterName = slice.wgpuDiagnostics
    ? [slice.wgpuDiagnostics.vendor, slice.wgpuDiagnostics.device]
        .filter((v) => v && v !== 'unknown')
        .join(' ') || slice.wgpuDiagnostics.description || null
    : null;

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <ViewportView
        tiles={slice.tiles}
        selectedTileId={slice.selectedTileId}
        onSelectTile={simulationStore.setSelectedTileId}
        envelope={slice.envelope}
        onUpdateEnvelope={simulationStore.updateEnvelope}
        onApplyPreset={simulationStore.applyPreset}
        regime={slice.regime}
        onChangeRegime={simulationStore.setRegime}
        viewMode3D={viewMode3D}
        onToggleViewMode3D={onToggleViewMode3D}
        latestReport={slice.latestReport}
        history={slice.history}
        tileCount={slice.tileCount}
        onChangeTileCount={(count) => simulationStore.changeTileCount(count, userProfile)}
        crosstalkActive={slice.crosstalkActive}
        onToggleCrosstalk={simulationStore.toggleCrosstalk}
        driftIntensity={slice.driftIntensity}
        onChangeDriftIntensity={simulationStore.setDriftIntensity}
        circuitDepth={slice.circuitDepth}
        gateCount={slice.gateCount}
        isPlaying={slice.isPlaying}
        onTogglePlay={simulationStore.togglePlay}
        onStepOnce={simulationStore.stepOnce}
        onResetStream={simulationStore.resetStream}
        tick={slice.latestReport?.tick ?? 0}
        backend={slice.backend}
        forceCpu={slice.forceCpu}
        onToggleForceCpu={simulationStore.toggleForceCpu}
        modality={slice.modality}
        onChangeModality={simulationStore.setModality}
        onInjectAnomaly={simulationStore.injectFreeWillAnomaly}
        wgpuAdapterName={wgpuAdapterName}
      />
    </Suspense>
  );
};

export const ConnectedCompilerTab: React.FC<{
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onOpenMeshSync: () => void;
  onDispatchDistributedRun: () => Promise<void>;
  onNavigateNeural: () => void;
}> = ({
  activeMesh,
  meshNodes,
  onOpenMeshSync,
  onDispatchDistributedRun,
  onNavigateNeural,
}) => {
  const slice = useSimSelector(
    (s) => ({
      selectedPresetId: s.selectedPresetId,
      qasmSource: s.qasmSource,
      shots: s.shots,
      solverResult: s.solverResult,
      modality: s.modality,
      driftIntensity: s.driftIntensity,
      crosstalkActive: s.crosstalkActive,
      qirNoiseGateEnabled: s.qirNoiseGateEnabled,
      qirJitterThresholdRad: s.qirJitterThresholdRad,
      qirMitigationMode: s.qirMitigationMode,
      qirLoopUnrollMode: s.qirLoopUnrollMode,
      qirInlineMode: s.qirInlineMode,
      abBenchmark: s.abBenchmark,
      qpuConnection: s.qpuConnection,
      localFleetNodes: s.localFleetNodes,
      qpuJobs: s.qpuJobs,
      selectedCatalogIds: s.selectedCatalogIds,
      envelope: s.envelope,
      tiles: s.tiles,
      weightsQ15: s.weightsQ15,
      wgpuDiagnostics: s.wgpuDiagnostics,
      parityVerified: s.latestReport?.parityVerified ?? true,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <CompilerQpuView
        selectedPresetId={slice.selectedPresetId}
        qasmSource={slice.qasmSource}
        shots={slice.shots}
        solverResult={slice.solverResult}
        onSelectPreset={simulationStore.selectPreset}
        onChangeQasm={simulationStore.setQasmSource}
        onChangeShots={simulationStore.setShots}
        onRunSolver={simulationStore.runSolver}
        modality={slice.modality}
        driftIntensity={slice.driftIntensity}
        crosstalkActive={slice.crosstalkActive}
        qirNoiseGateEnabled={slice.qirNoiseGateEnabled}
        onToggleQirNoiseGate={simulationStore.setQirNoiseGateEnabled}
        qirJitterThresholdRad={slice.qirJitterThresholdRad}
        onChangeQirJitterThreshold={simulationStore.setQirJitterThresholdRad}
        qirMitigationMode={slice.qirMitigationMode}
        onChangeQirMitigationMode={simulationStore.setQirMitigationMode}
        qirLoopUnrollMode={slice.qirLoopUnrollMode}
        onChangeQirLoopUnrollMode={simulationStore.setQirLoopUnrollMode}
        qirInlineMode={slice.qirInlineMode}
        onChangeQirInlineMode={simulationStore.setQirInlineMode}
        abBenchmark={slice.abBenchmark}
        qpuConnection={slice.qpuConnection}
        fleetNodes={fleetNodes}
        qpuJobs={slice.qpuJobs}
        onUpdateQpuJobs={simulationStore.setQpuJobs}
        onSelectActiveQpuNode={simulationStore.setActiveQpuTarget}
        onRefreshServerQpuState={simulationStore.refreshQpuServerState}
        selectedCatalogIds={slice.selectedCatalogIds}
        envelope={slice.envelope}
        tiles={slice.tiles}
        weightsQ15={slice.weightsQ15}
        wgpuDiagnostics={slice.wgpuDiagnostics}
        parityVerified={slice.parityVerified}
        onOpenMeshSync={onOpenMeshSync}
        onDispatchDistributedRun={onDispatchDistributedRun}
        onRecordJournalEvent={simulationStore.recordJournalEvent}
        onExportQir={simulationStore.exportQirArtifacts}
        onNavigateNeural={onNavigateNeural}
      />
    </Suspense>
  );
};

export const ConnectedNeuralTab: React.FC<{
  activeMesh?: QuantumMeshDoc | null;
  meshNodes?: ConnectedQpuNode[];
  onOpenCompiler: () => void;
  onRunStressAudit: () => void;
}> = ({ activeMesh, meshNodes = [], onOpenCompiler, onRunStressAudit }) => {
  const slice = useSimSelector(
    (s) => ({
      qasmSource: s.qasmSource,
      solverResult: s.solverResult,
      envelope: s.envelope,
      tiles: s.tiles,
      weightsQ15: s.weightsQ15,
      sealedWindows: s.sealedWindows,
      localFleetNodes: s.localFleetNodes,
      driftIntensity: s.driftIntensity,
      crosstalkActive: s.crosstalkActive,
      modality: s.modality,
      backendId: s.qpuConnection.backendId,
      wgpuDiagnostics: s.wgpuDiagnostics,
      freeWillState: s.freeWillState,
      jepaConfig: s.jepaConfig,
      jepaState: s.jepaState,
      agentJepaFabric: s.agentJepaFabric,
      openAiMathCorpus: s.openAiMathCorpus,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <NeuralEngineView
        qasmSource={slice.qasmSource}
        solverResult={slice.solverResult}
        envelope={slice.envelope}
        tiles={slice.tiles}
        weightsQ15={slice.weightsQ15}
        sealedWindows={slice.sealedWindows}
        fleetNodes={fleetNodes}
        driftIntensity={slice.driftIntensity}
        crosstalkActive={slice.crosstalkActive}
        modality={slice.modality}
        backendId={slice.backendId}
        wgpuDiagnostics={slice.wgpuDiagnostics}
        freeWillState={slice.freeWillState}
        jepaConfig={slice.jepaConfig}
        jepaState={slice.jepaState}
        agentJepaFabric={slice.agentJepaFabric}
        openAiMathCorpus={slice.openAiMathCorpus}
        onUpdateJepaConfig={simulationStore.updateJepaConfig}
        onStepJepaRollout={simulationStore.stepJepaRollout}
        onInjectJepaPerturbation={simulationStore.injectJepaLatentPerturbation}
        onResetJepaEncoders={simulationStore.resetJepaEncoders}
        onInjectFreeWillAnomaly={simulationStore.injectFreeWillAnomaly}
        onToggleFreeWillAutoAdapt={simulationStore.toggleFreeWillAutoAdapt}
        onResetFreeWillHabit={simulationStore.resetFreeWillHabit}
        onRunAgentJepaFlywheel={simulationStore.runAgentJepaFlywheel}
        onSelectUniversalDomain={simulationStore.selectUniversalDomain}
        onImportCustomTrajectory={simulationStore.importCustomTrajectory}
        onDispatchJepaShardWindow={simulationStore.dispatchJepaShardWindow}
        onVerifyFabricReceiptReplay={simulationStore.verifyFabricReceiptReplay}
        onResetAgentJepaGenesis={simulationStore.resetAgentJepaGenesis}
        onApplyAgentProposedEnvelope={simulationStore.applyAgentProposedEnvelope}
        onIngestOpenAiMath={simulationStore.ingestOpenAiMathIntoJepa}
        onLoadQasmToComposer={simulationStore.loadQasmToComposer}
        onOpenCompiler={onOpenCompiler}
        onRunStressAudit={onRunStressAudit}
      />
    </Suspense>
  );
};

export const ConnectedMeshTab: React.FC<{
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  cloudMeshOps: QuantumMeshOpDoc[];
  onOpenQpuWizard: () => void;
  onOpenMeshSync: () => void;
  onOpenCompiler: () => void;
  onDeployFtqcToMesh?: (solution: ArchitectureSolution, spec: BackwardsTargetSpec) => Promise<void>;
  onPublishWikiPaper?: (paper: WikiPaperDoc) => Promise<void>;
  onOpenPublishedWikiPaper?: (paperId: string) => void;
  onLoadQasmToCompiler?: (qasm: string) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast?: (msg: string) => void;
}> = ({
  userProfile,
  activeMesh,
  meshNodes,
  cloudMeshOps,
  onOpenQpuWizard,
  onOpenMeshSync,
  onOpenCompiler,
  onDeployFtqcToMesh,
  onPublishWikiPaper,
  onOpenPublishedWikiPaper,
  onLoadQasmToCompiler,
  onDiscussInChat,
  onShowToast,
}) => {
  const slice = useSimSelector(
    (s) => ({
      localFleetNodes: s.localFleetNodes,
      localMeshOps: s.localMeshOps,
      superQpuState: s.superQpuState,
      envelope: s.envelope,
      solverResult: s.solverResult,
      meshStressResult: s.meshStressResult,
      meshStressRunning: s.meshStressRunning,
      meshStressProgress: s.meshStressProgress,
    }),
    shallowEqualObject,
  );
  useEffect(() => {
    simulationStore.prewarmMeshWebGpu();
  }, []);

  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;
  const ops = activeMesh && cloudMeshOps.length > 0 ? cloudMeshOps : slice.localMeshOps;
  const ctx = {
    activeMesh,
    uid: userProfile?.uid,
    displayName: userProfile?.displayName,
  };

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <MeshSupercomputerView
        userProfile={userProfile}
        activeMesh={activeMesh}
        fleetNodes={fleetNodes}
        meshOps={ops}
        superState={slice.superQpuState}
        envelope={slice.envelope}
        solverResult={slice.solverResult}
        onChangeBitFlipMode={simulationStore.setMeshBitFlipMode}
        onChangePauliBasis={simulationStore.setMeshPauliBasis}
        onChangeDecoderMode={simulationStore.setMeshDecoderMode}
        onStepDecodeNow={(nodeId) => simulationStore.stepDecodePatchNow(nodeId, fleetNodes)}
        onSelectNode={simulationStore.selectMeshNode}
        onSyncAllOnline={() => simulationStore.syncAllOnlineSuperQpu(fleetNodes, ctx)}
        onTriggerBitFlip={(nodeId, flipOpts) =>
          simulationStore.triggerMeshBitFlip(fleetNodes, nodeId, ctx, flipOpts)
        }
        onFlipAllLogicalX={() => simulationStore.flipAllLogicalXSuperQpu(fleetNodes, ctx)}
        onOpenQpuWizard={onOpenQpuWizard}
        onOpenMeshSync={onOpenMeshSync}
        onOpenCompiler={onOpenCompiler}
        stressResult={slice.meshStressResult}
        stressRunning={slice.meshStressRunning}
        stressProgress={slice.meshStressProgress}
        onRunDecoderStress={simulationStore.runMeshDecoderStress}
        onRewarmShaderCache={simulationStore.rewarmMeshWebGpu}
        onDeployFtqcToMesh={onDeployFtqcToMesh}
        onPublishWikiPaper={onPublishWikiPaper}
        onOpenPublishedWikiPaper={onOpenPublishedWikiPaper}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        onLoadQasmToCompiler={onLoadQasmToCompiler}
        onDiscussInChat={onDiscussInChat}
        onShowToast={onShowToast}
      />
    </Suspense>
  );
};

export const ConnectedQuantumHardwareTab: React.FC<{
  userProfile: UserProfileDoc | null;
  isSignedIn: boolean;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onDeploySelectionToMesh: (
    selectedSystems: QpuCatalogSystem[],
    recommendation: JepaMeshRecommendation | null,
    targetTab: 'mesh' | 'compiler',
  ) => Promise<void>;
  onPurchaseTokensWithSplit: (params: {
    packId: string;
    selectedSystemIds: string[];
    shotThousands?: number;
    problemQuery?: string;
  }) => Promise<TokenPurchaseSettlementReceipt | null>;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onShowToast: (msg: string) => void;
}> = ({
  userProfile,
  isSignedIn,
  activeMesh,
  meshNodes,
  onDeploySelectionToMesh,
  onPurchaseTokensWithSplit,
  onOpenAuth,
  onOpenPricing,
  onNavigateTab,
  onShowToast,
}) => {
  const slice = useSimSelector(
    (s) => ({
      localFleetNodes: s.localFleetNodes,
      selectedCatalogIds: s.selectedCatalogIds,
      jepaProblemQuery: s.jepaProblemQuery,
      jepaRefinement: s.jepaRefinement,
      includeUpcomingInJepa: s.includeUpcomingInJepa,
      jepaRecommendation: s.jepaRecommendation,
      jepaHistory: s.jepaHistory,
      configuredProviders: s.configuredProviders,
      qpuProbeResults: s.qpuProbeResults,
      lastDispatchSummary: s.lastDispatchSummary,
      settlementReceipts: s.settlementReceipts,
      settlementTotals: s.settlementTotals,
      checkoutMode: s.checkoutMode,
      selectedPackId: s.selectedPackId,
      shotThousands: s.shotThousands,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <QuantumHardwareView
        userProfile={userProfile}
        isSignedIn={isSignedIn}
        fleetNodes={fleetNodes}
        selectedIds={slice.selectedCatalogIds}
        onSetSelectedIds={simulationStore.setSelectedCatalogIds}
        problemInput={slice.jepaProblemQuery}
        onChangeProblemInput={simulationStore.setJepaProblemQuery}
        activeRefinement={slice.jepaRefinement}
        onChangeRefinement={simulationStore.setJepaRefinement}
        includeUpcomingInJepa={slice.includeUpcomingInJepa}
        onChangeIncludeUpcomingInJepa={simulationStore.setIncludeUpcomingInJepa}
        jepaRecommendation={slice.jepaRecommendation}
        assistantHistory={slice.jepaHistory}
        onApplyRecommendation={simulationStore.applyJepaRecommendation}
        configuredProviders={slice.configuredProviders}
        onSetConfiguredProviders={simulationStore.setConfiguredProviders}
        probeResults={slice.qpuProbeResults}
        onMergeProbeResults={simulationStore.mergeQpuProbeResults}
        lastDispatchSummary={slice.lastDispatchSummary}
        onSetLastDispatchSummary={simulationStore.setLastDispatchSummary}
        ledgerReceipts={slice.settlementReceipts}
        ledgerTotals={slice.settlementTotals}
        checkoutMode={slice.checkoutMode}
        onChangeCheckoutMode={simulationStore.setCheckoutMode}
        selectedPackId={slice.selectedPackId}
        onChangeSelectedPackId={simulationStore.setSelectedPackId}
        shotThousands={slice.shotThousands}
        onChangeShotThousands={simulationStore.setShotThousands}
        onRefreshServerState={simulationStore.refreshQpuServerState}
        onDeploySelectionToMesh={onDeploySelectionToMesh}
        onPurchaseTokensWithSplit={onPurchaseTokensWithSplit}
        onOpenAuth={onOpenAuth}
        onOpenPricing={onOpenPricing}
        onNavigateTab={onNavigateTab}
        onShowToast={onShowToast}
      />
    </Suspense>
  );
};

export const ConnectedAuditTab: React.FC<{ userProfile?: UserProfileDoc | null }> = ({
  userProfile = null,
}) => {
  const slice = useSimSelector(
    (s) => ({
      envelope: s.envelope,
      tiles: s.tiles,
      dispatchJournal: s.dispatchJournal,
      sealedWindows: s.sealedWindows,
      federatedNodes: s.federatedNodes,
      weightsQ15: s.weightsQ15,
      distillationGen: s.distillationGen,
      stressResult: s.stressResult,
      stressRunning: s.stressRunning,
      stressProgress: s.stressProgress,
      hasFailureSamples: s.hasFailureSamples,
      qasmSource: s.qasmSource,
      numQubits: s.solverResult.numQubits,
      gateCount: s.solverResult.gateCount,
      depth: s.solverResult.depth,
    }),
    shallowEqualObject,
  );

  const handleApplySweepEnvelope = useCallback(
    (eps: number, delta: number, resync: number) => {
      simulationStore.updateEnvelope({
        epsQ15: eps,
        maxDeltaQ15: delta,
        maxResyncTicks: resync,
      });
    },
    [],
  );

  const handleChangeTileCount = useCallback(
    (count: number) => {
      simulationStore.changeTileCount(count, userProfile);
    },
    [userProfile],
  );

  const handleResetTrace = useCallback(() => {
    simulationStore.resetStream();
  }, []);

  const handleExecuteBatch = useCallback(
    (spec: CliRunSpec) => simulationStore.executeBatchTicks(spec),
    [],
  );

  return (
    <Suspense fallback={<StudioViewSkeleton />}>
      <AuditStressView
        envelope={slice.envelope}
        onUpdateEnvelope={simulationStore.updateEnvelope}
        onApplyPreset={simulationStore.applyPreset}
        tiles={slice.tiles}
        dispatchJournal={slice.dispatchJournal}
        onRecordJournalEvent={simulationStore.recordJournalEvent}
        sealedWindows={slice.sealedWindows}
        federatedNodes={slice.federatedNodes}
        onInjectTamper={simulationStore.injectTamper}
        onInjectByzantine={simulationStore.injectByzantine}
        onRecoverChain={simulationStore.recoverChain}
        weightsQ15={slice.weightsQ15}
        distillationGen={slice.distillationGen}
        stressResult={slice.stressResult}
        stressRunning={slice.stressRunning}
        stressProgress={slice.stressProgress}
        onRunStressTest={() => simulationStore.runStressTest()}
        onAutoDistill={simulationStore.autoDistill}
        hasFailureSamples={slice.hasFailureSamples}
        qasmSource={slice.qasmSource}
        numQubits={slice.numQubits}
        gateCount={slice.gateCount}
        depth={slice.depth}
        onApplySweepEnvelope={handleApplySweepEnvelope}
        onChangeTileCount={handleChangeTileCount}
        onExecuteBatchTicks={handleExecuteBatch}
        onLoadTraceTiles={simulationStore.loadTraceTiles}
        onResetTrace={handleResetTrace}
      />
    </Suspense>
  );
};

export const ConnectedAccountTab: React.FC<{
  firebaseUser: User | null;
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  ownedMeshes: QuantumMeshDoc[];
  savedWorkspaces: QuantumWorkspaceDoc[];
  prefs: UserWorkspacePrefs;
  onUpdatePrefs: (patch: Partial<UserWorkspacePrefs>) => void;
  onResetPrefs: () => void;
  onUpdateDisplayName: (name: string) => Promise<void>;
  onSendVerification: () => Promise<void>;
  onReloadAuthUser: () => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenPricing: () => void;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onSelectMesh: (m: QuantumMeshDoc | null) => void;
  onToggleNodeDrift: (nodeId: string) => Promise<void>;
  onRemoveNode: (nodeId: string) => Promise<void>;
  onSaveWorkspace: (name: string) => Promise<void>;
  onDeleteWorkspace?: (workspaceId: string) => Promise<void>;
  onLoadWorkspace: (ws: QuantumWorkspaceDoc) => void;
  onBuyPaygTokens?: (pack: PaygTokenPack) => Promise<void>;
  onCancelMembership?: () => Promise<void>;
  isSandboxBilling?: boolean;
}> = (props) => {
  const slice = useSimSelector(
    (s) => ({
      wgpuDiagnostics: s.wgpuDiagnostics,
      backend: s.backend,
      forceCpu: s.forceCpu,
      localFleetNodes: s.localFleetNodes,
      envelope: s.envelope,
      regime: s.regime,
      modality: s.modality,
      tileCount: s.tileCount,
    }),
    shallowEqualObject,
  );
  const fleetNodes = props.activeMesh ? props.meshNodes : slice.localFleetNodes;

  return (
    <AccountSettingsView
      firebaseUser={props.firebaseUser}
      userProfile={props.userProfile}
      wgpuDiagnostics={slice.wgpuDiagnostics}
      backend={slice.backend}
      forceCpu={slice.forceCpu}
      onToggleForceCpu={simulationStore.toggleForceCpu}
      onProbeWgpu={simulationStore.probeWgpu}
      fleetNodes={fleetNodes}
      activeMesh={props.activeMesh}
      ownedMeshes={props.ownedMeshes}
      savedWorkspaces={props.savedWorkspaces}
      envelope={slice.envelope}
      onUpdateEnvelope={simulationStore.updateEnvelope}
      onApplyPreset={simulationStore.applyPreset}
      regime={slice.regime}
      onChangeRegime={simulationStore.setRegime}
      modality={slice.modality}
      onChangeModality={simulationStore.setModality}
      tileCount={slice.tileCount}
      onChangeTileCount={(count) => simulationStore.changeTileCount(count, props.userProfile)}
      prefs={props.prefs}
      onUpdatePrefs={props.onUpdatePrefs}
      onResetPrefs={props.onResetPrefs}
      onUpdateDisplayName={props.onUpdateDisplayName}
      onSendVerification={props.onSendVerification}
      onReloadAuthUser={props.onReloadAuthUser}
      onSendPasswordReset={props.onSendPasswordReset}
      onSignOut={props.onSignOut}
      onOpenPricing={props.onOpenPricing}
      onOpenQpuConnect={props.onOpenQpuConnect}
      onOpenMeshSync={props.onOpenMeshSync}
      onSelectMesh={props.onSelectMesh}
      onToggleNodeDrift={props.onToggleNodeDrift}
      onRemoveNode={props.onRemoveNode}
      onSaveWorkspace={props.onSaveWorkspace}
      onDeleteWorkspace={props.onDeleteWorkspace}
      onLoadWorkspace={props.onLoadWorkspace}
      onBuyPaygTokens={props.onBuyPaygTokens}
      onCancelMembership={props.onCancelMembership}
      isSandboxBilling={props.isSandboxBilling}
    />
  );
};

export const ConnectedResearchTab: React.FC<{
  onShowToast: (msg: string) => void;
  userProfile: UserProfileDoc | null;
  savedReports: SavedResearchReport[];
  onSaveReport: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
  onDiscussInChat: (summary: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
}> = (props) => (
  <Suspense fallback={<StudioViewSkeleton />}>
    <ResearchAssistantView
      onShowToast={props.onShowToast}
      userProfile={props.userProfile}
      savedReports={props.savedReports}
      onSaveReport={props.onSaveReport}
      onDeleteReport={props.onDeleteReport}
      onDiscussInChat={props.onDiscussInChat}
      onLoadQasmToComposer={(qasm) => simulationStore.loadQasmToComposer(qasm, false)}
      onBillTokenAction={props.onBillTokenAction}
    />
  </Suspense>
);

export const ConnectedQpuWizardModal: React.FC<{
  open: boolean;
  onClose: () => void;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onCompleteHandshake: (next: {
    providerId: QpuProviderId;
    providerName: string;
    backendId: string;
    modality: ModalityKind;
    transportMode: WgpuTransportMode;
    endpointUrl: string;
    hasToken: boolean;
    qubitCapacity: number;
    t1Us?: number;
    gateErr2Q?: number;
  }) => Promise<QpuConnectionProfile>;
  onDisconnect: () => void;
}> = ({ open, onClose, activeMesh, meshNodes, onCompleteHandshake, onDisconnect }) => {
  const slice = useSimSelector(
    (s) => ({
      wgpuDiagnostics: s.wgpuDiagnostics,
      envelope: s.envelope,
      tileCount: s.tileCount,
      solverResult: s.solverResult,
      modality: s.modality,
      qpuConnection: s.qpuConnection,
      localFleetNodes: s.localFleetNodes,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={null}>
      <QpuConnectWizardModal
        open={open}
        onClose={onClose}
        diagnostics={slice.wgpuDiagnostics}
        onProbeWgpu={simulationStore.probeWgpu}
        envelope={slice.envelope}
        onUpdateEnvelope={simulationStore.updateEnvelope}
        tileCount={slice.tileCount}
        solverResult={slice.solverResult}
        modality={slice.modality}
        onChangeModality={simulationStore.setModality}
        connection={slice.qpuConnection}
        connectedCount={fleetNodes.length}
        onCompleteHandshake={onCompleteHandshake}
        onDisconnect={onDisconnect}
      />
    </Suspense>
  );
};

export const ConnectedMeshModal: React.FC<{
  open: boolean;
  onClose: () => void;
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  ownedMeshes: QuantumMeshDoc[];
  meshNodes: ConnectedQpuNode[];
  onOpenQpuWizard: () => void;
  onOpenAuth: (reason?: string) => void;
  onCreateOnlineMesh: (name: string) => Promise<void>;
  onJoinOnlineMesh: (meshId: string, joinCode: string) => Promise<void>;
  onSelectOwnedMesh: (mesh: QuantumMeshDoc | null) => void;
  onDispatchDistributedRun: () => Promise<void>;
  onToggleNodeDrift: (nodeId: string) => Promise<void>;
  onRemoveNode: (nodeId: string) => Promise<void>;
}> = ({
  open,
  onClose,
  userProfile,
  activeMesh,
  ownedMeshes,
  meshNodes,
  onOpenQpuWizard,
  onOpenAuth,
  onCreateOnlineMesh,
  onJoinOnlineMesh,
  onSelectOwnedMesh,
  onDispatchDistributedRun,
  onToggleNodeDrift,
  onRemoveNode,
}) => {
  const slice = useSimSelector(
    (s) => ({
      localFleetNodes: s.localFleetNodes,
      dispatchLogs: s.dispatchLogs,
      envelope: s.envelope,
      solverResult: s.solverResult,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={null}>
      <MultiQpuMeshModal
        open={open}
        onClose={onClose}
        userProfile={userProfile}
        activeMesh={activeMesh}
        ownedMeshes={ownedMeshes}
        fleetNodes={fleetNodes}
        dispatchLogs={slice.dispatchLogs}
        envelope={slice.envelope}
        solverResult={slice.solverResult}
        onOpenQpuWizard={onOpenQpuWizard}
        onOpenAuth={onOpenAuth}
        onCreateOnlineMesh={onCreateOnlineMesh}
        onJoinOnlineMesh={onJoinOnlineMesh}
        onSelectOwnedMesh={onSelectOwnedMesh}
        onDispatchDistributedRun={onDispatchDistributedRun}
        onToggleNodeDrift={onToggleNodeDrift}
        onRemoveNode={onRemoveNode}
      />
    </Suspense>
  );
};
