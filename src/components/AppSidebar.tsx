import React from 'react';
import {
  Activity,
  Box,
  BrainCircuit,
  Compass,
  Cpu,
  LogIn,
  LogOut,
  MessageSquare,
  Network,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { NavTab } from '../types/workbench';

interface AppSidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isSignedIn: boolean;
  onSignOut: () => void;
  onOpenAuth: () => void;
}

const RAIL_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'research', label: 'Research', icon: Compass },
  { id: 'mesh', label: 'Mesh Supercomputer', icon: Network },
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'viewport', label: 'Viewport', icon: Box },
  { id: 'compiler', label: 'Compiler & QPU', icon: Cpu },
  { id: 'neural', label: 'Neural Engine', icon: BrainCircuit },
  { id: 'sweeps', label: 'Sweeps & CLI', icon: SlidersHorizontal },
  { id: 'audit', label: 'Audit & Stress', icon: ShieldCheck },
];

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeTab,
  onSelectTab,
  isSignedIn,
  onSignOut,
  onOpenAuth,
}) => {
  return (
    <>
      {/* Desktop thin icon rail */}
      <aside
        aria-label="Workspace navigation"
        className="hidden md:flex w-14 shrink-0 flex-col items-center justify-between border-r border-white/[0.08] bg-[#13151A]/85 py-3 backdrop-blur-sm"
      >
        <nav className="flex flex-col items-center gap-1.5">
          {RAIL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <div key={item.id} className="group relative flex items-center">
                {active && (
                  <span
                    className="absolute -left-2 h-5 w-[2.5px] rounded-r bg-[#FF5516]"
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  title={item.label}
                  className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#FF5516] ${
                    active
                      ? 'bg-white/[0.09] text-white'
                      : 'text-[#8C919F] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Icon className={`h-[18px] w-[18px] ${active ? 'text-[#FF5516]' : ''}`} />
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute left-12 z-50 whitespace-nowrap rounded-md border border-white/[0.12] bg-[#191B22] px-2.5 py-1 text-[11.5px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:visible group-hover:opacity-100"
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </nav>

        <div className="flex flex-col items-center gap-1.5 border-t border-white/[0.08] pt-3">
          {isSignedIn ? (
            <>
              <div className="group relative flex items-center">
                {activeTab === 'account' && (
                  <span
                    className="absolute -left-2 h-5 w-[2.5px] rounded-r bg-[#FF5516]"
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onSelectTab('account')}
                  aria-label="Account, Systems & Settings"
                  aria-current={activeTab === 'account' ? 'page' : undefined}
                  title="Account, Systems & Settings"
                  className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#FF5516] ${
                    activeTab === 'account'
                      ? 'bg-white/[0.09] text-white'
                      : 'text-[#8C919F] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Settings
                    className={`h-[18px] w-[18px] ${activeTab === 'account' ? 'text-[#FF5516]' : ''}`}
                  />
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute left-12 z-50 whitespace-nowrap rounded-md border border-white/[0.12] bg-[#191B22] px-2.5 py-1 text-[11.5px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:visible group-hover:opacity-100"
                >
                  Account &amp; Systems
                </span>
              </div>

              <div className="group relative flex items-center">
                <button
                  type="button"
                  onClick={onSignOut}
                  aria-label="Sign out"
                  title="Sign out"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-[#8C919F] transition-colors duration-150 hover:bg-white/[0.06] hover:text-rose-300 focus-visible:outline-2 focus-visible:outline-[#FF5516]"
                >
                  <LogOut className="h-[17px] w-[17px]" />
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute left-12 z-50 whitespace-nowrap rounded-md border border-white/[0.12] bg-[#191B22] px-2.5 py-1 text-[11.5px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:visible group-hover:opacity-100"
                >
                  Sign out
                </span>
              </div>
            </>
          ) : (
            <div className="group relative flex items-center">
              <button
                type="button"
                onClick={onOpenAuth}
                aria-label="Sign in for cloud mesh sync"
                title="Sign in for cloud mesh sync"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-cyan-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-[#FF5516]"
              >
                <LogIn className="h-[17px] w-[17px]" />
              </button>
              <span
                role="tooltip"
                className="pointer-events-none invisible absolute left-12 z-50 whitespace-nowrap rounded-md border border-white/[0.12] bg-[#191B22] px-2.5 py-1 text-[11.5px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:visible group-hover:opacity-100"
              >
                Sign in
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Compact mobile bottom icon rail */}
      <nav
        aria-label="Mobile workspace navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex md:hidden items-center justify-around overflow-x-auto border-t border-white/[0.09] bg-[#14161B]/95 px-1 py-1.5 backdrop-blur-md"
      >
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-label={item.label}
              title={item.label}
              className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
                active ? 'bg-[#FF5516]/15 text-[#FF5516]' : 'text-[#8E8E98] hover:text-white'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
            </button>
          );
        })}
        {isSignedIn ? (
          <button
            type="button"
            onClick={() => onSelectTab('account')}
            aria-label="Account & Systems"
            title="Account & Systems"
            className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
              activeTab === 'account'
                ? 'bg-[#FF5516]/15 text-[#FF5516]'
                : 'text-[#8E8E98] hover:text-white'
            }`}
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            aria-label="Sign in"
            title="Sign in"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-cyan-300 transition-colors hover:text-white"
          >
            <LogIn className="h-[18px] w-[18px]" />
          </button>
        )}
      </nav>
    </>
  );
};
