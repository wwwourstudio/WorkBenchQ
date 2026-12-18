/**
 * Local-Model Plain-Language Summaries for Agent Papers.
 *
 * Design rule: summaries are strictly non-formal reading aids and MUST stay
 * clearly labeled and visually separated from the formal Lean 4 proof & axioms.
 */
import { getLocalLlmStatus, summarizePaperWithLocalLlm } from '../services/localLlm';
import type { WikiPaperDoc } from '../types/workbench';

export interface PaperPlainSummary {
  paperId: string;
  text: string;
  sourceKind: 'local_llm' | 'local_extractive';
  sourceLabel: string;
  disclaimer: string;
  generatedAtMs: number;
}

const summaryCache = new Map<string, PaperPlainSummary>();

const NON_FORMAL_DISCLAIMER =
  'Informal plain-language reading aid generated locally on this device. Not part of the formal Lean 4 proof or axiom witness.';

/**
 * Instant deterministic extractive summary so every paper has an immediate
 * plain-language reading aid even before the WebGPU local model is downloaded.
 */
export function buildExtractivePaperSummary(paper: Pick<WikiPaperDoc, 'id' | 'title' | 'domain' | 'summary' | 'theoremName' | 'axioms'>): PaperPlainSummary {
  const cleanSummary = (paper.summary || '').replace(/\s+/g, ' ').trim();
  const sentences = cleanSummary
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15)
    .slice(0, 2);

  const plainBody =
    sentences.length > 0
      ? sentences.join(' ')
      : `This note covers "${paper.title}" in the ${paper.domain.replace(/_/g, ' ')} domain and pairs a candidate theorem (${paper.theoremName || 'unnamed'}) with its separate formal artifact below.`;

  return {
    paperId: paper.id,
    text: plainBody,
    sourceKind: 'local_extractive',
    sourceLabel: 'Local Extractive Summary (Non-Formal)',
    disclaimer: NON_FORMAL_DISCLAIMER,
    generatedAtMs: Date.now(),
  };
}

/**
 * Generates (or returns cached) plain-language summary for a paper, preferring
 * the on-device WebLLM when loaded and falling back cleanly to extractive prose.
 */
export async function generateLocalPaperSummary(
  paper: Pick<WikiPaperDoc, 'id' | 'title' | 'domain' | 'summary' | 'theoremName' | 'axioms'>,
  forceRefresh = false,
): Promise<PaperPlainSummary> {
  const cached = summaryCache.get(paper.id);
  const llmStatus = getLocalLlmStatus();
  if (!forceRefresh && cached && (cached.sourceKind === 'local_llm' || llmStatus.phase !== 'ready')) {
    return cached;
  }

  if (llmStatus.phase === 'ready' && llmStatus.loadedModelId) {
    const llmRes = await summarizePaperWithLocalLlm({
      title: paper.title,
      domain: paper.domain,
      abstractText: paper.summary || paper.title,
      theoremName: paper.theoremName,
    });
    if (llmRes) {
      const result: PaperPlainSummary = {
        paperId: paper.id,
        text: llmRes.summary,
        sourceKind: 'local_llm',
        sourceLabel: `Local Model Summary · ${llmRes.modelLabel} (Non-Formal)`,
        disclaimer: NON_FORMAL_DISCLAIMER,
        generatedAtMs: Date.now(),
      };
      summaryCache.set(paper.id, result);
      return result;
    }
  }

  const fallback = buildExtractivePaperSummary(paper);
  summaryCache.set(paper.id, fallback);
  return fallback;
}
