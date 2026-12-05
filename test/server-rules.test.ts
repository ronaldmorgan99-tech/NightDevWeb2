import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_SERVER_RULES,
  MAX_RULE_LENGTH,
  MAX_SERVER_RULES,
  SERVER_RULES_KEY,
  getServerRules,
  parseStoredRules,
  validateRulesInput
} from '../src/lib/serverRules.ts';
import { SERVER_RULES } from '../src/lib/community.ts';
import { canEditRules, canUpdateThread, isStaffEditOfOthers } from '../src/lib/forumPermissions.ts';
import { getSiteSetting, upsertSiteSetting } from '../src/lib/siteSettings.ts';

test('the built-in rules keep the current text and /rules falls back to them', () => {
  assert.equal(DEFAULT_SERVER_RULES.length, 8);
  assert.deepEqual(SERVER_RULES, DEFAULT_SERVER_RULES);
  assert.match(DEFAULT_SERVER_RULES[0], /^Be respectful\./);
});

test('parseStoredRules accepts only a non-empty JSON array of text', () => {
  assert.deepEqual(parseStoredRules('["a"," b ",""]'), ['a', 'b']);
  assert.equal(parseStoredRules('[]'), null);
  assert.equal(parseStoredRules('{"a":1}'), null);
  assert.equal(parseStoredRules('not json'), null);
  assert.equal(parseStoredRules(''), null);
  assert.equal(parseStoredRules(undefined), null);
});

test('validateRulesInput sanitizes, drops blanks and enforces limits', () => {
  assert.deepEqual(validateRulesInput(['  One  ', '', '<script>x</script>Two', 'Line\nbreak']), { ok: true, rules: ['One', 'xTwo', 'Line break'] });
  assert.equal(validateRulesInput('nope').ok, false);
  assert.equal(validateRulesInput([1]).ok, false);
  assert.equal(validateRulesInput(['   ', '']).ok, false);
  assert.equal(validateRulesInput(['x'.repeat(MAX_RULE_LENGTH + 1)]).ok, false);
  assert.equal(validateRulesInput(Array.from({ length: MAX_SERVER_RULES + 1 }, (_, i) => `rule ${i}`)).ok, false);
  assert.equal(validateRulesInput(Array.from({ length: MAX_SERVER_RULES }, (_, i) => `rule ${i}`)).ok, true);
});

test('only staff may edit rules, and only staff may edit thread titles', () => {
  assert.equal(canEditRules({ id: 1, role: 'admin' }).allowed, true);
  assert.equal(canEditRules({ id: 2, role: 'moderator' }).allowed, true);
  assert.equal(canEditRules({ id: 3, role: 'member' }).allowed, false);
  assert.equal(canEditRules({ id: 4, role: 'suspended' }).allowed, false);
  assert.equal((canEditRules(null) as any).status, 401);

  const thread = { author_id: 3 };
  assert.equal(canUpdateThread({ id: 3, role: 'member' }, thread, { title: 'New' }).allowed, false);
  assert.equal(canUpdateThread({ id: 2, role: 'moderator' }, thread, { title: 'New' }).allowed, true);
  assert.equal(canUpdateThread({ id: 1, role: 'admin' }, thread, { title: 'New' }).allowed, true);

  assert.equal(isStaffEditOfOthers({ id: 2, role: 'moderator' }, 3), true);
  assert.equal(isStaffEditOfOthers({ id: 2, role: 'moderator' }, 2), false);
  assert.equal(isStaffEditOfOthers({ id: 3, role: 'member' }, 3), false);
  assert.equal(isStaffEditOfOthers({ id: 9, role: 'member' }, 3), false);
});

for (const file of ['../server.ts', '../api/[...path].ts']) {
  test(`${file} checks the role server-side, audits and marks staff edits`, () => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /canEditRules\(/);
    assert.match(source, /'edit_rules'/);
    assert.match(source, /action: 'edit_post'/);
    assert.match(source, /action: 'edit_thread'/);
    assert.match(source, /edited_by_staff = \?/);
    assert.match(source, /title_edited_by_staff = \?/);
    // Auth, sessions and role granting stay untouched by this feature.
    assert.doesNotMatch(source, /rules[^\n]*jwt\.sign/);
  });
}

const dir = mkdtempSync(join(tmpdir(), 'nd-rules-'));

test('rules are seeded with the current text, survive re-init, and edits persist', async (t) => {
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.DATABASE_URL = join(dir, 'rules.db');
  delete process.env.TURSO_DATABASE_URL;
  const { default: db, initDb } = await import('../src/lib/db.ts');
  await initDb();

  assert.deepEqual(await getServerRules(db), DEFAULT_SERVER_RULES);
  assert.deepEqual(parseStoredRules(await getSiteSetting(db, SERVER_RULES_KEY)), DEFAULT_SERVER_RULES);

  await upsertSiteSetting(db, SERVER_RULES_KEY, JSON.stringify(['Edited one', 'Edited two']));
  await initDb(); // a later cold start must not overwrite staff edits
  assert.deepEqual(await getServerRules(db), ['Edited one', 'Edited two']);

  await upsertSiteSetting(db, SERVER_RULES_KEY, 'garbage');
  assert.deepEqual(await getServerRules(db), DEFAULT_SERVER_RULES, 'unreadable value falls back to the defaults');

  // New staff-edit columns exist exactly once after repeated init.
  const posts = await db.query<any>('PRAGMA table_info(posts)');
  const threads = await db.query<any>('PRAGMA table_info(threads)');
  assert.equal(posts.filter((c) => c.name === 'edited_by_staff').length, 1);
  assert.equal(posts.filter((c) => c.name === 'edited_by').length, 1);
  assert.equal(threads.filter((c) => c.name === 'title_edited_by_staff').length, 1);
});

test('admin UI: Content page is routed for staff, /rules reads the stored list, thread view shows the staff marker', () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(read('../src/App.tsx'), /path="content"[\s\S]{0,120}AdminContentPage/);
  const layout = read('../src/layouts/AdminLayout.tsx');
  const contentItem = layout.split('\n').find((line) => line.includes("path: '/admin/content'")) || '';
  assert.ok(contentItem, 'Content nav item exists');
  assert.doesNotMatch(contentItem, /roles:/, 'moderators see the Content item too');
  assert.match(read('../src/pages/InfoPage.tsx'), /\/api\/rules/);
  const thread = read('../src/pages/ThreadViewPage.tsx');
  assert.match(thread, /Edited by staff/);
  assert.match(thread, /title_edited_by_staff/);
  assert.match(read('../src/pages/admin/AdminContentPage.tsx'), /\/api\/admin\/rules/);
});
