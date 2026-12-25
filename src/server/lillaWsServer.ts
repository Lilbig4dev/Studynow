import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { AuthStore } from './authStore.ts';

export type LillaGameMode = 'main-lobby' | 'be-the-monster' | 'dont-splash';

export const LILLA_MODES: readonly LillaGameMode[] = [
  'main-lobby',
  'be-the-monster',
  'dont-splash',
] as const;

export interface LillaRoomSummary {
  roomKey: string;
  mode: LillaGameMode;
  roomCode: string;
  players: number;
  phase: number;
}

interface PlayerStateData {
  h?: number[];
  l?: number[];
  r?: number[];
  [k: string]: unknown;
}

interface InternalPlayer {
  id: number;
  name: string;
  color: string;
  lv: number;
  cos: unknown[];
  mon: string;
  title: string;
  isOwner: boolean;
  muted: boolean;
  noMods: boolean;
  morph: string;
  inv: boolean;
  giant: boolean;
  deviceId: string;
  area: string;
  lastState: PlayerStateData | null;
  ws: WebSocket;
  lastChatAt: number;
}

interface MonsterModeState {
  phase: number; // 0 voting, 1 hunt, 2 over
  map: number;
  round: number;
  votes: [number, number, number];
  votesBy: Record<number, number>;
  monster: number;
  players: Record<number, number>; // 1=alive, 2=caught, 3=monster
  winner: number; // 0 none, 1 monster, 2 survivors
  turns: number[];
  stabs: number;
  knives: Record<number, number>;
  phaseUntil: number;
}

interface SplashModeState {
  phase: number; // 0 voting, 1 get ready, 2 race, 3 results, 4 final
  map: number;
  round: number;
  starts: number;
  votes: [number, number, number];
  votesBy: Record<number, number>;
  states: Record<number, number>; // 1=alive, 2=finished
  spots: number[];
  layouts: number;
  sink: Record<number, number>;
  phaseUntil: number;
}

interface LillaRoom {
  roomKey: string;
  mode: LillaGameMode;
  roomCode: string;
  isPublic: boolean;
  players: Map<number, InternalPlayer>;
  doors: Record<number, number>;
  oresM32: Record<number, string>;
  poll32: { yes: number; no: number };
  fuse32: [number, number];
  lift32: { at: number };
  caveVeins: Record<number, number>;
  jailPos: number[] | null;
  eventKind: string;
  eventUntil: number;
  eventBy: string;
  monster: MonsterModeState;
  splash: SplashModeState;
  createdAt: number;
}

export function normalizeLillaMode(raw: unknown): LillaGameMode {
  if (raw === 'be-the-monster' || raw === 'dont-splash' || raw === 'main-lobby') {
    return raw;
  }
  return 'main-lobby';
}

export function sanitizeLillaRoomCode(raw: unknown): string {
  const cleaned = String(raw || 'PUBLIC')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 18);
  return cleaned || 'PUBLIC';
}

export function makeLillaRoomKey(mode: LillaGameMode, roomCode: string): string {
  return `${mode}:${sanitizeLillaRoomCode(roomCode)}`;
}

function sanitizePlayerName(raw: unknown, fallback: string, isOwner: boolean): string {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t<>]/g, '')
    .trim()
    .slice(0, 24);
  if (cleaned) return cleaned;
  return isOwner ? 'LILBIG4DEV' : fallback;
}

function sanitizeColor(raw: unknown, fallback = '#38bdf8'): string {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
}

function safeSend(ws: WebSocket | null | undefined, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore closed socket race
  }
}

function readCookieToken(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export interface LillaWsController {
  getDirectory: () => LillaRoomSummary[];
  close: () => void;
}

export function attachLillaWebSocketServer(
  httpServer: HttpServer,
  authStore: AuthStore,
  sessionCookieName = 'studymath_session'
): LillaWsController {
  const rooms = new Map<string, LillaRoom>();
  const socketRoomMap = new Map<number, string>(); // playerId -> roomKey
  const bannedDevices = new Set<string>();
  let nextPlayerId = 1;

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
  });

  const getOrCreateRoom = (mode: LillaGameMode, roomCode: string): LillaRoom => {
    const safeCode = sanitizeLillaRoomCode(roomCode);
    const key = makeLillaRoomKey(mode, safeCode);
    let room = rooms.get(key);
    if (!room) {
      const now = Date.now();
      room = {
        roomKey: key,
        mode,
        roomCode: safeCode,
        isPublic: safeCode === 'PUBLIC' || safeCode === 'MAIN' || safeCode.startsWith('PUB'),
        players: new Map(),
        doors: {},
        oresM32: {},
        poll32: { yes: 0, no: 0 },
        fuse32: [0, 0],
        lift32: { at: 0 },
        caveVeins: {},
        jailPos: null,
        eventKind: '',
        eventUntil: 0,
        eventBy: '',
        monster: {
          phase: 0,
          map: 0,
          round: 0,
          votes: [0, 0, 0],
          votesBy: {},
          monster: 0,
          players: {},
          winner: 0,
          turns: [],
          stabs: 0,
          knives: {},
          phaseUntil: 0,
        },
        splash: {
          phase: 0,
          map: 0,
          round: 0,
          starts: 0,
          votes: [0, 0, 0],
          votesBy: {},
          states: {},
          spots: [],
          layouts: 0,
          sink: {},
          phaseUntil: 0,
        },
        createdAt: now,
      };
      rooms.set(key, room);
    }
    return room;
  };

  for (const mode of LILLA_MODES) {
    getOrCreateRoom(mode, 'PUBLIC');
  }

  const getTotalOnline = (): number => {
    let total = 0;
    for (const room of rooms.values()) {
      total += room.players.size;
    }
    return Math.max(1, total);
  };

  const getDirectory = (): LillaRoomSummary[] => {
    const list: LillaRoomSummary[] = [];
    for (const room of rooms.values()) {
      if (room.players.size > 0 || room.roomCode === 'PUBLIC') {
        list.push({
          roomKey: room.roomKey,
          mode: room.mode,
          roomCode: room.roomCode,
          players: room.players.size,
          phase: room.mode === 'dont-splash' ? room.splash.phase : room.monster.phase,
        });
      }
    }
    return list.sort((a, b) => {
      if (a.mode !== b.mode) return LILLA_MODES.indexOf(a.mode) - LILLA_MODES.indexOf(b.mode);
      if (a.roomCode === 'PUBLIC') return -1;
      if (b.roomCode === 'PUBLIC') return 1;
      return b.players - a.players || a.roomCode.localeCompare(b.roomCode);
    });
  };

  const getModeOsRooms = (mode: LillaGameMode): [string, number][] => {
    const out: [string, number][] = [];
    for (const room of rooms.values()) {
      if (room.mode === mode && (room.isPublic || room.players.size > 0)) {
        out.push([room.roomCode, room.players.size]);
      }
    }
    return out.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  };

  const broadcastToRoom = (room: LillaRoom, payload: unknown, exceptId?: number) => {
    for (const p of room.players.values()) {
      if (exceptId !== undefined && p.id === exceptId) continue;
      safeSend(p.ws, payload);
    }
  };

  const broadcastDirectory = () => {
    const servers = getDirectory();
    for (const room of rooms.values()) {
      broadcastToRoom(room, { t: 'directory', servers });
    }
  };

  const serializeMonster = (room: LillaRoom) => {
    const m = room.monster;
    const now = Date.now();
    const who = [...room.players.values()]
      .filter((p) => room.mode === 'be-the-monster' || p.area === 'monster')
      .map((p) => p.id);
    const left = m.phaseUntil > now ? m.phaseUntil - now : 0;
    return {
      t: 'mode',
      m: 'monster',
      phase: m.phase,
      map: m.map,
      round: m.round,
      votes: m.votes,
      votesBy: m.votesBy,
      enough: who.length >= 2,
      monster: m.monster,
      players: m.players,
      winner: m.winner,
      turns: m.turns,
      voteLeft: m.phase === 0 ? left : 0,
      huntLeft: m.phase === 1 ? left : 0,
      overLeft: m.phase === 2 ? left : 0,
      who,
    };
  };

  const serializeSplash = (room: LillaRoom) => {
    const s = room.splash;
    const now = Date.now();
    const who = [...room.players.values()]
      .filter((p) => room.mode === 'dont-splash' || p.area === 'splash')
      .map((p) => p.id);
    const left = s.phaseUntil > now ? s.phaseUntil - now : 0;
    const sinkPayload: Record<number, number> = {};
    for (const [idx, ts] of Object.entries(s.sink)) {
      sinkPayload[Number(idx)] = Math.max(0, now - ts);
    }
    return {
      t: 'mode',
      m: 'splash',
      phase: s.phase,
      map: s.map,
      round: s.round,
      starts: s.starts,
      votes: s.votes,
      votesBy: s.votesBy,
      states: s.states,
      spots: s.spots,
      layouts: s.layouts,
      voteLeft: s.phase === 0 ? left : 0,
      phaseLeft: s.phase !== 0 ? left : 0,
      who,
      sink: sinkPayload,
    };
  };

  const recomputeVotes = (votesBy: Record<number, number>): [number, number, number] => {
    const counts: [number, number, number] = [0, 0, 0];
    for (const v of Object.values(votesBy)) {
      if (v >= 0 && v <= 2) counts[v]++;
    }
    return counts;
  };

  const pickWinningMap = (votes: [number, number, number]): number => {
    let bestIdx = 0;
    let bestVotes = -1;
    for (let i = 0; i < 3; i++) {
      if (votes[i] > bestVotes) {
        bestVotes = votes[i];
        bestIdx = i;
      }
    }
    return bestVotes > 0 ? bestIdx : Math.floor(Math.random() * 3);
  };

  const startMonsterHunt = (room: LillaRoom, forcedMonsterId?: number) => {
    const now = Date.now();
    const m = room.monster;
    const candidates = [...room.players.values()].filter(
      (p) => room.mode === 'be-the-monster' || p.area === 'monster'
    );
    if (candidates.length === 0) return;

    const chosenMap = pickWinningMap(m.votes);
    let chosenMonster =
      forcedMonsterId && candidates.some((c) => c.id === forcedMonsterId)
        ? forcedMonsterId
        : 0;
    if (!chosenMonster) {
      const alt = candidates.filter((c) => c.id !== m.monster);
      const pool = alt.length > 0 ? alt : candidates;
      chosenMonster = pool[Math.floor(Math.random() * pool.length)].id;
    }

    m.phase = 1;
    m.map = chosenMap;
    m.round += 1;
    m.monster = chosenMonster;
    m.winner = 0;
    m.stabs = 0;
    m.knives = {};
    m.votes = [0, 0, 0];
    m.votesBy = {};
    m.players = {};
    for (const c of candidates) {
      m.players[c.id] = c.id === chosenMonster ? 3 : 1;
    }
    m.turns = candidates.map((c) => c.id);
    m.phaseUntil = now + 90_000;
    broadcastToRoom(room, serializeMonster(room));
  };

  const endMonsterHunt = (room: LillaRoom, winner: number) => {
    const m = room.monster;
    m.phase = 2;
    m.winner = winner;
    m.phaseUntil = Date.now() + 5000;
    broadcastToRoom(room, serializeMonster(room));
  };

  const startSplashRound = (room: LillaRoom, nextRound: number) => {
    const now = Date.now();
    const s = room.splash;
    const participants = [...room.players.values()].filter(
      (p) => room.mode === 'dont-splash' || p.area === 'splash'
    );
    if (participants.length === 0) {
      s.phase = 0;
      s.round = 0;
      s.states = {};
      s.phaseUntil = 0;
      broadcastToRoom(room, serializeSplash(room));
      return;
    }

    if (nextRound === 1) {
      s.map = pickWinningMap(s.votes);
      s.votes = [0, 0, 0];
      s.votesBy = {};
      s.states = {};
      for (const p of participants) {
        s.states[p.id] = 1;
      }
      s.layouts = Math.floor(Math.random() * 10000);
    } else {
      for (const idKey of Object.keys(s.states)) {
        const id = Number(idKey);
        if (s.states[id] === 2 && room.players.has(id)) {
          s.states[id] = 1;
        } else {
          delete s.states[id];
        }
      }
    }

    s.round = nextRound;
    s.starts += 1;
    s.phase = 1; // get ready
    s.sink = {};
    s.phaseUntil = now + 4500;
    broadcastToRoom(room, serializeSplash(room));
  };

  // Authoritative mode & event timer loop
  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.players.size === 0) continue;

      if (room.eventKind && room.eventUntil > 0 && now >= room.eventUntil) {
        room.eventKind = '';
        room.eventUntil = 0;
        broadcastToRoom(room, { t: 'event', kind: '', left: 0, by: room.eventBy });
      }

      // Monster mode tick
      const m = room.monster;
      if (m.phase === 0 && m.phaseUntil > 0 && now >= m.phaseUntil) {
        const who = [...room.players.values()].filter(
          (p) => room.mode === 'be-the-monster' || p.area === 'monster'
        );
        if (who.length >= 2) {
          startMonsterHunt(room);
        } else {
          m.phaseUntil = 0;
          broadcastToRoom(room, serializeMonster(room));
        }
      } else if (m.phase === 1 && m.phaseUntil > 0 && now >= m.phaseUntil) {
        endMonsterHunt(room, 2); // survivors survived
      } else if (m.phase === 2 && m.phaseUntil > 0 && now >= m.phaseUntil) {
        m.phase = 0;
        m.winner = 0;
        m.monster = 0;
        m.players = {};
        m.phaseUntil = 0;
        broadcastToRoom(room, serializeMonster(room));
      }

      // Splash mode tick
      const s = room.splash;
      if (s.phase === 0 && s.phaseUntil > 0 && now >= s.phaseUntil) {
        startSplashRound(room, 1);
      } else if (s.phase === 1 && s.phaseUntil > 0 && now >= s.phaseUntil) {
        s.phase = 2; // race GO!
        s.phaseUntil = now + 55_000;
        broadcastToRoom(room, serializeSplash(room));
      } else if (s.phase === 2 && s.phaseUntil > 0 && now >= s.phaseUntil) {
        s.phase = 3; // results
        s.phaseUntil = now + 3500;
        broadcastToRoom(room, serializeSplash(room));
      } else if (s.phase === 3 && s.phaseUntil > 0 && now >= s.phaseUntil) {
        const qualifiers = Object.values(s.states).filter((st) => st === 2).length;
        if (qualifiers > 0 && s.round < 7) {
          startSplashRound(room, s.round + 1);
        } else {
          s.phase = 4; // final
          s.phaseUntil = now + 3500;
          broadcastToRoom(room, serializeSplash(room));
        }
      } else if (s.phase === 4 && s.phaseUntil > 0 && now >= s.phaseUntil) {
        s.phase = 0;
        s.round = 0;
        s.states = {};
        s.sink = {};
        s.phaseUntil = 0;
        broadcastToRoom(room, serializeSplash(room));
      }
    }
  }, 500);
  timer.unref?.();

  const serializePeerInfo = (p: InternalPlayer) => ({
    id: p.id,
    acc: p.id,
    name: p.name,
    color: p.color,
    muted: p.muted,
    lv: p.lv,
    cos: p.cos,
    title: p.title,
    morph: p.morph,
    inv: p.inv,
    giant: p.giant,
    mon: p.mon,
  });

  const leaveCurrentRoom = (playerId: number) => {
    const prevKey = socketRoomMap.get(playerId);
    if (!prevKey) return;
    socketRoomMap.delete(playerId);
    const room = rooms.get(prevKey);
    if (!room) return;
    room.players.delete(playerId);
    delete room.monster.votesBy[playerId];
    room.monster.votes = recomputeVotes(room.monster.votesBy);
    delete room.monster.players[playerId];
    delete room.splash.votesBy[playerId];
    room.splash.votes = recomputeVotes(room.splash.votesBy);
    delete room.splash.states[playerId];

    broadcastToRoom(room, { t: 'leave', id: playerId });

    if (room.mode === 'be-the-monster' && room.monster.phase === 1 && room.monster.monster === playerId) {
      endMonsterHunt(room, 2);
    }

    if (room.players.size === 0 && room.roomCode !== 'PUBLIC') {
      rooms.delete(prevKey);
    }
  };

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/ws/lilla') return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const playerId = nextPlayerId++;

    const cookieToken = readCookieToken(req.headers.cookie, sessionCookieName);
    const queryToken = parsed.searchParams.get('token') || '';
    const ownerTicket = parsed.searchParams.get('ownerTicket') || '';
    const cookieUser = authStore.verifySession(cookieToken || queryToken);
    const ticketUserKey = ownerTicket ? authStore.verifyScopedTicket('lilla-owner', ownerTicket) : null;
    const verifiedOwner = Boolean(cookieUser?.isOwner || ticketUserKey);
    const rawDeviceId = String(parsed.searchParams.get('d') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!verifiedOwner && rawDeviceId && bannedDevices.has(rawDeviceId)) {
      safeSend(ws, { t: 'banned', why: 'BANNED BY OWNER' });
      setTimeout(() => {
        try {
          ws.close(4000, 'banned');
        } catch {
          // ignore
        }
      }, 150);
      return;
    }
    const defaultName = verifiedOwner ? 'LILBIG4DEV' : cookieUser?.username || `APE${String(playerId).padStart(3, '0')}`;

    const initialMode = normalizeLillaMode(parsed.searchParams.get('mode'));
    const initialRoomCode = sanitizeLillaRoomCode(parsed.searchParams.get('room'));

    const joinRoom = (
      mode: LillaGameMode,
      roomCode: string,
      opts?: { name?: string; color?: string; lv?: number; cos?: unknown[]; mon?: string }
    ): LillaRoom => {
      const prevPlayer = currentRoom?.players.get(playerId);
      leaveCurrentRoom(playerId);
      const room = getOrCreateRoom(mode, roomCode);
      const player: InternalPlayer = {
        id: playerId,
        name: verifiedOwner
          ? sanitizePlayerName(opts?.name ?? prevPlayer?.name ?? 'LILBIG4DEV', 'LILBIG4DEV', true)
          : sanitizePlayerName(opts?.name ?? prevPlayer?.name, defaultName, false),
        color: sanitizeColor(opts?.color ?? prevPlayer?.color, verifiedOwner ? '#00b7ff' : '#38bdf8'),
        lv: typeof opts?.lv === 'number' && opts.lv > 0 ? opts.lv : prevPlayer?.lv || 1,
        cos: Array.isArray(opts?.cos) ? opts.cos.slice(0, 9) : prevPlayer?.cos || [0, 0, 0, 0, 0, 0, 0, 0, 0],
        mon: typeof opts?.mon === 'string' && opts.mon ? opts.mon : prevPlayer?.mon || 'Grinner',
        title: verifiedOwner ? 'OWNER' : '',
        isOwner: verifiedOwner,
        muted: prevPlayer?.muted || false,
        noMods: prevPlayer?.noMods || false,
        morph: prevPlayer?.morph || '',
        inv: prevPlayer?.inv || false,
        giant: prevPlayer?.giant || false,
        deviceId: rawDeviceId,
        area: mode === 'be-the-monster' ? 'monster' : mode === 'dont-splash' ? 'splash' : 'base',
        lastState: null,
        ws,
        lastChatAt: prevPlayer?.lastChatAt || 0,
      };
      room.players.set(playerId, player);
      socketRoomMap.set(playerId, room.roomKey);

      const peers = [...room.players.values()]
        .filter((p) => p.id !== playerId)
        .map(serializePeerInfo);

      safeSend(ws, {
        t: 'welcome',
        id: playerId,
        room: room.roomCode,
        mode: room.mode,
        isPublic: room.isPublic,
        peers,
        owners: [],
        servers: getDirectory(),
        state: {
          doors: room.doors,
          monster: serializeMonster(room),
          splash: serializeSplash(room),
        },
      });

      if (verifiedOwner) {
        safeSend(ws, { t: 'owner', on: true, role: 'owner' });
      }
      if (room.eventKind && room.eventUntil > Date.now()) {
        safeSend(ws, {
          t: 'event',
          kind: room.eventKind,
          left: room.eventUntil - Date.now(),
          by: room.eventBy,
        });
      }

      broadcastToRoom(room, { t: 'join', ...serializePeerInfo(player) }, playerId);
      broadcastDirectory();
      return room;
    };

    let currentRoom: LillaRoom | null = null;
    currentRoom = joinRoom(initialMode, initialRoomCode);

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || !currentRoom) return;

      const me = currentRoom.players.get(playerId);
      const t = String(msg.t || '');

      if (t === 'ping') {
        safeSend(ws, {
          t: 'pong',
          c: msg.c,
          online: getTotalOnline(),
          max: 10,
          rooms: getModeOsRooms(currentRoom.mode),
        });
        return;
      }

      if (t === 'hello') {
        const nextMode = msg.mode ? normalizeLillaMode(msg.mode) : currentRoom.mode;
        const rawCode = typeof msg.room === 'string' ? msg.room : currentRoom.roomCode;
        const nextCode = sanitizeLillaRoomCode(rawCode || 'PUBLIC');
        if (nextMode !== currentRoom.mode || nextCode !== currentRoom.roomCode) {
          currentRoom = joinRoom(nextMode, nextCode, {
            name: typeof msg.name === 'string' ? msg.name : undefined,
            color: typeof msg.color === 'string' ? msg.color : undefined,
            lv: typeof msg.lv === 'number' ? msg.lv : undefined,
            cos: Array.isArray(msg.cos) ? msg.cos : undefined,
          });
          return;
        }
        if (me) {
          if (typeof msg.name === 'string') me.name = sanitizePlayerName(msg.name, me.name, verifiedOwner);
          if (typeof msg.color === 'string') me.color = sanitizeColor(msg.color, me.color);
          if (typeof msg.lv === 'number') me.lv = msg.lv;
          if (Array.isArray(msg.cos)) me.cos = msg.cos.slice(0, 9);
          broadcastToRoom(
            currentRoom,
            {
              t: 'profile',
              id: playerId,
              name: me.name,
              color: me.color,
              lv: me.lv,
              cos: me.cos,
              mon: me.mon,
              title: me.title,
            },
            playerId
          );
          if (verifiedOwner) safeSend(ws, { t: 'owner', on: true, role: 'owner' });
        }
        return;
      }

      if (t === 'room' || t === 'join_server') {
        const nextMode = msg.mode ? normalizeLillaMode(msg.mode) : currentRoom.mode;
        const nextCode = sanitizeLillaRoomCode(msg.room || msg.roomCode || 'PUBLIC');
        if (nextMode !== currentRoom.mode || nextCode !== currentRoom.roomCode) {
          currentRoom = joinRoom(nextMode, nextCode);
        }
        return;
      }

      if (!me) return;

      if (t === 'state') {
        if (msg.s && typeof msg.s === 'object') {
          me.lastState = msg.s as PlayerStateData;
        }
        broadcastToRoom(currentRoom, { t: 'state', id: playerId, s: msg.s }, playerId);
        return;
      }

      if (t === 'profile') {
        if (typeof msg.name === 'string') me.name = sanitizePlayerName(msg.name, me.name, verifiedOwner);
        if (typeof msg.color === 'string') me.color = sanitizeColor(msg.color, me.color);
        if (typeof msg.lv === 'number') me.lv = msg.lv;
        if (Array.isArray(msg.cos)) me.cos = msg.cos.slice(0, 9);
        if (typeof msg.mon === 'string') me.mon = msg.mon;
        broadcastToRoom(
          currentRoom,
          {
            t: 'profile',
            id: playerId,
            name: me.name,
            color: me.color,
            lv: me.lv,
            cos: me.cos,
            mon: me.mon,
            title: me.title,
          },
          playerId
        );
        return;
      }

      if (t === 'chat') {
        const now = Date.now();
        if (now - me.lastChatAt < 1500) {
          safeSend(ws, { t: 'chatError', blocked: false });
          return;
        }
        const text = String(msg.text || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 240);
        if (!text) return;
        me.lastChatAt = now;
        broadcastToRoom(currentRoom, { t: 'chat', id: playerId, name: me.name, text });
        return;
      }

      if (t === 'mute') {
        me.muted = Boolean(msg.muted);
        broadcastToRoom(currentRoom, { t: 'mute', id: playerId, muted: me.muted }, playerId);
        return;
      }

      if (t === 'rtc') {
        const toId = Number(msg.to);
        const target = currentRoom.players.get(toId);
        if (target) {
          safeSend(target.ws, { t: 'rtc', from: playerId, data: msg.data });
        }
        return;
      }

      if (t === 'door') {
        const idx = Number(msg.i);
        if (Number.isInteger(idx)) {
          currentRoom.doors[idx] = msg.open ? 1 : 0;
          broadcastToRoom(currentRoom, { t: 'door', i: idx, open: Boolean(msg.open) }, playerId);
        }
        return;
      }

      if (t === 'glass') {
        broadcastToRoom(currentRoom, { ...msg, id: playerId }, playerId);
        return;
      }

      if (t === 'area') {
        const nextArea = typeof msg.a === 'string' ? msg.a : 'base';
        if (nextArea !== me.area) {
          me.area = nextArea;
          broadcastToRoom(currentRoom, serializeMonster(currentRoom));
          broadcastToRoom(currentRoom, serializeSplash(currentRoom));
        }
        return;
      }

      if (t === 'vote') {
        const mapIdx = Math.max(0, Math.min(2, Number(msg.map) | 0));
        if (msg.m === 'monster' && currentRoom.monster.phase === 0) {
          const roomMode = currentRoom.mode;
          currentRoom.monster.votesBy[playerId] = mapIdx;
          currentRoom.monster.votes = recomputeVotes(currentRoom.monster.votesBy);
          const who = [...currentRoom.players.values()].filter(
            (p) => roomMode === 'be-the-monster' || p.area === 'monster'
          );
          if (who.length >= 2 && !currentRoom.monster.phaseUntil) {
            currentRoom.monster.phaseUntil = Date.now() + 8000;
          }
          broadcastToRoom(currentRoom, serializeMonster(currentRoom));
        } else if (msg.m === 'splash' && currentRoom.splash.phase === 0) {
          currentRoom.splash.votesBy[playerId] = mapIdx;
          currentRoom.splash.votes = recomputeVotes(currentRoom.splash.votesBy);
          if (!currentRoom.splash.phaseUntil) {
            currentRoom.splash.phaseUntil = Date.now() + 6000;
          }
          broadcastToRoom(currentRoom, serializeSplash(currentRoom));
        }
        return;
      }

      if (t === 'through' && currentRoom.splash.phase === 2) {
        if (currentRoom.splash.states[playerId] === 1) {
          currentRoom.splash.states[playerId] = 2;
          broadcastToRoom(currentRoom, serializeSplash(currentRoom));
        }
        return;
      }

      if (t === 'sink') {
        const idx = Number(msg.i);
        if (Number.isInteger(idx) && currentRoom.splash.sink[idx] === undefined) {
          currentRoom.splash.sink[idx] = Date.now();
          broadcastToRoom(currentRoom, { t: 'sink', i: idx, age: 0 }, playerId);
        }
        return;
      }

      if (t === 'splash' || t === 'mako') {
        broadcastToRoom(currentRoom, { ...msg, id: playerId }, playerId);
        return;
      }

      if (t === 'makoCaught') {
        const victimId = Number(msg.id);
        if (currentRoom.splash.states[victimId] !== undefined) {
          delete currentRoom.splash.states[victimId];
          broadcastToRoom(currentRoom, { t: 'makoCaught', id: victimId });
          broadcastToRoom(currentRoom, serializeSplash(currentRoom));
        }
        return;
      }

      if (t === 'dead' && currentRoom.monster.phase === 1) {
        if (currentRoom.monster.players[playerId] === 1) {
          currentRoom.monster.players[playerId] = 2;
          const remaining = Object.values(currentRoom.monster.players).filter((st) => st === 1).length;
          if (remaining === 0) {
            endMonsterHunt(currentRoom, 1);
          } else {
            broadcastToRoom(currentRoom, serializeMonster(currentRoom));
          }
        }
        return;
      }

      if (t === 'monCaught' && currentRoom.monster.phase === 1) {
        const victimId = Number(msg.id);
        if (currentRoom.monster.monster === playerId && currentRoom.monster.players[victimId] === 1) {
          currentRoom.monster.players[victimId] = 2;
          broadcastToRoom(currentRoom, serializeMonster(currentRoom));
          const remaining = Object.values(currentRoom.monster.players).filter((st) => st === 1).length;
          if (remaining === 0) endMonsterHunt(currentRoom, 1);
        }
        return;
      }

      if (t === 'stab' && currentRoom.monster.phase === 1) {
        const targetId = Number(msg.id);
        if (targetId === currentRoom.monster.monster) {
          currentRoom.monster.stabs += 1;
          broadcastToRoom(currentRoom, {
            t: 'stabbed',
            id: targetId,
            by: playerId,
            n: currentRoom.monster.stabs,
            at: msg.at,
          });
          if (currentRoom.monster.stabs >= 5) {
            broadcastToRoom(currentRoom, { t: 'monsterDown', id: targetId });
            endMonsterHunt(currentRoom, 2);
          }
        }
        return;
      }

      if (t === 'knifeTake') {
        const k = Number(msg.k);
        if (Number.isInteger(k) && !currentRoom.monster.knives[k]) {
          currentRoom.monster.knives[k] = playerId;
          broadcastToRoom(currentRoom, { t: 'knife', k, by: playerId });
        }
        return;
      }

      if (t === 'm32') {
        const a = String(msg.a || '');
        if (a === 'hello') {
          safeSend(ws, {
            t: 'm32',
            a: 'state',
            ores: currentRoom.oresM32,
            poll: currentRoom.poll32,
            fuse: currentRoom.fuse32,
            lift: currentRoom.lift32,
            btm: {},
            rgb: [],
          });
        } else if (a === 'poll') {
          if (msg.v === 1) currentRoom.poll32.yes += 1;
          else currentRoom.poll32.no += 1;
          broadcastToRoom(currentRoom, { t: 'm32', a: 'poll', ...currentRoom.poll32 });
        } else {
          broadcastToRoom(currentRoom, { ...msg, id: playerId }, playerId);
        }
        return;
      }

      if (t === 'cave') {
        if (msg.a === 'hello') {
          safeSend(ws, { t: 'cave', a: 'state', veins: currentRoom.caveVeins });
        } else {
          broadcastToRoom(currentRoom, { ...msg, by: playerId }, playerId);
        }
        return;
      }

      if (['gore', 'piece', 'cut', 'stain', 'grab', 'drop', 'rip', 'tear', 'hit', 'mon', 'monKill', 'doorBlow', 'mayhemHit', 'massacreCut'].includes(t)) {
        broadcastToRoom(currentRoom, { ...msg, id: playerId }, playerId);
        return;
      }

      // ===== STRICT OWNER-ONLY MOD & ADMIN COMMANDS =====
      const OWNER_ONLY_TYPES = new Set([
        'adminAct',
        'ownerKick',
        'ownerBan',
        'ownerDeath',
        'ownerHit',
        'ownerCut',
        'ownerFreeze',
        'ownerNoMods',
        'ownerTk',
        'ownerTkPos',
        'ownerTool',
        'gunFire',
        'gunHit',
        'toolDrop',
        'toolTake',
        'eventStart',
        'eventStop',
        'morph',
        'powers',
        'ownerServerCmd',
      ]);

      if (OWNER_ONLY_TYPES.has(t)) {
        if (!verifiedOwner) {
          safeSend(ws, { t: 'error', msg: 'OWNER ACCESS REQUIRED' });
          return;
        }

        const kickPlayer = (target: InternalPlayer, byName: string) => {
          if (target.isOwner) return;
          safeSend(target.ws, { t: 'kicked', by: byName });
          broadcastToRoom(currentRoom!, { t: 'leave', id: target.id }, target.id);
          leaveCurrentRoom(target.id);
          broadcastDirectory();
          setTimeout(() => {
            try {
              target.ws.close(4000, 'kicked');
            } catch {
              // ignore
            }
          }, 150);
        };

        const banPlayer = (target: InternalPlayer, why: string) => {
          if (target.isOwner) return;
          if (target.deviceId) bannedDevices.add(target.deviceId);
          broadcastToRoom(currentRoom!, { t: 'smite', id: target.id });
          safeSend(target.ws, { t: 'banned', why });
          broadcastToRoom(currentRoom!, { t: 'leave', id: target.id }, target.id);
          leaveCurrentRoom(target.id);
          broadcastDirectory();
          setTimeout(() => {
            try {
              target.ws.close(4000, 'banned');
            } catch {
              // ignore
            }
          }, 150);
        };

        if (t === 'adminAct') {
          const act = String(msg.act || '');
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          if (act === 'setJail') {
            const h = me.lastState?.h;
            currentRoom.jailPos = Array.isArray(h) && h.length >= 3 ? [h[0], h[1], h[2]] : [0, 1.5, 0];
            broadcastToRoom(currentRoom, { t: 'jailAt', p: currentRoom.jailPos });
            safeSend(ws, { t: 'adminOk', act: 'setJail' });
            return;
          }
          if (!target) {
            safeSend(ws, { t: 'adminOk', fail: 'PLAYER NOT FOUND' });
            return;
          }
          if (act === 'kill') {
            broadcastToRoom(currentRoom, { t: 'smite', id: targetId });
            safeSend(target.ws, { t: 'smitten', id: targetId });
          } else if (act === 'kick') {
            kickPlayer(target, me.name);
          } else if (act === 'ban') {
            banPlayer(target, 'BANNED BY OWNER');
          } else if (act === 'mute') {
            target.muted = !target.muted;
            broadcastToRoom(currentRoom, { t: 'mute', id: targetId, muted: target.muted });
          } else if (act === 'bring') {
            const h = me.lastState?.h;
            if (Array.isArray(h) && h.length >= 3) {
              safeSend(target.ws, { t: 'force_teleport', x: h[0], y: h[1], z: h[2] });
            }
          } else if (act === 'tp') {
            const th = target.lastState?.h;
            if (Array.isArray(th) && th.length >= 3) {
              safeSend(ws, { t: 'force_teleport', x: th[0], y: th[1], z: th[2] });
            }
          } else if (act === 'jail') {
            const jp = currentRoom.jailPos || [0, 1.5, 0];
            safeSend(target.ws, { t: 'force_teleport', x: jp[0], y: jp[1], z: jp[2] });
          }
          safeSend(ws, { t: 'adminOk', act, name: target.name });
          return;
        }

        if (t === 'ownerDeath') {
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          broadcastToRoom(currentRoom, { t: 'smite', id: targetId });
          if (target) safeSend(target.ws, { t: 'smitten', id: targetId });
          return;
        }
        if (t === 'ownerKick') {
          const target = currentRoom.players.get(Number(msg.id));
          if (target) kickPlayer(target, me.name);
          return;
        }
        if (t === 'ownerBan') {
          const target = currentRoom.players.get(Number(msg.id));
          if (target) banPlayer(target, String(msg.why || 'BAN HAMMER'));
          return;
        }
        if (t === 'ownerFreeze') {
          broadcastToRoom(currentRoom, { t: 'freeze', id: Number(msg.id), s: 6 });
          return;
        }
        if (t === 'ownerNoMods') {
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          if (target && !target.isOwner) {
            target.noMods = !target.noMods;
            safeSend(target.ws, { t: 'noMods', on: target.noMods });
            broadcastToRoom(currentRoom, { t: 'zapped', id: targetId });
          }
          return;
        }
        if (t === 'ownerTk') {
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          if (target) {
            broadcastToRoom(currentRoom, { t: 'tk', id: target.id, by: playerId, on: msg.on, v: msg.v });
          }
          return;
        }
        if (t === 'ownerTkPos') {
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          if (target) {
            broadcastToRoom(currentRoom, { t: 'tkPos', id: target.id, p: msg.p });
          }
          return;
        }
        if (t === 'ownerTool') {
          broadcastToRoom(currentRoom, { t: 'ownerTool', id: playerId, tool: msg.tool, left: msg.left }, playerId);
          return;
        }
        if (t === 'ownerCut') {
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          if (target) {
            safeSend(target.ws, {
              t: 'cutYou',
              id: target.id,
              at: msg.at,
              v: msg.v,
              n: msg.n,
              dmg: 65,
            });
            broadcastToRoom(currentRoom, {
              t: 'kblood',
              id: playerId,
              a: 0.65,
            });
            broadcastToRoom(
              currentRoom,
              {
                t: 'cut',
                id: target.id,
                by: playerId,
                at: msg.at,
                v: msg.v,
                n: msg.n,
              },
              target.id
            );
          }
          return;
        }
        if (t === 'ownerHit') {
          const targetId = Number(msg.id);
          const target = currentRoom.players.get(targetId);
          if (target) {
            broadcastToRoom(currentRoom, {
              t: 'hit',
              id: target.id,
              by: playerId,
              at: msg.at,
              v: msg.v,
              dmg: 45,
            });
          }
          return;
        }
        if (t === 'gunFire') {
          broadcastToRoom(currentRoom, { t: 'gunFire', id: playerId, gun: msg.gun, from: msg.from, dir: msg.dir }, playerId);
          return;
        }
        if (t === 'gunHit') {
          const target = currentRoom.players.get(Number(msg.id));
          if (target) {
            safeSend(target.ws, { t: 'shotYou', id: target.id, gun: msg.gun, zone: msg.zone, at: msg.at, dir: msg.dir });
            broadcastToRoom(currentRoom, { t: 'hit', id: target.id, by: playerId, at: msg.at, v: msg.dir, dmg: 35 });
          }
          return;
        }
        if (t === 'eventStart') {
          const kind = String(msg.kind || '');
          const minutes = Math.max(1, Math.min(10, Number(msg.minutes) || 3));
          currentRoom.eventKind = kind;
          currentRoom.eventUntil = Date.now() + minutes * 60_000;
          currentRoom.eventBy = me.name;
          broadcastToRoom(currentRoom, { t: 'event', kind, left: minutes * 60_000, by: me.name });
          return;
        }
        if (t === 'eventStop') {
          currentRoom.eventKind = '';
          currentRoom.eventUntil = 0;
          broadcastToRoom(currentRoom, { t: 'event', kind: '', left: 0, by: me.name });
          return;
        }
        if (t === 'morph') {
          me.morph = String(msg.k || '');
          broadcastToRoom(currentRoom, { t: 'morph', id: playerId, k: me.morph }, playerId);
          return;
        }
        if (t === 'powers') {
          me.inv = Boolean(msg.inv);
          me.giant = Boolean(msg.giant);
          broadcastToRoom(currentRoom, { t: 'powers', id: playerId, inv: me.inv, giant: me.giant }, playerId);
          return;
        }
        if (t === 'ownerServerCmd') {
          const act = String(msg.act || '');
          if (act === 'force_monster_me') {
            startMonsterHunt(currentRoom, playerId);
          } else if (act === 'start_splash') {
            startSplashRound(currentRoom, 1);
          } else if (act === 'end_round') {
            if (currentRoom.mode === 'dont-splash') {
              currentRoom.splash.phase = 0;
              currentRoom.splash.round = 0;
              currentRoom.splash.states = {};
              currentRoom.splash.phaseUntil = 0;
              broadcastToRoom(currentRoom, serializeSplash(currentRoom));
            } else {
              endMonsterHunt(currentRoom, 2);
            }
          } else if (act === 'teleport_all') {
            const h = me.lastState?.h;
            if (Array.isArray(h) && h.length >= 3) {
              broadcastToRoom(currentRoom, { t: 'force_teleport', x: h[0], y: h[1], z: h[2] }, playerId);
            }
          } else if (act === 'freeze_all') {
            for (const p of currentRoom.players.values()) {
              if (p.id !== playerId && !p.isOwner) {
                broadcastToRoom(currentRoom, { t: 'freeze', id: p.id, s: 6 });
              }
            }
          } else if (act === 'kill_all') {
            for (const p of currentRoom.players.values()) {
              if (p.id !== playerId && !p.isOwner) {
                broadcastToRoom(currentRoom, { t: 'smite', id: p.id });
                safeSend(p.ws, { t: 'smitten', id: p.id });
              }
            }
          } else if (act === 'unban_all') {
            bannedDevices.clear();
            safeSend(ws, { t: 'serverToast', title: 'UNBANNED ALL', sub: 'ALL BANS CLEARED', bad: false });
          } else if (act === 'all_names') {
            const nextName = sanitizePlayerName(msg.name, 'LILBIG4DEV', false);
            for (const p of currentRoom.players.values()) {
              p.name = nextName;
              broadcastToRoom(currentRoom, {
                t: 'profile',
                id: p.id,
                name: p.name,
                color: p.color,
                lv: p.lv,
                cos: p.cos,
                mon: p.mon,
                title: p.title,
              });
            }
          } else if (act === 'all_colors') {
            const nextCol = sanitizeColor(msg.color, '#00b7ff');
            for (const p of currentRoom.players.values()) {
              p.color = nextCol;
              broadcastToRoom(currentRoom, {
                t: 'profile',
                id: p.id,
                name: p.name,
                color: p.color,
                lv: p.lv,
                cos: p.cos,
                mon: p.mon,
                title: p.title,
              });
            }
          } else if (act === 'spawn_ragdoll') {
            broadcastToRoom(currentRoom, {
              t: 'ownerRagdoll',
              id: playerId,
              pos: Array.isArray(msg.pos) ? msg.pos.slice(0, 3) : null,
              color: typeof msg.color === 'string' ? sanitizeColor(msg.color, '#00b7ff') : '#00b7ff',
              count: Math.max(1, Math.min(8, Number(msg.count) || 1)),
            });
          } else if (act === 'clear_ragdolls') {
            broadcastToRoom(currentRoom, { t: 'ownerClearRagdolls' });
          } else if (act === 'sfx') {
            broadcastToRoom(currentRoom, {
              t: 'ownerSfx',
              kind: String(msg.kind || 'go'),
              pos: Array.isArray(msg.pos) ? msg.pos.slice(0, 3) : null,
            });
          } else if (act === 'announce') {
            const text = String(msg.text || '').trim().slice(0, 120);
            if (text) {
              broadcastToRoom(currentRoom, { t: 'serverToast', title: 'OWNER ANNOUNCEMENT', sub: text, bad: false });
            }
          }
          return;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(playerId);
      broadcastDirectory();
    });

    ws.on('error', () => {
      leaveCurrentRoom(playerId);
      broadcastDirectory();
    });
  });

  return {
    getDirectory,
    close: () => {
      clearInterval(timer);
      for (const room of rooms.values()) {
        for (const p of room.players.values()) {
          try {
            p.ws.close();
          } catch {
            // ignore
          }
        }
      }
      rooms.clear();
      socketRoomMap.clear();
      wss.close();
    },
  };
}
