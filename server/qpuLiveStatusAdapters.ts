/**
 * Multi-vendor public QPU status adapters (no API key needed).
 *
 * Complements `server/ionqLiveStatus.ts` by querying public status feeds for
 * IBM Quantum, Rigetti QCS, D-Wave Leap, Quantinuum, AWS Braket, and QuEra.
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
  | 'quera';

export interface VendorLiveStatus {
  providerId: LiveAdapterProviderId;
  providerLabel: string;
  indicator: 'none' | 'minor' | 'major' | 'critical' | 'maintenance' | 'unknown';
  description: string;
  degraded: boolean;
  available: boolean;
  calibrating: boolean;
  componentStates: Map<string, { status: string; degraded: boolean }>;
  fetchedAtMs: number;
}

export interface MultiVendorLiveStatusSnapshot {
  providers: Map<LiveAdapterProviderId, VendorLiveStatus>;
  fetchedAtMs: number;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const PROVIDER_FEEDS: ReadonlyArray<{
  providerId: LiveAdapterProviderId;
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

  const componentStates = new Map<string, { status: string; degraded: boolean }>();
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

  const componentStates = new Map<string, { status: string; degraded: boolean }>();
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
} {
  const needles = [backendId?.toLowerCase() ?? '', nodeName.toLowerCase()]
    .map((s) => s.replace(/[^a-z0-9]+/g, ' ').trim())
    .filter((s) => s.length >= 3);

  for (const [compName, comp] of vendor.componentStates.entries()) {
    const normComp = compName.replace(/[^a-z0-9]+/g, ' ').trim();
    if (needles.some((n) => normComp.includes(n) || n.includes(normComp))) {
      if (comp.status === 'major_outage') {
        return { nodeStatus: 'offline', rawStatus: comp.status, degraded: true };
      }
      if (comp.status === 'under_maintenance') {
        return { nodeStatus: 'calibrating', rawStatus: comp.status, degraded: false };
      }
      if (comp.status === 'degraded_performance' || comp.status === 'partial_outage') {
        return { nodeStatus: 'degraded', rawStatus: comp.status, degraded: true };
      }
      return { nodeStatus: 'online', rawStatus: comp.status, degraded: false };
    }
  }

  if (!vendor.available) {
    return { nodeStatus: 'offline', rawStatus: vendor.description, degraded: true };
  }
  if (vendor.calibrating) {
    return { nodeStatus: 'calibrating', rawStatus: vendor.description, degraded: false };
  }
  if (vendor.degraded) {
    return { nodeStatus: 'degraded', rawStatus: vendor.description, degraded: true };
  }
  return { nodeStatus: 'online', rawStatus: vendor.description, degraded: false };
}

async function fetchOne(
  feed: (typeof PROVIDER_FEEDS)[number],
  fetcher: Fetcher,
): Promise<VendorLiveStatus | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(feed.url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WorkBenchQ/1.0 (+https://workbenchq.ai.studio)',
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.length > 512_000) return null;
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    const json = JSON.parse(trimmed) as unknown;
    if (feed.format === 'aws_health') {
      return parseAwsBraketHealthFeed(json, feed.providerLabel, Date.now());
    }
    return parseStatuspageSummary(json, feed.providerId, feed.providerLabel, Date.now());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function refresh(fetcher: Fetcher): Promise<void> {
  lastAttemptMs = Date.now();
  const results = await Promise.all(PROVIDER_FEEDS.map((feed) => fetchOne(feed, fetcher)));
  const merged = new Map<LiveAdapterProviderId, VendorLiveStatus>(snapshot?.providers ?? []);
  let updatedAny = false;
  for (const item of results) {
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
