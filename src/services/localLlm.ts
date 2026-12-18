/**
 * Small language model that runs entirely in the browser (WebGPU via WebLLM).
 *
 * No cloud inference: weights are downloaded once from the public model
 * registry and cached by the browser; every token is generated on this device.
 * The deterministic JEPA/Lean template engine still produces the grounded
 * answer. The local model only rewrites that answer into plain prose for the
 * user's question, and the engine answer stays attached underneath as the
 * verifier's record.
 */

export interface LocalLlmModelOption {
  id: string;
  label: string;
  sizeLabel: string;
}

export const LOCAL_LLM_MODELS: LocalLlmModelOption[] = [
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B', sizeLabel: '~0.4 GB' },
  { id: 'SmolLM2-360M-Instruct-q4f16_1-MLC', label: 'SmolLM2 360M', sizeLabel: '~0.3 GB' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B', sizeLabel: '~0.9 GB' },
];

export interface LocalLlmSettings {
  enabled: boolean;
  modelId: string;
}

export type LocalLlmPhase = 'idle' | 'unsupported' | 'loading' | 'ready' | 'generating' | 'error';

export interface LocalLlmStatus {
  phase: LocalLlmPhase;
  progress: number; // 0..1 while loading
  detail: string;
  loadedModelId: string | null;
}

const SETTINGS_KEY = 'workbench_local_llm_v1';
const DEFAULT_SETTINGS: LocalLlmSettings = { enabled: false, modelId: LOCAL_LLM_MODELS[0].id };

type Listener = () => void;
const listeners = new Set<Listener>();
let status: LocalLlmStatus = { phase: 'idle', progress: 0, detail: '', loadedModelId: null };
let settingsCache: LocalLlmSettings | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let engine: any = null;
let enginePromise: Promise<unknown> | null = null;

const emit = () => listeners.forEach((l) => l());
const setStatus = (patch: Partial<LocalLlmStatus>) => {
  status = { ...status, ...patch };
  emit();
};

export const subscribeLocalLlm = (l: Listener): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getLocalLlmStatus = (): LocalLlmStatus => status;

export const getLocalLlmSettings = (): LocalLlmSettings => {
  if (settingsCache) return settingsCache;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as Partial<LocalLlmSettings>) : {};
    const modelId = LOCAL_LLM_MODELS.some((m) => m.id === parsed.modelId)
      ? (parsed.modelId as string)
      : DEFAULT_SETTINGS.modelId;
    settingsCache = { enabled: Boolean(parsed.enabled), modelId };
  } catch {
    settingsCache = { ...DEFAULT_SETTINGS };
  }
  return settingsCache;
};

export const setLocalLlmSettings = (patch: Partial<LocalLlmSettings>): LocalLlmSettings => {
  settingsCache = { ...getLocalLlmSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settingsCache));
  } catch {
    /* storage unavailable: keep in memory */
  }
  emit();
  return settingsCache;
};

export const isWebGpuAvailable = (): boolean =>
  typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean((navigator as { gpu?: unknown }).gpu);

export const localLlmLabel = (modelId: string): string =>
  LOCAL_LLM_MODELS.find((m) => m.id === modelId)?.label ?? modelId;

/** Load (or switch to) the chosen model. Resolves when it is ready to generate. */
export const loadLocalLlm = async (modelId = getLocalLlmSettings().modelId): Promise<boolean> => {
  if (!isWebGpuAvailable()) {
    setStatus({ phase: 'unsupported', detail: 'This browser has no WebGPU, so the local model cannot run here.' });
    return false;
  }
  if (engine && status.loadedModelId === modelId) return true;
  if (enginePromise) {
    await enginePromise.catch(() => {});
    if (engine && status.loadedModelId === modelId) return true;
  }
  setStatus({ phase: 'loading', progress: 0, detail: `Loading ${localLlmLabel(modelId)} on this device…` });
  enginePromise = (async () => {
    const webllmUrl = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
    const webllm = (await import(/* @vite-ignore */ webllmUrl)) as {
      CreateMLCEngine: (
        model: string,
        opts: { initProgressCallback: (r: { progress: number; text: string }) => void },
      ) => Promise<unknown>;
    };
    if (engine) {
      await engine.reload(modelId);
    } else {
      engine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (r: { progress: number; text: string }) =>
          setStatus({ progress: r.progress, detail: r.text }),
      });
    }
  })();
  try {
    await enginePromise;
    setStatus({ phase: 'ready', progress: 1, detail: `${localLlmLabel(modelId)} ready on this device`, loadedModelId: modelId });
    return true;
  } catch (err) {
    engine = null;
    setStatus({
      phase: 'error',
      progress: 0,
      detail: `Could not load the model${err instanceof Error && err.message ? ` (${err.message})` : ''}. The first load downloads it once; check the connection and try again.`,
      loadedModelId: null,
    });
    return false;
  } finally {
    enginePromise = null;
  }
};

const SYSTEM_PROMPT = [
  'You are the WorkBenchQ assistant running on the user\'s own device.',
  'You are given the user\'s question and an ENGINE ANSWER produced by a deterministic verifier.',
  'Write a clear, direct answer to the question in plain language, using only facts that appear in the ENGINE ANSWER or that are general knowledge.',
  'Never invent numbers, theorem names, hashes or verification results. Copy any number you use exactly.',
  'Do not claim anything was proved or machine-checked unless the ENGINE ANSWER says so. Keep it under 250 words.',
].join(' ');

export interface LocalLlmRewriteInput {
  question: string;
  engineAnswer: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  signal?: AbortSignal;
  onToken: (textSoFar: string) => void;
}

/** Stream a local-model answer grounded in the engine answer. Returns the full text. */
export const rewriteWithLocalLlm = async (input: LocalLlmRewriteInput): Promise<string> => {
  const ok = await loadLocalLlm();
  if (!ok || !engine) throw new Error(status.detail || 'Local model unavailable.');
  setStatus({ phase: 'generating' });
  const history = (input.history ?? []).slice(-4).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 1200),
  }));
  let out = '';
  try {
    const chunks = await engine.chat.completions.create({
      stream: true,
      temperature: 0.3,
      max_tokens: 420,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        ...history,
        {
          role: 'user',
          content: `QUESTION:\n${input.question}\n\nENGINE ANSWER:\n${input.engineAnswer.slice(0, 6000)}`,
        },
      ],
    });
    for await (const chunk of chunks) {
      if (input.signal?.aborted) {
        engine.interruptGenerate?.();
        break;
      }
      const delta = chunk?.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        out += delta;
        input.onToken(out);
      }
    }
  } finally {
    setStatus({ phase: 'ready' });
  }
  return out.trim();
};

export interface LocalLlmCommandCandidate {
  id: string;
  label: string;
  section: string;
  hint?: string;
}

/**
 * Uses the already-loaded on-device WebLLM to map a natural-language request
 * to one of the available app action IDs. Returns null immediately if the local
 * model is not loaded yet so the deterministic local NLU fallback handles it with 0 latency.
 */
export const translatePlainLanguageCommandWithLocalLlm = async (
  requestText: string,
  actions: LocalLlmCommandCandidate[],
): Promise<{ actionId: string; reason: string; modelLabel: string } | null> => {
  if (!engine || status.phase !== 'ready' || !status.loadedModelId) return null;
  const trimmed = requestText.trim();
  if (trimmed.length < 3 || actions.length === 0) return null;

  const catalog = actions
    .slice(0, 48)
    .map((a) => `${a.id} | ${a.section}: ${a.label}${a.hint ? ` (${a.hint})` : ''}`)
    .join('\n');

  setStatus({ phase: 'generating' });
  try {
    const resp = await engine.chat.completions.create({
      stream: false,
      temperature: 0.1,
      max_tokens: 96,
      messages: [
        {
          role: 'system',
          content:
            'Map the user request to the single best ACTION ID from the catalog. Reply strictly as JSON: {"actionId":"<id>","reason":"<short 10-word reason>"} or {"actionId":null,"reason":"none"}. Never invent an ID.',
        },
        {
          role: 'user',
          content: `CATALOG:\n${catalog}\n\nREQUEST: ${trimmed}`,
        },
      ],
    });
    const raw = String(resp?.choices?.[0]?.message?.content ?? '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as { actionId?: unknown; reason?: unknown };
    const matchedId = typeof parsed.actionId === 'string' ? parsed.actionId.trim() : '';
    if (!matchedId || !actions.some((a) => a.id === matchedId)) return null;
    return {
      actionId: matchedId,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 140)
          : 'Matched by local device model',
      modelLabel: localLlmLabel(status.loadedModelId),
    };
  } catch {
    return null;
  } finally {
    setStatus({ phase: 'ready' });
  }
};

/**
 * Generates a plain-language summary of an agent paper using the local device model.
 * Strictly non-formal: kept visually and structurally separate from the Lean 4 proof.
 */
export const summarizePaperWithLocalLlm = async (input: {
  title: string;
  domain: string;
  abstractText: string;
  theoremName?: string;
}): Promise<{ summary: string; modelLabel: string } | null> => {
  if (!engine || status.phase !== 'ready' || !status.loadedModelId) return null;
  setStatus({ phase: 'generating' });
  try {
    const resp = await engine.chat.completions.create({
      stream: false,
      temperature: 0.25,
      max_tokens: 180,
      messages: [
        {
          role: 'system',
          content:
            'Summarize this research note in 2-3 clear plain-English sentences for a human reader. Do NOT claim the proof was verified or invent numbers; this summary is strictly an informal reading aid kept separate from the formal proof.',
        },
        {
          role: 'user',
          content: `TITLE: ${input.title}\nDOMAIN: ${input.domain}\nTHEOREM: ${input.theoremName ?? 'n/a'}\nCONTENT:\n${input.abstractText.slice(0, 2400)}`,
        },
      ],
    });
    const text = String(resp?.choices?.[0]?.message?.content ?? '').trim();
    if (!text) return null;
    return { summary: text, modelLabel: localLlmLabel(status.loadedModelId) };
  } catch {
    return null;
  } finally {
    setStatus({ phase: 'ready' });
  }
};

/**
 * Summarizes a chat into a crisp 3–6 word title using the already-loaded on-device WebLLM.
 * Returns null immediately if the model is not loaded so the instant deterministic
 * summarizer can name the thread with zero added latency.
 */
export const summarizeChatTitleWithLocalLlm = async (
  turns: Array<{ role: 'user' | 'assistant'; content: string }>,
): Promise<string | null> => {
  if (!engine || status.phase !== 'ready' || !status.loadedModelId) return null;
  const excerpt = turns
    .slice(0, 4)
    .map(
      (t) =>
        `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content
          .replace(/\[\[WB_ACTION:[\s\S]*?\]\]/g, '')
          .slice(0, 360)}`,
    )
    .join('\n');
  if (!excerpt.trim()) return null;

  setStatus({ phase: 'generating' });
  try {
    const resp = await engine.chat.completions.create({
      stream: false,
      temperature: 0.2,
      max_tokens: 24,
      messages: [
        {
          role: 'system',
          content:
            'Summarize this conversation into a concise 3 to 6 word title in Title Case. Output ONLY the title with no quotes, prefix, or trailing punctuation.',
        },
        {
          role: 'user',
          content: excerpt,
        },
      ],
    });
    const raw = String(resp?.choices?.[0]?.message?.content ?? '')
      .replace(/^["'`“”\s]+|["'`“”\s.!?]+$/g, '')
      .replace(/^(?:title|summary)\s*:\s*/i, '')
      .split(/\r?\n/)[0]
      ?.trim();
    if (!raw || raw.length < 3 || raw.length > 64) return null;
    return raw;
  } catch {
    return null;
  } finally {
    setStatus({ phase: 'ready' });
  }
};


