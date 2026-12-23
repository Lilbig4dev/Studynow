import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Hash,
  MessageCircle,
  Users,
  Pin,
  Search,
  Send,
  Smile,
  ImagePlus,
  Reply,
  Pencil,
  Trash2,
  X,
  Check,
  Menu,
  Plus,
  Settings2,
  Lock,
} from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';
import {
  isChannelLocked,
  QUICK_REACTIONS,
  type DevscordAttachment,
  type DevscordChannel,
  type DevscordMessage,
  type DevscordServer,
  type DevscordSnapshot,
  type DevscordUserSummary,
  type PresenceStatus,
} from '../utils/devscordTypes';

const CLIENT_ID_KEY = 'studymath_devscord_cid_v1';
const STATUS_KEY = 'studymath_devscord_status_v1';

const EXTRA_EMOJIS = [
  '😀', '😂', '🥹', '😎', '🤯', '😭', '😤', '🤝',
  '👍', '👎', '❤️', '🔥', '💯', '🎉', '👀', '💀',
  '🎮', '🚀', '⚡', '👑', '💎', '🫡', '✅', '❌',
];

function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const id = `cid-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
    return id;
  } catch {
    return `cid-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function statusDotClass(status: PresenceStatus): string {
  switch (status) {
    case 'online':
      return 'bg-emerald-400';
    case 'idle':
      return 'bg-amber-400';
    case 'dnd':
      return 'bg-rose-500';
    default:
      return 'bg-slate-600';
  }
}

function formatMsgTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return time;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
}

function renderMessageText(text: string): React.ReactNode[] {
  const parts = text.split(/(https:\/\/[^\s<>"']+|@[a-zA-Z0-9_.-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('https://')) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 hover:underline break-all"
        >
          {part}
        </a>
      );
    }
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span key={idx} className="px-1 py-0.5 rounded bg-sky-500/20 text-sky-200 font-semibold">
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function Avatar({
  src,
  name,
  size = 'md',
}: {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  const dims = size === 'xs' ? 'w-6 h-6 text-[10px]' : size === 'sm' ? 'w-8 h-8 text-xs' : 'w-9 h-9 text-xs';
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`${dims} rounded-full object-cover bg-white/[0.08] shrink-0`}
      />
    );
  }
  const initial = (name || '?').slice(0, 1).toUpperCase();
  return (
    <div
      className={`${dims} rounded-full bg-white/[0.1] border border-white/[0.08] flex items-center justify-center font-bold text-slate-200 shrink-0 select-none`}
    >
      {initial}
    </div>
  );
}

interface ChatSectionProps {
  onOpenProfile: () => void;
}

export const ChatSection: React.FC<ChatSectionProps> = ({ onOpenProfile }) => {
  const { profile, accessToken } = useProfile();
  const [connected, setConnected] = useState(false);
  const [selfUserKey, setSelfUserKey] = useState('');
  const [serverId, setServerId] = useState<string>('srv-studymath');
  const [channels, setChannels] = useState<DevscordChannel[]>([]);
  const [dmChannels, setDmChannels] = useState<DevscordChannel[]>([]);
  const [users, setUsers] = useState<DevscordUserSummary[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelModal, setChannelModal] = useState<{
    mode: 'create' | 'edit';
    channelId?: string;
    name: string;
    category: string;
    topic: string;
    locked: boolean;
  } | null>(null);
  const [messagesByChannel, setMessagesByChannel] = useState<Record<string, DevscordMessage[]>>({});
  const [typingByChannel, setTypingByChannel] = useState<
    Record<string, Record<string, { username: string; expiresAt: number }>>
  >({});

  const [status, setStatus] = useState<PresenceStatus>(() => {
    try {
      const saved = localStorage.getItem(STATUS_KEY);
      if (saved === 'online' || saved === 'idle' || saved === 'dnd') return saved;
    } catch {
      // ignore
    }
    return 'online';
  });

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<DevscordMessage | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showImagePrompt, setShowImagePrompt] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<DevscordAttachment[]>([]);
  const [showMembers, setShowMembers] = useState(true);
  const [showPins, setShowPins] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [reactPickerMsgId, setReactPickerMsgId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const activeChannelIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSentRef = useRef(0);

  activeChannelIdRef.current = activeChannelId;

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const flashError = useCallback((msg: string) => {
    setErrorToast(msg);
    window.setTimeout(() => setErrorToast((curr) => (curr === msg ? null : curr)), 3500);
  }, []);

  // Connect to our own server's WebSocket strictly for our users
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/devscord-ws`);
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (closed) {
          ws.close();
          return;
        }
        setConnected(true);
        ws.send(
          JSON.stringify({
            t: 'hello',
            clientId: clientIdRef.current,
            username: profile.username || '',
            avatarUrl: profile.avatarUrl || '',
            token: accessToken || undefined,
            status,
          })
        );
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ t: 'ping', c: Date.now() }));
          }
        }, 25000);
      });

      ws.addEventListener('message', (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = typeof msg.t === 'string' ? msg.t : '';

        if (type === 'snapshot') {
          const snap = msg as unknown as DevscordSnapshot;
          setSelfUserKey(snap.selfUserKey || '');
          const servers: DevscordServer[] = Array.isArray(snap.servers) ? snap.servers : [];
          // Pick our single primary community workspace (no Discord server switcher!)
          const primaryServer = servers.find((s) => s.id === 'srv-studymath') || servers[0];
          if (primaryServer) setServerId(primaryServer.id);
          const textChannels = primaryServer
            ? primaryServer.channels.filter((c) => c.kind === 'text')
            : [];
          setChannels(textChannels);
          setDmChannels(Array.isArray(snap.dmChannels) ? snap.dmChannels : []);
          setUsers(Array.isArray(snap.users) ? snap.users : []);
          if (!activeChannelIdRef.current && textChannels[0]) {
            setActiveChannelId(textChannels[0].id);
            ws.send(JSON.stringify({ t: 'history', channelId: textChannels[0].id }));
          }
          return;
        }

        if (type === 'presence') {
          if (Array.isArray(msg.users)) setUsers(msg.users as DevscordUserSummary[]);
          return;
        }

        if (type === 'servers:sync') {
          const servers = Array.isArray(msg.servers) ? (msg.servers as DevscordServer[]) : [];
          const primary = servers.find((s) => s.id === 'srv-studymath') || servers[0];
          if (primary) {
            setServerId(primary.id);
            const nextText = primary.channels.filter((c) => c.kind === 'text');
            setChannels(nextText);
            const cur = activeChannelIdRef.current;
            const stillInText = nextText.some((c) => c.id === cur);
            const isDm = Boolean(cur && cur.startsWith('dm-'));
            if (cur && !stillInText && !isDm && nextText[0]) {
              setActiveChannelId(nextText[0].id);
              ws.send(JSON.stringify({ t: 'history', channelId: nextText[0].id }));
            }
          }
          return;
        }

        if (type === 'channel:created') {
          const created = msg.channel as DevscordChannel | undefined;
          if (created && created.kind === 'text') {
            setActiveChannelId(created.id);
            ws.send(JSON.stringify({ t: 'history', channelId: created.id }));
          }
          return;
        }

        if (type === 'history') {
          const chId = String(msg.channelId || '');
          const list = Array.isArray(msg.messages) ? (msg.messages as DevscordMessage[]) : [];
          if (chId) {
            setMessagesByChannel((prev) => ({ ...prev, [chId]: list }));
          }
          return;
        }

        if (type === 'msg:new') {
          const chId = String(msg.channelId || '');
          const item = msg.message as DevscordMessage | undefined;
          if (!chId || !item) return;
          setMessagesByChannel((prev) => {
            const existing = prev[chId] || [];
            if (existing.some((m) => m.id === item.id)) return prev;
            return { ...prev, [chId]: [...existing, item] };
          });
          return;
        }

        if (type === 'msg:update') {
          const chId = String(msg.channelId || '');
          const item = msg.message as DevscordMessage | undefined;
          if (!chId || !item) return;
          setMessagesByChannel((prev) => ({
            ...prev,
            [chId]: (prev[chId] || []).map((m) => (m.id === item.id ? item : m)),
          }));
          return;
        }

        if (type === 'msg:delete') {
          const chId = String(msg.channelId || '');
          const msgId = String(msg.messageId || '');
          if (!chId || !msgId) return;
          setMessagesByChannel((prev) => ({
            ...prev,
            [chId]: (prev[chId] || []).filter((m) => m.id !== msgId),
          }));
          return;
        }

        if (type === 'dm:upsert') {
          const ch = msg.channel as DevscordChannel | undefined;
          if (!ch) return;
          setDmChannels((prev) => {
            const idx = prev.findIndex((d) => d.id === ch.id);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = ch;
              return copy;
            }
            return [ch, ...prev];
          });
          if (msg.openForSender) {
            setActiveChannelId(ch.id);
            ws.send(JSON.stringify({ t: 'history', channelId: ch.id }));
            setMobileSidebarOpen(false);
          }
          return;
        }

        if (type === 'typing') {
          const chId = String(msg.channelId || '');
          const uKey = String(msg.userKey || '');
          const uName = String(msg.username || 'Someone');
          if (!chId || !uKey) return;
          setTypingByChannel((prev) => ({
            ...prev,
            [chId]: {
              ...(prev[chId] || {}),
              [uKey]: { username: uName, expiresAt: Date.now() + 3500 },
            },
          }));
          return;
        }

        if (type === 'error' && typeof msg.error === 'string') {
          flashError(msg.error);
        }
      });

      ws.addEventListener('close', () => {
        if (pingTimer) window.clearInterval(pingTimer);
        setConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      });
    };

    connect();
    return () => {
      closed = true;
      if (pingTimer) window.clearInterval(pingTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [profile.username, profile.avatarUrl, accessToken, status, flashError]);

  // Clear expired typing indicators
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setTypingByChannel((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [chId, map] of Object.entries(prev)) {
          const filtered: Record<string, { username: string; expiresAt: number }> = {};
          for (const [uKey, info] of Object.entries(map)) {
            if (info.expiresAt > now) filtered[uKey] = info;
            else changed = true;
          }
          if (Object.keys(filtered).length > 0) next[chId] = filtered;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const selectChannel = (channelId: string) => {
    setActiveChannelId(channelId);
    setReplyTo(null);
    setEditingMsgId(null);
    setShowPins(false);
    setMobileSidebarOpen(false);
    sendWs({ t: 'history', channelId });
  };

  const openDmWithUser = (targetUserKey: string) => {
    if (!targetUserKey || targetUserKey === selfUserKey) return;
    sendWs({ t: 'dm:open', targetUserKey });
  };

  const activeChannel = useMemo(
    () =>
      channels.find((c) => c.id === activeChannelId) ||
      dmChannels.find((c) => c.id === activeChannelId) ||
      null,
    [channels, dmChannels, activeChannelId]
  );

  const userMap = useMemo(() => {
    const m = new Map<string, DevscordUserSummary>();
    for (const u of users) m.set(u.userKey, u);
    return m;
  }, [users]);

  const getDmLabel = (ch: DevscordChannel) => {
    const otherKey = (ch.dmParticipantKeys || []).find((k) => k !== selfUserKey) || '';
    const other = userMap.get(otherKey);
    return { name: other?.username || ch.name || 'Direct Message', user: other };
  };

  const rawMessages = activeChannelId ? messagesByChannel[activeChannelId] || [] : [];
  const messages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rawMessages;
    return rawMessages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) || m.authorName.toLowerCase().includes(q)
    );
  }, [rawMessages, searchQuery]);

  const pinnedMessages = useMemo(() => rawMessages.filter((m) => m.pinned), [rawMessages]);

  useEffect(() => {
    if (!searchQuery.trim() && !showPins) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [rawMessages.length, activeChannelId, searchQuery, showPins]);

  const groupedChannels = useMemo(() => {
    const groups = new Map<string, DevscordChannel[]>();
    for (const ch of channels) {
      const cat = (ch.category || 'Channels').trim();
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat)!.push(ch);
    }
    return [...groups.entries()];
  }, [channels]);

  const onlineUsers = useMemo(
    () => users.filter((u) => u.status !== 'offline'),
    [users]
  );
  const offlineUsers = useMemo(
    () => users.filter((u) => u.status === 'offline'),
    [users]
  );

  const isLockedChannel = Boolean(activeChannel && isChannelLocked(activeChannel));
  const canSendInActiveChannel = !isLockedChannel || profile.isOwner;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannelId || !canSendInActiveChannel) return;
    const text = draft.trim();
    if (!text && pendingAttachments.length === 0) return;
    sendWs({
      t: 'msg:send',
      channelId: activeChannelId,
      content: text,
      replyToId: replyTo?.id || undefined,
      attachments: pendingAttachments.length > 0 ? pendingAttachments : undefined,
    });
    setDraft('');
    setReplyTo(null);
    setPendingAttachments([]);
    setShowEmojiPicker(false);
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (
      activeChannelId &&
      canSendInActiveChannel &&
      val.trim() &&
      Date.now() - lastTypingSentRef.current > 2200
    ) {
      lastTypingSentRef.current = Date.now();
      sendWs({ t: 'typing', channelId: activeChannelId });
    }
  };

  const handleAddImageAttachment = (e: React.FormEvent) => {
    e.preventDefault();
    const url = imageUrlInput.trim();
    if (!/^https:\/\//i.test(url)) {
      flashError('Paste a valid https:// image or GIF URL.');
      return;
    }
    setPendingAttachments((prev) => [
      ...prev,
      { id: `att-${Date.now()}`, url, name: 'Image', kind: 'image' },
    ]);
    setImageUrlInput('');
    setShowImagePrompt(false);
  };

  const handleSaveEdit = (msgId: string) => {
    if (!activeChannelId || !editDraft.trim()) return;
    sendWs({ t: 'msg:edit', channelId: activeChannelId, messageId: msgId, content: editDraft.trim() });
    setEditingMsgId(null);
    setEditDraft('');
  };

  const activeTypers = activeChannelId
    ? Object.values(typingByChannel[activeChannelId] || {}).map((x) => x.username)
    : [];

  const cycleStatus = () => {
    const next: PresenceStatus =
      status === 'online' ? 'idle' : status === 'idle' ? 'dnd' : 'online';
    setStatus(next);
    try {
      localStorage.setItem(STATUS_KEY, next);
    } catch {
      // ignore
    }
  };

  return (
    <div className="relative h-[calc(100vh-4rem)] flex bg-[#090c12] text-slate-100 overflow-hidden">
      {/* Left Sidebar (Channels + DMs + User Profile — NO Discord server rail) */}
      <aside
        className={`${
          mobileSidebarOpen ? 'flex fixed inset-y-16 left-0 z-40 shadow-2xl' : 'hidden md:flex'
        } w-[236px] shrink-0 bg-[#0b0f18] border-r border-white/[0.08] flex-col`}
      >
        <div className="h-14 px-4 border-b border-white/[0.07] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-sky-400" />
            <h1 className="text-[15px] font-bold tracking-tight text-white">Chat</h1>
          </div>
          <span
            title={connected ? 'Connected to community chat' : 'Connecting...'}
            className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`}
          />
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {/* Owner Quick Add Channel */}
          {profile.isOwner && (
            <button
              type="button"
              onClick={() =>
                setChannelModal({
                  mode: 'create',
                  name: '',
                  category: groupedChannels[0]?.[0] || 'TEXT CHANNELS',
                  topic: '',
                  locked: false,
                })
              }
              className="w-full h-8 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs font-bold text-sky-300 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Channel</span>
            </button>
          )}

          {/* Channels */}
          {groupedChannels.map(([groupName, groupList]) => (
            <div key={groupName} className="space-y-0.5">
              <div className="px-2 pb-1 flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  {groupName}
                </span>
                {profile.isOwner && (
                  <button
                    type="button"
                    title={`Add channel in ${groupName}`}
                    onClick={() =>
                      setChannelModal({
                        mode: 'create',
                        name: '',
                        category: groupName,
                        topic: '',
                        locked: false,
                      })
                    }
                    className="p-0.5 rounded text-slate-500 hover:text-sky-400 hover:bg-white/[0.06]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {groupList.map((ch) => {
                const active = ch.id === activeChannelId;
                const locked = isChannelLocked(ch);
                return (
                  <div
                    key={ch.id}
                    className={`group flex items-center rounded-lg transition-colors ${
                      active
                        ? 'bg-white/[0.1] text-white'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectChannel(ch.id)}
                      className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-left ${
                        active ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      <Hash className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                      <span className="truncate">{ch.name}</span>
                      {locked && (
                        <Lock
                          aria-label="Locked channel"
                          className="w-3 h-3 shrink-0 text-amber-400/80 ml-auto"
                        />
                      )}
                    </button>
                    {profile.isOwner && (
                      <button
                        type="button"
                        title={`Edit #${ch.name}`}
                        onClick={() =>
                          setChannelModal({
                            mode: 'edit',
                            channelId: ch.id,
                            name: ch.name,
                            category: ch.category || groupName,
                            topic: ch.topic || '',
                            locked,
                          })
                        }
                        className="p-1.5 mr-1 rounded text-slate-500 hover:text-sky-300 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          {/* Direct Messages */}
          <div className="space-y-0.5">
            <div className="px-2 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
              Direct Messages
            </div>
            {dmChannels.length === 0 ? (
              <p className="px-2 text-[11.5px] text-slate-600">
                Click any member to start a DM.
              </p>
            ) : (
              dmChannels.map((dm) => {
                const { name, user } = getDmLabel(dm);
                const active = dm.id === activeChannelId;
                return (
                  <button
                    key={dm.id}
                    type="button"
                    onClick={() => selectChannel(dm.id)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[13px] transition-colors ${
                      active
                        ? 'bg-white/[0.1] text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <Avatar src={user?.avatarUrl} name={name} size="xs" />
                      <span
                        className={`w-2 h-2 rounded-full ring-2 ring-[#0b0f18] absolute -right-0.5 -bottom-0.5 ${statusDotClass(
                          user?.status || 'offline'
                        )}`}
                      />
                    </div>
                    <span className="truncate">{name}</span>
                  </button>
                );
              })
            )}
          </div>
        </nav>

        {/* Bottom Current User Strip */}
        <div className="shrink-0 p-2.5 border-t border-white/[0.07] flex items-center justify-between gap-2 bg-[#080b12]">
          <button
            type="button"
            onClick={onOpenProfile}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left hover:bg-white/[0.05] p-1 rounded-lg transition-colors"
          >
            <div className="relative shrink-0">
              <Avatar src={profile.avatarUrl} name={profile.username || 'Guest'} size="sm" />
              <span
                className={`w-2.5 h-2.5 rounded-full ring-2 ring-[#080b12] absolute -right-0.5 -bottom-0.5 ${statusDotClass(
                  status
                )}`}
              />
            </div>
            <div className="min-w-0 leading-tight">
              <p className="text-xs font-bold text-white truncate">
                {profile.username || 'Set Username'}
              </p>
              <p className="text-[10.5px] text-slate-500 capitalize">{status}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={cycleStatus}
            title="Cycle status"
            className="px-2 py-1 rounded-md text-[10px] font-bold uppercase text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.08]"
          >
            {status}
          </button>
        </div>
      </aside>

      {/* Center Main Chat Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Room Header */}
        <header className="h-14 px-4 border-b border-white/[0.07] bg-[#0a0e17]/90 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((v) => !v)}
              className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
            >
              <Menu className="w-4 h-4" />
            </button>
            {activeChannel?.kind === 'dm' ? (
              <MessageCircle className="w-4 h-4 text-sky-400 shrink-0" />
            ) : (
              <Hash className="w-4 h-4 text-sky-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-bold text-white truncate">
                  {activeChannel
                    ? activeChannel.kind === 'dm'
                      ? getDmLabel(activeChannel).name
                      : activeChannel.name
                    : 'Chat'}
                </h2>
                {isLockedChannel && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-[10px] font-bold text-amber-300 shrink-0">
                    <Lock className="w-2.5 h-2.5" />
                    Owner Only
                  </span>
                )}
              </div>
              {activeChannel?.topic && (
                <p className="text-[11px] text-slate-500 truncate hidden sm:block">
                  {activeChannel.topic}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {profile.isOwner && activeChannel && activeChannel.kind === 'text' && (
              <button
                type="button"
                onClick={() =>
                  setChannelModal({
                    mode: 'edit',
                    channelId: activeChannel.id,
                    name: activeChannel.name,
                    category: activeChannel.category || 'TEXT CHANNELS',
                    topic: activeChannel.topic || '',
                    locked: isChannelLocked(activeChannel),
                  })
                }
                title="Edit channel"
                className="p-2 rounded-lg text-sky-400 hover:bg-sky-500/15 transition-colors"
              >
                <Settings2 className="w-4 h-4" />
              </button>
            )}
            {searchOpen && (
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search messages..."
                autoFocus
                className="w-36 sm:w-48 h-8 px-2.5 rounded-lg bg-white/[0.07] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            )}
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setSearchQuery('');
              }}
              title="Search messages"
              className={`p-2 rounded-lg transition-colors ${
                searchOpen ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowPins((v) => !v)}
              title="Pinned messages"
              className={`p-2 rounded-lg transition-colors ${
                showPins ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowMembers((v) => !v)}
              title="Toggle members"
              className={`p-2 rounded-lg transition-colors hidden lg:flex ${
                showMembers ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <Users className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Pinned Panel */}
        {showPins && (
          <div className="shrink-0 max-h-44 overflow-y-auto px-4 py-3 bg-[#0e1422] border-b border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-300">
              <span>Pinned Messages ({pinnedMessages.length})</span>
              <button type="button" onClick={() => setShowPins(false)} className="text-slate-500 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {pinnedMessages.length === 0 ? (
              <p className="text-xs text-slate-500">No pinned messages in this channel.</p>
            ) : (
              pinnedMessages.map((pm) => (
                <div key={pm.id} className="p-2 rounded-lg bg-white/[0.04] text-xs">
                  <span className="font-bold text-white mr-2">{pm.authorName}</span>
                  <span className="text-slate-300">{pm.content}</span>
                </div>
              ))
            )}
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-1">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center mb-3">
                <MessageCircle className="w-6 h-6 text-sky-400" />
              </div>
              <p className="text-sm font-bold text-white">
                {searchQuery ? 'No matching messages.' : 'Start the conversation'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Messages here only connect to users on our own site.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prev = messages[idx - 1];
              const grouped =
                prev &&
                prev.authorKey === msg.authorKey &&
                !msg.replyTo &&
                msg.createdAt - prev.createdAt < 5 * 60 * 1000;
              const isMine = msg.authorKey === selfUserKey;

              return (
                <div
                  key={msg.id}
                  className={`group relative flex gap-3 px-2 rounded-lg hover:bg-white/[0.03] transition-colors ${
                    grouped ? 'py-0.5' : 'pt-2.5 pb-0.5'
                  }`}
                >
                  {/* Hover action toolbar */}
                  <div className="hidden group-hover:flex items-center gap-0.5 absolute right-2 -top-2.5 z-10 bg-[#121826] border border-white/[0.1] rounded-lg p-0.5 shadow-lg">
                    <button
                      type="button"
                      onClick={() =>
                        setReactPickerMsgId((curr) => (curr === msg.id ? null : msg.id))
                      }
                      title="React"
                      className="p-1 rounded hover:bg-white/[0.1] text-slate-400 hover:text-white"
                    >
                      <Smile className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyTo(msg)}
                      title="Reply"
                      className="p-1 rounded hover:bg-white/[0.1] text-slate-400 hover:text-white"
                    >
                      <Reply className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        activeChannelId &&
                        sendWs({ t: 'msg:pin', channelId: activeChannelId, messageId: msg.id })
                      }
                      title={msg.pinned ? 'Unpin' : 'Pin'}
                      className={`p-1 rounded hover:bg-white/[0.1] ${
                        msg.pinned ? 'text-sky-400' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    {isMine && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditDraft(msg.content);
                        }}
                        title="Edit"
                        className="p-1 rounded hover:bg-white/[0.1] text-slate-400 hover:text-white"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(isMine || profile.isOwner) && (
                      <button
                        type="button"
                        onClick={() =>
                          activeChannelId &&
                          sendWs({ t: 'msg:delete', channelId: activeChannelId, messageId: msg.id })
                        }
                        title="Delete"
                        className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Quick Reaction Popover */}
                  {reactPickerMsgId === msg.id && (
                    <div className="absolute right-2 top-5 z-20 flex items-center gap-1 p-1.5 rounded-xl bg-[#121826] border border-white/[0.12] shadow-2xl">
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            if (activeChannelId) {
                              sendWs({
                                t: 'msg:react',
                                channelId: activeChannelId,
                                messageId: msg.id,
                                emoji,
                              });
                            }
                            setReactPickerMsgId(null);
                          }}
                          className="w-7 h-7 rounded-lg hover:bg-white/[0.1] text-base flex items-center justify-center"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Left Avatar Column */}
                  <div className="w-9 shrink-0 flex justify-center pt-0.5">
                    {!grouped ? (
                      <button
                        type="button"
                        onClick={() => openDmWithUser(msg.authorKey)}
                        className="focus:outline-none"
                      >
                        <Avatar src={msg.authorAvatar} name={msg.authorName} size="md" />
                      </button>
                    ) : (
                      <span className="text-[9px] text-slate-600 opacity-0 group-hover:opacity-100 leading-5">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>

                  {/* Body */}
                  <div className="min-w-0 flex-1">
                    {msg.replyTo && (
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Reply className="w-3 h-3 shrink-0" />
                        <span className="font-semibold text-slate-400">{msg.replyTo.authorName}:</span>
                        <span className="truncate">{msg.replyTo.content}</span>
                      </div>
                    )}

                    {!grouped && (
                      <div className="flex items-baseline gap-2 mb-0.5">
                        <button
                          type="button"
                          onClick={() => openDmWithUser(msg.authorKey)}
                          className="text-[13.5px] font-bold text-white hover:underline"
                        >
                          {msg.authorName}
                        </button>
                        {msg.authorIsOwner && (
                          <span className="text-[9.5px] font-extrabold text-sky-400 tracking-wide">
                            OWNER
                          </span>
                        )}
                        <span className="text-[10.5px] text-slate-500">
                          {formatMsgTime(msg.createdAt)}
                        </span>
                        {msg.pinned && <Pin className="w-3 h-3 text-sky-400" />}
                      </div>
                    )}

                    {editingMsgId === msg.id ? (
                      <div className="flex items-center gap-2 mt-1">
                        <input
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEdit(msg.id);
                            if (e.key === 'Escape') setEditingMsgId(null);
                          }}
                          autoFocus
                          className="flex-1 h-8 px-2.5 rounded-lg bg-white/[0.08] border border-sky-400/60 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(msg.id)}
                          className="p-1.5 rounded-lg bg-sky-500 text-slate-950"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="p-1.5 rounded-lg bg-white/[0.08] text-slate-300"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      msg.content && (
                        <p className="text-[13.5px] text-slate-200 leading-relaxed break-words whitespace-pre-wrap">
                          {renderMessageText(msg.content)}
                          {msg.editedAt && (
                            <span className="text-[10px] text-slate-500 ml-1.5">(edited)</span>
                          )}
                        </p>
                      )
                    )}

                    {/* Attachments */}
                    {msg.attachments?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {msg.attachments.map((att) => (
                          <img
                            key={att.id}
                            src={att.url}
                            alt={att.name}
                            className="max-h-64 max-w-sm rounded-xl border border-white/[0.08] object-contain bg-black/40"
                            loading="lazy"
                          />
                        ))}
                      </div>
                    )}

                    {/* Reactions */}
                    {msg.reactions?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {msg.reactions.map((r) => {
                          const mine = r.userKeys.includes(selfUserKey);
                          return (
                            <button
                              key={r.emoji}
                              type="button"
                              onClick={() =>
                                activeChannelId &&
                                sendWs({
                                  t: 'msg:react',
                                  channelId: activeChannelId,
                                  messageId: msg.id,
                                  emoji: r.emoji,
                                })
                              }
                              className={`h-6 px-2 rounded-full text-xs flex items-center gap-1 border transition-colors ${
                                mine
                                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                                  : 'bg-white/[0.05] border-white/[0.08] text-slate-300 hover:bg-white/[0.1]'
                              }`}
                            >
                              <span>{r.emoji}</span>
                              <span className="font-mono text-[11px]">{r.userKeys.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Typing indicator + Composer */}
        <div className="shrink-0 px-4 pb-3 pt-1 relative">
          {errorToast && (
            <div className="mb-2 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-xs text-rose-200">
              {errorToast}
            </div>
          )}

          {activeTypers.length > 0 && (
            <p className="text-[11px] text-slate-400 mb-1 px-1">
              <strong className="text-slate-200">{activeTypers.join(', ')}</strong>{' '}
              {activeTypers.length === 1 ? 'is' : 'are'} typing...
            </p>
          )}

          {replyTo && (
            <div className="mb-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-between text-xs">
              <span className="text-slate-400 truncate">
                Replying to <strong className="text-white">{replyTo.authorName}</strong>:{' '}
                {replyTo.content}
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-slate-500 hover:text-white ml-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-2">
              {pendingAttachments.map((att) => (
                <div key={att.id} className="relative group">
                  <img
                    src={att.url}
                    alt={att.name}
                    className="h-16 rounded-lg border border-white/[0.12] object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {showImagePrompt && (
            <form
              onSubmit={handleAddImageAttachment}
              className="mb-2 flex items-center gap-2 p-2 rounded-xl bg-[#101624] border border-white/[0.1]"
            >
              <input
                type="url"
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                placeholder="Paste https:// image or GIF URL..."
                autoFocus
                className="flex-1 h-8 px-2.5 rounded-lg bg-white/[0.06] text-xs text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                className="h-8 px-3 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold"
              >
                Attach
              </button>
              <button
                type="button"
                onClick={() => setShowImagePrompt(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          )}

          {showEmojiPicker && (
            <div className="absolute bottom-16 right-4 z-30 w-64 p-2 rounded-xl bg-[#101624] border border-white/[0.12] shadow-2xl grid grid-cols-8 gap-1">
              {EXTRA_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setDraft((d) => d + em)}
                  className="h-7 rounded hover:bg-white/[0.1] text-base flex items-center justify-center"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {canSendInActiveChannel ? (
            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 h-11 px-3 rounded-xl bg-[#121722] border border-white/[0.09] focus-within:border-sky-500/60"
            >
              <button
                type="button"
                onClick={() => setShowImagePrompt((v) => !v)}
                title="Attach image or GIF URL"
                className="text-slate-400 hover:text-white p-1"
              >
                <ImagePlus className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                disabled={!activeChannelId}
                placeholder={
                  activeChannel
                    ? activeChannel.kind === 'dm'
                      ? `Message @${getDmLabel(activeChannel).name}`
                      : `Message #${activeChannel.name}`
                    : 'Connecting...'
                }
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                title="Emoji"
                className="text-slate-400 hover:text-white p-1"
              >
                <Smile className="w-4 h-4" />
              </button>
              <button
                type="submit"
                disabled={!activeChannelId || (!draft.trim() && pendingAttachments.length === 0)}
                aria-label="Send message"
                className="w-8 h-8 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-35 text-slate-950 flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-center gap-2 h-11 px-3 rounded-xl bg-[#101520] border border-amber-500/25 text-xs font-semibold text-amber-200/90 select-none">
              <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>This channel is locked. Only the owner can send messages here.</span>
            </div>
          )}
        </div>
      </div>

      {/* Right Collapsible Members Sidebar */}
      {showMembers && (
        <aside className="hidden lg:flex w-[220px] shrink-0 bg-[#0b0f18] border-l border-white/[0.08] flex-col">
          <div className="h-14 px-4 border-b border-white/[0.07] flex items-center text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Members ({users.length})
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
            {onlineUsers.length > 0 && (
              <div className="space-y-0.5">
                <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400/80">
                  Online — {onlineUsers.length}
                </p>
                {onlineUsers.map((u) => (
                  <button
                    key={u.userKey}
                    type="button"
                    onClick={() => openDmWithUser(u.userKey)}
                    className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/[0.05] text-left transition-colors"
                  >
                    <div className="relative shrink-0">
                      <Avatar src={u.avatarUrl} name={u.username} size="sm" />
                      <span
                        className={`w-2.5 h-2.5 rounded-full ring-2 ring-[#0b0f18] absolute -right-0.5 -bottom-0.5 ${statusDotClass(
                          u.status
                        )}`}
                      />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <p className="text-xs font-semibold text-white truncate">{u.username}</p>
                      {u.isOwner && (
                        <p className="text-[9.5px] font-bold text-sky-400">Owner</p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {offlineUsers.length > 0 && (
              <div className="space-y-0.5">
                <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Offline — {offlineUsers.length}
                </p>
                {offlineUsers.map((u) => (
                  <button
                    key={u.userKey}
                    type="button"
                    onClick={() => openDmWithUser(u.userKey)}
                    className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/[0.04] opacity-55 hover:opacity-90 text-left transition-colors"
                  >
                    <Avatar src={u.avatarUrl} name={u.username} size="sm" />
                    <span className="text-xs font-medium text-slate-300 truncate">{u.username}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Owner Channel Create / Edit Modal */}
      {channelModal && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setChannelModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanName = channelModal.name.trim();
              if (!cleanName) return;
              if (channelModal.mode === 'create') {
                sendWs({
                  t: 'channel:create',
                  serverId,
                  kind: 'text',
                  name: cleanName,
                  category: channelModal.category.trim() || 'TEXT CHANNELS',
                  topic: channelModal.topic.trim(),
                  locked: channelModal.locked,
                });
              } else if (channelModal.channelId) {
                sendWs({
                  t: 'channel:update',
                  serverId,
                  channelId: channelModal.channelId,
                  name: cleanName,
                  category: channelModal.category.trim() || 'TEXT CHANNELS',
                  topic: channelModal.topic.trim(),
                  locked: channelModal.locked,
                });
              }
              setChannelModal(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0e1526] border border-white/[0.12] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">
                {channelModal.mode === 'create' ? 'Create Channel' : 'Edit Channel'}
              </h3>
              <button
                type="button"
                onClick={() => setChannelModal(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Channel Name
                </label>
                <input
                  type="text"
                  value={channelModal.name}
                  onChange={(e) => setChannelModal({ ...channelModal, name: e.target.value })}
                  placeholder="general, memes, announcements..."
                  autoFocus
                  required
                  maxLength={32}
                  className="w-full h-10 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Category
                </label>
                <input
                  type="text"
                  value={channelModal.category}
                  onChange={(e) => setChannelModal({ ...channelModal, category: e.target.value })}
                  placeholder="TEXT CHANNELS"
                  maxLength={32}
                  className="w-full h-10 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Topic / Description
                </label>
                <input
                  type="text"
                  value={channelModal.topic}
                  onChange={(e) => setChannelModal({ ...channelModal, topic: e.target.value })}
                  placeholder="What this channel is for..."
                  maxLength={140}
                  className="w-full h-10 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={channelModal.locked}
                  onChange={(e) => setChannelModal({ ...channelModal, locked: e.target.checked })}
                  className="w-4 h-4 rounded accent-sky-500"
                />
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  Lock channel (only the owner can send messages)
                </span>
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              {channelModal.mode === 'edit' && channelModal.channelId ? (
                <button
                  type="button"
                  onClick={() => {
                    sendWs({
                      t: 'channel:delete',
                      serverId,
                      channelId: channelModal.channelId,
                    });
                    setChannelModal(null);
                  }}
                  className="h-9 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-bold text-rose-300 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setChannelModal(null)}
                  className="h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950"
                >
                  {channelModal.mode === 'create' ? 'Create' : 'Save'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
