/**
 * Lethal Ape Owner Panel & Server-Sided Networking Engine.
 * Ported directly from guy.cs GUI & PhotonVR / PUN2 GpBinaryV18 wire protocol:
 * - True HDR RGB 0.0..20.0 overdrive brightness (PhotonVRManager.SetColour)
 * - In-flight Op 226 (JoinGame) & Op 252 (SetProperties) patching + local Event 253 echo
 *   + Op 253 (Event 200 RPCRefreshPlayerValues) + Op 253 (Event 202 Instantiate)
 * - Strict Photon Voice WebSocket exclusion (c19bea13-eecb-4c2f-b1e8-989d06cf11ee)
 * - Multi-page guy.cs GUI: Main, Name Mods (Live Leaderboard, RGB Name, Name Lag, Presets),
 *   Color Mods (0..20 HDR Sliders, Rainbow + Brightness 0..20, Strobe + Speed + Mode),
 *   Spawn Mods (Detected PhotonView Prefabs + 1/sec Spam), Camera POVS, Sounds.
 */

export const OWNER_DEFAULT_YELLOW_NAME = '<color=yellow>[OWNER] LILBIG4DEV</color>';
export const OWNER_DEFAULT_BLUE_NAME = '<color=#00e5ff>LILBIG4DEV</color>';
export const OWNER_TUNGY_NAME = 'TungySahur';
export const OWNER_BRIGHT_BLUE_RGB = { r: 0.0, g: 16.0, b: 20.0 };
export const OWNER_HDR_WHITE_RGB = { r: 20.0, g: 20.0, b: 20.0 };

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

function readVarUIntBuf(u8: Uint8Array, pos: number): [number, number] {
  let val = 0;
  let shift = 0;
  let p = pos;
  while (p < u8.length) {
    const b = u8[p++];
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return [val >>> 0, p];
}

function writeCompressedInt(n: number, out: number[]): void {
  const zz = ((n << 1) ^ (n >> 31)) >>> 0;
  writeVarUInt(zz, out);
}

function writeCompressedString(str: string, out: number[]): void {
  const bytes = Buffer.from(str, 'utf8');
  out.push(0x07);
  writeVarUInt(bytes.length, out);
  for (let i = 0; i < bytes.length; i++) {
    out.push(bytes[i]);
  }
}

function writeIntParam(val: number, out: number[]): void {
  if (val >= 0 && val <= 255) {
    out.push(0x0b, val & 0xff);
  } else {
    out.push(0x09);
    writeCompressedInt(val, out);
  }
}

export function formatColourJson(color: { r: number; g: number; b: number; a?: number }): string {
  return JSON.stringify({
    r: Number((Number.isFinite(color.r) ? color.r : 0).toFixed(3)),
    g: Number((Number.isFinite(color.g) ? color.g : 0).toFixed(3)),
    b: Number((Number.isFinite(color.b) ? color.b : 0).toFixed(3)),
    a: typeof color.a === 'number' && Number.isFinite(color.a) ? Number(color.a.toFixed(3)) : 1.0,
  });
}

/**
 * Builds a Photon GpBinaryV18 packet for OpSetPropertiesOfActor (Op 252 = 0xFC).
 */
export function buildPhotonV18SetPropertiesPacket(
  actorNr: number,
  name: string,
  color: { r: number; g: number; b: number }
): Uint8Array {
  const out: number[] = [0xf3, 0x02, 0xfc, 0x03];
  out.push(0xfb, 0x15, 0x02);
  out.push(0x03, 0xff);
  writeCompressedString(name, out);
  writeCompressedString('Colour', out);
  writeCompressedString(formatColourJson(color), out);
  out.push(0xfe);
  writeIntParam(actorNr, out);
  out.push(0xfa, 0x1c);
  return new Uint8Array(out);
}

/**
 * Builds a Photon GpBinaryV18 local Event 253 (PropertiesChanged = 0xF3 0x04 0xFD)
 * so the local Unity client updates PhotonNetwork.LocalPlayer.NickName and CustomProperties["Colour"].
 */
export function buildPhotonV18LocalPropertiesChangedEvent(
  actorNr: number,
  name: string,
  color: { r: number; g: number; b: number }
): Uint8Array {
  const out: number[] = [0xf3, 0x04, 0xfd, 0x03];
  out.push(0xfd);
  writeIntParam(actorNr, out);
  out.push(0xfb, 0x15, 0x02);
  out.push(0x03, 0xff);
  writeCompressedString(name, out);
  writeCompressedString('Colour', out);
  writeCompressedString(formatColourJson(color), out);
  out.push(0xfe);
  writeIntParam(actorNr, out);
  return new Uint8Array(out);
}

/**
 * Patches an outgoing Photon GpBinaryV18 Op 226 (JoinGame / JoinRandom) packet in-flight
 * so ActorProperties (Param 249) carries our real NickName (0xFF) & HDR Colour JSON on join.
 */
export function patchPhotonV18JoinRoomPacket(
  packet: Uint8Array,
  name: string,
  color: { r: number; g: number; b: number }
): Uint8Array {
  if (packet.length < 10 || packet[0] !== 0xf3 || packet[1] !== 0x02 || packet[2] !== 0xe2) {
    return packet;
  }

  let outBytes = Array.from(packet);

  // Helper to splice-replace a compressed string at [strStart] where strStart points to 0x07
  const spliceCompressedString = (arr: number[], strStart: number, newVal: string): number[] => {
    if (strStart < 0 || strStart >= arr.length || arr[strStart] !== 0x07) return arr;
    const u8 = new Uint8Array(arr);
    const [len, afterLen] = readVarUIntBuf(u8, strStart + 1);
    const end = afterLen + len;
    if (end > arr.length) return arr;
    const replacement: number[] = [];
    writeCompressedString(newVal, replacement);
    return [...arr.slice(0, strStart), ...replacement, ...arr.slice(end)];
  };

  // 1. Replace "Colour" string value: [0x07, 0x06, 'C','o','l','o','u','r', 0x07, ...]
  const colourPat = [0x07, 0x06, 0x43, 0x6f, 0x6c, 0x6f, 0x75, 0x72, 0x07];
  for (let i = 4; i <= outBytes.length - colourPat.length; i++) {
    let match = true;
    for (let k = 0; k < colourPat.length; k++) {
      if (outBytes[i + k] !== colourPat[k]) {
        match = false;
        break;
      }
    }
    if (match) {
      outBytes = spliceCompressedString(outBytes, i + colourPat.length - 1, formatColourJson(color));
      break;
    }
  }

  // 2. Replace PlayerName (0x03 0xFF 0x07 <len> <utf8>)
  for (let i = 4; i <= outBytes.length - 3; i++) {
    if (outBytes[i] === 0x03 && outBytes[i + 1] === 0xff && outBytes[i + 2] === 0x07) {
      outBytes = spliceCompressedString(outBytes, i + 2, name);
      break;
    }
  }

  return new Uint8Array(outBytes);
}

/**
 * Builds a Photon GpBinaryV18 packet for OpRaiseEvent (Op 253 = 0xFD),
 * EventCode 200 (0xC8 = PUN RPC) calling RPCRefreshPlayerValues on viewId
 * with ReceiverGroup = All (Param 246 = 1).
 */
export function buildPhotonV18RefreshRpcPacket(viewId: number): Uint8Array {
  const out: number[] = [0xf3, 0x02, 0xfd, 0x03];
  out.push(0xf6, 0x03, 0x01);
  out.push(0xf4, 0x03, 0xc8);
  out.push(0xf5, 0x15, 0x02);
  out.push(0x22, 0x09);
  writeCompressedInt(viewId, out);
  out.push(0x03, 0x03);
  writeCompressedString('RPCRefreshPlayerValues', out);
  return new Uint8Array(out);
}

/**
 * Builds a Photon GpBinaryV18 packet for OpSetProperties (Op 252 = 0xFC)
 * setting Room Property MasterClientId (byte key 248 = 0xF8) with Broadcast = true.
 */
export function buildPhotonV18SetMasterClientPacket(actorNr: number): Uint8Array {
  const out: number[] = [0xf3, 0x02, 0xfc, 0x02, 0xfb, 0x15, 0x01, 0x03, 0xf8];
  writeIntParam(actorNr, out);
  out.push(0xfa, 0x1c);
  return new Uint8Array(out);
}

/**
 * Builds a Photon GpBinaryV18 packet for OpRaiseEvent (Op 253 = 0xFD),
 * EventCode 202 (0xCA = PUN Instantiate) matching Lethal Ape's live wire layout
 * including Position (Key 1 Vector3), Rotation (Key 2 Quaternion), ServerTimestamp (Key 6), and ViewID (Key 7).
 */
export function buildPhotonV18InstantiatePacket(
  prefabName: string,
  viewId: number,
  serverTime = 0,
  pos: { x: number; y: number; z: number } = { x: 0, y: 1.5, z: 0 }
): Uint8Array {
  const out: number[] = [0xf3, 0x02, 0xfd, 0x03];
  out.push(0xf7, 0x03, 0x04); // EventCaching = AddToRoomCache (4)
  out.push(0xf4, 0x03, 0xca); // EventCode = 202 (Instantiate)
  out.push(0xf5, 0x15, 0x05); // Data Hashtable, 5 entries

  // Key 0 (0x22): prefabName
  out.push(0x22);
  writeCompressedString(prefabName, out);

  // Key 1 (0x03 0x01): Vector3 Position (0xD6 0x0C + 3x BE float32)
  out.push(0x03, 0x01, 0xd6, 0x0c);
  const posBuf = Buffer.alloc(12);
  posBuf.writeFloatBE(pos.x, 0);
  posBuf.writeFloatBE(pos.y, 4);
  posBuf.writeFloatBE(pos.z, 8);
  for (let i = 0; i < 12; i++) out.push(posBuf[i]);

  // Key 2 (0x03 0x02): Quaternion Rotation (0xD1 0x10 + 4x BE float32: 0,0,0,1)
  out.push(0x03, 0x02, 0xd1, 0x10);
  const rotBuf = Buffer.alloc(16);
  rotBuf.writeFloatBE(0, 0);
  rotBuf.writeFloatBE(0, 4);
  rotBuf.writeFloatBE(0, 8);
  rotBuf.writeFloatBE(1, 12);
  for (let i = 0; i < 16; i++) out.push(rotBuf[i]);

  // Key 6 (0x03 0x06): ServerTimestamp (0x09 CompressedInt)
  out.push(0x03, 0x06, 0x09);
  writeCompressedInt(serverTime | 0, out);

  // Key 7 (0x03 0x07): ViewID
  out.push(0x03, 0x07);
  writeIntParam(viewId, out);

  return new Uint8Array(out);
}

/**
 * Builds local Event 202 (0xF3 0x04 0xCA) so Unity's local PUN client instantiates the prefab immediately too.
 */
export function buildPhotonV18LocalInstantiateEvent(
  actorNr: number,
  prefabName: string,
  viewId: number,
  serverTime = 0,
  pos: { x: number; y: number; z: number } = { x: 0, y: 1.5, z: 0 }
): Uint8Array {
  const out: number[] = [0xf3, 0x04, 0xca, 0x02];
  out.push(0xf5, 0x15, 0x05);

  out.push(0x22);
  writeCompressedString(prefabName, out);

  out.push(0x03, 0x01, 0xd6, 0x0c);
  const posBuf = Buffer.alloc(12);
  posBuf.writeFloatBE(pos.x, 0);
  posBuf.writeFloatBE(pos.y, 4);
  posBuf.writeFloatBE(pos.z, 8);
  for (let i = 0; i < 12; i++) out.push(posBuf[i]);

  out.push(0x03, 0x02, 0xd1, 0x10);
  const rotBuf = Buffer.alloc(16);
  rotBuf.writeFloatBE(0, 0);
  rotBuf.writeFloatBE(0, 4);
  rotBuf.writeFloatBE(0, 8);
  rotBuf.writeFloatBE(1, 12);
  for (let i = 0; i < 16; i++) out.push(rotBuf[i]);

  out.push(0x03, 0x06, 0x09);
  writeCompressedInt(serverTime | 0, out);

  out.push(0x03, 0x07);
  writeIntParam(viewId, out);

  out.push(0xfe);
  writeIntParam(actorNr, out);
  return new Uint8Array(out);
}

export interface ParsedPhotonViewPosition {
  viewId: number;
  x: number;
  y: number;
  z: number;
  bytes: Uint8Array;
}

export interface ParsedRaiseEventPositions {
  eventCode: number;
  prefabName?: string;
  instantiateViewId?: number;
  serverTimeBytes?: Uint8Array;
  positions: ParsedPhotonViewPosition[];
}

function isReasonableWorldCoord(x: number, y: number, z: number): boolean {
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(z) &&
    Math.abs(x) <= 2500 &&
    Math.abs(y) <= 2500 &&
    Math.abs(z) <= 2500
  );
}

function decodeGp18TypedValue(
  u8: Uint8Array,
  pos: number,
  typeCode: number,
  depth = 0
): { kind: string; val?: unknown; bytes?: Uint8Array; raw?: Uint8Array; x?: number; y?: number; z?: number; next: number } {
  if (depth > 10 || pos > u8.length) return { kind: 'eof', next: u8.length };
  const t = typeCode & 0xff;
  if (t === 0x00 || t === 0x08 || t === 0x1b || t === 0x1c) {
    return { kind: 'prim', val: t === 0x1c ? true : t === 0x1b ? false : null, next: pos };
  }
  if (t === 0x1d || t === 0x1e || t === 0x1f || t === 0x20 || t === 0x21 || t === 0x22) {
    return { kind: 'int', val: 0, next: pos };
  }
  if (t === 0x02 || t === 0x03 || t === 0x0b || t === 0x0c || t === 0x0f || t === 0x10) {
    if (pos + 1 > u8.length) return { kind: 'eof', next: u8.length };
    const b = u8[pos];
    const v = t === 0x0c || t === 0x10 ? -b : t === 0x02 ? b !== 0 : b;
    return { kind: typeof v === 'number' ? 'int' : 'prim', val: v, next: pos + 1 };
  }
  if (t === 0x04 || t === 0x0d || t === 0x0e || t === 0x11 || t === 0x12) {
    if (pos + 2 > u8.length) return { kind: 'eof', next: u8.length };
    const raw = u8[pos] | (u8[pos + 1] << 8);
    let v = raw;
    if (t === 0x04 && raw >= 0x8000) v = raw - 0x10000;
    else if (t === 0x0e || t === 0x12) v = -raw;
    return { kind: 'int', val: v, next: pos + 2 };
  }
  if (t === 0x05) {
    return { kind: 'float', next: Math.min(u8.length, pos + 4) };
  }
  if (t === 0x06) {
    return { kind: 'double', next: Math.min(u8.length, pos + 8) };
  }
  if (t === 0x07) {
    const [len, p] = readVarUIntBuf(u8, pos);
    const end = Math.min(u8.length, p + len);
    const str = Buffer.from(u8.subarray(p, end)).toString('utf8');
    return { kind: 'str', val: str, next: end };
  }
  if (t === 0x09) {
    const start = Math.max(0, pos - 1);
    const [zz, p] = readVarUIntBuf(u8, pos);
    const val = (zz >>> 1) ^ -(zz & 1);
    return { kind: 'int', val, raw: u8.slice(start, p), next: p };
  }
  if (t === 0x0a) {
    let p = pos;
    while (p < u8.length && (u8[p++] & 0x80) !== 0) {
      // skip varULong
    }
    return { kind: 'long', next: p };
  }
  if (t === 0x13) {
    if (pos >= u8.length) return { kind: 'eof', next: u8.length };
    const code = u8[pos++];
    const [len, p] = readVarUIntBuf(u8, pos);
    const end = Math.min(u8.length, p + len);
    if (code === 0x56 && len === 12 && end === p + 12) {
      const dv = new DataView(u8.buffer, u8.byteOffset + p, 12);
      const x = dv.getFloat32(0, false);
      const y = dv.getFloat32(4, false);
      const z = dv.getFloat32(8, false);
      return { kind: 'vec3', x, y, z, bytes: u8.slice(p, end), next: end };
    }
    return { kind: 'custom', next: end };
  }
  if (t === 0x14) {
    if (pos + 2 > u8.length) return { kind: 'eof', next: u8.length };
    const kType = u8[pos++];
    const vType = u8[pos++];
    const [count, p0] = readVarUIntBuf(u8, pos);
    let p = p0;
    for (let i = 0; i < count && i < 256 && p < u8.length; i++) {
      const kt = kType === 0 ? u8[p++] : kType;
      p = decodeGp18TypedValue(u8, p, kt, depth + 1).next;
      const vt = vType === 0 ? u8[p++] : vType;
      p = decodeGp18TypedValue(u8, p, vt, depth + 1).next;
    }
    return { kind: 'dict', next: p };
  }
  if (t === 0x15) {
    const [count, p0] = readVarUIntBuf(u8, pos);
    let p = p0;
    const entries: Array<{ key: unknown; val: ReturnType<typeof decodeGp18TypedValue> }> = [];
    for (let i = 0; i < count && i < 256 && p < u8.length; i++) {
      const kt = u8[p++];
      const kr = decodeGp18TypedValue(u8, p, kt, depth + 1);
      p = kr.next;
      if (p >= u8.length) break;
      const vt = u8[p++];
      const vr = decodeGp18TypedValue(u8, p, vt, depth + 1);
      p = vr.next;
      entries.push({ key: kr.val, val: vr });
    }
    return { kind: 'table', val: entries, next: p };
  }
  if (t === 0x17) {
    const [count, p0] = readVarUIntBuf(u8, pos);
    let p = p0;
    const items: Array<ReturnType<typeof decodeGp18TypedValue>> = [];
    for (let i = 0; i < count && i < 256 && p < u8.length; i++) {
      const it = u8[p++];
      const ir = decodeGp18TypedValue(u8, p, it, depth + 1);
      p = ir.next;
      items.push(ir);
    }
    return { kind: 'array', val: items, next: p };
  }
  if (t >= 0x40 && t <= 0x7f) {
    const elemType = t & 0x3f;
    const [count, p0] = readVarUIntBuf(u8, pos);
    if (elemType === 0x03 || elemType === 0x0b) {
      return { kind: 'bytes', next: Math.min(u8.length, p0 + count) };
    }
    let p = p0;
    for (let i = 0; i < count && i < 512 && p < u8.length; i++) {
      p = decodeGp18TypedValue(u8, p, elemType, depth + 1).next;
    }
    return { kind: 'typed-array', next: p };
  }
  if (t >= 0x80) {
    const code = t - 0x80;
    const [len, p] = readVarUIntBuf(u8, pos);
    const end = Math.min(u8.length, p + len);
    if (code === 0x56 && len === 12 && end === p + 12) {
      const dv = new DataView(u8.buffer, u8.byteOffset + p, 12);
      const x = dv.getFloat32(0, false);
      const y = dv.getFloat32(4, false);
      const z = dv.getFloat32(8, false);
      return { kind: 'vec3', x, y, z, bytes: u8.slice(p, end), next: end };
    }
    return { kind: 'custom', next: end };
  }
  return { kind: 'unknown', next: u8.length };
}

/**
 * Type-safe GpBinaryV18 OpRaiseEvent (0xF3 0x02 0xFD) parser that extracts only genuine
 * Vector3 positions belonging to the local player's PhotonVR rig, ignoring RPCs, Quaternions,
 * out-of-world floats, and spawned prefabs.
 */
export function parsePhotonV18RaiseEventPositions(
  u8: Uint8Array,
  actorNr = 0,
  playerViewId = 0,
  spawnedViewIds: Record<number, boolean> = {}
): ParsedRaiseEventPositions | null {
  if (u8.length < 8 || u8[0] !== 0xf3 || u8[1] !== 0x02 || u8[2] !== 0xfd) {
    return null;
  }
  const paramCount = u8[3];
  let p = 4;
  let eventCode = 0;
  let dataVal: ReturnType<typeof decodeGp18TypedValue> | null = null;

  for (let i = 0; i < paramCount && p + 1 < u8.length; i++) {
    const paramKey = u8[p++];
    const paramType = u8[p++];
    const res = decodeGp18TypedValue(u8, p, paramType, 0);
    p = res.next;
    if (paramKey === 0xf4 && typeof res.val === 'number') {
      eventCode = res.val;
    } else if (paramKey === 0xf5) {
      dataVal = res;
    }
  }

  if (!dataVal) return { eventCode, positions: [] };

  const isOwnedRigViewId = (vid: number): boolean => {
    if (!Number.isInteger(vid) || vid <= 0 || spawnedViewIds[vid]) return false;
    if (actorNr > 0) {
      return vid >= actorNr * 1000 + 1 && vid < actorNr * 1000 + 20;
    }
    if (playerViewId > 0) {
      return vid >= playerViewId && vid < playerViewId + 20;
    }
    return true;
  };

  if (eventCode === 202 && dataVal.kind === 'table' && Array.isArray(dataVal.val)) {
    const entries = dataVal.val as Array<{ key: unknown; val: ReturnType<typeof decodeGp18TypedValue> }>;
    let prefabName = '';
    let instVid = 0;
    let instVec: ParsedPhotonViewPosition | null = null;
    for (const ent of entries) {
      if (ent.key === 0 && typeof ent.val.val === 'string') {
        prefabName = ent.val.val;
      } else if (ent.key === 7 && typeof ent.val.val === 'number') {
        instVid = ent.val.val;
      } else if (
        ent.key === 1 &&
        ent.val.kind === 'vec3' &&
        ent.val.bytes &&
        typeof ent.val.x === 'number' &&
        typeof ent.val.y === 'number' &&
        typeof ent.val.z === 'number' &&
        isReasonableWorldCoord(ent.val.x, ent.val.y, ent.val.z)
      ) {
        instVec = {
          viewId: 0,
          x: ent.val.x,
          y: ent.val.y,
          z: ent.val.z,
          bytes: ent.val.bytes,
        };
      }
    }
    if (instVec && instVid > 0) instVec.viewId = instVid;
    const isPlayerPrefab = prefabName.indexOf('PhotonVR/Player') !== -1;
    return {
      eventCode,
      prefabName,
      instantiateViewId: instVid || undefined,
      positions: isPlayerPrefab && instVec ? [instVec] : [],
    };
  }

  if (eventCode !== 201 && eventCode !== 206) {
    return { eventCode, positions: [] };
  }

  let serverTimeBytes: Uint8Array | undefined;
  const batches: Array<Array<ReturnType<typeof decodeGp18TypedValue>>> = [];

  if (dataVal.kind === 'array' && Array.isArray(dataVal.val)) {
    const items = dataVal.val as Array<ReturnType<typeof decodeGp18TypedValue>>;
    if (items[0]?.raw) serverTimeBytes = items[0].raw;
    if (items.length > 2) {
      if (items[2]?.kind === 'array') {
        for (let i = 2; i < items.length; i++) {
          if (items[i]?.kind === 'array' && Array.isArray(items[i].val)) {
            batches.push(items[i].val as Array<ReturnType<typeof decodeGp18TypedValue>>);
          }
        }
      } else {
        // Flat PUN2 Object[] stream: group by owned ViewID markers
        let currentBatch: Array<ReturnType<typeof decodeGp18TypedValue>> | null = null;
        for (let i = 2; i < items.length; i++) {
          const it = items[i];
          if (it.kind === 'int' && typeof it.val === 'number' && it.val >= 1000) {
            currentBatch = [it];
            batches.push(currentBatch);
          } else if (currentBatch) {
            currentBatch.push(it);
          }
        }
      }
    }
  } else if (dataVal.kind === 'table' && Array.isArray(dataVal.val)) {
    const entries = dataVal.val as Array<{ key: unknown; val: ReturnType<typeof decodeGp18TypedValue> }>;
    for (const ent of entries) {
      if (ent.key === 0 && ent.val.raw) {
        serverTimeBytes = ent.val.raw;
      } else if (typeof ent.key === 'number' && ent.key >= 10 && ent.val.kind === 'array' && Array.isArray(ent.val.val)) {
        batches.push(ent.val.val as Array<ReturnType<typeof decodeGp18TypedValue>>);
      }
    }
  }

  const positions: ParsedPhotonViewPosition[] = [];
  for (const batch of batches) {
    if (batch.length < 2) continue;
    const vid = batch[0]?.kind === 'int' && typeof batch[0].val === 'number' ? batch[0].val : 0;
    if (!isOwnedRigViewId(vid)) continue;
    for (let k = 1; k < batch.length; k++) {
      const item = batch[k];
      if (
        item.kind === 'vec3' &&
        item.bytes &&
        typeof item.x === 'number' &&
        typeof item.y === 'number' &&
        typeof item.z === 'number' &&
        isReasonableWorldCoord(item.x, item.y, item.z)
      ) {
        positions.push({
          viewId: vid,
          x: item.x,
          y: item.y,
          z: item.z,
          bytes: item.bytes,
        });
        break;
      }
    }
  }

  return { eventCode, serverTimeBytes, positions };
}

/**
 * Legacy GPBinary V16 helpers preserved for backwards compatibility in tests.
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
 * Ports guy.cs GUI completely with real HDR 0..20 floats, Op 226/252/253 live networking,
 * local Event 253 echo on ws.onmessage, live room leaderboard, RGB Name, Name Lag, Rainbow,
 * Strobe, and Prefab Spawner.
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
  width: min(410px, calc(100vw - 20px));
  max-height: calc(100vh - 68px);
  overflow-y: auto;
  border-radius: 16px;
  background: rgba(10, 14, 23, 0.96);
  border: 1.5px solid rgba(251, 191, 36, 0.55);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.9), 0 0 30px rgba(251, 191, 36, 0.25);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  padding: 13px;
  display: none;
  flex-direction: column;
  gap: 10px;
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
  font-size: 13px;
  font-weight: 800;
  color: #fbbf24;
  display: flex;
  align-items: center;
  gap: 6px;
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
}
#__lao_close:hover { background: rgba(239, 68, 68, 0.85); }
#__lao_status {
  background: rgba(0, 0, 0, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  padding: 7px 10px;
  font-size: 11px;
  line-height: 1.45;
  color: #94a3b8;
}
#__lao_status span { font-weight: 700; color: #f8fafc; }
.lao-sect-title {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #e2e8f0;
  margin-bottom: 4px;
}
.lao-btn-group {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
}
.lao-btn {
  padding: 8px 10px;
  border-radius: 9px;
  font-size: 12px;
  font-weight: 700;
  border: 1.5px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.07);
  color: #f8fafc;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.lao-btn:hover { filter: brightness(1.15); }
.lao-btn-yellow {
  background: rgba(234, 179, 8, 0.2);
  border-color: #eab308;
  color: #fde047;
}
.lao-btn-blue {
  background: rgba(14, 165, 233, 0.2);
  border-color: #00e5ff;
  color: #38bdf8;
}
.lao-btn-green {
  background: rgba(34, 197, 94, 0.2);
  border-color: #22c55e;
  color: #86efac;
}
.lao-btn-red {
  background: rgba(239, 68, 68, 0.2);
  border-color: #ef4444;
  color: #fca5a5;
}
.lao-btn-rainbow {
  background: linear-gradient(135deg, rgba(239, 68, 68, 0.25), rgba(234, 179, 8, 0.25), rgba(34, 197, 94, 0.25), rgba(59, 130, 246, 0.25), rgba(168, 85, 247, 0.25));
  border-color: #a855f7;
  color: #f8fafc;
}
.lao-btn-strobe {
  background: rgba(255, 255, 255, 0.16);
  border-color: #ffffff;
  color: #ffffff;
}
.lao-custom-row { display: flex; gap: 6px; align-items: center; }
.lao-input, .lao-textarea {
  width: 100%;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 8px;
  padding: 6px 9px;
  color: #fff;
  font-size: 12px;
  outline: none;
  font-family: inherit;
}
.lao-textarea { min-height: 76px; resize: vertical; font-family: monospace; font-size: 11px; }
.lao-slider-row { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; }
.lao-slider-row input[type="range"] { flex: 1; accent-color: #fbbf24; }
.lao-check-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  padding: 4px 0;
}
.lao-card {
  background: rgba(0, 0, 0, 0.42);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#__lao_swatch {
  height: 22px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.35);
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
.lao-page { display: none; flex-direction: column; gap: 8px; }
.lao-page.active { display: flex; }
</style>
<script data-lethal-ape-owner="1">(function(){
  if (window.__laoInitialized) return;
  window.__laoInitialized = true;

  var STATE = {
    currentPage: 0,
    userName: "LILBIG4DEV",
    name: "<color=yellow>[OWNER] LILBIG4DEV</color>",
    colorMode: "blue", // blue | rainbow | strobe | custom
    color: { r: 0.0, g: 16.0, b: 20.0 },
    redValue: 0.0,
    greenValue: 16.0,
    blueValue: 20.0,
    isRgbNameActive: false,
    rgbHue: 0.0,
    nameLag: false,
    nameLagIn: 0.2,
    lagStep: 0,
    lagNames: ["LagName1", "LagName2"],
    isRainbowOn: false,
    rainbowBrightness: 15.0,
    rainbowHue: 0.0,
    isStrobeOn: false,
    strobeSpeed: 5.0,
    strobeState: true,
    strobeMode: 0, // 0 = Normal Color Strobe, 1 = Black & White Strobe
    prefabs: ["ApeRagdoll", "PhotonVR/Player"],
    prefabSpamStates: {},
    spawnOffsetMode: 1, // 0 = At Player, 1 = In Front (+1.5y), 2 = Above (+3y)
    lastNetworkTick: 0,
    lastLagTick: 0,
    lastSpamTick: 0,
    playersMap: {},
    playersOriginalMap: {},
    playerViewIds: {},
    allPlayersNameOverride: null,
    allPlayersColorOverride: null,
    applyEffectsToAll: false,
    lastAllPlayersServerStatus: "",
    masterClientId: 0,
    playersCount: 0,
    countOfPlayers: 0,
    cameras: ["Main XR Camera", "Third-Person Follow POV", "Free Fly Overview POV"],
    currentCamera: "Main XR Camera",
    activeClipName: "",
    soundClips: ["Vine Boom", "Airhorn", "Siren", "Bass Drop", "Laser", "Censor Beep", "Bruh", "Reverb Fart"],
    customClips: [], // [{ id, name, mimeType }]
    soundLoop: false,
    soundVolume: 0.9,
    micVolume: 1.0,
    monitorSounds: true,
    monitorVoice: false,
    voicePreset: "normal", // normal|chipmunk|deep|monster|robot|alien|radio|echo|reverb|bass
    pitchSemitones: 0,
    audioLevel: 0,
    activeSockets: [],
    gameSockets: [],
    unityInstance: null,
    actorNr: 0,
    viewId: 0,
    spawnOffset: 25,
    serverTimeBytes: null,
    lastPosBytes: null,
    lastPosCoords: null,
    playerSubPositions: {},
    spawnedViewIds: {},
    playerSpawned: false,
    rpcTickCount: 0,
    isFullscreen: false,
    micMuted: false,
    micActive: false,
    micStream: null,
    rawMicStream: null,
    micSourceNode: null,
    audioCtx: null,
    mixDest: null,
    voiceInputGain: null,
    voiceOutGain: null,
    voiceMonitorGain: null,
    voiceChainNodes: [],
    voiceStopFns: [],
    soundBus: null,
    soundMonitorGain: null,
    soundLimitNode: null,
    analyser: null,
    meterInterval: null,
    clipGain: null,
    activeOscNodes: [],
    activeBufferSource: null,
    activeMediaEl: null,
    activeMediaUrl: null,
    loopInterval: null
  };

  function hsvToRgb(h, s, v) {
    var deg = ((h % 1) + 1) % 1 * 360;
    var c = v * s;
    var x = c * (1 - Math.abs(((deg / 60) % 2) - 1));
    var m = v - c;
    var r = 0, g = 0, b = 0;
    if (deg < 60) { r = c; g = x; b = 0; }
    else if (deg < 120) { r = x; g = c; b = 0; }
    else if (deg < 180) { r = 0; g = c; b = x; }
    else if (deg < 240) { r = 0; g = x; b = c; }
    else if (deg < 300) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }
    return { r: r + m, g: g + m, b: b + m };
  }

  function rgbToHex(c) {
    var clamp = function(x) { return Math.max(0, Math.min(255, Math.round(x * 255))); };
    var hex = function(n) { var s = n.toString(16).toUpperCase(); return s.length < 2 ? "0" + s : s; };
    return hex(clamp(c.r)) + hex(clamp(c.g)) + hex(clamp(c.b));
  }

  function formatColourJson(color) {
    return JSON.stringify({
      r: Number((Number(color.r) || 0).toFixed(3)),
      g: Number((Number(color.g) || 0).toFixed(3)),
      b: Number((Number(color.b) || 0).toFixed(3)),
      a: 1.0
    });
  }

  function showToast(msg) {
    var t = document.getElementById("__lao_toast");
    if (!t) return;
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(t.__timer);
    t.__timer = setTimeout(function() { t.style.display = "none"; }, 2200);
  }

  function preseedStorage(name, color) {
    var keys = ["Username", "username", "playerName", "PlayerName", "PhotonVR_PlayerName", "Name", "Photon.NickName", "nickname"];
    keys.forEach(function(k) {
      try { localStorage.setItem(k, name); } catch(e) {}
    });
    try {
      localStorage.setItem("Colour", formatColourJson(color));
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
    writeCompressedString(formatColourJson(color), out);
    out.push(0xfe);
    writeIntParam(actorNr, out);
    out.push(0xfa, 0x1c);
    return new Uint8Array(out);
  }

  function buildSetPropertiesPartialPacket(actorNr, nameOrNull, colorOrNull) {
    var hasN = nameOrNull !== null && nameOrNull !== undefined;
    var hasC = colorOrNull !== null && colorOrNull !== undefined;
    var count = (hasN ? 1 : 0) + (hasC ? 1 : 0);
    if (count === 0) return null;
    var out = [0xf3, 0x02, 0xfc, 0x03, 0xfb, 0x15, count];
    if (hasN) {
      out.push(0x03, 0xff);
      writeCompressedString(nameOrNull, out);
    }
    if (hasC) {
      writeCompressedString("Colour", out);
      writeCompressedString(formatColourJson(colorOrNull), out);
    }
    out.push(0xfe);
    writeIntParam(actorNr, out);
    out.push(0xfa, 0x1c);
    return new Uint8Array(out);
  }

  function buildSetMasterClientPacket(actorNr) {
    var out = [0xf3, 0x02, 0xfc, 0x02, 0xfb, 0x15, 0x01, 0x03, 0xf8];
    writeIntParam(actorNr, out);
    out.push(0xfa, 0x1c);
    return new Uint8Array(out);
  }

  function buildLocalMasterClientEvent(actorNr) {
    var out = [0xf3, 0x04, 0xfd, 0x03, 0xfd, 0x0b, 0x00, 0xfb, 0x15, 0x01, 0x03, 0xf8];
    writeIntParam(actorNr, out);
    out.push(0xfe, 0x0b, 0x00);
    return new Uint8Array(out);
  }

  function setMasterClient(targetActorNr) {
    var nr = Number(targetActorNr || STATE.actorNr);
    if (!nr || !STATE.gameSockets || STATE.gameSockets.length === 0) {
      showToast("Join a room first to set Master Client!");
      return;
    }
    var netPkt = buildSetMasterClientPacket(nr);
    var localEv = buildLocalMasterClientEvent(nr);
    STATE.masterClientId = nr;
    STATE.gameSockets.forEach(function(ws) {
      if (ws && ws.readyState === 1) {
        var sender = ws.__laoOrigSend || ws.send;
        try { sender.call(ws, netPkt); } catch(e) {}
        dispatchLocalEventOnce(ws, localEv);
      }
    });
    STATE.lastAllPlayersServerStatus = "Sent Set Master Client (Actor #" + nr + ")";
    updateStatusUI();
    syncFormValues();
    notifyParent();
    showToast("Set Master Client -> Actor #" + nr + (nr === STATE.actorNr ? " (YOU)" : ""));
  }

  function buildLocalPropertiesChangedEvent(actorNr, name, color) {
    var out = [0xf3, 0x04, 0xfd, 0x03];
    out.push(0xfd);
    writeIntParam(actorNr, out);
    out.push(0xfb, 0x15, 0x02, 0x03, 0xff);
    writeCompressedString(name, out);
    writeCompressedString("Colour", out);
    writeCompressedString(formatColourJson(color), out);
    out.push(0xfe);
    writeIntParam(actorNr, out);
    return new Uint8Array(out);
  }

  function buildLocalPropertiesChangedPartialEvent(actorNr, nameOrNull, colorOrNull) {
    var hasN = nameOrNull !== null && nameOrNull !== undefined;
    var hasC = colorOrNull !== null && colorOrNull !== undefined;
    var count = (hasN ? 1 : 0) + (hasC ? 1 : 0);
    if (count === 0) return null;
    var out = [0xf3, 0x04, 0xfd, 0x03];
    out.push(0xfd);
    writeIntParam(actorNr, out);
    out.push(0xfb, 0x15, count);
    if (hasN) {
      out.push(0x03, 0xff);
      writeCompressedString(nameOrNull, out);
    }
    if (hasC) {
      writeCompressedString("Colour", out);
      writeCompressedString(formatColourJson(colorOrNull), out);
    }
    out.push(0xfe);
    writeIntParam(actorNr, out);
    return new Uint8Array(out);
  }

  function buildLocalRefreshRpcEvent(actorNr, viewId) {
    var out = [0xf3, 0x04, 0xc8, 0x02, 0xf5, 0x15, 0x02, 0x22, 0x09];
    writeCompressedInt(viewId, out);
    out.push(0x03, 0x03);
    writeCompressedString("RPCRefreshPlayerValues", out);
    out.push(0xfe);
    writeIntParam(actorNr, out);
    return new Uint8Array(out);
  }

  function patchIncomingPropertiesPacket(u8, nameOverride, colorOverride) {
    if (!u8 || u8.length < 6 || u8[0] !== 0xf3 || (u8[1] !== 0x03 && u8[1] !== 0x04)) {
      return u8;
    }
    if (nameOverride === null && colorOverride === null) return u8;
    var arr = Array.prototype.slice.call(u8);
    var changed = false;
    var spliceCSAt = function(list, startIdx, val) {
      if (startIdx < 0 || startIdx >= list.length || list[startIdx] !== 0x07) return null;
      var pair = readVarUInt(new Uint8Array(list), startIdx + 1);
      var end = pair[1] + pair[0];
      if (end > list.length) return null;
      var rep = [];
      writeCompressedString(val, rep);
      return { list: list.slice(0, startIdx).concat(rep, list.slice(end)), nextIdx: startIdx + rep.length };
    };

    if (colorOverride !== null) {
      var colourJson = formatColourJson(colorOverride);
      var colourPat = [0x07, 0x06, 0x43, 0x6f, 0x6c, 0x6f, 0x75, 0x72, 0x07];
      var i = 4;
      while (i <= arr.length - colourPat.length) {
        var ok = true;
        for (var k = 0; k < colourPat.length; k++) {
          if (arr[i + k] !== colourPat[k]) { ok = false; break; }
        }
        if (ok) {
          var res = spliceCSAt(arr, i + colourPat.length - 1, colourJson);
          if (res) {
            arr = res.list;
            i = res.nextIdx;
            changed = true;
            continue;
          }
        }
        i++;
      }
    }

    if (nameOverride !== null) {
      var j = 4;
      while (j <= arr.length - 3) {
        if (arr[j] === 0x03 && arr[j + 1] === 0xff && arr[j + 2] === 0x07) {
          var nRes = spliceCSAt(arr, j + 2, nameOverride);
          if (nRes) {
            arr = nRes.list;
            j = nRes.nextIdx;
            changed = true;
            continue;
          }
        }
        j++;
      }
    }

    return changed ? new Uint8Array(arr) : u8;
  }

  function patchJoinRoomPacket(u8, name, color) {
    var arr = Array.prototype.slice.call(u8);
    var spliceCS = function(list, startIdx, val) {
      if (startIdx < 0 || startIdx >= list.length || list[startIdx] !== 0x07) return list;
      var pair = readVarUInt(new Uint8Array(list), startIdx + 1);
      var end = pair[1] + pair[0];
      if (end > list.length) return list;
      var rep = [];
      writeCompressedString(val, rep);
      return list.slice(0, startIdx).concat(rep, list.slice(end));
    };
    var colourPat = [0x07, 0x06, 0x43, 0x6f, 0x6c, 0x6f, 0x75, 0x72, 0x07];
    for (var i = 4; i <= arr.length - colourPat.length; i++) {
      var ok = true;
      for (var k = 0; k < colourPat.length; k++) {
        if (arr[i + k] !== colourPat[k]) { ok = false; break; }
      }
      if (ok) {
        arr = spliceCS(arr, i + colourPat.length - 1, formatColourJson(color));
        break;
      }
    }
    for (var j = 4; j <= arr.length - 3; j++) {
      if (arr[j] === 0x03 && arr[j + 1] === 0xff && arr[j + 2] === 0x07) {
        arr = spliceCS(arr, j + 2, name);
        break;
      }
    }
    return new Uint8Array(arr);
  }

  function buildRefreshRpcPacket(viewId) {
    var out = [0xf3, 0x02, 0xfd, 0x03, 0xf6, 0x03, 0x01, 0xf4, 0x03, 0xc8, 0xf5, 0x15, 0x02, 0x22, 0x09];
    writeCompressedInt(viewId, out);
    out.push(0x03, 0x03);
    writeCompressedString("RPCRefreshPlayerValues", out);
    return new Uint8Array(out);
  }

  function isReasonableCoord(x, y, z) {
    return (
      typeof x === "number" && typeof y === "number" && typeof z === "number" &&
      isFinite(x) && isFinite(y) && isFinite(z) &&
      Math.abs(x) <= 2500 && Math.abs(y) <= 2500 && Math.abs(z) <= 2500
    );
  }

  function decodeGp18Typed(u8, pos, typeCode, depth) {
    if (depth > 10 || pos > u8.length) return { kind: "eof", next: u8.length };
    var t = typeCode & 0xff;
    if (t === 0x00 || t === 0x08 || t === 0x1b || t === 0x1c) {
      return { kind: "prim", val: t === 0x1c ? true : (t === 0x1b ? false : null), next: pos };
    }
    if (t >= 0x1d && t <= 0x22) {
      return { kind: "int", val: 0, next: pos };
    }
    if (t === 0x02 || t === 0x03 || t === 0x0b || t === 0x0c || t === 0x0f || t === 0x10) {
      if (pos + 1 > u8.length) return { kind: "eof", next: u8.length };
      var b = u8[pos];
      var v = (t === 0x0c || t === 0x10) ? -b : (t === 0x02 ? b !== 0 : b);
      return { kind: typeof v === "number" ? "int" : "prim", val: v, next: pos + 1 };
    }
    if (t === 0x04 || t === 0x0d || t === 0x0e || t === 0x11 || t === 0x12) {
      if (pos + 2 > u8.length) return { kind: "eof", next: u8.length };
      var raw = u8[pos] | (u8[pos + 1] << 8);
      var sv = raw;
      if (t === 0x04 && raw >= 0x8000) sv = raw - 0x10000;
      else if (t === 0x0e || t === 0x12) sv = -raw;
      return { kind: "int", val: sv, next: pos + 2 };
    }
    if (t === 0x05) return { kind: "float", next: Math.min(u8.length, pos + 4) };
    if (t === 0x06) return { kind: "double", next: Math.min(u8.length, pos + 8) };
    if (t === 0x07) {
      var sp = readVarUInt(u8, pos);
      var send = Math.min(u8.length, sp[1] + sp[0]);
      var str = "";
      try { str = new TextDecoder("utf8").decode(u8.subarray(sp[1], send)); } catch(e) {}
      return { kind: "str", val: str, next: send };
    }
    if (t === 0x09) {
      var rawStart = Math.max(0, pos - 1);
      var zp = readVarUInt(u8, pos);
      var zz = zp[0];
      return { kind: "int", val: (zz >>> 1) ^ -(zz & 1), raw: u8.slice(rawStart, zp[1]), next: zp[1] };
    }
    if (t === 0x0a) {
      var lp = pos;
      while (lp < u8.length && (u8[lp++] & 0x80) !== 0) {}
      return { kind: "long", next: lp };
    }
    if (t === 0x13) {
      if (pos >= u8.length) return { kind: "eof", next: u8.length };
      var code13 = u8[pos++];
      var cp13 = readVarUInt(u8, pos);
      var end13 = Math.min(u8.length, cp13[1] + cp13[0]);
      if (code13 === 0x56 && cp13[0] === 12 && end13 === cp13[1] + 12) {
        var dv13 = new DataView(u8.buffer, u8.byteOffset + cp13[1], 12);
        return {
          kind: "vec3",
          x: dv13.getFloat32(0, false),
          y: dv13.getFloat32(4, false),
          z: dv13.getFloat32(8, false),
          bytes: u8.slice(cp13[1], end13),
          next: end13
        };
      }
      return { kind: "custom", next: end13 };
    }
    if (t === 0x14) {
      if (pos + 2 > u8.length) return { kind: "eof", next: u8.length };
      var kType = u8[pos++], vType = u8[pos++];
      var dp = readVarUInt(u8, pos);
      var curD = dp[1];
      for (var di = 0; di < dp[0] && di < 256 && curD < u8.length; di++) {
        var kt = kType === 0 ? u8[curD++] : kType;
        curD = decodeGp18Typed(u8, curD, kt, depth + 1).next;
        var vt = vType === 0 ? u8[curD++] : vType;
        curD = decodeGp18Typed(u8, curD, vt, depth + 1).next;
      }
      return { kind: "dict", next: curD };
    }
    if (t === 0x15) {
      var hp = readVarUInt(u8, pos);
      var curH = hp[1];
      var entries = [];
      for (var hi = 0; hi < hp[0] && hi < 256 && curH < u8.length; hi++) {
        var hkt = u8[curH++];
        var hkr = decodeGp18Typed(u8, curH, hkt, depth + 1);
        curH = hkr.next;
        if (curH >= u8.length) break;
        var hvt = u8[curH++];
        var hvr = decodeGp18Typed(u8, curH, hvt, depth + 1);
        curH = hvr.next;
        entries.push({ key: hkr.val, val: hvr });
      }
      return { kind: "table", val: entries, next: curH };
    }
    if (t === 0x17) {
      var ap = readVarUInt(u8, pos);
      var curA = ap[1];
      var items = [];
      for (var ai = 0; ai < ap[0] && ai < 256 && curA < u8.length; ai++) {
        var ait = u8[curA++];
        var air = decodeGp18Typed(u8, curA, ait, depth + 1);
        curA = air.next;
        items.push(air);
      }
      return { kind: "array", val: items, next: curA };
    }
    if (t >= 0x40 && t <= 0x7f) {
      var elemT = t & 0x3f;
      var tp = readVarUInt(u8, pos);
      if (elemT === 0x03 || elemT === 0x0b) {
        return { kind: "bytes", next: Math.min(u8.length, tp[1] + tp[0]) };
      }
      var curT = tp[1];
      for (var ti = 0; ti < tp[0] && ti < 512 && curT < u8.length; ti++) {
        curT = decodeGp18Typed(u8, curT, elemT, depth + 1).next;
      }
      return { kind: "typed-array", next: curT };
    }
    if (t >= 0x80) {
      var codeSlim = t - 0x80;
      var slp = readVarUInt(u8, pos);
      var sendSlim = Math.min(u8.length, slp[1] + slp[0]);
      if (codeSlim === 0x56 && slp[0] === 12 && sendSlim === slp[1] + 12) {
        var dvSlim = new DataView(u8.buffer, u8.byteOffset + slp[1], 12);
        return {
          kind: "vec3",
          x: dvSlim.getFloat32(0, false),
          y: dvSlim.getFloat32(4, false),
          z: dvSlim.getFloat32(8, false),
          bytes: u8.slice(slp[1], sendSlim),
          next: sendSlim
        };
      }
      return { kind: "custom", next: sendSlim };
    }
    return { kind: "unknown", next: u8.length };
  }

  function updateTrackedSubPosition(vid, posObj) {
    if (!vid || !posObj || !posObj.bytes || posObj.bytes.length !== 12) return;
    if (!isReasonableCoord(posObj.x, posObj.y, posObj.z)) return;
    var prev = STATE.playerSubPositions[vid];
    var movedNow = prev ? (Math.hypot(posObj.x - prev.x, posObj.y - prev.y, posObj.z - prev.z) > 0.002) : false;
    var everMoved = Boolean((prev && prev.everMoved) || movedNow);
    var distOrigin = Math.hypot(posObj.x, posObj.y, posObj.z);
    STATE.playerSubPositions[vid] = {
      viewId: vid,
      x: posObj.x,
      y: posObj.y,
      z: posObj.z,
      bytes: posObj.bytes.slice(),
      nonZero: distOrigin > 0.35,
      everMoved: everMoved
    };
  }

  function selectBestPlayerPosition() {
    var keys = Object.keys(STATE.playerSubPositions);
    if (!keys.length) return;
    var best = null;
    var bestScore = -1;
    for (var i = 0; i < keys.length; i++) {
      var entry = STATE.playerSubPositions[keys[i]];
      if (!entry || !entry.bytes || entry.bytes.length !== 12) continue;
      if (STATE.spawnedViewIds[entry.viewId]) continue;
      var score = 0;
      if (entry.everMoved) score += 100;
      if (entry.nonZero) score += 50;
      if (STATE.viewId && entry.viewId === STATE.viewId) score += 10;
      else if (STATE.actorNr && entry.viewId === STATE.actorNr * 1000 + 2) score += 8;
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    if (best) {
      STATE.lastPosBytes = best.bytes.slice();
      STATE.lastPosCoords = { x: best.x, y: best.y, z: best.z };
    }
  }

  function inspectOutgoingRaiseEvent(u8) {
    if (!u8 || u8.length < 8 || u8[0] !== 0xf3 || u8[1] !== 0x02 || u8[2] !== 0xfd) return;
    var paramCount = u8[3];
    var p = 4;
    var eventCode = 0;
    var dataVal = null;
    for (var i = 0; i < paramCount && p + 1 < u8.length; i++) {
      var pk = u8[p++], pt = u8[p++];
      var pr = decodeGp18Typed(u8, p, pt, 0);
      p = pr.next;
      if (pk === 0xf4 && typeof pr.val === "number") eventCode = pr.val;
      else if (pk === 0xf5) dataVal = pr;
    }
    if (!dataVal) return;

    if (eventCode === 202 && dataVal.kind === "table" && Array.isArray(dataVal.val)) {
      var prefabName = "", instVid = 0, instVec = null;
      for (var ei = 0; ei < dataVal.val.length; ei++) {
        var ent = dataVal.val[ei];
        if (ent.key === 0 && typeof ent.val.val === "string") prefabName = ent.val.val;
        else if (ent.key === 7 && typeof ent.val.val === "number") instVid = ent.val.val;
        else if (ent.key === 1 && ent.val.kind === "vec3") instVec = ent.val;
      }
      if (prefabName.indexOf("PhotonVR/Player") !== -1) {
        if (instVid > 0) STATE.viewId = instVid;
        STATE.playerSpawned = true;
        updateStatusUI();
        if (instVec && instVid > 0) {
          updateTrackedSubPosition(instVid, instVec);
          selectBestPlayerPosition();
        }
        setTimeout(function() {
          broadcastNetwork(STATE.name, STATE.color, true);
        }, 450);
      }
      return;
    }

    if (eventCode === 200) {
      STATE.playerSpawned = true;
      return;
    }

    if (eventCode !== 201 && eventCode !== 206) return;
    STATE.playerSpawned = true;

    var batches = [];
    if (dataVal.kind === "array" && Array.isArray(dataVal.val)) {
      var items = dataVal.val;
      if (items[0] && items[0].raw) STATE.serverTimeBytes = items[0].raw;
      if (items.length > 2) {
        if (items[2] && items[2].kind === "array") {
          for (var bi = 2; bi < items.length; bi++) {
            if (items[bi] && items[bi].kind === "array" && Array.isArray(items[bi].val)) {
              batches.push(items[bi].val);
            }
          }
        } else {
          var curBatch = null;
          for (var fi = 2; fi < items.length; fi++) {
            var fit = items[fi];
            if (fit.kind === "int" && typeof fit.val === "number" && fit.val >= 1000) {
              curBatch = [fit];
              batches.push(curBatch);
            } else if (curBatch) {
              curBatch.push(fit);
            }
          }
        }
      }
    } else if (dataVal.kind === "table" && Array.isArray(dataVal.val)) {
      for (var ti = 0; ti < dataVal.val.length; ti++) {
        var tent = dataVal.val[ti];
        if (tent.key === 0 && tent.val.raw) STATE.serverTimeBytes = tent.val.raw;
        else if (typeof tent.key === "number" && tent.key >= 10 && tent.val.kind === "array" && Array.isArray(tent.val.val)) {
          batches.push(tent.val.val);
        }
      }
    }

    for (var bIdx = 0; bIdx < batches.length; bIdx++) {
      var batch = batches[bIdx];
      if (!batch || batch.length < 2) continue;
      var vid = batch[0] && batch[0].kind === "int" && typeof batch[0].val === "number" ? batch[0].val : 0;
      if (vid <= 0 || STATE.spawnedViewIds[vid]) continue;
      if (STATE.actorNr > 0) {
        if (vid < STATE.actorNr * 1000 + 1 || vid >= STATE.actorNr * 1000 + 20) continue;
      } else if (STATE.viewId > 0) {
        if (vid < STATE.viewId || vid >= STATE.viewId + 20) continue;
      }
      for (var vi = 1; vi < batch.length; vi++) {
        var cand = batch[vi];
        if (cand && cand.kind === "vec3" && cand.bytes && isReasonableCoord(cand.x, cand.y, cand.z)) {
          updateTrackedSubPosition(vid, cand);
          break;
        }
      }
    }
    selectBestPlayerPosition();
  }

  function buildPosBytesWithOffset() {
    if (STATE.lastPosBytes && STATE.lastPosBytes.length === 12) {
      var copy = STATE.lastPosBytes.slice();
      var dv = new DataView(copy.buffer, copy.byteOffset, 12);
      var curX = dv.getFloat32(0, false);
      var curY = dv.getFloat32(4, false);
      var curZ = dv.getFloat32(8, false);
      if (isReasonableCoord(curX, curY, curZ)) {
        if (STATE.spawnOffsetMode > 0) {
          dv.setFloat32(4, curY + (STATE.spawnOffsetMode === 2 ? 2.5 : 1.0), false);
        }
        return Array.prototype.slice.call(copy);
      }
    }
    // Fallback lobby height if player position packet hasn't arrived yet
    var b = new ArrayBuffer(12);
    var v = new DataView(b);
    v.setFloat32(0, 0, false);
    v.setFloat32(4, STATE.spawnOffsetMode === 2 ? 3.0 : 1.5, false);
    v.setFloat32(8, 0, false);
    return Array.prototype.slice.call(new Uint8Array(b));
  }

  function getServerTimeBytes() {
    if (STATE.serverTimeBytes && STATE.serverTimeBytes.length > 0) {
      return Array.prototype.slice.call(STATE.serverTimeBytes);
    }
    var tmp = [0x09];
    writeCompressedInt((Date.now() & 0x7fffffff) | 0, tmp);
    return tmp;
  }

  function buildInstantiateBodyEntries(prefabName, viewId, posArr, timeArr) {
    var entries = [0xf5, 0x15, 0x05, 0x22];
    writeCompressedString(prefabName, entries);
    entries.push(0x03, 0x01, 0xd6, 0x0c);
    for (var i = 0; i < 12; i++) entries.push(posArr[i]);
    entries.push(0x03, 0x02, 0xd1, 0x10, 0x00,0x00,0x00,0x00, 0x00,0x00,0x00,0x00, 0x00,0x00,0x00,0x00, 0x3f,0x80,0x00,0x00);
    entries.push(0x03, 0x06);
    for (var t = 0; t < timeArr.length; t++) entries.push(timeArr[t]);
    entries.push(0x03, 0x07);
    writeIntParam(viewId, entries);
    return entries;
  }

  function buildInstantiatePacket(prefabName, viewId, posOverrideArr) {
    var posArr = (posOverrideArr && posOverrideArr.length === 12) ? posOverrideArr : buildPosBytesWithOffset();
    var body = buildInstantiateBodyEntries(prefabName, viewId, posArr, getServerTimeBytes());
    var out = [0xf3, 0x02, 0xfd, 0x03, 0xf7, 0x03, 0x04, 0xf4, 0x03, 0xca];
    return new Uint8Array(out.concat(body));
  }

  function buildLocalInstantiateEvent(actorNr, prefabName, viewId, posOverrideArr) {
    var posArr = (posOverrideArr && posOverrideArr.length === 12) ? posOverrideArr : buildPosBytesWithOffset();
    var body = buildInstantiateBodyEntries(prefabName, viewId, posArr, getServerTimeBytes());
    var out = [0xf3, 0x04, 0xca, 0x02].concat(body);
    out.push(0xfe);
    writeIntParam(actorNr, out);
    return new Uint8Array(out);
  }

  function spawnPrefab(prefabName) {
    if (!prefabName) return;
    if (!STATE.gameSockets || STATE.gameSockets.length === 0 || !STATE.actorNr) {
      showToast("Connect to a room first to spawn!");
      return;
    }
    var newVid = STATE.actorNr * 1000 + (STATE.spawnOffset++);
    if (STATE.spawnOffset > 980) STATE.spawnOffset = 25;
    STATE.spawnedViewIds[newVid] = true;
    var pkt = buildInstantiatePacket(prefabName, newVid);
    var localEv = buildLocalInstantiateEvent(STATE.actorNr, prefabName, newVid);
    STATE.gameSockets.forEach(function(ws) {
      try {
        if (ws && ws.readyState === 1) {
          var sender = ws.__laoOrigSend || ws.send;
          sender.call(ws, pkt);
          dispatchLocalEventOnce(ws, localEv);
        }
      } catch(e) {}
    });
    showToast("Spawned " + prefabName + " (ViewID " + newVid + ")");
  }

  function dispatchLocalEventOnce(ws, evPkt) {
    if (!ws || ws.readyState !== 1 || !STATE.playerSpawned || !STATE.actorNr) return;
    try {
      var handler = ws.__laoUnityOnMessage || ws.onmessage;
      if (typeof handler === "function") {
        handler.call(ws, new MessageEvent("message", { data: evPkt.buffer.slice(0) }));
      }
    } catch(e) {}
  }

  function applyAllPlayersOverride(nameOrNull, colorOrNull, sendRpc) {
    var targetSockets = STATE.gameSockets;
    var actorSet = {};
    Object.keys(STATE.playersMap).forEach(function(k) { var n = Number(k); if (n > 0) actorSet[n] = true; });
    Object.keys(STATE.playerViewIds).forEach(function(k) { var n = Number(k); if (n > 0) actorSet[n] = true; });
    if (STATE.actorNr > 0) actorSet[STATE.actorNr] = true;
    var actors = Object.keys(actorSet).map(Number);

    var sentCount = 0;
    actors.forEach(function(nr) {
      if (nameOrNull !== null) STATE.playersMap[nr] = nameOrNull;
      var netSetPkt = buildSetPropertiesPartialPacket(nr, nameOrNull, colorOrNull);
      var ev = buildLocalPropertiesChangedPartialEvent(nr, nameOrNull, colorOrNull);
      var vid = nr === STATE.actorNr ? (STATE.viewId || nr * 1000 + 1) : (STATE.playerViewIds[nr] || nr * 1000 + 1);
      var netRpcPkt = (sendRpc !== false && vid > 0) ? buildRefreshRpcPacket(vid) : null;
      var rpcEv = (sendRpc !== false && vid > 0) ? buildLocalRefreshRpcEvent(nr, vid) : null;
      if (targetSockets && targetSockets.length > 0 && netSetPkt) {
        targetSockets.forEach(function(ws) {
          if (ws && ws.readyState === 1) {
            var sender = ws.__laoOrigSend || ws.send;
            try { sender.call(ws, netSetPkt); sentCount++; } catch(e) {}
            if (netRpcPkt && STATE.playerSpawned) {
              try { sender.call(ws, netRpcPkt); } catch(e) {}
            }
            if (ev) dispatchLocalEventOnce(ws, ev);
            if (rpcEv) dispatchLocalEventOnce(ws, rpcEv);
          }
        });
      }
    });
    if (sentCount > 0) {
      STATE.lastAllPlayersServerStatus = "Sent Op 252 + Refresh RPC to " + actors.length + " player(s)";
    }
    updateLeaderboardUI();
    return actors.length;
  }

  function restoreAllPlayersOriginalNames() {
    var targetSockets = STATE.gameSockets;
    Object.keys(STATE.playersOriginalMap).forEach(function(k) {
      var nr = Number(k);
      if (nr > 0 && nr !== STATE.actorNr) {
        var origName = STATE.playersOriginalMap[k];
        STATE.playersMap[nr] = origName;
        var netSetPkt = buildSetPropertiesPartialPacket(nr, origName, null);
        var ev = buildLocalPropertiesChangedPartialEvent(nr, origName, null);
        var vid = STATE.playerViewIds[nr] || nr * 1000 + 1;
        var netRpcPkt = vid > 0 ? buildRefreshRpcPacket(vid) : null;
        var rpcEv = vid > 0 ? buildLocalRefreshRpcEvent(nr, vid) : null;
        if (targetSockets && targetSockets.length > 0 && netSetPkt) {
          targetSockets.forEach(function(ws) {
            if (ws && ws.readyState === 1) {
              var sender = ws.__laoOrigSend || ws.send;
              try { sender.call(ws, netSetPkt); } catch(e) {}
              if (netRpcPkt && STATE.playerSpawned) {
                try { sender.call(ws, netRpcPkt); } catch(e) {}
              }
              if (ev) dispatchLocalEventOnce(ws, ev);
              if (rpcEv) dispatchLocalEventOnce(ws, rpcEv);
            }
          });
        }
      }
    });
    STATE.lastAllPlayersServerStatus = "";
    updateLeaderboardUI();
  }

  function broadcastNetwork(name, color, sendRpc) {
    if (STATE.actorNr > 0) {
      STATE.playersMap[STATE.actorNr] = name;
    }
    var targetSockets = STATE.gameSockets;
    if (!targetSockets || targetSockets.length === 0 || !STATE.actorNr) {
      updateStatusUI();
      updateLeaderboardUI();
      notifyParent();
      return;
    }

    var vid = STATE.viewId || (STATE.actorNr * 1000 + 1);
    var setPropPkt = buildSetPropertiesPacket(STATE.actorNr, name, color);
    var localEvPkt = buildLocalPropertiesChangedEvent(STATE.actorNr, name, color);
    var rpcPkt = (sendRpc !== false && STATE.playerSpawned && vid > 0) ? buildRefreshRpcPacket(vid) : null;

    targetSockets.forEach(function(ws) {
      try {
        if (ws && ws.readyState === 1) {
          var sender = ws.__laoOrigSend || ws.send;
          sender.call(ws, setPropPkt);
          dispatchLocalEventOnce(ws, localEvPkt);
          if (rpcPkt) sender.call(ws, rpcPkt);
        }
      } catch(e) {}
    });

    updateStatusUI();
    updateLeaderboardUI();
    notifyParent();
  }

  function getLeaderboardList() {
    var keys = Object.keys(STATE.playersMap);
    if (keys.length === 0 && STATE.actorNr > 0) {
      STATE.playersMap[STATE.actorNr] = STATE.name;
      keys = [String(STATE.actorNr)];
    }
    return keys.map(function(k) {
      return "[" + k + "] " + STATE.playersMap[k];
    });
  }

  function notifyParent() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "studymath:lethal-ape-state",
          currentPage: STATE.currentPage,
          userName: STATE.userName,
          name: STATE.name,
          color: STATE.color,
          colorMode: STATE.colorMode,
          redValue: STATE.redValue,
          greenValue: STATE.greenValue,
          blueValue: STATE.blueValue,
          isRgbNameActive: STATE.isRgbNameActive,
          nameLag: STATE.nameLag,
          nameLagIn: STATE.nameLagIn,
          lagNames: STATE.lagNames,
          isRainbowOn: STATE.isRainbowOn,
          rainbowBrightness: STATE.rainbowBrightness,
          isStrobeOn: STATE.isStrobeOn,
          strobeSpeed: STATE.strobeSpeed,
          strobeMode: STATE.strobeMode,
          prefabs: STATE.prefabs,
          prefabSpamStates: STATE.prefabSpamStates,
          spawnOffsetMode: STATE.spawnOffsetMode,
          cameras: STATE.cameras,
          currentCamera: STATE.currentCamera,
          soundClips: STATE.soundClips,
          customClips: STATE.customClips.map(function(c) { return { id: c.id, name: c.name }; }),
          soundLoop: STATE.soundLoop,
          soundVolume: STATE.soundVolume,
          micVolume: STATE.micVolume,
          monitorSounds: STATE.monitorSounds,
          monitorVoice: STATE.monitorVoice,
          voicePreset: STATE.voicePreset,
          pitchSemitones: STATE.pitchSemitones,
          audioLevel: STATE.audioLevel,
          activeClipName: STATE.activeClipName,
          leaderboard: getLeaderboardList(),
          allPlayersNameOverride: STATE.allPlayersNameOverride,
          allPlayersColorOverride: STATE.allPlayersColorOverride,
          applyEffectsToAll: STATE.applyEffectsToAll,
          lastAllPlayersServerStatus: STATE.lastAllPlayersServerStatus,
          masterClientId: STATE.masterClientId,
          playersCount: Math.max(STATE.countOfPlayers, Object.keys(STATE.playersMap).length),
          actorNr: STATE.actorNr,
          viewId: STATE.viewId,
          connected: STATE.gameSockets.length > 0,
          micActive: STATE.micActive,
          micMuted: STATE.micMuted
        }, "*");
      }
    } catch(e) {}
  }

  // =========================================================
  // INDEXEDDB PERSISTENT CUSTOM SOUNDBOARD LIBRARY
  // =========================================================
  var MEM_CLIP_BUFFERS = {};
  var CLIP_DB_NAME = "lao_soundboard_db";
  var CLIP_STORE = "clips";

  function openClipDb(cb) {
    try {
      if (!window.indexedDB) { cb(null); return; }
      var req = window.indexedDB.open(CLIP_DB_NAME, 1);
      req.onupgradeneeded = function(e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(CLIP_STORE)) {
          db.createObjectStore(CLIP_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = function(e) { cb(e.target.result); };
      req.onerror = function() { cb(null); };
    } catch(e) { cb(null); }
  }

  function loadCustomClipsFromDb() {
    openClipDb(function(db) {
      if (!db) return;
      try {
        var tx = db.transaction(CLIP_STORE, "readonly");
        var store = tx.objectStore(CLIP_STORE);
        var req = store.getAll();
        req.onsuccess = function(e) {
          var rows = e.target.result || [];
          STATE.customClips = rows.map(function(r) {
            if (r.buffer) MEM_CLIP_BUFFERS[r.id] = r.buffer;
            return { id: r.id, name: r.name, mimeType: r.mimeType || "audio/mpeg" };
          });
          renderCustomClipsUI();
          notifyParent();
        };
      } catch(e) {}
    });
  }

  function saveCustomClipToDb(rec, cb) {
    MEM_CLIP_BUFFERS[rec.id] = rec.buffer;
    openClipDb(function(db) {
      if (!db) { if (cb) cb(); return; }
      try {
        var tx = db.transaction(CLIP_STORE, "readwrite");
        tx.objectStore(CLIP_STORE).put(rec);
        tx.oncomplete = function() { if (cb) cb(); };
        tx.onerror = function() { if (cb) cb(); };
      } catch(e) { if (cb) cb(); }
    });
  }

  function deleteCustomClipFromDb(id, cb) {
    delete MEM_CLIP_BUFFERS[id];
    openClipDb(function(db) {
      if (!db) { if (cb) cb(); return; }
      try {
        var tx = db.transaction(CLIP_STORE, "readwrite");
        tx.objectStore(CLIP_STORE).delete(id);
        tx.oncomplete = function() { if (cb) cb(); };
        tx.onerror = function() { if (cb) cb(); };
      } catch(e) { if (cb) cb(); }
    });
  }

  function guessAudioMime(rawName, providedMime) {
    if (providedMime && providedMime.indexOf("audio/") === 0) return providedMime;
    var lower = String(rawName || "").toLowerCase();
    if (lower.endsWith(".wav")) return "audio/wav";
    if (lower.endsWith(".ogg")) return "audio/ogg";
    if (lower.endsWith(".m4a")) return "audio/mp4";
    if (lower.endsWith(".aac")) return "audio/aac";
    if (lower.endsWith(".flac")) return "audio/flac";
    if (lower.endsWith(".webm")) return "audio/webm";
    return "audio/mpeg";
  }

  function addCustomClipData(rawName, mimeType, arrayBuf, autoPlay) {
    if (!arrayBuf || !arrayBuf.byteLength) {
      showToast("Audio file is empty");
      return;
    }
    var cleanName = String(rawName || "Custom Sound").trim() || "Custom Sound";
    var resolvedMime = guessAudioMime(cleanName, mimeType);
    var id = "c_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
    var copyForStore = arrayBuf.slice(0);
    // Save raw bytes immediately so VBR MP3 / M4A / AAC files are never dropped if decodeAudioData rejects
    MEM_CLIP_BUFFERS[id] = copyForStore;
    var rec = { id: id, name: cleanName, mimeType: resolvedMime, buffer: copyForStore };
    STATE.customClips.push({ id: id, name: cleanName, mimeType: resolvedMime });
    renderCustomClipsUI();
    notifyParent();
    saveCustomClipToDb(rec, function() {
      showToast("Saved sound: " + cleanName);
      if (autoPlay !== false) playCustomClipById(id);
    });
  }

  function removeCustomClipById(id) {
    STATE.customClips = STATE.customClips.filter(function(c) { return c.id !== id; });
    deleteCustomClipFromDb(id, function() {
      renderCustomClipsUI();
      notifyParent();
      showToast("Removed custom sound");
    });
  }

  // =========================================================
  // REAL-TIME AUDIO ENGINE (VOICE CHANGER + SOUNDBOARD + MONITOR)
  // =========================================================
  function makeDistortionCurve(amount) {
    var k = typeof amount === "number" ? amount : 50;
    var n = 1024;
    var curve = new Float32Array(n);
    var deg = Math.PI / 180;
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  function createReverbImpulse(ctx, seconds, decay) {
    var rate = ctx.sampleRate || 44100;
    var len = Math.max(1, Math.floor(rate * seconds));
    var impulse = ctx.createBuffer(2, len, rate);
    for (var ch = 0; ch < 2; ch++) {
      var data = impulse.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return impulse;
  }

  function createNoiseBuffer(ctx, seconds) {
    var rate = ctx.sampleRate || 44100;
    var len = Math.max(1, Math.floor(rate * seconds));
    var buf = ctx.createBuffer(1, len, rate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function createPitchShifterNode(ctx, semitonesRef) {
    var bufSize = 4096;
    var winSize = 2048;
    var ring = new Float32Array(bufSize);
    var writePos = 0;
    var ph1 = 0;
    var ph2 = 0.5;
    var sp = ctx.createScriptProcessor(1024, 1, 1);
    sp.onaudioprocess = function(ev) {
      var inp = ev.inputBuffer.getChannelData(0);
      var out = ev.outputBuffer.getChannelData(0);
      var semi = semitonesRef.value;
      var ratio = Math.pow(2, semi / 12);
      var step = (1 - ratio) / winSize;
      for (var i = 0; i < inp.length; i++) {
        ring[writePos] = inp[i];
        if (Math.abs(semi) < 0.05) {
          out[i] = inp[i];
        } else {
          var d1 = ph1 * winSize;
          var d2 = ph2 * winSize;
          var idx1 = (writePos - d1 + bufSize) % bufSize;
          var idx2 = (writePos - d2 + bufSize) % bufSize;
          var i1 = idx1 | 0;
          var f1 = idx1 - i1;
          var s1 = ring[i1] * (1 - f1) + ring[(i1 + 1) % bufSize] * f1;
          var i2 = idx2 | 0;
          var f2 = idx2 - i2;
          var s2 = ring[i2] * (1 - f2) + ring[(i2 + 1) % bufSize] * f2;
          var w1 = 0.5 * (1 - Math.cos(2 * Math.PI * ph1));
          var w2 = 0.5 * (1 - Math.cos(2 * Math.PI * ph2));
          out[i] = s1 * w1 + s2 * w2;
          ph1 += step;
          ph2 += step;
          if (ph1 < 0) ph1 += 1;
          if (ph1 >= 1) ph1 -= 1;
          if (ph2 < 0) ph2 += 1;
          if (ph2 >= 1) ph2 -= 1;
        }
        writePos = (writePos + 1) % bufSize;
      }
    };
    return sp;
  }

  var PITCH_REF = { value: 0 };

  function ensureAudioEngine() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!STATE.audioCtx) {
      STATE.audioCtx = new Ctx();
    }
    var ctx = STATE.audioCtx;
    if (ctx.state === "suspended") {
      try { ctx.resume().catch(function(){}); } catch(e) {}
    }
    if (!STATE.soundBus) {
      var voiceIn = ctx.createGain();
      var voiceOut = ctx.createGain();
      var voiceMon = ctx.createGain();
      var soundBus = ctx.createGain();
      var soundMon = ctx.createGain();
      var limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 12;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.12;
      var analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      var dest = null;
      try {
        if (typeof ctx.createMediaStreamDestination === "function") {
          dest = ctx.createMediaStreamDestination();
        }
      } catch(e) {}

      voiceOut.gain.value = STATE.micMuted ? 0 : STATE.micVolume;
      voiceMon.gain.value = STATE.monitorVoice ? 1 : 0;
      soundBus.gain.value = STATE.soundVolume;
      soundMon.gain.value = STATE.monitorSounds ? 1 : 0;

      // Output bus routing: BOTH voice changer & soundboard go to limiter -> mixDest (Photon Voice) + monitor (speakers)
      voiceOut.connect(limiter);
      soundBus.connect(limiter);
      if (dest) limiter.connect(dest);
      limiter.connect(analyser);

      // Independent monitor toggles so you can hear sounds AND/OR hear yourself
      voiceOut.connect(voiceMon);
      voiceMon.connect(ctx.destination);
      soundBus.connect(soundMon);
      soundMon.connect(ctx.destination);

      STATE.voiceInputGain = voiceIn;
      STATE.voiceOutGain = voiceOut;
      STATE.voiceMonitorGain = voiceMon;
      STATE.soundBus = soundBus;
      STATE.clipGain = soundBus;
      STATE.soundMonitorGain = soundMon;
      STATE.soundLimitNode = limiter;
      STATE.mixDest = dest;
      STATE.analyser = analyser;

      rebuildVoiceChain();
      startMeterLoop();
    }
    return ctx;
  }

  function startMeterLoop() {
    if (STATE.meterInterval) return;
    var data = new Uint8Array(128);
    STATE.meterInterval = setInterval(function() {
      if (!STATE.analyser) return;
      try {
        STATE.analyser.getByteTimeDomainData(data);
        var sum = 0;
        for (var i = 0; i < data.length; i++) {
          var v = (data[i] - 128) / 128;
          sum += v * v;
        }
        var rms = Math.sqrt(sum / data.length);
        var pct = Math.max(0, Math.min(100, Math.round(rms * 340)));
        STATE.audioLevel = pct;
        var bar = document.getElementById("__lao_audio_bar");
        if (bar) {
          bar.style.width = pct + "%";
          bar.style.background = pct > 75 ? "#ef4444" : pct > 35 ? "#f59e0b" : "#22c55e";
        }
        var modal = document.getElementById("__lao_modal");
        if (modal && modal.style.display === "flex" && STATE.currentPage === 6) {
          notifyParent();
        } else if (pct > 2 && STATE.currentPage === 6) {
          notifyParent();
        }
      } catch(e) {}
    }, 90);
  }

  function updateAudioGains() {
    var ctx = STATE.audioCtx;
    if (!ctx) return;
    var now = ctx.currentTime;
    if (STATE.voiceOutGain) {
      STATE.voiceOutGain.gain.setValueAtTime(STATE.micMuted ? 0 : STATE.micVolume, now);
    }
    if (STATE.voiceMonitorGain) {
      STATE.voiceMonitorGain.gain.setValueAtTime(STATE.monitorVoice ? 1 : 0, now);
    }
    if (STATE.soundBus) {
      STATE.soundBus.gain.setValueAtTime(STATE.soundVolume, now);
    }
    if (STATE.soundMonitorGain) {
      STATE.soundMonitorGain.gain.setValueAtTime(STATE.monitorSounds ? 1 : 0, now);
    }
  }

  function rebuildVoiceChain() {
    var ctx = STATE.audioCtx;
    var input = STATE.voiceInputGain;
    var output = STATE.voiceOutGain;
    if (!ctx || !input || !output) return;

    // Teardown previous intermediate DSP nodes
    try { input.disconnect(); } catch(e) {}
    (STATE.voiceStopFns || []).forEach(function(fn) { try { fn(); } catch(e) {} });
    (STATE.voiceChainNodes || []).forEach(function(n) { try { n.disconnect(); } catch(e) {} });
    STATE.voiceChainNodes = [];
    STATE.voiceStopFns = [];

    var track = function(node) { STATE.voiceChainNodes.push(node); return node; };
    var preset = STATE.voicePreset || "normal";
    PITCH_REF.value = Number(STATE.pitchSemitones) || 0;

    var head = input;
    var addStage = function(node) {
      head.connect(node);
      head = node;
      return track(node);
    };

    // Always attach real-time pitch shifter when semitones != 0
    if (Math.abs(PITCH_REF.value) >= 0.1 && typeof ctx.createScriptProcessor === "function") {
      var pitchNode = createPitchShifterNode(ctx, PITCH_REF);
      addStage(pitchNode);
    }

    if (preset === "chipmunk") {
      var hi = ctx.createBiquadFilter();
      hi.type = "highshelf";
      hi.frequency.value = 1800;
      hi.gain.value = 5;
      addStage(hi);
    } else if (preset === "deep") {
      var lo = ctx.createBiquadFilter();
      lo.type = "lowshelf";
      lo.frequency.value = 180;
      lo.gain.value = 6;
      addStage(lo);
    } else if (preset === "monster") {
      var mLo = ctx.createBiquadFilter();
      mLo.type = "lowshelf";
      mLo.frequency.value = 150;
      mLo.gain.value = 8;
      var mSat = ctx.createWaveShaper();
      mSat.curve = makeDistortionCurve(35);
      addStage(mLo);
      addStage(mSat);
    } else if (preset === "robot") {
      var rCarrier = ctx.createOscillator();
      rCarrier.type = "sine";
      rCarrier.frequency.value = 65;
      var rMod = track(ctx.createGain());
      rMod.gain.value = 0;
      rCarrier.connect(rMod.gain);
      rCarrier.start();
      STATE.voiceStopFns.push(function() { rCarrier.stop(); rCarrier.disconnect(); });
      var rBp = ctx.createBiquadFilter();
      rBp.type = "bandpass";
      rBp.frequency.value = 1100;
      rBp.Q.value = 0.8;
      var rComb = track(ctx.createDelay(0.1));
      rComb.delayTime.value = 0.014;
      var rFb = track(ctx.createGain());
      rFb.gain.value = 0.35;
      var rMix = track(ctx.createGain());
      rMix.gain.value = 1.6;
      head.connect(rMod);
      rMod.connect(rBp);
      rBp.connect(rMix);
      rBp.connect(rComb);
      rComb.connect(rFb);
      rFb.connect(rComb);
      rComb.connect(rMix);
      track(rBp);
      head = rMix;
    } else if (preset === "alien") {
      var aCarrier = ctx.createOscillator();
      aCarrier.type = "sine";
      aCarrier.frequency.value = 95;
      var aLfo = ctx.createOscillator();
      aLfo.type = "sine";
      aLfo.frequency.value = 5.5;
      var aLfoGain = track(ctx.createGain());
      aLfoGain.gain.value = 28;
      aLfo.connect(aLfoGain);
      aLfoGain.connect(aCarrier.frequency);
      var aMod = track(ctx.createGain());
      aMod.gain.value = 0;
      aCarrier.connect(aMod.gain);
      aCarrier.start();
      aLfo.start();
      STATE.voiceStopFns.push(function() { aCarrier.stop(); aCarrier.disconnect(); aLfo.stop(); aLfo.disconnect(); });
      var aBoost = track(ctx.createGain());
      aBoost.gain.value = 1.5;
      head.connect(aMod);
      aMod.connect(aBoost);
      head = aBoost;
    } else if (preset === "radio") {
      var hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 480;
      var lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2600;
      var sh = ctx.createWaveShaper();
      sh.curve = makeDistortionCurve(70);
      var rg = ctx.createGain();
      rg.gain.value = 1.15;
      addStage(hp);
      addStage(lp);
      addStage(sh);
      addStage(rg);
    } else if (preset === "echo") {
      var eDry = track(ctx.createGain());
      eDry.gain.value = 0.85;
      var eWet = track(ctx.createGain());
      eWet.gain.value = 0.55;
      var eDel = track(ctx.createDelay(1.0));
      eDel.delayTime.value = 0.25;
      var eLp = track(ctx.createBiquadFilter());
      eLp.type = "lowpass";
      eLp.frequency.value = 1900;
      var eFb = track(ctx.createGain());
      eFb.gain.value = 0.48;
      var eOut = track(ctx.createGain());
      eOut.gain.value = 1.0;
      head.connect(eDry);
      eDry.connect(eOut);
      head.connect(eDel);
      eDel.connect(eLp);
      eLp.connect(eFb);
      eFb.connect(eDel);
      eLp.connect(eWet);
      eWet.connect(eOut);
      head = eOut;
    } else if (preset === "reverb") {
      var rvDry = track(ctx.createGain());
      rvDry.gain.value = 0.72;
      var rvWet = track(ctx.createGain());
      rvWet.gain.value = 0.65;
      var conv = track(ctx.createConvolver());
      conv.buffer = createReverbImpulse(ctx, 2.2, 2.6);
      var rvOut = track(ctx.createGain());
      rvOut.gain.value = 1.0;
      head.connect(rvDry);
      rvDry.connect(rvOut);
      head.connect(conv);
      conv.connect(rvWet);
      rvWet.connect(rvOut);
      head = rvOut;
    } else if (preset === "bass") {
      var bShelf = ctx.createBiquadFilter();
      bShelf.type = "lowshelf";
      bShelf.frequency.value = 130;
      bShelf.gain.value = 14;
      var bPre = ctx.createGain();
      bPre.gain.value = 2.0;
      var bClip = ctx.createWaveShaper();
      bClip.curve = makeDistortionCurve(110);
      var bPost = ctx.createGain();
      bPost.gain.value = 0.75;
      addStage(bShelf);
      addStage(bPre);
      addStage(bClip);
      addStage(bPost);
    }

    head.connect(output);
    updateAudioGains();
  }

  function presetDefaultPitch(preset) {
    if (preset === "chipmunk") return 7;
    if (preset === "deep") return -5;
    if (preset === "monster") return -9;
    if (preset === "alien") return 3;
    return 0;
  }

  function attachMicStreamToEngine(rawStream) {
    var ctx = ensureAudioEngine();
    if (!ctx || !rawStream || !rawStream.getAudioTracks || rawStream.getAudioTracks().length === 0) return rawStream;
    try {
      if (STATE.micSourceNode) {
        try { STATE.micSourceNode.disconnect(); } catch(e) {}
      }
      STATE.rawMicStream = rawStream;
      STATE.micStream = rawStream;
      STATE.micActive = true;
      var src = ctx.createMediaStreamSource(rawStream);
      STATE.micSourceNode = src;
      src.connect(STATE.voiceInputGain);
      updateAudioGains();
      notifyParent();
      if (STATE.mixDest && STATE.mixDest.stream && STATE.mixDest.stream.getAudioTracks().length > 0) {
        return STATE.mixDest.stream;
      }
    } catch(e) {}
    return rawStream;
  }

  function ensureMicLive(onReady) {
    if (STATE.rawMicStream && STATE.rawMicStream.getAudioTracks && STATE.rawMicStream.getAudioTracks().some(function(t) { return t.readyState === "live"; })) {
      ensureAudioEngine();
      if (onReady) onReady(true);
      return;
    }
    var fn = STATE.origGetUserMedia || (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices));
    if (!fn) {
      showToast("Microphone API unavailable in this browser");
      if (onReady) onReady(false);
      return;
    }
    fn({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).catch(function() {
      return fn({ audio: true });
    }).then(function(stream) {
      if (stream) {
        attachMicStreamToEngine(stream);
        showToast("Mic active — Voice Changer ready!");
        if (onReady) onReady(true);
      } else {
        if (onReady) onReady(false);
      }
    }).catch(function() {
      showToast("Allow microphone access to test voice changer");
      if (onReady) onReady(false);
    });
  }

  function stopVoiceClip() {
    STATE.activeClipName = "";
    (STATE.activeOscNodes || []).forEach(function(n) {
      try { if (typeof n.stop === "function") n.stop(); } catch(e) {}
      try { n.disconnect(); } catch(e) {}
    });
    STATE.activeOscNodes = [];
    try {
      if (STATE.activeBufferSource) {
        STATE.activeBufferSource.stop();
        STATE.activeBufferSource.disconnect();
        STATE.activeBufferSource = null;
      }
    } catch(e) {}
    try {
      if (STATE.activeMediaEl) {
        STATE.activeMediaEl.pause();
        STATE.activeMediaEl.removeAttribute("src");
        STATE.activeMediaEl.load();
        STATE.activeMediaEl = null;
      }
    } catch(e) {}
    try {
      if (STATE.activeMediaUrl) {
        URL.revokeObjectURL(STATE.activeMediaUrl);
        STATE.activeMediaUrl = null;
      }
    } catch(e) {}
    updateAudioGains();
    notifyParent();
  }

  function playWithMediaElementFallback(rawBuf, meta, ctx) {
    try {
      var mime = guessAudioMime(meta.name, meta.mimeType);
      var blob = new Blob([rawBuf], { type: mime });
      var url = URL.createObjectURL(blob);
      var audioEl = new Audio(url);
      audioEl.loop = Boolean(STATE.soundLoop);
      audioEl.crossOrigin = "anonymous";
      STATE.activeMediaEl = audioEl;
      STATE.activeMediaUrl = url;
      STATE.activeClipName = meta.name;

      var routed = false;
      try {
        if (ctx && STATE.soundBus && typeof ctx.createMediaElementSource === "function") {
          var mediaSrc = ctx.createMediaElementSource(audioEl);
          mediaSrc.connect(STATE.soundBus);
          routed = true;
        }
      } catch(e) { routed = false; }
      if (!routed) {
        audioEl.volume = Math.max(0, Math.min(1, STATE.soundVolume));
      }

      audioEl.onended = function() {
        if (STATE.activeMediaEl === audioEl) {
          stopVoiceClip();
        }
      };
      audioEl.onerror = function() {
        if (STATE.activeMediaEl === audioEl) {
          stopVoiceClip();
          showToast("Unsupported audio format: " + meta.name);
        }
      };
      var p = audioEl.play();
      if (p && typeof p.catch === "function") {
        p.catch(function() {
          showToast("Tap Play again to start " + meta.name);
        });
      }
      showToast("Playing: " + meta.name + (routed ? (STATE.monitorSounds ? "" : " (Mic only)") : " (Direct)"));
      notifyParent();
    } catch(e) {
      showToast("Failed to play " + meta.name);
    }
  }

  function playCustomClipById(id) {
    stopVoiceClip();
    var meta = STATE.customClips.find(function(c) { return c.id === id; });
    if (!meta) return;
    var ctx = ensureAudioEngine();

    var decodeAndPlay = function(rawBuf) {
      if (!rawBuf) { showToast("Sound buffer missing"); return; }
      if (!ctx || typeof ctx.decodeAudioData !== "function") {
        playWithMediaElementFallback(rawBuf, meta, ctx);
        return;
      }
      try {
        ctx.decodeAudioData(rawBuf.slice(0)).then(function(decoded) {
          var src = ctx.createBufferSource();
          src.buffer = decoded;
          src.loop = Boolean(STATE.soundLoop);
          src.connect(STATE.soundBus);
          STATE.activeClipName = meta.name;
          STATE.activeBufferSource = src;
          src.onended = function() {
            if (STATE.activeBufferSource === src) {
              STATE.activeClipName = "";
              STATE.activeBufferSource = null;
              notifyParent();
            }
          };
          src.start();
          showToast("Playing: " + meta.name + (STATE.monitorSounds ? "" : " (Mic only)"));
          notifyParent();
        }).catch(function() {
          playWithMediaElementFallback(rawBuf, meta, ctx);
        });
      } catch(e) {
        playWithMediaElementFallback(rawBuf, meta, ctx);
      }
    };

    if (MEM_CLIP_BUFFERS[id]) {
      decodeAndPlay(MEM_CLIP_BUFFERS[id]);
    } else {
      openClipDb(function(db) {
        if (!db) return;
        try {
          var req = db.transaction(CLIP_STORE, "readonly").objectStore(CLIP_STORE).get(id);
          req.onsuccess = function(e) {
            var r = e.target.result;
            if (r && r.buffer) {
              MEM_CLIP_BUFFERS[id] = r.buffer;
              decodeAndPlay(r.buffer);
            }
          };
        } catch(e) {}
      });
    }
  }

  function playVoiceClip(clipName) {
    stopVoiceClip();
    var ctx = ensureAudioEngine();
    if (!ctx) return;
    var bus = STATE.soundBus;
    var now = ctx.currentTime;
    var active = [];
    var track = function(n) { active.push(n); return n; };
    STATE.activeClipName = clipName;
    var endMs = 900;

    try {
      if (clipName === "Vine Boom") {
        // Multi-layered iconic Vine Boom: sub drop + transient punch + filtered low noise tail
        var sub = track(ctx.createOscillator());
        var subG = track(ctx.createGain());
        sub.type = "sine";
        sub.frequency.setValueAtTime(155, now);
        sub.frequency.exponentialRampToValueAtTime(32, now + 0.65);
        subG.gain.setValueAtTime(1.1, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
        sub.connect(subG); subG.connect(bus);
        sub.start(now); sub.stop(now + 1.3);

        var punch = track(ctx.createOscillator());
        var pShape = track(ctx.createWaveShaper());
        var pG = track(ctx.createGain());
        punch.type = "triangle";
        punch.frequency.setValueAtTime(220, now);
        punch.frequency.exponentialRampToValueAtTime(48, now + 0.25);
        pShape.curve = makeDistortionCurve(80);
        pG.gain.setValueAtTime(0.65, now);
        pG.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        punch.connect(pShape); pShape.connect(pG); pG.connect(bus);
        punch.start(now); punch.stop(now + 0.5);

        var noise = track(ctx.createBufferSource());
        noise.buffer = createNoiseBuffer(ctx, 0.35);
        var nLp = track(ctx.createBiquadFilter());
        nLp.type = "lowpass"; nLp.frequency.setValueAtTime(420, now);
        nLp.frequency.exponentialRampToValueAtTime(80, now + 0.3);
        var nG = track(ctx.createGain());
        nG.gain.setValueAtTime(0.55, now);
        nG.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        noise.connect(nLp); nLp.connect(nG); nG.connect(bus);
        noise.start(now); noise.stop(now + 0.35);
        endMs = 1300;
      } else if (clipName === "Airhorn") {
        // Classic MLG triple-hit airhorn chord
        var freqs = [415, 523, 622, 830];
        var hits = [[0, 0.11], [0.15, 0.11], [0.3, 0.62]];
        var hornFilt = track(ctx.createBiquadFilter());
        hornFilt.type = "bandpass"; hornFilt.frequency.value = 1150; hornFilt.Q.value = 0.7;
        hornFilt.connect(bus);
        hits.forEach(function(h) {
          var t0 = now + h[0], dur = h[1];
          freqs.forEach(function(f, idx) {
            var o = track(ctx.createOscillator());
            var g = track(ctx.createGain());
            o.type = "sawtooth";
            o.frequency.setValueAtTime(f + (idx % 2 === 0 ? 3 : -3), t0);
            g.gain.setValueAtTime(0.001, t0);
            g.gain.linearRampToValueAtTime(0.24, t0 + 0.015);
            g.gain.setValueAtTime(0.22, t0 + dur - 0.03);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
            o.connect(g); g.connect(hornFilt);
            o.start(t0); o.stop(t0 + dur + 0.02);
          });
        });
        endMs = 980;
      } else if (clipName === "Siren") {
        var sOsc = track(ctx.createOscillator());
        var sOsc2 = track(ctx.createOscillator());
        var sG = track(ctx.createGain());
        sOsc.type = "sawtooth"; sOsc2.type = "triangle";
        sOsc.frequency.setValueAtTime(640, now);
        sOsc.frequency.linearRampToValueAtTime(1260, now + 0.42);
        sOsc.frequency.linearRampToValueAtTime(640, now + 0.84);
        sOsc.frequency.linearRampToValueAtTime(1260, now + 1.26);
        sOsc2.frequency.setValueAtTime(645, now);
        sOsc2.frequency.linearRampToValueAtTime(1266, now + 0.42);
        sOsc2.frequency.linearRampToValueAtTime(645, now + 0.84);
        sOsc2.frequency.linearRampToValueAtTime(1266, now + 1.26);
        var sFilt = track(ctx.createBiquadFilter());
        sFilt.type = "lowpass"; sFilt.frequency.value = 2200;
        sG.gain.setValueAtTime(0.32, now);
        sG.gain.exponentialRampToValueAtTime(0.001, now + 1.38);
        sOsc.connect(sFilt); sOsc2.connect(sFilt); sFilt.connect(sG); sG.connect(bus);
        sOsc.start(now); sOsc2.start(now);
        sOsc.stop(now + 1.42); sOsc2.stop(now + 1.42);
        endMs = 1420;
      } else if (clipName === "Bass Drop") {
        var bRiser = track(ctx.createOscillator());
        var bRG = track(ctx.createGain());
        bRiser.type = "sine";
        bRiser.frequency.setValueAtTime(90, now);
        bRiser.frequency.exponentialRampToValueAtTime(340, now + 0.25);
        bRiser.frequency.exponentialRampToValueAtTime(28, now + 1.45);
        var bDist = track(ctx.createWaveShaper());
        bDist.curve = makeDistortionCurve(65);
        bRG.gain.setValueAtTime(0.85, now);
        bRG.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
        bRiser.connect(bDist); bDist.connect(bRG); bRG.connect(bus);
        bRiser.start(now); bRiser.stop(now + 1.55);
        endMs = 1550;
      } else if (clipName === "Laser") {
        var l1 = track(ctx.createOscillator());
        var l2 = track(ctx.createOscillator());
        var lg = track(ctx.createGain());
        l1.type = "sawtooth"; l2.type = "square";
        l1.frequency.setValueAtTime(1600, now);
        l1.frequency.exponentialRampToValueAtTime(140, now + 0.34);
        l2.frequency.setValueAtTime(1200, now);
        l2.frequency.exponentialRampToValueAtTime(95, now + 0.34);
        lg.gain.setValueAtTime(0.32, now);
        lg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        l1.connect(lg); l2.connect(lg); lg.connect(bus);
        l1.start(now); l2.start(now); l1.stop(now + 0.4); l2.stop(now + 0.4);
        endMs = 420;
      } else if (clipName === "Bruh") {
        var br = track(ctx.createOscillator());
        var bf = track(ctx.createBiquadFilter());
        var bg = track(ctx.createGain());
        br.type = "sawtooth";
        br.frequency.setValueAtTime(145, now);
        br.frequency.linearRampToValueAtTime(102, now + 0.25);
        br.frequency.linearRampToValueAtTime(76, now + 0.58);
        bf.type = "bandpass";
        bf.frequency.setValueAtTime(520, now);
        bf.frequency.linearRampToValueAtTime(340, now + 0.55);
        bf.Q.value = 3.2;
        bg.gain.setValueAtTime(0.001, now);
        bg.gain.linearRampToValueAtTime(0.75, now + 0.04);
        bg.gain.setValueAtTime(0.65, now + 0.4);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
        br.connect(bf); bf.connect(bg); bg.connect(bus);
        br.start(now); br.stop(now + 0.72);
        endMs = 740;
      } else if (clipName === "Reverb Fart") {
        var fNoise = track(ctx.createBufferSource());
        fNoise.buffer = createNoiseBuffer(ctx, 0.55);
        var fOsc = track(ctx.createOscillator());
        fOsc.type = "sawtooth";
        fOsc.frequency.setValueAtTime(72, now);
        fOsc.frequency.exponentialRampToValueAtTime(42, now + 0.48);
        var fLfo = track(ctx.createOscillator());
        fLfo.type = "square"; fLfo.frequency.value = 28;
        var fLfoG = track(ctx.createGain()); fLfoG.gain.value = 22;
        fLfo.connect(fLfoG); fLfoG.connect(fOsc.frequency);
        var fFilt = track(ctx.createBiquadFilter());
        fFilt.type = "lowpass"; fFilt.frequency.value = 320; fFilt.Q.value = 5;
        var fConv = track(ctx.createConvolver());
        fConv.buffer = createReverbImpulse(ctx, 1.9, 2.4);
        var fG = track(ctx.createGain());
        fG.gain.setValueAtTime(0.65, now);
        fG.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        var fWet = track(ctx.createGain()); fWet.gain.value = 0.85;
        fOsc.connect(fFilt); fNoise.connect(fFilt); fFilt.connect(fG);
        fG.connect(bus); fG.connect(fConv); fConv.connect(fWet); fWet.connect(bus);
        fOsc.start(now); fLfo.start(now); fNoise.start(now);
        fOsc.stop(now + 0.52); fLfo.stop(now + 0.52); fNoise.stop(now + 0.52);
        endMs = 2100;
      } else {
        // Censor Beep
        var cb = track(ctx.createOscillator());
        var cg = track(ctx.createGain());
        cb.type = "sine";
        cb.frequency.setValueAtTime(1000, now);
        cg.gain.setValueAtTime(0.45, now);
        cg.gain.setValueAtTime(0.001, now + 0.65);
        cb.connect(cg); cg.connect(bus);
        cb.start(now); cb.stop(now + 0.68);
        endMs = 700;
      }
      STATE.activeOscNodes = active;
      setTimeout(function() {
        if (STATE.activeOscNodes === active) {
          STATE.activeClipName = "";
          STATE.activeOscNodes = [];
          notifyParent();
        }
      }, endMs);
    } catch(e) {}
    showToast("Playing: " + clipName + (STATE.monitorSounds ? "" : " (Mic only)"));
    notifyParent();
  }

  // Wrap getUserMedia: route mic cleanly through real-time Voice Changer + Soundboard mixer -> Photon Voice!
  try {
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function" && !navigator.mediaDevices.getUserMedia.__lao_wrapped) {
      var origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      STATE.origGetUserMedia = origGetUserMedia;
      var wrappedGetUserMedia = function(constraints) {
        // If user already started mic test for the voice changer, reuse the live mixed stream directly!
        var wantsAudio = !constraints || Boolean(constraints.audio);
        if (wantsAudio && STATE.mixDest && STATE.rawMicStream && STATE.rawMicStream.getAudioTracks && STATE.rawMicStream.getAudioTracks().some(function(t) { return t.readyState === "live"; })) {
          ensureAudioEngine();
          if (STATE.mixDest.stream && STATE.mixDest.stream.getAudioTracks().length > 0) {
            return Promise.resolve(STATE.mixDest.stream);
          }
        }
        return origGetUserMedia(constraints).then(function(stream) {
          stream = attachMicStreamToEngine(stream);
          var restoreFocus = function() {
            try { window.focus(); } catch(e) {}
            try {
              var c = document.getElementById("unity-canvas") || document.querySelector("canvas");
              if (c) {
                if (!c.hasAttribute("tabindex")) c.setAttribute("tabindex", "-1");
                if (typeof c.focus === "function") c.focus({ preventScroll: true });
              }
            } catch(e) {}
          };
          setTimeout(restoreFocus, 60);
          setTimeout(restoreFocus, 250);
          return stream;
        });
      };
      wrappedGetUserMedia.__lao_wrapped = true;
      navigator.mediaDevices.getUserMedia = wrappedGetUserMedia;
    }
  } catch(e) {}
  loadCustomClipsFromDb();

  function scanIncomingPlayers(u8) {
    // Extract [0x03, 0xff, 0x07, <len>, <name>] entries & update live leaderboard
    var td = new TextDecoder("utf8");
    for (var i = 3; i < u8.length - 4; i++) {
      if (u8[i] === 0x03 && u8[i + 1] === 0xff && u8[i + 2] === 0x07) {
        var p = readVarUInt(u8, i + 3);
        var len = p[0], start = p[1];
        if (len > 0 && len < 120 && start + len <= u8.length) {
          var nm = td.decode(u8.subarray(start, start + len));
          // Look ahead or behind briefly for actorNr (0xfe <int>)
          var foundActor = 0;
          for (var j = start + len; j < Math.min(u8.length - 1, start + len + 40); j++) {
            if (u8[j] === 0xfe && (u8[j + 1] === 0x0b || u8[j + 1] === 0x0d || u8[j + 1] === 0x09)) {
              foundActor = readIntAt(u8, j + 1);
              break;
            }
          }
          if (!foundActor && STATE.actorNr && u8[2] === 0xff) {
            foundActor = STATE.actorNr;
          }
          if (foundActor > 0) {
            if (foundActor !== STATE.actorNr) {
              STATE.playersOriginalMap[foundActor] = nm;
            }
            STATE.playersMap[foundActor] = STATE.allPlayersNameOverride !== null ? STATE.allPlayersNameOverride : nm;
          }
        }
      }
      // Capture spawned prefab names and remote Player ViewIDs from Event 202 (0xCA) on wire
      if (u8[2] === 0xca && u8[i] === 0x22 && u8[i + 1] === 0x07) {
        var pp = readVarUInt(u8, i + 2);
        var plen = pp[0], pstart = pp[1];
        if (plen > 2 && plen < 64 && pstart + plen <= u8.length) {
          var pName = td.decode(u8.subarray(pstart, pstart + plen));
          if (/^[A-Za-z0-9_/-]+$/.test(pName) && STATE.prefabs.indexOf(pName) === -1) {
            STATE.prefabs.push(pName);
            renderPrefabListUI();
          }
          if (pName.indexOf("PhotonVR/Player") !== -1) {
            for (var vIdx = pstart + plen; vIdx < Math.min(u8.length - 3, pstart + plen + 80); vIdx++) {
              if (u8[vIdx] === 0x03 && u8[vIdx + 1] === 0x07 && (u8[vIdx + 2] === 0x09 || u8[vIdx + 2] === 0x0d || u8[vIdx + 2] === 0x0b)) {
                var rVid = readIntAt(u8, vIdx + 2);
                if (rVid > 0) {
                  var rActor = Math.floor(rVid / 1000);
                  if (rActor > 0) STATE.playerViewIds[rActor] = rVid;
                  break;
                }
              }
            }
          }
        }
      }
    }
    if (u8[2] === 0xfe) { // Event 254 Leave
      for (var k = 3; k < u8.length - 1; k++) {
        if (u8[k] === 0xfe && (u8[k + 1] === 0x0b || u8[k + 1] === 0x0d || u8[k + 1] === 0x09)) {
          var leftNr = readIntAt(u8, k + 1);
          if (leftNr > 0 && leftNr !== STATE.actorNr) {
            delete STATE.playersMap[leftNr];
            delete STATE.playersOriginalMap[leftNr];
            delete STATE.playerViewIds[leftNr];
          }
          break;
        }
      }
    }
    updateLeaderboardUI();
  }

  // Hook WebSocket strictly on PUN2 game room socket (NEVER Photon Voice socket)
  var OrigWebSocket = window.WebSocket;
  window.WebSocket = function(url, protocols) {
    var ws = protocols !== undefined ? new OrigWebSocket(url, protocols) : new OrigWebSocket(url);
    var urlStr = String(url || "");
    var urlLower = urlStr.toLowerCase();
    var isVoiceApp = urlLower.indexOf("c19bea13-eecb-4c2f-b1e8-989d06cf11ee") !== -1;
    var isGame = urlLower.indexOf("/game") !== -1 && !isVoiceApp;
    STATE.activeSockets.push(ws);
    if (isGame) {
      STATE.gameSockets.push(ws);
      // Wrap ws.onmessage safely so incoming Photon properties can be rewritten cleanly when All-Players override is active
      try {
        var desc = Object.getOwnPropertyDescriptor(WebSocket.prototype, "onmessage") || Object.getOwnPropertyDescriptor(OrigWebSocket.prototype, "onmessage");
        ws.__laoUnityOnMessage = null;
        if (desc && typeof desc.set === "function") {
          Object.defineProperty(ws, "onmessage", {
            configurable: true,
            get: function() { return ws.__laoUnityOnMessage; },
            set: function(fn) {
              ws.__laoUnityOnMessage = typeof fn === "function" ? fn : null;
              if (typeof fn === "function") {
                desc.set.call(ws, function(ev) {
                  try {
                    if ((STATE.allPlayersNameOverride !== null || STATE.allPlayersColorOverride !== null) && ev && ev.data instanceof ArrayBuffer) {
                      var origU8 = new Uint8Array(ev.data);
                      if (origU8.length > 6 && origU8[0] === 0xf3 && (origU8[1] === 0x03 || origU8[1] === 0x04)) {
                        var patched = patchIncomingPropertiesPacket(origU8, STATE.allPlayersNameOverride, STATE.allPlayersColorOverride);
                        if (patched !== origU8) {
                          return fn.call(this, new MessageEvent("message", { data: patched.buffer.slice(patched.byteOffset, patched.byteOffset + patched.byteLength) }));
                        }
                      }
                    }
                  } catch(e) {}
                  return fn.call(this, ev);
                });
              } else {
                desc.set.call(ws, null);
              }
            }
          });
        }
      } catch(e) {}
    }
    updateStatusUI();

    var origSend = ws.send;
    ws.__laoOrigSend = origSend;

    ws.send = function(data) {
      try {
        if (isGame && (data instanceof ArrayBuffer || data instanceof Uint8Array || ArrayBuffer.isView(data))) {
          var u8 = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength);
          if (u8.length > 4 && u8[0] === 0xf3 && u8[1] === 0x02) {
            // Op 226 (0xE2 = JoinGame): patch ActorProperties Name & HDR Colour in-flight!
            if (u8[2] === 0xe2) {
              var patchedJoin = patchJoinRoomPacket(u8, STATE.name, STATE.color);
              return origSend.call(this, patchedJoin);
            }
            // Op 252 (0xFC = SetProperties): capture ActorNr & override default Primate name
            if (u8[2] === 0xfc) {
              for (var i = 4; i < u8.length - 1; i++) {
                if (u8[i] === 0xfe && (u8[i + 1] === 0x0b || u8[i + 1] === 0x0d || u8[i + 1] === 0x09)) {
                  var nr = readIntAt(u8, i + 1);
                  if (nr > 0) {
                    STATE.actorNr = nr;
                    if (!STATE.viewId) STATE.viewId = nr * 1000 + 1;
                    STATE.playersMap[nr] = STATE.name;
                    updateStatusUI();
                    updateLeaderboardUI();
                  }
                }
              }
              var txt = new TextDecoder("latin1").decode(u8);
              if (STATE.actorNr > 0 && (/Primate[0-9]+/i.test(txt) || (txt.indexOf("Colour") !== -1 && txt.indexOf(STATE.name) === -1))) {
                var patched = buildSetPropertiesPacket(STATE.actorNr, STATE.name, STATE.color);
                var ret = origSend.call(this, patched);
                if (STATE.playerSpawned && STATE.viewId) {
                  dispatchLocalEventOnce(this, buildLocalPropertiesChangedEvent(STATE.actorNr, STATE.name, STATE.color));
                  try { origSend.call(this, buildRefreshRpcPacket(STATE.viewId)); } catch(e) {}
                }
                return ret;
              }
            }
            // Capture live ServerTimestamp + world position from PhotonVR/Player Event 202 or Event 201/206
            if (u8[2] === 0xfd) {
              inspectOutgoingRaiseEvent(u8);
            }
          }
        }
      } catch(e) {}
      return origSend.call(this, data);
    };

    ws.addEventListener("message", function(ev) {
      if (isVoiceApp || !(ev.data instanceof ArrayBuffer)) return;
      try {
        var u8 = new Uint8Array(ev.data);
        // Master Event 226 (0xE2 AppStats): read PeerCount (0xE5) / GameCount (0xE4)
        if (u8.length > 8 && u8[0] === 0xf3 && u8[1] === 0x04 && u8[2] === 0xe2) {
          for (var a = 4; a < u8.length - 2; a++) {
            if ((u8[a] === 0xe5 || u8[a] === 0xe4) && (u8[a + 1] === 0x0b || u8[a + 1] === 0x0d || u8[a + 1] === 0x09)) {
              var cnt = readIntAt(u8, a + 1);
              if (cnt > 0 && cnt < 100000) {
                STATE.countOfPlayers = Math.max(STATE.countOfPlayers, cnt);
                updateLeaderboardUI();
                break;
              }
            }
          }
        }
        if (!isGame) return;
        if (u8.length > 10 && u8[0] === 0xf3 && u8[1] === 0x04 && (u8[2] === 0xc9 || u8[2] === 0xce)) {
          if (u8[4] === 0xf5 && u8[5] === 0x17 && u8[7] === 0x09) {
            var sEnd = readVarUInt(u8, 8)[1];
            if (sEnd > 8 && sEnd <= u8.length) STATE.serverTimeBytes = u8.slice(7, sEnd);
          }
        }
        // Capture MasterClientId (room property 0xF8 = 248) from Op 226 response or Event 253
        if (u8.length > 6 && ((u8[0] === 0xf3 && u8[1] === 0x03 && u8[2] === 0xe2) || (u8[0] === 0xf3 && u8[1] === 0x04 && u8[2] === 0xfd))) {
          for (var mcIdx = 4; mcIdx < u8.length - 2; mcIdx++) {
            if (u8[mcIdx] === 0x03 && u8[mcIdx + 1] === 0xf8 && (u8[mcIdx + 2] === 0x0b || u8[mcIdx + 2] === 0x0d || u8[mcIdx + 2] === 0x09)) {
              var mcNr = readIntAt(u8, mcIdx + 2);
              if (mcNr > 0 && mcNr < 10000) {
                STATE.masterClientId = mcNr;
                updateStatusUI();
                notifyParent();
              }
              break;
            }
          }
        }
        // Track Photon Op 252 (SetProperties) server ReturnCode honestly
        if (u8.length >= 5 && u8[0] === 0xf3 && u8[1] === 0x03 && u8[2] === 0xfc) {
          var rc = (u8[3] << 8) | u8[4];
          if (rc > 32767) rc -= 65536;
          if (rc === 0) {
            STATE.lastAllPlayersServerStatus = "Photon Server accepted Op 252 (RC=0)";
          } else {
            STATE.lastAllPlayersServerStatus = "Photon Server returned RC=" + rc + " for Op 252";
          }
          syncFormValues();
          notifyParent();
        }
        if (u8.length > 5 && u8[0] === 0xf3 && u8[1] === 0x03 && (u8[2] === 0xe2 || u8[2] === 0xe1 || u8[2] === 0xe3)) {
          for (var i = 5; i < u8.length - 1; i++) {
            if (u8[i] === 0xfe && (u8[i + 1] === 0x0b || u8[i + 1] === 0x0d || u8[i + 1] === 0x09)) {
              var nr = readIntAt(u8, i + 1);
              if (nr > 0) {
                STATE.actorNr = nr;
                if (!STATE.viewId) STATE.viewId = nr * 1000 + 1;
                STATE.playersMap[nr] = STATE.name;
                updateStatusUI();
                break;
              }
            }
          }
        }
        // Capture every sender ActorNr from Join/Properties/Instantiate/Serialization events
        if (u8.length > 6 && u8[0] === 0xf3 && u8[1] === 0x04 && (u8[2] === 0xff || u8[2] === 0xfd || u8[2] === 0xca || u8[2] === 0xc9 || u8[2] === 0xc8)) {
          for (var sIdx = 4; sIdx < Math.min(u8.length - 1, 80); sIdx++) {
            if (u8[sIdx] === 0xfe && (u8[sIdx + 1] === 0x0b || u8[sIdx + 1] === 0x0d || u8[sIdx + 1] === 0x09)) {
              var senderNr = readIntAt(u8, sIdx + 1);
              if (senderNr > 0 && senderNr < 10000 && !STATE.playersMap[senderNr]) {
                STATE.playersMap[senderNr] = "Actor " + senderNr;
              }
              break;
            }
          }
        }
        if (u8.length > 5 && u8[0] === 0xf3 && (u8[1] === 0x03 || u8[1] === 0x04)) {
          scanIncomingPlayers(u8);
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
        STATE.masterClientId = 0;
        STATE.playerSpawned = false;
        STATE.lastPosBytes = null;
        STATE.lastPosCoords = null;
        STATE.playerSubPositions = {};
        STATE.spawnedViewIds = {};
        STATE.playersMap = {};
        STATE.playersOriginalMap = {};
        STATE.playerViewIds = {};
      }
      updateStatusUI();
      updateLeaderboardUI();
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

  // Unified Update Loop matching guy.cs (Rainbow, Strobe, RGB Name, Name Lag, 1/sec Prefab Spam)
  function startLoop() {
    if (STATE.loopInterval) clearInterval(STATE.loopInterval);
    STATE.loopInterval = setInterval(function() {
      var now = performance.now();
      var dt = 0.05;
      var changedNetwork = false;

      // 1. RGB Name spectrum (guy.cs UpdateNameMods)
      if (STATE.isRgbNameActive) {
        STATE.rgbHue = (STATE.rgbHue + dt * 0.5) % 1.0;
        var rgbCol = hsvToRgb(STATE.rgbHue, 1.0, 1.0);
        var hex = rgbToHex(rgbCol);
        STATE.name = "<color=#" + hex + ">" + STATE.userName + "</color>";
        changedNetwork = true;
      }

      // 2. Name Lag logic (guy.cs UpdateNameMods)
      if (STATE.nameLag && STATE.lagNames.length > 0) {
        var lagMs = Math.max(120, Math.round(STATE.nameLagIn * 1000));
        if (now - STATE.lastLagTick >= lagMs) {
          STATE.lastLagTick = now;
          STATE.lagStep = (STATE.lagStep + 1) % STATE.lagNames.length;
          STATE.name = STATE.lagNames[STATE.lagStep];
          changedNetwork = true;
        }
      }

      // 3. Rainbow color (guy.cs UpdateRainbow with HDR Brightness 0..20)
      if (STATE.isRainbowOn) {
        STATE.colorMode = "rainbow";
        STATE.rainbowHue = (STATE.rainbowHue + dt * 0.35) % 1.0;
        STATE.color = hsvToRgb(STATE.rainbowHue, 1.0, STATE.rainbowBrightness);
        updateSwatch(STATE.color);
        changedNetwork = true;
      }

      // 4. Strobe color (guy.cs UpdateStrobe with Normal Color vs Black & White HDR 20)
      if (STATE.isStrobeOn) {
        STATE.colorMode = "strobe";
        STATE.strobeState = !STATE.strobeState;
        if (STATE.strobeMode === 0) {
          STATE.rainbowHue = (STATE.rainbowHue + dt * 0.6) % 1.0;
          var rCol = hsvToRgb(STATE.rainbowHue, 1.0, STATE.rainbowBrightness);
          STATE.color = STATE.strobeState ? rCol : { r: 0, g: 0, b: 0 };
        } else {
          STATE.color = STATE.strobeState ? { r: 20.0, g: 20.0, b: 20.0 } : { r: 0, g: 0, b: 0 };
        }
        updateSwatch(STATE.color);
        changedNetwork = true;
      }

      // Throttle Photon Cloud broadcasts safely (min ~140ms for strobe/rainbow, 220ms otherwise)
      var minNetMs = STATE.isStrobeOn ? Math.max(140, Math.round(1000 / Math.max(0.1, STATE.strobeSpeed))) : 240;
      if (changedNetwork && STATE.playerSpawned && (now - STATE.lastNetworkTick >= minNetMs)) {
        STATE.lastNetworkTick = now;
        STATE.rpcTickCount = (STATE.rpcTickCount + 1) % 3;
        broadcastNetwork(STATE.name, STATE.color, STATE.rpcTickCount === 0);
        if (STATE.applyEffectsToAll) {
          var liveN = (STATE.isRgbNameActive || STATE.nameLag) ? STATE.name : STATE.allPlayersNameOverride;
          var liveC = (STATE.isRainbowOn || STATE.isStrobeOn) ? STATE.color : STATE.allPlayersColorOverride;
          if (liveN !== null || liveC !== null) {
            if (liveN !== null) STATE.allPlayersNameOverride = liveN;
            if (liveC !== null) STATE.allPlayersColorOverride = liveC;
            applyAllPlayersOverride(liveN, liveC, STATE.rpcTickCount === 0);
          }
        }
        updateStatusUI();
      }

      // 5. Prefab Spam 1/sec
      if (now - STATE.lastSpamTick >= 1000) {
        STATE.lastSpamTick = now;
        STATE.prefabs.forEach(function(p) {
          if (STATE.prefabSpamStates[p]) spawnPrefab(p);
        });
      }
    }, 60);
  }
  startLoop();

  function updateSwatch(c) {
    var sw = document.getElementById("__lao_swatch");
    if (!sw) return;
    var r = Math.max(0, Math.min(255, Math.round((c.r || 0) * 12.75)));
    var g = Math.max(0, Math.min(255, Math.round((c.g || 0) * 12.75)));
    var b = Math.max(0, Math.min(255, Math.round((c.b || 0) * 12.75)));
    sw.style.background = "rgb(" + r + "," + g + "," + b + ")";
    var lbl = document.getElementById("__lao_rgb_readout");
    if (lbl) {
      lbl.textContent = "R: " + Number(c.r || 0).toFixed(2) + "  G: " + Number(c.g || 0).toFixed(2) + "  B: " + Number(c.b || 0).toFixed(2);
    }
  }

  function updateLeaderboardUI() {
    var lb = document.getElementById("__lao_leaderboard");
    if (lb) lb.value = getLeaderboardList().join("\\n");
    var online = document.getElementById("__lao_players_online");
    var shown = Math.max(STATE.countOfPlayers, STATE.gameSockets.length > 0 ? 1 : 0, Object.keys(STATE.playersMap).length);
    if (online) online.textContent = "Players online: " + shown;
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
      if (STATE.isRainbowOn) stColor.textContent = "BRIGHT RAINBOW (HDR " + STATE.rainbowBrightness.toFixed(1) + ")";
      else if (STATE.isStrobeOn) stColor.textContent = (STATE.strobeMode === 1 ? "B&W STROBE (" : "COLOR STROBE (") + STATE.strobeSpeed.toFixed(1) + "/s)";
      else stColor.textContent = "HDR (" + Number(STATE.color.r).toFixed(1) + ", " + Number(STATE.color.g).toFixed(1) + ", " + Number(STATE.color.b).toFixed(1) + ")";
    }
    var stMaster = document.getElementById("__lao_st_master");
    if (stMaster) {
      if (STATE.masterClientId > 0) {
        stMaster.textContent = "Actor #" + STATE.masterClientId + (STATE.masterClientId === STATE.actorNr ? " (YOU)" : "");
        stMaster.style.color = STATE.masterClientId === STATE.actorNr ? "#22c55e" : "#cbd5e1";
      } else {
        stMaster.textContent = "NONE";
        stMaster.style.color = "#94a3b8";
      }
    }
  }

  function switchPage(pageNum) {
    STATE.currentPage = pageNum;
    for (var i = 0; i <= 6; i++) {
      var el = document.getElementById("__lao_page_" + i);
      if (el) el.className = i === pageNum ? "lao-page active" : "lao-page";
    }
    var backBtn = document.getElementById("__lao_back_home");
    if (backBtn) backBtn.style.display = pageNum === 0 ? "none" : "flex";
    notifyParent();
  }

  function renderLagNamesUI() {
    var box = document.getElementById("__lao_lag_list");
    if (!box) return;
    box.innerHTML = "";
    STATE.lagNames.forEach(function(nm, idx) {
      var row = document.createElement("div");
      row.className = "lao-custom-row";
      var lbl = document.createElement("span");
      lbl.style.fontSize = "11px";
      lbl.style.width = "54px";
      lbl.textContent = "Name " + (idx + 1) + ":";
      var inp = document.createElement("input");
      inp.className = "lao-input";
      inp.value = nm;
      inp.addEventListener("input", function() { STATE.lagNames[idx] = inp.value; notifyParent(); });
      row.appendChild(lbl);
      row.appendChild(inp);
      if (STATE.lagNames.length > 1) {
        var del = document.createElement("button");
        del.type = "button";
        del.className = "lao-btn lao-btn-red";
        del.style.padding = "5px 9px";
        del.textContent = "X";
        del.addEventListener("click", function() {
          STATE.lagNames.splice(idx, 1);
          if (STATE.lagStep >= STATE.lagNames.length) STATE.lagStep = 0;
          renderLagNamesUI();
          notifyParent();
        });
        row.appendChild(del);
      }
      box.appendChild(row);
    });
  }

  function renderPrefabListUI() {
    var box = document.getElementById("__lao_prefab_list");
    var cnt = document.getElementById("__lao_prefab_count");
    if (cnt) cnt.textContent = "Detected: " + STATE.prefabs.length;
    if (!box) return;
    box.innerHTML = "";
    STATE.prefabs.forEach(function(pName) {
      var isSpam = Boolean(STATE.prefabSpamStates[pName]);
      var card = document.createElement("div");
      card.className = "lao-card";
      var title = document.createElement("div");
      title.style.fontSize = "12px";
      title.style.fontWeight = "800";
      title.textContent = pName;
      var row = document.createElement("div");
      row.className = "lao-btn-group";
      var bSpawn = document.createElement("button");
      bSpawn.type = "button";
      bSpawn.className = "lao-btn lao-btn-blue";
      bSpawn.textContent = "Spawn";
      bSpawn.addEventListener("click", function() { spawnPrefab(pName); });
      var bSpam = document.createElement("button");
      bSpam.type = "button";
      bSpam.className = isSpam ? "lao-btn lao-btn-red" : "lao-btn lao-btn-yellow";
      bSpam.textContent = isSpam ? "Stop Spam" : "Spam (1/sec)";
      bSpam.addEventListener("click", function() {
        STATE.prefabSpamStates[pName] = !STATE.prefabSpamStates[pName];
        renderPrefabListUI();
        notifyParent();
      });
      row.appendChild(bSpawn);
      row.appendChild(bSpam);
      var st = document.createElement("div");
      st.style.fontSize = "10px";
      st.style.color = isSpam ? "#86efac" : "#94a3b8";
      st.textContent = isSpam ? "Status: Spawning once per second" : "Status: Stopped";
      card.appendChild(title);
      card.appendChild(row);
      card.appendChild(st);
      box.appendChild(card);
    });
  }

  function applyAction(action, payload) {
    if (action === "set-page") { switchPage(Number(payload || 0)); }
    else if (action === "set-master-client") {
      setMasterClient(payload ? Number(payload) : STATE.actorNr);
    }
    else if (action === "set-name") {
      var val = String(payload || "").trim();
      if (!val) return;
      STATE.userName = val;
      STATE.name = val;
      STATE.isRgbNameActive = false;
      STATE.nameLag = false;
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      syncFormValues();
      showToast("Name set: " + val);
    }
    else if (action === "set-all-names") {
      var allName = String(payload || "").trim();
      if (!allName) return;
      STATE.userName = allName;
      STATE.name = allName;
      STATE.isRgbNameActive = false;
      STATE.nameLag = false;
      STATE.allPlayersNameOverride = allName;
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      var nCount = applyAllPlayersOverride(allName, null, true);
      syncFormValues();
      showToast("Sent Op 252 + Refresh RPC for " + nCount + " player(s): " + allName);
      notifyParent();
    }
    else if (action === "reset-all-names") {
      STATE.allPlayersNameOverride = null;
      restoreAllPlayersOriginalNames();
      syncFormValues();
      showToast("Reset everyone's name override");
      notifyParent();
    }
    else if (action === "set-yellow-owner") {
      STATE.userName = "LILBIG4DEV";
      STATE.name = "<color=yellow>[OWNER] LILBIG4DEV</color>";
      STATE.isRgbNameActive = false;
      STATE.nameLag = false;
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      syncFormValues();
      showToast("Yellow Owner Name set!");
    }
    else if (action === "set-blue-lilbig") {
      STATE.userName = "LILBIG4DEV";
      STATE.name = "<color=#00e5ff>LILBIG4DEV</color>";
      STATE.isRgbNameActive = false;
      STATE.nameLag = false;
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      syncFormValues();
      showToast("Blue LILBIG4DEV Name set!");
    }
    else if (action === "set-tungy") {
      STATE.userName = "TungySahur";
      STATE.name = "TungySahur";
      STATE.isRgbNameActive = false;
      STATE.nameLag = false;
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      syncFormValues();
      showToast("TungySahur Name set!");
    }
    else if (action === "toggle-rgb-name") {
      STATE.isRgbNameActive = typeof payload === "boolean" ? payload : !STATE.isRgbNameActive;
      if (STATE.isRgbNameActive) STATE.nameLag = false;
      syncFormValues();
      notifyParent();
    }
    else if (action === "set-name-lag") {
      if (payload && typeof payload === "object") {
        if (typeof payload.enabled === "boolean") STATE.nameLag = payload.enabled;
        if (typeof payload.speed === "number") STATE.nameLagIn = payload.speed;
        if (Array.isArray(payload.lagNames)) STATE.lagNames = payload.lagNames;
      }
      if (STATE.nameLag) STATE.isRgbNameActive = false;
      renderLagNamesUI();
      syncFormValues();
      notifyParent();
    }
    else if (action === "set-color") {
      var c = payload || { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue };
      STATE.isRainbowOn = false;
      STATE.isStrobeOn = false;
      STATE.colorMode = "custom";
      STATE.redValue = Number(c.r) || 0;
      STATE.greenValue = Number(c.g) || 0;
      STATE.blueValue = Number(c.b) || 0;
      STATE.color = { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue };
      updateSwatch(STATE.color);
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      syncFormValues();
      updateStatusUI();
      showToast("HDR Color applied!");
    }
    else if (action === "set-all-colors") {
      var ac = payload || { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue };
      STATE.isRainbowOn = false;
      STATE.isStrobeOn = false;
      STATE.colorMode = "custom";
      STATE.redValue = Number(ac.r) || 0;
      STATE.greenValue = Number(ac.g) || 0;
      STATE.blueValue = Number(ac.b) || 0;
      STATE.color = { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue };
      STATE.allPlayersColorOverride = { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue };
      updateSwatch(STATE.color);
      preseedStorage(STATE.name, STATE.color);
      broadcastNetwork(STATE.name, STATE.color, true);
      var cCount = applyAllPlayersOverride(null, STATE.allPlayersColorOverride, true);
      syncFormValues();
      updateStatusUI();
      showToast("Sent Op 252 + Refresh RPC color for " + cCount + " player(s)");
      notifyParent();
    }
    else if (action === "reset-all-colors") {
      STATE.allPlayersColorOverride = null;
      syncFormValues();
      showToast("Reset everyone's color override");
      notifyParent();
    }
    else if (action === "set-apply-all") {
      STATE.applyEffectsToAll = typeof payload === "boolean" ? payload : !STATE.applyEffectsToAll;
      syncFormValues();
      showToast(STATE.applyEffectsToAll ? "Live mods apply to everyone on screen" : "Live mods apply to you only");
      notifyParent();
    }
    else if (action === "set-rainbow") {
      if (payload && typeof payload === "object") {
        if (typeof payload.enabled === "boolean") STATE.isRainbowOn = payload.enabled;
        if (typeof payload.brightness === "number") STATE.rainbowBrightness = payload.brightness;
      } else {
        STATE.isRainbowOn = !STATE.isRainbowOn;
      }
      if (STATE.isRainbowOn) {
        STATE.isStrobeOn = false;
        STATE.colorMode = "rainbow";
      }
      syncFormValues();
      updateStatusUI();
      notifyParent();
    }
    else if (action === "set-strobe") {
      if (payload && typeof payload === "object") {
        if (typeof payload.enabled === "boolean") STATE.isStrobeOn = payload.enabled;
        if (typeof payload.speed === "number") STATE.strobeSpeed = payload.speed;
        if (typeof payload.mode === "number") STATE.strobeMode = payload.mode;
      } else {
        STATE.isStrobeOn = !STATE.isStrobeOn;
      }
      if (STATE.isStrobeOn) {
        STATE.isRainbowOn = false;
        STATE.colorMode = "strobe";
      }
      syncFormValues();
      updateStatusUI();
      notifyParent();
    }
    else if (action === "spawn-prefab") {
      spawnPrefab(String(payload || ""));
    }
    else if (action === "toggle-spam") {
      var p = String(payload || "");
      if (p) {
        if (STATE.prefabs.indexOf(p) === -1) STATE.prefabs.push(p);
        STATE.prefabSpamStates[p] = !STATE.prefabSpamStates[p];
        renderPrefabListUI();
        notifyParent();
      }
    }
    else if (action === "stop-all-spam") {
      Object.keys(STATE.prefabSpamStates).forEach(function(k) { STATE.prefabSpamStates[k] = false; });
      renderPrefabListUI();
      notifyParent();
    }
    else if (action === "set-spawn-offset") {
      STATE.spawnOffsetMode = Number(payload) || 0;
      syncFormValues();
      notifyParent();
    }
    else if (action === "set-camera") {
      STATE.currentCamera = String(payload || "Main XR Camera");
      renderCamerasUI();
      showToast("Camera POV: " + STATE.currentCamera);
      notifyParent();
    }
    else if (action === "play-clip") {
      playVoiceClip(String(payload || ""));
    }
    else if (action === "play-custom-clip") {
      playCustomClipById(String(payload || ""));
    }
    else if (action === "add-custom-clip") {
      if (payload && payload.buffer) {
        var ab = payload.buffer;
        if (!(ab instanceof ArrayBuffer) && ab.buffer instanceof ArrayBuffer) {
          ab = ab.buffer.slice(ab.byteOffset || 0, (ab.byteOffset || 0) + ab.byteLength);
        }
        addCustomClipData(payload.name, payload.mimeType, ab, payload.autoPlay);
      }
    }
    else if (action === "delete-custom-clip") {
      removeCustomClipById(String(payload || ""));
    }
    else if (action === "disable-voiceclip") {
      stopVoiceClip();
      showToast("VoiceClip disabled (Microphone active)");
    }
    else if (action === "start-mic-test") {
      ensureAudioEngine();
      ensureMicLive(function(ok) {
        if (ok) syncFormValues();
      });
    }
    else if (action === "toggle-mic-mute") {
      STATE.micMuted = !STATE.micMuted;
      if (STATE.rawMicStream) {
        STATE.rawMicStream.getAudioTracks().forEach(function(tr) { tr.enabled = !STATE.micMuted; });
      }
      updateAudioGains();
      syncFormValues();
      showToast(STATE.micMuted ? "Mic muted" : "Mic unmuted");
      notifyParent();
    }
    else if (action === "set-voice-preset") {
      var preset = String(payload || "normal");
      STATE.voicePreset = preset;
      STATE.pitchSemitones = presetDefaultPitch(preset);
      ensureAudioEngine();
      rebuildVoiceChain();
      renderVoicePresetsUI();
      syncFormValues();
      showToast("Voice Changer: " + preset.toUpperCase());
      notifyParent();
    }
    else if (action === "set-pitch") {
      STATE.pitchSemitones = Math.max(-12, Math.min(12, Number(payload) || 0));
      ensureAudioEngine();
      rebuildVoiceChain();
      syncFormValues();
      notifyParent();
    }
    else if (action === "set-monitor-voice") {
      STATE.monitorVoice = typeof payload === "boolean" ? payload : !STATE.monitorVoice;
      ensureAudioEngine();
      if (STATE.monitorVoice) ensureMicLive(function() { syncFormValues(); });
      updateAudioGains();
      syncFormValues();
      showToast(STATE.monitorVoice ? "Hear Voice Changer: ON (use headphones)" : "Hear Voice Changer: OFF");
      notifyParent();
    }
    else if (action === "set-monitor-sounds") {
      STATE.monitorSounds = typeof payload === "boolean" ? payload : !STATE.monitorSounds;
      ensureAudioEngine();
      updateAudioGains();
      syncFormValues();
      showToast(STATE.monitorSounds ? "Hear Sounds: ON" : "Hear Sounds: OFF (Mic only)");
      notifyParent();
    }
    else if (action === "set-sound-volume") {
      STATE.soundVolume = Math.max(0, Math.min(1.5, Number(payload)));
      if (isNaN(STATE.soundVolume)) STATE.soundVolume = 0.9;
      ensureAudioEngine();
      updateAudioGains();
      syncFormValues();
      notifyParent();
    }
    else if (action === "set-mic-volume") {
      STATE.micVolume = Math.max(0, Math.min(2.0, Number(payload)));
      if (isNaN(STATE.micVolume)) STATE.micVolume = 1.0;
      ensureAudioEngine();
      updateAudioGains();
      syncFormValues();
      notifyParent();
    }
    else if (action === "set-sound-loop") {
      STATE.soundLoop = typeof payload === "boolean" ? payload : !STATE.soundLoop;
      if (STATE.activeBufferSource) STATE.activeBufferSource.loop = STATE.soundLoop;
      syncFormValues();
      notifyParent();
    }
  }

  function renderCamerasUI() {
    var box = document.getElementById("__lao_camera_list");
    if (!box) return;
    box.innerHTML = "";
    STATE.cameras.forEach(function(camName) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = STATE.currentCamera === camName ? "lao-btn lao-btn-blue" : "lao-btn";
      btn.textContent = (STATE.currentCamera === camName ? "● " : "") + camName;
      btn.addEventListener("click", function() { applyAction("set-camera", camName); });
      box.appendChild(btn);
    });
  }

  function renderVoicePresetsUI() {
    var box = document.getElementById("__lao_voice_presets");
    if (!box) return;
    box.innerHTML = "";
    var presets = [
      { id: "normal", label: "Normal" },
      { id: "chipmunk", label: "Chipmunk" },
      { id: "deep", label: "Deep" },
      { id: "monster", label: "Monster" },
      { id: "robot", label: "Robot" },
      { id: "alien", label: "Alien" },
      { id: "radio", label: "Radio" },
      { id: "echo", label: "Echo" },
      { id: "reverb", label: "Reverb" },
      { id: "bass", label: "Bass Boost" }
    ];
    presets.forEach(function(pr) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = STATE.voicePreset === pr.id ? "lao-btn lao-btn-blue" : "lao-btn";
      btn.style.fontSize = "10px";
      btn.style.padding = "6px 4px";
      btn.textContent = (STATE.voicePreset === pr.id ? "● " : "") + pr.label;
      btn.addEventListener("click", function() { applyAction("set-voice-preset", pr.id); });
      box.appendChild(btn);
    });
  }

  function renderCustomClipsUI() {
    var box = document.getElementById("__lao_custom_clip_list");
    if (!box) return;
    box.innerHTML = "";
    if (!STATE.customClips || STATE.customClips.length === 0) {
      var hint = document.createElement("div");
      hint.style.fontSize = "10px";
      hint.style.color = "#94a3b8";
      hint.textContent = "No saved sounds yet. Add an MP3, WAV, or OGG above.";
      box.appendChild(hint);
      return;
    }
    STATE.customClips.forEach(function(clip) {
      var row = document.createElement("div");
      row.className = "lao-custom-row";
      var playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = STATE.activeClipName === clip.name ? "lao-btn lao-btn-green" : "lao-btn";
      playBtn.style.flex = "1";
      playBtn.style.textAlign = "left";
      playBtn.style.overflow = "hidden";
      playBtn.style.textOverflow = "ellipsis";
      playBtn.style.whiteSpace = "nowrap";
      playBtn.textContent = "▶ " + clip.name;
      playBtn.addEventListener("click", function() { applyAction("play-custom-clip", clip.id); });
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "lao-btn lao-btn-red";
      delBtn.style.padding = "5px 9px";
      delBtn.textContent = "X";
      delBtn.addEventListener("click", function() { applyAction("delete-custom-clip", clip.id); });
      row.appendChild(playBtn);
      row.appendChild(delBtn);
      box.appendChild(row);
    });
  }

  function renderSoundClipsUI() {
    var box = document.getElementById("__lao_clip_list");
    if (!box) return;
    box.innerHTML = "";
    var styles = ["lao-btn-rainbow", "lao-btn-yellow", "lao-btn-red", "lao-btn-blue", "lao-btn-green", "", "lao-btn-yellow", "lao-btn-red"];
    STATE.soundClips.forEach(function(clipName, idx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lao-btn " + (styles[idx % styles.length] || "");
      btn.textContent = clipName;
      btn.addEventListener("click", function() { applyAction("play-clip", clipName); });
      box.appendChild(btn);
    });
  }

  function syncFormValues() {
    var inpN = document.getElementById("__lao_name_input");
    if (inpN && document.activeElement !== inpN) inpN.value = STATE.userName;
    var btnRgb = document.getElementById("__lao_btn_rgb_name");
    if (btnRgb) btnRgb.textContent = STATE.isRgbNameActive ? "Disable RGB Name" : "Enable RGB Name";
    var chkLag = document.getElementById("__lao_chk_namelag");
    if (chkLag) chkLag.checked = STATE.nameLag;
    var sLag = document.getElementById("__lao_slider_lag");
    if (sLag) sLag.value = String(STATE.nameLagIn);
    var lLag = document.getElementById("__lao_lbl_lag");
    if (lLag) lLag.textContent = "Speed (Seconds): " + Number(STATE.nameLagIn).toFixed(2);
    var sr = document.getElementById("__lao_slider_r");
    var sg = document.getElementById("__lao_slider_g");
    var sb = document.getElementById("__lao_slider_b");
    if (sr) sr.value = String(STATE.redValue);
    if (sg) sg.value = String(STATE.greenValue);
    if (sb) sb.value = String(STATE.blueValue);
    var btnRb = document.getElementById("__lao_btn_rainbow");
    if (btnRb) btnRb.textContent = STATE.isRainbowOn ? "Stop Rainbow" : "Start Rainbow";
    var sBri = document.getElementById("__lao_slider_bri");
    if (sBri) sBri.value = String(STATE.rainbowBrightness);
    var lBri = document.getElementById("__lao_lbl_bri");
    if (lBri) lBri.textContent = "Brightness: " + Number(STATE.rainbowBrightness).toFixed(2);
    var chkSt = document.getElementById("__lao_chk_strobe");
    if (chkSt) chkSt.checked = STATE.isStrobeOn;
    var sSt = document.getElementById("__lao_slider_strobe");
    if (sSt) sSt.value = String(STATE.strobeSpeed);
    var lSt = document.getElementById("__lao_lbl_strobe");
    if (lSt) lSt.textContent = Number(STATE.strobeSpeed).toFixed(1) + " flashes/sec";
    var r0 = document.getElementById("__lao_strobe_m0");
    var r1 = document.getElementById("__lao_strobe_m1");
    if (r0) r0.checked = STATE.strobeMode === 0;
    if (r1) r1.checked = STATE.strobeMode === 1;
    var o0 = document.getElementById("__lao_off_0");
    var o1 = document.getElementById("__lao_off_1");
    var o2 = document.getElementById("__lao_off_2");
    if (o0) o0.className = STATE.spawnOffsetMode === 0 ? "lao-btn lao-btn-blue" : "lao-btn";
    if (o1) o1.className = STATE.spawnOffsetMode === 1 ? "lao-btn lao-btn-blue" : "lao-btn";
    if (o2) o2.className = STATE.spawnOffsetMode === 2 ? "lao-btn lao-btn-blue" : "lao-btn";
    var btnMic = document.getElementById("__lao_btn_mic_mute");
    if (btnMic) btnMic.textContent = STATE.micMuted ? "Unmute Mic" : "Mute Mic";
    var stMic = document.getElementById("__lao_mic_status");
    if (stMic) {
      stMic.textContent = STATE.micActive ? (STATE.micMuted ? "Mic Muted" : "Mic Live") : "Mic Off";
      stMic.style.color = STATE.micActive ? (STATE.micMuted ? "#fbbf24" : "#22c55e") : "#94a3b8";
    }
    var chkMV = document.getElementById("__lao_chk_mon_voice");
    if (chkMV) chkMV.checked = Boolean(STATE.monitorVoice);
    var chkMS = document.getElementById("__lao_chk_mon_sound");
    if (chkMS) chkMS.checked = Boolean(STATE.monitorSounds);
    var chkLoop = document.getElementById("__lao_chk_loop");
    if (chkLoop) chkLoop.checked = Boolean(STATE.soundLoop);
    var sPitch = document.getElementById("__lao_slider_pitch");
    if (sPitch) sPitch.value = String(STATE.pitchSemitones);
    var lPitch = document.getElementById("__lao_lbl_pitch");
    if (lPitch) lPitch.textContent = "Pitch: " + (STATE.pitchSemitones > 0 ? "+" : "") + Number(STATE.pitchSemitones).toFixed(0) + " st";
    var sMV = document.getElementById("__lao_slider_micvol");
    if (sMV) sMV.value = String(STATE.micVolume);
    var lMV = document.getElementById("__lao_lbl_micvol");
    if (lMV) lMV.textContent = Math.round(STATE.micVolume * 100) + "%";
    var sSV = document.getElementById("__lao_slider_sndvol");
    if (sSV) sSV.value = String(STATE.soundVolume);
    var lSV = document.getElementById("__lao_lbl_sndvol");
    if (lSV) lSV.textContent = Math.round(STATE.soundVolume * 100) + "%";
    var chkAA = document.getElementById("__lao_chk_apply_all");
    if (chkAA) chkAA.checked = Boolean(STATE.applyEffectsToAll);
    var ovNS = document.getElementById("__lao_override_name_status");
    if (ovNS) {
      var nBase = STATE.allPlayersNameOverride ? ("Active: " + STATE.allPlayersNameOverride) : "No everyone-name override active";
      ovNS.textContent = STATE.lastAllPlayersServerStatus ? (nBase + " · " + STATE.lastAllPlayersServerStatus) : nBase;
    }
    var ovCS = document.getElementById("__lao_override_color_status");
    if (ovCS) {
      var cBase = STATE.allPlayersColorOverride ? ("Active: HDR (" + Number(STATE.allPlayersColorOverride.r).toFixed(1) + ", " + Number(STATE.allPlayersColorOverride.g).toFixed(1) + ", " + Number(STATE.allPlayersColorOverride.b).toFixed(1) + ")") : "No everyone-color override active";
      ovCS.textContent = STATE.lastAllPlayersServerStatus ? (cBase + " · " + STATE.lastAllPlayersServerStatus) : cBase;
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
          '<div id="__lao_title"><span>👑</span><span>LETHAL APE OWNER GUI</span></div>' +
          '<button id="__lao_close" type="button" aria-label="Close owner panel">✕</button>' +
        '</div>' +
        '<div id="__lao_status">' +
          '<div id="__lao_players_online">Players online: 0</div>' +
          '<div>Photon Cloud: <span id="__lao_st_conn">STANDBY</span></div>' +
          '<div>Server Name: <span id="__lao_st_name" style="color:#fde047"></span></div>' +
          '<div>Server Color: <span id="__lao_st_color" style="color:#38bdf8"></span></div>' +
          '<div>Master Client: <span id="__lao_st_master" style="color:#94a3b8">NONE</span></div>' +
        '</div>' +
        '<button id="__lao_back_home" type="button" class="lao-btn" style="display:none">Back Home</button>' +

        // PAGE 0: MAIN PAGE
        '<div id="__lao_page_0" class="lao-page active">' +
          '<button id="__lao_nav_name" type="button" class="lao-btn lao-btn-yellow">Name Mods</button>' +
          '<button id="__lao_nav_color" type="button" class="lao-btn lao-btn-blue">Color Mods</button>' +
          '<button id="__lao_nav_spawn" type="button" class="lao-btn lao-btn-green">Spawn Mods</button>' +
          '<button id="__lao_btn_set_master" type="button" class="lao-btn lao-btn-red">Set Master Client (Me)</button>' +
          '<button id="__lao_nav_filler" type="button" class="lao-btn">Filler</button>' +
          '<button id="__lao_nav_pov" type="button" class="lao-btn">Camera POVS</button>' +
          '<button id="__lao_nav_sound" type="button" class="lao-btn">Sounds &amp; MP3 Upload</button>' +
          '<div class="lao-sect-title" style="margin-top:4px">Quick Owner Presets (HDR)</div>' +
          '<div class="lao-btn-group">' +
            '<button id="__lao_q_yellow" type="button" class="lao-btn lao-btn-yellow">Yellow Owner</button>' +
            '<button id="__lao_q_blue_name" type="button" class="lao-btn lao-btn-blue">Blue LILBIG4DEV</button>' +
            '<button id="__lao_q_bright_blue" type="button" class="lao-btn lao-btn-blue">Bright Blue (0/16/20)</button>' +
            '<button id="__lao_q_rainbow" type="button" class="lao-btn lao-btn-rainbow">Rainbow HDR</button>' +
          '</div>' +
        '</div>' +

        // PAGE 1: NAME MODS
        '<div id="__lao_page_1" class="lao-page">' +
          '<div class="lao-sect-title">Leader Board</div>' +
          '<textarea id="__lao_leaderboard" class="lao-textarea" readonly placeholder="Players in room appear here..."></textarea>' +
          '<div class="lao-sect-title">Name</div>' +
          '<input id="__lao_name_input" class="lao-input" type="text" placeholder="Enter username..." />' +
          '<div class="lao-btn-group">' +
            '<button id="__lao_btn_set_name" type="button" class="lao-btn lao-btn-yellow">Set Name</button>' +
            '<button id="__lao_btn_set_all_names" type="button" class="lao-btn lao-btn-red">Change Everyone Name</button>' +
            '<button id="__lao_btn_reset_all_names" type="button" class="lao-btn">Reset Everyone</button>' +
            '<button id="__lao_btn_tungy" type="button" class="lao-btn">Set TungySahur Name</button>' +
            '<button id="__lao_btn_yellow_name" type="button" class="lao-btn lao-btn-yellow">Yellow Owner</button>' +
            '<button id="__lao_btn_blue_name" type="button" class="lao-btn lao-btn-blue">Blue LILBIG4DEV</button>' +
          '</div>' +
          '<div id="__lao_override_name_status" style="font-size:10px;color:#94a3b8">No everyone-name override active</div>' +
          '<div style="font-size:10px;color:#86efac">Sends Photon Op 252 (SetProperties, Broadcast=true) + RPCRefreshPlayerValues for every detected player in the room, plus local refresh.</div>' +
          '<button id="__lao_btn_rgb_name" type="button" class="lao-btn lao-btn-rainbow">Enable RGB Name</button>' +
          '<div class="lao-card">' +
            '<div class="lao-sect-title">Name Lag Mods</div>' +
            '<label class="lao-check-row"><input id="__lao_chk_namelag" type="checkbox" /> Enable Name Lag</label>' +
            '<div id="__lao_lbl_lag" style="font-size:11px">Speed (Seconds): 0.20</div>' +
            '<div class="lao-slider-row"><input id="__lao_slider_lag" type="range" min="0.01" max="2.00" step="0.01" value="0.20" /></div>' +
            '<div id="__lao_lag_list" style="display:flex;flex-direction:column;gap:5px"></div>' +
            '<button id="__lao_btn_add_lag" type="button" class="lao-btn">Add Name</button>' +
          '</div>' +
        '</div>' +

        // PAGE 2: COLOR MODS (0..20 HDR)
        '<div id="__lao_page_2" class="lao-page">' +
          '<div class="lao-sect-title">Color (HDR 0.00 - 20.00)</div>' +
          '<div id="__lao_swatch" style="background:rgb(0,204,255)"></div>' +
          '<div class="lao-slider-row" style="color:#ef4444"><span style="width:42px">Red</span><input id="__lao_slider_r" type="range" min="0" max="20" step="0.1" value="0" /></div>' +
          '<div class="lao-slider-row" style="color:#22c55e"><span style="width:42px">Green</span><input id="__lao_slider_g" type="range" min="0" max="20" step="0.1" value="16" /></div>' +
          '<div class="lao-slider-row" style="color:#3b82f6"><span style="width:42px">Blue</span><input id="__lao_slider_b" type="range" min="0" max="20" step="0.1" value="20" /></div>' +
          '<div id="__lao_rgb_readout" style="font-size:11px;font-family:monospace">R: 0.00  G: 16.00  B: 20.00</div>' +
          '<div class="lao-btn-group">' +
            '<button id="__lao_btn_set_color" type="button" class="lao-btn lao-btn-blue">Set Color</button>' +
            '<button id="__lao_btn_set_all_colors" type="button" class="lao-btn lao-btn-red">Change Everyone Color</button>' +
            '<button id="__lao_btn_reset_all_colors" type="button" class="lao-btn">Reset Everyone</button>' +
            '<button id="__lao_btn_hdr_white" type="button" class="lao-btn lao-btn-strobe">HDR White (20/20/20)</button>' +
          '</div>' +
          '<label class="lao-check-row"><input id="__lao_chk_apply_all" type="checkbox" /> Apply Rainbow / Strobe / RGB to Everyone</label>' +
          '<div id="__lao_override_color_status" style="font-size:10px;color:#94a3b8">No everyone-color override active</div>' +
          '<div style="font-size:10px;color:#86efac">Sends Photon Op 252 (SetProperties, Broadcast=true) + RPCRefreshPlayerValues for every detected player in the room, plus local refresh.</div>' +
          '<div class="lao-card">' +
            '<div class="lao-sect-title">Rainbow Color</div>' +
            '<button id="__lao_btn_rainbow" type="button" class="lao-btn lao-btn-rainbow">Start Rainbow</button>' +
            '<div id="__lao_lbl_bri" style="font-size:11px">Brightness: 15.00</div>' +
            '<div class="lao-slider-row"><input id="__lao_slider_bri" type="range" min="0" max="20" step="0.2" value="15" /></div>' +
          '</div>' +
          '<div class="lao-card">' +
            '<div class="lao-sect-title">Strobe Settings</div>' +
            '<label class="lao-check-row"><input id="__lao_chk_strobe" type="checkbox" /> Enable Strobe</label>' +
            '<div id="__lao_lbl_strobe" style="font-size:11px">5.0 flashes/sec</div>' +
            '<div class="lao-slider-row"><input id="__lao_slider_strobe" type="range" min="0.1" max="50" step="0.1" value="5" /></div>' +
            '<div class="lao-sect-title" style="margin-top:4px">Strobe Mode</div>' +
            '<label class="lao-check-row"><input id="__lao_strobe_m0" name="__lao_sm" type="radio" checked /> Normal Color Strobe</label>' +
            '<label class="lao-check-row"><input id="__lao_strobe_m1" name="__lao_sm" type="radio" /> Black &amp; White Strobe</label>' +
          '</div>' +
        '</div>' +

        // PAGE 3: SPAWN MODS
        '<div id="__lao_page_3" class="lao-page">' +
          '<div class="lao-sect-title">PhotonView Prefabs</div>' +
          '<div id="__lao_prefab_count" style="font-size:11px;color:#94a3b8">Detected: 2</div>' +
          '<div class="lao-btn-group">' +
            '<button id="__lao_btn_refresh_prefabs" type="button" class="lao-btn">Refresh Prefabs</button>' +
            '<button id="__lao_btn_stop_spam" type="button" class="lao-btn lao-btn-red">Stop All Spam</button>' +
          '</div>' +
          '<div class="lao-sect-title" style="margin-top:2px">Spawn Position</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px">' +
            '<button id="__lao_off_0" type="button" class="lao-btn" style="font-size:10px;padding:6px 4px">At Player</button>' +
            '<button id="__lao_off_1" type="button" class="lao-btn lao-btn-blue" style="font-size:10px;padding:6px 4px">In Front (+1y)</button>' +
            '<button id="__lao_off_2" type="button" class="lao-btn" style="font-size:10px;padding:6px 4px">Above (+2.5y)</button>' +
          '</div>' +
          '<div class="lao-custom-row">' +
            '<input id="__lao_custom_prefab" class="lao-input" type="text" placeholder="Custom prefab (e.g. ApeRagdoll)..." />' +
            '<button id="__lao_btn_add_prefab" type="button" class="lao-btn lao-btn-green">Spawn</button>' +
          '</div>' +
          '<div id="__lao_prefab_list" style="display:flex;flex-direction:column;gap:6px;max-height:220px;overflow-y:auto"></div>' +
        '</div>' +

        // PAGE 4: FILLER (from guy.cs)
        '<div id="__lao_page_4" class="lao-page">' +
          '<div class="lao-sect-title">Filler</div>' +
          '<div style="font-size:12px;color:#94a3b8">filler</div>' +
        '</div>' +

        // PAGE 5: CAMERA POVS
        '<div id="__lao_page_5" class="lao-page">' +
          '<div class="lao-sect-title">Camera POVS</div>' +
          '<div id="__lao_camera_list" style="display:flex;flex-direction:column;gap:6px"></div>' +
        '</div>' +

        // PAGE 6: SOUNDS & VOICE CHANGER
        '<div id="__lao_page_6" class="lao-page">' +
          '<div id="__lao_upload_card" class="lao-card" style="border-color:rgba(34,197,94,0.65);background:rgba(20,83,45,0.22)">' +
            '<div class="lao-sect-title" style="color:#86efac">Upload MP3 / Sound (Saved)</div>' +
            '<div class="lao-custom-row">' +
              '<input id="__lao_custom_clip_name" class="lao-input" type="text" placeholder="Sound name (optional)..." />' +
              '<button id="__lao_btn_upload_clip" type="button" class="lao-btn lao-btn-green">+ Upload MP3</button>' +
            '</div>' +
            '<div style="font-size:10px;color:#cbd5e1">Pick or drop MP3, WAV, OGG, M4A, AAC, FLAC, or WebM files (multi-upload supported).</div>' +
            '<input id="__lao_audio_file" type="file" multiple accept=".mp3,.wav,.ogg,.m4a,.aac,.flac,.webm,audio/*" style="display:none" />' +
            '<div id="__lao_custom_clip_list" style="display:flex;flex-direction:column;gap:5px;max-height:130px;overflow-y:auto"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center">' +
            '<div class="lao-sect-title">Soundboard &amp; Voice Changer</div>' +
            '<span id="__lao_mic_status" style="font-size:10px;font-weight:800;color:#94a3b8">Mic Off</span>' +
          '</div>' +
          '<div style="width:100%;height:8px;background:#0f172a;border:1px solid rgba(255,255,255,0.15);border-radius:999px;overflow:hidden">' +
            '<div id="__lao_audio_bar" style="height:100%;width:0%;background:#22c55e;transition:width 0.08s linear"></div>' +
          '</div>' +
          '<div class="lao-btn-group">' +
            '<button id="__lao_btn_start_mic" type="button" class="lao-btn lao-btn-green">Start Mic / Test Voice</button>' +
            '<button id="__lao_btn_mic_mute" type="button" class="lao-btn lao-btn-blue">Mute Mic</button>' +
          '</div>' +
          '<button id="__lao_btn_disable_clip" type="button" class="lao-btn lao-btn-yellow">Disable VoiceClip (Stop Sound)</button>' +
          '<div class="lao-card">' +
            '<div class="lao-sect-title">Self-Monitor (Hear It Live)</div>' +
            '<label class="lao-check-row"><input id="__lao_chk_mon_voice" type="checkbox" /> Hear Voice Changer (use headphones)</label>' +
            '<label class="lao-check-row"><input id="__lao_chk_mon_sound" type="checkbox" checked /> Hear Sounds</label>' +
            '<div class="lao-slider-row"><span style="width:62px;font-size:10px">Mic Vol</span><input id="__lao_slider_micvol" type="range" min="0" max="2" step="0.05" value="1" /><span id="__lao_lbl_micvol" style="width:36px;font-size:10px;text-align:right">100%</span></div>' +
            '<div class="lao-slider-row"><span style="width:62px;font-size:10px">Sound Vol</span><input id="__lao_slider_sndvol" type="range" min="0" max="1.5" step="0.05" value="0.9" /><span id="__lao_lbl_sndvol" style="width:36px;font-size:10px;text-align:right">90%</span></div>' +
            '<label class="lao-check-row"><input id="__lao_chk_loop" type="checkbox" /> Loop Custom Sound</label>' +
          '</div>' +
          '<div class="lao-card">' +
            '<div class="lao-sect-title">Voice Changer</div>' +
            '<div id="__lao_voice_presets" style="display:grid;grid-template-columns:1fr 1fr;gap:5px"></div>' +
            '<div id="__lao_lbl_pitch" style="font-size:11px;margin-top:4px">Pitch: 0 st</div>' +
            '<div class="lao-slider-row"><input id="__lao_slider_pitch" type="range" min="-12" max="12" step="1" value="0" /></div>' +
          '</div>' +
          '<div class="lao-sect-title">Built-in Soundboard</div>' +
          '<div id="__lao_clip_list" class="lao-btn-group"></div>' +
        '</div>' +

        '<div id="__lao_toast"></div>' +
      '</div>';

    document.body.appendChild(root);

    var badge = document.getElementById("__lao_badge");
    var modal = document.getElementById("__lao_modal");
    var closeBtn = document.getElementById("__lao_close");
    if (badge && STATE.isFullscreen) badge.style.display = "none";

    if (badge && modal) {
      badge.addEventListener("click", function(e) {
        e.stopPropagation();
        try { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); } catch(err) {}
        modal.style.display = modal.style.display === "flex" ? "none" : "flex";
      });
      modal.addEventListener("pointerdown", function(e) { e.stopPropagation(); });
      modal.addEventListener("mousedown", function(e) { e.stopPropagation(); });
      modal.addEventListener("click", function(e) { e.stopPropagation(); });
    }
    if (closeBtn && modal) {
      closeBtn.addEventListener("click", function(e) {
        e.stopPropagation();
        modal.style.display = "none";
        try {
          var c = document.getElementById("unity-canvas") || document.querySelector("canvas");
          if (c && typeof c.focus === "function") c.focus({ preventScroll: true });
        } catch(err) {}
      });
    }

    var bind = function(id, ev, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    bind("__lao_back_home", "click", function() { switchPage(0); });
    bind("__lao_nav_name", "click", function() { switchPage(1); });
    bind("__lao_nav_color", "click", function() { switchPage(2); });
    bind("__lao_nav_spawn", "click", function() { switchPage(3); });
    bind("__lao_btn_set_master", "click", function() { applyAction("set-master-client"); });
    bind("__lao_nav_filler", "click", function() { switchPage(4); });
    bind("__lao_nav_pov", "click", function() { switchPage(5); });
    bind("__lao_nav_sound", "click", function() { switchPage(6); });

    bind("__lao_q_yellow", "click", function() { applyAction("set-yellow-owner"); });
    bind("__lao_q_blue_name", "click", function() { applyAction("set-blue-lilbig"); });
    bind("__lao_q_bright_blue", "click", function() { applyAction("set-color", { r: 0, g: 16, b: 20 }); });
    bind("__lao_q_rainbow", "click", function() { applyAction("set-rainbow", { enabled: true, brightness: STATE.rainbowBrightness }); });

    bind("__lao_btn_set_name", "click", function() {
      var v = document.getElementById("__lao_name_input").value;
      applyAction("set-name", v);
    });
    bind("__lao_btn_set_all_names", "click", function() {
      var v = document.getElementById("__lao_name_input").value;
      applyAction("set-all-names", v);
    });
    bind("__lao_btn_reset_all_names", "click", function() { applyAction("reset-all-names"); });
    bind("__lao_btn_tungy", "click", function() { applyAction("set-tungy"); });
    bind("__lao_btn_yellow_name", "click", function() { applyAction("set-yellow-owner"); });
    bind("__lao_btn_blue_name", "click", function() { applyAction("set-blue-lilbig"); });
    bind("__lao_btn_rgb_name", "click", function() { applyAction("toggle-rgb-name"); });
    bind("__lao_chk_namelag", "change", function(e) { applyAction("set-name-lag", { enabled: e.target.checked }); });
    bind("__lao_slider_lag", "input", function(e) { applyAction("set-name-lag", { speed: Number(e.target.value) }); });
    bind("__lao_btn_add_lag", "click", function() {
      STATE.lagNames.push("NewName" + (STATE.lagNames.length + 1));
      renderLagNamesUI();
      notifyParent();
    });

    var onColorSlider = function() {
      var r = Number(document.getElementById("__lao_slider_r").value);
      var g = Number(document.getElementById("__lao_slider_g").value);
      var b = Number(document.getElementById("__lao_slider_b").value);
      STATE.redValue = r; STATE.greenValue = g; STATE.blueValue = b;
      updateSwatch({ r: r, g: g, b: b });
    };
    bind("__lao_slider_r", "input", onColorSlider);
    bind("__lao_slider_g", "input", onColorSlider);
    bind("__lao_slider_b", "input", onColorSlider);
    bind("__lao_btn_set_color", "click", function() {
      applyAction("set-color", { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue });
    });
    bind("__lao_btn_set_all_colors", "click", function() {
      applyAction("set-all-colors", { r: STATE.redValue, g: STATE.greenValue, b: STATE.blueValue });
    });
    bind("__lao_btn_reset_all_colors", "click", function() { applyAction("reset-all-colors"); });
    bind("__lao_chk_apply_all", "change", function(e) { applyAction("set-apply-all", e.target.checked); });
    bind("__lao_btn_hdr_white", "click", function() { applyAction("set-color", { r: 20, g: 20, b: 20 }); });
    bind("__lao_btn_rainbow", "click", function() { applyAction("set-rainbow", { enabled: !STATE.isRainbowOn, brightness: STATE.rainbowBrightness }); });
    bind("__lao_slider_bri", "input", function(e) { applyAction("set-rainbow", { brightness: Number(e.target.value) }); });
    bind("__lao_chk_strobe", "change", function(e) { applyAction("set-strobe", { enabled: e.target.checked }); });
    bind("__lao_slider_strobe", "input", function(e) { applyAction("set-strobe", { speed: Number(e.target.value) }); });
    bind("__lao_strobe_m0", "change", function() { applyAction("set-strobe", { mode: 0 }); });
    bind("__lao_strobe_m1", "change", function() { applyAction("set-strobe", { mode: 1 }); });

    bind("__lao_btn_refresh_prefabs", "click", function() { renderPrefabListUI(); showToast("Prefabs refreshed (" + STATE.prefabs.length + ")"); });
    bind("__lao_btn_stop_spam", "click", function() { applyAction("stop-all-spam"); });
    bind("__lao_off_0", "click", function() { applyAction("set-spawn-offset", 0); });
    bind("__lao_off_1", "click", function() { applyAction("set-spawn-offset", 1); });
    bind("__lao_off_2", "click", function() { applyAction("set-spawn-offset", 2); });
    bind("__lao_btn_add_prefab", "click", function() {
      var p = String(document.getElementById("__lao_custom_prefab").value || "").trim();
      if (p) {
        if (STATE.prefabs.indexOf(p) === -1) STATE.prefabs.push(p);
        renderPrefabListUI();
        applyAction("spawn-prefab", p);
      }
    });
    window.__laoSetCam = function(c) { applyAction("set-camera", c); };
    window.__laoPlayClip = function(c) { applyAction("play-clip", c); };
    bind("__lao_btn_start_mic", "click", function() { applyAction("start-mic-test"); });
    bind("__lao_btn_disable_clip", "click", function() { applyAction("disable-voiceclip"); });
    bind("__lao_btn_mic_mute", "click", function() { applyAction("toggle-mic-mute"); });
    bind("__lao_chk_mon_voice", "change", function(e) { applyAction("set-monitor-voice", e.target.checked); });
    bind("__lao_chk_mon_sound", "change", function(e) { applyAction("set-monitor-sounds", e.target.checked); });
    bind("__lao_chk_loop", "change", function(e) { applyAction("set-sound-loop", e.target.checked); });
    bind("__lao_slider_micvol", "input", function(e) { applyAction("set-mic-volume", Number(e.target.value)); });
    bind("__lao_slider_sndvol", "input", function(e) { applyAction("set-sound-volume", Number(e.target.value)); });
    bind("__lao_slider_pitch", "input", function(e) { applyAction("set-pitch", Number(e.target.value)); });
    bind("__lao_btn_upload_clip", "click", function() {
      var finp = document.getElementById("__lao_audio_file");
      if (finp) finp.click();
    });
    bind("__lao_audio_file", "change", function(e) {
      var files = e.target && e.target.files ? Array.prototype.slice.call(e.target.files) : [];
      if (!files.length) return;
      var labelEl = document.getElementById("__lao_custom_clip_name");
      var customLabel = labelEl && labelEl.value ? labelEl.value.trim() : "";
      files.forEach(function(file, idx) {
        var finalName = (files.length === 1 && customLabel) ? customLabel : (file.name.replace(/[.][^.]+$/, "") || file.name);
        file.arrayBuffer().then(function(buf) {
          addCustomClipData(finalName, guessAudioMime(file.name, file.type), buf, idx === 0);
        }).catch(function() {
          showToast("Could not read " + file.name);
        });
      });
      if (labelEl) labelEl.value = "";
      e.target.value = "";
    });
    var uploadCard = document.getElementById("__lao_upload_card");
    if (uploadCard) {
      uploadCard.addEventListener("dragover", function(e) { e.preventDefault(); uploadCard.style.borderColor = "#4ade80"; });
      uploadCard.addEventListener("dragleave", function() { uploadCard.style.borderColor = "rgba(34,197,94,0.65)"; });
      uploadCard.addEventListener("drop", function(e) {
        e.preventDefault();
        uploadCard.style.borderColor = "rgba(34,197,94,0.65)";
        var dropped = e.dataTransfer && e.dataTransfer.files ? Array.prototype.slice.call(e.dataTransfer.files) : [];
        dropped.forEach(function(file, idx) {
          var finalName = file.name.replace(/[.][^.]+$/, "") || file.name;
          file.arrayBuffer().then(function(buf) {
            addCustomClipData(finalName, guessAudioMime(file.name, file.type), buf, idx === 0);
          }).catch(function() {
            showToast("Could not read " + file.name);
          });
        });
      });
    }

    renderLagNamesUI();
    renderPrefabListUI();
    renderCamerasUI();
    renderVoicePresetsUI();
    renderCustomClipsUI();
    renderSoundClipsUI();
    updateSwatch(STATE.color);
    updateLeaderboardUI();
    syncFormValues();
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
    if (d.type === "studymath:lethal-ape-action") {
      applyAction(d.action, d.payload);
    } else if (d.type === "studymath:lethal-ape-set-name") {
      applyAction("set-name", d.name);
    } else if (d.type === "studymath:lethal-ape-set-color") {
      if (d.mode === "rainbow") applyAction("set-rainbow", { enabled: true });
      else if (d.mode === "strobe") applyAction("set-strobe", { enabled: true });
      else if (d.color) applyAction("set-color", d.color);
    } else if (d.type === "studymath:lethal-ape-toggle-panel") {
      var modal = document.getElementById("__lao_modal");
      if (modal) modal.style.display = modal.style.display === "flex" ? "none" : "flex";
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
 * Injects the full Owner Engine directly into the inner 793-fix.html frame via ptCleanAds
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
