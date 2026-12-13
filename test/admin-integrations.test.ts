import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filterOperatives, operativeLinkStatus } from '../src/lib/operativeFilters.ts';
import { getAdminHealth } from '../src/lib/adminHealth.ts';
import { resetServerStatusCache } from '../src/lib/serverStatus.ts';

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, '../src');
const PILOT_CODE = '90298158635345928';
const SECRET_KEY = 'super-secret-key-do-not-leak';

const walk = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|jsx)$/.test(extname(entry))) out.push(full);
  }
  return out;
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// (5) Remaining admin pages already use apiJson. This guard fails if a raw fetch('/api/admin…) comes back.
test('(5) no raw fetch("/api/admin…) remains in the frontend; admin pages use apiJson', () => {
  const files = walk(srcRoot);
  const offenders: string[] = [];
  const rawAdminFetch = /fetch\s*\(\s*(['"`])[^'"`]*\/api\/admin\b/;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (rawAdminFetch.test(source)) offenders.push(file.replace(srcRoot + '/', ''));
  }
  assert.deepEqual(offenders, [], `raw fetch of /api/admin must use apiJson instead: ${offenders.join(', ')}`);

  const adminPages = files.filter((file) => file.includes(`${join('pages', 'admin')}`) || file.endsWith('AdminLayout.tsx'));
  const pagesWithAdminApi = adminPages.filter((file) => readFileSync(file, 'utf8').includes('/api/admin/'));
  assert.ok(pagesWithAdminApi.length > 0, 'expected admin pages that call /api/admin');
  for (const file of pagesWithAdminApi) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /apiJson/, `${file} talks to /api/admin but does not use apiJson`);
  }
});

// (1) Operatives Filter button: role + status, plus the existing search box.
test('(1) filterOperatives matches search, role and linked/severed status', () => {
  const users = [
    { username: 'alpha', display_name: 'Commander Alpha', email: 'alpha@night.dev', role: 'admin' },
    { username: 'bravo', display_name: 'Bravo', email: 'bravo@night.dev', role: 'moderator' },
    { username: 'charlie', display_name: 'Charlie', email: 'charlie@night.dev', role: 'member' },
    { username: 'delta', display_name: 'Delta', email: 'suspended@night.dev', role: 'suspended' }
  ];
  assert.equal(operativeLinkStatus({ role: 'member' }), 'linked');
  assert.equal(operativeLinkStatus({ role: 'suspended' }), 'severed');
  assert.deepEqual(filterOperatives(users, { role: 'moderator' }).map((u) => u.username), ['bravo']);
  assert.deepEqual(filterOperatives(users, { status: 'severed' }).map((u) => u.username), ['delta']);
  assert.deepEqual(filterOperatives(users, { status: 'linked', role: 'admin' }).map((u) => u.username), ['alpha']);
  assert.deepEqual(filterOperatives(users, { search: 'commander' }).map((u) => u.username), ['alpha']);
  assert.deepEqual(filterOperatives(users, { search: 'suspended@' }).map((u) => u.username), ['delta']);
  assert.equal(filterOperatives(users, { role: 'member', status: 'severed' }).length, 0);
});

test('(1) the Operatives page wires the Filter button to role and status controls, and keeps the search box', () => {
  const page = readFileSync(join(here, '../src/pages/admin/AdminUsersPage.tsx'), 'utf8');
  assert.match(page, /data-testid="operatives-search"/);
  assert.match(page, /data-testid="operatives-filter-toggle"/);
  assert.match(page, /onClick=\{\(\) => setShowFilters/);
  assert.match(page, /data-testid="operatives-role-filter"/);
  assert.match(page, /data-testid="operatives-status-filter"/);
  assert.match(page, /filterOperatives\(/);
  assert.match(page, /OPERATIVE_ROLE_FILTERS/);
  assert.match(page, /OPERATIVE_STATUS_FILTERS/);
});

// (3/4) Twitch and network_servers stay visible but disabled and unsaved. No serverless sync.
test('(3/4) Twitch and network_servers fields are labelled Not active yet, disabled, and omitted from saves', () => {
  const page = readFileSync(join(here, '../src/pages/admin/AdminIntegrationsPage.tsx'), 'utf8');
  assert.match(page, /INACTIVE_UPLINK_KEYS = new Set\(\['twitch_client_id', 'network_servers'\]\)/);
  assert.match(page, /key: 'twitch_client_id'[\s\S]{0,160}inactive: true/);
  assert.match(page, /key: 'network_servers'[\s\S]{0,160}inactive: true/);
  assert.match(page, /Not active yet/);
  assert.match(page, /disabled=\{Boolean\(item\.inactive\)\}/);
  assert.match(page, /\.filter\(\(\[key\]\) => !INACTIVE_UPLINK_KEYS\.has\(key\)\)/);
  assert.doesNotMatch(page, /syncServerNodesFromJson/);

  const serverless = readFileSync(join(here, '../api/[...path].ts'), 'utf8');
  assert.doesNotMatch(serverless, /syncServerNodesFromJson/);
});

// (2) Health helper: DB ping, key yes/no only, Steam server status. Never leak the key.
test('(2) getAdminHealth reports DB, key configuration and Steam status without leaking the key', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nd-health-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    if (typeof previousKey === 'undefined') delete process.env.STEAM_API_KEY;
    else process.env.STEAM_API_KEY = previousKey;
  });
  const previousKey = process.env.STEAM_API_KEY;
  process.env.DATABASE_URL = join(dir, 'health.db');
  delete process.env.TURSO_DATABASE_URL;
  process.env.STEAM_API_KEY = SECRET_KEY;
  const { default: db, initDb } = await import('../src/lib/db.ts');
  await initDb();

  const env = { ...process.env, NIGHTRESPAWN_PILOT_ENABLED: 'true', STEAM_API_KEY: SECRET_KEY, NIGHTRESPAWN_PILOT_SERVER_CODE: PILOT_CODE };
  const onlineFetch = (async () => jsonResponse({
    response: { servers: [{ steamid: PILOT_CODE, name: 'NightRespawnPilot', players: 2 }] }
  })) as typeof fetch;

  resetServerStatusCache();
  const health = await getAdminHealth(db, env, onlineFetch);
  assert.equal(health.database, 'online');
  assert.equal(health.steam_key_configured, true);
  assert.equal(health.steam_servers, 'online');
  assert.deepEqual(Object.keys(health).sort(), ['database', 'steam_key_configured', 'steam_servers']);
  assert.equal(JSON.stringify(health).includes(SECRET_KEY), false);

  resetServerStatusCache();
  const offlineFetch = (async () => jsonResponse({ response: { servers: [] } })) as typeof fetch;
  assert.equal((await getAdminHealth(db, env, offlineFetch)).steam_servers, 'offline');

  resetServerStatusCache();
  const failingFetch = (async () => { throw new Error(`failed for key=${SECRET_KEY}`); }) as typeof fetch;
  const unknownHealth = await getAdminHealth(db, env, failingFetch);
  assert.equal(unknownHealth.steam_servers, 'unknown');
  assert.equal(JSON.stringify(unknownHealth).includes(SECRET_KEY), false);

  resetServerStatusCache();
  delete process.env.STEAM_API_KEY;
  const unconfigured = await getAdminHealth(db, { ...env, STEAM_API_KEY: undefined }, onlineFetch);
  assert.equal(unconfigured.steam_key_configured, false);
  assert.equal(unconfigured.steam_servers, 'unknown');

  process.env.STEAM_API_KEY = SECRET_KEY;
  const down = await getAdminHealth({ queryOne: async () => { throw new Error('down'); } } as any, env, onlineFetch);
  assert.equal(down.database, 'offline');
  assert.equal(down.steam_key_configured, true);
  assert.equal(JSON.stringify(down).includes(SECRET_KEY), false);
});

test('(2) both API entry points expose GET /api/admin/health as a staff-only read, and the card uses it', () => {
  const card = readFileSync(join(here, '../src/pages/admin/AdminIntegrationsPage.tsx'), 'utf8');
  assert.match(card, /apiJson<AdminHealth>\('\/api\/admin\/health'\)/);
  assert.match(card, /data-testid="network-status"/);
  assert.match(card, /formatHealthLevel/);
  assert.match(card, /Online/);
  assert.match(card, /Offline/);
  assert.match(card, /Unknown/);
  assert.doesNotMatch(card, /Database Uplink/);
  assert.doesNotMatch(card, /status: 'Optimal'/);

  for (const rel of ['../server.ts', '../api/[...path].ts']) {
    const source = readFileSync(join(here, rel), 'utf8');
    assert.match(source, /getAdminHealth\(db\)/, rel);
    assert.match(source, /\/api\/admin\/health/, rel);
    if (rel.endsWith('server.ts')) {
      assert.match(source, /isStaffRole\(actor\.role\)/, rel);
    } else {
      assert.match(source, /requireStaffUser\(req, res\)/, rel);
    }
    assert.doesNotMatch(source, /steam_api_key: key/);
  }
});

test('admin command center keeps a desktop sidebar and a mobile drawer', () => {
  const layout = readFileSync(join(here, '../src/layouts/AdminLayout.tsx'), 'utf8');
  const css = readFileSync(join(here, '../src/index.css'), 'utf8');
  assert.match(layout, /Open admin navigation/);
  assert.match(layout, /id="admin-sidebar"/);
  assert.match(layout, /lg:hidden/);
  assert.match(layout, /admin-sidebar/);
  assert.match(css, /@media \(min-width: 1024px\)/);
  assert.match(css, /position: sticky/);
  assert.match(layout, /p-4 sm:p-6 lg:p-12/);

  const users = readFileSync(join(here, '../src/pages/admin/AdminUsersPage.tsx'), 'utf8');
  assert.match(users, /lg:hidden space-y-3/);
  assert.match(users, /hidden lg:block cyber-card/);
  assert.match(users, /data-testid="operatives-search"/);

  const moderation = readFileSync(join(here, '../src/pages/admin/AdminModerationPage.tsx'), 'utf8');
  assert.match(moderation, /lg:hidden divide-y/);
  assert.match(moderation, /hidden lg:block overflow-x-auto/);
});
