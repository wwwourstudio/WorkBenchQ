import React, { memo } from 'react';
import { LogOut, Network, Plug, Settings } from 'lucide-react';
import { NavTab, UserProfileDoc } from '../types/workbench';
import { TIER_DEFINITIONS } from '../config/tiers';
import { AgentArmyStatusChip } from './AgentArmyStatusChip';
import { WorkBenchWordmark } from './WorkBenchLogo';

interface TopBarProps {
  onSelectTab: (tab: NavTab) => void;
  hasConnectedQpu: boolean;
  connectedQpuCount: number;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  userProfile: UserProfileDoc | null;
  authReady: boolean;
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onSignOut: () => void;
  onOpenPricing: () => void;
  /** Opens the Agent Army stage from the army status chip. */
  onOpenAgentArmy?: () => void;
  /** Optional inline slot rendered cleanly inside the TopBar on md+ (e.g. icon-only JEPA controls). */
  centerSlot?: React.ReactNode;
}

export const TopBar: React.FC<TopBarProps> = memo(({
  onSelectTab,
  hasConnectedQpu,
  connectedQpuCount,
  onOpenQpuConnect,
  onOpenMeshSync,
  userProfile,
  authReady,
  onOpenAuth,
  onSignOut,
  onOpenPricing,
  onOpenAgentArmy,
  centerSlot,
}) => {
  const tierName = userProfile ? TIER_DEFINITIONS[userProfile.tier].name : 'Plans';

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#13151A]/95 backdrop-blur-xl">
      <div className="flex h-11 sm:h-12 w-full items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5">
        <button
          type="button"
          onClick={() => onSelectTab('chat')}
          className="flex min-h-[36px] shrink-0 items-center text-left transition-opacity duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <WorkBenchWordmark heightClass="h-[26px] min-[390px]:h-[28px] sm:h-[34px]" />
        </button>

        {centerSlot && (
          <div className="hidden md:flex min-w-0 items-center justify-center">
            {centerSlot}
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <AgentArmyStatusChip onOpen={onOpenAgentArmy} />
          {userProfile && (
            <>
              <button
                type="button"
                onClick={onOpenMeshSync}
                className={`hidden sm:flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent ${
                  hasConnectedQpu
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400/60'
                    : 'border-white/[0.1] bg-[#181B23] text-[#D8DCE6] hover:border-accent hover:text-white'
                }`}
                title="Create or join a live multi-QPU online sync mesh"
              >
                <Network className={`h-3.5 w-3.5 ${hasConnectedQpu ? 'text-emerald-400' : 'text-emphasis'}`} />
                <span className="tabular-nums">
                  {hasConnectedQpu
                    ? connectedQpuCount === 1
                      ? '1 QPU Synced'
                      : `${connectedQpuCount} QPUs Synced`
                    : 'Online Mesh'}
                </span>
              </button>

              {!hasConnectedQpu && (
                <button
                  type="button"
                  onClick={onOpenQpuConnect}
                  className="hidden sm:flex items-center gap-1.5 rounded-[10px] border border-white/[0.1] bg-[#181B23] px-2.5 py-1.5 text-[12px] font-medium text-[#D8DCE6] whitespace-nowrap shrink-0 transition-colors duration-150 hover:border-accent hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
                  title="Bridge a local or cloud QPU via WebGPU"
                >
                  <Plug className="h-3.5 w-3.5 text-emphasis" />
                  <span>Link QPU</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onOpenPricing}
            className="flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-md px-2 sm:px-0 text-[12px] sm:text-[12.5px] font-medium text-[#8E93A4] whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
            title="Manage membership, 7-day trial, and PAYG token packs"
          >
            {userProfile ? (
              <span>{tierName}</span>
            ) : (
              <>
                <span className="sm:hidden">Plans</span>
                <span className="hidden sm:inline">Plans · $29+</span>
              </>
            )}
          </button>

          <span className="hidden sm:inline-block h-3.5 w-px bg-white/[0.1]" aria-hidden="true" />

          {!authReady ? (
            <span className="px-2 font-mono text-[11px] text-[#6B7080]">...</span>
          ) : userProfile ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => onSelectTab('account')}
                className="flex min-h-[44px] sm:min-h-0 items-center gap-1.5 sm:gap-2 rounded-[10px] border border-white/[0.1] bg-[#101218] px-2 sm:px-2.5 py-1.5 sm:py-1 transition-colors duration-150 hover:border-white/[0.2] hover:bg-[#181B23] focus-visible:outline-2 focus-visible:outline-accent"
                title="Open Account, Systems & Settings"
              >
                {userProfile.photoUrl && /^https?:\/\//i.test(userProfile.photoUrl) ? (
                  <img
                    src={userProfile.photoUrl}
                    alt={userProfile.displayName}
                    className="h-5 w-5 rounded-full object-cover ring-1 ring-white/15"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-control text-[10px] font-semibold text-white">
                    {userProfile.displayName.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[120px] truncate text-[12px] font-medium text-white">
                  {userProfile.displayName}
                </span>
                <Settings className="h-3.5 w-3.5 text-[#8E93A4]" />
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="hidden sm:inline-flex rounded-md p-1.5 text-[#8E93A4] transition-colors duration-150 hover:bg-white/[0.07] hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="flex min-h-[40px] sm:min-h-0 items-center rounded-[10px] border border-white/[0.12] bg-[#1C1F29] px-3 sm:px-3.5 py-1.5 text-[12px] sm:text-[12.5px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors duration-150 hover:border-[#ff4d00]/60 hover:bg-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
});

TopBar.displayName = 'TopBar';
