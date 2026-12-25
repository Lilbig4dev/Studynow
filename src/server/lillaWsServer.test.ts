import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { AuthStore } from './authStore.ts';
import {
  attachLillaWebSocketServer,
  makeLillaRoomKey,
  normalizeLillaMode,
  sanitizeLillaRoomCode,
} from './lillaWsServer.ts';

function connectLillaWs(url: string): Promise<{ ws: WebSocket; welcome: any; ownerMsg: any }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('error', reject);
    let welcome: any = null;
    let ownerMsg: any = null;
    ws.on('message', function onMsg(raw) {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.t === 'welcome') {
        welcome = msg;
        // Wait briefly in case an owner packet immediately follows welcome
        setTimeout(() => {
          ws.off('message', onMsg);
          resolve({ ws, welcome, ownerMsg });
        }, 40);
      } else if (msg.t === 'owner') {
        ownerMsg = msg;
      }
    });
  });
}

function waitForEvent(ws: WebSocket, predicate: (msg: any) => boolean): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WS message'));
    }, 3000);
    function onMsg(raw: Buffer) {
      const msg = JSON.parse(raw.toString('utf8'));
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

describe('lillaWsServer', () => {
  it('normalizes modes and room codes safely', () => {
    assert.equal(normalizeLillaMode('be-the-monster'), 'be-the-monster');
    assert.equal(normalizeLillaMode('dont-splash'), 'dont-splash');
    assert.equal(normalizeLillaMode('unknown'), 'main-lobby');
    assert.equal(sanitizeLillaRoomCode(' room 99! '), 'ROOM99');
    assert.equal(makeLillaRoomKey('dont-splash', 'test-1'), 'dont-splash:TEST-1');
  });

  it('isolates custom mode servers and gates owner mod actions strictly to authenticated owners', async () => {
    const authStore = new AuthStore({
      dataFilePath: '',
      ownerPasswordEnv: 'secret-owner-pass',
      sessionSecret: 'test-session-secret',
    });
    const ownerRes = await authStore.login({
      username: 'LILBIG4DEV',
      password: 'secret-owner-pass',
    });
    assert.equal(ownerRes.ok, true);
    if (!ownerRes.ok) return;
    const ownerTicket = authStore.issueScopedTicket('lilla-owner', ownerRes.user.userKey);
    assert.ok(ownerTicket);

    const server = http.createServer();
    const ctrl = attachLillaWebSocketServer(server, authStore);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseWs = `ws://127.0.0.1:${addr.port}/ws/lilla`;

    const guest = await connectLillaWs(`${baseWs}?mode=be-the-monster&room=SQUAD1`);
    const owner = await connectLillaWs(
      `${baseWs}?mode=be-the-monster&room=SQUAD1&ownerTicket=${encodeURIComponent(ownerTicket!)}`
    );
    const splashGuest = await connectLillaWs(`${baseWs}?mode=dont-splash&room=PUBLIC`);

    try {
      assert.equal(typeof guest.welcome.id, 'number');
      assert.equal(guest.ownerMsg, null);
      assert.equal(owner.ownerMsg?.on, true);
      assert.equal(owner.ownerMsg?.role, 'owner');
      assert.equal(guest.welcome.mode, 'be-the-monster');
      assert.equal(guest.welcome.room, 'SQUAD1');
      assert.equal(splashGuest.welcome.mode, 'dont-splash');

      // Non-owner attempting an owner command must be rejected
      const errPromise = waitForEvent(guest.ws, (m) => m.t === 'error');
      guest.ws.send(JSON.stringify({ t: 'eventStart', kind: 'gold', minutes: 3 }));
      const errMsg = await errPromise;
      assert.match(errMsg.msg, /owner/i);

      // Owner event command succeeds and broadcasts in that room only
      const evPromise = waitForEvent(
        guest.ws,
        (m) => m.t === 'event' && m.kind === 'gold'
      );
      owner.ws.send(JSON.stringify({ t: 'eventStart', kind: 'gold', minutes: 3 }));
      const evMsg = await evPromise;
      assert.equal(evMsg.kind, 'gold');

      // Switching a player to Don't Splash server updates directory counts accurately
      const pongPromise = waitForEvent(splashGuest.ws, (m) => m.t === 'pong');
      splashGuest.ws.send(JSON.stringify({ t: 'ping', c: 123 }));
      const pongMsg = await pongPromise;
      assert.ok(Array.isArray(pongMsg.rooms));

      const dir = ctrl.getDirectory();
      const squad = dir.find((d) => d.mode === 'be-the-monster' && d.roomCode === 'SQUAD1');
      const splash = dir.find((d) => d.mode === 'dont-splash' && d.roomCode === 'PUBLIC');
      assert.equal(squad?.players, 2);
      assert.equal(splash?.players, 1);
    } finally {
      guest.ws.close();
      owner.ws.close();
      splashGuest.ws.close();
      ctrl.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
