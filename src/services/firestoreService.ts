/**
 * On-demand Firestore service facade.
 *
 * Keeps `firebase/firestore` (~250 KB) completely out of the initial page-load
 * JavaScript bundle by dynamically importing `./firestoreImpl` on the first
 * cloud operation. Pure synchronous helpers live here directly so calling them
 * never triggers a network chunk load.
 */
import type { ModalityKind, VerifiedQuantumRunDoc } from '../types/workbench';
import type * as FirestoreImpl from './firestoreImpl';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export type {
  AgentMissionCloudDoc,
  BatchTranspileJobCloudDoc,
  JepaActionMemoryCloudDoc,
} from './firestoreImpl';

let implPromise: Promise<typeof FirestoreImpl> | null = null;

function loadImpl(): Promise<typeof FirestoreImpl> {
  if (!implPromise) {
    implPromise = import('./firestoreImpl');
  }
  return implPromise;
}

/** Pure synchronous helper — never loads the Firestore SDK. */
export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Pure synchronous relevance ranker — never loads the Firestore SDK.
 */
export function rankRelevantVerifiedRuns(
  runs: VerifiedQuantumRunDoc[],
  promptText: string,
  activeModality: ModalityKind,
  maxItems = 6,
): VerifiedQuantumRunDoc[] {
  if (runs.length === 0) return [];
  const tokens = promptText
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3);

  const scored = runs.map((r) => {
    let score = 0;
    const hay = `${r.label} ${r.summary} ${r.backendId} ${r.providerId} ${r.modality}`.toLowerCase();
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 3;
    }
    if (r.modality === activeModality) score += 2;
    if (r.guardrailPassed) score += 1.5;
    score += Math.min(2, r.mitigatedFidelityPct / 50);
    score += Math.min(1.5, r.latencyReductionPct / 40);
    if (r.executionMode === 'live_proxy_forwarded') score += 2;
    return { run: r, score };
  });

  scored.sort((a, b) => b.score - a.score || b.run.createdAtMs - a.run.createdAtMs);
  return scored.slice(0, maxItems).map((s) => s.run);
}

function makeLazySubscription<Args extends unknown[]>(
  starter: (impl: typeof FirestoreImpl, ...args: Args) => () => void,
): (...args: Args) => () => void {
  return (...args: Args) => {
    let cancelled = false;
    let realUnsub: (() => void) | null = null;
    void loadImpl()
      .then((impl) => {
        if (cancelled) return;
        realUnsub = starter(impl, ...args);
      })
      .catch(() => {
        // Subscription chunk failed to load; no-op cleanly.
      });
    return () => {
      cancelled = true;
      if (realUnsub) {
        realUnsub();
        realUnsub = null;
      }
    };
  };
}

export const ensureUserProfile = async (
  ...args: Parameters<typeof FirestoreImpl.ensureUserProfile>
): ReturnType<typeof FirestoreImpl.ensureUserProfile> => (await loadImpl()).ensureUserProfile(...args);

export const updateUserBillingCycle = async (
  ...args: Parameters<typeof FirestoreImpl.updateUserBillingCycle>
): ReturnType<typeof FirestoreImpl.updateUserBillingCycle> =>
  (await loadImpl()).updateUserBillingCycle(...args);

export const updateUserTier = async (
  ...args: Parameters<typeof FirestoreImpl.updateUserTier>
): ReturnType<typeof FirestoreImpl.updateUserTier> => (await loadImpl()).updateUserTier(...args);

export const cancelUserMembership = async (
  ...args: Parameters<typeof FirestoreImpl.cancelUserMembership>
): ReturnType<typeof FirestoreImpl.cancelUserMembership> =>
  (await loadImpl()).cancelUserMembership(...args);

export const updateUserDisplayName = async (
  ...args: Parameters<typeof FirestoreImpl.updateUserDisplayName>
): ReturnType<typeof FirestoreImpl.updateUserDisplayName> =>
  (await loadImpl()).updateUserDisplayName(...args);

export const consumeUserTokens = async (
  ...args: Parameters<typeof FirestoreImpl.consumeUserTokens>
): ReturnType<typeof FirestoreImpl.consumeUserTokens> =>
  (await loadImpl()).consumeUserTokens(...args);

export const purchasePaygTokenPack = async (
  ...args: Parameters<typeof FirestoreImpl.purchasePaygTokenPack>
): ReturnType<typeof FirestoreImpl.purchasePaygTokenPack> =>
  (await loadImpl()).purchasePaygTokenPack(...args);

export const sellPaygTokens = async (
  ...args: Parameters<typeof FirestoreImpl.sellPaygTokens>
): ReturnType<typeof FirestoreImpl.sellPaygTokens> => (await loadImpl()).sellPaygTokens(...args);

export const incrementDailyPromptUsage = async (
  ...args: Parameters<typeof FirestoreImpl.incrementDailyPromptUsage>
): ReturnType<typeof FirestoreImpl.incrementDailyPromptUsage> =>
  (await loadImpl()).incrementDailyPromptUsage(...args);

export const subscribeUserThreads = makeLazySubscription(
  (impl, ...args: Parameters<typeof FirestoreImpl.subscribeUserThreads>) =>
    impl.subscribeUserThreads(...args),
);

export const createChatThread = async (
  ...args: Parameters<typeof FirestoreImpl.createChatThread>
): ReturnType<typeof FirestoreImpl.createChatThread> =>
  (await loadImpl()).createChatThread(...args);

export const appendChatTurnAtomic = async (
  ...args: Parameters<typeof FirestoreImpl.appendChatTurnAtomic>
): ReturnType<typeof FirestoreImpl.appendChatTurnAtomic> =>
  (await loadImpl()).appendChatTurnAtomic(...args);

export const loadThreadMessages = async (
  ...args: Parameters<typeof FirestoreImpl.loadThreadMessages>
): ReturnType<typeof FirestoreImpl.loadThreadMessages> =>
  (await loadImpl()).loadThreadMessages(...args);

export const deleteChatThread = async (
  ...args: Parameters<typeof FirestoreImpl.deleteChatThread>
): ReturnType<typeof FirestoreImpl.deleteChatThread> =>
  (await loadImpl()).deleteChatThread(...args);

export const renameChatThread = async (
  ...args: Parameters<typeof FirestoreImpl.renameChatThread>
): ReturnType<typeof FirestoreImpl.renameChatThread> =>
  (await loadImpl()).renameChatThread(...args);

export const saveQuantumWorkspace = async (
  ...args: Parameters<typeof FirestoreImpl.saveQuantumWorkspace>
): ReturnType<typeof FirestoreImpl.saveQuantumWorkspace> =>
  (await loadImpl()).saveQuantumWorkspace(...args);

export const loadQuantumWorkspaces = async (
  ...args: Parameters<typeof FirestoreImpl.loadQuantumWorkspaces>
): ReturnType<typeof FirestoreImpl.loadQuantumWorkspaces> =>
  (await loadImpl()).loadQuantumWorkspaces(...args);

export const renameQuantumWorkspace = async (
  ...args: Parameters<typeof FirestoreImpl.renameQuantumWorkspace>
): ReturnType<typeof FirestoreImpl.renameQuantumWorkspace> =>
  (await loadImpl()).renameQuantumWorkspace(...args);

export const deleteQuantumWorkspace = async (
  ...args: Parameters<typeof FirestoreImpl.deleteQuantumWorkspace>
): ReturnType<typeof FirestoreImpl.deleteQuantumWorkspace> =>
  (await loadImpl()).deleteQuantumWorkspace(...args);

export const createQuantumMesh = async (
  ...args: Parameters<typeof FirestoreImpl.createQuantumMesh>
): ReturnType<typeof FirestoreImpl.createQuantumMesh> =>
  (await loadImpl()).createQuantumMesh(...args);

export const joinQuantumMesh = async (
  ...args: Parameters<typeof FirestoreImpl.joinQuantumMesh>
): ReturnType<typeof FirestoreImpl.joinQuantumMesh> => (await loadImpl()).joinQuantumMesh(...args);

export const loadOwnedMeshes = async (
  ...args: Parameters<typeof FirestoreImpl.loadOwnedMeshes>
): ReturnType<typeof FirestoreImpl.loadOwnedMeshes> => (await loadImpl()).loadOwnedMeshes(...args);

export const subscribeMeshState = makeLazySubscription(
  (impl, ...args: Parameters<typeof FirestoreImpl.subscribeMeshState>) =>
    impl.subscribeMeshState(...args),
);

export const subscribeMeshQpus = makeLazySubscription(
  (impl, ...args: Parameters<typeof FirestoreImpl.subscribeMeshQpus>) =>
    impl.subscribeMeshQpus(...args),
);

export const upsertMeshQpuNode = async (
  ...args: Parameters<typeof FirestoreImpl.upsertMeshQpuNode>
): ReturnType<typeof FirestoreImpl.upsertMeshQpuNode> =>
  (await loadImpl()).upsertMeshQpuNode(...args);

export const updateMeshQpuNodeTelemetry = async (
  ...args: Parameters<typeof FirestoreImpl.updateMeshQpuNodeTelemetry>
): ReturnType<typeof FirestoreImpl.updateMeshQpuNodeTelemetry> =>
  (await loadImpl()).updateMeshQpuNodeTelemetry(...args);

export const syncAllMeshQpusOnline = async (
  ...args: Parameters<typeof FirestoreImpl.syncAllMeshQpusOnline>
): ReturnType<typeof FirestoreImpl.syncAllMeshQpusOnline> =>
  (await loadImpl()).syncAllMeshQpusOnline(...args);

export const commitMeshSyncBatch = async (
  ...args: Parameters<typeof FirestoreImpl.commitMeshSyncBatch>
): ReturnType<typeof FirestoreImpl.commitMeshSyncBatch> =>
  (await loadImpl()).commitMeshSyncBatch(...args);

export const commitMeshFlipBatch = async (
  ...args: Parameters<typeof FirestoreImpl.commitMeshFlipBatch>
): ReturnType<typeof FirestoreImpl.commitMeshFlipBatch> =>
  (await loadImpl()).commitMeshFlipBatch(...args);

export const recordMeshOperation = async (
  ...args: Parameters<typeof FirestoreImpl.recordMeshOperation>
): ReturnType<typeof FirestoreImpl.recordMeshOperation> =>
  (await loadImpl()).recordMeshOperation(...args);

export const subscribeMeshOperations = makeLazySubscription(
  (impl, ...args: Parameters<typeof FirestoreImpl.subscribeMeshOperations>) =>
    impl.subscribeMeshOperations(...args),
);

export const removeMeshQpuNode = async (
  ...args: Parameters<typeof FirestoreImpl.removeMeshQpuNode>
): ReturnType<typeof FirestoreImpl.removeMeshQpuNode> =>
  (await loadImpl()).removeMeshQpuNode(...args);

export const syncMeshEnvelope = async (
  ...args: Parameters<typeof FirestoreImpl.syncMeshEnvelope>
): ReturnType<typeof FirestoreImpl.syncMeshEnvelope> =>
  (await loadImpl()).syncMeshEnvelope(...args);

export const saveResearchReport = async (
  ...args: Parameters<typeof FirestoreImpl.saveResearchReport>
): ReturnType<typeof FirestoreImpl.saveResearchReport> =>
  (await loadImpl()).saveResearchReport(...args);

export const loadResearchReports = async (
  ...args: Parameters<typeof FirestoreImpl.loadResearchReports>
): ReturnType<typeof FirestoreImpl.loadResearchReports> =>
  (await loadImpl()).loadResearchReports(...args);

export const deleteResearchReport = async (
  ...args: Parameters<typeof FirestoreImpl.deleteResearchReport>
): ReturnType<typeof FirestoreImpl.deleteResearchReport> =>
  (await loadImpl()).deleteResearchReport(...args);

export const recordVerifiedQuantumRun = async (
  ...args: Parameters<typeof FirestoreImpl.recordVerifiedQuantumRun>
): ReturnType<typeof FirestoreImpl.recordVerifiedQuantumRun> =>
  (await loadImpl()).recordVerifiedQuantumRun(...args);

export const loadVerifiedQuantumRuns = async (
  ...args: Parameters<typeof FirestoreImpl.loadVerifiedQuantumRuns>
): ReturnType<typeof FirestoreImpl.loadVerifiedQuantumRuns> =>
  (await loadImpl()).loadVerifiedQuantumRuns(...args);

export const deleteVerifiedQuantumRun = async (
  ...args: Parameters<typeof FirestoreImpl.deleteVerifiedQuantumRun>
): ReturnType<typeof FirestoreImpl.deleteVerifiedQuantumRun> =>
  (await loadImpl()).deleteVerifiedQuantumRun(...args);

export const saveWikiPaper = async (
  ...args: Parameters<typeof FirestoreImpl.saveWikiPaper>
): ReturnType<typeof FirestoreImpl.saveWikiPaper> => (await loadImpl()).saveWikiPaper(...args);

export const loadWikiPapers = async (
  ...args: Parameters<typeof FirestoreImpl.loadWikiPapers>
): ReturnType<typeof FirestoreImpl.loadWikiPapers> => (await loadImpl()).loadWikiPapers(...args);

export const deleteWikiPaper = async (
  ...args: Parameters<typeof FirestoreImpl.deleteWikiPaper>
): ReturnType<typeof FirestoreImpl.deleteWikiPaper> => (await loadImpl()).deleteWikiPaper(...args);

export const loadJepaGenome = async (
  ...args: Parameters<typeof FirestoreImpl.loadJepaGenome>
): ReturnType<typeof FirestoreImpl.loadJepaGenome> => (await loadImpl()).loadJepaGenome(...args);

export const saveJepaGenome = async (
  ...args: Parameters<typeof FirestoreImpl.saveJepaGenome>
): ReturnType<typeof FirestoreImpl.saveJepaGenome> => (await loadImpl()).saveJepaGenome(...args);

export const loadJepaReleases = async (
  ...args: Parameters<typeof FirestoreImpl.loadJepaReleases>
): ReturnType<typeof FirestoreImpl.loadJepaReleases> =>
  (await loadImpl()).loadJepaReleases(...args);

export const saveJepaRelease = async (
  ...args: Parameters<typeof FirestoreImpl.saveJepaRelease>
): ReturnType<typeof FirestoreImpl.saveJepaRelease> => (await loadImpl()).saveJepaRelease(...args);

export const updateJepaReleaseMeta = async (
  ...args: Parameters<typeof FirestoreImpl.updateJepaReleaseMeta>
): ReturnType<typeof FirestoreImpl.updateJepaReleaseMeta> =>
  (await loadImpl()).updateJepaReleaseMeta(...args);

export const deleteJepaRelease = async (
  ...args: Parameters<typeof FirestoreImpl.deleteJepaRelease>
): ReturnType<typeof FirestoreImpl.deleteJepaRelease> =>
  (await loadImpl()).deleteJepaRelease(...args);

export const listLegacyCloudThreads = async (
  ...args: Parameters<typeof FirestoreImpl.listLegacyCloudThreads>
): ReturnType<typeof FirestoreImpl.listLegacyCloudThreads> =>
  (await loadImpl()).listLegacyCloudThreads(...args);

export const loadJepaActionMemory = async (
  ...args: Parameters<typeof FirestoreImpl.loadJepaActionMemory>
): ReturnType<typeof FirestoreImpl.loadJepaActionMemory> =>
  (await loadImpl()).loadJepaActionMemory(...args);

export const saveJepaActionMemory = async (
  ...args: Parameters<typeof FirestoreImpl.saveJepaActionMemory>
): ReturnType<typeof FirestoreImpl.saveJepaActionMemory> =>
  (await loadImpl()).saveJepaActionMemory(...args);

export const loadAgentMissionsCloud = async (
  ...args: Parameters<typeof FirestoreImpl.loadAgentMissionsCloud>
): ReturnType<typeof FirestoreImpl.loadAgentMissionsCloud> =>
  (await loadImpl()).loadAgentMissionsCloud(...args);

export const saveAgentMissionCloud = async (
  ...args: Parameters<typeof FirestoreImpl.saveAgentMissionCloud>
): ReturnType<typeof FirestoreImpl.saveAgentMissionCloud> =>
  (await loadImpl()).saveAgentMissionCloud(...args);

export const loadBatchTranspileJobsCloud = async (
  ...args: Parameters<typeof FirestoreImpl.loadBatchTranspileJobsCloud>
): ReturnType<typeof FirestoreImpl.loadBatchTranspileJobsCloud> =>
  (await loadImpl()).loadBatchTranspileJobsCloud(...args);

export const saveBatchTranspileJobCloud = async (
  ...args: Parameters<typeof FirestoreImpl.saveBatchTranspileJobCloud>
): ReturnType<typeof FirestoreImpl.saveBatchTranspileJobCloud> =>
  (await loadImpl()).saveBatchTranspileJobCloud(...args);
