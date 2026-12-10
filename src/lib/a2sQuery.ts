// Minimal Steam A2S_INFO query over UDP (https://developer.valvesoftware.com/wiki/Server_queries).
// Unturned answers A2S on game port + 1 (27016 for a game port of 27015).

import dgram from 'node:dgram';
import dns from 'node:dns';
import { isPrivateHost } from './publicAddress.js';

export type A2sInfo = {
  name: string;
  map: string;
  game: string;
  players: number;
  maxPlayers: number;
  bots: number;
  version: string;
  latencyMs: number;
};

const REQUEST_HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x54]);
const REQUEST_BODY = Buffer.from('Source Engine Query\0', 'latin1');

function readCString(buf: Buffer, offset: number): [string, number] {
  let end = buf.indexOf(0, offset);
  if (end === -1) end = buf.length;
  return [buf.toString('utf8', offset, end), end + 1];
}

/** Parses a 0x49 A2S_INFO response packet. Returns null when it is not one. */
export function parseA2sInfoResponse(buf: Buffer): Omit<A2sInfo, 'latencyMs'> | null {
  if (buf.length < 6 || buf.readInt32LE(0) !== -1 || buf[4] !== 0x49) return null;
  try {
    let offset = 6; // header(4) + 'I'(1) + protocol(1)
    let name: string; let map: string; let folder: string; let game: string;
    [name, offset] = readCString(buf, offset);
    [map, offset] = readCString(buf, offset);
    [folder, offset] = readCString(buf, offset);
    [game, offset] = readCString(buf, offset);
    offset += 2; // app id
    const players = buf[offset++];
    const maxPlayers = buf[offset++];
    const bots = buf[offset++];
    offset += 4; // server type, environment, visibility, VAC
    const [version] = readCString(buf, offset);
    if (players === undefined || maxPlayers === undefined) return null;
    return { name, map, game: game || folder, players, maxPlayers, bots: bots ?? 0, version };
  } catch {
    return null;
  }
}

/**
 * Queries a game server with A2S_INFO. Resolves with the info, or rejects on timeout / bad reply.
 * The host must be publicly routable; private and loopback targets are refused.
 */
export async function queryA2sInfo(host: string, port: number, timeoutMs = 3000, options: { allowPrivateForTests?: boolean } = {}): Promise<A2sInfo> {
  if (!options.allowPrivateForTests && isPrivateHost(host)) throw new Error('A2S target is not a public address');
  const bare = host.startsWith('[') ? host.slice(1, -1) : host;
  const resolved = await dns.promises.lookup(bare, { family: 4 });
  if (!options.allowPrivateForTests && isPrivateHost(resolved.address)) throw new Error('A2S target resolves to a private address');

  return new Promise<A2sInfo>((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    let sentAt = 0;
    let challengeSent = false;
    let settled = false;
    const finish = (err: Error | null, value?: A2sInfo) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      if (err) reject(err); else resolve(value as A2sInfo);
    };
    const send = (challenge?: Buffer) => {
      sentAt = performance.now();
      const packet = challenge ? Buffer.concat([REQUEST_HEADER, REQUEST_BODY, challenge]) : Buffer.concat([REQUEST_HEADER, REQUEST_BODY]);
      socket.send(packet, port, resolved.address, (err) => { if (err) finish(err); });
    };
    const timer = setTimeout(() => finish(new Error('A2S query timed out')), timeoutMs);
    socket.on('error', (err) => finish(err));
    socket.on('message', (msg, rinfo) => {
      if (rinfo.address !== resolved.address) return;
      if (msg.length >= 9 && msg.readInt32LE(0) === -1 && msg[4] === 0x41 && !challengeSent) {
        challengeSent = true;
        send(msg.subarray(5, 9));
        return;
      }
      const info = parseA2sInfoResponse(msg);
      if (info) finish(null, { ...info, latencyMs: Math.max(1, Math.round(performance.now() - sentAt)) });
    });
    send();
  });
}
