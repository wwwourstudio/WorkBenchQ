import React from 'react';
import { BookOpen, ArrowUpRight } from 'lucide-react';
import type { GuideSectionId } from './SharedWorkspaceGuideModal';

export interface StudioGuideStep {
  step: string;
  title: string;
  summary: string;
  accentClass?: string;
  onClick?: () => void;
}

interface StudioExpandableGuideProps {
  storageKey: string;
  title: string;
  subtitle: string;
  icon?: React.ReactNode;
  steps: StudioGuideStep[];
  footer?: React.ReactNode;
  defaultOpen?: boolean;
  guideSection?: GuideSectionId;
}

function inferGuideSection(storageKey: string, title: string): GuideSectionId {
  const hay = `${storageKey} ${title}`.toLowerCase();
  if (hay.includes('release') || hay.includes('backup')) return 'releases';
  if (hay.includes('neural') || hay.includes('jepa')) return 'neural';
  if (hay.includes('proof') || hay.includes('stress') || hay.includes('audit')) return 'proofs';
  if (hay.includes('compiler') || hay.includes('qasm')) return 'compiler';
  if (hay.includes('hardware') || hay.includes('qpu') || hay.includes('mesh')) return 'hardware';
  if (hay.includes('chat')) return 'chat';
  return 'knowledge';
}

/**
 * Lightweight trigger bar that opens the single shared WorkBenchQ "How to use" guide
 * instead of rendering a duplicated inline accordion on every tab.
 */
export const StudioExpandableGuide: React.FC<StudioExpandableGuideProps> = ({
  storageKey,
  title,
  subtitle,
  icon,
  guideSection,
}) => {
  const targetSection = guideSection ?? inferGuideSection(storageKey, title);

  const openSharedGuide = () => {
    window.dispatchEvent(
      new CustomEvent('wb:open-guide', { detail: { section: targetSection } }),
    );
  };

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#12141B]/75 px-3.5 py-2">
      <div className="flex min-w-0 items-center gap-2.5 text-xs">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/30 bg-[#ff4d00]/12 text-[#ff6e30]">
          {icon ?? <BookOpen className="h-3.5 w-3.5" />}
        </span>
        <span className="truncate font-medium text-[#E4E7F0]">{title}</span>
        <span className="hidden truncate text-[11px] text-[#8E95A6] md:inline">
          · {subtitle}
        </span>
      </div>
      <button
        type="button"
        onClick={openSharedGuide}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#181B24] px-2.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:text-white"
      >
        <span>Open Shared Guide</span>
        <ArrowUpRight className="h-3 w-3 text-[#ff6e30]" />
      </button>
    </div>
  );
};
