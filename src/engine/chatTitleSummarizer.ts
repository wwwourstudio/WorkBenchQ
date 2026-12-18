import { summarizeChatTitleWithLocalLlm } from '../services/localLlm';

export interface ChatTitleTurn {
  role: 'user' | 'assistant';
  content: string;
}

const LEADIN_PATTERNS: RegExp[] = [
  /^(?:hey|hi|hello|yo|ok|okay|please|pls|listen|so|well|um|uh)[\s,!.:;-]+/i,
  /^(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:help\s+me\s+)?(?:to\s+)?/i,
  /^(?:i\s+want\s+to|i\s+need\s+to|i'd\s+like\s+to|help\s+me|let's|lets)\s+/i,
  /^(?:please\s+)?(?:explain|describe|tell\s+me|show\s+me|give\s+me|write|create|build|design|make|generate|analyze|review|audit|fix|refactor|summarize|check|verify|prove|compare|evaluate|explore)\s+(?:how\s+to\s+|what\s+is\s+|the\s+|a\s+|an\s+|me\s+|about\s+)?/i,
  /^(?:what\s+(?:is|are)|how\s+(?:do|does|can|to)|why\s+(?:is|are|does|do))\s+(?:the\s+|a\s+|an\s+)?/i,
];

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'for', 'to', 'in', 'on', 'at', 'by', 'with',
  'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'this', 'that', 'these',
  'those', 'it', 'its', 'my', 'our', 'your', 'we', 'you', 'i', 'me', 'us', 'about', 'into',
  'over', 'under', 'using', 'use', 'based', 'between', 'through', 'during', 'before', 'after',
  'all', 'any', 'some', 'more', 'most', 'very', 'just', 'really', 'please', 'can', 'could',
  'would', 'should', 'will', 'do', 'does', 'did', 'have', 'has', 'had', 'make', 'get',
]);

const CANONICAL_ACRONYMS: Record<string, string> = {
  qpu: 'QPU',
  qpus: 'QPUs',
  jepa: 'JEPA',
  q15: 'Q15',
  vqe: 'VQE',
  qaoa: 'QAOA',
  qec: 'QEC',
  ftqc: 'FTQC',
  qir: 'QIR',
  openqasm: 'OpenQASM',
  qasm: 'QASM',
  qiskit: 'Qiskit',
  cirq: 'Cirq',
  quil: 'Quil',
  ibm: 'IBM',
  aws: 'AWS',
  ionq: 'IonQ',
  mps: 'MPS',
  llm: 'LLM',
  llms: 'LLMs',
  rna: 'RNA',
  mrna: 'mRNA',
  dna: 'DNA',
  kras: 'KRAS',
  g12d: 'G12D',
  lean: 'Lean',
  lean4: 'Lean 4',
  webgpu: 'WebGPU',
  wgsl: 'WGSL',
  sse: 'SSE',
  api: 'API',
  mpc: 'MPC',
  ibp: 'IBP',
  ood: 'OOD',
  er: 'ER',
  epr: 'EPR',
  ghz: 'GHZ',
  bell: 'Bell',
  bloch: 'Bloch',
  hilbert: 'Hilbert',
  willow: 'Willow',
  braket: 'Braket',
  rigetti: 'Rigetti',
  quantinuum: 'Quantinuum',
  quera: 'QuEra',
  dwave: 'D-Wave',
  '2d': '2D',
  '3d': '3D',
  '4d': '4D',
};

const ACTION_INTENT_PREFIXES: Array<{ pattern: RegExp; prefix: string }> = [
  { pattern: /\b(cut|cutting|tile|tiling|stitch|stitching|partition)\b/i, prefix: 'Tiled QPU' },
  { pattern: /\b(prove|proof|theorem|lean\s*4|axiom|conjecture|formalize)\b/i, prefix: 'Proof:' },
  { pattern: /\b(compile|transpile|openqasm|qir|cirq|qiskit|circuit)\b/i, prefix: 'Circuit:' },
  { pattern: /\b(benchmark|compare|latency|fidelity|cost|shot|pricing)\b/i, prefix: 'Benchmark:' },
  { pattern: /\b(audit|debug|fix|diagnose|error|drift|divergent)\b/i, prefix: 'Audit:' },
  { pattern: /\b(vqe|hamiltonian|molecule|binding|kras|protein|rna|catalyst|battery|superconduct)\b/i, prefix: 'Simulation:' },
];

function stripMarkdownAndDirectives(raw: string): string {
  return raw
    .replace(/\[\[WB_ACTION:[\s\S]*?\]\]/g, ' ')
    .replace(/\[\[WB_RESEARCH_CARD:[\s\S]*?\]\]/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function smartTitleWord(word: string, index: number): string {
  const lower = word.toLowerCase();
  const cleanKey = lower.replace(/[^a-z0-9-]/g, '');
  if (CANONICAL_ACRONYMS[cleanKey]) {
    return word.replace(/[a-zA-Z0-9-]+/, CANONICAL_ACRONYMS[cleanKey]);
  }
  if (/^\d+[qQdDtT]$/.test(word)) {
    return word.toUpperCase();
  }
  if (index > 0 && STOPWORDS.has(lower) && word.length <= 4) {
    return lower;
  }
  if (word.length === 0) return word;
  // Preserve mixed-case technical identifiers like OpenQASM / WebGPU / G12D
  if (/[A-Z]/.test(word.slice(1)) && /[a-z0-9]/.test(word)) {
    return word;
  }
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function toCleanTitleCase(phrase: string): string {
  const cleaned = phrase
    .replace(/^["'`“”‘’\s:;—–-]+/, '')
    .replace(/["'`“”‘’\s:;,.!?—–-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ').slice(0, 8);
  const formatted = words.map((w, i) => smartTitleWord(w, i)).join(' ');
  return formatted.length > 58 ? `${formatted.slice(0, 55).replace(/\s+\S*$/, '')}…` : formatted;
}

function extractAssistantHeading(assistantText: string): string | null {
  const lines = assistantText.split(/\r?\n/);
  for (const rawLine of lines.slice(0, 18)) {
    const m = rawLine.trim().match(/^#{1,3}\s+(.+)$/);
    if (!m) continue;
    const candidate = stripMarkdownAndDirectives(m[1])
      .replace(/^(?:executive\s+)?summary\b[:\s-]*/i, '')
      .replace(/^(?:overview|analysis|response|answer|report)\b[:\s-]*/i, '')
      .trim();
    if (
      candidate.length >= 8 &&
      candidate.length <= 70 &&
      !/^(?:step\s+\d|section\s+\d|part\s+\d|verdict|status|telemetry|verified|proof\s+status)/i.test(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

function cleanUserTopicPhrase(userText: string): string {
  let s = stripMarkdownAndDirectives(userText);
  // Take the first sentence or clause if user wrote multiple sentences
  const sentences = s
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 6);
  if (sentences.length > 0) {
    // Prefer a sentence containing domain terms or a direct question over filler ("listen we are...")
    const ranked = sentences.map((sent) => {
      let score = 0;
      if (/\b(qpu|quantum|jepa|vqe|qaoa|qasm|lean|theorem|conjecture|kras|rna|lattice|hilbert|mesh|circuit|cut|tile|benchmark|willow|ionq|ibm|braket|surface\s+code|fidelity|shot)\b/i.test(sent)) {
        score += 4;
      }
      if (sent.length >= 16 && sent.length <= 120) score += 2;
      if (sent.endsWith('?')) score += 1;
      return { sent, score };
    });
    ranked.sort((a, b) => b.score - a.score);
    s = ranked[0].sent;
  }

  // Strip conversational lead-ins iteratively
  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false;
    for (const pat of LEADIN_PATTERNS) {
      const next = s.replace(pat, '').trim();
      if (next !== s && next.length >= 6) {
        s = next;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Trim trailing clauses after punctuation or filler connectors when too long
  if (s.length > 54) {
    const clause = s.split(/[,;—–]|\s+(?:and\s+also|so\s+that|because|while\s+also|in\s+order\s+to)\s+/i)[0]?.trim();
    if (clause && clause.length >= 14) {
      s = clause;
    }
  }

  // Keep concise high-signal words (up to 7 words)
  const words = s
    .replace(/[?!.]+$/g, '')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length <= 7) {
    return words.join(' ');
  }

  // Compact longer phrases while preserving domain terms and order
  const kept: string[] = [];
  for (let i = 0; i < words.length && kept.length < 7; i += 1) {
    const w = words[i];
    const lower = w.toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (kept.length >= 4 && STOPWORDS.has(lower)) continue;
    kept.push(w);
  }
  return kept.join(' ');
}

/**
 * Deterministic, instant (0ms) conversation title synthesizer.
 * Summarizes the conversation into a clean 3–7 word title rather than truncating raw prompt text.
 */
export function deriveSmartChatTitle(turns: ChatTitleTurn[]): string {
  const userTurns = turns.filter((t) => t.role === 'user' && t.content.trim().length > 0);
  const assistantTurns = turns.filter((t) => t.role === 'assistant' && t.content.trim().length > 0);

  if (userTurns.length === 0) return 'New chat';

  const firstUser = userTurns[0].content;
  const latestUser = userTurns[userTurns.length - 1].content;
  const combinedUser = userTurns.slice(0, 3).map((t) => t.content).join(' ');

  // 1. Check if assistant produced a sharp domain heading aligned with the user topic
  if (assistantTurns.length > 0) {
    const heading = extractAssistantHeading(assistantTurns[0].content);
    if (heading) {
      const headingWords = heading.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !STOPWORDS.has(w));
      const userLower = combinedUser.toLowerCase();
      const overlap = headingWords.some((w) => userLower.includes(w));
      if (overlap && heading.split(/\s+/).length <= 8) {
        const formattedHeading = toCleanTitleCase(heading);
        if (formattedHeading.length >= 8) return formattedHeading;
      }
    }
  }

  // 2. Extract core topic from the user's primary question (or latest if first was a short greeting)
  const primaryUser =
    stripMarkdownAndDirectives(firstUser).length < 14 && userTurns.length > 1
      ? latestUser
      : firstUser;
  const corePhrase = cleanUserTopicPhrase(primaryUser);
  let title = toCleanTitleCase(corePhrase);

  // 3. If the core phrase is very short (1-2 generic words), enrich with intent prefix if clear
  if (title.split(/\s+/).length <= 2 && title.length < 16) {
    const intent = ACTION_INTENT_PREFIXES.find((rule) => rule.pattern.test(combinedUser));
    if (intent && !title.toLowerCase().includes(intent.prefix.replace(':', '').toLowerCase())) {
      title = toCleanTitleCase(`${intent.prefix} ${title}`);
    }
  }

  return title || toCleanTitleCase(stripMarkdownAndDirectives(firstUser).slice(0, 56)) || 'Quantum Session';
}

/**
 * Generates an automatic chat title: uses the on-device WebLLM when already loaded
 * for highest-quality abstractive summarization, falling back immediately to
 * `deriveSmartChatTitle` with zero extra latency when the local model isn't active.
 */
export async function generateAutoChatTitle(turns: ChatTitleTurn[]): Promise<string> {
  const deterministic = deriveSmartChatTitle(turns);
  try {
    const llmTitle = await summarizeChatTitleWithLocalLlm(turns);
    if (llmTitle && llmTitle.length >= 4) {
      return toCleanTitleCase(llmTitle) || deterministic;
    }
  } catch {
    // Fallback silently to deterministic summary
  }
  return deterministic;
}
