// Shared helpers for the `site_settings` key/value table.
// The admin Settings/Integrations pages write to this table, so every reader (Steam key, Discord
// webhook, public settings) must read from it too. Used by server.ts and api/[...path].ts.

import type { IDatabase } from './db';
import { isAdminSetting } from './settingsAllowlist.js';

export const SITE_SETTINGS_TABLE = 'site_settings';

// Backtick-quoted because `key` is reserved in MySQL; SQLite and libSQL accept backticks too.
const SELECT_SETTING_SQL = `SELECT value FROM ${SITE_SETTINGS_TABLE} WHERE \`key\` = ?`;
const SELECT_EXISTS_SQL = `SELECT \`key\` FROM ${SITE_SETTINGS_TABLE} WHERE \`key\` = ?`;
const UPDATE_SETTING_SQL = `UPDATE ${SITE_SETTINGS_TABLE} SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE \`key\` = ?`;
const INSERT_SETTING_SQL = `INSERT INTO ${SITE_SETTINGS_TABLE} (\`key\`, value) VALUES (?, ?)`;

/** Reads one trimmed value from site_settings. Returns undefined when missing, blank, or on error. */
export async function getSiteSetting(db: IDatabase | undefined, key: string): Promise<string | undefined> {
  if (!db) return undefined;
  try {
    const row = await db.queryOne<{ value?: string | null }>(SELECT_SETTING_SQL, [key]);
    const value = String(row?.value ?? '').trim();
    return value || undefined;
  } catch {
    return undefined;
  }
}

/** Discord webhook used for error tracking: the env var is handled by callers, this is the admin setting. */
export async function resolveDiscordWebhookSetting(db: IDatabase | undefined): Promise<string> {
  return (await getSiteSetting(db, 'discord_webhook_url')) ?? '';
}

/** Insert-or-update one row. Portable across SQLite, libSQL/Turso and MySQL. */
export async function upsertSiteSetting(db: IDatabase, key: string, value: string): Promise<void> {
  const existing = await db.queryOne<{ key?: string }>(SELECT_EXISTS_SQL, [key]);
  if (existing) {
    await db.execute(UPDATE_SETTING_SQL, [value, key]);
  } else {
    await db.execute(INSERT_SETTING_SQL, [key, value]);
  }
}

export const ACCENT_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export interface NormalizedAdminSettings {
  /** Allowlisted settings with string values, ready to upsert. */
  accepted: Array<{ key: string; value: string }>;
  /** Keys that are not allowlisted. They are skipped, not written. */
  ignored: string[];
  /** Human-readable validation problems. When non-empty, nothing should be written. */
  invalid: string[];
}

export function normalizeAdminSettings(input: unknown): NormalizedAdminSettings {
  const result: NormalizedAdminSettings = { accepted: [], ignored: [], invalid: [] };
  if (!Array.isArray(input)) return result;

  const byKey = new Map<string, string>();
  for (const item of input) {
    const key = typeof item?.key === 'string' ? item.key.trim() : '';
    if (!key) continue;
    if (!isAdminSetting(key)) {
      if (!result.ignored.includes(key)) result.ignored.push(key);
      continue;
    }
    const raw = item.value;
    const value = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : JSON.stringify(raw);
    if (key === 'primary_accent_color' && !ACCENT_COLOR_PATTERN.test(value)) {
      result.invalid.push('primary_accent_color must be a hex color like #00f3ff');
      continue;
    }
    byKey.set(key, value); // last write wins when a key is repeated
  }

  result.accepted = [...byKey.entries()].map(([key, value]) => ({ key, value }));
  return result;
}
