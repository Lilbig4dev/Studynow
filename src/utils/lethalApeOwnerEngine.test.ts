import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isLethalApeGame,
  buildPhotonV18SetPropertiesPacket,
  buildPhotonV18RefreshRpcPacket,
  buildPhotonSetPropertiesPacket,
  buildPhotonChangeColourRpcPacket,
  injectLethalApeOwnerPanel,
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
    it('generates valid GpBinaryV18 Op 252 (SetProperties) packet with PlayerName, Colour JSON, ActorNr, and Broadcast=true', () => {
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
      assert.ok(ascii.includes('"r":0,"g":0.9,"b":1,"a":1'));

      // Trailing ActorNr = 6 (0xFE 0x0B 0x06) and Broadcast = true (0xFA 0x1C)
      assert.equal(pkt[pkt.length - 5], 0xfe);
      assert.equal(pkt[pkt.length - 4], 0x0b);
      assert.equal(pkt[pkt.length - 3], 6);
      assert.equal(pkt[pkt.length - 2], 0xfa);
      assert.equal(pkt[pkt.length - 1], 0x1c);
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
  });
});
