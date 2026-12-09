import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import {
  BillingCycle,
  ChatMessageDoc,
  ChatThreadDoc,
  ConnectedQpuNode,
  QuantumMeshDoc,
  QuantumWorkspaceDoc,
  ResearchAgentModel,
  SavedResearchReport,
  SubscriptionTier,
  UserProfileDoc,
} from '../types/workbench';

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
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  return Date.now();
}

const inFlightProfiles = new Map<string, Promise<UserProfileDoc>>();

function docToUserProfile(user: User, data: Record<string, unknown>): UserProfileDoc {
  return {
    uid: String(data.uid ?? user.uid),
    email: String(data.email ?? user.email ?? 'user@workbench.local'),
    displayName: String(data.displayName ?? user.displayName ?? 'Operator'),
    photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : undefined,
    tier: (data.tier as SubscriptionTier) || 'free',
    billingCycle: (data.billingCycle as BillingCycle) || 'monthly',
    subscriptionStatus:
      (data.subscriptionStatus as UserProfileDoc['subscriptionStatus']) || 'active',
    dailyPromptCount: Number(data.dailyPromptCount ?? 0),
    usageDate: String(data.usageDate ?? getTodayUtcDate()),
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const existingPromise = inFlightProfiles.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<UserProfileDoc> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      return docToUserProfile(user, snap.data());
    }

    const today = getTodayUtcDate();
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 120);
    const email = (user.email || `${user.uid}@workbench.local`).slice(0, 256);
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email,
      displayName,
      tier: 'free',
      billingCycle: 'monthly',
      subscriptionStatus: 'active',
      dailyPromptCount: 0,
      usageDate: today,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      payload.photoUrl = user.photoURL.slice(0, 512);
    }

    try {
      await setDoc(ref, payload);
      return {
        uid: user.uid,
        email,
        displayName,
        photoUrl: user.photoURL || undefined,
        tier: 'free',
        billingCycle: 'monthly',
        subscriptionStatus: 'active',
        dailyPromptCount: 0,
        usageDate: today,
      };
    } catch (error) {
      // Handle cross-tab race if another session created the profile between getDoc and setDoc
      try {
        const retrySnap = await getDoc(ref);
        if (retrySnap.exists()) {
          return docToUserProfile(user, retrySnap.data());
        }
      } catch {
        // Fall through to structured Firestore error reporting
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })();

  inFlightProfiles.set(user.uid, run);
  try {
    return await run;
  } finally {
    inFlightProfiles.delete(user.uid);
  }
}

export async function updateUserTier(
  uid: string,
  tier: SubscriptionTier,
  billingCycle: BillingCycle,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      tier,
      billingCycle,
      subscriptionStatus: 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserDisplayName(uid: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  const clean = displayName.trim().slice(0, 120);
  if (!clean) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementDailyPromptUsage(
  uid: string,
  prevCount: number,
  prevDate: string,
): Promise<{ dailyPromptCount: number; usageDate: string }> {
  const path = `users/${uid}`;
  const today = getTodayUtcDate();
  const nextCount = prevDate === today ? Math.min(100000, prevCount + 1) : 1;
  try {
    await updateDoc(doc(db, 'users', uid), {
      dailyPromptCount: nextCount,
      usageDate: today,
      updatedAt: serverTimestamp(),
    });
    return { dailyPromptCount: nextCount, usageDate: today };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserThreads(
  uid: string,
  onData: (threads: ChatThreadDoc[]) => void,
): () => void {
  const path = 'threads';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatThreadDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          title: String(data.title ?? 'Untitled thread'),
          modelId: (data.modelId as ChatThreadDoc['modelId']) || 'gemini-4-hydrogen',
          messageCount: Number(data.messageCount ?? 0),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function createChatThread(
  uid: string,
  threadId: string,
  title: string,
  modelId: ChatThreadDoc['modelId'] = 'gemini-4-hydrogen',
): Promise<void> {
  const path = `threads/${threadId}`;
  try {
    await setDoc(doc(db, 'threads', threadId), {
      id: threadId,
      ownerId: uid,
      title: title.slice(0, 160) || 'New chat',
      modelId,
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendChatTurnAtomic(
  uid: string,
  threadId: string,
  messageId: string,
  role: 'user' | 'assistant',
  content: string,
  modelId: string,
  nextMessageCount: number,
  updatedTitle?: string,
): Promise<void> {
  const path = `threads/${threadId}/messages/${messageId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'threads', threadId, 'messages', messageId), {
      id: messageId,
      threadId,
      ownerId: uid,
      role,
      content: content.slice(0, 32000),
      modelId: modelId.slice(0, 64),
      createdAt: serverTimestamp(),
    });

    const threadPatch: Record<string, unknown> = {
      messageCount: Math.min(5000, Math.max(0, nextMessageCount)),
      updatedAt: serverTimestamp(),
    };
    if (updatedTitle) {
      threadPatch.title = updatedTitle.slice(0, 160);
    }
    batch.update(doc(db, 'threads', threadId), threadPatch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadThreadMessages(
  uid: string,
  threadId: string,
): Promise<ChatMessageDoc[]> {
  const path = `threads/${threadId}/messages`;
  try {
    const q = query(collection(db, 'threads', threadId, 'messages'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    const msgs: ChatMessageDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        threadId: String(data.threadId ?? threadId),
        ownerId: String(data.ownerId ?? uid),
        role: (data.role as 'user' | 'assistant') || 'user',
        content: String(data.content ?? ''),
        modelId: String(data.modelId ?? 'gemini-4-hydrogen'),
        createdAtMs: toMillis(data.createdAt),
      };
    });
    msgs.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return msgs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteChatThread(threadId: string): Promise<void> {
  const path = `threads/${threadId}`;
  try {
    await deleteDoc(doc(db, 'threads', threadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveQuantumWorkspace(
  uid: string,
  ws: Omit<QuantumWorkspaceDoc, 'ownerId' | 'updatedAtMs'>,
): Promise<void> {
  const path = `workspaces/${ws.id}`;
  try {
    await setDoc(doc(db, 'workspaces', ws.id), {
      id: ws.id,
      ownerId: uid,
      name: ws.name.slice(0, 120),
      presetId: ws.presetId.slice(0, 64),
      qasmSource: ws.qasmSource.slice(0, 8000),
      epsQ15: Math.round(ws.epsQ15),
      maxDeltaQ15: Math.round(ws.maxDeltaQ15),
      maxResyncTicks: Math.round(ws.maxResyncTicks),
      batchWindowTicks: Math.round(ws.batchWindowTicks),
      weightsQ15: ws.weightsQ15.slice(0, 4).map((n) => Math.round(n)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadQuantumWorkspaces(uid: string): Promise<QuantumWorkspaceDoc[]> {
  const path = 'workspaces';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(20));
    const snap = await getDocs(q);
    const items: QuantumWorkspaceDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        name: String(data.name ?? 'Saved Workspace'),
        presetId: String(data.presetId ?? 'qaoa_maxcut_6q'),
        qasmSource: String(data.qasmSource ?? ''),
        epsQ15: Number(data.epsQ15 ?? 128),
        maxDeltaQ15: Number(data.maxDeltaQ15 ?? 4096),
        maxResyncTicks: Number(data.maxResyncTicks ?? 32),
        batchWindowTicks: Number(data.batchWindowTicks ?? 256),
        weightsQ15: Array.isArray(data.weightsQ15) ? data.weightsQ15.map(Number) : [16384, 15728, 16384, 8192],
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createQuantumMesh(
  uid: string,
  displayName: string,
  meshId: string,
  name: string,
  joinCode: string,
  activePresetId: string,
  epsQ15: number,
  maxDeltaQ15: number,
  maxResyncTicks: number,
  windowHash: string,
): Promise<QuantumMeshDoc> {
  const path = `meshes/${meshId}`;
  try {
    const cleanJoin = joinCode.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24) || 'WB-2026';
    await setDoc(doc(db, 'meshes', meshId), {
      id: meshId,
      ownerId: uid,
      name: name.slice(0, 120) || 'Quantum Mesh',
      joinCode: cleanJoin,
      activePresetId: activePresetId.slice(0, 64),
      epsQ15: Math.min(2048, Math.max(16, Math.round(epsQ15))),
      maxDeltaQ15: Math.min(32767, Math.max(256, Math.round(maxDeltaQ15))),
      maxResyncTicks: Math.min(512, Math.max(1, Math.round(maxResyncTicks))),
      windowHash: windowHash.slice(0, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'meshes', meshId, 'members', uid), {
      uid,
      meshId,
      displayName: displayName.slice(0, 120) || 'Operator',
      role: 'owner',
      joinCode: cleanJoin,
      joinedAt: serverTimestamp(),
    });

    return {
      id: meshId,
      ownerId: uid,
      name: name.slice(0, 120) || 'Quantum Mesh',
      joinCode: cleanJoin,
      activePresetId,
      epsQ15,
      maxDeltaQ15,
      maxResyncTicks,
      windowHash,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinQuantumMesh(
  uid: string,
  displayName: string,
  meshId: string,
  joinCode: string,
): Promise<QuantumMeshDoc> {
  const cleanMeshId = meshId.trim();
  const cleanCode = joinCode.trim();
  const memberPath = `meshes/${cleanMeshId}/members/${uid}`;
  const memberRef = doc(db, 'meshes', cleanMeshId, 'members', uid);
  try {
    const existingMember = await getDoc(memberRef);
    if (!existingMember.exists()) {
      await setDoc(memberRef, {
        uid,
        meshId: cleanMeshId,
        displayName: displayName.slice(0, 120) || 'Operator',
        role: 'operator',
        joinCode: cleanCode.slice(0, 24),
        joinedAt: serverTimestamp(),
      });
    }

    const snap = await getDoc(doc(db, 'meshes', cleanMeshId));
    if (!snap.exists()) {
      throw new Error('Mesh cluster not found.');
    }
    const data = snap.data();
    return {
      id: snap.id,
      ownerId: String(data.ownerId),
      name: String(data.name),
      joinCode: String(data.joinCode),
      activePresetId: String(data.activePresetId),
      epsQ15: Number(data.epsQ15),
      maxDeltaQ15: Number(data.maxDeltaQ15),
      maxResyncTicks: Number(data.maxResyncTicks),
      windowHash: String(data.windowHash),
      updatedAtMs: toMillis(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export async function loadOwnedMeshes(uid: string): Promise<QuantumMeshDoc[]> {
  const path = 'meshes';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(10));
    const snap = await getDocs(q);
    const list: QuantumMeshDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        name: String(data.name ?? 'Quantum Mesh'),
        joinCode: String(data.joinCode ?? ''),
        activePresetId: String(data.activePresetId ?? 'qaoa_maxcut_6q'),
        epsQ15: Number(data.epsQ15 ?? 128),
        maxDeltaQ15: Number(data.maxDeltaQ15 ?? 4096),
        maxResyncTicks: Number(data.maxResyncTicks ?? 32),
        windowHash: String(data.windowHash ?? '00000000'),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeMeshState(
  meshId: string,
  onData: (mesh: QuantumMeshDoc | null) => void,
): () => void {
  const path = `meshes/${meshId}`;
  return onSnapshot(
    doc(db, 'meshes', meshId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        id: snap.id,
        ownerId: String(data.ownerId),
        name: String(data.name),
        joinCode: String(data.joinCode),
        activePresetId: String(data.activePresetId),
        epsQ15: Number(data.epsQ15),
        maxDeltaQ15: Number(data.maxDeltaQ15),
        maxResyncTicks: Number(data.maxResyncTicks),
        windowHash: String(data.windowHash),
        updatedAtMs: toMillis(data.updatedAt),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export function subscribeMeshQpus(
  meshId: string,
  onData: (nodes: ConnectedQpuNode[]) => void,
): () => void {
  const path = `meshes/${meshId}/qpus`;
  const q = query(collection(db, 'meshes', meshId, 'qpus'), limit(40));
  return onSnapshot(
    q,
    (snapshot) => {
      const nodes: ConnectedQpuNode[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? ''),
          operatorName: String(data.operatorName ?? 'Operator'),
          providerId: data.providerId as ConnectedQpuNode['providerId'],
          providerName: String(data.providerName ?? ''),
          backendId: String(data.backendId ?? ''),
          modality: data.modality as ConnectedQpuNode['modality'],
          transportMode: data.transportMode as ConnectedQpuNode['transportMode'],
          endpointUrl: String(data.endpointUrl ?? ''),
          qubitCapacity: Number(data.qubitCapacity ?? 32),
          status: (data.status as ConnectedQpuNode['status']) || 'synced',
          wgpuVerified: Boolean(data.wgpuVerified),
          measuredGpuUs: Number(data.measuredGpuUs ?? 0),
          t1Us: Number(data.t1Us ?? 120),
          gateErr2Q: Number(data.gateErr2Q ?? 0.004),
          shotsAllocated: Number(data.shotsAllocated ?? 0),
          shotsSavedByWgpu: Number(data.shotsSavedByWgpu ?? 0),
          lastWindowHash: String(data.lastWindowHash ?? '00000000'),
          lastHeartbeatMs: toMillis(data.updatedAt),
        };
      });
      nodes.sort((a, b) => b.lastHeartbeatMs - a.lastHeartbeatMs);
      onData(nodes);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function upsertMeshQpuNode(
  meshId: string,
  node: ConnectedQpuNode,
): Promise<void> {
  const path = `meshes/${meshId}/qpus/${node.id}`;
  try {
    await setDoc(doc(db, 'meshes', meshId, 'qpus', node.id), {
      id: node.id,
      meshId,
      ownerId: node.ownerId,
      operatorName: node.operatorName.slice(0, 120) || 'Operator',
      providerId: node.providerId,
      providerName: node.providerName.slice(0, 80),
      backendId: node.backendId.slice(0, 80),
      modality: node.modality,
      transportMode: node.transportMode,
      endpointUrl: node.endpointUrl.slice(0, 256),
      qubitCapacity: Math.min(10000, Math.max(1, Math.round(node.qubitCapacity))),
      status: node.status,
      wgpuVerified: Boolean(node.wgpuVerified),
      measuredGpuUs: Number(node.measuredGpuUs.toFixed(2)),
      t1Us: Number(node.t1Us.toFixed(1)),
      gateErr2Q: Number(node.gateErr2Q.toFixed(5)),
      shotsAllocated: Math.max(0, Math.round(node.shotsAllocated)),
      shotsSavedByWgpu: Math.max(0, Math.round(node.shotsSavedByWgpu)),
      lastWindowHash: (node.lastWindowHash || '00000000').padEnd(8, '0').slice(0, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMeshQpuNodeTelemetry(
  meshId: string,
  nodeId: string,
  patch: Pick<
    ConnectedQpuNode,
    'status' | 'wgpuVerified' | 'measuredGpuUs' | 't1Us' | 'gateErr2Q' | 'shotsAllocated' | 'shotsSavedByWgpu' | 'lastWindowHash'
  >,
): Promise<void> {
  const path = `meshes/${meshId}/qpus/${nodeId}`;
  try {
    await updateDoc(doc(db, 'meshes', meshId, 'qpus', nodeId), {
      status: patch.status,
      wgpuVerified: Boolean(patch.wgpuVerified),
      measuredGpuUs: Number(patch.measuredGpuUs.toFixed(2)),
      t1Us: Number(patch.t1Us.toFixed(1)),
      gateErr2Q: Number(patch.gateErr2Q.toFixed(5)),
      shotsAllocated: Math.max(0, Math.round(patch.shotsAllocated)),
      shotsSavedByWgpu: Math.max(0, Math.round(patch.shotsSavedByWgpu)),
      lastWindowHash: (patch.lastWindowHash || '00000000').padEnd(8, '0').slice(0, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMeshQpuNode(meshId: string, nodeId: string): Promise<void> {
  const path = `meshes/${meshId}/qpus/${nodeId}`;
  try {
    await deleteDoc(doc(db, 'meshes', meshId, 'qpus', nodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncMeshEnvelope(
  meshId: string,
  activePresetId: string,
  epsQ15: number,
  maxDeltaQ15: number,
  maxResyncTicks: number,
  windowHash: string,
): Promise<void> {
  const path = `meshes/${meshId}`;
  try {
    await updateDoc(doc(db, 'meshes', meshId), {
      activePresetId: activePresetId.slice(0, 64),
      epsQ15: Math.min(2048, Math.max(16, Math.round(epsQ15))),
      maxDeltaQ15: Math.min(32767, Math.max(256, Math.round(maxDeltaQ15))),
      maxResyncTicks: Math.min(512, Math.max(1, Math.round(maxResyncTicks))),
      windowHash: windowHash.slice(0, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveResearchReport(
  uid: string,
  report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>,
): Promise<void> {
  const path = `researchReports/${report.id}`;
  try {
    const cleanCitations = report.citations.slice(0, 50).map((c) => ({
      title: String(c.title || 'Source').slice(0, 256),
      url: String(c.url || '').slice(0, 1024),
    }));
    await setDoc(doc(db, 'researchReports', report.id), {
      id: report.id,
      ownerId: uid,
      title: report.title.slice(0, 160) || 'Research Report',
      prompt: report.prompt.slice(0, 4000) || 'Quantum Research Query',
      agent: report.agent,
      interactionId: report.interactionId.slice(0, 256) || 'session',
      reportMarkdown: report.reportMarkdown.slice(0, 120000),
      citations: cleanCitations,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadResearchReports(uid: string): Promise<SavedResearchReport[]> {
  const path = 'researchReports';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(25));
    const snap = await getDocs(q);
    const list: SavedResearchReport[] = snap.docs.map((d) => {
      const data = d.data();
      const rawCitations = Array.isArray(data.citations) ? data.citations : [];
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Research Report'),
        prompt: String(data.prompt ?? ''),
        agent: (data.agent as ResearchAgentModel) || 'deep-research-preview-04-2026',
        interactionId: String(data.interactionId ?? ''),
        reportMarkdown: String(data.reportMarkdown ?? ''),
        citations: rawCitations.map((c: Record<string, unknown>) => ({
          title: String(c.title ?? 'Source'),
          url: String(c.url ?? ''),
        })),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteResearchReport(reportId: string): Promise<void> {
  const path = `researchReports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'researchReports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


