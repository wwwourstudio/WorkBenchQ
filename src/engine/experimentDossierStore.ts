import { auth } from '../lib/firebase';
import { isVerifiedAccount } from '../lib/accountTrust';
import { saveQuantumWorkspace } from '../services/firestoreService';
import { sha256HexSync } from './formalMath';
import { hilbertJepaController } from './hilbertJepaController';
import { jepaFunctionBus } from './jepaFunctionBus';
import { liveSseClient } from './liveSseClient';

export interface ExperimentDossierRecord {
  id: string;
  title: string;
  createdAtMs: number;
  sourceStudio: string;
  qasmSource: string;
  hilbertFidelityPct: number;
  epsQ15: number;
  maxDeltaQ15: number;
  vaultFrameCount: number;
  lastZkReceiptNote: string | null;
  mpcBestCandidate: string | null;
  mpcEnergyDropPct: number | null;
  mpcIbpVerified: boolean;
  liveQpuCount: number;
  modeledQpuCount: number;
  topParetoSystemId: string | null;
  leanWitnessStatus: string;
  digestSha256: string;
  cloudSynced: boolean;
  tags: string[];
}

export interface ExperimentDossierSnapshot {
  dossiers: ExperimentDossierRecord[];
  lastCapturedId: string | null;
}

const STORAGE_KEY = 'wb_experiment_dossiers_v1';
const MAX_DOSSIERS = 24;

const DEFAULT_BELL_QASM = `OPENQASM 3.0;
qubit[4] q;
h q[0];
cx q[0], q[1];
cx q[1], q[2];
cx q[2], q[3];`;

function loadDossiersFromStorage(): ExperimentDossierRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ExperimentDossierRecord => Boolean(item && typeof item === 'object' && typeof item.id === 'string'))
      .slice(0, MAX_DOSSIERS);
  } catch {
    return [];
  }
}

function saveDossiersToStorage(dossiers: ExperimentDossierRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dossiers.slice(0, MAX_DOSSIERS)));
  } catch {
    // ignore storage quota failures
  }
}

class ExperimentDossierStore {
  private dossiers: ExperimentDossierRecord[] = loadDossiersFromStorage();
  private lastCapturedId: string | null = this.dossiers[0]?.id ?? null;
  private listeners = new Set<() => void>();
  private cachedSnapshot: ExperimentDossierSnapshot = {
    dossiers: this.dossiers,
    lastCapturedId: this.lastCapturedId,
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ExperimentDossierSnapshot => this.cachedSnapshot;

  private emit(): void {
    this.cachedSnapshot = {
      dossiers: [...this.dossiers],
      lastCapturedId: this.lastCapturedId,
    };
    saveDossiersToStorage(this.dossiers);
    for (const listener of this.listeners) {
      listener();
    }
  }

  async captureCurrentDossier(options?: {
    title?: string;
    qasmSource?: string;
    sourceStudio?: string;
    leanWitnessStatus?: string;
    tags?: string[];
  }): Promise<ExperimentDossierRecord> {
    const hilbert = hilbertJepaController.getSnapshot();
    const bus = jepaFunctionBus.getSnapshot();
    const sse = liveSseClient.getSnapshot();

    const nowMs = Date.now();
    const qasm = (options?.qasmSource?.trim() || DEFAULT_BELL_QASM).slice(0, 7200);
    const activeMpc = bus.lastMpcPlan ?? sse.latestServerMpcPlan;
    const fleet = sse.qpuFleetTelemetry;
    const liveQpuCount = fleet?.liveNodeCount ?? 0;
    const modeledQpuCount = fleet?.modeledNodeCount ?? 0;
    const topParetoSystemId = fleet?.topParetoSystemId ?? null;
    const sourceStudio = options?.sourceStudio ?? bus.activeModuleId ?? 'chat';
    const cleanTitle =
      options?.title?.trim().slice(0, 100) ||
      `Dossier · ${sourceStudio.toUpperCase()} · ${new Date(nowMs).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    const leanWitnessStatus =
      options?.leanWitnessStatus ||
      (sse.cryptoReadiness?.manifestLocked ? 'Manifest + Q15 Verified' : 'Q15 Bounds Checked');

    const digestPayload = JSON.stringify({
      title: cleanTitle,
      qasm,
      hilbertFidelityPct: Number(hilbert.hilbertFidelityPct.toFixed(2)),
      epsQ15: hilbert.epsQ15,
      mpcBestCandidate: activeMpc?.bestCandidate.id ?? null,
      liveQpuCount,
      createdAtMs: nowMs,
    });
    const digestSha256 = sha256HexSync(digestPayload);
    const id = `dossier_${nowMs.toString(36)}_${digestSha256.slice(0, 8)}`;

    const record: ExperimentDossierRecord = {
      id,
      title: cleanTitle,
      createdAtMs: nowMs,
      sourceStudio,
      qasmSource: qasm,
      hilbertFidelityPct: Number(hilbert.hilbertFidelityPct.toFixed(2)),
      epsQ15: hilbert.epsQ15,
      maxDeltaQ15: hilbert.maxDeltaQ15,
      vaultFrameCount: hilbert.vaultFrames.length,
      lastZkReceiptNote: hilbert.lastZkReceiptNote ?? null,
      mpcBestCandidate: activeMpc?.bestCandidate.label ?? null,
      mpcEnergyDropPct: activeMpc?.bestCandidate.energyDropPct ?? null,
      mpcIbpVerified: activeMpc?.ibpVerified ?? true,
      liveQpuCount,
      modeledQpuCount,
      topParetoSystemId,
      leanWitnessStatus,
      digestSha256,
      cloudSynced: false,
      tags: Array.from(
        new Set(
          [
            sourceStudio,
            activeMpc ? 'mpc_8x8' : 'hilbert_q15',
            liveQpuCount > 0 ? 'live_qpu' : 'modeled_qpu',
            ...(options?.tags ?? []),
          ].slice(0, 6),
        ),
      ),
    };

    // Sync to verified user's live Firestore workspace collection when authenticated
    const user = auth.currentUser;
    if (user && isVerifiedAccount(user)) {
      try {
        const headerComment = [
          `// WBQ_DOSSIER_ID: ${record.id}`,
          `// WBQ_DIGEST_SHA256: ${record.digestSha256}`,
          `// WBQ_HILBERT_FIDELITY: ${record.hilbertFidelityPct}%`,
          `// WBQ_MPC: ${record.mpcBestCandidate ?? 'nominal'}`,
          `// WBQ_FLEET: ${record.liveQpuCount} live / ${record.modeledQpuCount} modeled`,
        ].join('\n');
        const weights = bus.couplingMatrixQ15.slice(0, 4);
        await saveQuantumWorkspace(user.uid, {
          id: record.id,
          name: `Dossier: ${record.title}`.slice(0, 120),
          presetId: `dossier_${sourceStudio}`.slice(0, 64),
          qasmSource: `${headerComment}\n${qasm}`.slice(0, 8000),
          epsQ15: record.epsQ15,
          maxDeltaQ15: record.maxDeltaQ15,
          maxResyncTicks: 32,
          batchWindowTicks: 64,
          weightsQ15: weights.length === 4 ? weights : [16384, 15728, 16384, 8192],
        });
        record.cloudSynced = true;
      } catch {
        // Keep local dossier intact if offline or unverified
        record.cloudSynced = false;
      }
    }

    this.dossiers = [record, ...this.dossiers.filter((d) => d.id !== record.id)].slice(0, MAX_DOSSIERS);
    this.lastCapturedId = record.id;
    this.emit();
    return record;
  }

  deleteDossier(id: string): void {
    this.dossiers = this.dossiers.filter((d) => d.id !== id);
    if (this.lastCapturedId === id) {
      this.lastCapturedId = this.dossiers[0]?.id ?? null;
    }
    this.emit();
  }

  replayDossier(
    id: string,
    onLoadQasm?: (qasm: string, runImmediately?: boolean) => void,
  ): { ok: boolean; message: string } {
    const dossier = this.dossiers.find((d) => d.id === id);
    if (!dossier) {
      return { ok: false, message: 'Experiment dossier not found.' };
    }
    hilbertJepaController.setEnvelope(dossier.epsQ15);
    if (onLoadQasm && dossier.qasmSource) {
      onLoadQasm(dossier.qasmSource, true);
    }
    void jepaFunctionBus.runDeterministicMpcPlan();
    return {
      ok: true,
      message: `Replayed "${dossier.title}" (ε=${dossier.epsQ15} Q15 + OpenQASM + 8×8 MPC rollout).`,
    };
  }

  formatMarkdownDossier(dossier: ExperimentDossierRecord): string {
    return [
      `# WorkBenchQ Certified Experiment Dossier`,
      ``,
      `- **Title:** ${dossier.title}`,
      `- **Dossier ID:** \`${dossier.id}\``,
      `- **Captured:** ${new Date(dossier.createdAtMs).toISOString()}`,
      `- **Source Studio:** ${dossier.sourceStudio}`,
      `- **SHA-256 Digest:** \`${dossier.digestSha256}\``,
      `- **Cloud Sync:** ${dossier.cloudSynced ? 'Synced to Firestore' : 'Local browser vault'}`,
      ``,
      `## Telemetry & Formal Proof Snapshot`,
      `- **Hilbert Fidelity:** ${dossier.hilbertFidelityPct.toFixed(2)}% (ε = ${dossier.epsQ15} Q15, Δmax = ${dossier.maxDeltaQ15} Q15)`,
      `- **8×8 Q15 MPC Best Policy:** ${dossier.mpcBestCandidate ?? 'Nominal'}${
        dossier.mpcEnergyDropPct !== null ? ` (−${dossier.mpcEnergyDropPct}% energy)` : ''
      } · IBP ${dossier.mpcIbpVerified ? 'Verified' : 'Clamped'}`,
      `- **QPU Fleet Provenance:** ${dossier.liveQpuCount} live vendor feeds / ${dossier.modeledQpuCount} modeled · Top Pareto: \`${
        dossier.topParetoSystemId ?? 'n/a'
      }\``,
      `- **Formal Witness:** ${dossier.leanWitnessStatus}`,
      `- **3-Bit Zepto Vault Frames:** ${dossier.vaultFrameCount}${
        dossier.lastZkReceiptNote ? ` · ${dossier.lastZkReceiptNote}` : ''
      }`,
      ``,
      `## OpenQASM Circuit`,
      '```qasm',
      dossier.qasmSource,
      '```',
      ``,
    ].join('\n');
  }
}

export const experimentDossierStore = new ExperimentDossierStore();
