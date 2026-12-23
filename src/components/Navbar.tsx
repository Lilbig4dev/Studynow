import React from 'react';
import {
  Gamepad2,
  Volume2,
  Wrench,
  FileCode2,
  Cpu,
  Disc3,
  PlayCircle,
  Youtube,
  Music2,
  MessageSquare,
  Monitor,
  Link2,
  EyeOff,
  ShieldAlert,
  User,
} from 'lucide-react';
import type { PlayerProfile } from '../utils/profileUtils';
import { TikTokLogoMark } from './TikTokSection';

export type ActiveTab =
  | 'games'
  | 'blueify'
  | 'chat'
  | 'vms'
  | 'linkgen'
  | 'soundboard'
  | 'tools'
  | 'html-runner'
  | 'exe-runner'
  | 'iso-runner'
  | 'watch'
  | 'youtube'
  | 'tiktok';

interface NavbarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  panicKey: string;
  onOpenCloak: () => void;
  onTriggerPanic: () => void;
  profile: PlayerProfile;
  onOpenProfile: () => void;
  onlineCount: number;
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'blueify', label: 'Blueify', icon: Music2 },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'vms', label: 'VMs', icon: Monitor },
  { id: 'linkgen', label: 'Linkgen', icon: Link2 },
  { id: 'soundboard', label: 'Soundboard', icon: Volume2 },
  { id: 'tools', label: 'Tools', icon: Wrench },
  { id: 'html-runner', label: 'HTML', icon: FileCode2 },
  { id: 'exe-runner', label: 'EXE', icon: Cpu },
  { id: 'iso-runner', label: 'ISO', icon: Disc3 },
  { id: 'watch', label: 'Video', icon: PlayCircle },
  { id: 'youtube', label: 'YouTube', icon: Youtube },
  { id: 'tiktok', label: 'TikTok', icon: TikTokLogoMark },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  panicKey,
  onOpenCloak,
  onTriggerPanic,
  profile,
  onOpenProfile,
  onlineCount,
}) => {
  const displayLabel = profile.username || 'Profile';

  return (
    <header className="sticky top-0 z-40 h-16 bg-[#090b10]/90 backdrop-blur-md border-b border-white/[0.07]">
      <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Brand Wordmark */}
        <button
          onClick={() => onSelectTab('games')}
          className="flex items-center gap-2 text-left shrink-0 group focus:outline-none"
        >
          <div className="w-8 h-8 rounded-lg bg-[#050b14] border border-[#1793d1]/50 flex items-center justify-center p-1 shadow-sm group-hover:border-[#38bdf8] transition-colors">
            <img
              src="/assets/aistudio/IMG_1299_32f6bc48.png"
              alt="StudyMath"
              className="w-full h-full object-contain"
            />
          </div>
          <span className="text-[16px] sm:text-[17px] font-extrabold tracking-tight text-white">
            StudyMath
          </span>
        </button>

        {/* Zone 2: Single-line Navigation */}
        <nav
          aria-label="Primary navigation"
          className="flex-1 min-w-0 flex items-center justify-center gap-0.5 xl:gap-1 overflow-x-auto no-scrollbar px-1"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            const isYouTube = id === 'youtube';
            const isTikTok = id === 'tiktok';
            const isBlueify = id === 'blueify';
            return (
              <button
                key={id}
                onClick={() => onSelectTab(id)}
                className={`relative px-2 xl:px-2.5 py-1.5 rounded-lg text-xs xl:text-[13px] font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors shrink-0 ${
                  active
                    ? isBlueify
                      ? 'text-white bg-sky-600/20 border border-sky-500/40'
                      : isYouTube
                        ? 'text-white bg-red-600/20 border border-red-500/40'
                        : isTikTok
                          ? 'text-white bg-[#fe2c55]/15 border border-[#25f4ee]/40'
                          : 'text-white bg-white/[0.08]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 xl:w-4 xl:h-4 ${
                    isBlueify
                      ? active
                        ? 'text-sky-400'
                        : 'text-sky-400/80'
                      : isYouTube
                        ? active
                          ? 'text-red-400'
                          : 'text-red-500/80'
                        : isTikTok
                          ? active
                            ? 'opacity-100'
                            : 'opacity-80'
                          : active
                            ? 'text-indigo-400'
                            : 'text-slate-500'
                  }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Live Online Count + Player Profile + Cloak + Primary Panic Action */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div
            title={`${onlineCount} real ${onlineCount === 1 ? 'person' : 'people'} online right now`}
            aria-label={`${onlineCount} online`}
            data-testid="navbar-online-count"
            className="flex h-9 px-2 sm:px-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/30 items-center gap-1.5 text-xs font-semibold text-emerald-300 whitespace-nowrap"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="font-mono">{onlineCount}</span>
            <span className="hidden 2xl:inline">online</span>
          </div>

          <button
            type="button"
            onClick={onOpenProfile}
            title={profile.username ? `Account: ${profile.username}` : 'Account settings'}
            className="h-9 pl-1.5 pr-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] flex items-center gap-2 transition-colors max-w-[175px]"
          >
            <div className="w-6 h-6 rounded-full bg-indigo-600/30 border border-indigo-400/40 overflow-hidden flex items-center justify-center shrink-0">
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={displayLabel}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-3.5 h-3.5 text-indigo-300" />
              )}
            </div>
            <div className="hidden sm:flex flex-col items-start min-w-0 leading-none">
              {profile.isOwner && (
                <span className="text-[9px] font-extrabold text-blue-400 tracking-wide">
                  (OWNER)
                </span>
              )}
              <span className="text-xs font-bold text-white truncate max-w-[110px]">
                {displayLabel}
              </span>
            </div>
          </button>

          <button
            onClick={onOpenCloak}
            title="Tab Cloak & Disguise Settings"
            className="h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] flex items-center gap-1.5 transition-colors"
          >
            <EyeOff className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden lg:inline">Cloak</span>
          </button>

          <button
            onClick={onTriggerPanic}
            title={`Instant Panic Disguise (Press ${panicKey.toUpperCase()})`}
            className="h-9 px-2.5 sm:px-3.5 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 flex items-center gap-1.5 sm:gap-2 transition-colors shadow-sm"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Panic</span>
            <kbd className="px-1.5 py-0.5 rounded bg-indigo-950/70 text-[10px] font-mono text-indigo-200 uppercase">
              {panicKey}
            </kbd>
          </button>
        </div>
      </div>
    </header>
  );
};
