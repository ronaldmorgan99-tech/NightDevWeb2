// Builds the configured server list with a live status check applied.
// Shared by the local Express server (server.ts) and the Vercel function (api/[...path].ts).

import type { IDatabase } from './db';
import {
  getConfiguredServers,
  getPilotPublicEndpoint,
  getPilotQueryPort,
  getPilotServerCode,
  isPilotEnabled,
  PILOT_SERVER_NAME,
  UNTURNED_APP_ID,
  type ConfiguredServer
} from './configuredServers.js';
import { queryA2sInfo } from './a2sQuery.js';
import {
  checkA2sServerStatus,
  checkSteamServerStatus,
  notConfiguredStatus,
  type LiveServerStatus
} from './serverStatus.js';
import { resolveSteamApiKey } from './steamAuth.js';

/**
 * Resolves the pilot server's live status.
 *   1. Direct A2S query, when NIGHTRESPAWN_PILOT_PUBLIC_ADDRESS is set (real latency + players).
 *   2. Steam master server list via the Steam Web API, when a Steam key is available.
 * If neither source can confirm the server, the result is Offline (unreachable). Unknown is only
 * returned when no check method is configured at all.
 */
export async function resolveLiveStatus(
  db?: IDatabase,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  query: typeof queryA2sInfo = queryA2sInfo
): Promise<LiveServerStatus> {
  const endpoint = getPilotPublicEndpoint(env);
  const queryPort = getPilotQueryPort(env);

  let direct: LiveServerStatus | null = null;
  if (endpoint && queryPort) {
    direct = await checkA2sServerStatus({ host: endpoint.host, queryPort, query });
    if (direct.online) return direct;
  }

  let apiKey: string | undefined;
  try {
    apiKey = await resolveSteamApiKey(db);
  } catch {
    apiKey = undefined;
  }
  const steam = await checkSteamServerStatus({
    serverCode: getPilotServerCode(env),
    serverName: PILOT_SERVER_NAME,
    appId: UNTURNED_APP_ID,
    apiKey,
    fetchImpl
  });

  if (steam.online) return steam;
  // Steam says "not listed" (a real answer) or could not be asked.
  if (steam.verified) return steam;
  if (direct) return direct; // direct query was attempted and nothing answered: unreachable
  return steam.state === 'unknown' ? notConfiguredStatus() : steam;
}

export async function getLiveConfiguredServers(
  db?: IDatabase,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<ConfiguredServer[]> {
  if (!isPilotEnabled(env)) return [];
  const live = await resolveLiveStatus(db, env, fetchImpl);
  return getConfiguredServers(env, live);
}
