import React, { useState, useMemo, useEffect } from 'react';
import { Link2, Copy, Check, Download, Trash2, Search, Shield } from 'lucide-react';
import type { CatalogItem } from '../utils/catalogUtils';

interface SavedLink {
  id: string;
  label: string;
  url: string;
  cloakTitle: string;
  createdAt: number;
}

interface LinkgenSectionProps {
  games: CatalogItem[];
}

const SAVED_LINKS_KEY = 'studymath_linkgen_saved_v1';

const TAB_TARGETS = [
  { id: 'games', label: 'Games Library' },
  { id: 'blueify', label: 'Blueify (Songs)' },
  { id: 'chat', label: 'Chat (Our Users)' },
  { id: 'vms', label: 'Browser VMs' },
  { id: 'soundboard', label: 'Soundboard' },
  { id: 'tools', label: 'Web Tools' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'watch', label: 'Video Player' },
  { id: 'html-runner', label: 'HTML Runner' },
  { id: 'exe-runner', label: 'EXE / DOS Runner' },
  { id: 'iso-runner', label: 'ISO Runner' },
] as const;

const CLOAK_PRESETS = [
  {
    id: 'classroom',
    label: 'Google Classroom',
    title: 'Home - Classroom',
    icon: 'https://ssl.gstatic.com/classroom/favicon.png',
  },
  {
    id: 'drive',
    label: 'Google Drive',
    title: 'My Drive - Google Drive',
    icon: 'https://ssl.gstatic.com/images/branding/product/1x/drive_2020q4_32dp.png',
  },
  {
    id: 'docs',
    label: 'Google Docs',
    title: 'Untitled document - Google Docs',
    icon: 'https://ssl.gstatic.com/docs/documents/images/kix-favicon7.ico',
  },
  {
    id: 'ixl',
    label: 'IXL Math',
    title: 'IXL | Math, Language Arts, Science',
    icon: 'https://www.ixl.com/ixl-favicon.png',
  },
  {
    id: 'canvas',
    label: 'Canvas LMS',
    title: 'Dashboard',
    icon: 'https://du11hjcvx0uqb.cloudfront.net/dist/images/favicon-e10d657a73.ico',
  },
] as const;

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSafeIconUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    // ignore
  }
  return '';
}

export const LinkgenSection: React.FC<LinkgenSectionProps> = ({ games }) => {
  const [targetTab, setTargetTab] = useState<string>('games');
  const [selectedGameId, setSelectedGameId] = useState<string>('');
  const [gameSearch, setGameSearch] = useState<string>('');
  const [cloakId, setCloakId] = useState<string>('classroom');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [customIcon, setCustomIcon] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedLinks, setSavedLinks] = useState<SavedLink[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_LINKS_KEY);
      return raw ? (JSON.parse(raw) as SavedLink[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_LINKS_KEY, JSON.stringify(savedLinks));
    } catch {
      // ignore
    }
  }, [savedLinks]);

  const matchingGames = useMemo(() => {
    const q = gameSearch.trim().toLowerCase();
    if (!q) return games.slice(0, 12);
    return games.filter((g) => g.title.toLowerCase().includes(q)).slice(0, 16);
  }, [games, gameSearch]);

  const selectedGame = useMemo(
    () => games.find((g) => g.id === selectedGameId) || null,
    [games, selectedGameId]
  );

  const generatedUrl = useMemo(() => {
    const url = new URL(window.location.origin + '/');
    url.searchParams.set('tab', targetTab);
    if (targetTab === 'games' && selectedGame) {
      url.searchParams.set('play', selectedGame.id);
    }
    return url.toString();
  }, [targetTab, selectedGame]);

  const activePreset = CLOAK_PRESETS.find((c) => c.id === cloakId) || CLOAK_PRESETS[0];
  const resolvedTitle = customTitle.trim() || activePreset.title;
  const resolvedIcon = sanitizeSafeIconUrl(customIcon.trim() || activePreset.icon);

  const copyText = (text: string, id: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(id);
        setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
      })
      .catch(() => {});
  };

  const handleSaveLink = () => {
    const label =
      targetTab === 'games' && selectedGame
        ? selectedGame.title
        : TAB_TARGETS.find((t) => t.id === targetTab)?.label || targetTab;
    const item: SavedLink = {
      id: `lnk-${Date.now()}`,
      label,
      url: generatedUrl,
      cloakTitle: resolvedTitle,
      createdAt: Date.now(),
    };
    setSavedLinks((prev) => [item, ...prev].slice(0, 30));
  };

  const handleDownloadCloakedHtml = () => {
    const safeTitle = escapeHtml(resolvedTitle);
    const safeHref = escapeHtml(generatedUrl);
    const iconTag = resolvedIcon
      ? `<link rel="icon" href="${escapeHtml(resolvedIcon)}">`
      : '';
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${safeTitle}</title>
${iconTag}
<style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;overflow:hidden;background:#090b10}</style>
</head>
<body>
<iframe src="${safeHref}" allow="autoplay; fullscreen; microphone; camera; clipboard-write" allowfullscreen></iframe>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resolvedTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'launcher'}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
          <Link2 className="w-7 h-7 text-indigo-400" />
          <span>Linkgen</span>
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Generate direct share links or downloadable tab-cloaked HTML launchers for this site.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Builder Card */}
        <div className="rounded-2xl bg-[#111520] border border-white/[0.08] p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Destination Tab
            </label>
            <select
              value={targetTab}
              onChange={(e) => setTargetTab(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#090d16] border border-white/15 text-sm text-white focus:outline-none focus:border-indigo-400"
            >
              {TAB_TARGETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {targetTab === 'games' && (
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Optional Game Auto-Launch
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={gameSearch}
                  onChange={(e) => setGameSearch(e.target.value)}
                  placeholder="Search games to link directly..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#090d16] border border-white/15 text-xs text-white focus:outline-none focus:border-indigo-400"
                />
              </div>
              <div className="max-h-36 overflow-y-auto rounded-lg border border-white/[0.07] bg-[#090d16] divide-y divide-white/[0.05]">
                <button
                  type="button"
                  onClick={() => setSelectedGameId('')}
                  className={`w-full text-left px-3 py-1.5 text-xs ${
                    !selectedGameId ? 'bg-indigo-600/25 text-indigo-200 font-bold' : 'text-slate-300'
                  }`}
                >
                  Open full Games Library
                </button>
                {matchingGames.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedGameId(g.id)}
                    className={`w-full text-left px-3 py-1.5 text-xs truncate ${
                      selectedGameId === g.id
                        ? 'bg-indigo-600/25 text-indigo-200 font-bold'
                        : 'text-slate-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    {g.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Shield className="w-3.5 h-3.5 text-indigo-400" />
              <span>Tab Cloak Preset (for HTML Launcher)</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CLOAK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCloakId(preset.id);
                    setCustomTitle('');
                    setCustomIcon('');
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    cloakId === preset.id && !customTitle
                      ? 'bg-indigo-600 text-white'
                      : 'bg-[#090d16] text-slate-300 border border-white/10 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={`Custom title (default: ${activePreset.title})`}
                className="h-9 px-3 rounded-lg bg-[#090d16] border border-white/15 text-xs text-white focus:outline-none focus:border-indigo-400"
              />
              <input
                type="url"
                value={customIcon}
                onChange={(e) => setCustomIcon(e.target.value)}
                placeholder="Custom favicon URL (optional)"
                className="h-9 px-3 rounded-lg bg-[#090d16] border border-white/15 text-xs text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Generated Link
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={generatedUrl}
                className="flex-1 h-10 px-3 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-indigo-200"
              />
              <button
                type="button"
                onClick={() => copyText(generatedUrl, 'main')}
                className="h-10 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                {copiedId === 'main' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedId === 'main' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleDownloadCloakedHtml}
                className="h-10 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" /> Download Cloaked HTML
              </button>
              <button
                type="button"
                onClick={handleSaveLink}
                className="h-10 px-4 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <Link2 className="w-4 h-4" /> Save Link
              </button>
            </div>
          </div>
        </div>

        {/* Saved Links */}
        <div className="rounded-2xl bg-[#111520] border border-white/[0.08] p-5 space-y-3 h-fit">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-300">
            Saved Links ({savedLinks.length})
          </h2>
          {savedLinks.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Save generated links here to keep quick shortcuts across sessions.
            </p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {savedLinks.map((lnk) => (
                <div
                  key={lnk.id}
                  className="p-3 rounded-xl bg-[#090d16] border border-white/[0.08] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">{lnk.label}</div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">{lnk.url}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(lnk.url, lnk.id)}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 shrink-0"
                    title="Copy link"
                  >
                    {copiedId === lnk.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSavedLinks((prev) => prev.filter((x) => x.id !== lnk.id))}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/25 text-slate-400 hover:text-rose-300 shrink-0"
                    title="Delete link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
