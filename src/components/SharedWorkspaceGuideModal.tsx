import React, { useEffect, useState } from 'react';
import { BookOpen, Cpu, FileCheck2, FlaskConical, MessageSquare, Network, PackageCheck, Sparkles, X } from 'lucide-react';
import type { NavTab } from '../types/workbench';

export type GuideSectionId =
  | 'flow'
  | 'chat'
  | 'compiler'
  | 'hardware'
  | 'knowledge'
  | 'neural'
  | 'proofs'
  | 'releases';

interface GuideSection {
  id: GuideSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  summary: string;
  steps: Array<{ title: string; detail: string }>;
  tips: string[];
}

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'flow',
    label: 'Guided Flow',
    icon: Sparkles,
    summary: 'Follow the five-step pipeline from plain-language request to verified release snapshot.',
    steps: [
      { title: '1. Chat', detail: 'Describe your quantum problem or paste OpenQASM/Lean files. Chat compiles a circuit preview and checks Q15 envelope bounds.' },
      { title: '2. Compiler', detail: 'Refine gates, run ZYZ/Virtual-Z QIR optimization, and verify exact local statevector results.' },
      { title: '3. Mesh & Hardware', detail: 'Cut wider circuits across multiple QPU tiles via quasi-probability stitching, check live vendor status, and benchmark cost per good shot.' },
      { title: '4. Proofs & Stress', detail: 'Run 200k-trial Q15 stress audits, check zero-sorry Lean artifacts, and inspect non-formal local paper summaries kept apart from formal proofs.' },
      { title: '5. Releases', detail: 'Pin verified checkpoints, compare changes across modules, and roll back cleanly at any time.' },
    ],
    tips: [
      'Press Cmd/Ctrl+K anywhere and type plain English (e.g. "run 200k proof audit" or "open hardware fleet") to trigger actions directly.',
      'Live IBM, AWS Braket, and Google Quantum API status activates automatically once their keys are added in Settings → Secrets.',
    ],
  },
  {
    id: 'chat',
    label: 'Chat',
    icon: MessageSquare,
    summary: 'Draft circuits, inspect real circuit-cut previews, and attach local or GitHub files.',
    steps: [
      { title: 'Ask or paste QASM/Lean', detail: 'Paste an OpenQASM 3.0 circuit or attach a .qasm/.lean file from your device or GitHub.' },
      { title: 'Enable On-Device Local Model (optional)', detail: 'Toggle the browser WebLLM for plain-English rewrites while keeping deterministic engine telemetry attached underneath.' },
      { title: 'Inspect Verifier Provenance', detail: 'Check whether an envelope was checked by the native Lean 4 kernel or the static AST + Q15 interval checker.' },
    ],
    tips: [
      'Never rely on a Q15 envelope check as proof of an empirical physics or biology claim—empirical assumptions remain explicitly listed.',
    ],
  },
  {
    id: 'compiler',
    label: 'Compiler',
    icon: Cpu,
    summary: 'Author, transpile, optimize, and step-debug OpenQASM 3.0 circuits.',
    steps: [
      { title: 'Select a preset or write QASM', detail: 'Start from Bell, GHZ, QAOA, VQE, or Surface-Code presets or edit OpenQASM directly.' },
      { title: 'Compile & Mitigate', detail: 'Apply ZYZ fusion, Virtual-Z elimination, and DD+ZNE error mitigation.' },
      { title: 'Send to Hardware Tiling', detail: 'Continue to Mesh / Hardware to cut the circuit across 2–4 QPU tiles and estimate shot costs.' },
    ],
    tips: ['Use the Circuit Step Debugger and Bloch Sphere view to inspect single-qubit states after every gate.'],
  },
  {
    id: 'hardware',
    label: 'Hardware & Mesh',
    icon: Network,
    summary: 'Inspect live QPU status, cut and stitch circuits across tiles, benchmark vendors, or list a QPU.',
    steps: [
      { title: 'Fleet & Live Status', detail: 'View real-time vendor feeds (IonQ API, public status pages, and authenticated IBM/Braket/Google APIs when configured).' },
      { title: 'Tile & Dispatch', detail: 'Cut an OpenQASM circuit across 2–4 QPU tiles with JEPA variance-guided shot allocation and inspect the stitched ⟨Z⟩ ± error bar.' },
      { title: 'Benchmark & Market', detail: 'Compare drift-adjusted fidelity and good shots per USD across superconducting, trapped-ion, and neutral-atom hardware.' },
      { title: 'List Your QPU', detail: 'Submit hardware specs to preview JEPA Pareto placement and generate an onboarding receipt.' },
    ],
    tips: [
      'Online tiling uses classical quasi-probability circuit cutting (γ = 3^K sampling overhead), not physical entanglement between remote QPUs.',
    ],
  },
  {
    id: 'knowledge',
    label: 'Knowledge, RNA & Chip Labs',
    icon: FlaskConical,
    summary: 'Run Agent Army missions, read clearly separated non-formal paper summaries, and explore RNA/Chip labs.',
    steps: [
      { title: 'JEPA Pick & Run Next', detail: 'Let the 8×8 Q15 JEPA MPC planner choose and execute the highest-impact next agent mission.' },
      { title: 'Read Local Summaries Separately', detail: 'Each paper shows an informal Local Model Summary box explicitly separated from Section 3 (Formal Lean 4 Proof & Witness).' },
      { title: 'Explore RNA & Chip Labs', detail: 'Evaluate synthetic RNA constructs or chip topology trade-offs and hand findings into agent missions.' },
    ],
    tips: ['Always verify Section 3 formal Lean source independently from the non-formal summary box.'],
  },
  {
    id: 'neural',
    label: 'Neural Engine (JEPA)',
    icon: Sparkles,
    summary: 'Monitor live SSE-pushed JEPA telemetry, 8×8 Q15 MPC planning, and Universe Gym transfer tests.',
    steps: [
      { title: 'Live Stream Telemetry', detail: 'Backend JEPA domain metrics stream over SSE (/api/jepa/stream) without interval polling.' },
      { title: 'MPC Planner & Coupling', detail: 'Run server-authoritative Q15 MPC rollouts and inspect expected OOD energy reduction.' },
      { title: 'Autopilot & Kill-Switch', detail: 'Pause or resume autopilot immediately from the sidebar drawer or Cmd/Ctrl+K.' },
    ],
    tips: ['Every weight update is checked with Q15 interval bounds and 64-round Freivalds parity before promotion.'],
  },
  {
    id: 'proofs',
    label: 'Proofs & Stress',
    icon: FileCheck2,
    summary: 'Run 200,000-trial Monte Carlo Q15 overflow audits and verify manifest locks.',
    steps: [
      { title: 'Run 200k Stress Audit', detail: 'Executes 200,000 randomized Q15 saturation trials and checks zero integer overflows.' },
      { title: 'Verify Manifest & Lean Lock', detail: 'Checks on-disk Lean source SHA-256 against the locked theorem manifest and verifies 0 sorrys.' },
      { title: 'Export Certificate', detail: 'Inspect the SHA-256 non-vacuity certificate before pinning a release.' },
    ],
    tips: ['You can trigger the 200k stress audit directly by typing "run 200k proof audit" in Cmd/Ctrl+K.'],
  },
  {
    id: 'releases',
    label: 'Releases & Backups',
    icon: PackageCheck,
    summary: 'Inspect immutable checkpoints, compare parameter diffs, and restore any prior verified snapshot.',
    steps: [
      { title: 'Pin Verified Snapshots', detail: 'Lock key checkpoints so automatic pruning never removes your known-good configuration.' },
      { title: 'Diff & Restore', detail: 'Review per-module Q15 policy changes and restore any snapshot in one click.' },
      { title: 'Cloud Sync', detail: 'Sign in with a verified account to sync releases and backups via on-demand Firestore loading.' },
    ],
    tips: ['Firestore loads on demand only when cloud sync or account storage is needed, keeping initial page load fast.'],
  },
];

export function mapNavTabToGuideSection(tab: NavTab): GuideSectionId {
  switch (tab) {
    case 'chat':
      return 'chat';
    case 'compiler':
      return 'compiler';
    case 'qpus':
    case 'mesh':
    case 'viewport':
      return 'hardware';
    case 'overview':
    case 'research':
      return 'knowledge';
    case 'neural':
      return 'neural';
    case 'audit':
      return 'proofs';
    case 'releases':
      return 'releases';
    default:
      return 'flow';
  }
}

export interface SharedWorkspaceGuideModalProps {
  open: boolean;
  initialSection?: GuideSectionId;
  onClose: () => void;
}

export const SharedWorkspaceGuideModal: React.FC<SharedWorkspaceGuideModalProps> = ({
  open,
  initialSection = 'flow',
  onClose,
}) => {
  const [sectionId, setSectionId] = useState<GuideSectionId>(initialSection);

  useEffect(() => {
    if (open) setSectionId(initialSection);
  }, [initialSection, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  const active = GUIDE_SECTIONS.find((s) => s.id === sectionId) ?? GUIDE_SECTIONS[0];
  const ActiveIcon = active.icon;

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface flex max-h-[86dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="How to use WorkBenchQ"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0D1018]/80 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-[#ff6e30]" />
            <div>
              <h2 className="text-sm font-semibold text-white">How to use WorkBenchQ</h2>
              <p className="text-[11px] text-[#8E94A4]">One shared workspace guide across every tab</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8E98B0] transition-colors hover:bg-white/[0.08] hover:text-white"
            aria-label="Close workspace guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[200px_1fr]">
          <nav
            aria-label="Guide topics"
            className="flex gap-1 overflow-x-auto border-b border-white/[0.08] bg-[#0A0C12] p-2.5 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r"
          >
            {GUIDE_SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const selected = sec.id === active.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSectionId(sec.id)}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    selected
                      ? 'border border-[#ff4d00]/45 bg-[#ff4d00]/[0.12] font-medium text-white'
                      : 'border border-transparent text-[#9AA0B0] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 opacity-85" />
                  <span className="truncate">{sec.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="overflow-y-auto p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <ActiveIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#ff6e30]" />
              <div>
                <h3 className="text-base font-semibold text-white">{active.label}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#B2B7C6]">{active.summary}</p>
              </div>
            </div>

            <ol className="space-y-2.5">
              {active.steps.map((st, i) => (
                <li
                  key={st.title}
                  className="rounded-xl border border-white/[0.08] bg-[#11131B] px-3.5 py-2.5"
                >
                  <div className="text-xs font-semibold text-white">
                    {st.title.match(/^\d+\./) ? st.title : `${i + 1}. ${st.title}`}
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[#A4AAB9]">{st.detail}</p>
                </li>
              ))}
            </ol>

            {active.tips.length > 0 && (
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.05] px-3.5 py-2.5">
                <div className="font-mono text-[10.5px] uppercase tracking-wide text-amber-200">
                  Key Notes
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed text-amber-100/85">
                  {active.tips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
