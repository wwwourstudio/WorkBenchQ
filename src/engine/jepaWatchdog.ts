import { hilbertJepaController } from './hilbertJepaController';
import { jepaFunctionBus } from './jepaFunctionBus';
import { liveSseClient } from './liveSseClient';

export type WatchdogSeverity = 'info' | 'warning' | 'critical';

export interface WatchdogAlert {
  id: string;
  tsMs: number;
  severity: WatchdogSeverity;
  source: 'hilbert' | 'qpu_fleet' | 'freewill';
  title: string;
  detail: string;
  resolved: boolean;
  recommendedAction: 'auto_heal_mpc' | 'seal_zk' | 'inspect_fleet';
}

export interface JepaWatchdogSnapshot {
  enabled: boolean;
  alerts: WatchdogAlert[];
  activeCount: number;
  lastScanMs: number | null;
  autoHealsExecuted: number;
}

const MAX_ALERTS = 16;

class AutonomousJepaWatchdog {
  private enabled = true;
  private alerts: WatchdogAlert[] = [];
  private lastScanMs: number | null = null;
  private autoHealsExecuted = 0;
  private listeners = new Set<() => void>();
  private initialized = false;
  private lastSignatureBySource = new Map<string, string>();
  private cachedSnapshot: JepaWatchdogSnapshot = {
    enabled: true,
    alerts: [],
    activeCount: 0,
    lastScanMs: null,
    autoHealsExecuted: 0,
  };

  private ensureStarted(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    hilbertJepaController.subscribe(() => this.evaluate());
    liveSseClient.subscribe(() => this.evaluate());
    this.evaluate();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.ensureStarted();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): JepaWatchdogSnapshot => {
    this.ensureStarted();
    return this.cachedSnapshot;
  };

  private emit(): void {
    const activeCount = this.alerts.filter((a) => !a.resolved).length;
    this.cachedSnapshot = {
      enabled: this.enabled,
      alerts: [...this.alerts],
      activeCount,
      lastScanMs: this.lastScanMs,
      autoHealsExecuted: this.autoHealsExecuted,
    };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private pushAlert(alert: Omit<WatchdogAlert, 'id' | 'tsMs' | 'resolved'>, dedupeKey: string): void {
    if (this.lastSignatureBySource.get(alert.source) === dedupeKey) return;
    this.lastSignatureBySource.set(alert.source, dedupeKey);
    const entry: WatchdogAlert = {
      ...alert,
      id: `wd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      tsMs: Date.now(),
      resolved: false,
    };
    this.alerts = [entry, ...this.alerts].slice(0, MAX_ALERTS);
  }

  evaluate(): void {
    if (!this.enabled) return;
    const now = Date.now();
    this.lastScanMs = now;

    const hilbert = hilbertJepaController.getSnapshot();
    const sse = liveSseClient.getSnapshot();
    let changed = false;

    const hasMeasured = hilbert.channels.some((c) => c.actualReQ15 !== 0 || c.actualImQ15 !== 0);
    if (hasMeasured && hilbert.hilbertFidelityPct < 84) {
      const bucket = Math.floor(hilbert.hilbertFidelityPct / 3);
      const key = `fid_${bucket}`;
      if (this.lastSignatureBySource.get('hilbert') !== key) {
        this.pushAlert(
          {
            severity: hilbert.hilbertFidelityPct < 72 ? 'critical' : 'warning',
            source: 'hilbert',
            title: `Hilbert Fidelity Drift (${hilbert.hilbertFidelityPct.toFixed(1)}%)`,
            detail: 'Predicted manifold diverged from measured Q15 phase channels. Run 8×8 MPC auto-heal to restore overlap.',
            recommendedAction: 'auto_heal_mpc',
          },
          key,
        );
        changed = true;
      }
    } else if (hasMeasured && hilbert.hilbertFidelityPct >= 90) {
      if (this.lastSignatureBySource.has('hilbert')) {
        this.lastSignatureBySource.delete('hilbert');
        for (const a of this.alerts) {
          if (a.source === 'hilbert' && !a.resolved) {
            a.resolved = true;
            changed = true;
          }
        }
      }
    }

    const degradedLiveNodes = (sse.qpuFleetTelemetry?.nodes ?? []).filter(
      (n) => n.dataSource === 'live' && (n.status === 'degraded' || n.status === 'offline'),
    );
    if (degradedLiveNodes.length > 0) {
      const names = degradedLiveNodes.map((n) => n.name).sort().join(',');
      const key = `qpu_${names}`;
      if (this.lastSignatureBySource.get('qpu_fleet') !== key) {
        this.pushAlert(
          {
            severity: degradedLiveNodes.some((n) => n.status === 'offline') ? 'critical' : 'warning',
            source: 'qpu_fleet',
            title: `${degradedLiveNodes.length} Live QPU Feed${degradedLiveNodes.length === 1 ? '' : 's'} Degraded`,
            detail: `${degradedLiveNodes
              .slice(0, 2)
              .map((n) => `${n.name} (${n.status})`)
              .join(', ')} — shift routing to highest-Pareto healthy backend.`,
            recommendedAction: 'inspect_fleet',
          },
          key,
        );
        changed = true;
      }
    } else if (this.lastSignatureBySource.has('qpu_fleet')) {
      this.lastSignatureBySource.delete('qpu_fleet');
      for (const a of this.alerts) {
        if (a.source === 'qpu_fleet' && !a.resolved) {
          a.resolved = true;
          changed = true;
        }
      }
    }

    if (hilbert.pendingZkTransitionsCount >= 4) {
      const key = `zk_${Math.floor(hilbert.pendingZkTransitionsCount / 4)}`;
      if (this.lastSignatureBySource.get('freewill') !== key) {
        this.pushAlert(
          {
            severity: 'info',
            source: 'freewill',
            title: `${hilbert.pendingZkTransitionsCount} Unsealed 3-Bit Free-Will Moves`,
            detail: 'Seal pending Zeptoverse transitions into a Groth16 zero-knowledge receipt.',
            recommendedAction: 'seal_zk',
          },
          key,
        );
        changed = true;
      }
    }

    if (changed) {
      this.emit();
    }
  }

  async resolveWithAction(alertId: string): Promise<{ ok: boolean; message: string }> {
    const alert = this.alerts.find((a) => a.id === alertId);
    if (!alert) return { ok: false, message: 'Alert not found.' };

    if (alert.recommendedAction === 'seal_zk') {
      const res = await hilbertJepaController.sealGroth16Receipt();
      alert.resolved = true;
      this.lastSignatureBySource.delete('freewill');
      this.emit();
      return { ok: res.ok, message: res.message };
    }

    const plan = await jepaFunctionBus.runDeterministicMpcPlan();
    void hilbertJepaController.executeCommandChain(
      `Watchdog Heal: ${plan.bestCandidate.label}`,
      [
        {
          id: `wd_heal_${Date.now()}`,
          command: 'run_closed_loop_self_heal',
          label: plan.bestCandidate.label,
          detail: plan.bestCandidate.rationale,
        },
      ],
      'autopilot',
    );
    this.autoHealsExecuted += 1;
    alert.resolved = true;
    this.lastSignatureBySource.delete(alert.source);
    this.emit();
    return {
      ok: true,
      message: `Watchdog auto-healed via ${plan.bestCandidate.label} (−${plan.bestCandidate.energyDropPct}% energy).`,
    };
  }

  dismissAlert(alertId: string): void {
    const target = this.alerts.find((a) => a.id === alertId);
    if (target) {
      target.resolved = true;
      this.emit();
    }
  }

  clearResolved(): void {
    this.alerts = this.alerts.filter((a) => !a.resolved);
    this.emit();
  }
}

export const jepaWatchdog = new AutonomousJepaWatchdog();
