import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { checkA2sServerStatus, checkSteamServerStatus, resetServerStatusCache } from '../src/lib/serverStatus.ts';
import { parseA2sInfoResponse, queryA2sInfo } from '../src/lib/a2sQuery.ts';
import { resolveLiveStatus } from '../src/lib/liveServers.ts';
import { getConfiguredServers, getPilotQueryPort } from '../src/lib/configuredServers.ts';

const CODE = '90298158635345928';
const base = { serverCode: CODE, serverName: 'NightRespawnPilot', appId: 304930, useCache: false };
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('without a Steam Web API key or public address the status is unknown and Steam is not called', async () => {
  let called = false;
  const live = await checkSteamServerStatus({ ...base, apiKey: '', fetchImpl: (async () => { called = true; return jsonResponse({}); }) as typeof fetch });
  assert.equal(called, false);
  assert.equal(live.verified, false);
  assert.equal(live.state, 'unknown');
  const [server] = getConfiguredServers({}, live);
  assert.equal(server.status, 'unknown');
  assert.equal(server.players, null);
  assert.equal(server.verified, false);
  assert.equal(server.server_code, CODE);
  assert.equal(server.status_detail, 'Live status is not set up yet.');
  assert.doesNotMatch(server.status_detail, /Steam Web API key/i);
});

test('a configured server code alone never marks the server online', () => {
  const [server] = getConfiguredServers({});
  assert.equal(server.status, 'unknown');
  assert.equal(server.players, null);
});

test('a server listed on the Steam master server with our SteamID is online with its real player count', async () => {
  let requested = '';
  const fetchImpl = (async (url: string) => {
    requested = url;
    return jsonResponse({ response: { servers: [
      { steamid: '90000000000000001', name: 'NightRespawnPilot clone', players: 9 },
      { steamid: CODE, name: 'NightRespawnPilot', players: 3, max_players: 24, map: 'PEI', version: '3.26.3.15' }
    ] } });
  }) as typeof fetch;
  const live = await checkSteamServerStatus({ ...base, apiKey: 'k', fetchImpl });
  const filter = new URL(requested).searchParams.get('filter');
  assert.equal(filter, '\\appid\\304930\\name_match\\NightRespawnPilot*');
  const [server] = getConfiguredServers({}, live);
  assert.equal(server.status, 'online');
  assert.equal(server.players, 3);
  assert.equal(server.max_players, 24);
  assert.equal(server.status_source, 'steam_web_api');
});

test('a successful Steam lookup without our SteamID reports offline with zero players', async () => {
  const fetchImpl = (async () => jsonResponse({ response: {} })) as typeof fetch;
  const [server] = getConfiguredServers({}, await checkSteamServerStatus({ ...base, apiKey: 'k', fetchImpl }));
  assert.equal(server.status, 'offline');
  assert.equal(server.players, 0);
  assert.equal(server.verified, true);
});

test('Steam errors and network failures report the server as offline (unreachable), never online', async () => {
  const forbidden = (async () => jsonResponse({}, 403)) as typeof fetch;
  const failing = (async () => { throw new Error('boom'); }) as typeof fetch;
  for (const fetchImpl of [forbidden, failing]) {
    const live = await checkSteamServerStatus({ ...base, apiKey: 'k', fetchImpl });
    const [server] = getConfiguredServers({}, live);
    assert.equal(server.status, 'offline');
    assert.equal(server.players, 0);
    assert.equal(server.latency_ms, null);
    assert.equal(server.verified, false);
  }
});

test('the error detail never leaks the API key', async () => {
  const failing = (async () => { throw new Error('https://api.steampowered.com/?key=secret-key'); }) as typeof fetch;
  const live = await checkSteamServerStatus({ ...base, apiKey: 'secret-key', fetchImpl: failing });
  assert.doesNotMatch(live.detail, /secret-key/);
});

test('verified results are cached briefly so page refreshes do not hammer Steam', async () => {
  resetServerStatusCache();
  let calls = 0;
  const fetchImpl = (async () => { calls += 1; return jsonResponse({ response: { servers: [] } }); }) as typeof fetch;
  const t0 = new Date('2026-11-25T23:00:00Z');
  await checkSteamServerStatus({ ...base, useCache: true, apiKey: 'k', fetchImpl, now: () => t0 });
  await checkSteamServerStatus({ ...base, useCache: true, apiKey: 'k', fetchImpl, now: () => new Date(t0.getTime() + 10_000) });
  assert.equal(calls, 1);
  await checkSteamServerStatus({ ...base, useCache: true, apiKey: 'k', fetchImpl, now: () => new Date(t0.getTime() + 31_000) });
  assert.equal(calls, 2);
  resetServerStatusCache();
});

test('Servers page shows the live status panel at the top and no fake Network Health panel', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const page = readFileSync(join(here, '../src/pages/ServersPage.tsx'), 'utf8');
  assert.match(page, /data-testid="live-server-status"/);
  assert.doesNotMatch(page, /Network Health/);
  assert.doesNotMatch(page, /'Frankfurt', 'London'/);
  assert.ok(page.indexOf('<LiveStatusPanel') < page.indexOf('data-testid="server-stats"'), 'panel renders above the stats');
});

test('both API entry points use the live status loader', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const rel of ['../server.ts', '../api/[...path].ts']) {
    const src = readFileSync(join(here, rel), 'utf8');
    assert.match(src, /getLiveConfiguredServers\(db\)/, rel);
    assert.doesNotMatch(src, /getConfiguredServers\(\)/, rel);
  }
});

test('public status_detail never carries developer diagnostics', async () => {
  const forbidden = (async () => jsonResponse({}, 403)) as typeof fetch;
  const [server] = getConfiguredServers({}, await checkSteamServerStatus({ ...base, apiKey: 'k', fetchImpl: forbidden }));
  assert.equal(server.status, 'offline');
  assert.doesNotMatch(server.status_detail, /HTTP 403|api key|key=/i);
});

// ---- Direct A2S query ----

const cstr = (s: string) => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]);
const a2sInfoPacket = (players: number, max: number) => Buffer.concat([
  Buffer.from([0xff, 0xff, 0xff, 0xff, 0x49, 17]),
  cstr('NightRespawnPilot'), cstr('PEI'), cstr('unturned'), cstr('Unturned'),
  Buffer.from([0x90, 0x71, players, max, 0, 0x64, 0x6c, 0, 0]),
  cstr('3.26.3.15')
]);

test('parseA2sInfoResponse reads name, map, players and version from an A2S_INFO reply', () => {
  const info = parseA2sInfoResponse(a2sInfoPacket(5, 8));
  assert.ok(info);
  assert.equal(info!.name, 'NightRespawnPilot');
  assert.equal(info!.map, 'PEI');
  assert.equal(info!.players, 5);
  assert.equal(info!.maxPlayers, 8);
  assert.equal(info!.version, '3.26.3.15');
  assert.equal(parseA2sInfoResponse(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x41, 1, 2, 3, 4])), null);
});

test('queryA2sInfo refuses private and loopback targets without sending anything', async () => {
  for (const host of ['172.30.0.2', '127.0.0.1', '10.0.0.5', '192.168.1.9', 'localhost']) {
    await assert.rejects(queryA2sInfo(host, 27016, 200), /not a public address/);
  }
});

test('a direct A2S answer is online with players and a measured latency', async () => {
  const live = await checkA2sServerStatus({
    host: 'play.example.com', queryPort: 27016, useCache: false,
    query: async () => ({ name: 'NightRespawnPilot', map: 'PEI', players: 4, maxPlayers: 8, version: '3.26.3.15', latencyMs: 42 })
  });
  const [server] = getConfiguredServers({ NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS: 'play.example.com:27015' }, live);
  assert.equal(server.status, 'online');
  assert.equal(server.players, 4);
  assert.equal(server.max_players, 8);
  assert.equal(server.latency_ms, 42);
  assert.equal(server.status_source, 'a2s');
  assert.equal(server.public_address, 'play.example.com:27015');
});

test('an unanswered A2S query reports offline with no latency', async () => {
  const live = await checkA2sServerStatus({ host: 'play.example.com', queryPort: 27016, useCache: false, query: async () => { throw new Error('timeout'); } });
  const [server] = getConfiguredServers({}, live);
  assert.equal(server.status, 'offline');
  assert.equal(server.latency_ms, null);
  assert.equal(server.players, 0);
});

test('A2S port is game port + 1 unless overridden, and private public-address values are ignored', () => {
  assert.equal(getPilotQueryPort({ NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS: 'play.example.com:27015' }), 27016);
  assert.equal(getPilotQueryPort({ NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS: 'play.example.com:27015', NIGHTRESPAWN_PILOT_QUERY_PORT: '30000' }), 30000);
  assert.equal(getPilotQueryPort({ NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS: '172.30.0.2:27015' }), null);
  assert.equal(getConfiguredServers({ NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS: '192.168.0.4:27015' })[0].public_address, null);
});

test('resolveLiveStatus falls back to Steam when the direct query fails, and reports offline when nothing answers', async () => {
  resetServerStatusCache();
  const env = { NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS: 'play.example.com:27015', STEAM_API_KEY: 'k' } as NodeJS.ProcessEnv;
  const prevKey = process.env.STEAM_API_KEY;
  process.env.STEAM_API_KEY = 'k';
  try {
    const down = async () => { throw new Error('timeout'); };
    const listed = (async () => jsonResponse({ response: { servers: [{ steamid: CODE, players: 2, max_players: 8 }] } })) as typeof fetch;
    const live = await resolveLiveStatus(undefined, env, listed, down as any);
    assert.equal(live.state, 'online');
    assert.equal(live.source, 'steam_web_api');
    resetServerStatusCache();
    const steamDown = (async () => { throw new Error('net'); }) as typeof fetch;
    const none = await resolveLiveStatus(undefined, env, steamDown, down as any);
    assert.equal(none.state, 'offline');
  } finally {
    if (prevKey === undefined) delete process.env.STEAM_API_KEY; else process.env.STEAM_API_KEY = prevKey;
    resetServerStatusCache();
  }
});

test('queryA2sInfo completes the challenge handshake against a real UDP socket', async () => {
  const dgram = await import('node:dgram');
  const server = dgram.createSocket('udp4');
  let requests = 0;
  server.on('message', (msg, rinfo) => {
    requests += 1;
    const hasChallenge = msg.length > 5 + 'Source Engine Query\0'.length;
    if (!hasChallenge) {
      server.send(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x41, 1, 2, 3, 4]), rinfo.port, rinfo.address);
    } else {
      assert.deepEqual([...msg.subarray(msg.length - 4)], [1, 2, 3, 4]);
      server.send(a2sInfoPacket(3, 8), rinfo.port, rinfo.address);
    }
  });
  await new Promise<void>((resolve) => server.bind(0, '127.0.0.1', () => resolve()));
  try {
    const info = await queryA2sInfo('127.0.0.1', server.address().port, 1500, { allowPrivateForTests: true });
    assert.equal(requests, 2);
    assert.equal(info.players, 3);
    assert.equal(info.maxPlayers, 8);
    assert.ok(info.latencyMs >= 1);
  } finally {
    server.close();
  }
});

test('the private internal address is never part of the public server payload', () => {
  const [server] = getConfiguredServers({ NIGHTRESPAWN_PILOT_INTERNAL_ADDRESS: '172.30.0.2:27015' } as NodeJS.ProcessEnv);
  assert.equal('internal_address' in server, false);
  assert.doesNotMatch(JSON.stringify(server), /172\.30\.0\.2|10\.\d+\.\d+\.\d+|192\.168\./);
  assert.equal(server.public_address, null);
});

test('the Servers page no longer renders an internal address', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const page = readFileSync(join(here, '../src/pages/ServersPage.tsx'), 'utf8');
  assert.doesNotMatch(page, /internal[_ ]?address/i);
  assert.match(page, /isPrivateAddress/);
});

test('both API entry points redact private addresses from server rows', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const rel of ['../server.ts', '../api/[...path].ts']) {
    assert.match(readFileSync(join(here, rel), 'utf8'), /redactPrivateIp\(/, rel);
  }
});
