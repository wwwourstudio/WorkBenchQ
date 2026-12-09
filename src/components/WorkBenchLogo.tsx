import React from 'react';

interface WorkBenchLogoProps {
  size?: number;
  className?: string;
}

interface WorkBenchWordmarkProps {
  size?: number;
  textSizeClass?: string;
  className?: string;
}

/**
 * Brand-new WorkBench emblem built from scratch:
 * Open architectural drafting bench — machined L-caliper upper cantilever,
 * suspended Signal Ember (#FF5516) quantum prism core, and grounded datum base
 * with zero rounded-square app-icon boilerplate.
 */
export const WorkBenchLogo: React.FC<WorkBenchLogoProps> = ({ size = 24, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Orthogonal drafting corner registration marks */}
      <path
        d="M3 8V3H8M24 3H29V8M3 24V29H8M24 29H29V24"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.25"
        strokeLinecap="square"
      />
      {/* Top machined cantilever bench plane */}
      <path
        d="M6.5 9.5H25.5L22.5 13H9.5L6.5 9.5Z"
        fill="#F4F5F7"
      />
      {/* Dual orthogonal gantry supports */}
      <path
        d="M10.5 13V23.5M21.5 13V23.5"
        stroke="#8F96A6"
        strokeWidth="1.9"
        strokeLinecap="square"
      />
      {/* Grounded architectural datum bar */}
      <path
        d="M7.5 23.5H24.5"
        stroke="#F4F5F7"
        strokeWidth="1.8"
        strokeLinecap="square"
      />
      {/* Signal Ember isometric diamond / quantum prism suspended under gantry */}
      <path
        d="M16 14.4L19.6 18L16 21.6L12.4 18L16 14.4Z"
        fill="#FF5516"
      />
    </svg>
  );
};

/**
 * Clean unboxed header lockup pairing the architectural mark with WorkBench wordmark.
 */
export const WorkBenchWordmark: React.FC<WorkBenchWordmarkProps> = ({
  size = 22,
  textSizeClass = 'text-[15px]',
  className = '',
}) => {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <WorkBenchLogo size={size} />
      <span className={`font-display tracking-[-0.03em] leading-none ${textSizeClass}`}>
        <span className="font-semibold text-[#F4F5F7]">Work</span>
        <span className="font-medium text-[#9CA3B2]">Bench</span>
      </span>
    </span>
  );
};

/**
 * Sculpted architectural registration stamp used in the landing hero (distinct from header).
 */
export const WorkBenchHeroBadge: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <div className={`relative inline-flex items-center gap-3.5 px-4 py-2.5 ${className}`}>
      {/* Fine open corner crosshair brackets */}
      <span
        className="pointer-events-none absolute left-0 top-0 h-2 w-2 border-l border-t border-white/30"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute right-0 top-0 h-2 w-2 border-r border-t border-white/30"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute bottom-0 left-0 h-2 w-2 border-b border-l border-white/30"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute bottom-0 right-0 h-2 w-2 border-b border-r border-white/30"
        aria-hidden="true"
      />

      <WorkBenchLogo size={32} />
      <div className="flex flex-col text-left">
        <span className="font-display text-[17px] tracking-[-0.03em] leading-none">
          <span className="font-semibold text-[#F4F5F7]">Work</span>
          <span className="font-medium text-[#9CA3B2]">Bench</span>
        </span>
        <span className="mt-1 font-mono text-[10px] tracking-[0.06em] text-[#7D8394]">
          QUANTUM · NEURAL STUDIO
        </span>
      </div>
    </div>
  );
};
