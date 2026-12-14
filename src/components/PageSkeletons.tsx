import React from 'react';

export type PageSkeletonVariant =
  | 'qpus'
  | 'compiler'
  | 'mesh'
  | 'viewport'
  | 'knowledge'
  | 'neural'
  | 'audit'
  | 'research'
  | 'architect'
  | 'sweeps'
  | 'default';

interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
  /** True when rendered inside QuantumComputeStudio which already owns outer max-w & padding */
  inStudioShell?: boolean;
}

const Bone: React.FC<{ className?: string }> = ({ className = '' }) => {
  const hasRadius = /\brounded(?:-[^\s]+)?\b/.test(className);
  return (
    <div
      aria-hidden="true"
      className={`wb-skeleton-bone ${hasRadius ? '' : 'rounded-md'} ${className}`}
    />
  );
};

const PageHeaderBarSkeleton: React.FC<{ titleWidth?: string }> = ({ titleWidth = 'w-52' }) => (
  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
    <div className="space-y-2">
      <Bone className={`h-6 ${titleWidth} max-w-full`} />
      <Bone className="h-3.5 w-72 max-w-full" />
    </div>
    <div className="flex items-center gap-2">
      <Bone className="h-8 w-24 rounded-lg" />
      <Bone className="h-8 w-32 rounded-lg" />
    </div>
  </div>
);

export const PageSkeleton: React.FC<PageSkeletonProps> = ({
  variant = 'default',
  inStudioShell = false,
}) => {
  if (variant === 'knowledge') {
    return (
      <div
        role="status"
        aria-label="Loading Knowledge Studio"
        className="wb-skeleton-shell flex flex-1 min-h-[calc(100vh-72px)] flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] bg-[#101218] px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2">
            <Bone className="h-7 w-24 rounded-lg" />
            <Bone className="h-7 w-24 rounded-lg" />
            <Bone className="h-7 w-20 rounded-lg" />
          </div>
          <Bone className="h-7 w-28 rounded-lg" />
        </div>

        <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
          <div className="hidden border-r border-white/[0.07] bg-[#111319] p-4 space-y-2.5 lg:col-span-3 lg:block">
            <Bone className="h-8 w-full rounded-lg" />
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-white/[0.05] p-3">
                <Bone className="h-3.5 w-4/5" />
                <Bone className="h-2.5 w-1/2" />
              </div>
            ))}
          </div>

          <div className="p-6 sm:p-8 space-y-4 lg:col-span-6">
            <Bone className="h-3 w-32" />
            <Bone className="h-7 w-3/4" />
            <Bone className="h-4 w-1/2" />
            <div className="space-y-2.5 border-t border-white/[0.07] pt-5">
              <Bone className="h-3.5 w-full" />
              <Bone className="h-3.5 w-11/12" />
              <Bone className="h-3.5 w-4/5" />
              <Bone className="mt-4 h-40 w-full rounded-xl" />
            </div>
          </div>

          <div className="hidden border-l border-white/[0.07] bg-[#111319] p-4 lg:col-span-3 lg:flex lg:flex-col lg:justify-between">
            <div className="space-y-3">
              <Bone className="h-4 w-28" />
              <Bone className="h-24 w-full rounded-xl" />
            </div>
            <Bone className="h-12 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  const outerClass = inStudioShell
    ? 'wb-skeleton-shell space-y-5'
    : 'wb-skeleton-shell mx-auto w-full max-w-[1440px] space-y-5 px-4 py-5 sm:px-6 sm:py-6';

  return (
    <div role="status" aria-label={`Loading ${variant} view`} className={outerClass}>
      {variant === 'qpus' && (
        <div className="space-y-5">
          <PageHeaderBarSkeleton titleWidth="w-56" />

          {/* Compact Matchmaker Strip */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13151B] p-4 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Bone className="h-10 flex-1 rounded-lg" />
              <Bone className="h-10 w-full sm:w-32 rounded-lg" />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <Bone className="h-14 rounded-lg" />
              <Bone className="h-14 rounded-lg" />
              <Bone className="h-14 rounded-lg" />
            </div>
          </div>

          {/* Single Frontier Panel */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13151B] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Bone className="h-5 w-52" />
              <Bone className="h-8 w-56 rounded-lg" />
            </div>
            <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <Bone className="h-[220px] w-full rounded-lg" />
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Bone key={i} className="h-9 w-full rounded-md" />
                ))}
              </div>
            </div>
          </div>

          {/* Fixed-Geometry Catalog + Sticky Right Rail */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="space-y-3 xl:col-span-8">
              <Bone className="h-11 w-full rounded-xl" />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-white/[0.08] bg-[#13151B] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        <Bone className="h-8 w-8 shrink-0 rounded-lg" />
                        <div className="space-y-1.5 flex-1">
                          <Bone className="h-4 w-3/4" />
                          <Bone className="h-3 w-1/2" />
                        </div>
                      </div>
                      <Bone className="h-8 w-16 rounded-lg" />
                    </div>
                    <div className="grid grid-cols-4 gap-2 border-y border-white/[0.06] py-2.5">
                      <Bone className="h-7 w-full" />
                      <Bone className="h-7 w-full" />
                      <Bone className="h-7 w-full" />
                      <Bone className="h-7 w-full" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Bone className="h-8 w-full rounded-lg" />
                      <Bone className="h-8 w-full rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="xl:col-span-4">
              <div className="rounded-xl border border-white/[0.08] bg-[#13151B] p-4 space-y-3">
                <Bone className="h-5 w-36" />
                <Bone className="h-20 w-full rounded-lg" />
                <Bone className="h-16 w-full rounded-lg" />
                <Bone className="h-9 w-full rounded-lg" />
              </div>
            </div>
          </div>
        </div>
      )}

      {variant === 'viewport' && (
        <>
          <PageHeaderBarSkeleton titleWidth="w-48" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Bone key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Bone className="h-[440px] w-full rounded-xl lg:col-span-8" />
            <Bone className="h-[440px] w-full rounded-xl lg:col-span-4" />
          </div>
        </>
      )}

      {variant === 'compiler' && (
        <>
          <PageHeaderBarSkeleton titleWidth="w-48" />
          <Bone className="h-52 w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Bone className="h-64 w-full rounded-xl xl:col-span-7" />
            <Bone className="h-64 w-full rounded-xl xl:col-span-5" />
          </div>
        </>
      )}

      {variant === 'mesh' && (
        <>
          <PageHeaderBarSkeleton titleWidth="w-52" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Bone key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Bone className="h-[360px] w-full rounded-xl xl:col-span-7" />
            <Bone className="h-[360px] w-full rounded-xl xl:col-span-5" />
          </div>
        </>
      )}

      {(variant === 'neural' ||
        variant === 'audit' ||
        variant === 'research' ||
        variant === 'architect' ||
        variant === 'sweeps' ||
        variant === 'default') && (
        <>
          <PageHeaderBarSkeleton titleWidth="w-52" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Bone className="h-72 w-full rounded-xl lg:col-span-5" />
            <Bone className="h-72 w-full rounded-xl lg:col-span-7" />
          </div>
        </>
      )}
    </div>
  );
};
