/**
 * Plain-Language Command Translator:
 * Turns natural typed user requests (e.g., "cut my circuit across ionq and ibm",
 * "run the 200k proof audit", "open hardware fleet", "let jepa pick next mission")
 * into executable app actions using a fast local intent matcher + optional
 * on-device WebLLM refinement (`src/services/localLlm.ts`) with zero cloud cost.
 */
import {
  getLocalLlmStatus,
  translatePlainLanguageCommandWithLocalLlm,
  type LocalLlmCommandCandidate,
} from '../services/localLlm';

export interface PlainLanguageCommandMatch {
  actionId: string;
  label: string;
  section: string;
  confidence: number; // 0..1
  engine: 'local_llm' | 'local_nlu';
  engineLabel: string;
  reason: string;
}

interface IntentRule {
  patterns: RegExp[];
  boostKeywords: string[];
  reason: string;
}

const INTENT_RULES: IntentRule[] = [
  {
    patterns: [/\b(chat|ask|talk|prompt|conversation)\b/i],
    boostKeywords: ['chat', 'assistant', 'thread', 'new chat'],
    reason: 'Routes directly to the Chat workspace',
  },
  {
    patterns: [/\b(compil|circuit|qasm|bell|ghz|vqe|qaoa|transpil|gate|qubit)\b/i],
    boostKeywords: ['compiler', 'composer', 'circuit', 'qasm', 'qir'],
    reason: 'Opens the Quantum Compiler & Circuit Composer',
  },
  {
    patterns: [/\b(hardware|qpu|fleet|ionq|ibm|braket|willow|google|tile|stitch|cut|benchmark|market|shot)\b/i],
    boostKeywords: ['hardware', 'qpu', 'fleet', 'market', 'benchmark', 'mesh'],
    reason: 'Opens the QPU Hardware Fleet, Tiling & Benchmark view',
  },
  {
    patterns: [/\b(mesh|3d|viewport|lattice|hilbert|bloch|sphere|4d)\b/i],
    boostKeywords: ['mesh', 'viewport', '3d', 'lattice', 'bloch'],
    reason: 'Opens the 3D Quantum Mesh & Live Telemetry viewport',
  },
  {
    patterns: [/\b(proof|lean|audit|stress|200k|monte\s*carlo|verify|theorem|axiom|non.?vacuity)\b/i],
    boostKeywords: ['proof', 'audit', 'stress', 'lean', '200k', 'verify'],
    reason: 'Opens Proofs & Stress Audit verification',
  },
  {
    patterns: [/\b(agent|army|mission|paper|wiki|research|knowledge|rna|chip|summary)\b/i],
    boostKeywords: ['agent', 'knowledge', 'wiki', 'studio', 'mission', 'research', 'proofs'],
    reason: 'Opens Knowledge Studio & Agent Missions',
  },
  {
    patterns: [/\b(release|backup|snapshot|rollback|version|export)\b/i],
    boostKeywords: ['release', 'backup', 'snapshot', 'export'],
    reason: 'Opens Releases & Backups',
  },
  {
    patterns: [/\b(neural|jepa|evolution|world\s*model|mpc|gym|train|ood)\b/i],
    boostKeywords: ['neural', 'jepa', 'evolution', 'engine', 'gym'],
    reason: 'Opens the JEPA Neural Engine & MPC Planner',
  },
  {
    patterns: [/\b(pause|stop|halt|kill|freeze|resume|autopilot|auto)\b/i],
    boostKeywords: ['pause', 'stop', 'resume', 'autopilot', 'kill', 'toggle'],
    reason: 'Controls JEPA Autopilot / Emergency Stop',
  },
  {
    patterns: [/\b(account|billing|plan|pay|subscription|passkey|settings|sign\s*in|login)\b/i],
    boostKeywords: ['account', 'billing', 'settings', 'sign', 'passkey'],
    reason: 'Opens Account & Billing settings',
  },
  {
    patterns: [/\b(help|guide|how\s*to|tutorial|docs)\b/i],
    boostKeywords: ['guide', 'how to', 'help'],
    reason: 'Opens the shared Workspace Guide',
  },
];

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/**
 * Deterministic instant plain-language action matcher (0 ms latency, works offline/without WebGPU).
 */
export function matchPlainLanguageCommandLocal(
  requestText: string,
  actions: LocalLlmCommandCandidate[],
): PlainLanguageCommandMatch | null {
  const q = requestText.trim();
  if (q.length < 3 || actions.length === 0) return null;

  const queryTokens = tokenize(q);
  if (queryTokens.length === 0) return null;

  const matchedRules = INTENT_RULES.filter((r) => r.patterns.some((p) => p.test(q)));

  let best: { action: LocalLlmCommandCandidate; score: number; reason: string } | null = null;

  for (const action of actions) {
    const haystack = `${action.id} ${action.label} ${action.section} ${action.hint ?? ''}`.toLowerCase();
    const hayTokens = new Set(tokenize(haystack));

    let score = 0;
    // Direct token overlap
    for (const qt of queryTokens) {
      if (hayTokens.has(qt)) {
        score += 3.0;
      } else if (haystack.includes(qt) && qt.length >= 3) {
        score += 1.6;
      }
    }

    // Intent rule boost
    let bestRuleReason = '';
    for (const rule of matchedRules) {
      let ruleHits = 0;
      for (const kw of rule.boostKeywords) {
        if (haystack.includes(kw)) ruleHits += 1;
      }
      if (ruleHits > 0) {
        score += 2.2 + ruleHits * 1.1;
        if (!bestRuleReason) bestRuleReason = rule.reason;
      }
    }

    // Phrase bonus for imperative verbs matching action label verbs
    if (/\b(run|execute|start|launch|trigger)\b/i.test(q) && /\b(run|execute|start|launch|dispatch|audit)\b/i.test(action.label)) {
      score += 1.4;
    }
    if (/\b(open|go\s+to|show|switch\s+to|take\s+me)\b/i.test(q) && /\b(open|go|view|tab|navigate|switch)\b/i.test(`${action.section} ${action.label}`)) {
      score += 0.9;
    }

    if (score > 0 && (!best || score > best.score)) {
      best = {
        action,
        score,
        reason: bestRuleReason || `Matched intent to "${action.label}"`,
      };
    }
  }

  if (!best || best.score < 2.2) return null;

  const confidence = Number(Math.min(0.98, Math.max(0.45, best.score / 9.5)).toFixed(2));
  return {
    actionId: best.action.id,
    label: best.action.label,
    section: best.action.section,
    confidence,
    engine: 'local_nlu',
    engineLabel: 'Local Command Router',
    reason: best.reason,
  };
}

/**
 * Full async plain-language translator: uses the on-device WebLLM when loaded & ready,
 * falling back seamlessly to the deterministic local NLU matcher.
 */
export async function resolvePlainLanguageCommand(
  requestText: string,
  actions: LocalLlmCommandCandidate[],
): Promise<PlainLanguageCommandMatch | null> {
  const localStatus = getLocalLlmStatus();
  if (localStatus.phase === 'ready' && localStatus.loadedModelId) {
    const llmHit = await translatePlainLanguageCommandWithLocalLlm(requestText, actions);
    if (llmHit) {
      const action = actions.find((a) => a.id === llmHit.actionId);
      if (action) {
        return {
          actionId: action.id,
          label: action.label,
          section: action.section,
          confidence: 0.92,
          engine: 'local_llm',
          engineLabel: `Local Model · ${llmHit.modelLabel}`,
          reason: llmHit.reason,
        };
      }
    }
  }
  return matchPlainLanguageCommandLocal(requestText, actions);
}
