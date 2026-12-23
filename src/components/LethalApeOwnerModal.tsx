import React, { useState, useEffect, useRef } from 'react';
import { Crown, Sparkles, X, Check, Zap, Palette, Flame, Users, Box, Camera, Volume2, ArrowLeft, Mic, Upload, Trash2, Play } from 'lucide-react';
import {
  OWNER_DEFAULT_YELLOW_NAME,
  OWNER_DEFAULT_BLUE_NAME,
  OWNER_TUNGY_NAME,
  OWNER_BRIGHT_BLUE_RGB,
  OWNER_HDR_WHITE_RGB,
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
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [userName, setUserName] = useState<string>('LILBIG4DEV');
  const [currentName, setCurrentName] = useState<string>(OWNER_DEFAULT_YELLOW_NAME);
  const [customInput, setCustomInput] = useState<string>('LILBIG4DEV');
  const [isRgbNameActive, setIsRgbNameActive] = useState<boolean>(false);
  const [nameLag, setNameLag] = useState<boolean>(false);
  const [nameLagIn, setNameLagIn] = useState<number>(0.2);
  const [lagNames, setLagNames] = useState<string[]>(['LagName1', 'LagName2']);

  const [redValue, setRedValue] = useState<number>(OWNER_BRIGHT_BLUE_RGB.r);
  const [greenValue, setGreenValue] = useState<number>(OWNER_BRIGHT_BLUE_RGB.g);
  const [blueValue, setBlueValue] = useState<number>(OWNER_BRIGHT_BLUE_RGB.b);
  const [isRainbowOn, setIsRainbowOn] = useState<boolean>(false);
  const [rainbowBrightness, setRainbowBrightness] = useState<number>(15.0);
  const [isStrobeOn, setIsStrobeOn] = useState<boolean>(false);
  const [strobeSpeed, setStrobeSpeed] = useState<number>(5.0);
  const [strobeMode, setStrobeMode] = useState<number>(0);

  const [prefabs, setPrefabs] = useState<string[]>(['ApeRagdoll', 'PhotonVR/Player']);
  const [prefabSpamStates, setPrefabSpamStates] = useState<Record<string, boolean>>({});
  const [spawnOffsetMode, setSpawnOffsetMode] = useState<number>(1);
  const [customPrefab, setCustomPrefab] = useState<string>('ApeRagdoll');

  const [cameras, setCameras] = useState<string[]>([
    'Main XR Camera',
    'Third-Person Follow POV',
    'Free Fly Overview POV',
  ]);
  const [currentCamera, setCurrentCamera] = useState<string>('Main XR Camera');
  const [soundClips, setSoundClips] = useState<string[]>([
    'Vine Boom',
    'Airhorn',
    'Siren',
    'Bass Drop',
    'Laser',
    'Censor Beep',
    'Bruh',
    'Reverb Fart',
  ]);
  const [customClips, setCustomClips] = useState<Array<{ id: string; name: string }>>([]);
  const [customClipName, setCustomClipName] = useState<string>('');
  const [soundLoop, setSoundLoop] = useState<boolean>(false);
  const [soundVolume, setSoundVolume] = useState<number>(0.9);
  const [micVolume, setMicVolume] = useState<number>(1.0);
  const [monitorSounds, setMonitorSounds] = useState<boolean>(true);
  const [monitorVoice, setMonitorVoice] = useState<boolean>(false);
  const [voicePreset, setVoicePreset] = useState<string>('normal');
  const [pitchSemitones, setPitchSemitones] = useState<number>(0);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [micActive, setMicActive] = useState<boolean>(false);
  const [activeClipName, setActiveClipName] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localBuffersRef = useRef<Record<string, { buffer: ArrayBuffer; mimeType: string }>>({});
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const localAudioUrlRef = useRef<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<string[]>([]);
  const [allPlayersNameOverride, setAllPlayersNameOverride] = useState<string | null>(null);
  const [allPlayersColorOverride, setAllPlayersColorOverride] = useState<{ r: number; g: number; b: number } | null>(null);
  const [applyEffectsToAll, setApplyEffectsToAll] = useState<boolean>(false);
  const [lastAllPlayersServerStatus, setLastAllPlayersServerStatus] = useState<string>('');
  const [masterClientId, setMasterClientId] = useState<number>(0);
  const [playersCount, setPlayersCount] = useState<number>(0);
  const [actorNr, setActorNr] = useState<number>(0);
  const [connected, setConnected] = useState<boolean>(false);
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data;
      if (data && typeof data === 'object' && data.type === 'studymath:lethal-ape-state') {
        if (typeof data.userName === 'string') setUserName(data.userName);
        if (typeof data.name === 'string') setCurrentName(data.name);
        if (typeof data.redValue === 'number') setRedValue(data.redValue);
        if (typeof data.greenValue === 'number') setGreenValue(data.greenValue);
        if (typeof data.blueValue === 'number') setBlueValue(data.blueValue);
        if (typeof data.isRgbNameActive === 'boolean') setIsRgbNameActive(data.isRgbNameActive);
        if (typeof data.nameLag === 'boolean') setNameLag(data.nameLag);
        if (typeof data.nameLagIn === 'number') setNameLagIn(data.nameLagIn);
        if (Array.isArray(data.lagNames)) setLagNames(data.lagNames);
        if (typeof data.isRainbowOn === 'boolean') setIsRainbowOn(data.isRainbowOn);
        if (typeof data.rainbowBrightness === 'number') setRainbowBrightness(data.rainbowBrightness);
        if (typeof data.isStrobeOn === 'boolean') setIsStrobeOn(data.isStrobeOn);
        if (typeof data.strobeSpeed === 'number') setStrobeSpeed(data.strobeSpeed);
        if (typeof data.strobeMode === 'number') setStrobeMode(data.strobeMode);
        if (Array.isArray(data.prefabs)) setPrefabs(data.prefabs);
        if (data.prefabSpamStates && typeof data.prefabSpamStates === 'object') {
          setPrefabSpamStates(data.prefabSpamStates);
        }
        if (typeof data.spawnOffsetMode === 'number') setSpawnOffsetMode(data.spawnOffsetMode);
        if (Array.isArray(data.cameras)) setCameras(data.cameras);
        if (typeof data.currentCamera === 'string') setCurrentCamera(data.currentCamera);
        if (Array.isArray(data.soundClips)) setSoundClips(data.soundClips);
        if (Array.isArray(data.customClips)) setCustomClips(data.customClips);
        if (typeof data.soundLoop === 'boolean') setSoundLoop(data.soundLoop);
        if (typeof data.soundVolume === 'number') setSoundVolume(data.soundVolume);
        if (typeof data.micVolume === 'number') setMicVolume(data.micVolume);
        if (typeof data.monitorSounds === 'boolean') setMonitorSounds(data.monitorSounds);
        if (typeof data.monitorVoice === 'boolean') setMonitorVoice(data.monitorVoice);
        if (typeof data.voicePreset === 'string') setVoicePreset(data.voicePreset);
        if (typeof data.pitchSemitones === 'number') setPitchSemitones(data.pitchSemitones);
        if (typeof data.audioLevel === 'number') setAudioLevel(data.audioLevel);
        if (typeof data.activeClipName === 'string') setActiveClipName(data.activeClipName);
        if (Array.isArray(data.leaderboard)) setLeaderboard(data.leaderboard);
        if (data.allPlayersNameOverride === null || typeof data.allPlayersNameOverride === 'string') {
          setAllPlayersNameOverride(data.allPlayersNameOverride);
        }
        if (data.allPlayersColorOverride === null || (data.allPlayersColorOverride && typeof data.allPlayersColorOverride === 'object')) {
          setAllPlayersColorOverride(data.allPlayersColorOverride);
        }
        if (typeof data.applyEffectsToAll === 'boolean') setApplyEffectsToAll(data.applyEffectsToAll);
        if (typeof data.lastAllPlayersServerStatus === 'string') setLastAllPlayersServerStatus(data.lastAllPlayersServerStatus);
        if (typeof data.masterClientId === 'number') setMasterClientId(data.masterClientId);
        if (typeof data.playersCount === 'number') setPlayersCount(data.playersCount);
        if (typeof data.actorNr === 'number') setActorNr(data.actorNr);
        if (typeof data.connected === 'boolean') setConnected(data.connected);
        if (typeof data.micActive === 'boolean') setMicActive(data.micActive);
        if (typeof data.micMuted === 'boolean') setMicMuted(data.micMuted);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!isOpen) return null;

  const sendAction = (action: string, payload?: unknown, toast?: string) => {
    try {
      const msg = { type: 'studymath:lethal-ape-action', action, payload };
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.postMessage(msg, '*');
        if (win.frames && win.frames.length > 0) {
          for (let i = 0; i < win.frames.length; i++) {
            try {
              win.frames[i].postMessage(msg, '*');
            } catch {
              // ignore cross-origin child frames
            }
          }
        }
      }
    } catch {
      // ignore
    }
    if (toast) {
      setStatusMessage(toast);
      setTimeout(() => setStatusMessage(null), 2500);
    }
  };

  const applyHdrColor = (r: number, g: number, b: number, toast = 'HDR Color applied!') => {
    setRedValue(r);
    setGreenValue(g);
    setBlueValue(b);
    setIsRainbowOn(false);
    setIsStrobeOn(false);
    sendAction('set-color', { r, g, b }, toast);
  };

  const playLocalFallbackClip = (id: string, name: string) => {
    const entry = localBuffersRef.current[id];
    if (!entry) return;
    try {
      if (localAudioRef.current) {
        localAudioRef.current.pause();
        localAudioRef.current = null;
      }
      if (localAudioUrlRef.current) {
        URL.revokeObjectURL(localAudioUrlRef.current);
        localAudioUrlRef.current = null;
      }
      const blob = new Blob([entry.buffer], { type: entry.mimeType || 'audio/mpeg' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.loop = soundLoop;
      audio.volume = Math.max(0, Math.min(1, soundVolume));
      localAudioRef.current = audio;
      localAudioUrlRef.current = url;
      setActiveClipName(name);
      audio.onended = () => {
        if (localAudioRef.current === audio) {
          setActiveClipName('');
          localAudioRef.current = null;
        }
      };
      audio.play().catch(() => {});
    } catch {
      // ignore fallback errors
    }
  };

  const previewRgb = `rgb(${Math.min(255, Math.round(redValue * 12.75))}, ${Math.min(
    255,
    Math.round(greenValue * 12.75)
  )}, ${Math.min(255, Math.round(blueValue * 12.75))})`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl bg-slate-950/95 border-2 border-amber-500/50 p-4 sm:p-5 shadow-2xl shadow-amber-500/20 text-slate-100 flex flex-col gap-3 max-h-[90vh] overflow-y-auto"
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
              <h2 className="text-base font-black tracking-wide text-amber-300">
                LETHAL APE OWNER GUI
              </h2>
              <p className="text-[11px] font-semibold text-slate-400 tracking-wider">
                Players online: {playersCount} {actorNr > 0 ? `· Actor #${actorNr}` : ''}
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
        <div className="rounded-xl bg-black/60 border border-white/10 p-2.5 text-xs flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Photon Cloud:</span>
            <span className={connected ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
              {connected ? `IN ROOM (ACTOR #${actorNr})` : 'STANDBY (AUTO-SYNC)'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Server Name:</span>
            <span className="text-amber-300 font-mono font-bold truncate max-w-[210px]">{currentName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Server Color:</span>
            <span className="text-cyan-300 font-bold">
              {isRainbowOn
                ? `RAINBOW HDR (${rainbowBrightness.toFixed(1)})`
                : isStrobeOn
                ? `${strobeMode === 1 ? 'B&W' : 'COLOR'} STROBE (${strobeSpeed.toFixed(1)}/s)`
                : `HDR (${redValue.toFixed(1)}, ${greenValue.toFixed(1)}, ${blueValue.toFixed(1)})`}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Master Client:</span>
            <span
              className={
                masterClientId > 0 && masterClientId === actorNr
                  ? 'text-emerald-400 font-bold'
                  : 'text-slate-300 font-bold'
              }
            >
              {masterClientId > 0
                ? `Actor #${masterClientId}${masterClientId === actorNr ? ' (YOU)' : ''}`
                : 'NONE'}
            </span>
          </div>
        </div>

        {currentPage !== 0 && (
          <button
            type="button"
            onClick={() => setCurrentPage(0)}
            className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back Home
          </button>
        )}

        {/* PAGE 0: MAIN */}
        {currentPage === 0 && (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage(1)}
              className="p-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-300 text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <Users className="w-4 h-4" /> Name Mods
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(2)}
              className="p-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/50 text-cyan-300 text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <Palette className="w-4 h-4" /> Color Mods (HDR 0 - 20)
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(3)}
              className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <Box className="w-4 h-4" /> Spawn Mods
            </button>
            <button
              type="button"
              onClick={() => sendAction('set-master-client', null, 'Sent Set Master Client (Me)!')}
              className="p-2.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/60 text-red-300 text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <Crown className="w-4 h-4" /> Set Master Client (Me)
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage(5)}
                className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Camera className="w-4 h-4" /> Camera POVS
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(6)}
                className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Volume2 className="w-4 h-4" /> Sounds &amp; MP3
              </button>
            </div>
            <button
              type="button"
              onClick={() => setCurrentPage(4)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold"
            >
              Filler
            </button>

            <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mt-1">
              Quick Owner Presets (HDR)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setCurrentName(OWNER_DEFAULT_YELLOW_NAME);
                  sendAction('set-yellow-owner', null, 'Yellow Owner Name active!');
                }}
                className="p-2 rounded-xl text-xs font-extrabold bg-amber-500/20 border border-amber-400 text-amber-300"
              >
                Yellow Owner
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentName(OWNER_DEFAULT_BLUE_NAME);
                  sendAction('set-blue-lilbig', null, 'Blue LILBIG4DEV active!');
                }}
                className="p-2 rounded-xl text-xs font-extrabold bg-cyan-500/20 border border-cyan-400 text-cyan-300"
              >
                Blue LILBIG4DEV
              </button>
              <button
                type="button"
                onClick={() =>
                  applyHdrColor(
                    OWNER_BRIGHT_BLUE_RGB.r,
                    OWNER_BRIGHT_BLUE_RGB.g,
                    OWNER_BRIGHT_BLUE_RGB.b,
                    'Bright Blue HDR (0/16/20)!'
                  )
                }
                className="p-2 rounded-xl text-xs font-extrabold bg-cyan-500/20 border border-cyan-400 text-cyan-300 flex items-center justify-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" /> Bright Blue
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRainbowOn(true);
                  setIsStrobeOn(false);
                  sendAction('set-rainbow', { enabled: true, brightness: rainbowBrightness }, 'Rainbow HDR active!');
                }}
                className="p-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-red-500/30 via-yellow-500/30 to-blue-500/30 border border-purple-400 text-white flex items-center justify-center gap-1"
              >
                <Flame className="w-3.5 h-3.5" /> Rainbow
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsStrobeOn(true);
                  setIsRainbowOn(false);
                  sendAction('set-strobe', { enabled: true, speed: strobeSpeed, mode: strobeMode }, 'Strobe HDR active!');
                }}
                className="col-span-2 p-2 rounded-xl text-xs font-extrabold bg-white/15 border border-white/50 text-white flex items-center justify-center gap-1"
              >
                <Zap className="w-3.5 h-3.5" /> Strobe HDR
              </button>
            </div>
          </div>
        )}

        {/* PAGE 1: NAME MODS */}
        {currentPage === 1 && (
          <div className="flex flex-col gap-2.5">
            <div className="text-xs font-black uppercase tracking-wider text-slate-300">Leader Board</div>
            <textarea
              readOnly
              value={leaderboard.join('\n') || `[${actorNr || '?'}] ${currentName}`}
              className="w-full h-24 rounded-xl bg-black/60 border border-white/15 p-2 text-[11px] font-mono text-slate-200 resize-y"
            />
            <div className="text-xs font-black uppercase tracking-wider text-slate-300">Name</div>
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Enter username..."
              className="w-full bg-black/50 border border-white/20 rounded-xl px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!customInput.trim()) return;
                  setUserName(customInput.trim());
                  setCurrentName(customInput.trim());
                  sendAction('set-name', customInput.trim(), `Name set: ${customInput.trim()}`);
                }}
                className="p-2 rounded-xl bg-amber-500/20 border border-amber-400 text-amber-300 text-xs font-bold"
              >
                Set Name
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!customInput.trim()) return;
                  setUserName(customInput.trim());
                  setCurrentName(customInput.trim());
                  setAllPlayersNameOverride(customInput.trim());
                  sendAction('set-all-names', customInput.trim(), `Everyone name -> ${customInput.trim()} (local + you server)`);
                }}
                className="p-2 rounded-xl bg-red-500/20 border border-red-400/50 text-red-300 text-xs font-bold"
              >
                Change Everyone Name
              </button>
              <button
                type="button"
                onClick={() => {
                  setAllPlayersNameOverride(null);
                  sendAction('reset-all-names', null, 'Reset everyone name override');
                }}
                className="p-2 rounded-xl bg-white/10 border border-white/20 text-slate-200 text-xs font-bold"
              >
                Reset Everyone
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserName(OWNER_TUNGY_NAME);
                  setCurrentName(OWNER_TUNGY_NAME);
                  sendAction('set-tungy', null, 'Set TungySahur Name!');
                }}
                className="p-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold"
              >
                Set TungySahur Name
              </button>
              <button
                type="button"
                onClick={() => sendAction('set-yellow-owner', null, 'Yellow Owner active!')}
                className="p-2 rounded-xl bg-amber-500/20 border border-amber-400 text-amber-300 text-xs font-bold"
              >
                Yellow Owner
              </button>
              <button
                type="button"
                onClick={() => sendAction('set-blue-lilbig', null, 'Blue LILBIG4DEV active!')}
                className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-400 text-cyan-300 text-xs font-bold"
              >
                Blue LILBIG4DEV
              </button>
            </div>
            <div className="text-[10px] text-slate-400">
              {allPlayersNameOverride
                ? `Active: ${allPlayersNameOverride}`
                : 'No everyone-name override active'}
              {lastAllPlayersServerStatus ? ` · ${lastAllPlayersServerStatus}` : ''}
            </div>
            <div className="text-[10px] text-emerald-300/90">
              Sends Photon Op 252 (SetProperties, Broadcast=true) + RPCRefreshPlayerValues for every detected player in the room, plus local refresh.
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !isRgbNameActive;
                setIsRgbNameActive(next);
                sendAction('toggle-rgb-name', next, next ? 'RGB Name enabled!' : 'RGB Name disabled');
              }}
              className="p-2.5 rounded-xl bg-gradient-to-r from-red-500/30 via-green-500/30 to-blue-500/30 border border-purple-400 text-xs font-extrabold"
            >
              {isRgbNameActive ? 'Disable RGB Name' : 'Enable RGB Name'}
            </button>

            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2">
              <div className="text-xs font-black uppercase text-slate-300">Name Lag Mods</div>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={nameLag}
                  onChange={(e) => {
                    setNameLag(e.target.checked);
                    sendAction('set-name-lag', { enabled: e.target.checked, speed: nameLagIn, lagNames });
                  }}
                />
                Enable Name Lag
              </label>
              <div className="text-[11px] font-mono text-slate-300">Speed (Seconds): {nameLagIn.toFixed(2)}</div>
              <input
                type="range"
                min="0.01"
                max="2.0"
                step="0.01"
                value={nameLagIn}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setNameLagIn(val);
                  sendAction('set-name-lag', { speed: val });
                }}
                className="accent-amber-400"
              />
              {lagNames.map((nm, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400 w-14">Name {idx + 1}:</span>
                  <input
                    type="text"
                    value={nm}
                    onChange={(e) => {
                      const updated = [...lagNames];
                      updated[idx] = e.target.value;
                      setLagNames(updated);
                      sendAction('set-name-lag', { lagNames: updated });
                    }}
                    className="flex-1 bg-black/50 border border-white/20 rounded-lg px-2 py-1 text-xs"
                  />
                  {lagNames.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const updated = lagNames.filter((_, i) => i !== idx);
                        setLagNames(updated);
                        sendAction('set-name-lag', { lagNames: updated });
                      }}
                      className="px-2 py-1 rounded-lg bg-red-500/20 border border-red-400/50 text-red-300 text-xs font-bold"
                    >
                      X
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  const updated = [...lagNames, `NewName${lagNames.length + 1}`];
                  setLagNames(updated);
                  sendAction('set-name-lag', { lagNames: updated });
                }}
                className="p-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold"
              >
                Add Name
              </button>
            </div>
          </div>
        )}

        {/* PAGE 2: COLOR MODS (0..20 HDR) */}
        {currentPage === 2 && (
          <div className="flex flex-col gap-2.5">
            <div className="text-xs font-black uppercase tracking-wider text-slate-300">
              Color (HDR 0.00 - 20.00)
            </div>
            <div className="h-6 rounded-lg border border-white/25" style={{ backgroundColor: previewRgb }} />
            <div className="flex items-center gap-2 text-xs font-bold text-red-400">
              <span className="w-12">Red</span>
              <input
                type="range"
                min="0"
                max="20"
                step="0.1"
                value={redValue}
                onChange={(e) => setRedValue(Number(e.target.value))}
                className="flex-1 accent-red-500"
              />
              <span className="w-10 text-right font-mono">{redValue.toFixed(1)}</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <span className="w-12">Green</span>
              <input
                type="range"
                min="0"
                max="20"
                step="0.1"
                value={greenValue}
                onChange={(e) => setGreenValue(Number(e.target.value))}
                className="flex-1 accent-emerald-500"
              />
              <span className="w-10 text-right font-mono">{greenValue.toFixed(1)}</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
              <span className="w-12">Blue</span>
              <input
                type="range"
                min="0"
                max="20"
                step="0.1"
                value={blueValue}
                onChange={(e) => setBlueValue(Number(e.target.value))}
                className="flex-1 accent-cyan-500"
              />
              <span className="w-10 text-right font-mono">{blueValue.toFixed(1)}</span>
            </div>
            <div className="text-[11px] font-mono text-slate-300">
              R: {redValue.toFixed(2)}  G: {greenValue.toFixed(2)}  B: {blueValue.toFixed(2)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => applyHdrColor(redValue, greenValue, blueValue)}
                className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-400 text-cyan-300 text-xs font-extrabold"
              >
                Set Color
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRainbowOn(false);
                  setIsStrobeOn(false);
                  setAllPlayersColorOverride({ r: redValue, g: greenValue, b: blueValue });
                  sendAction(
                    'set-all-colors',
                    { r: redValue, g: greenValue, b: blueValue },
                    'Everyone color applied (local + you server)'
                  );
                }}
                className="p-2 rounded-xl bg-red-500/20 border border-red-400/50 text-red-300 text-xs font-extrabold"
              >
                Change Everyone Color
              </button>
              <button
                type="button"
                onClick={() => {
                  setAllPlayersColorOverride(null);
                  sendAction('reset-all-colors', null, 'Reset everyone color override');
                }}
                className="p-2 rounded-xl bg-white/10 border border-white/20 text-slate-200 text-xs font-bold"
              >
                Reset Everyone
              </button>
              <button
                type="button"
                onClick={() =>
                  applyHdrColor(
                    OWNER_HDR_WHITE_RGB.r,
                    OWNER_HDR_WHITE_RGB.g,
                    OWNER_HDR_WHITE_RGB.b,
                    'HDR White (20/20/20)!'
                  )
                }
                className="p-2 rounded-xl bg-white/15 border border-white/50 text-white text-xs font-extrabold"
              >
                HDR White (20/20/20)
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={applyEffectsToAll}
                onChange={(e) => {
                  setApplyEffectsToAll(e.target.checked);
                  sendAction('set-apply-all', e.target.checked);
                }}
              />
              Apply Rainbow / Strobe / RGB to Everyone
            </label>
            <div className="text-[10px] text-slate-400">
              {allPlayersColorOverride
                ? `Active: HDR (${allPlayersColorOverride.r.toFixed(1)}, ${allPlayersColorOverride.g.toFixed(1)}, ${allPlayersColorOverride.b.toFixed(1)})`
                : 'No everyone-color override active'}
              {lastAllPlayersServerStatus ? ` · ${lastAllPlayersServerStatus}` : ''}
            </div>
            <div className="text-[10px] text-emerald-300/90">
              Sends Photon Op 252 (SetProperties, Broadcast=true) + RPCRefreshPlayerValues for every detected player in the room, plus local refresh.
            </div>

            {/* Rainbow HDR */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2">
              <div className="text-xs font-black uppercase text-slate-300">Rainbow Color</div>
              <button
                type="button"
                onClick={() => {
                  const next = !isRainbowOn;
                  setIsRainbowOn(next);
                  if (next) setIsStrobeOn(false);
                  sendAction('set-rainbow', { enabled: next, brightness: rainbowBrightness });
                }}
                className="p-2 rounded-xl bg-gradient-to-r from-red-500/30 via-yellow-500/30 to-blue-500/30 border border-purple-400 text-xs font-extrabold"
              >
                {isRainbowOn ? 'Stop Rainbow' : 'Start Rainbow'}
              </button>
              <div className="text-[11px] font-mono text-slate-300">
                Brightness: {rainbowBrightness.toFixed(2)}
              </div>
              <input
                type="range"
                min="0"
                max="20"
                step="0.2"
                value={rainbowBrightness}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setRainbowBrightness(v);
                  sendAction('set-rainbow', { brightness: v });
                }}
                className="accent-purple-400"
              />
            </div>

            {/* Strobe Settings */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2">
              <div className="text-xs font-black uppercase text-slate-300">Strobe Settings</div>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={isStrobeOn}
                  onChange={(e) => {
                    setIsStrobeOn(e.target.checked);
                    if (e.target.checked) setIsRainbowOn(false);
                    sendAction('set-strobe', { enabled: e.target.checked, speed: strobeSpeed, mode: strobeMode });
                  }}
                />
                Enable Strobe
              </label>
              <div className="text-[11px] font-mono text-slate-300">
                {strobeSpeed.toFixed(1)} flashes/sec
              </div>
              <input
                type="range"
                min="0.1"
                max="50"
                step="0.1"
                value={strobeSpeed}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setStrobeSpeed(v);
                  sendAction('set-strobe', { speed: v });
                }}
                className="accent-white"
              />
              <div className="text-[11px] font-bold text-slate-400 mt-1">Strobe Mode</div>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="radio"
                  name="modal_strobe_mode"
                  checked={strobeMode === 0}
                  onChange={() => {
                    setStrobeMode(0);
                    sendAction('set-strobe', { mode: 0 });
                  }}
                />
                Normal Color Strobe
              </label>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="radio"
                  name="modal_strobe_mode"
                  checked={strobeMode === 1}
                  onChange={() => {
                    setStrobeMode(1);
                    sendAction('set-strobe', { mode: 1 });
                  }}
                />
                Black &amp; White Strobe
              </label>
            </div>
          </div>
        )}

        {/* PAGE 3: SPAWN MODS */}
        {currentPage === 3 && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-black uppercase text-slate-300">PhotonView Prefabs</div>
              <span className="text-[11px] text-slate-400">Detected: {prefabs.length}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => sendAction('set-page', 3, 'Prefabs refreshed!')}
                className="p-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold"
              >
                Refresh Prefabs
              </button>
              <button
                type="button"
                onClick={() => sendAction('stop-all-spam', null, 'Stopped all prefab spam')}
                className="p-2 rounded-xl bg-red-500/20 border border-red-400/50 text-red-300 text-xs font-bold"
              >
                Stop All Spam
              </button>
            </div>
            <div className="flex flex-col gap-1">
              <div className="text-[11px] font-bold uppercase text-slate-400">Spawn Position</div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { mode: 0, label: 'At Player' },
                  { mode: 1, label: 'In Front (+1y)' },
                  { mode: 2, label: 'Above (+2.5y)' },
                ].map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => {
                      setSpawnOffsetMode(opt.mode);
                      sendAction('set-spawn-offset', opt.mode, `Spawn pos: ${opt.label}`);
                    }}
                    className={`p-1.5 rounded-lg border text-[11px] font-bold ${
                      spawnOffsetMode === opt.mode
                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                        : 'bg-white/5 border-white/15 text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customPrefab}
                onChange={(e) => setCustomPrefab(e.target.value)}
                placeholder="Prefab name (e.g. ApeRagdoll)..."
                className="flex-1 bg-black/50 border border-white/20 rounded-xl px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => customPrefab.trim() && sendAction('spawn-prefab', customPrefab.trim(), `Spawned ${customPrefab.trim()}`)}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400 text-emerald-300 text-xs font-bold"
              >
                Spawn
              </button>
            </div>
            <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
              {prefabs.map((p) => {
                const isSpam = Boolean(prefabSpamStates[p]);
                return (
                  <div key={p} className="rounded-xl bg-black/45 border border-white/10 p-2.5 flex flex-col gap-1.5">
                    <div className="text-xs font-bold text-slate-200">{p}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => sendAction('spawn-prefab', p, `Spawned ${p}`)}
                        className="p-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400 text-cyan-300 text-xs font-bold"
                      >
                        Spawn
                      </button>
                      <button
                        type="button"
                        onClick={() => sendAction('toggle-spam', p)}
                        className={`p-1.5 rounded-lg border text-xs font-bold ${
                          isSpam
                            ? 'bg-red-500/25 border-red-400 text-red-300'
                            : 'bg-amber-500/20 border-amber-400 text-amber-300'
                        }`}
                      >
                        {isSpam ? 'Stop Spam' : 'Spam (1/sec)'}
                      </button>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {isSpam ? 'Status: Spawning once per second' : 'Status: Stopped'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PAGE 4: FILLER */}
        {currentPage === 4 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-black uppercase text-slate-300">Filler</div>
            <div className="text-xs text-slate-400">filler</div>
          </div>
        )}

        {/* PAGE 5: CAMERA POVS */}
        {currentPage === 5 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-black uppercase text-slate-300">Camera POVS</div>
            {cameras.map((cam) => {
              const active = currentCamera === cam;
              return (
                <button
                  key={cam}
                  type="button"
                  onClick={() => {
                    setCurrentCamera(cam);
                    sendAction('set-camera', cam, `Camera POV: ${cam}`);
                  }}
                  className={`p-2.5 rounded-xl border text-xs font-bold text-left ${
                    active
                      ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                      : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
                  }`}
                >
                  {active ? `● ${cam}` : cam}
                </button>
              );
            })}
          </div>
        )}

        {/* PAGE 6: SOUNDS & VOICE CHANGER */}
        {currentPage === 6 && (
          <div className="flex flex-col gap-2.5">
            {/* Upload MP3 / Sound (Top of Sounds tab, Persistent IndexedDB) */}
            <div className="rounded-xl bg-emerald-950/35 border border-emerald-400/60 p-3 flex flex-col gap-2">
              <div className="text-[11px] font-black uppercase text-emerald-300">
                Upload MP3 / Sound (Saved)
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customClipName}
                  onChange={(e) => setCustomClipName(e.target.value)}
                  placeholder="Sound name (optional)..."
                  className="flex-1 bg-black/50 border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/25 border border-emerald-400 text-emerald-200 text-xs font-bold flex items-center gap-1 shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" /> Upload MP3
                </button>
              </div>
              <div className="text-[10px] text-slate-300">
                Supports MP3, WAV, OGG, M4A, AAC, FLAC, and WebM (multi-select enabled).
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".mp3,.wav,.ogg,.m4a,.aac,.flac,.webm,audio/*"
                className="hidden"
                onChange={async (e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length === 0) return;
                  try {
                    for (let idx = 0; idx < files.length; idx++) {
                      const file = files[idx];
                      const buf = await file.arrayBuffer();
                      const finalName =
                        (files.length === 1 && customClipName.trim()) ||
                        file.name.replace(/\.[^.]+$/, '') ||
                        file.name;
                      const mimeType = file.type && file.type.startsWith('audio/') ? file.type : 'audio/mpeg';
                      const localId = `local_${Date.now()}_${idx}`;
                      localBuffersRef.current[localId] = { buffer: buf.slice(0), mimeType };
                      setCustomClips((prev) =>
                        prev.some((c) => c.name === finalName) ? prev : [...prev, { id: localId, name: finalName }]
                      );
                      sendAction(
                        'add-custom-clip',
                        { name: finalName, mimeType, buffer: buf, autoPlay: idx === 0 },
                        idx === 0 ? `Saving & playing: ${finalName}` : `Saved: ${finalName}`
                      );
                    }
                    setCustomClipName('');
                  } catch {
                    setStatusMessage('Could not read audio file');
                  } finally {
                    e.target.value = '';
                  }
                }}
              />
              {customClips.length === 0 ? (
                <div className="text-[10px] text-slate-400">
                  No saved sounds yet. Pick any MP3, WAV, OGG, M4A, AAC, or WebM file.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                  {customClips.map((c) => (
                    <div key={c.id} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (localBuffersRef.current[c.id] && !iframeRef.current?.contentWindow) {
                            playLocalFallbackClip(c.id, c.name);
                          } else {
                            sendAction('play-custom-clip', c.id, `Playing: ${c.name}`);
                            if (localBuffersRef.current[c.id] && !connected) {
                              playLocalFallbackClip(c.id, c.name);
                            }
                          }
                        }}
                        className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 text-left truncate ${
                          activeClipName === c.name
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                            : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-100'
                        }`}
                      >
                        <Play className="w-3 h-3 shrink-0" />
                        <span className="truncate">{c.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          delete localBuffersRef.current[c.id];
                          setCustomClips((prev) => prev.filter((item) => item.id !== c.id));
                          sendAction('delete-custom-clip', c.id, `Removed: ${c.name}`);
                        }}
                        className="p-1.5 rounded-lg bg-red-500/20 border border-red-400/50 text-red-300"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between">
              <div className="text-xs font-black uppercase text-slate-300">
                Soundboard &amp; Voice Changer
              </div>
              <span
                className={`text-[11px] font-bold ${
                  micActive ? (micMuted ? 'text-amber-300' : 'text-emerald-400') : 'text-slate-400'
                }`}
              >
                {micActive ? (micMuted ? 'Mic Muted' : 'Mic Live') : 'Mic Off'}
              </span>
            </div>

            {/* Live Audio Level Meter */}
            <div className="w-full h-2 rounded-full bg-black/70 border border-white/15 overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  audioLevel > 75 ? 'bg-red-500' : audioLevel > 35 ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
                style={{ width: `${audioLevel}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => sendAction('start-mic-test', null, 'Starting mic & voice changer...')}
                className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-400 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Mic className="w-3.5 h-3.5" /> Start Mic / Test
              </button>
              <button
                type="button"
                onClick={() => sendAction('toggle-mic-mute', null, micMuted ? 'Mic unmuted' : 'Mic muted')}
                className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-400 text-cyan-300 text-xs font-bold"
              >
                {micMuted ? 'Unmute Mic' : 'Mute Mic'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                if (localAudioRef.current) {
                  localAudioRef.current.pause();
                  localAudioRef.current = null;
                }
                if (localAudioUrlRef.current) {
                  URL.revokeObjectURL(localAudioUrlRef.current);
                  localAudioUrlRef.current = null;
                }
                sendAction('disable-voiceclip', null, 'VoiceClip disabled (Microphone active)');
              }}
              className="p-2 rounded-xl bg-amber-500/20 border border-amber-400 text-amber-300 text-xs font-bold"
            >
              Disable VoiceClip (Stop Sound)
            </button>

            {/* Self-Monitor & Mix Controls */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2">
              <div className="text-[11px] font-black uppercase text-slate-300">
                Self-Monitor (Hear It Live)
              </div>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={monitorVoice}
                  onChange={(e) => {
                    setMonitorVoice(e.target.checked);
                    sendAction(
                      'set-monitor-voice',
                      e.target.checked,
                      e.target.checked ? 'Hear Voice Changer ON (use headphones)' : 'Hear Voice Changer OFF'
                    );
                  }}
                />
                Hear Voice Changer (use headphones)
              </label>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={monitorSounds}
                  onChange={(e) => {
                    setMonitorSounds(e.target.checked);
                    sendAction(
                      'set-monitor-sounds',
                      e.target.checked,
                      e.target.checked ? 'Hear Sounds ON' : 'Hear Sounds OFF (Mic only)'
                    );
                  }}
                />
                Hear Sounds
              </label>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="w-16 text-slate-300 font-bold">Mic Vol</span>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.05"
                  value={micVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setMicVolume(v);
                    sendAction('set-mic-volume', v);
                  }}
                  className="flex-1 accent-cyan-400"
                />
                <span className="w-9 text-right font-mono">{Math.round(micVolume * 100)}%</span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="w-16 text-slate-300 font-bold">Sound Vol</span>
                <input
                  type="range"
                  min="0"
                  max="1.5"
                  step="0.05"
                  value={soundVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setSoundVolume(v);
                    sendAction('set-sound-volume', v);
                  }}
                  className="flex-1 accent-amber-400"
                />
                <span className="w-9 text-right font-mono">{Math.round(soundVolume * 100)}%</span>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={soundLoop}
                  onChange={(e) => {
                    setSoundLoop(e.target.checked);
                    sendAction('set-sound-loop', e.target.checked);
                  }}
                />
                Loop Custom Sound
              </label>
            </div>

            {/* Real-Time Voice Changer */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2">
              <div className="text-[11px] font-black uppercase text-slate-300">Voice Changer</div>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'normal', label: 'Normal' },
                  { id: 'chipmunk', label: 'Chipmunk' },
                  { id: 'deep', label: 'Deep' },
                  { id: 'monster', label: 'Monster' },
                  { id: 'robot', label: 'Robot' },
                  { id: 'alien', label: 'Alien' },
                  { id: 'radio', label: 'Radio' },
                  { id: 'echo', label: 'Echo' },
                  { id: 'reverb', label: 'Reverb' },
                  { id: 'bass', label: 'Bass Boost' },
                ].map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() => {
                      setVoicePreset(pr.id);
                      sendAction('set-voice-preset', pr.id, `Voice: ${pr.label}`);
                    }}
                    className={`p-1.5 rounded-lg border text-[11px] font-bold ${
                      voicePreset === pr.id
                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                        : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
                    }`}
                  >
                    {voicePreset === pr.id ? `● ${pr.label}` : pr.label}
                  </button>
                ))}
              </div>
              <div className="text-[11px] font-mono text-slate-300 mt-1">
                Pitch: {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st
              </div>
              <input
                type="range"
                min="-12"
                max="12"
                step="1"
                value={pitchSemitones}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPitchSemitones(v);
                  sendAction('set-pitch', v);
                }}
                className="accent-cyan-400"
              />
            </div>

            {/* Built-in Soundboard */}
            <div className="text-[11px] font-black uppercase text-slate-300">Built-in Soundboard</div>
            <div className="grid grid-cols-2 gap-2">
              {soundClips.map((clip) => (
                <button
                  key={clip}
                  type="button"
                  onClick={() => sendAction('play-clip', clip, `Playing: ${clip}`)}
                  className={`p-2 rounded-xl border text-xs font-bold ${
                    activeClipName === clip
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : 'bg-white/10 hover:bg-white/15 border-white/20 text-slate-100'
                  }`}
                >
                  {clip}
                </button>
              ))}
            </div>
          </div>
        )}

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
