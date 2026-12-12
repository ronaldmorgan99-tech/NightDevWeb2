// Read-only staff health checks for the admin Network Status card.
// Shared by the local Express server (server.ts) and the Vercel function (api/[...path].ts).
// Never include the Steam API key (or any secret) in the result.

import type { IDatabase } from './db';
import { getLiveConfiguredServers } from './liveServers.js';
import { resolveSteamApiKey } from './steamAuth.js';

export type AdminHealthLevel = 'online' | 'offline' | 'unknown';

export interface AdminHealth {
  database: AdminHealthLevel;
  steam_key_configured: boolean;
  steam_servers: AdminHealthLevel;
}

const LEVELS = new Set<AdminHealthLevel>(['online', 'offline', 'unknown']);

export function isAdminHealthLevel(value: unknown): value is AdminHealthLevel {
  return typeof value === 'string' && LEVELS.has(value as AdminHealthLevel);
}

async function pingDatabase(db: IDatabase): Promise<AdminHealthLevel> {
  try {
    const row = await db.queryOne<{ ok?: unknown }>('SELECT 1 AS ok');
    return row ? 'online' : 'unknown';
  } catch {
    return 'offline';
  }
}

function summarizeSteamServers(servers: Array<{ status?: string; verified?: boolean }>): AdminHealthLevel {
  if (servers.some((server) => server.status === 'online')) return 'online';
  // Public pages show an unreachable check as Offline; for staff, only a confirmed answer counts as offline.
  if (servers.some((server) => server.status === 'offline' && server.verified)) return 'offline';
  return 'unknown';
}

export async function getAdminHealth(
  db: IDatabase,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<AdminHealth> {
  const database = await pingDatabase(db);

  let steam_key_configured = false;
  try {
    const key = await resolveSteamApiKey(db);
    steam_key_configured = Boolean(key && String(key).trim());
  } catch {
    steam_key_configured = false;
  }

  let steam_servers: AdminHealthLevel = 'unknown';
  try {
    steam_servers = summarizeSteamServers(await getLiveConfiguredServers(db, env, fetchImpl));
  } catch {
    steam_servers = 'unknown';
  }

  return { database, steam_key_configured, steam_servers };
}
