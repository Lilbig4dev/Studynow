import React, { useState, useEffect } from 'react';
import { Crown, Sparkles, X, Check, Zap, Palette, Flame } from 'lucide-react';
import {
  OWNER_DEFAULT_YELLOW_NAME,
  OWNER_DEFAULT_BLUE_NAME,
  OWNER_BRIGHT_BLUE_RGB,
} from '../utils/lethalApeOwnerEngine';

interface LethalApeOwnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
}

export const LethalApeOwnerModal: React.FC<LethalApeOwnerModalProps> = ({
  isOpen,
  onClose,
  iframeRef,
}) => {
  const [currentName, setCurrentName] = useState<string>(OWNER_DEFAULT_YELLOW_NAME);
  const [customInput, setCustomInput] = useState<string>(OWNER_DEFAULT_YELLOW_NAME);
  const [colorMode, setColorMode] = useState<'blue' | 'rainbow' | 'strobe' | 'custom'>('rainbow');
  const [customRgb, setCustomRgb] = useState<{ r: number; g: number; b: number }>(OWNER_BRIGHT_BLUE_RGB);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Sync state from iframe messages
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin && !e.origin.includes('localhost') && !e.origin.includes('127.0.0.1')) {
        // allow same-origin or localhost
      }
      const data = e.data;
      if (data && typeof data === 'object' && data.type === 'studymath:lethal-ape-state') {
        if (data.name) setCurrentName(data.name);
        if (data.colorMode) setColorMode(data.colorMode);
        if (data.color) setCustomRgb(data.color);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!isOpen) return null;

  const sendToGame = (msg: Record<string, unknown>) => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.postMessage(msg, '*');
        // If PlayTab bigpicture iframe has sub-frames, broadcast to inner frames as well
        if (win.frames && win.frames.length > 0) {
          for (let i = 0; i < win.frames.length; i++) {
            try { win.frames[i].postMessage(msg, '*'); } catch { /* ignore */ }
          }
        }
      }
    } catch {
      // ignore
    }
  };

  const applyName = (name: string) => {
    setCurrentName(name);
    sendToGame({
      type: 'studymath:lethal-ape-set-name',
      name,
    });
    setStatusMessage(`Server name broadcasted: ${name}`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const applyColor = (mode: 'blue' | 'rainbow' | 'strobe' | 'custom', color?: { r: number; g: number; b: number }) => {
    setColorMode(mode);
    const targetColor = color || (mode === 'blue' ? OWNER_BRIGHT_BLUE_RGB : customRgb);
    if (color) setCustomRgb(color);
    sendToGame({
      type: 'studymath:lethal-ape-set-color',
      mode,
      color: targetColor,
    });
    const label =
      mode === 'rainbow'
        ? 'Rainbow (Active cycling)'
        : mode === 'strobe'
        ? 'Strobe (Rapid flash)'
        : mode === 'blue'
        ? 'Bright Blue (#00E5FF)'
        : 'Custom RGB';
    setStatusMessage(`Server color set to ${label}`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl bg-slate-950/95 border-2 border-amber-500/50 p-4 sm:p-5 shadow-2xl shadow-amber-500/20 text-slate-100 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Lethal Ape Owner Control Panel"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shadow-md shadow-amber-500/30">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-wide text-amber-300 flex items-center gap-1.5">
                LETHAL APE OWNER PANEL
              </h2>
              <p className="text-[11px] font-semibold text-slate-400 tracking-wider">
                SERVER-SIDED PHOTON PUN NETWORKING
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-red-500/80 border border-white/20 flex items-center justify-center text-white transition-colors"
            aria-label="Close owner panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Card */}
        <div className="rounded-xl bg-black/60 border border-white/10 p-3 text-xs flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-medium">Photon Network:</span>
            <span className="text-emerald-400 font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              SERVER-SIDED SYNC ACTIVE
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-medium">Active Name:</span>
            <span className="text-amber-300 font-mono font-bold truncate max-w-[200px]">
              {currentName}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-medium">Color Mode:</span>
            <span className="text-cyan-300 font-bold uppercase">{colorMode}</span>
          </div>
        </div>

        {/* Section 1: Server-Sided Name */}
        <div className="flex flex-col gap-2">
          <div className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Crown className="w-3.5 h-3.5 text-amber-400" />
            Server-Sided Name Changer
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => applyName(OWNER_DEFAULT_YELLOW_NAME)}
              className={`p-2.5 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition-all ${
                currentName === OWNER_DEFAULT_YELLOW_NAME
                  ? 'bg-amber-500/25 border-amber-400 text-amber-300 shadow-lg shadow-amber-500/30'
                  : 'bg-black/40 border-amber-500/30 text-amber-200/80 hover:bg-amber-500/15'
              }`}
            >
              <span className="text-amber-400">🟡</span>
              Yellow Owner
            </button>
            <button
              type="button"
              onClick={() => applyName(OWNER_DEFAULT_BLUE_NAME)}
              className={`p-2.5 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition-all ${
                currentName === OWNER_DEFAULT_BLUE_NAME
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-300 shadow-lg shadow-cyan-500/30'
                  : 'bg-black/40 border-cyan-500/30 text-cyan-200/80 hover:bg-cyan-500/15'
              }`}
            >
              <span className="text-cyan-400">🔵</span>
              Blue LILBIG4DEV
            </button>
          </div>

          <div className="flex items-center gap-2 mt-1">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Custom server name..."
              className="flex-1 bg-black/50 border border-white/20 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={() => customInput.trim() && applyName(customInput.trim())}
              className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400 text-amber-300 text-xs font-bold transition-colors"
            >
              Set Name
            </button>
          </div>
        </div>

        {/* Section 2: Server-Sided Color */}
        <div className="flex flex-col gap-2">
          <div className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-cyan-400" />
            Server-Sided Color Changer
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => applyColor('blue', OWNER_BRIGHT_BLUE_RGB)}
              className={`p-2.5 rounded-xl text-xs font-extrabold border flex flex-col items-center justify-center gap-1 transition-all ${
                colorMode === 'blue'
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-300 shadow-lg shadow-cyan-500/30'
                  : 'bg-black/40 border-cyan-500/30 text-cyan-200/80 hover:bg-cyan-500/15'
              }`}
            >
              <Sparkles className="w-4 h-4 text-cyan-400" />
              Bright Blue
            </button>

            <button
              type="button"
              onClick={() => applyColor('rainbow')}
              className={`p-2.5 rounded-xl text-xs font-extrabold border flex flex-col items-center justify-center gap-1 transition-all ${
                colorMode === 'rainbow'
                  ? 'bg-gradient-to-r from-red-500/30 via-yellow-500/30 to-blue-500/30 border-purple-400 text-white shadow-lg shadow-purple-500/30'
                  : 'bg-black/40 border-purple-500/30 text-purple-200/80 hover:bg-purple-500/15'
              }`}
            >
              <Flame className="w-4 h-4 text-amber-400 animate-spin" />
              Rainbow
            </button>

            <button
              type="button"
              onClick={() => applyColor('strobe')}
              className={`p-2.5 rounded-xl text-xs font-extrabold border flex flex-col items-center justify-center gap-1 transition-all ${
                colorMode === 'strobe'
                  ? 'bg-white/25 border-white text-white shadow-lg shadow-white/40'
                  : 'bg-black/40 border-white/20 text-white/80 hover:bg-white/10'
              }`}
            >
              <Zap className="w-4 h-4 text-white animate-pulse" />
              Strobe
            </button>
          </div>

          {/* Custom RGB Sliders */}
          <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2 mt-1">
            <div
              className="h-6 rounded-lg border border-white/20 shadow-inner"
              style={{
                backgroundColor: `rgb(${Math.round(customRgb.r * 255)}, ${Math.round(
                  customRgb.g * 255
                )}, ${Math.round(customRgb.b * 255)})`,
              }}
            />
            <div className="flex items-center gap-2 text-[11px] font-bold text-red-400">
              <span className="w-3">R</span>
              <input
                type="range"
                min="0"
                max="255"
                value={Math.round(customRgb.r * 255)}
                onChange={(e) =>
                  applyColor('custom', { ...customRgb, r: Number(e.target.value) / 255 })
                }
                className="flex-1 accent-red-500"
              />
              <span className="w-6 text-right font-mono">{Math.round(customRgb.r * 255)}</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-bold text-emerald-400">
              <span className="w-3">G</span>
              <input
                type="range"
                min="0"
                max="255"
                value={Math.round(customRgb.g * 255)}
                onChange={(e) =>
                  applyColor('custom', { ...customRgb, g: Number(e.target.value) / 255 })
                }
                className="flex-1 accent-emerald-500"
              />
              <span className="w-6 text-right font-mono">{Math.round(customRgb.g * 255)}</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-bold text-cyan-400">
              <span className="w-3">B</span>
              <input
                type="range"
                min="0"
                max="255"
                value={Math.round(customRgb.b * 255)}
                onChange={(e) =>
                  applyColor('custom', { ...customRgb, b: Number(e.target.value) / 255 })
                }
                className="flex-1 accent-cyan-500"
              />
              <span className="w-6 text-right font-mono">{Math.round(customRgb.b * 255)}</span>
            </div>
          </div>
        </div>

        {/* Feedback Message */}
        {statusMessage && (
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 rounded-xl px-3 py-2">
            <Check className="w-4 h-4 shrink-0" />
            <span className="truncate">{statusMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
};
