// Shared helpers for showing the live game-server status in the UI (home banner, sidebar).
// The data comes from /api/servers, which is backed by a real server query (see serverStatus.ts).

export type NetworkServer = {
  name?: string;
  status?: string;
  players?: number | null;
  max_players?: number | null;
  latency_ms?: number | null;
};

export type NetworkStatusState = 'checking' | 'online' | 'offline' | 'unknown';

export type NetworkStatusSummary = {
  state: NetworkStatusState;
  /** Short banner text, e.g. "NightRespawnPilot online · 3 players". */
  label: string;
  /** Short label for compact indicators: ONLINE, OFFLINE, CHECKING, NOT SET UP. */
  short: string;
  players: number | null;
  /** Measured latency in ms. Null unless the live check actually measured one. */
  latencyMs: number | null;
};

export async function fetchServerList(): Promise<NetworkServer[]> {
  const response = await fetch('/api/servers');
  if (!response.ok) throw new Error('Failed to load server status');
  const body = await response.json();
  return Array.isArray(body) ? body : [];
}

export function summarizeNetworkStatus(
  servers: NetworkServer[] | undefined,
  flags: { isLoading?: boolean; isError?: boolean } = {}
): NetworkStatusSummary {
  if (flags.isLoading && !servers) {
    return { state: 'checking', label: 'Checking server status…', short: 'CHECKING', players: null, latencyMs: null };
  }
  if (flags.isError || !servers) {
    return { state: 'unknown', label: 'Server status unavailable', short: 'UNAVAILABLE', players: null, latencyMs: null };
  }
  const online = servers.filter((server) => server.status === 'online');
  if (online.length > 0) {
    const players = online.reduce((sum, server) => sum + (Number(server.players) || 0), 0);
    const latencies = online.map((server) => server.latency_ms).filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
    const latencyMs = latencies.length > 0 ? Math.min(...latencies) : null;
    const who = online.length === 1 && online[0].name ? online[0].name : `${online.length} servers`;
    return {
      state: 'online',
      label: `${who} online · ${players} ${players === 1 ? 'player' : 'players'}`,
      short: 'ONLINE',
      players,
      latencyMs
    };
  }
  if (servers.some((server) => server.status === 'offline')) {
    const who = servers.length === 1 && servers[0].name ? servers[0].name : 'Game servers';
    return { state: 'offline', label: `${who} offline`, short: 'OFFLINE', players: 0, latencyMs: null };
  }
  if (servers.length === 0) {
    return { state: 'unknown', label: 'No game server configured', short: 'NONE', players: null, latencyMs: null };
  }
  return { state: 'unknown', label: 'Server status not set up', short: 'NOT SET UP', players: null, latencyMs: null };
}
