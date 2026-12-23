import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isLethalApeGame,
  buildPhotonV18SetPropertiesPacket,
  buildPhotonV18LocalPropertiesChangedEvent,
  patchPhotonV18JoinRoomPacket,
  buildPhotonV18RefreshRpcPacket,
  buildPhotonV18SetMasterClientPacket,
  buildPhotonV18InstantiatePacket,
  buildPhotonV18LocalInstantiateEvent,
  buildPhotonSetPropertiesPacket,
  buildPhotonChangeColourRpcPacket,
  injectLethalApeOwnerPanel,
  getLethalApeOwnerInjectScript,
  parsePhotonV18RaiseEventPositions,
  OWNER_DEFAULT_YELLOW_NAME,
  OWNER_DEFAULT_BLUE_NAME,
  OWNER_BRIGHT_BLUE_RGB,
} from './lethalApeOwnerEngine.ts';

describe('lethalApeOwnerEngine', () => {
  describe('isLethalApeGame', () => {
    it('detects Truffled Lethal Ape path', () => {
      assert.equal(isLethalApeGame('truffled', '/games/lethalape/index.html'), true);
      assert.equal(isLethalApeGame('truffled', '/games/other/index.html'), false);
    });

    it('detects Noah Lethal Ape path', () => {
      assert.equal(isLethalApeGame('noah', '/library/447.html'), true);
      assert.equal(isLethalApeGame('noah', '/library/161.html'), false);
    });

    it('detects PlayTab Lethal Ape by path or ID 793', () => {
      assert.equal(isLethalApeGame('playtab', '/play/lethal-ape?bp=1'), true);
      assert.equal(isLethalApeGame('playtab-play', '/bigpicture.html?id=793&lang=en'), true);
      assert.equal(isLethalApeGame('playtab-play', '/793-fix.html'), true);
      assert.equal(isLethalApeGame('playtab-play', '/bigpicture.html?id=123&lang=en'), false);
    });

    it('detects Lethal Ape by HTML contents', () => {
      const htmlTruffled = '<html><body><script src="Build/lethal.loader.js"></script></body></html>';
      assert.equal(isLethalApeGame('any', '', htmlTruffled), true);

      const htmlStella = '<html><body><div>companyName: "StellaDev", productName: "LETHAL APE"</div></body></html>';
      assert.equal(isLethalApeGame('any', '', htmlStella), true);
    });
  });

  describe('buildPhotonV18SetPropertiesPacket', () => {
    it('generates valid GpBinaryV18 Op 252 (SetProperties) packet with PlayerName, HDR Colour JSON (0..20), ActorNr, and Broadcast=true', () => {
      const pkt = buildPhotonV18SetPropertiesPacket(6, OWNER_DEFAULT_YELLOW_NAME, OWNER_BRIGHT_BLUE_RGB);
      assert.ok(pkt instanceof Uint8Array);
      assert.equal(pkt[0], 0xf3); // Magic
      assert.equal(pkt[1], 0x02); // OpRequest
      assert.equal(pkt[2], 0xfc); // Op 252 SetProperties
      assert.equal(pkt[3], 0x03); // 3 params
      assert.equal(pkt[4], 0xfb); // Param 251 Properties
      assert.equal(pkt[5], 0x15); // Type Hashtable (0x15)
      assert.equal(pkt[6], 0x02); // 2 entries

      const ascii = Buffer.from(pkt).toString('utf8');
      assert.ok(ascii.includes(OWNER_DEFAULT_YELLOW_NAME));
      assert.ok(ascii.includes('Colour'));
      assert.ok(ascii.includes('"r":0,"g":16,"b":20,"a":1'));

      // Trailing ActorNr = 6 (0xFE 0x0B 0x06) and Broadcast = true (0xFA 0x1C)
      assert.equal(pkt[pkt.length - 5], 0xfe);
      assert.equal(pkt[pkt.length - 4], 0x0b);
      assert.equal(pkt[pkt.length - 3], 6);
      assert.equal(pkt[pkt.length - 2], 0xfa);
      assert.equal(pkt[pkt.length - 1], 0x1c);
    });

    it('builds local Event 253 (PropertiesChanged) packet and patches Op 226 JoinRoom packet in-flight', () => {
      const ev = buildPhotonV18LocalPropertiesChangedEvent(21, OWNER_DEFAULT_BLUE_NAME, { r: 20, g: 20, b: 20 });
      assert.equal(ev[0], 0xf3);
      assert.equal(ev[1], 0x04);
      assert.equal(ev[2], 0xfd);
      const evAscii = Buffer.from(ev).toString('utf8');
      assert.ok(evAscii.includes(OWNER_DEFAULT_BLUE_NAME));
      assert.ok(evAscii.includes('"r":20,"g":20,"b":20,"a":1'));

      // Real Op 226 layout: Colour + Cosmetics + 0x03 0xFF Primate7301 + Broadcast
      const rawJoin = Uint8Array.from(
        Buffer.from(
          'f302e203ff07053633383935f915030706436f6c6f757207097b2272223a307d0709436f736d65746963731407070003ff070b5072696d61746537333031fa1c',
          'hex'
        )
      );
      const patchedJoin = patchPhotonV18JoinRoomPacket(rawJoin, OWNER_DEFAULT_YELLOW_NAME, OWNER_BRIGHT_BLUE_RGB);
      const joinAscii = Buffer.from(patchedJoin).toString('utf8');
      assert.ok(!joinAscii.includes('Primate7301'));
      assert.ok(joinAscii.includes(OWNER_DEFAULT_YELLOW_NAME));
      assert.ok(joinAscii.includes('"r":0,"g":16,"b":20,"a":1'));
      assert.ok(joinAscii.includes('Cosmetics'));
      assert.equal(patchedJoin[patchedJoin.length - 2], 0xfa);
      assert.equal(patchedJoin[patchedJoin.length - 1], 0x1c);
    });
  });

  describe('buildPhotonV18RefreshRpcPacket', () => {
    it('generates valid GpBinaryV18 Op 253 (RaiseEvent 200) calling RPCRefreshPlayerValues with ReceiverGroup=All', () => {
      const pkt = buildPhotonV18RefreshRpcPacket(6001);
      assert.ok(pkt instanceof Uint8Array);
      assert.equal(pkt[0], 0xf3); // Magic
      assert.equal(pkt[1], 0x02); // OpRequest
      assert.equal(pkt[2], 0xfd); // Op 253 RaiseEvent
      assert.equal(pkt[3], 0x03); // 3 params
      assert.equal(pkt[4], 0xf6); // ReceiverGroup
      assert.equal(pkt[5], 0x03); // Byte
      assert.equal(pkt[6], 0x01); // All (1)
      assert.equal(pkt[7], 0xf4); // EventCode
      assert.equal(pkt[8], 0x03); // Byte
      assert.equal(pkt[9], 0xc8); // 200 (PUN RPC)
      assert.equal(pkt[10], 0xf5); // Data
      assert.equal(pkt[11], 0x15); // Hashtable
      assert.equal(pkt[12], 0x02); // 2 entries
      assert.equal(pkt[13], 0x22); // ByteZero key 0 (viewId)
      assert.equal(pkt[14], 0x09); // CompressedInt
      assert.equal(pkt[15], 0xe2); // 6001 * 2 = 12002 -> LEB128 0xe2 0x5d
      assert.equal(pkt[16], 0x5d);

      const ascii = Buffer.from(pkt).toString('utf8');
      assert.ok(ascii.includes('RPCRefreshPlayerValues'));
    });

    it('generates valid GpBinaryV18 Op 252 (SetProperties) setting Room MasterClientId (0xF8) with Broadcast=true', () => {
      const pkt = buildPhotonV18SetMasterClientPacket(7);
      assert.deepEqual(
        Array.from(pkt),
        [0xf3, 0x02, 0xfc, 0x02, 0xfb, 0x15, 0x01, 0x03, 0xf8, 0x0b, 7, 0xfa, 0x1c]
      );
    });
  });

  describe('legacy V16 packet helpers', () => {
    it('generates valid GPBinary Op 252 and Op 253 packets', () => {
      const pkt = buildPhotonSetPropertiesPacket(1, {
        255: OWNER_DEFAULT_YELLOW_NAME,
        Colour_R: 0.0,
        Colour_G: 0.9,
        Colour_B: 1.0,
      });
      assert.equal(pkt[0], 0xf3);
      assert.equal(pkt[1], 0xfc);

      const rpc = buildPhotonChangeColourRpcPacket(0.0, 0.9, 1.0, 42);
      assert.equal(rpc[0], 0xf3);
      assert.equal(rpc[1], 0xfd);
      assert.ok(Buffer.from(rpc).toString('latin1').includes('ChangeColour'));
    });
  });

  describe('injectLethalApeOwnerPanel', () => {
    it('injects owner panel styling and scripts into standalone Lethal Ape HTML', () => {
      const html = '<!DOCTYPE html><html><head><title>Lethal Ape</title></head><body><canvas id="unity-canvas"></canvas></body></html>';
      const injected = injectLethalApeOwnerPanel(html, false);

      assert.ok(injected.includes('data-lethal-ape-owner="1"'));
      assert.ok(injected.includes('👑 OWNER PANEL'));
      assert.ok(injected.includes(OWNER_DEFAULT_YELLOW_NAME));
      assert.ok(injected.includes(OWNER_DEFAULT_BLUE_NAME));
      assert.ok(injected.includes('RPCRefreshPlayerValues'));
      assert.ok(injected.includes('buildSetPropertiesPacket'));

      const doubleInjected = injectLethalApeOwnerPanel(injected, false);
      const matches = doubleInjected.match(/data-lethal-ape-owner="1"/g);
      assert.equal(matches?.length, 2);
    });

    it('injects PlayTab inner-frame bridge into PlayTab bigpicture wrapper without duplicating outer UI', () => {
      const bigPicture = '<!DOCTYPE html><html><head><title>Lethal Ape</title></head><body><script>function ptCleanAds(html){return String(html).replace(/x/,"");}</script></body></html>';
      const wrapped = injectLethalApeOwnerPanel(bigPicture, true);

      assert.ok(wrapped.includes('data-lethal-ape-playtab-bridge="1"'));
      assert.ok(wrapped.includes('window.__injectLethalApe'));
      assert.ok(!wrapped.includes('id="__lao_root"'));
      const bridgeStart = wrapped.indexOf('<script data-lethal-ape-playtab-bridge="1">');
      const firstClose = wrapped.indexOf('</script>', bridgeStart);
      assert.ok(firstClose > bridgeStart);
      assert.ok(wrapped.slice(bridgeStart, firstClose).includes('__injectLethalApe'));
    });

    it('excludes Photon Voice socket, ports guy.cs GUI with HDR 0..20, Spawn Mods (Event 202 Vector3/Quaternion), Camera POVS, Sounds, and parses cleanly', () => {
      const inst = buildPhotonV18InstantiatePacket('ApeRagdoll', 6020, 12345, { x: -5.4, y: -3.5, z: 2.6 });
      assert.equal(inst[0], 0xf3);
      assert.equal(inst[1], 0x02);
      assert.equal(inst[2], 0xfd);
      assert.ok(Buffer.from(inst).includes(Buffer.from([0x03, 0x01, 0xd6, 0x0c])));
      assert.ok(Buffer.from(inst).includes(Buffer.from([0x03, 0x02, 0xd1, 0x10])));
      assert.ok(Buffer.from(inst).includes(Buffer.from([0x03, 0x06, 0x09])));
      assert.ok(Buffer.from(inst).includes(Buffer.from([0x03, 0x07])));
      assert.ok(Buffer.from(inst).toString('utf8').includes('ApeRagdoll'));

      const localEv = buildPhotonV18LocalInstantiateEvent(6, 'ApeRagdoll', 6025, 12345, { x: -5.4, y: -3.5, z: 2.6 });
      assert.equal(localEv[0], 0xf3);
      assert.equal(localEv[1], 0x04);
      assert.equal(localEv[2], 0xca);
      assert.equal(localEv[localEv.length - 3], 0xfe);
      assert.equal(localEv[localEv.length - 2], 0x0b);
      assert.equal(localEv[localEv.length - 1], 6);

      const script = getLethalApeOwnerInjectScript();
      assert.ok(script.includes('c19bea13-eecb-4c2f-b1e8-989d06cf11ee'));
      assert.ok(script.includes('urlLower.indexOf("/game") !== -1'));
      assert.ok(!script.includes('//game'));
      assert.ok(!script.includes('Primated+'));
      assert.ok(!script.includes('dispatchSyntheticLocalEvent'));
      assert.ok(script.includes('playerSpawned'));
      assert.ok(script.includes('navigator.mediaDevices.getUserMedia'));
      assert.ok(script.includes('exitPointerLock'));
      assert.ok(script.includes('Name Mods'));
      assert.ok(script.includes('Color Mods'));
      assert.ok(script.includes('Spawn Mods'));
      assert.ok(script.includes('At Player'));
      assert.ok(script.includes('In Front (+1y)'));
      assert.ok(script.includes('Above (+2.5y)'));
      assert.ok(script.includes('Camera POVS'));
      assert.ok(script.includes('Third-Person Follow POV'));
      assert.ok(script.includes('Disable VoiceClip'));
      assert.ok(script.includes('Vine Boom'));
      assert.ok(script.includes('Bruh'));
      assert.ok(script.includes('Reverb Fart'));
      assert.ok(script.includes('lao_soundboard_db'));
      assert.ok(script.includes('addCustomClipData'));
      assert.ok(script.includes('createPitchShifterNode'));
      assert.ok(script.includes('chipmunk'));
      assert.ok(script.includes('monster'));
      assert.ok(script.includes('robot'));
      assert.ok(script.includes('alien'));
      assert.ok(script.includes('radio'));
      assert.ok(script.includes('echo'));
      assert.ok(script.includes('reverb'));
      assert.ok(script.includes('bass'));
      assert.ok(script.includes('monitorVoice'));
      assert.ok(script.includes('monitorSounds'));
      assert.ok(script.includes('audioLevel'));
      assert.ok(script.includes('set-all-names'));
      assert.ok(script.includes('set-all-colors'));
      assert.ok(script.includes('reset-all-names'));
      assert.ok(script.includes('reset-all-colors'));
      assert.ok(script.includes('patchIncomingPropertiesPacket'));
      assert.ok(script.includes('buildSetPropertiesPartialPacket'));
      assert.ok(script.includes('buildLocalRefreshRpcEvent'));
      assert.ok(script.includes('lastAllPlayersServerStatus'));
      assert.ok(script.includes('set-master-client'));
      assert.ok(script.includes('Set Master Client (Me)'));
      assert.ok(script.includes('applyEffectsToAll'));
      assert.ok(script.includes('__lao_page_4'));
      assert.ok(script.includes('Filler'));
      assert.ok(script.includes('Enable RGB Name'));
      assert.ok(script.includes('Enable Name Lag'));
      assert.ok(script.includes('TungySahur'));
      assert.ok(script.includes('max="20"'));
      assert.ok(script.includes('ApeRagdoll'));
      assert.ok(script.includes('activeMediaEl'));
      assert.ok(script.includes('.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm,audio/*'));
      assert.ok(script.includes('playWithMediaElementFallback'));
      assert.ok(!script.includes('spawnAiBot'));
      assert.ok(!script.includes('__lao_page_7'));
      assert.ok(!script.includes('__lao_bot_canvas'));
      assert.ok(!script.includes('AI Bots (Learning)'));
      assert.ok(!script.includes('__lao_qbrain_v1'));

      const jsStart = script.indexOf('<script data-lethal-ape-owner="1">') + '<script data-lethal-ape-owner="1">'.length;
      const jsEnd = script.lastIndexOf('</script>');
      assert.doesNotThrow(() => new Function(script.slice(jsStart, jsEnd)));
    });
  });

  describe('parsePhotonV18RaiseEventPositions', () => {
    function encodeFloatVec3(x: number, y: number, z: number): number[] {
      const buf = new ArrayBuffer(12);
      const dv = new DataView(buf);
      dv.setFloat32(0, x, false);
      dv.setFloat32(4, y, false);
      dv.setFloat32(8, z, false);
      return [0xd6, 0x0c, ...Array.from(new Uint8Array(buf))];
    }

    function encodeCompressedInt(n: number): number[] {
      const out = [0x09];
      let zz = ((n << 1) ^ (n >> 31)) >>> 0;
      while (zz >= 0x80) {
        out.push((zz & 0x7f) | 0x80);
        zz >>>= 7;
      }
      out.push(zz);
      return out;
    }

    it('captures PhotonVR/Player instantiate position (Event 202) and ignores spawned ApeRagdoll Event 202', () => {
      const playerInst = buildPhotonV18InstantiatePacket('PhotonVR/Player', 6001, 54321, { x: 12.5, y: 2.25, z: -8.75 });
      const parsedPlayer = parsePhotonV18RaiseEventPositions(playerInst, 6, 6001, {});
      assert.ok(parsedPlayer);
      assert.equal(parsedPlayer.eventCode, 202);
      assert.equal(parsedPlayer.positions.length, 1);
      assert.equal(parsedPlayer.positions[0].viewId, 6001);
      assert.ok(Math.abs(parsedPlayer.positions[0].x - 12.5) < 0.001);
      assert.ok(Math.abs(parsedPlayer.positions[0].y - 2.25) < 0.001);
      assert.ok(Math.abs(parsedPlayer.positions[0].z - -8.75) < 0.001);

      const ragdollInst = buildPhotonV18InstantiatePacket('ApeRagdoll', 6025, 54321, { x: 12.5, y: 99.0, z: -8.75 });
      const parsedRagdoll = parsePhotonV18RaiseEventPositions(ragdollInst, 6, 6001, { 6025: true });
      assert.ok(parsedRagdoll);
      assert.equal(parsedRagdoll.eventCode, 202);
      assert.equal(parsedRagdoll.positions.length, 0);
    });

    it('extracts local player view batches from PUN2 Event 201 and ignores spawned prefabs & out-of-bounds coords', () => {
      // Build OpRaiseEvent (0xF3 0x02 0xFD), paramCount=2: EventCode=201 (0xC9), Data=Object[](0x17)
      // Data array: [serverTime(0x09 0x20), null(0x08), [viewId=6002, vec3(10, 4, -6)], [viewId=6025 (spawned), vec3(99, 99, 99)], [viewId=6003, vec3(50000, 0, 0)]]
      const pkt = Uint8Array.from([
        0xf3, 0x02, 0xfd, 0x02,
        0xf4, 0x03, 0xc9,
        0xf5, 0x17, 0x05,
        0x09, 0x20,
        0x08,
        0x17, 0x02, ...encodeCompressedInt(6002), ...encodeFloatVec3(10, 4, -6),
        0x17, 0x02, ...encodeCompressedInt(6025), ...encodeFloatVec3(99, 99, 99),
        0x17, 0x02, ...encodeCompressedInt(6003), ...encodeFloatVec3(50000, 0, 0),
      ]);
      const parsed = parsePhotonV18RaiseEventPositions(pkt, 6, 6001, { 6025: true });
      assert.ok(parsed);
      assert.equal(parsed.eventCode, 201);
      assert.equal(parsed.positions.length, 1);
      assert.equal(parsed.positions[0].viewId, 6002);
      assert.ok(Math.abs(parsed.positions[0].x - 10) < 0.001);
      assert.ok(Math.abs(parsed.positions[0].y - 4) < 0.001);
      assert.ok(Math.abs(parsed.positions[0].z - -6) < 0.001);
    });

    it('ignores Event 200 RPC packets even if random bytes look like 0xD6 0x0C', () => {
      const rpc = Uint8Array.from([
        0xf3, 0x02, 0xfd, 0x02,
        0xf4, 0x03, 0xc8, // Event 200 RPC
        0xf5, 0x15, 0x01,
        0x03, 0x04, 0x13, 0x51, 0x10, // Quaternion custom payload containing accidental 0xD6 0x0C inside bytes
        0xd6, 0x0c, 0x7f, 0x7f, 0x00, 0x00, 0x7f, 0x7f, 0x00, 0x00, 0x7f, 0x7f, 0x00, 0x00, 0x00, 0x00,
      ]);
      const parsed = parsePhotonV18RaiseEventPositions(rpc, 6, 6001, {});
      assert.ok(parsed);
      assert.equal(parsed.eventCode, 200);
      assert.equal(parsed.positions.length, 0);
    });
  });
});
