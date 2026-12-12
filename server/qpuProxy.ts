import crypto from 'crypto';
import express from 'express';
import { PAYG_TOKEN_PACKS, TIER_DEFINITIONS } from '../src/config/tiers.ts';
import {
  QPU_API_PAYOUT_PCT,
  QPU_CATALOG_SYSTEMS,
  QPU_SYSTEM_BY_ID,
  WORKBENCHQ_PLATFORM_FEE_PCT,
  computeCustomBundlePricing,
  computeRevenueSplitForSystems,
  solveJepaProblemToMesh,
} from '../src/engine/qpuCatalogAndPricing.ts';
import { runQuantumCircuitSolver } from '../src/engine/quantumSolver.ts';
import type {
  JepaRefinementMode,
  ModalityKind,
  QpuProviderId,
  SubscriptionTier,
  TokenPurchaseSettlementReceipt,
} from '../src/types/workbench.ts';
import { getSessionScope, signSandboxPayload } from './security.ts';

export interface QpuProviderAllowlistEntry {
  label: string;
  probeUrl: string;
  submitUrl?: string;
  defaultBackend: string;
  modality: ModalityKind;
  authScheme?: 'bearer' | 'apiKey';
  envKey?:
    | 'GOOGLE_QUANTUM_API_KEY'
    | 'IBM_QUANTUM_API_TOKEN'
    | 'QUANTINUUM_API_KEY'
    | 'IONQ_API_KEY'
    | 'QUERA_API_TOKEN'
    | 'RIGETTI_QCS_TOKEN'
    | 'IQM_RESONANCE_TOKEN'
    | 'PASQAL_API_TOKEN'
    | 'XANADU_API_KEY'
    | 'DWAVE_API_TOKEN'
    | 'AWS_BRAKET_API_TOKEN';
}

export function buildQpuProviderAllowlist(port: number): Record<QpuProviderId, QpuProviderAllowlistEntry> {
  return {
    google_quantum: {
      label: 'Google Quantum AI (Willow)',
      probeUrl: 'https://quantumai.google/',
      defaultBackend: 'google_willow_105q',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'GOOGLE_QUANTUM_API_KEY',
    },
    ibm: {
      label: 'IBM Quantum Runtime',
      probeUrl: 'https://quantum.ibm.com/',
      submitUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
      defaultBackend: 'ibm_torino',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'IBM_QUANTUM_API_TOKEN',
    },
    quantinuum: {
      label: 'Quantinuum System Model H2',
      probeUrl: 'https://www.quantinuum.com/',
      defaultBackend: 'quantinuum_h2_1',
      modality: 'trapped_ion_32q',
      authScheme: 'bearer',
      envKey: 'QUANTINUUM_API_KEY',
    },
    ionq: {
      label: 'IonQ Cloud API',
      probeUrl: 'https://api.ionq.co/',
      submitUrl: 'https://api.ionq.co/v0.3/jobs',
      defaultBackend: 'ionq.qpu.forte-1',
      modality: 'trapped_ion_32q',
      authScheme: 'apiKey',
      envKey: 'IONQ_API_KEY',
    },
    quera: {
      label: 'QuEra Computing',
      probeUrl: 'https://www.quera.com/',
      defaultBackend: 'quera.aquila',
      modality: 'neutral_atom_64q',
      authScheme: 'bearer',
      envKey: 'QUERA_API_TOKEN',
    },
    rigetti: {
      label: 'Rigetti QCS',
      probeUrl: 'https://qcs.rigetti.com/',
      defaultBackend: 'ankaa-3',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'RIGETTI_QCS_TOKEN',
    },
    iqm: {
      label: 'IQM Resonance',
      probeUrl: 'https://resonance.meetiqm.com/',
      defaultBackend: 'iqm_emerald_54q',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'IQM_RESONANCE_TOKEN',
    },
    pasqal: {
      label: 'Pasqal Cloud',
      probeUrl: 'https://www.pasqal.com/',
      defaultBackend: 'pasqal_fresnel_100q',
      modality: 'neutral_atom_64q',
      authScheme: 'bearer',
      envKey: 'PASQAL_API_TOKEN',
    },
    xanadu: {
      label: 'Xanadu Cloud',
      probeUrl: 'https://www.xanadu.ai/',
      defaultBackend: 'xanadu_borealis_216q',
      modality: 'neutral_atom_64q',
      authScheme: 'apiKey',
      envKey: 'XANADU_API_KEY',
    },
    dwave: {
      label: 'D-Wave Leap',
      probeUrl: 'https://cloud.dwavesys.com/',
      defaultBackend: 'dwave_advantage2_4400q',
      modality: 'superconducting_50q',
      authScheme: 'apiKey',
      envKey: 'DWAVE_API_TOKEN',
    },
    aws_braket: {
      label: 'Amazon Braket',
      probeUrl: 'https://aws.amazon.com/braket/',
      defaultBackend: 'braket_iqm_garnet',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'AWS_BRAKET_API_TOKEN',
    },
    local_wgpu: {
      label: 'Local WebGPU / Rust Rack',
      probeUrl: `http://localhost:${port}/api/health`,
      defaultBackend: 'wb_wgpu_50q',
      modality: 'superconducting_50q',
    },
  };
}

interface ServerQpuJob {
  sessionId: string;
  jobId: string;
  providerId: QpuProviderId;
  backendId: string;
  dialect: 'openqasm3' | 'cirq' | 'quil' | 'qir' | 'native';
  shots: number;
  createdAtMs: number;
  submittedAt: string;
  estimatedQueueSec: number;
  executionMode: 'dry_run_calibrated' | 'live_proxy_forwarded';
  riskScore: number;
  journalHash: string;
  expectationZ: number;
  topBitstring: string;
}

interface ServerSettlementRecord {
  sessionId: string;
  createdAtMs: number;
  receipt: TokenPurchaseSettlementReceipt;
  signature: string;
}

export function createQpuRouter(
  port: number,
  qpuRateLimiter: express.RequestHandler,
): express.Router {
  const router = express.Router();
  const allowlist = buildQpuProviderAllowlist(port);
  let qpuJobQueue: ServerQpuJob[] = [];
  let settlementLedger: ServerSettlementRecord[] = [];

  const isQpuProviderId = (value: string): value is QpuProviderId =>
    Object.prototype.hasOwnProperty.call(allowlist, value);

  const getServerQpuToken = (providerId: QpuProviderId): string => {
    const envKey = allowlist[providerId]?.envKey;
    if (!envKey) return '';
    const raw = process.env[envKey]?.trim() ?? '';
    return raw.length >= 4 ? raw : '';
  };

  const getConfiguredProviderMap = (): Record<QpuProviderId, boolean> => {
    const map = {} as Record<QpuProviderId, boolean>;
    for (const providerId of Object.keys(allowlist) as QpuProviderId[]) {
      map[providerId] = providerId === 'local_wgpu' ? true : Boolean(getServerQpuToken(providerId));
    }
    return map;
  };

  const sanitizeSystemIds = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw.slice(0, 12)) {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (clean && Object.prototype.hasOwnProperty.call(QPU_SYSTEM_BY_ID, clean) && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    }
    return out;
  };

  const recordSettlement = (
    sessionId: string,
    kind: TokenPurchaseSettlementReceipt['kind'],
    params: {
      packId?: string;
      tokensAmount: number;
      grossUsd: number;
      selectedSystemIds: string[];
      problemQuery?: string;
    },
  ): ServerSettlementRecord => {
    const nowMs = Date.now();
    const configuredMap = getConfiguredProviderMap();
    const split = computeRevenueSplitForSystems(
      params.grossUsd,
      params.tokensAmount,
      params.selectedSystemIds,
      configuredMap,
    );
    const settlementId = `stl_${crypto.randomBytes(6).toString('hex')}`;
    const basePayload = {
      settlementId,
      createdAtIso: new Date(nowMs).toISOString(),
      kind,
      packId: params.packId,
      tokensAmount: Math.max(1, Math.round(params.tokensAmount)),
      grossUsd: split.grossUsd,
      platformFeePct: split.platformFeePct,
      qpuApiPayoutPct: split.qpuApiPayoutPct,
      platformFeeUsd: split.platformFeeUsd,
      qpuApiPayoutUsd: split.qpuApiPayoutUsd,
      selectedSystemIds: params.selectedSystemIds,
      problemQuery: params.problemQuery,
      providerSplits: split.providerSplits,
    };
    const settlementHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(basePayload), 'utf8')
      .digest('hex')
      .slice(0, 24);
    const receipt: TokenPurchaseSettlementReceipt = {
      ...basePayload,
      settlementHash,
    };
    const signature = signSandboxPayload(receipt as unknown as Record<string, unknown>);
    const entry: ServerSettlementRecord = {
      sessionId,
      createdAtMs: nowMs,
      receipt,
      signature,
    };
    const oneDayAgo = nowMs - 86_400_000;
    settlementLedger = [entry, ...settlementLedger.filter((s) => s.createdAtMs > oneDayAgo)].slice(0, 300);
    return entry;
  };

  router.get('/providers', qpuRateLimiter, (_req, res) => {
    const providers = (Object.keys(allowlist) as QpuProviderId[]).map((providerId) => {
      const cfg = allowlist[providerId];
      return {
        providerId,
        label: cfg.label,
        configured: providerId === 'local_wgpu' ? true : Boolean(getServerQpuToken(providerId)),
        defaultBackend: cfg.defaultBackend,
        modality: cfg.modality,
      };
    });
    res.json({ providers });
  });

  const parseTierParam = (raw: unknown): SubscriptionTier =>
    raw === 'pro' || raw === 'lab' ? raw : 'free';

  router.get('/catalog', qpuRateLimiter, (_req, res) => {
    const planAllowances = {
      free: {
        name: TIER_DEFINITIONS.free.name,
        maxMeshQpus: TIER_DEFINITIONS.free.maxMeshQpus,
        allowRoadmapQpus: TIER_DEFINITIONS.free.allowRoadmapQpus,
        includedMonthlyTokens: TIER_DEFINITIONS.free.includedMonthlyTokens,
        includedQpuApiCreditUsd: TIER_DEFINITIONS.free.includedQpuApiCreditUsd,
      },
      pro: {
        name: TIER_DEFINITIONS.pro.name,
        maxMeshQpus: TIER_DEFINITIONS.pro.maxMeshQpus,
        allowRoadmapQpus: TIER_DEFINITIONS.pro.allowRoadmapQpus,
        includedMonthlyTokens: TIER_DEFINITIONS.pro.includedMonthlyTokens,
        includedQpuApiCreditUsd: TIER_DEFINITIONS.pro.includedQpuApiCreditUsd,
      },
      lab: {
        name: TIER_DEFINITIONS.lab.name,
        maxMeshQpus: TIER_DEFINITIONS.lab.maxMeshQpus,
        allowRoadmapQpus: TIER_DEFINITIONS.lab.allowRoadmapQpus,
        includedMonthlyTokens: TIER_DEFINITIONS.lab.includedMonthlyTokens,
        includedQpuApiCreditUsd: TIER_DEFINITIONS.lab.includedQpuApiCreditUsd,
      },
    };
    res.json({
      systems: QPU_CATALOG_SYSTEMS,
      platformFeePct: WORKBENCHQ_PLATFORM_FEE_PCT,
      qpuApiPayoutPct: QPU_API_PAYOUT_PCT,
      configuredProviders: getConfiguredProviderMap(),
      paygPacks: PAYG_TOKEN_PACKS,
      planAllowances,
    });
  });

  router.post('/mesh-select', qpuRateLimiter, (req, res) => {
    const body = req.body as {
      query?: unknown;
      includeUpcoming?: unknown;
      maxNodes?: unknown;
      refinement?: unknown;
      tier?: unknown;
    };
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 600) : '';
    if (!query) {
      res.status(400).json({ error: 'Describe the quantum problem or workload you want JEPA to solve.' });
      return;
    }
    const tierDef = TIER_DEFINITIONS[parseTierParam(body?.tier)];
    const includeUpcoming =
      Boolean(tierDef.allowRoadmapQpus) &&
      (typeof body?.includeUpcoming === 'boolean' ? body.includeUpcoming : true);
    const maxNodesRaw = Number(body?.maxNodes);
    const requestedMaxNodes = Number.isFinite(maxNodesRaw)
      ? Math.min(5, Math.max(2, Math.round(maxNodesRaw)))
      : 3;
    const maxNodes = Math.min(tierDef.maxMeshQpus, requestedMaxNodes);
    const allowedRefinements = new Set<JepaRefinementMode>([
      'balanced',
      'lower_cost',
      'max_fidelity',
      'live_only',
      'include_upcoming',
    ]);
    let refinement: JepaRefinementMode =
      typeof body?.refinement === 'string' && allowedRefinements.has(body.refinement as JepaRefinementMode)
        ? (body.refinement as JepaRefinementMode)
        : 'balanced';
    if (!tierDef.allowRoadmapQpus && refinement === 'include_upcoming') {
      refinement = 'live_only';
    }

    const configuredMap = getConfiguredProviderMap();
    const recommendation = solveJepaProblemToMesh(query, {
      includeUpcoming,
      maxNodes,
      configuredProviders: configuredMap,
      refinement,
    });
    const splitBreakdown = computeRevenueSplitForSystems(
      recommendation.estimatedGrossUsdPerRun,
      recommendation.estimatedTokensPerRun,
      recommendation.recommendedSystemIds,
      configuredMap,
    );

    res.json({
      ok: true,
      recommendation,
      splitBreakdown,
      configuredProviders: configuredMap,
      appliedTierLimit: {
        tier: tierDef.id,
        maxMeshQpus: tierDef.maxMeshQpus,
        allowRoadmapQpus: tierDef.allowRoadmapQpus,
      },
    });
  });

  router.post('/purchase-tokens', qpuRateLimiter, (req, res) => {
    const body = req.body as {
      packId?: unknown;
      selectedSystemIds?: unknown;
      shotThousands?: unknown;
      problemQuery?: unknown;
      currentPaygBalance?: unknown;
      tier?: unknown;
    };

    const tierDef = TIER_DEFINITIONS[parseTierParam(body?.tier)];
    const packId = typeof body?.packId === 'string' ? body.packId.trim() : 'pack_50k';
    const rawSystemIds = sanitizeSystemIds(body?.selectedSystemIds);
    const filteredByTier = rawSystemIds
      .filter((id) => {
        const sys = QPU_SYSTEM_BY_ID[id];
        if (!sys) return false;
        return tierDef.allowRoadmapQpus || sys.availability === 'available_now';
      })
      .slice(0, tierDef.maxMeshQpus);
    const effectiveSystems =
      filteredByTier.length > 0
        ? filteredByTier
        : ['ibm_marrakesh_156q', 'quantinuum_h2_1'].slice(0, tierDef.maxMeshQpus);
    const problemQuery =
      typeof body?.problemQuery === 'string' ? body.problemQuery.trim().slice(0, 240) : undefined;

    let grossUsd = 0;
    let tokensAmount = 0;
    let resolvedPackId = packId;

    if (packId === 'custom_qpu_bundle') {
      const shotThousandsRaw = Number(body?.shotThousands);
      const shotThousands = Number.isFinite(shotThousandsRaw)
        ? Math.min(250, Math.max(1, Math.round(shotThousandsRaw)))
        : 4;
      const custom = computeCustomBundlePricing(effectiveSystems, shotThousands);
      grossUsd = custom.grossUsd;
      tokensAmount = custom.tokensAmount;
      resolvedPackId = `custom_${shotThousands}k_shots`;
    } else {
      const pack = PAYG_TOKEN_PACKS.find((p) => p.id === packId);
      if (!pack) {
        res.status(400).json({ error: 'Unknown token bundle identifier.' });
        return;
      }
      grossUsd = pack.priceUsd;
      tokensAmount = pack.tokens;
      resolvedPackId = pack.id;
    }

    const prevBalance = Math.max(
      0,
      Math.min(50_000_000, Math.round(Number(body?.currentPaygBalance) || 0)),
    );
    const nextPaygTokenBalance = Math.min(50_000_000, prevBalance + tokensAmount);
    const sessionId = getSessionScope(req);
    const record = recordSettlement(sessionId, 'token_purchase', {
      packId: resolvedPackId,
      tokensAmount,
      grossUsd,
      selectedSystemIds: effectiveSystems,
      problemQuery,
    });

    res.json({
      ok: true,
      receipt: record.receipt,
      signature: record.signature,
      nextPaygTokenBalance,
    });
  });

  router.get('/settlement-ledger', qpuRateLimiter, (req, res) => {
    const sessionId = getSessionScope(req);
    const items =
      sessionId === 'anon'
        ? []
        : settlementLedger.filter((r) => r.sessionId === sessionId).slice(0, 40);
    const totalGrossUsd = Number(
      items.reduce((sum, item) => sum + item.receipt.grossUsd, 0).toFixed(2),
    );
    const totalPlatformFeeUsd = Number(
      items.reduce((sum, item) => sum + item.receipt.platformFeeUsd, 0).toFixed(2),
    );
    const totalQpuApiPayoutUsd = Number(
      items.reduce((sum, item) => sum + item.receipt.qpuApiPayoutUsd, 0).toFixed(2),
    );

    res.json({
      platformFeePct: WORKBENCHQ_PLATFORM_FEE_PCT,
      qpuApiPayoutPct: QPU_API_PAYOUT_PCT,
      totals: {
        totalGrossUsd,
        totalPlatformFeeUsd,
        totalQpuApiPayoutUsd,
        receiptCount: items.length,
      },
      receipts: items.map((item) => item.receipt),
    });
  });

  router.post('/probe', qpuRateLimiter, async (req, res) => {
    const providerId = typeof req.body?.providerId === 'string' ? req.body.providerId.trim() : '';
    if (!isQpuProviderId(providerId)) {
      res.status(400).json({ error: 'Unsupported cloud provider identifier.' });
      return;
    }
    const entry = allowlist[providerId];

    if (providerId === 'local_wgpu') {
      res.json({
        reachable: true,
        status: 200,
        latencyMs: 1,
        label: entry.label,
        endpoint: entry.probeUrl,
      });
      return;
    }

    const startedAt = performance.now();
    try {
      const response = await fetch(entry.probeUrl, {
        method: 'HEAD',
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      res.json({
        reachable: true,
        status: response.status,
        latencyMs,
        label: entry.label,
        endpoint: entry.probeUrl,
      });
    } catch {
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      res.json({
        reachable: false,
        status: 0,
        latencyMs,
        label: entry.label,
        endpoint: entry.probeUrl,
      });
    }
  });

  router.post('/submit', qpuRateLimiter, async (req, res) => {
    const body = req.body as {
      providerId?: unknown;
      backendId?: unknown;
      dialect?: unknown;
      program?: unknown;
      shots?: unknown;
      riskScore?: unknown;
      journalHash?: unknown;
      expectationZ?: unknown;
      topBitstring?: unknown;
    };

    const providerId = typeof body?.providerId === 'string' ? body.providerId.trim() : 'local_wgpu';
    if (!isQpuProviderId(providerId)) {
      res.status(400).json({ error: 'Invalid QPU provider identifier.' });
      return;
    }
    const program = typeof body?.program === 'string' ? body.program.trim() : '';
    if (!program || program.length > 16000) {
      res.status(400).json({ error: 'Transpiled program must be between 1 and 16,000 characters.' });
      return;
    }
    const shotsRaw = Number(body?.shots);
    const shots = Number.isFinite(shotsRaw) ? Math.min(8192, Math.max(64, Math.round(shotsRaw))) : 1024;
    const dialect =
      body?.dialect === 'cirq' || body?.dialect === 'quil' || body?.dialect === 'qir' || body?.dialect === 'native'
        ? body.dialect
        : 'openqasm3';
    const rawBackendId = typeof body?.backendId === 'string' ? body.backendId.trim() : '';
    const backendId = rawBackendId || 'wb_wgpu_50q';
    if (!/^[a-zA-Z0-9._:-]{1,80}$/.test(backendId)) {
      res.status(400).json({ error: 'Invalid QPU backend identifier.' });
      return;
    }

    let executionMode: 'dry_run_calibrated' | 'live_proxy_forwarded' = 'dry_run_calibrated';
    const typedProvider: QpuProviderId = providerId;
    const providerCfg = allowlist[typedProvider];
    const effectiveToken = getServerQpuToken(typedProvider);
    const allowlistedSubmit = providerCfg.submitUrl;

    if (effectiveToken && allowlistedSubmit) {
      try {
        const authHeader =
          providerCfg.authScheme === 'bearer'
            ? `Bearer ${effectiveToken}`
            : `apiKey ${effectiveToken}`;
        const upstreamPayload =
          typedProvider === 'ibm'
            ? {
                program_id: 'sampler',
                backend: backendId,
                params: { pubs: [[program.slice(0, 8000)]], options: { default_shots: shots } },
              }
            : typedProvider === 'rigetti'
            ? {
                quantumProcessorId: backendId,
                numShots: shots,
                quil: program.slice(0, 8000),
              }
            : {
                target: backendId,
                shots,
                input: { format: dialect, body: program.slice(0, 8000) },
              };
        const upstream = await fetch(allowlistedSubmit, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(upstreamPayload),
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        });
        if (!upstream.ok) {
          const status = upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502;
          res.status(status).json({
            error: `Upstream QPU provider rejected the dispatch request (HTTP ${upstream.status}).`,
          });
          return;
        }
        executionMode = 'live_proxy_forwarded';
      } catch {
        res.status(502).json({
          error: 'Unable to reach upstream QPU provider endpoint within timeout.',
        });
        return;
      }
    }

    let resolvedExpZ = Number.isFinite(Number(body?.expectationZ)) ? Number(body?.expectationZ) : NaN;
    let resolvedTopBit =
      typeof body?.topBitstring === 'string' && /^[01]{1,16}$/.test(body.topBitstring.trim())
        ? body.topBitstring.trim()
        : '';
    if (!Number.isFinite(resolvedExpZ) || !resolvedTopBit) {
      try {
        const sim = runQuantumCircuitSolver('qpu_submit', program, shots, 64);
        resolvedExpZ = sim.expectationZ;
        resolvedTopBit = sim.topBitstrings[0]?.bitstring ?? '0000';
      } catch {
        resolvedExpZ = 0;
        resolvedTopBit = '0000';
      }
    }

    const requestedSystemIds = sanitizeSystemIds((body as { selectedSystemIds?: unknown })?.selectedSystemIds);
    const matchedSystem =
      QPU_CATALOG_SYSTEMS.find((s) => s.backendId === backendId || s.id === backendId) ??
      QPU_CATALOG_SYSTEMS.find((s) => s.providerId === typedProvider);
    const settlementSystems =
      requestedSystemIds.length > 0
        ? requestedSystemIds
        : matchedSystem
          ? [matchedSystem.id]
          : [];

    const sessionId = getSessionScope(req);
    const nowMs = Date.now();
    const job: ServerQpuJob = {
      sessionId,
      jobId: `qpu_${crypto.randomBytes(6).toString('hex')}`,
      providerId: typedProvider,
      backendId,
      dialect,
      shots,
      createdAtMs: nowMs,
      submittedAt: new Date(nowMs).toISOString(),
      estimatedQueueSec: typedProvider === 'local_wgpu' ? 2 : 6,
      executionMode,
      riskScore: Math.max(0, Math.min(1, Number(body?.riskScore) || 0)),
      journalHash:
        typeof body?.journalHash === 'string' && body.journalHash.trim()
          ? body.journalHash.trim().slice(0, 64)
          : '5154534500000000',
      expectationZ: Number(resolvedExpZ.toFixed(4)),
      topBitstring: resolvedTopBit.slice(0, 16),
    };

    const oneHourAgo = nowMs - 3_600_000;
    qpuJobQueue = [job, ...qpuJobQueue.filter((j) => j.createdAtMs > oneHourAgo)].slice(0, 200);

    let settlementReceipt: TokenPurchaseSettlementReceipt | undefined;
    if (settlementSystems.length > 0) {
      const resolvedSystems = settlementSystems
        .map((id) => QPU_SYSTEM_BY_ID[id])
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      const wholesaleUsd = resolvedSystems.reduce(
        (sum, sys) =>
          sum + sys.pricing.perTaskUsd + sys.pricing.perShotUsd * (shots / resolvedSystems.length),
        0,
      );
      const grossUsd = Math.max(0.25, wholesaleUsd / (QPU_API_PAYOUT_PCT / 100));
      const tokensAmount = Math.max(
        50,
        Math.round(
          resolvedSystems.reduce(
            (sum, sys) => sum + (sys.pricing.tokensPer1kShots * (shots / resolvedSystems.length)) / 1000,
            0,
          ),
        ),
      );
      settlementReceipt = recordSettlement(sessionId, 'qpu_api_dispatch', {
        packId: `job_${backendId}`,
        tokensAmount,
        grossUsd,
        selectedSystemIds: settlementSystems,
        problemQuery:
          typeof (body as { problemQuery?: unknown })?.problemQuery === 'string'
            ? ((body as { problemQuery: string }).problemQuery.trim().slice(0, 200) || undefined)
            : undefined,
      }).receipt;
    }

    const { sessionId: _hiddenSession, ...publicJob } = job;
    res.json({
      job: {
        ...publicJob,
        status: 'queued',
      },
      settlement: settlementReceipt,
    });
  });

  router.get('/jobs', qpuRateLimiter, (req, res) => {
    const sessionId = getSessionScope(req);
    if (sessionId === 'anon') {
      res.json({ jobs: [] });
      return;
    }
    const now = Date.now();
    const jobs = qpuJobQueue
      .filter((j) => j.sessionId === sessionId)
      .slice(0, 25)
      .map((j) => {
        const elapsedSec = (now - j.createdAtMs) / 1000;
        const status =
          elapsedSec >= j.estimatedQueueSec
            ? 'completed'
            : elapsedSec >= j.estimatedQueueSec * 0.55
            ? 'running'
            : elapsedSec >= 0.8
            ? 'calibrating'
            : 'queued';
        return {
          jobId: j.jobId,
          providerId: j.providerId,
          backendId: j.backendId,
          dialect: j.dialect,
          shots: j.shots,
          status,
          submittedAt: j.submittedAt,
          estimatedQueueSec: j.estimatedQueueSec,
          executionMode: j.executionMode,
          riskScore: j.riskScore,
          journalHash: j.journalHash,
          expectationZ: j.expectationZ,
          topBitstring: j.topBitstring,
        };
      });
    res.json({ jobs });
  });

  return router;
}

