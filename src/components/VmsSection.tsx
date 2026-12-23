import React, { useState, useRef } from 'react';
import { Monitor, RotateCcw, Maximize2, Cpu, Disc3, Play, Info } from 'lucide-react';

interface VmPreset {
  id: string;
  name: string;
  category: 'windows' | 'linux' | 'lightweight';
  profile: string;
  desc: string;
  ram: string;
}

const VM_PRESETS: VmPreset[] = [
  {
    id: 'freedos',
    name: 'FreeDOS',
    category: 'lightweight',
    profile: 'freedos',
    desc: 'Fast booting open-source DOS environment.',
    ram: 'Light',
  },
  {
    id: 'kolibrios',
    name: 'KolibriOS',
    category: 'lightweight',
    profile: 'kolibrios',
    desc: 'Tiny assembly-written desktop OS that boots in seconds.',
    ram: 'Light',
  },
  {
    id: 'windows95',
    name: 'Windows 95',
    category: 'windows',
    profile: 'windows95',
    desc: 'Classic Windows 95 desktop running in WebAssembly.',
    ram: 'Medium',
  },
  {
    id: 'windows98',
    name: 'Windows 98',
    category: 'windows',
    profile: 'windows98',
    desc: 'Full Windows 98 SE x86 emulation in your browser.',
    ram: 'Medium',
  },
  {
    id: 'windows31',
    name: 'Windows 3.1',
    category: 'windows',
    profile: 'windows31',
    desc: 'Retro 16-bit Windows 3.1 shell.',
    ram: 'Light',
  },
  {
    id: 'windows2000',
    name: 'Windows 2000',
    category: 'windows',
    profile: 'windows2000',
    desc: 'Windows 2000 Professional booted in v86.',
    ram: 'Heavy',
  },
  {
    id: 'reactos',
    name: 'ReactOS',
    category: 'windows',
    profile: 'reactos',
    desc: 'Open-source NT-compatible desktop operating system.',
    ram: 'Heavy',
  },
  {
    id: 'dsl',
    name: 'Damn Small Linux',
    category: 'linux',
    profile: 'dsl',
    desc: 'Ultra-compact Linux desktop with GUI tools.',
    ram: 'Light',
  },
  {
    id: 'archlinux',
    name: 'Arch Linux',
    category: 'linux',
    profile: 'archlinux',
    desc: 'Minimal Arch Linux x86 shell environment.',
    ram: 'Medium',
  },
  {
    id: 'haiku',
    name: 'Haiku OS',
    category: 'linux',
    profile: 'haiku',
    desc: 'Open-source BeOS-inspired desktop OS.',
    ram: 'Heavy',
  },
  {
    id: 'beos',
    name: 'BeOS 5',
    category: 'linux',
    profile: 'beos',
    desc: 'Classic multimedia-focused desktop operating system.',
    ram: 'Medium',
  },
  {
    id: '9front',
    name: 'Plan 9 (9front)',
    category: 'linux',
    profile: '9front',
    desc: 'Distributed research OS with rio window manager.',
    ram: 'Medium',
  },
  {
    id: 'msdos',
    name: 'MS-DOS',
    category: 'lightweight',
    profile: 'msdos',
    desc: 'Classic command-line DOS environment.',
    ram: 'Light',
  },
  {
    id: 'android',
    name: 'Android (x86)',
    category: 'linux',
    profile: 'android',
    desc: 'Experimental x86 Android build in browser.',
    ram: 'Heavy',
  },
];

interface VmsSectionProps {
  onOpenExeRunner: () => void;
  onOpenIsoRunner: () => void;
}

export const VmsSection: React.FC<VmsSectionProps> = ({ onOpenExeRunner, onOpenIsoRunner }) => {
  const [category, setCategory] = useState<'all' | 'windows' | 'linux' | 'lightweight'>('all');
  const [activeVm, setActiveVm] = useState<VmPreset | null>(null);
  const [nonce, setNonce] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const filtered = VM_PRESETS.filter((v) => category === 'all' || v.category === category);

  const handleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <Monitor className="w-7 h-7 text-indigo-400" />
            <span>Browser VMs</span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Boot real x86 operating systems directly in your browser using WebAssembly (v86).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenExeRunner}
            className="h-9 px-3.5 rounded-lg bg-[#111520] hover:bg-[#1a2234] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
          >
            <Cpu className="w-3.5 h-3.5 text-indigo-400" /> Local EXE / DOS
          </button>
          <button
            type="button"
            onClick={onOpenIsoRunner}
            className="h-9 px-3.5 rounded-lg bg-[#111520] hover:bg-[#1a2234] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
          >
            <Disc3 className="w-3.5 h-3.5 text-indigo-400" /> Local ISO Runner
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-sky-950/30 border border-sky-500/25 px-4 py-3 text-xs text-sky-200 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
        <span>
          Remote cloud VMs from external sites run on private backend servers and cannot be copied
          into another app. These VMs run locally in your browser via open-source{' '}
          <strong className="text-white">copy.sh/v86</strong> with no server slot limits.
        </span>
      </div>

      {activeVm && (
        <div
          ref={stageRef}
          className="rounded-2xl overflow-hidden bg-black border border-indigo-500/40 shadow-xl"
        >
          <div className="h-12 px-4 bg-[#111520] border-b border-white/[0.08] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Monitor className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="text-sm font-bold text-white truncate">{activeVm.name}</span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                ({activeVm.ram} RAM)
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setNonce((n) => n + 1)}
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restart
              </button>
              <button
                type="button"
                onClick={handleFullscreen}
                className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1"
              >
                <Maximize2 className="w-3.5 h-3.5" /> Fullscreen
              </button>
              <button
                type="button"
                onClick={() => setActiveVm(null)}
                className="h-8 px-2.5 rounded-lg bg-white/5 hover:bg-rose-500/25 text-xs font-semibold text-slate-300 hover:text-rose-200"
              >
                Stop VM
              </button>
            </div>
          </div>
          <iframe
            key={`${activeVm.id}-${nonce}`}
            title={`${activeVm.name} Browser VM`}
            src={`https://copy.sh/v86/?profile=${encodeURIComponent(activeVm.profile)}`}
            allow="fullscreen; pointer-lock"
            className="w-full h-[540px] sm:h-[640px] border-0 bg-black"
          />
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'all', label: 'All VMs' },
            { id: 'windows', label: 'Windows & ReactOS' },
            { id: 'linux', label: 'Linux & Unix' },
            { id: 'lightweight', label: 'Lightweight & DOS' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategory(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              category === tab.id
                ? 'bg-indigo-600 text-white'
                : 'bg-[#111520] text-slate-300 hover:text-white border border-white/[0.07]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filtered.map((vm) => {
          const isRunning = activeVm?.id === vm.id;
          return (
            <div
              key={vm.id}
              className={`rounded-2xl p-4 bg-[#111520] border flex flex-col gap-3 transition-colors ${
                isRunning ? 'border-indigo-400/70' : 'border-white/[0.08] hover:border-white/20'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-white">{vm.name}</h3>
                  <span className="text-[11px] font-mono text-slate-400">{vm.ram} memory</span>
                </div>
                <Monitor className="w-5 h-5 text-indigo-400 shrink-0" />
              </div>
              <p className="text-xs text-slate-400 flex-1">{vm.desc}</p>
              <button
                type="button"
                onClick={() => {
                  setActiveVm(vm);
                  setNonce((n) => n + 1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`h-9 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  isRunning
                    ? 'bg-emerald-600/25 border border-emerald-500/40 text-emerald-200'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isRunning ? 'Restart VM' : 'Boot VM'}</span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
