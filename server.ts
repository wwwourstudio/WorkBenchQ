import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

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

  const QPU_PROVIDER_ALLOWLIST: Record<string, { label: string; probeUrl: string; submitUrl?: string }> = {
    ibm: { label: 'IBM Quantum Runtime', probeUrl: 'https://quantum.ibm.com/' },
    ionq: { label: 'IonQ Cloud API', probeUrl: 'https://api.ionq.co/', submitUrl: 'https://api.ionq.co/v0.3/jobs' },
    quera: { label: 'QuEra Computing', probeUrl: 'https://www.quera.com/' },
    rigetti: { label: 'Rigetti QCS', probeUrl: 'https://qcs.rigetti.com/' },
    local_wgpu: { label: 'Local WebGPU / Rust Rack', probeUrl: `http://localhost:${PORT}/api/health` },
  };

  interface ServerQpuJob {
    sessionId: string;
    jobId: string;
    providerId: 'ibm' | 'ionq' | 'quera' | 'rigetti' | 'local_wgpu';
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

  app.post('/api/qpu/probe', qpuRateLimiter, async (req, res) => {
    const providerId = typeof req.body?.providerId === 'string' ? req.body.providerId.trim() : '';
    const entry = QPU_PROVIDER_ALLOWLIST[providerId];
    if (!entry) {
      res.status(400).json({ error: 'Unsupported cloud provider identifier.' });
      return;
    }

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
    if (!QPU_PROVIDER_ALLOWLIST[providerId]) {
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

    const allowlistedSubmit = QPU_PROVIDER_ALLOWLIST[providerId].submitUrl;

    if (callerToken && allowlistedSubmit) {
      try {
        const upstream = await fetch(allowlistedSubmit, {
          method: 'POST',
          headers: {
            Authorization: `apiKey ${callerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            target: backendId,
            shots,
            input: { format: dialect, body: program.slice(0, 8000) },
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(3500),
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

    const sessionId = getSessionScope(req);
    const nowMs = Date.now();
    const job: ServerQpuJob = {
      sessionId,
      jobId: `qpu_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      providerId: providerId as ServerQpuJob['providerId'],
      backendId,
      dialect,
      shots,
      createdAtMs: nowMs,
      submittedAt: new Date(nowMs).toISOString(),
      estimatedQueueSec: providerId === 'local_wgpu' ? 2 : 6,
      executionMode,
      riskScore: Math.max(0, Math.min(1, Number(body?.riskScore) || 0)),
      journalHash:
        typeof body?.journalHash === 'string' && body.journalHash.trim()
          ? body.journalHash.trim().slice(0, 64)
          : '5154534500000000',
      expectationZ: Number.isFinite(Number(body?.expectationZ)) ? Number(body?.expectationZ) : 0,
      topBitstring:
        typeof body?.topBitstring === 'string' ? body.topBitstring.slice(0, 16) : '0000',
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
        ? body.telemetryContext.slice(0, 2200)
        : '';

    const systemInstruction = [
      'You are WorkBench AI, a crisp, helpful neuro-quantum engineering & formal verification assistant.',
      'Help the user design and analyze OpenQASM 3.0 & Cirq circuits, inspect Bloch sphere phase/amplitudes, tune Q15 divergence bounds (eps_q15, max_delta_q15, max_resync_ticks), compare WebGPU vs CPU micro-burst latency, verify Lean 4 invariants, and interpret 200k Monte Carlo stress tests.',
      'When the user explicitly asks you to update WorkBench state (e.g., set eps_q15, run a preset circuit, open Viewport/Compiler/Overview/Audit), include at most ONE single-line directive at the very end of your response in exact format:',
      '[[WB_ACTION:{"type":"set_envelope","epsQ15":64,"tab":"viewport"}]] or [[WB_ACTION:{"type":"select_preset","presetId":"qaoa_maxcut_6q","tab":"compiler"}]] or [[WB_ACTION:{"type":"navigate","tab":"audit"}]] or [[WB_ACTION:{"type":"run_stress"}]] or [[WB_ACTION:{"type":"open_qpu_connect"}]]',
      'Valid presetId values: qaoa_maxcut_6q, vqe_h2_4q, ghz_entangle_6q, grover_oracle_5q, surface_d3_8q. Valid tab values: overview, viewport, compiler, neural, sweeps, audit, research. Use open_qpu_connect whenever the user asks how to connect their quantum computer or QPU via WebGPU / wgpu.',
      'WorkBench capabilities: JEPA Quantum World Model (Joint-Embedding Predictive Architecture in Q15 latent space with stop-gradient EMA target encoder, VICReg collapse guard, shot-noise invariance, and TorchLean-bounded multi-step rollout), Compute-Only Free Will surprisal stream compaction (drops predictable states at 0 bytes; emits 12B surprise spikes only and runs Lean-clamped Fisher-LMS online adaptation), WebGPU Samples (dot4I8Packed DP4a, enable subgroups, indirect dispatch, timestamp queries), Google Dawn/Tint (chromium_experimental_subgroup_matrix, f16/DP4a polyfills), Rust #[repr(C)] zerocopy + wasm32 +simd128 + const fn LUTs, Google QuantumLib (Cirq, qsim, Qualtran, OpenFermion), TorchLean IBP, and DeepMind formal-quantum-computation QHL.',
      'Keep explanations clear, structured, and concise.',
      safeTelemetry ? `Live WorkBench Telemetry Snapshot:\n${safeTelemetry}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const contents = validMessages.slice(-16).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content.slice(0, 8000) }],
    }));

    const clientAbort = new AbortController();
    let clientClosed = false;
    const onClose = () => {
      if (!res.writableFinished) {
        clientClosed = true;
        clientAbort.abort();
      }
    };
    res.on('close', onClose);
    const requestSignal = AbortSignal.any([clientAbort.signal, AbortSignal.timeout(60_000)]);

    try {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          abortSignal: requestSignal,
          thinkingConfig: {
            thinkingLevel: resolveThinkingLevel(body?.thinkingMode),
          },
        },
      });

      for await (const chunk of stream) {
        if (clientClosed || res.writableEnded || res.destroyed) {
          break;
        }
        const text = chunk.text;
        if (text) {
          res.write(`data: ${JSON.stringify({ text })}\n\n`);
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
