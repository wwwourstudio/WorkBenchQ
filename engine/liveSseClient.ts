/**
 * Unified Client Live SSE Bus & Real-Time Telemetry Manager.
 *
 * Connects to `GET /api/jepa/stream`, hydrates live Cryptographic Readiness
 * (`/health`, `/api/zepto/status`, `/api/manifest-lock`), live QPU fleet calibration
 * (`/api/qpu/telemetry/live`), live server Agent Army missions (`/api/agents/missions`),
 * and dispatches deterministic 8x8 Q15 MPC plans (`POST /api/jepa/plan`).
 */
import { useSyncExternalStore } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import type { JepaMpcPlanResult } from './jepaMpcPlanner';
import type { WikiDomainId } from '../types/workbench';

export type LiveSseTopic = 'jepa' | 'mesh' | 'kernels' | 'market' | 'agents' | 'compiler' | 'audit';

export interface LiveSseClientEvent {
  seq: number;
  tsMs: number;
  topic: LiveSseTopic;
  type: string;
  payload: Record<string, unknown>;
}

export interface LiveQpuTelemetryNodeClient {
  systemId: string;
  providerId: string;
  providerName: string;
  name: string;
  qubits: number;
  modality: string;
  status: 'online' | 'calibrating' | 'degraded';
  twoQubitFidelityPct: number;
  t1Us: number;
  queueDepth: number;
  costPer1kShotsUsd: number;
  paretoScore: number;
  willowBelowThreshold: boolean;
  lambdaSuppression: number;
  updatedAtMs: number;
}

export interface LiveQpuFleetTelemetrySnapshot {
  nodes: LiveQpuTelemetryNodeClient[];
  topParetoSystemId: string;
  willowActiveCount: number;
  generatedAtMs: number;
}

export interface LiveServerAgentMission {
  id: string;
  ownerKey: string;
  title: string;
  domain: WikiDomainId;
  status: 'queued' | 'running' | 'verified' | 'failed';
  prompt: string;
  theoremName: string;
  repairPasses: number;
  attackedAssumptions: number;
  jepaOodBeforeQ15: number;
  jepaOodAfterQ15: number;
  receiptSha256: string;
  summary: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CryptoReadinessSnapshot {
  status: 'loading' | 'verified' | 'partial' | 'offline';
  ed25519KeyId: string | null;
  ed25519PublicKeyPrefix: string | null;
  groth16Ready: boolean;
  groth16Note: string;
  manifestLocked: boolean;
  manifestDigest: string | null;
  verifiedAtMs: number | null;
}

export interface LiveSseClientSnapshot {
  connectionStatus: 'idle' | 'connecting' | 'live' | 'reconnecting';
  lastSeq: number;
  connectedSinceMs: number | null;
  recentEvents: LiveSseClientEvent[];
  cryptoReadiness: CryptoReadinessSnapshot;
  qpuFleetTelemetry: LiveQpuFleetTelemetrySnapshot | null;
  agentMissions: LiveServerAgentMission[];
  latestServerMpcPlan: JepaMpcPlanResult | null;
  latestServerCouplingMatrixQ15: number[] | null;
}

type TopicListener = (evt: LiveSseClientEvent) => void;

const MAX_RECENT_EVENTS = 40;
const SSE_EVENT_TYPES = [
  'stream:connected',
  'jepa:plan',
  'jepa:evolution',
  'jepa:freewill',
  'mesh:telemetry',
  'mesh:willow',
  'mesh:ftqc',
  'mesh:stitch',
  'kernels:update',
  'market:book',
  'agents:mission',
  'compiler:batch',
  'audit:monte_carlo',
  'audit:lean_attack',
];

class LiveSseClientManager {
  private source: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private started = false;
  private listeners = new Set<() => void>();
  private topicListeners = new Map<LiveSseTopic, Set<TopicListener>>();

  private snap: LiveSseClientSnapshot = {
    connectionStatus: 'idle',
    lastSeq: 0,
    connectedSinceMs: null,
    recentEvents: [],
    cryptoReadiness: {
      status: 'loading',
      ed25519KeyId: null,
      ed25519PublicKeyPrefix: null,
      groth16Ready: false,
      groth16Note: 'Probing Groth16 verifier…',
      manifestLocked: false,
      manifestDigest: null,
      verifiedAtMs: null,
    },
    qpuFleetTelemetry: null,
    agentMissions: [],
    latestServerMpcPlan: null,
    latestServerCouplingMatrixQ15: null,
  };

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): LiveSseClientSnapshot => this.snap;

  onTopic(topic: LiveSseTopic, listener: TopicListener): () => void {
    let set = this.topicListeners.get(topic);
    if (!set) {
      set = new Set();
      this.topicListeners.set(topic, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  private update(patch: Partial<LiveSseClientSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private handleIncomingEvent(raw: LiveSseClientEvent): void {
    if (!raw || typeof raw !== 'object') return;
    const seq = typeof raw.seq === 'number' ? raw.seq : this.snap.lastSeq;
    const nextEvents =
      raw.type === 'stream:connected'
        ? this.snap.recentEvents
        : [raw, ...this.snap.recentEvents].slice(0, MAX_RECENT_EVENTS);

    const patch: Partial<LiveSseClientSnapshot> = {
      lastSeq: Math.max(this.snap.lastSeq, seq),
      recentEvents: nextEvents,
    };

    if (raw.type === 'mesh:telemetry' && Array.isArray(raw.payload?.nodes)) {
      patch.qpuFleetTelemetry = {
        nodes: raw.payload.nodes as LiveQpuTelemetryNodeClient[],
        topParetoSystemId: String(raw.payload.topParetoSystemId ?? 'google_willow_105q'),
        willowActiveCount: Number(raw.payload.willowActiveCount ?? 2),
        generatedAtMs: raw.tsMs || Date.now(),
      };
    }

    if (raw.type === 'agents:mission' && raw.payload?.mission) {
      const m = raw.payload.mission as LiveServerAgentMission;
      const filtered = this.snap.agentMissions.filter((x) => x.id !== m.id);
      patch.agentMissions = [m, ...filtered].slice(0, 40);
    }

    this.update(patch);

    const set = this.topicListeners.get(raw.topic);
    if (set) {
      set.forEach((cb) => {
        try {
          cb(raw);
        } catch {
          // isolate subscriber failures
        }
      });
    }
  }

  private openStream(): void {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.update({
      connectionStatus: this.snap.lastSeq > 0 ? 'reconnecting' : 'connecting',
    });

    const url = this.snap.lastSeq > 0 ? `/api/jepa/stream?sinceSeq=${this.snap.lastSeq}` : '/api/jepa/stream';
    const es = new EventSource(url);
    this.source = es;

    es.onopen = () => {
      this.update({
        connectionStatus: 'live',
        connectedSinceMs: Date.now(),
      });
    };

    const onFrame = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as LiveSseClientEvent;
        this.handleIncomingEvent(parsed);
      } catch {
        // ignore malformed frame
      }
    };

    for (const evtType of SSE_EVENT_TYPES) {
      es.addEventListener(evtType, onFrame as EventListener);
    }

    es.onerror = () => {
      if (this.source === es) {
        es.close();
        this.source = null;
      }
      this.update({ connectionStatus: 'reconnecting' });
      if (this.started && this.reconnectTimer === null) {
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (this.started) this.openStream();
        }, 3000);
      }
    };
  }

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.openStream();
    void this.refreshCryptoReadiness();
    void this.refreshQpuTelemetry();
    void this.refreshAgentMissions();
  }

  stop(): void {
    this.started = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.update({ connectionStatus: 'idle' });
  }

  async refreshCryptoReadiness(): Promise<CryptoReadinessSnapshot> {
    if (typeof fetch === 'undefined') return this.snap.cryptoReadiness;
    try {
      const headers = await buildApiHeaders();
      const [healthRes, zeptoRes, manifestRes] = await Promise.all([
        fetch('/health').catch(() => null),
        fetch('/api/zepto/status').catch(() => null),
        fetch('/api/manifest-lock', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            manifestHash: 'workbenchq_live_handshake_v2',
            nonce: Date.now(),
          }),
        }).catch(() => null),
      ]);

      const health = healthRes?.ok ? ((await healthRes.json().catch(() => null)) as Record<string, unknown> | null) : null;
      const zepto = zeptoRes?.ok ? ((await zeptoRes.json().catch(() => null)) as Record<string, unknown> | null) : null;
      const manifest = manifestRes?.ok
        ? ((await manifestRes.json().catch(() => null)) as Record<string, unknown> | null)
        : null;

      const pubKey =
        typeof health?.manifestPublicKeyHex === 'string'
          ? health.manifestPublicKeyHex
          : typeof manifest?.publicKeyHex === 'string'
            ? manifest.publicKeyHex
            : null;
      const groth16Ready = Boolean(zepto?.ready ?? zepto?.circuitReady ?? zepto?.ok);
      const manifestLocked = Boolean(manifest?.ok || manifest?.signatureHex || manifest?.locked);
      const manifestDigest =
        typeof manifest?.digestHex === 'string'
          ? manifest.digestHex
          : typeof manifest?.manifestDigestHex === 'string'
            ? manifest.manifestDigestHex
            : typeof manifest?.signatureHex === 'string'
              ? manifest.signatureHex.slice(0, 32)
              : null;

      const next: CryptoReadinessSnapshot = {
        status: health && (groth16Ready || manifestLocked) ? 'verified' : health ? 'partial' : 'offline',
        ed25519KeyId: typeof health?.keyId === 'string' ? health.keyId : pubKey ? `ed25519_${pubKey.slice(0, 8)}` : null,
        ed25519PublicKeyPrefix: pubKey ? `${pubKey.slice(0, 16)}…` : null,
        groth16Ready,
        groth16Note: groth16Ready
          ? `Groth16 BN254 ready (${String(zepto?.windowSize ?? 64)}-lane circuit)`
          : String(zepto?.reason ?? 'Groth16 circuit artifacts pending'),
        manifestLocked,
        manifestDigest,
        verifiedAtMs: Date.now(),
      };
      this.update({ cryptoReadiness: next });
      return next;
    } catch {
      const next: CryptoReadinessSnapshot = {
        ...this.snap.cryptoReadiness,
        status: 'offline',
        verifiedAtMs: Date.now(),
      };
      this.update({ cryptoReadiness: next });
      return next;
    }
  }

  async refreshQpuTelemetry(): Promise<LiveQpuFleetTelemetrySnapshot | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/qpu/telemetry/live', { headers });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        nodes?: LiveQpuTelemetryNodeClient[];
        topParetoSystemId?: string;
        willowActiveCount?: number;
        generatedAtMs?: number;
      };
      if (!Array.isArray(data.nodes)) return null;
      const snapshot: LiveQpuFleetTelemetrySnapshot = {
        nodes: data.nodes,
        topParetoSystemId: data.topParetoSystemId ?? 'google_willow_105q',
        willowActiveCount: data.willowActiveCount ?? 2,
        generatedAtMs: data.generatedAtMs ?? Date.now(),
      };
      this.update({ qpuFleetTelemetry: snapshot });
      return snapshot;
    } catch {
      return null;
    }
  }

  async refreshAgentMissions(): Promise<LiveServerAgentMission[]> {
    if (typeof fetch === 'undefined') return this.snap.agentMissions;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/agents/missions', { headers });
      if (!res.ok) return this.snap.agentMissions;
      const data = (await res.json()) as { ok?: boolean; missions?: LiveServerAgentMission[] };
      if (Array.isArray(data.missions)) {
        this.update({ agentMissions: data.missions });
        return data.missions;
      }
      return this.snap.agentMissions;
    } catch {
      return this.snap.agentMissions;
    }
  }

  async createServerAgentMission(input: {
    title: string;
    domain?: WikiDomainId;
    prompt?: string;
    theoremName?: string;
    autoRun?: boolean;
  }): Promise<LiveServerAgentMission | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/agents/missions', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; mission?: LiveServerAgentMission };
      if (data.mission) {
        const filtered = this.snap.agentMissions.filter((m) => m.id !== data.mission!.id);
        this.update({ agentMissions: [data.mission, ...filtered].slice(0, 40) });
        return data.mission;
      }
      return null;
    } catch {
      return null;
    }
  }

  async runServerAgentMission(id: string): Promise<LiveServerAgentMission | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch(`/api/agents/missions/${encodeURIComponent(id)}/run`, {
        method: 'POST',
        headers,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; mission?: LiveServerAgentMission };
      if (data.mission) {
        const filtered = this.snap.agentMissions.filter((m) => m.id !== data.mission!.id);
        this.update({ agentMissions: [data.mission, ...filtered].slice(0, 40) });
        return data.mission;
      }
      return null;
    } catch {
      return null;
    }
  }

  async runServerMpcPlan(input: {
    latentQ15?: number[];
    couplingMatrixQ15?: number[];
    epsQ15?: number;
    maxDeltaQ15?: number;
    horizon?: number;
    telemetrySignals?: {
      meshDriftPct?: number;
      crosstalkPct?: number;
      leanDebtCount?: number;
      batchQueueDepth?: number;
      openKernelsCount?: number;
      marketSpreadPct?: number;
      hilbertFidelityPct?: number;
    };
    universeLaws?: {
      waveFreq: number;
      phaseRate: number;
      waveAmp: number;
      burstMod: number;
      jitter: number;
      zGradient: number;
      coupling: number;
    };
  }): Promise<{ plan: JepaMpcPlanResult; couplingMatrixQ15: number[] } | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/jepa/plan', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        plan?: JepaMpcPlanResult;
        couplingMatrixQ15?: number[];
      };
      if (data.plan && Array.isArray(data.couplingMatrixQ15)) {
        this.update({
          latestServerMpcPlan: data.plan,
          latestServerCouplingMatrixQ15: data.couplingMatrixQ15,
        });
        return { plan: data.plan, couplingMatrixQ15: data.couplingMatrixQ15 };
      }
      return null;
    } catch {
      return null;
    }
  }

  async runLeanAssumptionAttack(input: {
    leanSource: string;
    theoremName: string;
    domain?: WikiDomainId;
  }): Promise<Record<string, unknown> | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/lean-attack-assumption', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

export const liveSseClient = new LiveSseClientManager();

export function useLiveSseClient(): LiveSseClientSnapshot {
  return useSyncExternalStore(liveSseClient.subscribe, liveSseClient.getSnapshot, liveSseClient.getSnapshot);
}
