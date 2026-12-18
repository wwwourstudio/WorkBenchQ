/**
 * Multi-vendor QPU status adapters (public status feeds + authenticated live APIs).
 *
 * Complements `server/ionqLiveStatus.ts` by querying:
 * - Authenticated live vendor APIs when server secrets are configured in `process.env`:
 *     - IBM Quantum Runtime (`IBM_QUANTUM_API_TOKEN`) -> real per-backend status & pending_jobs queue
 *     - Amazon Braket (`AWS_BRAKET_API_TOKEN`) -> live Braket device status endpoint
 *     - Google Quantum AI (`GOOGLE_QUANTUM_API_KEY`) -> live Quantum Engine processor status
 * - Public Statuspage / AWS Health feeds (no API key needed) as automatic fallback for
 *   IBM, Rigetti, D-Wave, Quantinuum, AWS Braket, and QuEra.
 *
 * Every fetch is timeout-bounded (4 s), cached for 60 s, and fail-safe: a slow
 * or unreachable provider never blocks a response and leaves those fleet rows
 * honestly labeled `dataSource: 'modeled'`.
 */

export type LiveAdapterProviderId =
  | 'ibm'
  | 'rigetti'
  | 'dwave'
  | 'quantinuum'
  | 'aws_braket'
  | 'quera'
  | 'google_quantum';

export interface VendorComponentState {
  status: string;
  degraded: boolean;
  pendingJobs?: number | null;
}

export interface VendorLiveStatus {
  providerId: LiveAdapterProviderId;
  providerLabel: string;
  sourceKind: 'live_api' | 'public_status';
  indicator: 'none' | 'minor' | 'major' | 'critical' | 'maintenance' | 'unknown';
  description: string;
  degraded: boolean;
  available: boolean;
  calibrating: boolean;
  componentStates: Map<string, VendorComponentState>;
  fetchedAtMs: number;
}

export interface MultiVendorLiveStatusSnapshot {
  providers: Map<LiveAdapterProviderId, VendorLiveStatus>;
  fetchedAtMs: number;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const PROVIDER_FEEDS: ReadonlyArray<{
  providerId: Exclude<LiveAdapterProviderId, 'google_quantum'>;
  providerLabel: string;
  url: string;
  format: 'statuspage_v2' | 'aws_health';
}> = [
  {
    providerId: 'ibm',
    providerLabel: 'IBM Quantum Status',
    url: 'https://status.quantum.ibm.com/api/v2/summary.json',
    format: 'statuspage_v2',
  },
  {
    providerId: 'rigetti',
    providerLabel: 'Rigetti QCS Status',
    url: 'https://status.rigetti.com/api/v2/summary.json',
    format: 'statuspage_v2',
  },
  {
    providerId: 'dwave',
    providerLabel: 'D-Wave Leap Status',
    url: 'https://status.dwavesys.com/api/v2/summary.json',
    format: 'statuspage_v2',
  },
  {
    providerId: 'quantinuum',
    providerLabel: 'Quantinuum Nexus Status',
    url: 'https://status.quantinuum.com/api/v2/summary.json',
    format: 'statuspage_v2',
  },
  {
    providerId: 'aws_braket',
    providerLabel: 'AWS Braket Health',
    url: 'https://health.aws.amazon.com/public/currentevents',
    format: 'aws_health',
  },
  {
    providerId: 'quera',
    providerLabel: 'QuEra Aquila Status',
    url: 'https://status.quera.com/api/v2/summary.json',
    format: 'statuspage_v2',
  },
];

const REFRESH_MS = 60_000;
const TIMEOUT_MS = 4_000;

let snapshot: MultiVendorLiveStatusSnapshot | null = null;
let inFlight: Promise<void> | null = null;
let lastAttemptMs = 0;

function readEnvToken(key: string): string {
  const val = process.env[key]?.trim() ?? '';
  return val.length >= 6 ? val : '';
}

/**
 * Parses an authenticated IBM Quantum Runtime `/runtime/backends` payload.
 */
export function parseIbmAuthenticatedBackends(
  raw: unknown,
  nowMs = Date.now(),
): VendorLiveStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { devices?: unknown[]; backends?: unknown[] };
  const list = Array.isArray(obj.devices)
    ? obj.devices
    : Array.isArray(obj.backends)
      ? obj.backends
      : Array.isArray(raw)
        ? (raw as unknown[])
        : null;
  if (!list || list.length === 0) return null;

  const componentStates = new Map<string, VendorComponentState>();
  let anyOnline = false;
  let anyDegraded = false;
  let calibratingCount = 0;

  for (const item of list.slice(0, 64)) {
    if (typeof item === 'string') {
      componentStates.set(item.toLowerCase().trim(), { status: 'operational', degraded: false });
      anyOnline = true;
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const b = item as {
      name?: unknown;
      backend_name?: unknown;
      status?: unknown;
      operational?: unknown;
      pending_jobs?: unknown;
      status_msg?: unknown;
    };
    const name = (typeof b.name === 'string' ? b.name : typeof b.backend_name === 'string' ? b.backend_name : '')
      .toLowerCase()
      .trim()
      .slice(0, 80);
    if (!name) continue;
    const rawStatus = typeof b.status === 'string'
      ? b.status.toLowerCase().trim()
      : b.operational === false
        ? 'major_outage'
        : 'operational';
    const pendingJobs = typeof b.pending_jobs === 'number' && Number.isFinite(b.pending_jobs)
      ? Math.max(0, Math.round(b.pending_jobs))
      : null;

    const normalized =
      rawStatus === 'online' || rawStatus === 'active' || rawStatus === 'operational'
        ? 'operational'
        : rawStatus.includes('maint') || rawStatus.includes('calib')
          ? 'under_maintenance'
          : rawStatus.includes('degrad') || rawStatus.includes('paused')
            ? 'degraded_performance'
            : 'major_outage';

    if (normalized === 'operational') anyOnline = true;
    if (normalized === 'degraded_performance') anyDegraded = true;
    if (normalized === 'under_maintenance') calibratingCount += 1;

    componentStates.set(name, {
      status: normalized,
      degraded: normalized !== 'operational',
      pendingJobs,
    });
  }

  if (componentStates.size === 0) return null;

  return {
    providerId: 'ibm',
    providerLabel: 'IBM Quantum Runtime API',
    sourceKind: 'live_api',
    indicator: !anyOnline ? 'major' : anyDegraded ? 'minor' : calibratingCount === componentStates.size ? 'maintenance' : 'none',
    description: `IBM Runtime API live (${componentStates.size} backends)`,
    degraded: anyDegraded,
    available: anyOnline,
    calibrating: !anyOnline && calibratingCount > 0,
    componentStates,
    fetchedAtMs: nowMs,
  };
}

/**
 * Parses an authenticated Amazon Braket devices response (JSON list of devices with deviceName/deviceStatus).
 */
export function parseAwsBraketAuthenticatedDevices(
  raw: unknown,
  nowMs = Date.now(),
): VendorLiveStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { devices?: unknown[] };
  const list = Array.isArray(obj.devices) ? obj.devices : Array.isArray(raw) ? (raw as unknown[]) : null;
  if (!list || list.length === 0) return null;

  const componentStates = new Map<string, VendorComponentState>();
  let anyOnline = false;
  let anyDegraded = false;

  for (const item of list.slice(0, 64)) {
    if (!item || typeof item !== 'object') continue;
    const d = item as {
      deviceName?: unknown;
      deviceArn?: unknown;
      deviceStatus?: unknown;
      queueDepth?: unknown;
    };
    const nameRaw =
      typeof d.deviceName === 'string'
        ? d.deviceName
        : typeof d.deviceArn === 'string'
          ? d.deviceArn.split('/').pop() ?? ''
          : '';
    const key = nameRaw.toLowerCase().trim().slice(0, 80);
    if (!key) continue;
    const rawSt = typeof d.deviceStatus === 'string' ? d.deviceStatus.toUpperCase().trim() : 'ONLINE';
    const normalized =
      rawSt === 'ONLINE'
        ? 'operational'
        : rawSt === 'RETIRED' || rawSt === 'OFFLINE'
          ? 'major_outage'
          : 'degraded_performance';
    if (normalized === 'operational') anyOnline = true;
    else anyDegraded = true;
    const pendingJobs =
      typeof d.queueDepth === 'number' && Number.isFinite(d.queueDepth)
        ? Math.max(0, Math.round(d.queueDepth))
        : null;
    componentStates.set(key, { status: normalized, degraded: normalized !== 'operational', pendingJobs });
  }

  if (componentStates.size === 0) return null;

  return {
    providerId: 'aws_braket',
    providerLabel: 'AWS Braket Live API',
    sourceKind: 'live_api',
    indicator: !anyOnline ? 'major' : anyDegraded ? 'minor' : 'none',
    description: `AWS Braket API live (${componentStates.size} devices)`,
    degraded: anyDegraded,
    available: anyOnline,
    calibrating: false,
    componentStates,
    fetchedAtMs: nowMs,
  };
}

/**
 * Parses an authenticated Google Quantum Engine `/processors` payload.
 */
export function parseGoogleQuantumProcessors(
  raw: unknown,
  nowMs = Date.now(),
): VendorLiveStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { quantumProcessors?: unknown[]; processors?: unknown[] };
  const list = Array.isArray(obj.quantumProcessors)
    ? obj.quantumProcessors
    : Array.isArray(obj.processors)
      ? obj.processors
      : Array.isArray(raw)
        ? (raw as unknown[])
        : null;
  if (!list || list.length === 0) return null;

  const componentStates = new Map<string, VendorComponentState>();
  let anyOnline = false;
  let anyDegraded = false;
  let calibrating = false;

  for (const item of list.slice(0, 32)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as { name?: unknown; health?: unknown; status?: unknown };
    const nameRaw = typeof p.name === 'string' ? p.name.split('/').pop() ?? p.name : '';
    const key = nameRaw.toLowerCase().trim().slice(0, 80);
    if (!key) continue;
    const health = String(p.health ?? p.status ?? 'OK').toUpperCase().trim();
    const normalized =
      health === 'OK' || health === 'ONLINE' || health === 'OPERATIONAL'
        ? 'operational'
        : health === 'CALIBRATING' || health === 'MAINTENANCE'
          ? 'under_maintenance'
          : health === 'DOWN' || health === 'OFFLINE'
            ? 'major_outage'
            : 'degraded_performance';
    if (normalized === 'operational') anyOnline = true;
    if (normalized === 'degraded_performance') anyDegraded = true;
    if (normalized === 'under_maintenance') calibrating = true;
    componentStates.set(key, { status: normalized, degraded: normalized !== 'operational' });
  }

  if (componentStates.size === 0) return null;

  return {
    providerId: 'google_quantum',
    providerLabel: 'Google Quantum Engine API',
    sourceKind: 'live_api',
    indicator: !anyOnline ? 'major' : anyDegraded ? 'minor' : calibrating ? 'maintenance' : 'none',
    description: `Google Quantum Engine live (${componentStates.size} processors)`,
    degraded: anyDegraded,
    available: anyOnline,
    calibrating: !anyOnline && calibrating,
    componentStates,
    fetchedAtMs: nowMs,
  };
}

/**
 * Defensively parses a standard Atlassian Statuspage `/api/v2/summary.json` payload.
 * Returns null if the shape is unrecognizable.
 */
export function parseStatuspageSummary(
  raw: unknown,
  providerId: LiveAdapterProviderId,
  providerLabel: string,
  nowMs = Date.now(),
): VendorLiveStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    status?: { indicator?: unknown; description?: unknown };
    components?: unknown[];
  };
  if (!obj.status || typeof obj.status !== 'object') return null;
  const rawIndicator = typeof obj.status.indicator === 'string' ? obj.status.indicator.toLowerCase().trim() : '';
  const indicator: VendorLiveStatus['indicator'] =
    rawIndicator === 'none' ||
    rawIndicator === 'minor' ||
    rawIndicator === 'major' ||
    rawIndicator === 'critical' ||
    rawIndicator === 'maintenance'
      ? rawIndicator
      : 'unknown';
  if (indicator === 'unknown' && typeof obj.status.description !== 'string') return null;

  const description =
    typeof obj.status.description === 'string' && obj.status.description.trim()
      ? obj.status.description.trim().slice(0, 120)
      : indicator === 'none'
        ? 'All Systems Operational'
        : indicator;

  const componentStates = new Map<string, VendorComponentState>();
  if (Array.isArray(obj.components)) {
    for (const item of obj.components.slice(0, 80)) {
      if (!item || typeof item !== 'object') continue;
      const c = item as { name?: unknown; status?: unknown };
      if (typeof c.name !== 'string' || typeof c.status !== 'string') continue;
      const key = c.name.toLowerCase().trim().slice(0, 80);
      const st = c.status.toLowerCase().trim().slice(0, 40);
      componentStates.set(key, {
        status: st,
        degraded: st !== 'operational',
      });
    }
  }

  const degraded = indicator === 'minor' || indicator === 'major';
  const calibrating = indicator === 'maintenance';
  const available = indicator !== 'critical';

  return {
    providerId,
    providerLabel,
    sourceKind: 'public_status',
    indicator,
    description,
    degraded,
    available,
    calibrating,
    componentStates,
    fetchedAtMs: nowMs,
  };
}

/**
 * Defensively parses the AWS Health public currentevents JSON feed (an array of active events)
 * and extracts Amazon Braket / Quantum service impact. Also falls back to Statuspage v2 shape.
 */
export function parseAwsBraketHealthFeed(
  raw: unknown,
  providerLabel = 'AWS Braket Health',
  nowMs = Date.now(),
): VendorLiveStatus | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return parseStatuspageSummary(raw, 'aws_braket', providerLabel, nowMs);
  }
  if (!Array.isArray(raw)) return null;

  const componentStates = new Map<string, VendorComponentState>();
  let worstIndicator: VendorLiveStatus['indicator'] = 'none';
  let worstDescription = 'Amazon Braket Operational';

  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as {
      service_name?: unknown;
      service?: unknown;
      summary?: unknown;
      status?: unknown;
      region?: unknown;
    };
    const serviceText = `${typeof ev.service_name === 'string' ? ev.service_name : ''} ${
      typeof ev.service === 'string' ? ev.service : ''
    } ${typeof ev.summary === 'string' ? ev.summary : ''}`.toLowerCase();
    if (!serviceText.includes('braket') && !serviceText.includes('quantum')) continue;

    const statusStr = String(ev.status ?? '').toLowerCase().trim();
    const isResolved = statusStr === '0' || statusStr === 'resolved' || statusStr === 'closed';
    if (isResolved) continue;

    const isMajor =
      statusStr === '2' ||
      statusStr === '3' ||
      serviceText.includes('outage') ||
      serviceText.includes('unavailable') ||
      serviceText.includes('disruption');

    const compKey = (
      typeof ev.region === 'string' && ev.region.trim()
        ? `braket ${ev.region.trim().toLowerCase()}`
        : 'amazon braket'
    ).slice(0, 80);

    componentStates.set(compKey, {
      status: isMajor ? 'partial_outage' : 'degraded_performance',
      degraded: true,
    });

    if (isMajor) {
      worstIndicator = 'major';
    } else if (worstIndicator === 'none') {
      worstIndicator = 'minor';
    }

    if (typeof ev.summary === 'string' && ev.summary.trim()) {
      worstDescription = ev.summary.trim().slice(0, 120);
    } else {
      worstDescription = isMajor ? 'Amazon Braket Service Disruption' : 'Amazon Braket Degraded Performance';
    }
  }

  return {
    providerId: 'aws_braket',
    providerLabel,
    sourceKind: 'public_status',
    indicator: worstIndicator,
    description: worstDescription,
    degraded: worstIndicator === 'minor' || worstIndicator === 'major',
    available: true,
    calibrating: false,
    componentStates,
    fetchedAtMs: nowMs,
  };
}

/**
 * Resolves the effective live status for a specific QPU name/backend under a provider,
 * preferring an exact/substring component match if the provider publishes per-QPU components.
 */
export function resolveVendorNodeLiveStatus(
  vendor: VendorLiveStatus,
  nodeName: string,
  backendId?: string,
): {
  nodeStatus: 'online' | 'calibrating' | 'degraded' | 'offline';
  rawStatus: string;
  degraded: boolean;
  pendingJobs: number | null;
  sourceKind: 'live_api' | 'public_status';
} {
  const needles = [backendId?.toLowerCase() ?? '', nodeName.toLowerCase()]
    .map((s) => s.replace(/[^a-z0-9]+/g, ' ').trim())
    .filter((s) => s.length >= 3);

  for (const [compName, comp] of vendor.componentStates.entries()) {
    const normComp = compName.replace(/[^a-z0-9]+/g, ' ').trim();
    if (needles.some((n) => normComp.includes(n) || n.includes(normComp))) {
      const pendingJobs = typeof comp.pendingJobs === 'number' ? comp.pendingJobs : null;
      if (comp.status === 'major_outage') {
        return { nodeStatus: 'offline', rawStatus: comp.status, degraded: true, pendingJobs, sourceKind: vendor.sourceKind };
      }
      if (comp.status === 'under_maintenance') {
        return { nodeStatus: 'calibrating', rawStatus: comp.status, degraded: false, pendingJobs, sourceKind: vendor.sourceKind };
      }
      if (comp.status === 'degraded_performance' || comp.status === 'partial_outage') {
        return { nodeStatus: 'degraded', rawStatus: comp.status, degraded: true, pendingJobs, sourceKind: vendor.sourceKind };
      }
      return { nodeStatus: 'online', rawStatus: comp.status, degraded: false, pendingJobs, sourceKind: vendor.sourceKind };
    }
  }

  if (!vendor.available) {
    return { nodeStatus: 'offline', rawStatus: vendor.description, degraded: true, pendingJobs: null, sourceKind: vendor.sourceKind };
  }
  if (vendor.calibrating) {
    return { nodeStatus: 'calibrating', rawStatus: vendor.description, degraded: false, pendingJobs: null, sourceKind: vendor.sourceKind };
  }
  if (vendor.degraded) {
    return { nodeStatus: 'degraded', rawStatus: vendor.description, degraded: true, pendingJobs: null, sourceKind: vendor.sourceKind };
  }
  return { nodeStatus: 'online', rawStatus: vendor.description, degraded: false, pendingJobs: null, sourceKind: vendor.sourceKind };
}

async function fetchJsonBounded(
  url: string,
  headers: Record<string, string>,
  fetcher: Fetcher,
): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(url, {
      signal: controller.signal,
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WorkBenchQ/1.0 (+https://workbenchq.ai.studio)',
        ...headers,
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.length > 512_000) return null;
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAuthenticatedVendorStatus(
  providerId: 'ibm' | 'aws_braket' | 'google_quantum',
  fetcher: Fetcher,
): Promise<VendorLiveStatus | null> {
  if (providerId === 'ibm') {
    const token = readEnvToken('IBM_QUANTUM_API_TOKEN');
    if (!token) return null;
    const json = await fetchJsonBounded(
      'https://api.quantum-computing.ibm.com/runtime/backends',
      { Authorization: `Bearer ${token}` },
      fetcher,
    );
    return parseIbmAuthenticatedBackends(json, Date.now());
  }

  if (providerId === 'aws_braket') {
    const token = readEnvToken('AWS_BRAKET_API_TOKEN');
    if (!token) return null;
    const region = process.env.AWS_BRAKET_REGION?.trim() || 'us-east-1';
    if (!/^[a-z0-9-]{4,24}$/.test(region)) return null;
    const json = await fetchJsonBounded(
      `https://braket.${region}.amazonaws.com/devices`,
      { Authorization: `Bearer ${token}` },
      fetcher,
    );
    return parseAwsBraketAuthenticatedDevices(json, Date.now());
  }

  if (providerId === 'google_quantum') {
    const token = readEnvToken('GOOGLE_QUANTUM_API_KEY');
    const projectId = process.env.GOOGLE_QUANTUM_PROJECT_ID?.trim() ?? '';
    if (!token || !projectId || !/^[a-z0-9-]{4,64}$/i.test(projectId)) return null;
    const json = await fetchJsonBounded(
      `https://quantum.googleapis.com/v1alpha1/projects/${encodeURIComponent(projectId)}/processors`,
      { Authorization: `Bearer ${token}` },
      fetcher,
    );
    return parseGoogleQuantumProcessors(json, Date.now());
  }

  return null;
}

async function fetchOne(
  feed: (typeof PROVIDER_FEEDS)[number],
  fetcher: Fetcher,
): Promise<VendorLiveStatus | null> {
  // Prefer authenticated live API for IBM and AWS Braket when keys are configured in server secrets
  if (feed.providerId === 'ibm' || feed.providerId === 'aws_braket') {
    const authed = await fetchAuthenticatedVendorStatus(feed.providerId, fetcher);
    if (authed) return authed;
  }

  const json = await fetchJsonBounded(feed.url, {}, fetcher);
  if (!json) return null;
  if (feed.format === 'aws_health') {
    return parseAwsBraketHealthFeed(json, feed.providerLabel, Date.now());
  }
  return parseStatuspageSummary(json, feed.providerId, feed.providerLabel, Date.now());
}

async function refresh(fetcher: Fetcher): Promise<void> {
  lastAttemptMs = Date.now();
  const [feedResults, googleResult] = await Promise.all([
    Promise.all(PROVIDER_FEEDS.map((feed) => fetchOne(feed, fetcher))),
    fetchAuthenticatedVendorStatus('google_quantum', fetcher),
  ]);
  const merged = new Map<LiveAdapterProviderId, VendorLiveStatus>(snapshot?.providers ?? []);
  let updatedAny = false;
  for (const item of [...feedResults, googleResult]) {
    if (item) {
      merged.set(item.providerId, item);
      updatedAny = true;
    }
  }
  if (updatedAny) {
    snapshot = { providers: merged, fetchedAtMs: Date.now() };
  }
}

function startRefreshIfDue(fetcher: Fetcher): void {
  if (!inFlight && Date.now() - lastAttemptMs >= REFRESH_MS) {
    inFlight = refresh(fetcher).finally(() => {
      inFlight = null;
    });
  }
}

export function getVendorKeyConfigStatus(): Record<'ibm' | 'aws_braket' | 'google_quantum' | 'ionq', boolean> {
  return {
    ibm: Boolean(readEnvToken('IBM_QUANTUM_API_TOKEN')),
    aws_braket: Boolean(readEnvToken('AWS_BRAKET_API_TOKEN')),
    google_quantum: Boolean(readEnvToken('GOOGLE_QUANTUM_API_KEY') && process.env.GOOGLE_QUANTUM_PROJECT_ID?.trim()),
    ionq: Boolean(readEnvToken('IONQ_API_KEY')),
  };
}

export function getMultiVendorLiveStatus(
  fetcher: Fetcher = (u, i) => fetch(u, i),
): MultiVendorLiveStatusSnapshot | null {
  if (process.env.QPU_LIVE_STATUS === 'off') return null;
  startRefreshIfDue(fetcher);
  return snapshot;
}

export async function primeMultiVendorLiveStatus(
  fetcher: Fetcher = (u, i) => fetch(u, i),
): Promise<MultiVendorLiveStatusSnapshot | null> {
  if (process.env.QPU_LIVE_STATUS === 'off') return null;
  startRefreshIfDue(fetcher);
  if (inFlight) await inFlight;
  return snapshot;
}

export function resetMultiVendorLiveStatusForTesting(): void {
  snapshot = null;
  inFlight = null;
  lastAttemptMs = 0;
}
