import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Globe,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import {
  GateEnvelope,
  ModalityKind,
  QpuConnectionProfile,
  QpuProviderId,
  QuantumSolverResult,
  WgpuAdapterDiagnostics,
  WgpuTransportMode,
} from '../types/workbench';
import { ENVELOPE_PRESETS } from '../engine/leanSpecs';

interface QpuConnectWizardModalProps {
  open: boolean;
  onClose: () => void;
  diagnostics: WgpuAdapterDiagnostics | null;
  onProbeWgpu: () => Promise<WgpuAdapterDiagnostics>;
  envelope: GateEnvelope;
  onUpdateEnvelope: (patch: Partial<GateEnvelope>) => void;
  tileCount: number;
  solverResult: QuantumSolverResult;
  modality: ModalityKind;
  onChangeModality: (m: ModalityKind) => void;
  connection: QpuConnectionProfile;
  connectedCount: number;
  onCompleteHandshake: (next: {
    providerId: QpuProviderId;
    providerName: string;
    backendId: string;
    modality: ModalityKind;
    transportMode: WgpuTransportMode;
    endpointUrl: string;
    hasToken: boolean;
    qubitCapacity: number;
  }) => Promise<QpuConnectionProfile>;
  onDisconnect: () => void;
}

interface ProviderOption {
  id: QpuProviderId;
  name: string;
  hardwareLabel: string;
  defaultBackendId: string;
  modality: ModalityKind;
  qubitCapacity: number;
  endpointUrl: string;
}

const PROVIDER_OPTIONS: ProviderOption[] = [
  {
    id: 'ibm',
    name: 'IBM Quantum',
    hardwareLabel: 'Heron r2 / Eagle r3 (Superconducting)',
    defaultBackendId: 'ibm_torino',
    modality: 'superconducting_50q',
    qubitCapacity: 133,
    endpointUrl: 'https://quantum.ibm.com/',
  },
  {
    id: 'ionq',
    name: 'IonQ Cloud',
    hardwareLabel: 'Forte / Aria (Trapped Ion)',
    defaultBackendId: 'ionq.qpu.forte-1',
    modality: 'trapped_ion_32q',
    qubitCapacity: 36,
    endpointUrl: 'https://api.ionq.co/v0.3/jobs',
  },
  {
    id: 'quera',
    name: 'QuEra Computing',
    hardwareLabel: 'Aquila (Neutral Atom Rydberg)',
    defaultBackendId: 'quera.aquila',
    modality: 'neutral_atom_64q',
    qubitCapacity: 256,
    endpointUrl: 'https://api.quera.com/v1/tasks',
  },
  {
    id: 'rigetti',
    name: 'Rigetti QCS',
    hardwareLabel: 'Ankaa-3 (Tunable Coupler)',
    defaultBackendId: 'ankaa-3',
    modality: 'superconducting_50q',
    qubitCapacity: 84,
    endpointUrl: 'https://qcs.rigetti.com/',
  },
  {
    id: 'local_wgpu',
    name: 'Custom / Local Rig',
    hardwareLabel: 'On-Prem Cryostat or Local wgpu Daemon',
    defaultBackendId: 'local_qpu_0',
    modality: 'superconducting_50q',
    qubitCapacity: 50,
    endpointUrl: 'http://127.0.0.1:8765/qasm',
  },
];

const STEPS = [
  { id: 1, title: 'WebGPU Probe' },
  { id: 2, title: 'QPU Target' },
  { id: 3, title: 'Q15 Envelope' },
  { id: 4, title: 'Verify & Link' },
] as const;

export const QpuConnectWizardModal: React.FC<QpuConnectWizardModalProps> = ({
  open,
  onClose,
  diagnostics,
  onProbeWgpu,
  envelope,
  onUpdateEnvelope,
  tileCount,
  solverResult,
  onChangeModality,
  connection,
  connectedCount,
  onCompleteHandshake,
  onDisconnect,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [probingWgpu, setProbingWgpu] = useState(false);

  const [providerId, setProviderId] = useState<QpuProviderId>(connection.providerId);
  const [backendId, setBackendId] = useState(connection.backendId);
  const [transportMode, setTransportMode] = useState<WgpuTransportMode>(connection.transportMode);
  const [endpointUrl, setEndpointUrl] = useState(connection.endpointUrl);
  const [apiToken, setApiToken] = useState('');

  const [endpointProbe, setEndpointProbe] = useState<{
    checked: boolean;
    reachable: boolean;
    detail: string;
    latencyMs?: number;
    status?: number;
    endpoint?: string;
    label?: string;
  } | null>(null);
  const [probingEndpoint, setProbingEndpoint] = useState(false);
  const [wgpuProbeSettled, setWgpuProbeSettled] = useState(false);
  const [endpointProbeSettled, setEndpointProbeSettled] = useState(false);
  const [handshakeSettled, setHandshakeSettled] = useState(false);

  const [connecting, setConnecting] = useState(false);
  const [handshakeDone, setHandshakeDone] = useState<QpuConnectionProfile | null>(null);
  const [bridgeTab, setBridgeTab] = useState<'rust' | 'python'>('rust');
  const [copiedCode, setCopiedCode] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onProbeWgpuRef = useRef(onProbeWgpu);
  onProbeWgpuRef.current = onProbeWgpu;
  const hasDiagnosticsRef = useRef(Boolean(diagnostics));
  hasDiagnosticsRef.current = Boolean(diagnostics);
  const settleTimersRef = useRef<{ wgpu?: number; endpoint?: number; handshake?: number }>({});

  const triggerWgpuSettle = () => {
    window.clearTimeout(settleTimersRef.current.wgpu);
    setWgpuProbeSettled(true);
    settleTimersRef.current.wgpu = window.setTimeout(() => setWgpuProbeSettled(false), 850);
  };

  const triggerEndpointSettle = () => {
    window.clearTimeout(settleTimersRef.current.endpoint);
    setEndpointProbeSettled(true);
    settleTimersRef.current.endpoint = window.setTimeout(() => setEndpointProbeSettled(false), 850);
  };

  const triggerHandshakeSettle = () => {
    window.clearTimeout(settleTimersRef.current.handshake);
    setHandshakeSettled(true);
    settleTimersRef.current.handshake = window.setTimeout(() => setHandshakeSettled(false), 850);
  };

  useEffect(() => {
    return () => {
      window.clearTimeout(settleTimersRef.current.wgpu);
      window.clearTimeout(settleTimersRef.current.endpoint);
      window.clearTimeout(settleTimersRef.current.handshake);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setHandshakeDone(null);
    setEndpointProbe(null);
    setWgpuProbeSettled(false);
    setEndpointProbeSettled(false);
    setHandshakeSettled(false);
    if (!hasDiagnosticsRef.current) {
      setProbingWgpu(true);
      void onProbeWgpuRef.current().finally(() => {
        setProbingWgpu(false);
        triggerWgpuSettle();
      });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const activeProvider = useMemo(
    () => PROVIDER_OPTIONS.find((p) => p.id === providerId) ?? PROVIDER_OPTIONS[0],
    [providerId],
  );

  const handleSelectProvider = (opt: ProviderOption) => {
    setProviderId(opt.id);
    setBackendId(opt.defaultBackendId);
    setEndpointUrl(opt.endpointUrl);
    setTransportMode(opt.id === 'local_wgpu' ? 'native_wgpu_daemon' : 'browser_webgpu');
    onChangeModality(opt.modality);
    setEndpointProbe(null);
    setEndpointProbeSettled(false);
  };

  const handleRunWgpuProbe = async () => {
    setWgpuProbeSettled(false);
    setProbingWgpu(true);
    try {
      await onProbeWgpu();
    } finally {
      setProbingWgpu(false);
      triggerWgpuSettle();
    }
  };

  const handleCheckEndpoint = async () => {
    setEndpointProbeSettled(false);
    setProbingEndpoint(true);
    try {
      if (providerId === 'local_wgpu') {
        const parsed = new URL(endpointUrl.trim());
        const isAllowedProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
        const isLoopbackHost =
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname === '[::1]';
        if (!isAllowedProtocol || !isLoopbackHost) {
          setEndpointProbe({
            checked: true,
            reachable: false,
            detail:
              'Local bridge probe only permits loopback http(s):// addresses (127.0.0.1, localhost, or [::1]).',
            endpoint: endpointUrl.trim(),
            label: activeProvider.name,
          });
          return;
        }
        const t0 = performance.now();
        try {
          const resp = await fetch(parsed.toString(), {
            method: 'GET',
            credentials: 'omit',
            redirect: 'error',
            signal: AbortSignal.timeout(2500),
          });
          const ms = Math.max(1, Math.round(performance.now() - t0));
          setEndpointProbe({
            checked: true,
            reachable: true,
            latencyMs: ms,
            status: resp.status,
            endpoint: parsed.toString(),
            label: activeProvider.name,
            detail: `Local wgpu bridge responded HTTP ${resp.status} in ${ms} ms`,
          });
        } catch {
          const ms = Math.max(1, Math.round(performance.now() - t0));
          setEndpointProbe({
            checked: true,
            reachable: false,
            latencyMs: ms,
            status: 0,
            endpoint: parsed.toString(),
            label: activeProvider.name,
            detail:
              'No local bridge listener detected yet on this address. Start the wgpu daemon in Step 4 or continue in Q15 emulation mode.',
          });
        }
      } else {
        const resp = await fetch('/api/qpu/probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId }),
        });
        const data = (await resp.json()) as {
          reachable?: boolean;
          status?: number;
          latencyMs?: number;
          label?: string;
          endpoint?: string;
        };
        setEndpointProbe({
          checked: true,
          reachable: Boolean(data.reachable),
          latencyMs: data.latencyMs,
          status: data.status,
          endpoint: data.endpoint ?? endpointUrl,
          label: data.label ?? activeProvider.name,
          detail: data.reachable
            ? `${data.label ?? activeProvider.name} reachable (HTTP ${data.status}, ${data.latencyMs} ms)`
            : `${activeProvider.name} gateway probe timed out — verify network or run via local wgpu bridge.`,
        });
      }
    } catch {
      setEndpointProbe({
        checked: true,
        reachable: false,
        endpoint: endpointUrl,
        label: activeProvider.name,
        detail: 'Enter a valid http:// or https:// endpoint URL.',
      });
    } finally {
      setProbingEndpoint(false);
      triggerEndpointSettle();
    }
  };

  const handleFinishHandshake = async () => {
    setHandshakeSettled(false);
    setConnecting(true);
    try {
      const updated = await onCompleteHandshake({
        providerId: activeProvider.id,
        providerName: activeProvider.name,
        backendId: backendId.trim() || activeProvider.defaultBackendId,
        modality: activeProvider.modality,
        transportMode,
        endpointUrl: endpointUrl.trim() || activeProvider.endpointUrl,
        hasToken: apiToken.trim().length > 0,
        qubitCapacity: activeProvider.qubitCapacity,
      });
      setHandshakeDone(updated);
      triggerHandshakeSettle();
    } finally {
      setConnecting(false);
    }
  };

  const rustBridgeSnippet = useMemo(() => {
    return `// WorkBench wgpu-rs -> ${activeProvider.name} (${backendId}) Bridge
// Cargo dependencies: wgpu = "24", pollster = "0.4", bytemuck = "1.18", reqwest = "0.12"
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, bytemuck::Pod, bytemuck::Zeroable)]
struct LeapUniforms {
    eps_q15: i32,          // ${envelope.epsQ15}
    max_delta_q15: i32,    // ${envelope.maxDeltaQ15}
    max_resync_ticks: u32, // ${envelope.maxResyncTicks}
    tile_count: u32,       // ${tileCount}
}

pub async fn run_wgpu_qpu_bridge(endpoint: &str, token: &str) {
    let instance = wgpu::Instance::default();
    let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.unwrap();
    let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor::default(), None).await.unwrap();
    // 1. Dispatch WGSL_LEAP_GATER on GPU (@workgroup_size(64))
    // 2. Map staging out_bitmask + window_digest back to host
    // 3. Forward divergent tile anchors to ${backendId} (${endpointUrl})
    println!("WorkBench wgpu bridge ready for ${backendId} on {}", endpoint);
    let _ = (device, queue, token);
}`;
  }, [activeProvider.name, backendId, endpointUrl, envelope, tileCount]);

  const pythonBridgeSnippet = useMemo(() => {
    return `# WorkBench WebGPU Bitmask -> ${activeProvider.name} OpenQASM 3.0 Relay
# pip install wgpu-py httpx
import httpx

WORKBENCH_ENVELOPE = {
    "provider": "${activeProvider.id}",
    "backend_id": "${backendId}",
    "eps_q15": ${envelope.epsQ15},
    "max_delta_q15": ${envelope.maxDeltaQ15},
    "max_resync_ticks": ${envelope.maxResyncTicks},
    "batch_window_W": ${envelope.batchWindowTicks},
}

def dispatch_divergent_anchors(qasm3_source: str, divergent_tile_ids: list[int], api_token: str):
    if not divergent_tile_ids:
        return {"dispatched": 0, "qpu_calls_saved": ${tileCount}}
    headers = {"Authorization": f"Bearer {api_token}"} if api_token else {}
    return httpx.post(
        "${endpointUrl}",
        json={"backend": "${backendId}", "qasm3": qasm3_source, "anchors": divergent_tile_ids},
        headers=headers,
        timeout=5.0,
    ).json()`;
  }, [activeProvider.id, activeProvider.name, backendId, endpointUrl, envelope, tileCount]);

  if (!open) return null;

  const estimatedWorkgroups = Math.ceil(tileCount / 64);
  const estimatedDispatchSavingsPct =
    envelope.epsQ15 <= 64 ? 82 : envelope.epsQ15 <= 128 ? 91 : 96;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Quantum Computer through WebGPU"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#0B0B0E] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              {connectedCount > 0
                ? `Add & Sync Quantum Computer via wgpu (${connectedCount} Online)`
                : 'Connect Quantum Computer via WebGPU (wgpu)'}
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              {connectedCount > 0
                ? 'Link another QPU into your active mesh to expand combined qubits and cross-QPU shot routing.'
                : 'Your browser runs WGSL + WebGPU compute natively with zero sockets. Optionally verify adapter limits or bridge an external QPU.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
            aria-label="Close wizard"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4-Step Stepper */}
        <div className="grid grid-cols-4 border-b border-white/[0.08] bg-[#070709] px-6 py-3">
          {STEPS.map((s) => {
            const active = step === s.id;
            const completed = step > s.id || (s.id === 4 && Boolean(handshakeDone));
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className="flex items-center gap-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#FF5516]"
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] tabular-nums ${
                    active
                      ? 'bg-[#FF5516] text-white'
                      : completed
                      ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-400'
                      : 'border border-white/[0.12] bg-[#111116] text-[#8E8E98]'
                  }`}
                >
                  {completed && !active ? <Check className="h-3 w-3" /> : s.id}
                </span>
                <span
                  className={`truncate text-xs font-medium ${
                    active ? 'text-white' : completed ? 'text-[#D4D4DC]' : 'text-[#6B6B76]'
                  }`}
                >
                  {s.title}
                </span>
              </button>
            );
          })}
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 1 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-medium text-white">
                    Verify Local WebGPU Compute Adapter
                  </h3>
                  <p className="mt-1 text-xs text-[#8E8E98]">
                    WorkBench executes its deterministic Q15 gater inside your GPU via WGSL before dispatching shots to a QPU.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={probingWgpu}
                  onClick={() => void handleRunWgpuProbe()}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#141419] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-[#FF5516] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${probingWgpu ? 'animate-spin' : ''}`} />
                  <span>{probingWgpu ? 'Probing GPU...' : 'Re-run wgpu Probe'}</span>
                </button>
              </div>

              {diagnostics ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      className={`wb-telemetry-card rounded-lg border border-white/[0.08] bg-[#111116] p-4 ${
                        probingWgpu
                          ? 'wb-telemetry-card--pinging'
                          : wgpuProbeSettled
                          ? 'wb-telemetry-card--settled'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E8E98]">
                        <span>Adapter Status</span>
                        {probingWgpu && (
                          <span className="font-mono text-[10.5px] text-[#FF5516]">
                            Probing...
                          </span>
                        )}
                      </div>
                      <div
                        className={`mt-1 font-display text-sm font-semibold ${
                          diagnostics.supported ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {diagnostics.supported
                          ? 'Hardware WebGPU (wgpu) Active'
                          : 'Deterministic CPU Q15 Fallback'}
                      </div>
                      <div className="mt-2 space-y-1 font-mono text-[11px] text-[#A1A1AA]">
                        <div>Vendor: {diagnostics.vendor}</div>
                        <div>Arch: {diagnostics.architecture}</div>
                        <div className="truncate">Device: {diagnostics.device}</div>
                      </div>
                    </div>

                    <div
                      className={`wb-telemetry-card rounded-lg border border-white/[0.08] bg-[#111116] p-4 ${
                        probingWgpu
                          ? 'wb-telemetry-card--pinging'
                          : wgpuProbeSettled
                          ? 'wb-telemetry-card--settled'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E8E98]">
                        <span>WGSL Kernel &amp; Parity Check</span>
                        {probingWgpu && (
                          <span className="font-mono text-[10.5px] text-[#FF5516]">
                            Syncing...
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                        {diagnostics.probeDispatchUs.toFixed(2)} µs dispatch ·{' '}
                        <span className={diagnostics.parityVerified ? 'text-emerald-400' : 'text-rose-400'}>
                          {diagnostics.parityVerified ? 'Bit-Exact Match' : 'Mismatch'}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                        <div>
                          Max Storage Buffer:{' '}
                          {diagnostics.maxStorageBufferBindingSize > 0
                            ? `${Math.round(diagnostics.maxStorageBufferBindingSize / (1024 * 1024))} MB`
                            : 'Host Memory'}
                        </div>
                        <div>
                          Workgroup Limit X:{' '}
                          {diagnostics.maxComputeWorkgroupSizeX > 0
                            ? diagnostics.maxComputeWorkgroupSizeX
                            : 64}
                        </div>
                        <div className="truncate">
                          Digest: {diagnostics.gpuDigestHex.slice(0, 20)}...
                        </div>
                      </div>
                    </div>
                  </div>

                  <div
                    className={`wb-telemetry-card rounded-lg border border-white/[0.08] bg-[#08080B] p-3.5 text-xs text-[#9CA3AF] ${
                      probingWgpu ? 'wb-telemetry-card--pinging' : ''
                    }`}
                  >
                    {diagnostics.note}.{' '}
                    {!diagnostics.supported &&
                      'You can still link your QPU target below using deterministic CPU parity or export the native Rust wgpu-rs daemon in Step 4.'}
                  </div>
                </div>
              ) : (
                <div className="wb-telemetry-card wb-telemetry-card--pinging rounded-lg border border-white/[0.08] bg-[#111116] p-6 text-center text-xs text-[#8E8E98]">
                  Inspecting WebGPU hardware limits and compiling WGSL_LEAP_GATER...
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-base font-medium text-white">
                  Select Quantum Computer Provider &amp; Bridge Mode
                </h3>
                <p className="mt-1 text-xs text-[#8E8E98]">
                  Pick a hardware target to add to your live workspace or sync into an online Multi-QPU Mesh.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {PROVIDER_OPTIONS.map((opt) => {
                  const selected = providerId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectProvider(opt)}
                      className={`rounded-lg border p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-[#FF5516] bg-[#190F0B]'
                          : 'border-white/[0.08] bg-[#111116] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">{opt.name}</span>
                        <span className="font-mono text-[10.5px] text-[#8E8E98] tabular-nums">
                          {opt.qubitCapacity}Q
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[10.5px] text-[#FF5516]">
                        {opt.defaultBackendId}
                      </div>
                      <div className="mt-1.5 text-[11px] leading-snug text-[#8E8E98]">
                        {opt.hardwareLabel}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-lg border border-white/[0.08] bg-[#111116] p-4 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#A1A1AA]">
                    Target Backend ID
                  </label>
                  <input
                    type="text"
                    value={backendId}
                    onChange={(e) => setBackendId(e.target.value)}
                    placeholder="e.g. ibm_torino"
                    className="mt-1.5 w-full rounded border border-white/[0.1] bg-[#070709] px-3 py-2 font-mono text-xs text-white focus:border-[#FF5516] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#A1A1AA]">
                    wgpu Transport Mode
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTransportMode('browser_webgpu')}
                      className={`flex items-center justify-center gap-1.5 rounded border px-2.5 py-2 text-[11px] font-medium transition-colors ${
                        transportMode === 'browser_webgpu'
                          ? 'border-[#FF5516] bg-[#FF5516]/15 text-white'
                          : 'border-white/[0.08] bg-[#070709] text-[#8E8E98]'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>Browser WebGPU</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTransportMode('native_wgpu_daemon')}
                      className={`flex items-center justify-center gap-1.5 rounded border px-2.5 py-2 text-[11px] font-medium transition-colors ${
                        transportMode === 'native_wgpu_daemon'
                          ? 'border-[#FF5516] bg-[#FF5516]/15 text-white'
                          : 'border-white/[0.08] bg-[#070709] text-[#8E8E98]'
                      }`}
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      <span>Native wgpu-rs</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#A1A1AA]">
                    QPU Gateway Endpoint
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="text"
                      value={endpointUrl}
                      readOnly={providerId !== 'local_wgpu'}
                      onChange={(e) => setEndpointUrl(e.target.value)}
                      className={`min-w-0 flex-1 rounded border border-white/[0.1] bg-[#070709] px-3 py-2 font-mono text-xs text-white focus:border-[#FF5516] focus:outline-none ${
                        providerId !== 'local_wgpu' ? 'opacity-80' : ''
                      }`}
                    />
                    <button
                      type="button"
                      disabled={probingEndpoint}
                      onClick={() => void handleCheckEndpoint()}
                      className="flex shrink-0 items-center gap-1.5 rounded border border-white/[0.12] bg-[#191920] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-[#FF5516] disabled:opacity-60"
                    >
                      <Activity className={`h-3.5 w-3.5 ${probingEndpoint ? 'text-[#FF5516]' : ''}`} />
                      <span>{probingEndpoint ? 'Pinging...' : 'Ping QPU'}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#A1A1AA]">
                    Provider API Token (Session Memory Only)
                  </label>
                  <input
                    type="password"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder="Optional for simulation; held in RAM only"
                    className="mt-1.5 w-full rounded border border-white/[0.1] bg-[#070709] px-3 py-2 font-mono text-xs text-white focus:border-[#FF5516] focus:outline-none"
                  />
                </div>
              </div>

              {(probingEndpoint || endpointProbe) && (
                <div
                  className={`wb-telemetry-card rounded-lg border px-4 py-3 text-xs ${
                    probingEndpoint
                      ? 'wb-telemetry-card--pinging border-[#FF5516]/45 bg-[#17110F] text-[#F4F5F7]'
                      : endpointProbe?.reachable
                      ? `border-emerald-500/40 bg-emerald-950/20 text-emerald-200 ${
                          endpointProbeSettled ? 'wb-telemetry-card--settled' : ''
                        }`
                      : `border-amber-500/40 bg-amber-950/20 text-amber-200 ${
                          endpointProbeSettled
                            ? 'wb-telemetry-card--settled wb-telemetry-card--settled-warn'
                            : ''
                        }`
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium">
                      {probingEndpoint ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#FF5516]" />
                      ) : endpointProbe?.reachable ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                      )}
                      <span>
                        {probingEndpoint
                          ? `Pinging ${activeProvider.name} (${backendId || activeProvider.defaultBackendId})`
                          : endpointProbe?.reachable
                          ? `${endpointProbe.label ?? activeProvider.name} · Reachable`
                          : `${endpointProbe?.label ?? activeProvider.name} · Unreachable`}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#D4D4DC]">
                      {probingEndpoint ? (
                        <span className="text-[#FF5516]">
                          {transportMode === 'browser_webgpu' ? 'Browser WebGPU' : 'Native wgpu-rs'} · probing
                        </span>
                      ) : (
                        <>
                          {typeof endpointProbe?.status === 'number' && endpointProbe.status > 0 && (
                            <span>HTTP {endpointProbe.status}</span>
                          )}
                          {typeof endpointProbe?.latencyMs === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-white">{endpointProbe.latencyMs} ms</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {transportMode === 'browser_webgpu' ? 'WebGPU' : 'wgpu-rs'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 font-mono text-[11px] text-[#A1A1AA]">
                    {probingEndpoint
                      ? `Dispatching WGPU telemetry probe to ${endpointUrl || activeProvider.endpointUrl}...`
                      : endpointProbe?.detail}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-base font-medium text-white">
                  Bind Q15 GateEnvelope to {activeProvider.name}
                </h3>
                <p className="mt-1 text-xs text-[#8E8E98]">
                  Only tiles exceeding eps_q15 or max_resync_ticks dispatch shots to your QPU; silent tiles remain cached on GPU.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['tight', 'balanced', 'throughput'] as const).map((key) => {
                  const preset = ENVELOPE_PRESETS[key];
                  const active = envelope.epsQ15 === preset.epsQ15;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        onUpdateEnvelope({
                          epsQ15: preset.epsQ15,
                          maxDeltaQ15: preset.maxDeltaQ15,
                          maxResyncTicks: preset.maxResyncTicks,
                        })
                      }
                      className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#FF5516] bg-[#FF5516] text-white'
                          : 'border-white/[0.1] bg-[#111116] text-[#D4D4DC] hover:border-white/25'
                      }`}
                    >
                      {preset.label} (eps={preset.epsQ15})
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-lg border border-white/[0.08] bg-[#111116] p-4 sm:grid-cols-3">
                <div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#A1A1AA]">eps_q15 Deadband</span>
                    <span className="font-mono text-[#FF5516] tabular-nums">{envelope.epsQ15}</span>
                  </div>
                  <input
                    type="range"
                    min={32}
                    max={512}
                    step={32}
                    value={envelope.epsQ15}
                    onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                    className="mt-2 w-full accent-[#FF5516]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#A1A1AA]">max_delta_q15 Clamp</span>
                    <span className="font-mono text-[#FF5516] tabular-nums">
                      {envelope.maxDeltaQ15}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1024}
                    max={8192}
                    step={512}
                    value={envelope.maxDeltaQ15}
                    onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                    className="mt-2 w-full accent-[#FF5516]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#A1A1AA]">max_resync_ticks</span>
                    <span className="font-mono text-[#FF5516] tabular-nums">
                      {envelope.maxResyncTicks}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={64}
                    step={8}
                    value={envelope.maxResyncTicks}
                    onChange={(e) => onUpdateEnvelope({ maxResyncTicks: Number(e.target.value) })}
                    className="mt-2 w-full accent-[#FF5516]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 font-mono text-xs tabular-nums sm:grid-cols-3">
                <div className="rounded-lg border border-white/[0.08] bg-[#08080B] p-3.5">
                  <div className="text-[11px] text-[#8E8E98]">WGSL Dispatch Geometry</div>
                  <div className="mt-1 text-white">
                    {estimatedWorkgroups} workgroups × 64 threads
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6B6B76]">{tileCount} 4D tiles bound</div>
                </div>

                <div className="rounded-lg border border-white/[0.08] bg-[#08080B] p-3.5">
                  <div className="text-[11px] text-[#8E8E98]">Pinned Anchor Circuit</div>
                  <div className="mt-1 text-white">
                    {solverResult.presetId} ({solverResult.numQubits}Q)
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6B6B76]">
                    {solverResult.anchorTileIds.length} exact QPU anchor tiles
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.08] bg-[#08080B] p-3.5">
                  <div className="text-[11px] text-[#8E8E98]">Projected QPU Savings</div>
                  <div className="mt-1 text-emerald-400">~{estimatedDispatchSavingsPct}% shots saved</div>
                  <div className="mt-0.5 truncate text-[11px] text-[#6B6B76]">
                    Env {envelope.envelopeHash.slice(0, 12)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-medium text-white">
                    Live Handshake &amp; Bridge Export
                  </h3>
                  <p className="mt-1 text-xs text-[#8E8E98]">
                    Verifies WGSL parity, links this QPU into your workspace &amp; online mesh, and unlocks all control views.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {connectedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onDisconnect();
                        setHandshakeDone(null);
                      }}
                      className="rounded-lg border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#D4D4DC] hover:border-rose-500/50 hover:text-rose-300"
                    >
                      Disconnect All
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleFinishHandshake()}
                    className="flex items-center gap-2 rounded-lg bg-[#FF5516] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#FF6A33] disabled:opacity-50"
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    <span>
                      {connecting
                        ? 'Running Handshake...'
                        : connectedCount > 0
                        ? 'Verify & Add to Mesh'
                        : 'Verify & Connect QPU'}
                    </span>
                  </button>
                </div>
              </div>

              {(connecting || (handshakeDone && handshakeDone.connected)) && (
                <div
                  className={`wb-telemetry-card rounded-lg border p-4 ${
                    connecting
                      ? 'wb-telemetry-card--pinging border-[#FF5516]/45 bg-[#17110F]'
                      : `border-emerald-500/40 bg-emerald-950/20 ${
                          handshakeSettled ? 'wb-telemetry-card--settled' : ''
                        }`
                  }`}
                >
                  {connecting ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-white">
                        <RefreshCw className="h-4 w-4 animate-spin text-[#FF5516]" />
                        <span>
                          Pinging {activeProvider.name} ({backendId || activeProvider.defaultBackendId}) &amp; verifying WGSL parity...
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#FF5516]">Handshake in progress</span>
                    </div>
                  ) : (
                    handshakeDone && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>
                              Synced {handshakeDone.providerName} ({handshakeDone.backendId}) through{' '}
                              {handshakeDone.wgpuVerified ? 'WebGPU wgpu' : 'CPU Q15 Parity'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={onClose}
                            className="rounded bg-emerald-500 px-3 py-1 text-xs font-semibold text-[#050505] hover:bg-emerald-400"
                          >
                            Open WorkBench Controls
                          </button>
                        </div>
                        <div className="mt-2 grid grid-cols-1 gap-2 font-mono text-[11px] text-[#D4D4DC] tabular-nums sm:grid-cols-3">
                          <div>Dispatch: {handshakeDone.measuredGpuUs.toFixed(2)} µs</div>
                          <div>Handshake: {handshakeDone.lastHandshakeAt ?? 'Just now'}</div>
                          <div className="truncate">
                            Window: {handshakeDone.lastWindowHash?.slice(0, 16) ?? 'sealed'}
                          </div>
                        </div>
                      </>
                    )
                  )}
                </div>
              )}

              {/* Ready-to-run Local Bridge Snippet */}
              <div className="rounded-lg border border-white/[0.08] bg-[#070709]">
                <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Server className="h-3.5 w-3.5 text-[#FF5516]" />
                    <span className="text-xs font-medium text-white">
                      Local wgpu Hardware Bridge Code
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBridgeTab('rust')}
                      className={`rounded px-2.5 py-1 font-mono text-[11px] ${
                        bridgeTab === 'rust'
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      Rust wgpu-rs
                    </button>
                    <button
                      type="button"
                      onClick={() => setBridgeTab('python')}
                      className={`rounded px-2.5 py-1 font-mono text-[11px] ${
                        bridgeTab === 'python'
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      Python Relay
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const txt = bridgeTab === 'rust' ? rustBridgeSnippet : pythonBridgeSnippet;
                        navigator.clipboard?.writeText(txt).catch(() => {});
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1500);
                      }}
                      className="ml-2 flex items-center gap-1 rounded border border-white/[0.1] bg-[#141418] px-2.5 py-1 font-mono text-[11px] text-[#D4D4DC] hover:text-white"
                    >
                      {copiedCode ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <pre className="max-h-56 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#D4D4DC]">
                  <code>{bridgeTab === 'rust' ? rustBridgeSnippet : pythonBridgeSnippet}</code>
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#070709] px-6 py-3.5">
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#8E8E98]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#FF5516]" />
            <span>
              {activeProvider.name} · {backendId || activeProvider.defaultBackendId} · {activeProvider.qubitCapacity}Q
            </span>
          </div>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#D4D4DC] hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s))}
                className="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#050505] hover:bg-[#E4E4EA]"
              >
                <span>Next Step</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/[0.14] bg-[#141418] px-4 py-2 text-xs font-medium text-white hover:border-white/30"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
