// Live status for the NightRespawnPilot Unturned server.
//
// Two real sources, tried in this order (see liveServers.ts):
//   1. Steam A2S query over UDP (a2sQuery.ts) to the server's PUBLIC address, when one is
//      configured with NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS. Gives player count and a measured latency.
//   2. The Steam master server list via the Steam Web API method
//      IGameServersService/GetServerList. It works from a serverless function without any public IP,
//      but needs a Steam Web API key (STEAM_API_KEY env var, or the steam_api_key admin setting).
//
// State rules:
//   - 'online'  : a source confirmed the server (with its real player count).
//   - 'offline' : a check ran and the server did not answer / is not listed / the source was unreachable.
//   - 'unknown' : no check method is configured at all, so nothing was attempted.

export type LiveServerState = 'online' | 'offline' | 'unknown';

export type LiveServerStatus = {
  /** True only when a source gave a definitive answer (online, or confirmed absent). */
  verified: boolean;
  online: boolean;
  state: LiveServerState;
  players: number | null;
  maxPlayers: number | null;
  map: string | null;
  version: string | null;
  name: string | null;
  /** Measured round-trip time to the game server in ms. Only set by a direct A2S query. */
  latencyMs: number | null;
  source: 'steam_web_api' | 'a2s' | 'none';
  detail: string;
  checkedAt: string;
};

type SteamListedServer = {
  steamid?: string;
  name?: string;
  players?: number;
  max_players?: number;
  map?: string;
  version?: string;
  appid?: number;
};

const STEAM_SERVER_LIST_URL = 'https://api.steampowered.com/IGameServersService/GetServerList/v1/';
export const STATUS_CACHE_TTL_MS = 30_000;
const TIMEOUT_MS = 4_000;

const cache = new Map<string, { at: number; value: LiveServerStatus }>();

export const resetServerStatusCache = () => {
  cache.clear();
};

export const readStatusCache = (key: string, nowMs: number): LiveServerStatus | null => {
  const hit = cache.get(key);
  return hit && nowMs - hit.at < STATUS_CACHE_TTL_MS ? hit.value : null;
};

export const writeStatusCache = (key: string, nowMs: number, value: LiveServerStatus) => {
  cache.set(key, { at: nowMs, value });
};

const empty = (state: LiveServerState, verified: boolean, source: LiveServerStatus['source'], detail: string, now: Date): LiveServerStatus => ({
  verified,
  online: false,
  state,
  players: state === 'offline' ? 0 : null,
  maxPlayers: null,
  map: null,
  version: null,
  name: null,
  latencyMs: null,
  source,
  detail,
  checkedAt: now.toISOString()
});

/** No check method is configured, so nothing was attempted. */
export const notConfiguredStatus = (now: Date = new Date()): LiveServerStatus =>
  empty('unknown', false, 'none', 'Live status is not set up yet.', now);

/** A check was attempted but the server (or Steam) could not be reached. Reported as offline/unreachable. */
export const unreachableStatus = (source: LiveServerStatus['source'], detail: string, now: Date = new Date()): LiveServerStatus =>
  empty('offline', false, source, detail, now);

export const confirmedOfflineStatus = (source: LiveServerStatus['source'], detail: string, now: Date = new Date()): LiveServerStatus =>
  empty('offline', true, source, detail, now);

export async function checkSteamServerStatus(options: {
  serverCode: string;
  serverName: string;
  appId: number;
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  useCache?: boolean;
}): Promise<LiveServerStatus> {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now ? options.now() : new Date();
  const apiKey = String(options.apiKey || '').trim();

  if (!/^\d{17}$/.test(options.serverCode)) {
    return notConfiguredStatus(now);
  }
  if (!apiKey) {
    return notConfiguredStatus(now);
  }

  const cacheKey = `steam:${options.appId}:${options.serverCode}:${options.serverName}`;
  if (options.useCache !== false) {
    const hit = readStatusCache(cacheKey, now.getTime());
    if (hit) return hit;
  }

  const url = new URL(STEAM_SERVER_LIST_URL);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('limit', '50');
  url.searchParams.set('filter', `\\appid\\${options.appId}\\name_match\\${options.serverName}*`);

  let result: LiveServerStatus;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url.toString(), { signal: controller.signal });
    if (!response.ok) {
      result = unreachableStatus('steam_web_api', 'Steam did not return a usable answer.', now);
    } else {
      const body: any = await response.json();
      const servers: SteamListedServer[] = Array.isArray(body?.response?.servers) ? body.response.servers : [];
      const match = servers.find((server) => String(server.steamid || '') === options.serverCode);
      if (match) {
        result = {
          verified: true,
          online: true,
          state: 'online',
          players: Number.isFinite(Number(match.players)) ? Number(match.players) : 0,
          maxPlayers: Number.isFinite(Number(match.max_players)) ? Number(match.max_players) : null,
          map: match.map ? String(match.map) : null,
          version: match.version ? String(match.version) : null,
          name: match.name ? String(match.name) : null,
          latencyMs: null,
          source: 'steam_web_api',
          detail: 'Listed on the Steam master server.',
          checkedAt: now.toISOString()
        };
      } else {
        result = confirmedOfflineStatus('steam_web_api', 'Not listed on the Steam master server.', now);
      }
    }
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'Steam did not respond in time' : 'Steam could not be reached';
    // The detail is public-safe: it never includes the request URL or the API key.
    result = unreachableStatus('steam_web_api', `${reason}.`, now);
  } finally {
    clearTimeout(timer);
  }

  writeStatusCache(cacheKey, now.getTime(), result);
  return result;
}

export async function checkA2sServerStatus(options: {
  host: string;
  queryPort: number;
  query: (host: string, port: number, timeoutMs?: number) => Promise<{ name: string; map: string; players: number; maxPlayers: number; version: string; latencyMs: number }>;
  now?: () => Date;
  useCache?: boolean;
}): Promise<LiveServerStatus> {
  const now = options.now ? options.now() : new Date();
  const cacheKey = `a2s:${options.host}:${options.queryPort}`;
  if (options.useCache !== false) {
    const hit = readStatusCache(cacheKey, now.getTime());
    if (hit) return hit;
  }
  let result: LiveServerStatus;
  try {
    const info = await options.query(options.host, options.queryPort, TIMEOUT_MS);
    result = {
      verified: true,
      online: true,
      state: 'online',
      players: info.players,
      maxPlayers: info.maxPlayers,
      map: info.map || null,
      version: info.version || null,
      name: info.name || null,
      latencyMs: info.latencyMs,
      source: 'a2s',
      detail: 'Answered a direct server query.',
      checkedAt: now.toISOString()
    };
  } catch {
    result = unreachableStatus('a2s', 'The server did not answer a status query.', now);
  }
  writeStatusCache(cacheKey, now.getTime(), result);
  return result;
}
