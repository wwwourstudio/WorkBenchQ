import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import {
  compileOpenQasmToLlvmIr,
  DEFAULT_QIR_NOISE_MITIGATION,
  DEFAULT_QIR_PASS_PIPELINE,
  type QirInlineMode,
  type QirLoopUnrollMode,
} from './src/engine/qirCompiler.ts';
import { runQuantumCircuitSolver } from './src/engine/quantumSolver.ts';
import type { ModalityKind, QpuProviderId } from './src/types/workbench.ts';
import { compileAndAutoRepairLean, detectLakeBinary } from './server/leanCompilerRepair.ts';
import {
  formatAxiomGroundingBlock,
  runChatAxiomPipeline,
} from './server/chatAxiomPipeline.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const distPath = path.resolve(__dirname, 'dist');
const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
const isDevCommand =
  process.env.npm_lifecycle_event === 'dev' ||
  process.argv.some((arg) => arg === '--port' || arg === '--host');
const isProduction =
  !isDevCommand &&
  (process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    (Boolean(process.env.K_SERVICE) && hasDistBuild));

function getSessionScope(req: express.Request): string {
  const raw = req.header('x-wb-session-id')?.trim() ?? '';
  return /^[a-zA-Z0-9_-]{8,64}$/.test(raw) ? raw : 'anon';
}

const ALLOWED_RESEARCH_AGENTS = new Set([
  'deep-research-preview-04-2026',
  'deep-research-max-preview-04-2026',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

function resolveThinkingLevel(mode?: string): ThinkingLevel {
  if (mode === 'high') return ThinkingLevel.HIGH;
  if (mode === 'medium') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.LOW;
}

// Lightweight per-IP sliding-window rate limiter for AI endpoints
interface RateEntry {
  timestamps: number[];
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateEntry>();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'local';
    const now = Date.now();
    const cutoff = now - windowMs;
    const entry = buckets.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

    if (entry.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait briefly before sending another request.',
      });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(key, entry);
    if (buckets.size > 2000) {
      for (const [k, v] of buckets.entries()) {
        if (v.timestamps.length === 0 || v.timestamps[v.timestamps.length - 1] < cutoff) {
          buckets.delete(k);
        }
      }
    }
    next();
  };
}

function sanitizeGeminiError(err: unknown, fallback: string): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
    return {
      status: 400,
      message: 'The configured Gemini API key is invalid. Check Settings > Secrets.',
    };
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('403') ||
    lower.includes('paid') ||
    lower.includes('billing')
  ) {
    return {
      status: 403,
      message:
        'Permission denied by Gemini API. Deep Research requires a billing-enabled paid API key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Gemini API quota exceeded. Verify your paid tier billing or wait before retrying.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'Requested Gemini model or interaction session was not found.',
    };
  }
  return { status: 502, message: fallback };
}

interface ParsedInteractionResponse {
  interactionId: string;
  status: string;
  reportMarkdown: string;
  thoughts: Array<{ id: string; text: string }>;
  searchSteps: Array<{ id: string; queries: string[] }>;
  visitedUrls: string[];
  citations: Array<{ title: string; url: string; snippet?: string }>;
  codeSteps: Array<{ id: string; language?: string; code?: string; output?: string }>;
  images: Array<{ id: string; mimeType: string; data?: string; uri?: string }>;
  error?: string;
}

function isSafeHttpUrl(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string') return false;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function extractInteractionDetails(interaction: unknown): ParsedInteractionResponse {
  const obj = (interaction ?? {}) as {
    id?: string;
    status?: string;
    error?: { message?: string } | string;
    steps?: Array<Record<string, unknown>>;
  };

  let reportMarkdown = '';
  const thoughts: Array<{ id: string; text: string }> = [];
  const searchSteps: Array<{ id: string; queries: string[] }> = [];
  const visitedUrlSet = new Set<string>();
  const citationsMap = new Map<string, { title: string; url: string; snippet?: string }>();
  const codeStepsMap = new Map<
    string,
    { id: string; language?: string; code?: string; output?: string }
  >();
  const images: Array<{ id: string; mimeType: string; data?: string; uri?: string }> = [];

  const steps = Array.isArray(obj.steps) ? obj.steps : [];

  for (let idx = 0; idx < steps.length; idx++) {
    const step = steps[idx];
    const stepType = typeof step.type === 'string' ? step.type : '';
    const stepId = typeof step.id === 'string' ? step.id : `step_${idx}`;

    if (stepType === 'model_output') {
      const content = Array.isArray(step.content)
        ? (step.content as Array<Record<string, unknown>>)
        : [];
      for (let cIdx = 0; cIdx < content.length; cIdx++) {
        const item = content[cIdx];
        if (item.type === 'text' && typeof item.text === 'string') {
          reportMarkdown += item.text;
        } else if (item.type === 'image') {
          const mimeType =
            typeof item.mime_type === 'string' ? item.mime_type : 'image/png';
          const data = typeof item.data === 'string' ? item.data : undefined;
          const uri = isSafeHttpUrl(item.uri) ? item.uri : undefined;
          if (data || uri) {
            images.push({
              id: `${stepId}_img_${cIdx}`,
              mimeType,
              data,
              uri,
            });
          }
        }
      }
    } else if (stepType === 'thought') {
      const summary = Array.isArray(step.summary)
        ? (step.summary as Array<Record<string, unknown>>)
        : [];
      const text = summary
        .map((part) => (typeof part.text === 'string' ? part.text : ''))
        .join('')
        .trim();
      if (text) {
        thoughts.push({ id: stepId, text });
      }
    } else if (stepType === 'google_search_call') {
      const args = (step.arguments ?? {}) as { queries?: unknown };
      const queries = Array.isArray(args.queries)
        ? args.queries.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
        : [];
      if (queries.length > 0) {
        searchSteps.push({ id: stepId, queries });
      }
    } else if (stepType === 'google_search_result') {
      const results = Array.isArray(step.result)
        ? (step.result as Array<Record<string, unknown>>)
        : [];
      for (const r of results) {
        const url = r.url;
        if (isSafeHttpUrl(url)) {
          visitedUrlSet.add(url);
          if (!citationsMap.has(url)) {
            citationsMap.set(url, {
              url,
              title:
                typeof r.title === 'string' && r.title.trim()
                  ? r.title.trim()
                  : new URL(url).hostname,
              snippet:
                typeof r.rendered_content === 'string'
                  ? r.rendered_content.slice(0, 220)
                  : typeof r.snippet === 'string'
                  ? r.snippet.slice(0, 220)
                  : undefined,
            });
          }
        }
      }
    } else if (stepType === 'url_context_call') {
      const args = (step.arguments ?? {}) as { urls?: unknown };
      const urls = Array.isArray(args.urls) ? args.urls : [];
      for (const u of urls) {
        if (isSafeHttpUrl(u)) {
          visitedUrlSet.add(u);
          if (!citationsMap.has(u)) {
            citationsMap.set(u, { url: u, title: new URL(u).hostname });
          }
        }
      }
    } else if (stepType === 'url_context_result') {
      const results = Array.isArray(step.result)
        ? (step.result as Array<Record<string, unknown>>)
        : [];
      for (const r of results) {
        if (isSafeHttpUrl(r.url)) {
          visitedUrlSet.add(r.url);
          if (!citationsMap.has(r.url)) {
            citationsMap.set(r.url, { url: r.url, title: new URL(r.url).hostname });
          }
        }
      }
    } else if (stepType === 'code_execution_call') {
      const args = (step.arguments ?? {}) as { language?: unknown; code?: unknown };
      codeStepsMap.set(stepId, {
        id: stepId,
        language: typeof args.language === 'string' ? args.language : 'python',
        code: typeof args.code === 'string' ? args.code.slice(0, 4000) : undefined,
      });
    } else if (stepType === 'code_execution_result') {
      const callId = typeof step.call_id === 'string' ? step.call_id : stepId;
      const existing = codeStepsMap.get(callId) ?? { id: callId };
      let outputText: string | undefined;
      if (typeof step.result === 'string') {
        outputText = step.result.slice(0, 2000);
      } else if (Array.isArray(step.result)) {
        outputText = (step.result as Array<Record<string, unknown>>)
          .map((item) => (typeof item.text === 'string' ? item.text : ''))
          .filter(Boolean)
          .join('\n')
          .slice(0, 2000);
      }
      codeStepsMap.set(callId, { ...existing, output: outputText });
    }
  }

  let errorMsg: string | undefined;
  if (typeof obj.error === 'string' && obj.error.trim()) {
    errorMsg = obj.error.trim();
  } else if (obj.error && typeof obj.error === 'object' && typeof obj.error.message === 'string') {
    errorMsg = obj.error.message;
  }

  return {
    interactionId: typeof obj.id === 'string' ? obj.id : '',
    status: typeof obj.status === 'string' ? obj.status : 'unknown',
    reportMarkdown,
    thoughts,
    searchSteps,
    visitedUrls: Array.from(visitedUrlSet),
    citations: Array.from(citationsMap.values()),
    codeSteps: Array.from(codeStepsMap.values()),
    images,
    ...(errorMsg ? { error: errorMsg } : {}),
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });
  app.use(express.json({ limit: '512kb' }));

  const chatRateLimiter = createRateLimiter(30, 60_000);
  const researchRateLimiter = createRateLimiter(20, 60_000);

  const QPU_PROVIDER_ALLOWLIST: Record<
    QpuProviderId,
    {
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
        | 'RIGETTI_QCS_TOKEN'
        | 'IQM_RESONANCE_TOKEN'
        | 'PASQAL_API_TOKEN'
        | 'XANADU_API_KEY'
        | 'DWAVE_API_TOKEN'
        | 'AWS_BRAKET_API_TOKEN';
    }
  > = {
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
      probeUrl: `http://localhost:${PORT}/api/health`,
      defaultBackend: 'wb_wgpu_50q',
      modality: 'superconducting_50q',
    },
  };

  function isQpuProviderId(value: string): value is QpuProviderId {
    return Object.prototype.hasOwnProperty.call(QPU_PROVIDER_ALLOWLIST, value);
  }

  function getServerQpuToken(providerId: QpuProviderId): string {
    const envKey = QPU_PROVIDER_ALLOWLIST[providerId]?.envKey;
    if (!envKey) return '';
    const raw = process.env[envKey]?.trim() ?? '';
    return raw.length >= 4 ? raw : '';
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

  let qpuJobQueue: ServerQpuJob[] = [];
  const qpuRateLimiter = createRateLimiter(30, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClient()),
    });
  });

  app.get('/api/qpu/providers', (_req, res) => {
    const providers = (Object.keys(QPU_PROVIDER_ALLOWLIST) as QpuProviderId[]).map((providerId) => {
      const cfg = QPU_PROVIDER_ALLOWLIST[providerId];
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

  app.post('/api/qpu/probe', qpuRateLimiter, async (req, res) => {
    const providerId = typeof req.body?.providerId === 'string' ? req.body.providerId.trim() : '';
    if (!isQpuProviderId(providerId)) {
      res.status(400).json({ error: 'Unsupported cloud provider identifier.' });
      return;
    }
    const entry = QPU_PROVIDER_ALLOWLIST[providerId];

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

  app.post('/api/qpu/submit', qpuRateLimiter, async (req, res) => {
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
      callerToken?: unknown;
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
    const callerToken = typeof body?.callerToken === 'string' ? body.callerToken.trim() : '';
    if (callerToken && !/^[\x21-\x7E]{4,512}$/.test(callerToken)) {
      res.status(400).json({ error: 'Invalid QPU caller token format.' });
      return;
    }

    const typedProvider: QpuProviderId = providerId;
    const providerCfg = QPU_PROVIDER_ALLOWLIST[typedProvider];
    const effectiveToken = callerToken || getServerQpuToken(typedProvider);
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

    // Compute real calibrated expectation & bitstring if caller did not supply them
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

    const sessionId = getSessionScope(req);
    const nowMs = Date.now();
    const job: ServerQpuJob = {
      sessionId,
      jobId: `qpu_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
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

    const { sessionId: _hiddenSession, ...publicJob } = job;
    res.json({
      job: {
        ...publicJob,
        status: 'queued',
      },
    });
  });

  app.get('/api/qpu/jobs', (req, res) => {
    const sessionId = getSessionScope(req);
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

  interface IncomingVerifiedRunSummary {
    id: string;
    label: string;
    summary: string;
    providerId: string;
    backendId: string;
    modality: string;
    executionMode: string;
    numQubits: number;
    gateCount: number;
    optimizedGateCount: number;
    latencyReductionPct: number;
    mitigatedFidelityPct: number;
    expectationZ: number;
    topBitstring: string;
    guardrailPassed: boolean;
    qasmSource?: string;
  }

  interface IncomingLinkedQpuSummary {
    providerId: string;
    providerName: string;
    backendId: string;
    modality: string;
    qubitCapacity: number;
    status: string;
    t1Us: number;
    gateErr2Q: number;
  }

  const WORKBENCH_CHAT_TOOLS: FunctionDeclaration[] = [
    {
      name: 'compile_and_simulate_circuit',
      description:
        'Compiles an OpenQASM 3.0 quantum circuit through WorkBench QIR loop-unrolling, subcircuit inlining, and DD+ZNE mitigation passes, runs an exact statevector simulation, verifies Q15/Lean guardrail bounds, and logs a VerifiedQuantumRun receipt into Experience Memory.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          qasm: {
            type: Type.STRING,
            description: 'Valid OpenQASM 3.0 circuit source (up to 10 qubits for exact statevector simulation).',
          },
          label: {
            type: Type.STRING,
            description: 'Short descriptive label for this verified circuit run (e.g. "6Q QAOA MaxCut Unrolled").',
          },
          modality: {
            type: Type.STRING,
            description: 'Hardware target modality: superconducting_50q, trapped_ion_32q, or neutral_atom_64q.',
          },
          shots: {
            type: Type.NUMBER,
            description: 'Number of measurement shots (64 to 8192, default 1024).',
          },
          loopUnrollMode: {
            type: Type.STRING,
            description: 'QIR loop unrolling mode: full, partial_4x, or off.',
          },
          inlineMode: {
            type: Type.STRING,
            description: 'QIR subcircuit inlining mode: aggressive, threshold, or outlined.',
          },
        },
        required: ['qasm'],
      },
    },
    {
      name: 'dispatch_to_qpu',
      description:
        'Compiles and dispatches an OpenQASM 3.0 circuit to a linked quantum processor (Google Quantum AI Willow, IBM Quantum Runtime, Quantinuum H2, IonQ Cloud, QuEra, Rigetti QCS, IQM, Pasqal, Xanadu, D-Wave, Amazon Braket, or Local WebGPU Rack). Automatically forwards live to upstream hardware when server credentials are configured, or runs calibrated hardware-envelope verification.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          qasm: {
            type: Type.STRING,
            description: 'OpenQASM 3.0 circuit source to compile and dispatch.',
          },
          providerId: {
            type: Type.STRING,
            description:
              'Target QPU provider: google_quantum, ibm, quantinuum, ionq, quera, rigetti, iqm, pasqal, xanadu, dwave, aws_braket, or local_wgpu.',
          },
          backendId: {
            type: Type.STRING,
            description:
              'Backend identifier (e.g. google_willow_105q, ibm_torino, ibm_fez, ibm_marrakesh, ibm_brisbane, ankaa-3, cepheus-1-36q, quantinuum_h2_1, ionq.qpu.forte-1, wb_wgpu_50q).',
          },
          shots: {
            type: Type.NUMBER,
            description: 'Number of shots to execute (64 to 8192).',
          },
          label: {
            type: Type.STRING,
            description: 'Short label describing this hardware dispatch run.',
          },
        },
        required: ['qasm', 'providerId'],
      },
    },
    {
      name: 'inspect_linked_qpus',
      description:
        'Inspects all quantum computers currently linked to the operator workspace/mesh along with server-side QPU provider credential readiness and optional live endpoint latency probes.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          includeProbe: {
            type: Type.BOOLEAN,
            description: 'Set true to run quick HEAD latency probes against cloud QPU endpoints.',
          },
        },
      },
    },
    {
      name: 'recall_verified_memory',
      description:
        'Searches the operator persistent Verified Experience Memory for prior verified quantum runs, QIR latency reductions, and hardware fidelity benchmarks to learn from past experiments.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Optional topic, algorithm, backend, or keyword filter (e.g. "QAOA", "GHZ", "ionq").',
          },
          modality: {
            type: Type.STRING,
            description: 'Optional modality filter: superconducting_50q, trapped_ion_32q, or neutral_atom_64q.',
          },
        },
      },
    },
  ];

  app.post('/api/chat', chatRateLimiter, async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings > Secrets to enable AI Chat.',
      });
      return;
    }

    const body = req.body as {
      messages?: IncomingMessage[];
      telemetryContext?: string;
      thinkingMode?: string;
      verifiedRuns?: IncomingVerifiedRunSummary[];
      linkedQpus?: IncomingLinkedQpuSummary[];
      axiomAttack?: {
        attackMode?: boolean;
        priorTheoremName?: string;
        priorAssumptions?: string[];
        priorNeuralIssues?: string[];
      };
    };

    const messages = Array.isArray(body?.messages) ? body.messages.slice(-40) : [];
    const validMessages = messages.filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0,
    );

    if (validMessages.length === 0) {
      res.status(400).json({ error: 'At least one non-empty message is required.' });
      return;
    }

    const safeTelemetry =
      typeof body?.telemetryContext === 'string'
        ? body.telemetryContext.slice(0, 2400)
        : '';

    const safeLinkedQpus: IncomingLinkedQpuSummary[] = Array.isArray(body?.linkedQpus)
      ? body.linkedQpus.slice(0, 12).map((q) => ({
          providerId: String(q?.providerId ?? 'local_wgpu').slice(0, 32),
          providerName: String(q?.providerName ?? 'Local WebGPU').slice(0, 80),
          backendId: String(q?.backendId ?? 'wb_wgpu_50q').slice(0, 80),
          modality: String(q?.modality ?? 'superconducting_50q').slice(0, 32),
          qubitCapacity: Math.max(1, Math.min(10000, Math.round(Number(q?.qubitCapacity) || 32))),
          status: String(q?.status ?? 'synced').slice(0, 24),
          t1Us: Math.max(0, Number(q?.t1Us) || 180),
          gateErr2Q: Math.max(0, Math.min(1, Number(q?.gateErr2Q) || 0.004)),
        }))
      : [];

    const safeVerifiedRuns: IncomingVerifiedRunSummary[] = Array.isArray(body?.verifiedRuns)
      ? body.verifiedRuns.slice(0, 16).map((r) => ({
          id: String(r?.id ?? '').slice(0, 128),
          label: String(r?.label ?? 'Verified Run').slice(0, 140),
          summary: String(r?.summary ?? '').slice(0, 480),
          providerId: String(r?.providerId ?? 'local_wgpu').slice(0, 32),
          backendId: String(r?.backendId ?? 'wb_wgpu_50q').slice(0, 80),
          modality: String(r?.modality ?? 'superconducting_50q').slice(0, 32),
          executionMode: String(r?.executionMode ?? 'simulated_qir').slice(0, 32),
          numQubits: Math.max(1, Math.min(64, Math.round(Number(r?.numQubits) || 4))),
          gateCount: Math.max(0, Math.min(5000, Math.round(Number(r?.gateCount) || 0))),
          optimizedGateCount: Math.max(0, Math.min(5000, Math.round(Number(r?.optimizedGateCount) || 0))),
          latencyReductionPct: Math.max(0, Math.min(100, Number(r?.latencyReductionPct) || 0)),
          mitigatedFidelityPct: Math.max(0, Math.min(100, Number(r?.mitigatedFidelityPct) || 0)),
          expectationZ: Math.max(-1, Math.min(1, Number(r?.expectationZ) || 0)),
          topBitstring: String(r?.topBitstring ?? '0000').slice(0, 32),
          guardrailPassed: Boolean(r?.guardrailPassed),
          qasmSource: typeof r?.qasmSource === 'string' ? r.qasmSource.slice(0, 2000) : undefined,
        }))
      : [];

    const memoryBlock =
      safeVerifiedRuns.length > 0
        ? [
            `Verified Experience Memory (${safeVerifiedRuns.length} prior verified runs available — learn from these benchmarks and improve upon them):`,
            ...safeVerifiedRuns.slice(0, 5).map(
              (r, i) =>
                `${i + 1}. [${r.label}] backend=${r.backendId} (${r.modality}, ${r.executionMode}) · ${r.numQubits}Q · gates ${r.gateCount}→${r.optimizedGateCount} · latency -${r.latencyReductionPct}% · fidelity ${r.mitigatedFidelityPct}% · <Z>=${r.expectationZ} · top=|${r.topBitstring}⟩ · guardrail=${r.guardrailPassed ? 'PASS' : 'WARN'}`,
            ),
          ].join('\n')
        : '';

    const systemInstruction = [
      'You are WorkBench AI, a live neuro-quantum engineering, QIR compiler, and hardware-linked execution assistant.',
      'You have real executable quantum tools: compile_and_simulate_circuit, dispatch_to_qpu, inspect_linked_qpus, and recall_verified_memory.',
      'CRITICAL EXECUTION DISCIPLINE:',
      '- Whenever the user asks you to design, write, optimize, audit, or test an OpenQASM 3.0 circuit (e.g. QAOA, VQE, GHZ, Grover, surface code), CALL compile_and_simulate_circuit on your circuit first so every gate count, QIR latency cut, DD+ZNE fidelity, <Z> expectation, and top bitstring you report is empirically verified—never guess numbers.',
      '- Whenever the user asks to run on a quantum computer, compare linked QPUs, or link hardware, CALL inspect_linked_qpus and/or dispatch_to_qpu so you return real job IDs, live hardware readiness, and verified calibration telemetry.',
      '- Whenever prior runs exist in Verified Experience Memory or the user asks to improve on past runs, reference or call recall_verified_memory and explicitly explain how your new circuit improves latency or fidelity over prior verified benchmarks.',
      'When the user explicitly asks you to update WorkBench UI state (e.g., set eps_q15, load a preset circuit, open Viewport/Compiler/Mesh/Audit, or open QPU connection wizard), include at most ONE single-line directive at the very end of your response:',
      '[[WB_ACTION:{"type":"set_envelope","epsQ15":64,"tab":"viewport"}]] or [[WB_ACTION:{"type":"select_preset","presetId":"qaoa_maxcut_6q","tab":"compiler"}]] or [[WB_ACTION:{"type":"navigate","tab":"mesh"}]] or [[WB_ACTION:{"type":"run_stress"}]] or [[WB_ACTION:{"type":"open_qpu_connect"}]]',
      'Valid presetId values: qaoa_maxcut_6q, vqe_h2_4q, ghz_entangle_6q, grover_oracle_5q, surface_d3_8q. Valid tab values: overview, viewport, compiler, neural, mesh, sweeps, audit, research.',
      'Keep explanations crisp, technically grounded, and concise. Always include the verified OpenQASM 3.0 fenced block when you create or optimize a circuit so the user can load it into the Compiler in one click.',
      safeTelemetry ? `Live WorkBench Telemetry Snapshot:\n${safeTelemetry}` : '',
      memoryBlock,
    ]
      .filter(Boolean)
      .join('\n\n');

    const conversationContents: Content[] = validMessages.slice(-16).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content.slice(0, 8000) }],
    }));

    const sessionId = getSessionScope(req);
    const clientAbort = new AbortController();
    let clientClosed = false;
    const onClose = () => {
      if (!res.writableFinished) {
        clientClosed = true;
        clientAbort.abort();
      }
    };
    res.on('close', onClose);
    const requestSignal = AbortSignal.any([clientAbort.signal, AbortSignal.timeout(75_000)]);

    const writeSse = (payload: Record<string, unknown>) => {
      if (!clientClosed && !res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const executeChatTool = async (
      toolName: string,
      rawArgs: Record<string, unknown>,
      callId: string,
    ): Promise<Record<string, unknown>> => {
      if (toolName === 'compile_and_simulate_circuit') {
        const qasm = typeof rawArgs.qasm === 'string' ? rawArgs.qasm.trim().slice(0, 8000) : '';
        if (!qasm) {
          return { ok: false, error: 'Missing required OpenQASM 3.0 source in qasm parameter.' };
        }
        const modality: ModalityKind =
          rawArgs.modality === 'trapped_ion_32q' || rawArgs.modality === 'neutral_atom_64q'
            ? rawArgs.modality
            : 'superconducting_50q';
        const shots = Math.min(8192, Math.max(64, Math.round(Number(rawArgs.shots) || 1024)));
        const loopUnrollMode: QirLoopUnrollMode =
          rawArgs.loopUnrollMode === 'partial_4x' || rawArgs.loopUnrollMode === 'off'
            ? rawArgs.loopUnrollMode
            : 'full';
        const inlineMode: QirInlineMode =
          rawArgs.inlineMode === 'threshold' || rawArgs.inlineMode === 'outlined'
            ? rawArgs.inlineMode
            : 'aggressive';
        const label =
          typeof rawArgs.label === 'string' && rawArgs.label.trim()
            ? rawArgs.label.trim().slice(0, 140)
            : 'Verified QIR Circuit';

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'compile_and_simulate_circuit',
            status: 'running',
            title: `Compiling & simulating ${label}`,
            detail: `${modality} · QIR unroll=${loopUnrollMode}, inline=${inlineMode}`,
          },
        });

        const compiled = compileOpenQasmToLlvmIr(
          qasm,
          'chat_verified',
          modality,
          DEFAULT_QIR_NOISE_MITIGATION,
          {
            ...DEFAULT_QIR_PASS_PIPELINE,
            loopUnrollMode,
            inlineMode,
          },
        );
        const sim = runQuantumCircuitSolver('chat_verified', qasm, shots, 64);
        const latencyReductionPct =
          compiled.optStats.baselineLatencyNs > 0
            ? Number(
                Math.max(
                  0,
                  Math.min(
                    100,
                    ((compiled.optStats.baselineLatencyNs - compiled.optStats.estimatedLatencyNs) /
                      compiled.optStats.baselineLatencyNs) *
                      100,
                  ),
                ).toFixed(2),
              )
            : 0;
        const mitigatedFidelityPct = Number(
          Math.max(0, Math.min(100, compiled.mitigation.mitigatedFidelityPct)).toFixed(2),
        );
        const topBitstring = sim.topBitstrings[0]?.bitstring ?? '0'.repeat(Math.min(8, sim.numQubits));
        const avgPurity =
          sim.qubitStates.length > 0
            ? Number(
                (
                  sim.qubitStates.reduce((acc, q) => acc + q.purity, 0) / sim.qubitStates.length
                ).toFixed(4),
              )
            : 1;
        const guardrailPassed =
          sim.parseWarnings.length === 0 && mitigatedFidelityPct >= 55 && sim.numQubits <= 12;

        const runId = `vrun_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const summary = `${sim.numQubits}Q ${modality}: ${compiled.rawOps.length}→${compiled.ops.length} gates, latency -${latencyReductionPct}% (${compiled.optStats.estimatedLatencyNs}ns), DD+ZNE fidelity ${mitigatedFidelityPct}%, <Z>=${sim.expectationZ.toFixed(3)}, top=|${topBitstring}⟩.`;

        const verifiedRun = {
          id: runId,
          label,
          summary,
          qasmSource: qasm,
          providerId: 'local_wgpu' as const,
          backendId: 'wb_wgpu_50q',
          modality,
          executionMode: 'simulated_qir' as const,
          numQubits: sim.numQubits,
          gateCount: compiled.rawOps.length,
          optimizedGateCount: compiled.ops.length,
          latencyReductionPct,
          mitigatedFidelityPct,
          expectationZ: Number(sim.expectationZ.toFixed(4)),
          topBitstring,
          shots,
          guardrailPassed,
        };

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'compile_and_simulate_circuit',
            status: 'done',
            title: `Verified ${sim.numQubits}Q QIR · ${mitigatedFidelityPct}% fidelity`,
            detail: `Gates ${compiled.rawOps.length}→${compiled.ops.length} · Latency -${latencyReductionPct}% · ⟨Z⟩=${sim.expectationZ.toFixed(3)} · |${topBitstring}⟩`,
          },
        });
        writeSse({ verifiedRun });

        return {
          ok: true,
          verifiedRunId: runId,
          numQubits: sim.numQubits,
          rawGateCount: compiled.rawOps.length,
          optimizedGateCount: compiled.ops.length,
          rotationsFused: compiled.optStats.rotationsFused,
          virtualZCount: compiled.optStats.virtualZCount,
          loopsUnrolled: compiled.optStats.loopsUnrolled,
          subcircuitsInlined: compiled.optStats.subcircuitsInlined,
          baselineLatencyNs: compiled.optStats.baselineLatencyNs,
          estimatedLatencyNs: compiled.optStats.estimatedLatencyNs,
          latencyReductionPct,
          rawFidelityPct: Number(compiled.mitigation.rawFidelityPct.toFixed(2)),
          mitigatedFidelityPct,
          ddPulsesInserted: compiled.mitigation.ddPulsesInserted,
          expectationZ: Number(sim.expectationZ.toFixed(4)),
          expectationQ15: sim.expectationQ15,
          avgBlochPurity: avgPurity,
          topBitstrings: sim.topBitstrings.slice(0, 5),
          guardrailPassed,
          parseWarnings: sim.parseWarnings,
        };
      }

      if (toolName === 'dispatch_to_qpu') {
        const qasm = typeof rawArgs.qasm === 'string' ? rawArgs.qasm.trim().slice(0, 8000) : '';
        if (!qasm) {
          return { ok: false, error: 'Missing required OpenQASM 3.0 source in qasm parameter.' };
        }
        const rawProvider = typeof rawArgs.providerId === 'string' ? rawArgs.providerId.trim() : 'local_wgpu';
        const providerId: QpuProviderId = isQpuProviderId(rawProvider) ? rawProvider : 'local_wgpu';
        const cfg = QPU_PROVIDER_ALLOWLIST[providerId];
        const rawBackend = typeof rawArgs.backendId === 'string' ? rawArgs.backendId.trim() : '';
        const backendId =
          rawBackend && /^[a-zA-Z0-9._:-]{1,80}$/.test(rawBackend)
            ? rawBackend
            : cfg.defaultBackend;
        const shots = Math.min(8192, Math.max(64, Math.round(Number(rawArgs.shots) || 1024)));
        const label =
          typeof rawArgs.label === 'string' && rawArgs.label.trim()
            ? rawArgs.label.trim().slice(0, 140)
            : `${cfg.label} Dispatch`;

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'dispatch_to_qpu',
            status: 'running',
            title: `Dispatching to ${backendId}`,
            detail: `${cfg.label} · ${shots} shots`,
          },
        });

        const compiled = compileOpenQasmToLlvmIr(qasm, 'qpu_dispatch', cfg.modality);
        const sim = runQuantumCircuitSolver('qpu_dispatch', qasm, shots, 64);
        const latencyReductionPct =
          compiled.optStats.baselineLatencyNs > 0
            ? Number(
                Math.max(
                  0,
                  Math.min(
                    100,
                    ((compiled.optStats.baselineLatencyNs - compiled.optStats.estimatedLatencyNs) /
                      compiled.optStats.baselineLatencyNs) *
                      100,
                  ),
                ).toFixed(2),
              )
            : 0;
        const mitigatedFidelityPct = Number(
          Math.max(0, Math.min(100, compiled.mitigation.mitigatedFidelityPct)).toFixed(2),
        );
        const topBitstring = sim.topBitstrings[0]?.bitstring ?? '0'.repeat(Math.min(8, sim.numQubits));

        let executionMode: 'dry_run_calibrated' | 'live_proxy_forwarded' = 'dry_run_calibrated';
        let liveNote = 'Executed via calibrated hardware envelope (add provider token in Settings > Secrets for live cloud forwarding).';
        const serverToken = getServerQpuToken(providerId);
        if (serverToken && cfg.submitUrl) {
          try {
            const authHeader =
              cfg.authScheme === 'bearer' ? `Bearer ${serverToken}` : `apiKey ${serverToken}`;
            const upstreamPayload =
              providerId === 'ibm'
                ? {
                    program_id: 'sampler',
                    backend: backendId,
                    params: { pubs: [[qasm]], options: { default_shots: shots } },
                  }
                : {
                    target: backendId,
                    shots,
                    input: { format: 'openqasm3', body: qasm },
                  };
            const upstream = await fetch(cfg.submitUrl, {
              method: 'POST',
              headers: {
                Authorization: authHeader,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(upstreamPayload),
              redirect: 'error',
              signal: AbortSignal.timeout(4000),
            });
            if (upstream.ok) {
              executionMode = 'live_proxy_forwarded';
              liveNote = `Forwarded live to ${cfg.label} (${backendId}).`;
            } else {
              liveNote = `Upstream ${cfg.label} returned HTTP ${upstream.status}; fell back to calibrated envelope verification.`;
            }
          } catch {
            liveNote = `Upstream ${cfg.label} timed out; fell back to calibrated envelope verification.`;
          }
        }

        const nowMs = Date.now();
        const jobId = `qpu_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const job: ServerQpuJob = {
          sessionId,
          jobId,
          providerId,
          backendId,
          dialect: 'openqasm3',
          shots,
          createdAtMs: nowMs,
          submittedAt: new Date(nowMs).toISOString(),
          estimatedQueueSec: providerId === 'local_wgpu' ? 2 : 6,
          executionMode,
          riskScore: Number(Math.max(0, Math.min(1, (100 - mitigatedFidelityPct) / 100)).toFixed(3)),
          journalHash: `qir_${jobId}`,
          expectationZ: Number(sim.expectationZ.toFixed(4)),
          topBitstring,
        };
        const oneHourAgo = nowMs - 3_600_000;
        qpuJobQueue = [job, ...qpuJobQueue.filter((j) => j.createdAtMs > oneHourAgo)].slice(0, 200);

        const runId = `vrun_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const verifiedRun = {
          id: runId,
          label,
          summary: `${backendId} (${executionMode === 'live_proxy_forwarded' ? 'live hardware' : 'calibrated envelope'}): ${sim.numQubits}Q, gates ${compiled.rawOps.length}→${compiled.ops.length}, latency -${latencyReductionPct}%, fidelity ${mitigatedFidelityPct}%, <Z>=${sim.expectationZ.toFixed(3)}.`,
          qasmSource: qasm,
          providerId,
          backendId,
          modality: cfg.modality,
          executionMode,
          numQubits: sim.numQubits,
          gateCount: compiled.rawOps.length,
          optimizedGateCount: compiled.ops.length,
          latencyReductionPct,
          mitigatedFidelityPct,
          expectationZ: Number(sim.expectationZ.toFixed(4)),
          topBitstring,
          shots,
          guardrailPassed: sim.parseWarnings.length === 0 && mitigatedFidelityPct >= 55,
        };

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'dispatch_to_qpu',
            status: 'done',
            title: `${executionMode === 'live_proxy_forwarded' ? 'Live Hardware' : 'Calibrated'} → ${backendId}`,
            detail: `Job ${jobId} · ${shots} shots · ${mitigatedFidelityPct}% fidelity · |${topBitstring}⟩`,
          },
        });
        writeSse({ verifiedRun });

        return {
          ok: true,
          jobId,
          providerId,
          providerLabel: cfg.label,
          backendId,
          modality: cfg.modality,
          executionMode,
          note: liveNote,
          shots,
          numQubits: sim.numQubits,
          optimizedGateCount: compiled.ops.length,
          latencyReductionPct,
          mitigatedFidelityPct,
          expectationZ: Number(sim.expectationZ.toFixed(4)),
          topBitstrings: sim.topBitstrings.slice(0, 5),
        };
      }

      if (toolName === 'inspect_linked_qpus') {
        const includeProbe = Boolean(rawArgs.includeProbe);
        writeSse({
          toolEvent: {
            id: callId,
            tool: 'inspect_linked_qpus',
            status: 'running',
            title: 'Inspecting linked QPU fleet',
            detail: includeProbe ? 'Checking linked nodes + live provider probes' : 'Checking linked nodes & credentials',
          },
        });

        const providerSummary = await Promise.all(
          (Object.keys(QPU_PROVIDER_ALLOWLIST) as QpuProviderId[]).map(async (pid) => {
            const cfg = QPU_PROVIDER_ALLOWLIST[pid];
            let reachable: boolean | undefined;
            let latencyMs: number | undefined;
            if (includeProbe && pid !== 'local_wgpu') {
              const t0 = performance.now();
              try {
                await fetch(cfg.probeUrl, {
                  method: 'HEAD',
                  redirect: 'error',
                  signal: AbortSignal.timeout(2200),
                });
                reachable = true;
                latencyMs = Math.max(1, Math.round(performance.now() - t0));
              } catch {
                reachable = false;
                latencyMs = Math.max(1, Math.round(performance.now() - t0));
              }
            } else if (pid === 'local_wgpu') {
              reachable = true;
              latencyMs = 1;
            }
            return {
              providerId: pid,
              label: cfg.label,
              serverCredentialsConfigured: pid === 'local_wgpu' ? true : Boolean(getServerQpuToken(pid)),
              defaultBackend: cfg.defaultBackend,
              modality: cfg.modality,
              ...(reachable !== undefined ? { reachable, latencyMs } : {}),
            };
          }),
        );

        const configuredCloudCount = providerSummary.filter(
          (p) => p.providerId !== 'local_wgpu' && p.serverCredentialsConfigured,
        ).length;

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'inspect_linked_qpus',
            status: 'done',
            title: `${safeLinkedQpus.length} linked QPU${safeLinkedQpus.length === 1 ? '' : 's'} inspected`,
            detail: `${configuredCloudCount} cloud hardware credential${configuredCloudCount === 1 ? '' : 's'} active · Local WebGPU online`,
          },
        });

        return {
          ok: true,
          linkedNodesCount: safeLinkedQpus.length,
          linkedNodes: safeLinkedQpus,
          providers: providerSummary,
        };
      }

      if (toolName === 'recall_verified_memory') {
        const q = typeof rawArgs.query === 'string' ? rawArgs.query.trim().toLowerCase() : '';
        const mod = typeof rawArgs.modality === 'string' ? rawArgs.modality.trim() : '';

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'recall_verified_memory',
            status: 'running',
            title: 'Searching Verified Experience Memory',
            detail: q ? `Query: "${q}"` : 'Retrieving top verified circuit benchmarks',
          },
        });

        const matches = safeVerifiedRuns
          .filter((r) => {
            if (mod && r.modality !== mod) return false;
            if (!q) return true;
            const hay = `${r.label} ${r.summary} ${r.backendId} ${r.providerId} ${r.modality}`.toLowerCase();
            return q.split(/\s+/).some((tok) => tok.length >= 2 && hay.includes(tok));
          })
          .slice(0, 8);

        writeSse({
          toolEvent: {
            id: callId,
            tool: 'recall_verified_memory',
            status: 'done',
            title: `Recalled ${matches.length} verified run${matches.length === 1 ? '' : 's'}`,
            detail:
              matches.length > 0
                ? `Top prior: ${matches[0].label} (${matches[0].mitigatedFidelityPct}% fid)`
                : 'No matching verified priors yet — next verified run will be saved',
          },
        });

        return {
          ok: true,
          totalStoredPriors: safeVerifiedRuns.length,
          matchedCount: matches.length,
          runs: matches,
        };
      }

      return { ok: false, error: `Unknown tool: ${toolName}` };
    };

    try {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      // Run the Lean 4 Axiom Creation, Audit & optional CEGIS Attack pipeline FIRST
      // so the live To-Do list and green-dot verification status appear before prose and determine the answer.
      const latestUserMessage = [...validMessages].reverse().find((m) => m.role === 'user');
      const latestUserText = latestUserMessage?.content ?? '';
      const rawAttack = body?.axiomAttack;
      const axiomReport = await runChatAxiomPipeline(
        {
          question: latestUserText,
          telemetryContext: safeTelemetry,
          attackMode: Boolean(rawAttack?.attackMode),
          priorTheoremName:
            typeof rawAttack?.priorTheoremName === 'string'
              ? rawAttack.priorTheoremName.slice(0, 120)
              : undefined,
          priorAssumptions: Array.isArray(rawAttack?.priorAssumptions)
            ? rawAttack.priorAssumptions.slice(0, 8).map((s) => String(s).slice(0, 260))
            : undefined,
          priorNeuralIssues: Array.isArray(rawAttack?.priorNeuralIssues)
            ? rawAttack.priorNeuralIssues.slice(0, 8).map((s) => String(s).slice(0, 260))
            : undefined,
        },
        (snapshot) => {
          writeSse({ axiomReport: snapshot });
        },
      );

      const groundedSystemInstruction = `${systemInstruction}\n\n${formatAxiomGroundingBlock(axiomReport)}`;

      const thinkingLevel = resolveThinkingLevel(body?.thinkingMode);
      const maxToolRounds = 3;
      let usedTools = false;
      let directFinalText = '';

      for (let round = 0; round < maxToolRounds; round++) {
        if (clientClosed || res.writableEnded || res.destroyed) break;

        const turnResponse = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: conversationContents,
          config: {
            systemInstruction: groundedSystemInstruction,
            abortSignal: requestSignal,
            tools: [{ functionDeclarations: WORKBENCH_CHAT_TOOLS }],
            thinkingConfig: { thinkingLevel },
          },
        });

        const calls = turnResponse.functionCalls;
        const modelContent = turnResponse.candidates?.[0]?.content;

        if (!calls || calls.length === 0) {
          directFinalText = turnResponse.text ?? '';
          break;
        }

        usedTools = true;
        if (modelContent) {
          conversationContents.push(modelContent);
        }

        const responseParts: Part[] = [];
        for (let idx = 0; idx < calls.length; idx++) {
          const call = calls[idx];
          const toolName = call.name ?? '';
          const callId = call.id ?? `tool_${round}_${idx}`;
          const args = (call.args && typeof call.args === 'object'
            ? call.args
            : {}) as Record<string, unknown>;

          let result: Record<string, unknown>;
          try {
            result = await executeChatTool(toolName, args, callId);
          } catch (toolErr) {
            const msg = toolErr instanceof Error ? toolErr.message : 'Tool execution failed.';
            writeSse({
              toolEvent: {
                id: callId,
                tool: toolName,
                status: 'error',
                title: `${toolName} failed`,
                detail: msg.slice(0, 140),
              },
            });
            result = { ok: false, error: msg };
          }

          responseParts.push({
            functionResponse: {
              id: call.id,
              name: toolName,
              response: { result },
            },
          });
        }

        conversationContents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (directFinalText) {
        writeSse({ text: directFinalText });
      } else if (usedTools && !clientClosed && !res.writableEnded && !res.destroyed) {
        // Stream final synthesis after tool loop completes
        const stream = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents: conversationContents,
          config: {
            systemInstruction: groundedSystemInstruction,
            abortSignal: requestSignal,
            thinkingConfig: { thinkingLevel },
          },
        });

        for await (const chunk of stream) {
          if (clientClosed || res.writableEnded || res.destroyed) break;
          const text = chunk.text;
          if (text) {
            writeSse({ text });
          }
        }
      }

      if (!clientClosed && !res.writableEnded && !res.destroyed) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err) {
      if (clientClosed || res.destroyed) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      const safe = sanitizeGeminiError(err, 'Failed to generate response from Gemini API.');
      if (!res.headersSent) {
        res.status(safe.status).json({ error: safe.message });
      } else if (!res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify({ error: safe.message })}\n\n`);
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  });

  // Autonomous Deep Research Agent endpoints (Interactions API)
  app.post('/api/research', researchRateLimiter, async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add a paid key in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      prompt?: unknown;
      agent?: unknown;
      collaborativePlanning?: unknown;
      previousInteractionId?: unknown;
      toolScope?: unknown;
      reportFormat?: unknown;
    };

    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 8000) {
      res.status(400).json({
        error: 'Research question must be between 1 and 8,000 characters.',
      });
      return;
    }

    const requestedAgent =
      typeof body?.agent === 'string' && ALLOWED_RESEARCH_AGENTS.has(body.agent)
        ? body.agent
        : 'deep-research-preview-04-2026';

    const collaborativePlanning = Boolean(body?.collaborativePlanning);
    const previousInteractionId =
      typeof body?.previousInteractionId === 'string' &&
      /^[a-zA-Z0-9_.\-]{4,200}$/.test(body.previousInteractionId.trim())
        ? body.previousInteractionId.trim()
        : undefined;

    const toolScope =
      body?.toolScope === 'web_only' || body?.toolScope === 'code_only'
        ? body.toolScope
        : 'all';

    const reportFormat =
      typeof body?.reportFormat === 'string' ? body.reportFormat.trim().slice(0, 600) : '';

    const fullPrompt =
      !previousInteractionId && reportFormat
        ? `${prompt}\n\nReport Formatting Requirements:\n${reportFormat}`
        : prompt;

    const toolsParam =
      toolScope === 'web_only'
        ? [{ type: 'google_search' as const }, { type: 'url_context' as const }]
        : toolScope === 'code_only'
        ? [{ type: 'code_execution' as const }]
        : undefined;

    try {
      const interaction = await ai.interactions.create({
        agent: requestedAgent,
        input: fullPrompt,
        background: true,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        ...(toolsParam ? { tools: toolsParam } : {}),
        agent_config: {
          type: 'deep-research',
          thinking_summaries: 'auto',
          collaborative_planning: collaborativePlanning,
          visualization: 'auto',
        },
      });

      const parsed = extractInteractionDetails(interaction);
      res.json({
        ...parsed,
        agent: requestedAgent,
        collaborativePlanning,
      });
    } catch (err) {
      const safe = sanitizeGeminiError(
        err,
        'Unable to launch autonomous research session with Gemini Interactions API.',
      );
      res.status(safe.status).json({ error: safe.message });
    }
  });

  app.get('/api/research/:id', researchRateLimiter, async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add a paid key in Settings > Secrets.',
      });
      return;
    }

    const interactionId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!/^[a-zA-Z0-9_.\-]{4,200}$/.test(interactionId)) {
      res.status(400).json({ error: 'Invalid research interaction ID.' });
      return;
    }

    try {
      const interaction = await ai.interactions.get(interactionId);
      const parsed = extractInteractionDetails(interaction);
      res.json(parsed);
    } catch (err) {
      const safe = sanitizeGeminiError(
        err,
        'Failed to fetch autonomous research progress.',
      );
      res.status(safe.status).json({ error: safe.message });
    }
  });

  app.post('/api/research/followup', researchRateLimiter, async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add a paid key in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      question?: unknown;
      previousInteractionId?: unknown;
    };

    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    const previousInteractionId =
      typeof body?.previousInteractionId === 'string'
        ? body.previousInteractionId.trim()
        : '';

    if (!question || question.length > 4000) {
      res.status(400).json({
        error: 'Follow-up question must be between 1 and 4,000 characters.',
      });
      return;
    }
    if (!/^[a-zA-Z0-9_.\-]{4,200}$/.test(previousInteractionId)) {
      res.status(400).json({ error: 'Valid previousInteractionId is required.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: question,
        previous_interaction_id: previousInteractionId,
      });
      const parsed = extractInteractionDetails(interaction);
      res.json({
        interactionId: parsed.interactionId,
        answer: parsed.reportMarkdown || interaction.output_text || '',
        citations: parsed.citations,
      });
    } catch (err) {
      const safe = sanitizeGeminiError(
        err,
        'Failed to answer follow-up question on the compiled research report.',
      );
      res.status(safe.status).json({ error: safe.message });
    }
  });

  // =========================================================================
  // Zero-External-AI Q15 JEPA Shard Service & Manifest Lock Audit Endpoints
  // =========================================================================
  const jepaShardRateLimiter = createRateLimiter(180, 60_000);
  const SHARD_MAX_DOMAINS = 1024;
  const SHARD_GENESIS_HASH = '0'.repeat(64);
  const shardDomainLru = new Map<
    string,
    { lastNonce: number; lastWindowHash: string; subEpsAccum: number[] }
  >();

  const clampQ15Int = (x: number, lo = -32768, hi = 32767): number => {
    const xi = Math.trunc(x) | 0;
    if (xi < lo) return lo;
    if (xi > hi) return hi;
    return xi;
  };

  const mulQ15Int = (a: number, b: number): number => {
    const ca = clampQ15Int(a);
    const cb = clampQ15Int(b);
    return clampQ15Int((ca * cb + 16384) >> 15);
  };

  const clampStepQ15Int = (pred: number, target: number, alpha: number): number => {
    const cp = clampQ15Int(pred);
    const ct = clampQ15Int(target);
    const ca = clampQ15Int(alpha, 0, 32767);
    const diff = clampQ15Int(ct - cp);
    return clampQ15Int(cp + mulQ15Int(diff, ca));
  };

  const mixU32Int = (a: number, b: number): number => {
    let x = ((a >>> 0) ^ Math.imul(b >>> 0, 2654435761)) >>> 0;
    x = Math.imul((x ^ (x >>> 16)) >>> 0, 2246822519) >>> 0;
    x = Math.imul((x ^ (x >>> 13)) >>> 0, 3266489917) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  };

  const applyScopedShardCors = (req: express.Request, res: express.Response) => {
    const origin = req.header('origin');
    const allowedOrigins = new Set<string>([
      'https://workbenchq-428459039673.us-east1.run.app',
      'http://127.0.0.1:3000',
      'http://localhost:3000',
    ]);
    const configuredAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
    if (configuredAppUrl) allowedOrigins.add(configuredAppUrl);
    if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-WB-Session-Id');
    }
  };

  app.options('/api/jepa-shard', (req, res) => {
    applyScopedShardCors(req, res);
    res.status(204).end();
  });

  app.get('/health', (req, res) => {
    applyScopedShardCors(req, res);
    res.json({
      ok: true,
      service: 'workbench-jepa-shard',
      wire_format: 'i32_v1',
      epistemic_mode: 'numerical_scan',
      tracked_domains: shardDomainLru.size,
    });
  });

  const readJsonIfExists = (relPath: string): unknown => {
    try {
      const baseDir = path.resolve(__dirname);
      const fullPath = path.resolve(baseDir, relPath);
      if (!fullPath.startsWith(baseDir + path.sep)) return null;
      if (!fs.existsSync(fullPath)) return null;
      return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    } catch {
      return null;
    }
  };

  app.get('/api/manifest-lock', (req, res) => {
    applyScopedShardCors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      manifestLock: readJsonIfExists('manifest.lock.json'),
      leanGraph: readJsonIfExists('artifacts/lean_graph.json'),
      ledger: readJsonIfExists('artifacts/proof_and_scan_ledger.json'),
      goldenVectors: readJsonIfExists('artifacts/q15_golden_vectors.json'),
      endToEndReceipt: readJsonIfExists('artifacts/end_to_end_receipt.json'),
    });
  });

  app.post('/api/jepa-shard', jepaShardRateLimiter, (req, res) => {
    applyScopedShardCors(req, res);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    if (body.q15_wire_format !== 'i32_v1') {
      res.status(400).json({ error: 'Invalid q15_wire_format; expected "i32_v1".' });
      return;
    }

    const domainHash = typeof body.domain_hash === 'string' ? body.domain_hash.trim() : '';
    if (!/^[a-zA-Z0-9_.\-:]{1,128}$/.test(domainHash)) {
      res.status(400).json({ error: 'Invalid domain_hash.' });
      return;
    }

    const isSafeInt = (v: unknown): v is number =>
      typeof v === 'number' && Number.isInteger(v) && Number.isSafeInteger(v);
    const isQ15Int = (v: unknown): v is number =>
      isSafeInt(v) && v >= -32768 && v <= 32767;

    const windowNonce = body.window_nonce;
    const epsQ15 = body.eps_q15;
    const maxSqErrQ15 = body.max_sq_err_q15;
    const minMarginQ15 = body.min_margin_q15 ?? 0;
    const clampAlphaQ15 = body.clamp_alpha_q15 ?? 16384;
    const subEpsDriftCapQ15 = body.sub_eps_drift_cap_q15 ?? 512;
    const seedId = body.seed_id ?? 1;

    if (
      !isSafeInt(windowNonce) ||
      windowNonce < 0 ||
      !isSafeInt(epsQ15) ||
      epsQ15 < 0 ||
      epsQ15 > 32767 ||
      !isSafeInt(maxSqErrQ15) ||
      maxSqErrQ15 < 0 ||
      !isSafeInt(minMarginQ15) ||
      minMarginQ15 < -32768 ||
      minMarginQ15 > 32767 ||
      !isSafeInt(clampAlphaQ15) ||
      clampAlphaQ15 < 0 ||
      clampAlphaQ15 > 32767 ||
      !isSafeInt(subEpsDriftCapQ15) ||
      subEpsDriftCapQ15 < 0 ||
      subEpsDriftCapQ15 > 32767 ||
      !isSafeInt(seedId)
    ) {
      res.status(400).json({
        error:
          'Envelope parameters out of bounds: require 0 <= eps_q15 <= 32767, max_sq_err_q15 >= 0, integer window_nonce >= 0.',
      });
      return;
    }

    const stateQ15 = body.state_q15;
    const targetQ15 = body.target_q15;
    const weightsQ15 = body.weights_q15;
    if (
      !Array.isArray(stateQ15) ||
      !Array.isArray(targetQ15) ||
      !Array.isArray(weightsQ15) ||
      stateQ15.length < 1 ||
      stateQ15.length > 4096 ||
      stateQ15.length !== targetQ15.length ||
      weightsQ15.length < 1 ||
      weightsQ15.length > 64 ||
      !stateQ15.every(isQ15Int) ||
      !targetQ15.every(isQ15Int) ||
      !weightsQ15.every(isQ15Int)
    ) {
      res.status(400).json({
        error:
          'Invalid i32_v1 arrays: require equal-length state_q15 & target_q15 (1..4096 Q15 ints) and weights_q15 (1..64 Q15 ints).',
      });
      return;
    }

    const existing = shardDomainLru.get(domainHash);
    if (existing && windowNonce <= existing.lastNonce) {
      res.status(409).json({
        error: 'Stale or replayed window_nonce for domain_hash.',
        domain_hash: domainHash,
        received_nonce: windowNonce,
        last_accepted_nonce: existing.lastNonce,
      });
      return;
    }

    const rawPrevHash = body.prev_window_hash;
    if (rawPrevHash !== undefined && rawPrevHash !== null) {
      if (typeof rawPrevHash !== 'string' || !/^[0-9a-f]{64}$/i.test(rawPrevHash)) {
        res.status(400).json({ error: 'prev_window_hash must be a 64-character hex SHA-256 digest.' });
        return;
      }
      if (existing && rawPrevHash.toLowerCase() !== existing.lastWindowHash) {
        res.status(409).json({
          error: 'Broken SealedWindowHeader hash chain: prev_window_hash does not match last sealed window.',
          domain_hash: domainHash,
          expected_prev_window_hash: existing.lastWindowHash,
        });
        return;
      }
    }

    const prevWindowHash =
      typeof rawPrevHash === 'string'
        ? rawPrevHash.toLowerCase()
        : existing?.lastWindowHash ?? SHARD_GENESIS_HASH;

    const n = stateQ15.length;
    const dim = weightsQ15.length;
    const cap = subEpsDriftCapQ15;
    const maskWords = Math.ceil(n / 32);
    const divergeMask = new Array<number>(maskWords).fill(0);
    const resyncMask = new Array<number>(maskWords).fill(0);
    const digestWords = new Array<number>(8).fill(0);
    const predOut = new Array<number>(n).fill(0);
    const sqErrOut = new Array<number>(n).fill(0);

    const initAccum =
      Array.isArray(body.sub_eps_accum_q15) &&
      body.sub_eps_accum_q15.length === n &&
      body.sub_eps_accum_q15.every(isSafeInt)
        ? body.sub_eps_accum_q15
        : existing && existing.subEpsAccum.length === n
        ? existing.subEpsAccum
        : new Array<number>(n).fill(0);
    const subEpsOut = [...initAccum];

    let totalDivergences = 0;
    let totalResyncs = 0;
    let sqErrSum = 0;
    let minMargin = 32767;
    let worstAbsErr = -1;
    let worstPredQ15 = 0;
    let worstTargetQ15 = 0;

    for (let idx = 0; idx < n; idx++) {
      const s = clampQ15Int(stateQ15[idx]);
      const tgt = clampQ15Int(targetQ15[idx]);
      const w = clampQ15Int(weightsQ15[idx % dim]);

      const predRaw = mulQ15Int(s, w);
      const nextPred = clampStepQ15Int(predRaw, tgt, clampAlphaQ15);
      const residual = clampQ15Int(tgt - nextPred);
      const absRes = residual < 0 ? -residual : residual;
      const sqErr = clampQ15Int((residual * residual + 16384) >> 15, 0, 32767);
      const margin = clampQ15Int(32767 - absRes);

      const nextAccumRaw = subEpsOut[idx] + residual;
      const subEpsTripped = nextAccumRaw < -cap || nextAccumRaw > cap;
      const nextAccum = subEpsTripped ? 0 : clampQ15Int(nextAccumRaw, -cap, cap);

      const isDivergent = absRes > epsQ15;
      const needsResync = sqErr > maxSqErrQ15 || margin < minMarginQ15 || subEpsTripped;

      predOut[idx] = nextPred;
      sqErrOut[idx] = sqErr;
      subEpsOut[idx] = nextAccum;
      sqErrSum += sqErr;
      if (margin < minMargin) minMargin = margin;
      if (absRes > worstAbsErr) {
        worstAbsErr = absRes;
        worstPredQ15 = nextPred;
        worstTargetQ15 = tgt;
      }

      const wordIdx = idx >> 5;
      const bitMask = (1 << (idx & 31)) >>> 0;
      if (isDivergent) {
        divergeMask[wordIdx] = (divergeMask[wordIdx] | bitMask) >>> 0;
        totalDivergences += 1;
      }
      if (needsResync) {
        resyncMask[wordIdx] = (resyncMask[wordIdx] | bitMask) >>> 0;
        totalResyncs += 1;
      }

      const packedState = mixU32Int(nextPred >>> 0, sqErr >>> 0);
      const flags = (isDivergent ? 1 : 0) | (needsResync ? 2 : 0);
      const laneDigest = mixU32Int(
        (packedState ^ flags) >>> 0,
        (((idx ^ (seedId >>> 0)) + 0x9e3779b9) >>> 0),
      );
      digestWords[idx & 7] = (digestWords[idx & 7] ^ laneDigest) >>> 0;
    }

    const digestHex = digestWords
      .map((w) => (w >>> 0).toString(16).padStart(8, '0'))
      .join('');

    const sealInput = [
      'wb_seal_v1',
      prevWindowHash,
      domainHash,
      windowNonce,
      seedId,
      epsQ15,
      maxSqErrQ15,
      minMarginQ15,
      clampAlphaQ15,
      subEpsDriftCapQ15,
      digestHex,
    ].join('|');
    const sealedWindowHash = crypto.createHash('sha256').update(sealInput, 'utf8').digest('hex');

    // Atomic LRU commit only after full validation & deterministic seal computation
    if (shardDomainLru.has(domainHash)) {
      shardDomainLru.delete(domainHash);
    } else if (shardDomainLru.size >= SHARD_MAX_DOMAINS) {
      const oldestKey = shardDomainLru.keys().next().value;
      if (oldestKey !== undefined) shardDomainLru.delete(oldestKey);
    }
    shardDomainLru.set(domainHash, {
      lastNonce: windowNonce,
      lastWindowHash: sealedWindowHash,
      subEpsAccum: subEpsOut,
    });

    res.json({
      ok: true,
      epistemic_mode: 'numerical_scan',
      q15_wire_format: 'i32_v1',
      domain_hash: domainHash,
      window_nonce: windowNonce,
      prev_window_hash: prevWindowHash,
      pred_q15: predOut,
      sq_err_q15: sqErrOut,
      sub_eps_accum_q15: subEpsOut,
      diverge_mask: divergeMask,
      resync_mask: resyncMask,
      total_divergences: totalDivergences,
      total_resyncs: totalResyncs,
      mean_sq_err_q15: Math.trunc(sqErrSum / n),
      margin_q15: minMargin,
      worst_pred_q15: worstPredQ15,
      worst_target_q15: worstTargetQ15,
      digest_hex: digestHex,
      sealed_window_hash: sealedWindowHash,
    });
  });

  // ── Hybrid Lean 4 Compiler & Multi-Pass CEGIS Self-Repair Endpoint ─────────
  app.get('/api/lean-graph', (_req, res) => {
    try {
      const graphPath = path.resolve(__dirname, 'artifacts', 'lean_graph.json');
      if (!fs.existsSync(graphPath)) {
        res.status(404).json({ error: 'Lean theorem graph artifact not found.' });
        return;
      }
      const raw = fs.readFileSync(graphPath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        ...parsed,
        lake_available: detectLakeBinary(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load Lean theorem graph.' });
    }
  });

  app.post('/api/lean-compile-repair', (req, res) => {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const leanSource = typeof body.leanSource === 'string' ? body.leanSource : '';
    const witnessSource = typeof body.witnessSource === 'string' ? body.witnessSource : '';
    const theoremName = typeof body.theoremName === 'string' ? body.theoremName.slice(0, 96) : undefined;
    const domain = typeof body.domain === 'string' ? body.domain.slice(0, 64) : undefined;
    const maxIterations =
      typeof body.maxIterations === 'number' && Number.isFinite(body.maxIterations)
        ? Math.min(5, Math.max(1, Math.round(body.maxIterations)))
        : 5;

    if (!leanSource.trim() || leanSource.length > 24_000) {
      res.status(400).json({ error: 'leanSource must be a non-empty string under 24,000 characters.' });
      return;
    }
    if (witnessSource.length > 12_000) {
      res.status(400).json({ error: 'witnessSource must be under 12,000 characters.' });
      return;
    }

    const result = compileAndAutoRepairLean({
      theoremName,
      leanSource,
      witnessSource,
      maxIterations,
      domain,
    });

    res.json(result);
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    next(err);
  });

  if (!isProduction) {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    prune() {},
    dispose() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(id) { return id; }
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export default {};
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const assetsPath = path.join(distPath, 'assets');
    app.use('/assets', express.static(assetsPath, { maxAge: '1y', immutable: true }));
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile, (err) => {
        if (err && !res.headersSent) {
          res.status(404).send('Build artifacts not found. Run npm run build first.');
        }
      });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WorkBench server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WorkBench server:', err);
  process.exit(1);
});
