import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SITE_SETTINGS_TABLE,
  getSiteSetting,
  normalizeAdminSettings,
  resolveDiscordWebhookSetting,
  upsertSiteSetting
} from '../src/lib/siteSettings.ts';
import { resolveSteamApiKey } from '../src/lib/steamAuth.ts';
import { ADMIN_SAFE_SETTINGS, isAdminSetting } from '../src/lib/settingsAllowlist.ts';

function recordingDb(rows: Record<string, string>) {
  const sql: string[] = [];
  return {
    sql,
    async queryOne(statement: string, params: any[] = []) {
      sql.push(statement);
      return params[0] in rows ? { value: rows[params[0]] } : null;
    },
    async query() { return []; },
    async execute() { return {}; }
  };
}

test('settings readers query the site_settings table, the one the admin POST writes to', async () => {
  assert.equal(SITE_SETTINGS_TABLE, 'site_settings');
  const db = recordingDb({ steam_api_key: ' key-from-admin ', discord_webhook_url: ' https://discord.test/hook ' });
  const previous = process.env.STEAM_API_KEY;
  try {
    delete process.env.STEAM_API_KEY;
    assert.equal(await resolveSteamApiKey(db as any), 'key-from-admin');
    assert.equal(await resolveDiscordWebhookSetting(db as any), 'https://discord.test/hook');
    assert.equal(db.sql.length, 2);
    for (const statement of db.sql) {
      assert.match(statement, /FROM\s+site_settings\s+WHERE/i);
      assert.doesNotMatch(statement, /FROM\s+settings\b/i);
    }
  } finally {
    if (previous === undefined) delete process.env.STEAM_API_KEY;
    else process.env.STEAM_API_KEY = previous;
  }
});

test('STEAM_API_KEY env var stays the first choice and skips the database', async () => {
  const db = recordingDb({ steam_api_key: 'db-key' });
  const previous = process.env.STEAM_API_KEY;
  try {
    process.env.STEAM_API_KEY = '  env-key ';
    assert.equal(await resolveSteamApiKey(db as any), 'env-key');
    assert.equal(db.sql.length, 0);
  } finally {
    if (previous === undefined) delete process.env.STEAM_API_KEY;
    else process.env.STEAM_API_KEY = previous;
  }
});

test('missing, blank or failing lookups resolve to undefined / empty string', async () => {
  assert.equal(await getSiteSetting(undefined, 'steam_api_key'), undefined);
  assert.equal(await getSiteSetting(recordingDb({ steam_api_key: '   ' }) as any, 'steam_api_key'), undefined);
  const broken = { async queryOne() { throw new Error('no such table'); }, async query() { return []; }, async execute() { return {}; } };
  assert.equal(await getSiteSetting(broken as any, 'steam_api_key'), undefined);
  assert.equal(await resolveDiscordWebhookSetting(broken as any), '');
});

test('normalizeAdminSettings keeps allowlisted keys, reports unknown ones and validates the accent color', () => {
  const result = normalizeAdminSettings([
    { key: 'site_name', value: '  NightRespawn ' },
    { key: 'primary_accent_color', value: '#FF00AA' },
    { key: 'maintenance_mode', value: true },
    { key: 'custom_css', value: 'body{display:none}' },
    { key: 'feature_flags', value: { a: 1 } },
    { key: 'site_name', value: 'Last Wins' }
  ]);
  assert.deepEqual(result.accepted, [
    { key: 'site_name', value: 'Last Wins' },
    { key: 'primary_accent_color', value: '#FF00AA' },
    { key: 'feature_flags', value: '{"a":1}' }
  ]);
  assert.deepEqual(result.ignored, ['maintenance_mode', 'custom_css']);
  assert.deepEqual(result.invalid, []);

  const bad = normalizeAdminSettings([{ key: 'primary_accent_color', value: 'red; background:url(x)' }]);
  assert.equal(bad.accepted.length, 0);
  assert.equal(bad.invalid.length, 1);
  assert.ok(isAdminSetting('primary_accent_color'));
  assert.ok(ADMIN_SAFE_SETTINGS.includes('steam_api_key'));
  for (const unwired of ['maintenance_mode', 'allow_registrations', 'require_email_verification', 'session_timeout_minutes', 'max_login_attempts', 'custom_css']) {
    assert.equal(isAdminSetting(unwired), false, `${unwired} must not be savable until it is wired`);
  }
});

// Runs against a real temp SQLite database (node --test isolates each file in its own process).
const dir = mkdtempSync(join(tmpdir(), 'nd-site-settings-'));
const dbPath = join(dir, 'settings.db');

test('seed adds primary_accent_color, and upsert inserts new keys and updates existing ones', async (t) => {
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.DATABASE_URL = dbPath;
  delete process.env.TURSO_DATABASE_URL;
  const previous = process.env.STEAM_API_KEY;
  delete process.env.STEAM_API_KEY;
  t.after(() => { if (previous !== undefined) process.env.STEAM_API_KEY = previous; });

  const { default: db, initDb } = await import('../src/lib/db.ts');
  await initDb();
  await initDb(); // idempotent

  assert.equal(await getSiteSetting(db, 'primary_accent_color'), '#00f3ff');

  // Existing seeded row (steam_api_key is '' by default): update it and read it back through the Steam resolver.
  assert.equal(await resolveSteamApiKey(db), undefined);
  await upsertSiteSetting(db, 'steam_api_key', 'abc123');
  assert.equal(await resolveSteamApiKey(db), 'abc123');

  // A key with no row yet is inserted instead of silently skipped.
  await upsertSiteSetting(db, 'twitch_client_id', 'client-1');
  assert.equal(await getSiteSetting(db, 'twitch_client_id'), 'client-1');
  await db.execute('DELETE FROM site_settings WHERE `key` = ?', ['twitch_client_id']);
  await upsertSiteSetting(db, 'twitch_client_id', 'client-2');
  assert.equal(await getSiteSetting(db, 'twitch_client_id'), 'client-2');

  // The Discord webhook the admin saves is the one the error tracker reads.
  await upsertSiteSetting(db, 'discord_webhook_url', 'https://discord.test/hook');
  assert.equal(await resolveDiscordWebhookSetting(db), 'https://discord.test/hook');

  const rows = await db.query<any>('SELECT `key` FROM site_settings WHERE `key` = ?', ['steam_api_key']);
  assert.equal(rows.length, 1, 'upsert must not duplicate rows');
});

test('server.ts and api handler read settings through the shared helpers, not a "settings" table', () => {
  for (const file of ['../server.ts', '../api/[...path].ts', '../src/lib/steamAuth.ts']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /FROM settings\b/, `${file} still queries a "settings" table`);
  }
});
