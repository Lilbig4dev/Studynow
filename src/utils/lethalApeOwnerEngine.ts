/**
 * Lethal Ape Owner Panel & Server-Sided Networking Engine.
 *
 * Uses Photon's real GpBinaryV18 (Protocol 1.8) WebSocket framing verified against
 * Lethal Ape's live Photon Cloud GameServer (wss://*.exitgames.com/game/):
 * - Op 252 (0xFC SetProperties): ActorProperty 255 (PlayerName) & "Colour" JSON
 *   with Broadcast = true (0xFA 0x1C).
 * - Op 253 (0xFD RaiseEvent): PUN Event 200 (0xC8) calling RPCRefreshPlayerValues
 *   on the local player's PhotonVR/Player PhotonView with ReceiverGroup = All (0xF6 0x03 0x01).
 * - Captures real ActorNr & PhotonVR/Player ViewID from the live Photon stream.
 * - Rewrites/overrides outgoing default "PrimateXXXX" SetProperties packets in-flight.
 * - Dispatches local Event 253 (PropertiesChanged) so the local client rig & mirror sync immediately.
 */

export const OWNER_DEFAULT_YELLOW_NAME = '<color=yellow>[OWNER] LILBIG4DEV</color>';
export const OWNER_DEFAULT_BLUE_NAME = '<color=#00e5ff>LILBIG4DEV</color>';
export const OWNER_BRIGHT_BLUE_RGB = { r: 0.0, g: 0.9, b: 1.0 };

export function isLethalApeGame(
  source: string,
  cleanPath = '',
  html = ''
): boolean {
  if (source === 'truffled' && /lethalape/i.test(cleanPath)) {
    return true;
  }
  if (source === 'noah' && /\/library\/447\.html/i.test(cleanPath)) {
    return true;
  }
  if (
    (source === 'playtab' || source === 'playtab-play') &&
    (/lethal-ape/i.test(cleanPath) ||
      /[?&]id=793\b/i.test(cleanPath) ||
      /793-fix\.html/i.test(cleanPath))
  ) {
    return true;
  }
  if (html) {
    if (
      /lethal\.loader\.js/i.test(html) ||
      (/StellaDev/i.test(html) && /LETHAL\s*APE/i.test(html)) ||
      /Build\/lethal\.(?:framework|data|wasm)/i.test(html) ||
      (/bigpicture/i.test(html) && /id=793\b/i.test(html))
    ) {
      return true;
    }
  }
  return false;
}

function writeVarUInt(v: number, out: number[]): void {
  let val = v >>> 0;
  while (val >= 0x80) {
    out.push((val & 0x7f) | 0x80);
    val >>>= 7;
  }
  out.push(val);
}

function writeCompressedInt(n: number, out: number[]): void {
  const zz = ((n << 1) ^ (n >> 31)) >>> 0;
  writeVarUInt(zz, out);
}

function writeCompressedString(str: string, out: number[]): void {
  const bytes = Buffer.from(str, 'utf8');
  out.push(0x07); // GpBinaryV18 CompressedString
  writeVarUInt(bytes.length, out);
  for (let i = 0; i < bytes.length; i++) {
    out.push(bytes[i]);
  }
}

function writeIntParam(val: number, out: number[]): void {
  if (val >= 0 && val <= 255) {
    out.push(0x0b, val & 0xff); // Int1
  } else {
    out.push(0x09); // CompressedInt
    writeCompressedInt(val, out);
  }
}

/**
 * Builds a Photon GpBinaryV18 packet for OpSetPropertiesOfActor (Op 252 = 0xFC).
 * Sets ActorProperty 255 (NickName) and custom property "Colour" (JsonUtility Color string)
 * with Broadcast = true (Param 250 = 0x1C).
 */
export function buildPhotonV18SetPropertiesPacket(
  actorNr: number,
  name: string,
  color: { r: number; g: number; b: number }
): Uint8Array {
  const out: number[] = [0xf3, 0x02, 0xfc, 0x03];

  // Param 251 (0xFB): Hashtable (0x15), 2 entries
  out.push(0xfb, 0x15, 0x02);

  // Entry 1: byte key 255 (PlayerName) -> CompressedString name
  out.push(0x03, 0xff);
  writeCompressedString(name, out);

  // Entry 2: CompressedString "Colour" -> JsonUtility Color string
  writeCompressedString('Colour', out);
  writeCompressedString(
    JSON.stringify({
      r: Number(color.r.toFixed(3)),
      g: Number(color.g.toFixed(3)),
      b: Number(color.b.toFixed(3)),
      a: 1.0,
    }),
    out
  );

  // Param 254 (0xFE): TargetActorNr
  out.push(0xfe);
  writeIntParam(actorNr, out);

  // Param 250 (0xFA): Broadcast = true (0x1C)
  out.push(0xfa, 0x1c);

  return new Uint8Array(out);
}

/**
 * Builds a Photon GpBinaryV18 packet for OpRaiseEvent (Op 253 = 0xFD),
 * EventCode 200 (0xC8 = PUN RPC) calling RPCRefreshPlayerValues on viewId
 * with ReceiverGroup = All (Param 246 = 1).
 */
export function buildPhotonV18RefreshRpcPacket(viewId: number): Uint8Array {
  const out: number[] = [0xf3, 0x02, 0xfd, 0x03];

  // Param 246 (0xF6): ReceiverGroup = All (1)
  out.push(0xf6, 0x03, 0x01);

  // Param 244 (0xF4): EventCode = 200 (0xC8 = PUN RPC)
  out.push(0xf4, 0x03, 0xc8);

  // Param 245 (0xF5): RPC Data Hashtable (0x15), 2 entries
  out.push(0xf5, 0x15, 0x02);

  // Key 0 (0x22 ByteZero) -> PhotonView.ViewID (0x09 CompressedInt)
  out.push(0x22, 0x09);
  writeCompressedInt(viewId, out);

  // Key 3 (methodName string) -> "RPCRefreshPlayerValues"
  out.push(0x03, 0x03);
  writeCompressedString('RPCRefreshPlayerValues', out);

  return new Uint8Array(out);
}

/**
 * Legacy GPBinary V16 helper preserved for backwards compatibility in tests.
 */
export function buildPhotonSetPropertiesPacket(
  actorNr: number,
  properties: Record<string | number, string | number>
): Uint8Array {
  const parts: Buffer[] = [];
  parts.push(Buffer.from([0xf3, 0xfc, 0x00, 0x02]));

  const actorBuf = Buffer.alloc(6);
  actorBuf[0] = 0xfe;
  actorBuf[1] = 0x69;
  actorBuf.writeInt32BE(actorNr || 0, 2);
  parts.push(actorBuf);

  const propKeys = Object.keys(properties);
  const hdrBuf = Buffer.alloc(4);
  hdrBuf[0] = 0xfb;
  hdrBuf[1] = 0x68;
  hdrBuf.writeUInt16BE(propKeys.length, 2);
  parts.push(hdrBuf);

  for (const rawKey of propKeys) {
    const val = properties[rawKey];
    const isByteKey = !isNaN(Number(rawKey)) && Number(rawKey) >= 0 && Number(rawKey) <= 255;

    if (isByteKey) {
      parts.push(Buffer.from([0x62, Number(rawKey)]));
    } else {
      const kBuf = Buffer.from(String(rawKey), 'utf8');
      const kHdr = Buffer.alloc(3);
      kHdr[0] = 0x73;
      kHdr.writeUInt16BE(kBuf.length, 1);
      parts.push(kHdr, kBuf);
    }

    if (typeof val === 'number') {
      const fBuf = Buffer.alloc(5);
      fBuf[0] = 0x66;
      fBuf.writeFloatBE(val, 1);
      parts.push(fBuf);
    } else {
      const vBuf = Buffer.from(String(val), 'utf8');
      const vHdr = Buffer.alloc(3);
      vHdr[0] = 0x73;
      vHdr.writeUInt16BE(vBuf.length, 1);
      parts.push(vHdr, vBuf);
    }
  }

  return new Uint8Array(Buffer.concat(parts));
}

export function buildPhotonChangeColourRpcPacket(
  r: number,
  g: number,
  b: number,
  viewId = 0
): Uint8Array {
  const parts: Buffer[] = [];
  parts.push(Buffer.from([0xf3, 0xfd, 0x00, 0x03]));
  parts.push(Buffer.from([0xf4, 0x62, 0xc8]));
  parts.push(Buffer.from([0xf5, 0x68, 0x00, 0x03]));

  const mName = Buffer.from('ChangeColour', 'utf8');
  const mHdr = Buffer.alloc(5);
  mHdr[0] = 0x62;
  mHdr[1] = 0x03;
  mHdr[2] = 0x73;
  mHdr.writeUInt16BE(mName.length, 3);
  parts.push(mHdr, mName);

  parts.push(Buffer.from([0x62, 0x04, 0x7a, 0x00, 0x03]));
  for (const floatVal of [r, g, b]) {
    const fBuf = Buffer.alloc(5);
    fBuf[0] = 0x66;
    fBuf.writeFloatBE(floatVal, 1);
    parts.push(fBuf);
  }

  const vBuf = Buffer.alloc(7);
  vBuf[0] = 0x62;
  vBuf[1] = 0x05;
  vBuf[2] = 0x69;
  vBuf.writeInt32BE(viewId || 0, 3);
  parts.push(vBuf);

  parts.push(Buffer.from([0xf7, 0x62, 0x02]));

  return new Uint8Array(Buffer.concat(parts));
}

/**
 * Self-contained style + script snippet injected into Lethal Ape's runtime page.
 * Creates the floating Owner badge & control panel dynamically in JS so it works
 * cleanly whether injected into <head> or <body> (including PlayTab's swPut/srcdoc inner frame).
 */
export function getLethalApeOwnerInjectScript(): string {
  return `<style data-lethal-ape-owner="1">
#__lao_root {
  position: fixed;
  z-index: 2147483646;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: #fff;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  pointer-events: none;
}
#__lao_badge {
  position: fixed;
  top: max(10px, env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  height: 34px;
  padding: 0 13px;
  border-radius: 9999px;
  background: linear-gradient(135deg, rgba(20, 16, 2, 0.92), rgba(30, 24, 4, 0.96));
  border: 1.5px solid #fbbf24;
  box-shadow: 0 4px 16px rgba(251, 191, 36, 0.35), 0 2px 6px rgba(0, 0, 0, 0.8);
  color: #fbbf24;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.04em;
  display: flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  pointer-events: auto;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  z-index: 2147483646;
}
#__lao_badge:hover {
  transform: translateX(-50%) translateY(-1px) scale(1.03);
  box-shadow: 0 6px 22px rgba(251, 191, 36, 0.5), 0 2px 8px rgba(0, 0, 0, 0.9);
}
#__lao_badge:active {
  transform: translateX(-50%) scale(0.97);
}
#__lao_dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: #22c55e;
  box-shadow: 0 0 8px #22c55e;
  display: inline-block;
  animation: __lao_pulse 2s infinite ease-in-out;
}
@keyframes __lao_pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.5; transform: scale(0.85); }
}
#__lao_modal {
  position: fixed;
  top: max(52px, calc(env(safe-area-inset-top) + 42px));
  left: 50%;
  transform: translateX(-50%);
  width: min(390px, calc(100vw - 24px));
  max-height: calc(100vh - 70px);
  overflow-y: auto;
  border-radius: 16px;
  background: rgba(10, 14, 23, 0.95);
  border: 1.5px solid rgba(251, 191, 36, 0.5);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.88), 0 0 30px rgba(251, 191, 36, 0.22);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  padding: 14px;
  display: none;
  flex-direction: column;
  gap: 11px;
  pointer-events: auto;
  z-index: 2147483647;
}
#__lao_header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  padding-bottom: 8px;
}
#__lao_title {
  font-size: 14px;
  font-weight: 800;
  color: #fbbf24;
  display: flex;
  align-items: center;
  gap: 6px;
  text-shadow: 0 0 12px rgba(251, 191, 36, 0.4);
}
#__lao_close {
  width: 28px;
  height: 28px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s;
}
#__lao_close:hover { background: rgba(239, 68, 68, 0.85); }
#__lao_status {
  background: rgba(0, 0, 0, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  padding: 8px 10px;
  font-size: 11px;
  line-height: 1.5;
  color: #94a3b8;
}
#__lao_status span { font-weight: 700; color: #f8fafc; }
.lao-sect-title {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #e2e8f0;
  margin-bottom: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.lao-btn-group {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.lao-btn {
  padding: 9px 10px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 700;
  border: 1.5px solid transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: transform 0.12s, box-shadow 0.12s, filter 0.12s;
}
.lao-btn:hover { transform: translateY(-1px); filter: brightness(1.1); }
.lao-btn:active { transform: scale(0.97); }
.lao-btn-yellow {
  background: rgba(234, 179, 8, 0.18);
  border-color: #eab308;
  color: #fde047;
  box-shadow: 0 0 12px rgba(234, 179, 8, 0.25);
}
.lao-btn-blue {
  background: rgba(14, 165, 233, 0.18);
  border-color: #00e5ff;
  color: #38bdf8;
  box-shadow: 0 0 12px rgba(0, 229, 255, 0.25);
}
.lao-btn-rainbow {
  background: linear-gradient(135deg, rgba(239, 68, 68, 0.25), rgba(234, 179, 8, 0.25), rgba(34, 197, 94, 0.25), rgba(59, 130, 246, 0.25), rgba(168, 85, 247, 0.25));
  border-color: #a855f7;
  color: #f8fafc;
  box-shadow: 0 0 14px rgba(168, 85, 247, 0.35);
  animation: __lao_rainbow_border 4s linear infinite;
}
@keyframes __lao_rainbow_border {
  0% { border-color: #ef4444; }
  25% { border-color: #eab308; }
  50% { border-color: #22c55e; }
  75% { border-color: #3b82f6; }
  100% { border-color: #ef4444; }
}
.lao-btn-strobe {
  background: rgba(255, 255, 255, 0.16);
  border-color: #ffffff;
  color: #ffffff;
  box-shadow: 0 0 16px rgba(255, 255, 255, 0.4);
}
.lao-custom-row { display: flex; gap: 6px; margin-top: 6px; }
.lao-input {
  flex: 1;
  background: rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 8px;
  padding: 7px 10px;
  color: #fff;
  font-size: 12px;
  outline: none;
}
.lao-input:focus { border-color: #fbbf24; box-shadow: 0 0 8px rgba(251, 191, 36, 0.3); }
.lao-slider-row { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; }
.lao-slider-row input[type="range"] { flex: 1; accent-color: #fbbf24; }
#__lao_swatch {
  height: 22px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.5);
  transition: background 0.1s;
}
#__lao_toast {
  padding: 6px 10px;
  border-radius: 6px;
  background: rgba(34, 197, 94, 0.18);
  border: 1px solid #22c55e;
  color: #86efac;
  font-size: 11px;
  font-weight: 700;
  display: none;
}
</style>
<script data-lethal-ape-owner="1">(function(){
  if (window.__laoInitialized) return;
  window.__laoInitialized = true;

  var STATE = {
    name: "<color=yellow>[OWNER] LILBIG4DEV</color>",
    colorMode: "rainbow",
    color: { r: 0.0, g: 0.9, b: 1.0 },
    rainbowHue: 0,
    strobeIdx: 0,
    activeSockets: [],
    gameSockets: [],
    socketHandlers: typeof WeakMap !== "undefined" ? new WeakMap() : null,
    unityInstance: null,
    actorNr: 0,
    viewId: 0,
    isFullscreen: false,
    loopInterval: null
  };

  var STROBE_PALETTE = [
    { r: 1.0, g: 1.0, b: 1.0 },
    { r: 0.0, g: 0.95, b: 1.0 },
    { r: 1.0, g: 0.0, b: 0.95 },
    { r: 1.0, g: 0.95, b: 0.0 },
    { r: 0.0, g: 1.0, b: 0.25 },
    { r: 0.15, g: 0.35, b: 1.0 }
  ];

  function hsvToRgb(h, s, v) {
    var c = v * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = v - c;
    var r = 0, g = 0, b = 0;
    if (h >= 0 && h < 60) { r = c; g = x; b = 0; }
    else if (h >= 60 && h < 120) { r = x; g = c; b = 0; }
    else if (h >= 120 && h < 180) { r = 0; g = c; b = x; }
    else if (h >= 180 && h < 240) { r = 0; g = x; b = c; }
    else if (h >= 240 && h < 300) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }
    return { r: r + m, g: g + m, b: b + m };
  }

  function showToast(msg) {
    var t = document.getElementById("__lao_toast");
    if (!t) return;
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(t.__timer);
    t.__timer = setTimeout(function() { t.style.display = "none"; }, 2500);
  }

  function preseedStorage(name, color) {
    var colourJson = JSON.stringify({
      r: Number(color.r.toFixed(3)),
      g: Number(color.g.toFixed(3)),
      b: Number(color.b.toFixed(3)),
      a: 1.0
    });
    var keys = ["Username", "username", "playerName", "PlayerName", "PhotonVR_PlayerName", "Name", "Photon.NickName", "nickname"];
    keys.forEach(function(k) {
      try { localStorage.setItem(k, name); } catch(e) {}
    });
    try {
      localStorage.setItem("Colour", colourJson);
      localStorage.setItem("Colour_R", String(color.r));
      localStorage.setItem("Colour_G", String(color.g));
      localStorage.setItem("Colour_B", String(color.b));
    } catch(e) {}
  }
  preseedStorage(STATE.name, STATE.color);

  // GpBinaryV18 Binary Helpers
  function writeVarUInt(v, out) {
    v = v >>> 0;
    while (v >= 0x80) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(v);
  }
  function writeCompressedInt(n, out) {
    var zz = ((n << 1) ^ (n >> 31)) >>> 0;
    writeVarUInt(zz, out);
  }
  function writeCompressedString(str, out) {
    var bytes = new TextEncoder().encode(String(str));
    out.push(0x07);
    writeVarUInt(bytes.length, out);
    for (var i = 0; i < bytes.length; i++) out.push(bytes[i]);
  }
  function writeIntParam(val, out) {
    if (val >= 0 && val <= 255) {
      out.push(0x0b, val & 0xff);
    } else {
      out.push(0x09);
      writeCompressedInt(val, out);
    }
  }
  function readVarUInt(u8, pos) {
    var val = 0, shift = 0;
    while (pos < u8.length) {
      var b = u8[pos++];
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    return [val >>> 0, pos];
  }
  function readIntAt(u8, pos) {
    if (pos >= u8.length) return 0;
    var t = u8[pos];
    if (t === 0x0b && pos + 1 < u8.length) return u8[pos + 1];
    if (t === 0x0d && pos + 2 < u8.length) return u8[pos + 1] | (u8[pos + 2] << 8);
    if (t === 0x09 && pos + 1 < u8.length) {
      var zz = readVarUInt(u8, pos + 1)[0];
      return (zz >>> 1) ^ -(zz & 1);
    }
    return 0;
  }

  function buildSetPropertiesPacket(actorNr, name, color) {
    var out = [0xf3, 0x02, 0xfc, 0x03, 0xfb, 0x15, 0x02, 0x03, 0xff];
    writeCompressedString(name, out);
    writeCompressedString("Colour", out);
    writeCompressedString(JSON.stringify({
      r: Number(color.r.toFixed(3)),
      g: Number(color.g.toFixed(3)),
      b: Number(color.b.toFixed(3)),
      a: 1.0
    }), out);
    out.push(0xfe);
    writeIntParam(actorNr, out);
    out.push(0xfa, 0x1c);
    return new Uint8Array(out);
  }

  function buildRefreshRpcPacket(viewId) {
    var out = [0xf3, 0x02, 0xfd, 0x03, 0xf6, 0x03, 0x01, 0xf4, 0x03, 0xc8, 0xf5, 0x15, 0x02, 0x22, 0x09];
    writeCompressedInt(viewId, out);
    out.push(0x03, 0x03);
    writeCompressedString("RPCRefreshPlayerValues", out);
    return new Uint8Array(out);
  }

  // Synthetic incoming Event 253 (PropertiesChanged) so our local Unity client updates its own player rig too
  function buildLocalPropsEventPacket(actorNr, name, color) {
    var out = [0xf3, 0x04, 0xfd, 0x03, 0xfb, 0x15, 0x02, 0x03, 0xff];
    writeCompressedString(name, out);
    writeCompressedString("Colour", out);
    writeCompressedString(JSON.stringify({
      r: Number(color.r.toFixed(3)),
      g: Number(color.g.toFixed(3)),
      b: Number(color.b.toFixed(3)),
      a: 1.0
    }), out);
    out.push(0xfd); // Param 253: TargetActorNr
    writeIntParam(actorNr, out);
    out.push(0xfe); // Param 254: Sender ActorNr
    writeIntParam(actorNr, out);
    return new Uint8Array(out);
  }

  function dispatchSyntheticLocalEvent(ws, u8) {
    try {
      if (!ws) return;
      var evt = new MessageEvent("message", { data: u8.buffer.slice(0) });
      if (typeof ws.onmessage === "function") {
        ws.onmessage(evt);
      }
      ws.dispatchEvent(evt);
    } catch(e) {}
  }

  function broadcastNetwork(name, color, sendRpc) {
    var targetSockets = STATE.gameSockets.length > 0 ? STATE.gameSockets : STATE.activeSockets;
    if (!targetSockets || targetSockets.length === 0 || !STATE.actorNr) {
      notifyParent(name, color);
      return;
    }

    var vid = STATE.viewId || (STATE.actorNr * 1000 + 1);
    var setPropPkt = buildSetPropertiesPacket(STATE.actorNr, name, color);
    var rpcPkt = sendRpc !== false ? buildRefreshRpcPacket(vid) : null;
    var localEvPkt = buildLocalPropsEventPacket(STATE.actorNr, name, color);

    targetSockets.forEach(function(ws) {
      try {
        if (ws && ws.readyState === 1) {
          var sender = ws.__laoOrigSend || ws.send;
          sender.call(ws, setPropPkt);
          if (rpcPkt) sender.call(ws, rpcPkt);
          dispatchSyntheticLocalEvent(ws, localEvPkt);
        }
      } catch(e) {}
    });

    notifyParent(name, color);
  }

  function notifyParent(name, color) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "studymath:lethal-ape-state",
          name: name,
          color: color,
          colorMode: STATE.colorMode,
          actorNr: STATE.actorNr,
          viewId: STATE.viewId,
          connected: STATE.gameSockets.length > 0
        }, "*");
      }
    } catch(e) {}
  }

  // Hook WebSocket before Unity initializes
  var OrigWebSocket = window.WebSocket;
  window.WebSocket = function(url, protocols) {
    var ws = protocols !== undefined ? new OrigWebSocket(url, protocols) : new OrigWebSocket(url);
    var urlStr = String(url || "");
    var isGame = /\/game\/?/i.test(urlStr);
    STATE.activeSockets.push(ws);
    if (isGame) STATE.gameSockets.push(ws);
    updateStatusUI();

    var origSend = ws.send;
    ws.__laoOrigSend = origSend;

    ws.send = function(data) {
      try {
        if (isGame && (data instanceof ArrayBuffer || data instanceof Uint8Array || ArrayBuffer.isView(data))) {
          var u8 = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength);
          if (u8.length > 4 && u8[0] === 0xf3 && u8[1] === 0x02) {
            // Op 252 (0xFC = SetProperties): capture ActorNr & override default Primate name
            if (u8[2] === 0xfc) {
              for (var i = 4; i < u8.length - 1; i++) {
                if (u8[i] === 0xfe && (u8[i + 1] === 0x0b || u8[i + 1] === 0x0d || u8[i + 1] === 0x09)) {
                  var nr = readIntAt(u8, i + 1);
                  if (nr > 0) {
                    STATE.actorNr = nr;
                    if (!STATE.viewId) STATE.viewId = nr * 1000 + 1;
                    updateStatusUI();
                  }
                }
              }
              // Check if game is sending default "Primate" name or non-owner props -> replace with Owner props!
              var txt = new TextDecoder("latin1").decode(u8);
              if (STATE.actorNr > 0 && (/Primate\d+/i.test(txt) || (txt.indexOf("LILBIG4DEV") === -1 && txt.indexOf("Colour") !== -1))) {
                var patched = buildSetPropertiesPacket(STATE.actorNr, STATE.name, STATE.color);
                var ret = origSend.call(this, patched);
                if (STATE.viewId) {
                  try { origSend.call(this, buildRefreshRpcPacket(STATE.viewId)); } catch(e) {}
                }
                dispatchSyntheticLocalEvent(ws, buildLocalPropsEventPacket(STATE.actorNr, STATE.name, STATE.color));
                return ret;
              }
            }
            // Op 253 (0xFD = RaiseEvent): capture exact PhotonVR/Player ViewID on Instantiate (Event 202 = 0xCA)
            if (u8[2] === 0xfd) {
              var s = new TextDecoder("latin1").decode(u8);
              if (s.indexOf("PhotonVR/Player") !== -1) {
                for (var j = 4; j < u8.length - 3; j++) {
                  if (u8[j] === 0x03 && u8[j + 1] === 0x07 && (u8[j + 2] === 0x09 || u8[j + 2] === 0x0d || u8[j + 2] === 0x0b)) {
                    var vid = readIntAt(u8, j + 2);
                    if (vid > 0) {
                      STATE.viewId = vid;
                      updateStatusUI();
                      // Immediately broadcast owner props + RPC right after player spawns!
                      var selfWs = this;
                      setTimeout(function() {
                        broadcastNetwork(STATE.name, STATE.color, true);
                      }, 400);
                      break;
                    }
                  }
                }
              }
            }
          }
        }
      } catch(e) {}
      return origSend.call(this, data);
    };

    ws.addEventListener("message", function(ev) {
      if (!isGame || !(ev.data instanceof ArrayBuffer)) return;
      try {
        var u8 = new Uint8Array(ev.data);
        // Capture ActorNr from OpJoinGame / OpJoinRandom Response (0xF3 0x03 0xE2/0xE1)
        if (u8.length > 5 && u8[0] === 0xf3 && u8[1] === 0x03 && (u8[2] === 0xe2 || u8[2] === 0xe1 || u8[2] === 0xe3)) {
          for (var i = 5; i < u8.length - 1; i++) {
            if (u8[i] === 0xfe && (u8[i + 1] === 0x0b || u8[i + 1] === 0x0d || u8[i + 1] === 0x09)) {
              var nr = readIntAt(u8, i + 1);
              if (nr > 0) {
                STATE.actorNr = nr;
                if (!STATE.viewId) STATE.viewId = nr * 1000 + 1;
                updateStatusUI();
                break;
              }
            }
          }
        }
      } catch(e) {}
    });

    ws.addEventListener("close", function() {
      var idx = STATE.activeSockets.indexOf(ws);
      if (idx >= 0) STATE.activeSockets.splice(idx, 1);
      var gIdx = STATE.gameSockets.indexOf(ws);
      if (gIdx >= 0) STATE.gameSockets.splice(gIdx, 1);
      if (STATE.gameSockets.length === 0) {
        STATE.actorNr = 0;
        STATE.viewId = 0;
      }
      updateStatusUI();
    });

    return ws;
  };
  window.WebSocket.prototype = OrigWebSocket.prototype;
  window.WebSocket.CONNECTING = OrigWebSocket.CONNECTING;
  window.WebSocket.OPEN = OrigWebSocket.OPEN;
  window.WebSocket.CLOSING = OrigWebSocket.CLOSING;
  window.WebSocket.CLOSED = OrigWebSocket.CLOSED;

  function hookUnity() {
    var origCreate = window.createUnityInstance;
    if (typeof origCreate === "function" && !origCreate.__lao_hooked) {
      var w = function(canvas, config, onProgress) {
        return origCreate(canvas, config, onProgress).then(function(instance) {
          window.unityInstance = instance;
          STATE.unityInstance = instance;
          showToast("⚡ Unity WebGL hooked with Owner privileges!");
          return instance;
        });
      };
      w.__lao_hooked = true;
      window.createUnityInstance = w;
    }
  }
  hookUnity();
  var hookTimer = setInterval(hookUnity, 200);
  setTimeout(function() { clearInterval(hookTimer); }, 20000);

  // Rainbow / Strobe broadcast loop (throttled cleanly to 200ms so Photon Cloud never rate-limits)
  function startLoop() {
    if (STATE.loopInterval) clearInterval(STATE.loopInterval);
    STATE.loopInterval = setInterval(function() {
      if (STATE.colorMode === "rainbow") {
        STATE.rainbowHue = (STATE.rainbowHue + 18) % 360;
        STATE.color = hsvToRgb(STATE.rainbowHue, 1.0, 1.0);
        updateSwatch(STATE.color);
        broadcastNetwork(STATE.name, STATE.color, true);
      } else if (STATE.colorMode === "strobe") {
        STATE.strobeIdx = (STATE.strobeIdx + 1) % STROBE_PALETTE.length;
        STATE.color = STROBE_PALETTE[STATE.strobeIdx];
        updateSwatch(STATE.color);
        broadcastNetwork(STATE.name, STATE.color, true);
      }
    }, 200);
  }
  startLoop();

  function updateSwatch(c) {
    var sw = document.getElementById("__lao_swatch");
    if (!sw) return;
    var r = Math.round(c.r * 255);
    var g = Math.round(c.g * 255);
    var b = Math.round(c.b * 255);
    sw.style.background = "rgb(" + r + "," + g + "," + b + ")";
    var vr = document.getElementById("__lao_val_r");
    var vg = document.getElementById("__lao_val_g");
    var vb = document.getElementById("__lao_val_b");
    if (vr) vr.textContent = String(r);
    if (vg) vg.textContent = String(g);
    if (vb) vb.textContent = String(b);
  }

  function updateStatusUI() {
    var stConn = document.getElementById("__lao_st_conn");
    var stName = document.getElementById("__lao_st_name");
    var stColor = document.getElementById("__lao_st_color");
    if (stConn) {
      if (STATE.gameSockets.length > 0 && STATE.actorNr > 0) {
        stConn.textContent = "IN ROOM (ACTOR #" + STATE.actorNr + ")";
        stConn.style.color = "#22c55e";
      } else if (STATE.activeSockets.length > 0) {
        stConn.textContent = "CONNECTED TO PHOTON CLOUD";
        stConn.style.color = "#38bdf8";
      } else {
        stConn.textContent = "STANDBY (AUTO-SYNC ON JOIN)";
        stConn.style.color = "#fbbf24";
      }
    }
    if (stName) stName.textContent = STATE.name;
    if (stColor) {
      if (STATE.colorMode === "rainbow") stColor.textContent = "BRIGHT RAINBOW (ACTIVE)";
      else if (STATE.colorMode === "strobe") stColor.textContent = "BRIGHT STROBE (ACTIVE)";
      else if (STATE.colorMode === "blue") stColor.textContent = "BRIGHT BLUE (#00E5FF)";
      else stColor.textContent = "CUSTOM RGB";
    }
  }

  function buildUI() {
    if (document.getElementById("__lao_root") || !document.body) return;
    var root = document.createElement("div");
    root.id = "__lao_root";
    root.innerHTML =
      '<button id="__lao_badge" type="button" aria-label="Toggle Lethal Ape Owner Panel">' +
        '<span id="__lao_dot"></span>' +
        '<span>👑 OWNER PANEL</span>' +
      '</button>' +
      '<div id="__lao_modal" role="dialog" aria-modal="true" aria-label="Lethal Ape Owner Controls">' +
        '<div id="__lao_header">' +
          '<div id="__lao_title"><span>👑</span><span>LETHAL APE OWNER PANEL</span></div>' +
          '<button id="__lao_close" type="button" aria-label="Close owner panel">✕</button>' +
        '</div>' +
        '<div id="__lao_status">' +
          '<div>Photon Cloud: <span id="__lao_st_conn">STANDBY</span></div>' +
          '<div>Server Name: <span id="__lao_st_name" style="color:#fde047"></span></div>' +
          '<div>Server Color: <span id="__lao_st_color" style="color:#38bdf8"></span></div>' +
        '</div>' +
        '<div>' +
          '<div class="lao-sect-title">👑 Server-Sided Name Changer</div>' +
          '<div class="lao-btn-group">' +
            '<button id="__lao_btn_yellow_name" type="button" class="lao-btn lao-btn-yellow">🟡 Yellow Owner</button>' +
            '<button id="__lao_btn_blue_name" type="button" class="lao-btn lao-btn-blue">🔵 Blue LILBIG4DEV</button>' +
          '</div>' +
          '<div class="lao-custom-row">' +
            '<input id="__lao_name_input" class="lao-input" type="text" placeholder="Custom server name..." />' +
            '<button id="__lao_btn_custom_name" type="button" class="lao-btn lao-btn-yellow" style="padding:7px 12px;font-size:11px">Set Name</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div class="lao-sect-title">⚡ Server-Sided Color Changer</div>' +
          '<div class="lao-btn-group" style="grid-template-columns:1fr 1fr 1fr;gap:6px">' +
            '<button id="__lao_btn_blue_color" type="button" class="lao-btn lao-btn-blue" style="padding:8px 6px;font-size:11px">🔷 Bright Blue</button>' +
            '<button id="__lao_btn_rainbow_color" type="button" class="lao-btn lao-btn-rainbow" style="padding:8px 6px;font-size:11px">🌈 Rainbow</button>' +
            '<button id="__lao_btn_strobe_color" type="button" class="lao-btn lao-btn-strobe" style="padding:8px 6px;font-size:11px">⚡ Strobe</button>' +
          '</div>' +
          '<div style="margin-top:8px;display:flex;flex-direction:column;gap:5px">' +
            '<div id="__lao_swatch" style="background:#00e5ff"></div>' +
            '<div class="lao-slider-row" style="color:#ef4444"><span>R</span><input id="__lao_slider_r" type="range" min="0" max="255" value="0" /><span id="__lao_val_r">0</span></div>' +
            '<div class="lao-slider-row" style="color:#22c55e"><span>G</span><input id="__lao_slider_g" type="range" min="0" max="255" value="230" /><span id="__lao_val_g">230</span></div>' +
            '<div class="lao-slider-row" style="color:#3b82f6"><span>B</span><input id="__lao_slider_b" type="range" min="0" max="255" value="255" /><span id="__lao_val_b">255</span></div>' +
          '</div>' +
        '</div>' +
        '<div id="__lao_toast">⚡ Server-sided synchronization active!</div>' +
      '</div>';

    document.body.appendChild(root);

    var badge = document.getElementById("__lao_badge");
    var modal = document.getElementById("__lao_modal");
    var closeBtn = document.getElementById("__lao_close");
    var inputCustomName = document.getElementById("__lao_name_input");
    if (inputCustomName) inputCustomName.value = STATE.name;
    if (badge && STATE.isFullscreen) badge.style.display = "none";

    if (badge && modal) {
      badge.addEventListener("click", function(e) {
        e.stopPropagation();
        modal.style.display = modal.style.display === "flex" ? "none" : "flex";
      });
    }
    if (closeBtn && modal) {
      closeBtn.addEventListener("click", function(e) {
        e.stopPropagation();
        modal.style.display = "none";
      });
    }

    var btnYellow = document.getElementById("__lao_btn_yellow_name");
    if (btnYellow) {
      btnYellow.addEventListener("click", function() {
        STATE.name = "<color=yellow>[OWNER] LILBIG4DEV</color>";
        if (inputCustomName) inputCustomName.value = STATE.name;
        preseedStorage(STATE.name, STATE.color);
        broadcastNetwork(STATE.name, STATE.color, true);
        updateStatusUI();
        showToast("🟡 Yellow Owner Name broadcasted server-sided!");
      });
    }

    var btnBlueName = document.getElementById("__lao_btn_blue_name");
    if (btnBlueName) {
      btnBlueName.addEventListener("click", function() {
        STATE.name = "<color=#00e5ff>LILBIG4DEV</color>";
        if (inputCustomName) inputCustomName.value = STATE.name;
        preseedStorage(STATE.name, STATE.color);
        broadcastNetwork(STATE.name, STATE.color, true);
        updateStatusUI();
        showToast("🔵 Blue LILBIG4DEV Name broadcasted server-sided!");
      });
    }

    var btnCustomName = document.getElementById("__lao_btn_custom_name");
    if (btnCustomName && inputCustomName) {
      btnCustomName.addEventListener("click", function() {
        var val = (inputCustomName.value || "").trim();
        if (!val) return;
        STATE.name = val;
        preseedStorage(STATE.name, STATE.color);
        broadcastNetwork(STATE.name, STATE.color, true);
        updateStatusUI();
        showToast("👑 Name updated: " + val);
      });
    }

    var btnBrightBlue = document.getElementById("__lao_btn_blue_color");
    if (btnBrightBlue) {
      btnBrightBlue.addEventListener("click", function() {
        STATE.colorMode = "blue";
        STATE.color = { r: 0.0, g: 0.9, b: 1.0 };
        updateSwatch(STATE.color);
        preseedStorage(STATE.name, STATE.color);
        broadcastNetwork(STATE.name, STATE.color, true);
        updateStatusUI();
        showToast("🔷 Bright Blue color broadcasted server-sided!");
      });
    }

    var btnRainbow = document.getElementById("__lao_btn_rainbow_color");
    if (btnRainbow) {
      btnRainbow.addEventListener("click", function() {
        STATE.colorMode = "rainbow";
        updateStatusUI();
        showToast("🌈 Bright Rainbow cycling active across server!");
      });
    }

    var btnStrobe = document.getElementById("__lao_btn_strobe_color");
    if (btnStrobe) {
      btnStrobe.addEventListener("click", function() {
        STATE.colorMode = "strobe";
        updateStatusUI();
        showToast("⚡ Bright Strobe flashing active across server!");
      });
    }

    var sR = document.getElementById("__lao_slider_r");
    var sG = document.getElementById("__lao_slider_g");
    var sB = document.getElementById("__lao_slider_b");
    function onSliderChange() {
      STATE.colorMode = "custom";
      var r = Number(sR ? sR.value : 0) / 255;
      var g = Number(sG ? sG.value : 0) / 255;
      var b = Number(sB ? sB.value : 0) / 255;
      STATE.color = { r: r, g: g, b: b };
      updateSwatch(STATE.color);
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      updateStatusUI();
    }
    if (sR) sR.addEventListener("input", onSliderChange);
    if (sG) sG.addEventListener("input", onSliderChange);
    if (sB) sB.addEventListener("input", onSliderChange);

    updateSwatch(STATE.color);
    updateStatusUI();
  }

  if (document.body) {
    buildUI();
  } else {
    document.addEventListener("DOMContentLoaded", buildUI);
  }

  window.addEventListener("message", function(ev) {
    if (!ev.data || typeof ev.data !== "object") return;
    var d = ev.data;
    if (d.type === "studymath:lethal-ape-set-name") {
      STATE.name = String(d.name || "");
      var inp = document.getElementById("__lao_name_input");
      if (inp) inp.value = STATE.name;
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      updateStatusUI();
      showToast("👑 Name updated from Owner controls!");
    } else if (d.type === "studymath:lethal-ape-set-color") {
      if (d.mode) STATE.colorMode = d.mode;
      if (d.color) STATE.color = d.color;
      updateSwatch(STATE.color);
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      updateStatusUI();
      showToast("⚡ Color updated from Owner controls!");
    } else if (d.type === "studymath:lethal-ape-toggle-panel") {
      var modal = document.getElementById("__lao_modal");
      if (modal) {
        modal.style.display = modal.style.display === "flex" ? "none" : "flex";
      }
    } else if (d.type === "studymath:set-fullscreen") {
      STATE.isFullscreen = Boolean(d.active);
      var badge = document.getElementById("__lao_badge");
      if (badge) badge.style.display = STATE.isFullscreen ? "none" : "flex";
    }
  });
})();</script>`;
}

/**
 * PlayTab bigpicture.html wrapper bridge:
 * Instead of rendering a duplicate Owner UI in the outer bigpicture shell,
 * injects the full Owner Engine directly into the inner 793-fix.html frame via ptCleanAds
 * and relays postMessages cleanly between StudyMath's GamePlayerModal and the inner frame.
 */
export function getLethalApePlayTabBridgeScript(): string {
  const payload = JSON.stringify(getLethalApeOwnerInjectScript())
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
  return `<script data-lethal-ape-playtab-bridge="1">(function(){
  var PAYLOAD = ${payload};
  window.__injectLethalApe = function(innerHtml) {
    var out = String(innerHtml || "");
    if (out.indexOf('data-lethal-ape-owner="1"') !== -1) return out;
    if (/<head\\b[^>]*>/i.test(out)) {
      return out.replace(/<head\\b[^>]*>/i, function(m) { return m + PAYLOAD; });
    }
    if (/<body\\b[^>]*>/i.test(out)) {
      return out.replace(/<body\\b[^>]*>/i, function(m) { return m + PAYLOAD; });
    }
    return PAYLOAD + out;
  };
  window.addEventListener("message", function(ev) {
    if (!ev.data || typeof ev.data !== "object") return;
    var t = ev.data.type;
    if (!t || typeof t !== "string") return;
    if (t.indexOf("studymath:lethal-ape-") === 0 || t === "studymath:set-fullscreen") {
      var f = document.querySelector("#stage iframe");
      if (ev.source === window.parent) {
        if (f && f.contentWindow) {
          try { f.contentWindow.postMessage(ev.data, "*"); } catch(e) {}
        }
      } else if (t === "studymath:lethal-ape-state" && window.parent && window.parent !== window) {
        try { window.parent.postMessage(ev.data, "*"); } catch(e) {}
      }
    }
  });
})();</script>`;
}

/**
 * Injects the Lethal Ape Owner Panel (or PlayTab nested-iframe bridge) into HTML.
 */
export function injectLethalApeOwnerPanel(html: string, isPlayTabWrapper = false): string {
  if (isPlayTabWrapper) {
    if (html.includes('data-lethal-ape-playtab-bridge="1"')) return html;
    let out = html;
    if (!out.includes('window.__injectLethalApe')) {
      out = out.replace(
        'return String(html).replace(',
        'return (window.__injectLethalApe ? window.__injectLethalApe(String(html)) : String(html)).replace('
      );
    }
    const bridge = getLethalApePlayTabBridgeScript();
    if (/<head\b[^>]*>/i.test(out)) {
      return out.replace(/<head\b[^>]*>/i, (m) => `${m}\n${bridge}`);
    }
    return `${bridge}\n${out}`;
  }

  if (html.includes('data-lethal-ape-owner="1"')) {
    return html;
  }
  const snippet = getLethalApeOwnerInjectScript();
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${snippet}`);
  }
  if (/<body\b[^>]*>/i.test(html)) {
    return html.replace(/<body\b[^>]*>/i, (m) => `${m}\n${snippet}`);
  }
  return `${snippet}\n${html}`;
}
