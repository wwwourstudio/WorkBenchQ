import React from 'react';

export type PageSkeletonVariant =
  | 'qpus'
  | 'compiler'
  | 'mesh'
  | 'viewport'
  | 'knowledge'
  | 'kernels'
  | 'neural'
  | 'audit'
  | 'releases'
  | 'account'
  | 'research'
  | 'architect'
  | 'sweeps'
  | 'default';

interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
  /** True when rendered inside QuantumComputeStudio or AgentsProofStudio which own outer max-w & padding */
  inStudioShell?: boolean;
}

const Bone: React.FC<{ className?: string; subtle?: boolean }> = ({
  className = '',
  subtle = false,
}) => (
  <div
    aria-hidden="true"
    className={`${subtle ? 'wb-skeleton-bone--subtle' : 'wb-skeleton-bone'} rounded-md ${className}`}
  />
);

/** Matches QuantumHeroHeader's compact obsidian-navy silhouette */
const HeroSkeleton: React.FC<{
  titleWidth?: string;
  withFooterTabs?: boolean;
  actionCount?: 2 | 3;
}> = ({ titleWidth = 'w-44', withFooterTabs = false, actionCount = 2 }) => (
  <div className="wb-skeleton-surface px-4 py-3.5 sm:px-5 sm:py-4">
    <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-2">
        <Bone className="h-3 w-36 max-w-full" subtle />
        <Bone className={`h-6 ${titleWidth} max-w-full`} />
        <Bone className="h-3.5 w-72 max-w-full" subtle />
      </div>
      <div className="flex items-center gap-2">
        <Bone className="h-8 w-20 rounded-lg" subtle />
        {actionCount === 3 && <Bone className="h-8 w-20 rounded-lg" subtle />}
        <Bone className="h-8 w-28 rounded-lg" />
      </div>
    </div>
    {withFooterTabs && (
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-3">
        <div className="flex items-center gap-1 rounded-[9px] border border-white/[0.08] bg-[#141519] p-1">
          <Bone className="h-6 w-20 rounded-md" />
          <Bone className="h-6 w-20 rounded-md" subtle />
          <Bone className="h-6 w-20 rounded-md" subtle />
        </div>
        <Bone className="hidden sm:block h-3.5 w-32" subtle />
      </div>
    )}
  </div>
);

/** Clean hairline KPI strip using exact #13151A cells */
const KpiStripSkeleton: React.FC<{ count: 4 | 5 }> = ({ count }) => (
  <div
    className={`wb-skeleton-rail grid grid-cols-2 gap-px overflow-hidden ${
      count === 5 ? 'sm:grid-cols-3 lg:grid-cols-5' : 'lg:grid-cols-4'
    }`}
  >
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="bg-[#13151A] px-3.5 py-3 space-y-2">
        <Bone className="h-2.5 w-20" subtle />
        <Bone className="h-5 w-24" />
      </div>
    ))}
  </div>
);

export const PageSkeleton: React.FC<PageSkeletonProps> = React.memo(
  ({ variant = 'default', inStudioShell = false }) => {
    /* Knowledge Studio: full-bleed 6-tab bar + 3-pane obsidian-navy layout */
    if (variant === 'knowledge') {
      return (
        <div
          role="status"
          aria-label="Loading Knowledge Studio"
          className="flex flex-1 min-h-[calc(100vh-48px)] flex-col overflow-hidden"
        >
          <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#13151A] px-3 sm:px-4">
            <div className="flex items-center gap-1 rounded-[9px] border border-white/[0.08] bg-[#141519] p-0.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Bone key={i} className="h-6 w-14 rounded-md" subtle={i > 0} />
              ))}
            </div>
            <Bone className="hidden sm:block h-6 w-24 rounded-md" subtle />
          </div>

          <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
            <div className="hidden border-r border-white/[0.08] bg-[#13151A] p-3.5 space-y-2.5 lg:col-span-3 lg:block">
              <Bone className="h-8 w-full rounded-lg" subtle />
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-[10px] border border-white/[0.07] bg-[#141519] p-3 space-y-1.5"
                >
                  <Bone className="h-3.5 w-3/4" />
                  <Bone className="h-2.5 w-1/2" subtle />
                </div>
              ))}
            </div>

            <div className="p-4 sm:p-6 space-y-4 lg:col-span-6">
              <div className="space-y-2">
                <Bone className="h-3 w-28" subtle />
                <Bone className="h-7 w-3/4" />
              </div>
              <div className="wb-skeleton-surface p-4 sm:p-5 space-y-3">
                <Bone className="h-3.5 w-full" subtle />
                <Bone className="h-3.5 w-11/12" subtle />
                <Bone className="h-3.5 w-4/5" subtle />
                <div className="wb-skeleton-well h-44 w-full mt-2" />
              </div>
            </div>

            <div className="hidden border-l border-white/[0.08] bg-[#13151A] p-3.5 lg:col-span-3 lg:flex lg:flex-col lg:justify-between">
              <div className="space-y-3">
                <Bone className="h-4 w-28" />
                <div className="wb-skeleton-well h-24 w-full" />
                <div className="wb-skeleton-well h-28 w-full" />
              </div>
              <Bone className="h-9 w-full rounded-lg" />
            </div>
          </div>
        </div>
      );
    }

    /* Kernels of Truth: centered max-w-5xl hero + 4-stat strip + 2-col deck */
    if (variant === 'kernels') {
      return (
        <div
          role="status"
          aria-label="Loading Kernels"
          className="mx-auto w-full max-w-5xl space-y-4 px-3 py-4 sm:px-6 sm:py-5"
        >
          <div className="wb-skeleton-surface p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-2">
                <Bone className="h-3 w-32" subtle />
                <Bone className="h-6 w-52" />
                <Bone className="h-3.5 w-72 max-w-full" subtle />
              </div>
              <Bone className="h-8 w-28 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3.5 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="wb-skeleton-well p-2.5 space-y-1.5">
                  <Bone className="h-2.5 w-16" subtle />
                  <Bone className="h-4 w-20" />
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="wb-skeleton-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Bone className="h-4 w-2/3" />
                  <Bone className="h-5 w-16 rounded-md" subtle />
                </div>
                <Bone className="h-3 w-full" subtle />
                <Bone className="h-3 w-4/5" subtle />
                <div className="flex items-center justify-between border-t border-white/[0.08] pt-2.5">
                  <Bone className="h-3 w-24" subtle />
                  <Bone className="h-7 w-20 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    const outerClass = inStudioShell
      ? 'space-y-4'
      : 'mx-auto w-full max-w-[1440px] space-y-4 px-3 py-4 sm:px-6 sm:py-5';

    return (
      <div role="status" aria-label={`Loading ${variant} view`} className={outerClass}>
        {/* Hardware (QPU Marketplace): Hero + 8-col Catalog / 4-col Sticky Fleet Dock */}
        {variant === 'qpus' && (
          <>
            <HeroSkeleton titleWidth="w-36" actionCount={3} />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <div className="space-y-4 xl:col-span-8">
                <div className="wb-skeleton-surface flex flex-wrap items-center justify-between gap-2 p-3">
                  <Bone className="h-8 w-52 max-w-full rounded-lg" subtle />
                  <div className="flex items-center gap-1.5">
                    <Bone className="h-7 w-16 rounded-lg" />
                    <Bone className="h-7 w-20 rounded-lg" subtle />
                    <Bone className="h-7 w-20 rounded-lg" subtle />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="wb-skeleton-surface p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="space-y-1.5 flex-1">
                          <Bone className="h-3 w-20" subtle />
                          <Bone className="h-4 w-3/4" />
                        </div>
                        <Bone className="h-7 w-14 rounded-lg" subtle />
                      </div>
                      <div className="wb-skeleton-well h-24 w-full" />
                      <div className="grid grid-cols-2 gap-2">
                        <Bone className="h-8 w-full rounded-lg" subtle />
                        <Bone className="h-8 w-full rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="xl:col-span-4">
                <div className="wb-skeleton-surface p-4 space-y-3.5">
                  <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                    <Bone className="h-4 w-36" />
                    <Bone className="h-6 w-14 rounded-md" subtle />
                  </div>
                  <div className="wb-skeleton-well h-28 w-full" />
                  <div className="grid grid-cols-3 gap-2">
                    <Bone className="h-11 rounded-lg" subtle />
                    <Bone className="h-11 rounded-lg" subtle />
                    <Bone className="h-11 rounded-lg" subtle />
                  </div>
                  <Bone className="h-9 w-full rounded-lg" />
                </div>
              </div>
            </div>
          </>
        )}

        {/* Compiler: Hero + Circuit Composer Canvas + 7/5 IDE Split */}
        {variant === 'compiler' && (
          <>
            <HeroSkeleton titleWidth="w-36" withFooterTabs actionCount={3} />

            <div className="wb-skeleton-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Bone className="h-4 w-40" />
                <div className="flex items-center gap-2">
                  <Bone className="h-7 w-28 rounded-lg" subtle />
                  <Bone className="h-7 w-24 rounded-lg" />
                </div>
              </div>
              <div className="wb-skeleton-well h-40 w-full" />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <div className="wb-skeleton-surface p-4 space-y-3 xl:col-span-7">
                <div className="flex items-center justify-between">
                  <Bone className="h-4 w-44" />
                  <Bone className="h-7 w-24 rounded-lg" subtle />
                </div>
                <div className="wb-skeleton-well h-52 w-full" />
              </div>

              <div className="wb-skeleton-surface p-4 space-y-3 xl:col-span-5">
                <Bone className="h-4 w-36" />
                <div className="space-y-2.5 pt-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Bone key={i} className="h-5 w-full" subtle={i % 2 === 1} />
                  ))}
                </div>
                <div className="border-t border-white/[0.08] pt-3">
                  <Bone className="h-8 w-32 rounded-lg" />
                </div>
              </div>
            </div>
          </>
        )}

        {/* Mesh: Hero + 5-Cell KPI Strip + 3D Topology & QEC Inspector Split */}
        {variant === 'mesh' && (
          <>
            <HeroSkeleton titleWidth="w-32" withFooterTabs />
            <KpiStripSkeleton count={5} />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,1fr)]">
              <div className="wb-skeleton-surface p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                  <Bone className="h-4 w-48" />
                  <Bone className="h-4 w-24" subtle />
                </div>
                <div className="wb-skeleton-well h-[320px] w-full" />
              </div>

              <div className="wb-skeleton-surface p-4 space-y-3">
                <Bone className="h-4 w-40" />
                <Bone className="h-8 w-full rounded-lg" subtle />
                <div className="space-y-2.5 pt-1">
                  <div className="wb-skeleton-well h-16 w-full" />
                  <div className="wb-skeleton-well h-16 w-full" />
                  <div className="wb-skeleton-well h-16 w-full" />
                </div>
              </div>
            </div>
          </>
        )}

        {/* Lattice (4D Viewport): Hero + 4-Cell KPI Strip + 8/4 Stage & Inspector */}
        {variant === 'viewport' && (
          <>
            <HeroSkeleton titleWidth="w-32" withFooterTabs actionCount={3} />
            <KpiStripSkeleton count={4} />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-8">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                  <Bone className="h-7 w-52 rounded-lg" />
                  <Bone className="h-7 w-28 rounded-lg" subtle />
                </div>
                <div className="wb-skeleton-well h-[380px] sm:h-[440px] w-full" />
              </div>

              <div className="wb-skeleton-surface p-4 space-y-3.5 lg:col-span-4">
                <div className="grid grid-cols-4 gap-1.5 border-b border-white/[0.08] pb-2.5">
                  <Bone className="h-7 rounded-md" />
                  <Bone className="h-7 rounded-md" subtle />
                  <Bone className="h-7 rounded-md" subtle />
                  <Bone className="h-7 rounded-md" subtle />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="wb-skeleton-well p-2.5 space-y-1.5">
                      <Bone className="h-2.5 w-14" subtle />
                      <Bone className="h-4 w-16" />
                    </div>
                  ))}
                </div>
                <div className="wb-skeleton-well h-44 w-full" />
              </div>
            </div>
          </>
        )}

        {/* Neural: Hero with tabs + 5/7 Agent Controls & Telemetry Split */}
        {variant === 'neural' && (
          <>
            <HeroSkeleton titleWidth="w-32" withFooterTabs actionCount={3} />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-5">
                <Bone className="h-4 w-36" />
                <div className="wb-skeleton-well h-52 w-full" />
                <Bone className="h-9 w-full rounded-lg" />
              </div>
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <Bone className="h-4 w-44" />
                  <Bone className="h-6 w-24 rounded-md" subtle />
                </div>
                <div className="wb-skeleton-well h-44 w-full" />
                <div className="grid grid-cols-3 gap-2">
                  <Bone className="h-12 rounded-lg" subtle />
                  <Bone className="h-12 rounded-lg" subtle />
                  <Bone className="h-12 rounded-lg" subtle />
                </div>
              </div>
            </div>
          </>
        )}

        {/* Proofs (Audit & Stress): Hero with tabs + 4-Cell Strip + 7/5 Proof Table & Inspector */}
        {variant === 'audit' && (
          <>
            <HeroSkeleton titleWidth="w-32" withFooterTabs />
            <KpiStripSkeleton count={4} />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="wb-skeleton-surface p-4 space-y-2.5 lg:col-span-7">
                <Bone className="h-4 w-44" />
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="wb-skeleton-well h-11 w-full" />
                ))}
              </div>
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-5">
                <Bone className="h-4 w-36" />
                <div className="wb-skeleton-well h-48 w-full" />
                <Bone className="h-9 w-full rounded-lg" />
              </div>
            </div>
          </>
        )}

        {/* Releases: Hero + 4/8 Snapshot Timeline & Diff Inspector */}
        {variant === 'releases' && (
          <>
            <HeroSkeleton titleWidth="w-36" withFooterTabs actionCount={3} />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="wb-skeleton-surface p-3.5 space-y-2 lg:col-span-4">
                <Bone className="h-4 w-32" />
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="wb-skeleton-well p-3 space-y-1.5">
                    <Bone className="h-3.5 w-28" />
                    <Bone className="h-2.5 w-20" subtle />
                  </div>
                ))}
              </div>
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-8">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                  <Bone className="h-5 w-44" />
                  <Bone className="h-7 w-24 rounded-lg" subtle />
                </div>
                <div className="wb-skeleton-well h-64 w-full" />
              </div>
            </div>
          </>
        )}

        {/* Account / Default fallback */}
        {(variant === 'account' ||
          variant === 'research' ||
          variant === 'architect' ||
          variant === 'sweeps' ||
          variant === 'default') && (
          <>
            <HeroSkeleton titleWidth="w-44" />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-5">
                <Bone className="h-4 w-32" />
                <div className="wb-skeleton-well h-40 w-full" />
                <Bone className="h-9 w-full rounded-lg" />
              </div>
              <div className="wb-skeleton-surface p-4 space-y-3 lg:col-span-7">
                <Bone className="h-4 w-40" />
                <div className="wb-skeleton-well h-28 w-full" />
                <div className="wb-skeleton-well h-28 w-full" />
              </div>
            </div>
          </>
        )}
      </div>
    );
  },
);

PageSkeleton.displayName = 'PageSkeleton';
