import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canModerateCommunity, canParticipate } from '../src/lib/communityAccess.ts';
import { createRateLimiter } from '../src/lib/rateLimit.ts';
import {
  LFG_DEFAULT_GAME,
  LFG_MAX_ACTIVE_PER_USER,
  LFG_MAX_NOTE,
  closeLfgPost,
  createLfgPost,
  isLfgActive,
  isLfgFull,
  joinLfgPost,
  leaveLfgPost,
  listActiveLfgPosts,
  removeLfgPost,
  updateLfgPost,
  validateLfgCreate,
  validateLfgEdit
} from '../src/lib/lfg.ts';
import {
  SUBMISSIONS_PER_HOUR,
  createSubmission,
  listMySubmissions,
  listSubmissionsForStaff,
  updateSubmission,
  validateBugInput,
  validateFeedbackInput,
  validatePageUrl,
  validateStaffUpdate
} from '../src/lib/submissions.ts';
import { formatSlots, formatTimeLeft } from '../src/lib/lfgDisplay.ts';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const HOUR = 60 * 60 * 1000;
const T0 = new Date('2026-12-05T20:00:00Z');
const after = (ms: number) => new Date(T0.getTime() + ms);
const base = { game: '', mode: 'Night raid', slots: 2, discord_handle: '@raider.one', note: 'Mics on', duration_hours: 3 };

// ---------------------------------------------------------------- validation

test('LFG create: defaults the game, requires a mode, bounds slots, accepts only 1/3/6 hours', () => {
  const ok = validateLfgCreate(base);
  assert.equal(ok.ok, true);
  assert.equal((ok as any).input.game, LFG_DEFAULT_GAME);
  assert.equal((ok as any).input.discord_handle, 'raider.one');
  assert.equal((ok as any).durationHours, 3);
  assert.equal(validateLfgCreate({ ...base, mode: ' ' }).ok, false);
  assert.equal(validateLfgCreate({ ...base, slots: 0 }).ok, false);
  assert.equal(validateLfgCreate({ ...base, slots: 16 }).ok, false);
  assert.equal(validateLfgCreate({ ...base, slots: 1.5 }).ok, false);
  for (const hours of [1, 3, 6, '6']) assert.equal(validateLfgCreate({ ...base, duration_hours: hours }).ok, true, `hours ${hours}`);
  for (const hours of [0, 2, 12, 'abc']) assert.equal(validateLfgCreate({ ...base, duration_hours: hours }).ok, false, `hours ${hours}`);
  assert.equal(validateLfgCreate({ ...base, discord_handle: 'has spaces!' }).ok, false);
  assert.equal(validateLfgCreate({ ...base, note: 'x'.repeat(LFG_MAX_NOTE + 1) }).ok, false);
});

test('LFG inputs are sanitized like forum posts (HTML stripped)', () => {
  const parsed = validateLfgCreate({ ...base, mode: '<b>Raid</b> night', note: 'hi <script>alert(1)</script>there' }) as any;
  assert.equal(parsed.input.mode, 'Raid night');
  assert.equal(parsed.input.note, 'hi alert(1)there');
  assert.equal(validateLfgEdit({ note: '<i>x</i>y' }).ok && (validateLfgEdit({ note: '<i>x</i>y' }) as any).changes.note, 'xy');
  assert.equal(validateLfgEdit({}).ok, false);
});

test('feedback and bug validation, including page URL safety', () => {
  assert.equal(validateFeedbackInput({ category: 'site', message: 'A long enough idea' }).ok, true);
  assert.equal(validateFeedbackInput({ category: 'nope', message: 'A long enough idea' }).ok, false);
  assert.equal(validateFeedbackInput({ category: 'site', message: 'short' }).ok, false);
  assert.equal(validateFeedbackInput({ category: 'site', message: 'x'.repeat(2001) }).ok, false);
  const clean = validateFeedbackInput({ category: 'site', message: 'Add <b>dark</b> mode please' }) as any;
  assert.equal(clean.input.message, 'Add dark mode please');

  const bug = { title: 'Page crashes', steps: 'Open thread, click edit', expected: 'Edit opens', actual: 'Blank screen', page_url: 'https://example.com/x' };
  assert.equal(validateBugInput(bug).ok, true);
  for (const key of ['title', 'steps', 'expected', 'actual'] as const) assert.equal(validateBugInput({ ...bug, [key]: '' }).ok, false, key);
  assert.equal(validateBugInput({ ...bug, page_url: undefined }).ok, true);
  assert.equal(validatePageUrl('javascript:alert(1)').ok, false);
  assert.equal(validatePageUrl('data:text/html,hi').ok, false);
  assert.equal(validatePageUrl('not a url').ok, false);
  assert.equal(validatePageUrl('').ok, true);
  assert.equal(validatePageUrl('https://night-dev-web2.vercel.app/#/threads/1').ok, true);
  assert.equal(validateStaffUpdate({ status: 'planned' }).ok, true);
  assert.equal(validateStaffUpdate({ status: 'done' }).ok, false);
  assert.equal(validateStaffUpdate({}).ok, false);
  assert.equal(validateStaffUpdate({ staff_note: 'x'.repeat(1001) }).ok, false);
});

// --------------------------------------------------------------- permissions

test('permissions: anonymous, member, suspended and staff', () => {
  assert.equal((canParticipate(null) as any).status, 401);
  assert.equal(canParticipate({ id: 1, role: 'member' }).allowed, true);
  assert.equal(canParticipate({ id: 1, role: 'moderator' }).allowed, true);
  assert.equal((canParticipate({ id: 1, role: 'suspended' }) as any).status, 403);
  assert.equal((canModerateCommunity(null) as any).status, 401);
  assert.equal((canModerateCommunity({ id: 1, role: 'member' }) as any).status, 403);
  assert.equal(canModerateCommunity({ id: 2, role: 'moderator' }).allowed, true);
  assert.equal(canModerateCommunity({ id: 3, role: 'admin' }).allowed, true);
});

test('rate limiter blocks bursts and recovers after the window', () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 2 });
  assert.equal(limiter.check('a', 0).ok, true);
  assert.equal(limiter.check('a', 100).ok, true);
  const blocked = limiter.check('a', 200);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(limiter.check('b', 200).ok, true, 'other keys are independent');
  assert.equal(limiter.check('a', 1500).ok, true);
});

// ------------------------------------------------------------------ database

test('LFG board and submissions on a real database', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nd-community-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.DATABASE_URL = join(dir, 'community.db');
  delete process.env.TURSO_DATABASE_URL;
  const { default: db, initDb } = await import('../src/lib/db.ts');
  await initDb();
  await initDb(); // schema is idempotent

  const ids: Record<string, number> = {};
  for (const [name, role] of [['host', 'member'], ['h2', 'member'], ['h3', 'member'], ['p1', 'member'], ['p2', 'member'], ['p3', 'member'], ['mod', 'moderator'], ['boss', 'admin']] as const) {
    const r = await db.execute('INSERT INTO users (username, email, password, role) VALUES (?, ?, ?, ?)', [name, `${name}@test.local`, 'x', role]);
    ids[name] = Number(r.lastInsertRowid || r.insertId);
  }
  const create = async (author: string, hours: number, slots = 2, when = T0) => {
    const parsed = validateLfgCreate({ ...base, slots, duration_hours: hours }) as any;
    return createLfgPost(db, ids[author], parsed.input, parsed.durationHours, when) as any;
  };

  await t.test('expiry: posts leave the board and stop accepting joins at expires_at', async () => {
    const one = await create('host', 1);
    const three = await create('host', 3);
    const six = await create('host', 6);
    assert.equal(one.ok, true);
    assert.equal(one.expires_at, '2026-12-05 21:00:00');
    assert.equal(three.expires_at, '2026-12-06 23:00:00'.replace('12-06', '12-05'));
    assert.equal(six.expires_at, '2026-12-06 02:00:00');

    const idsAt = async (when: Date) => (await listActiveLfgPosts(db, null, when)).map((p) => p.id);
    assert.deepEqual((await idsAt(after(30 * 60 * 1000))).sort(), [one.id, three.id, six.id].sort());
    assert.deepEqual((await idsAt(after(HOUR + 1000))).sort(), [three.id, six.id].sort(), '1h post expired');
    assert.deepEqual(await idsAt(after(3 * HOUR + 1000)), [six.id], '3h post expired');
    assert.deepEqual(await idsAt(after(6 * HOUR + 1000)), [], '6h post expired');

    assert.equal(isLfgActive({ status: 'open', expires_at: one.expires_at }, after(HOUR - 1000)), true);
    assert.equal(isLfgActive({ status: 'open', expires_at: one.expires_at }, after(HOUR + 1000)), false);
    const late = (await joinLfgPost(db, { id: ids.p1 }, one.id, after(HOUR + 1000))) as any;
    assert.equal(late.ok, false);
    assert.equal(late.status, 410);
    const lateEdit = (await updateLfgPost(db, { id: ids.host }, one.id, { mode: 'Late' }, after(HOUR + 1000))) as any;
    assert.equal(lateEdit.status, 410);
    for (const id of [one.id, three.id, six.id]) await removeLfgPost(db, id);
  });

  await t.test('slots, Full, join and leave', async () => {
    const post = await create('host', 3, 2);
    const join = (who: string) => joinLfgPost(db, { id: ids[who] }, post.id, after(1000)) as Promise<any>;
    assert.equal((await join('host')).status, 400, 'author is already in the squad');
    const first = await join('p1');
    assert.deepEqual([first.ok, first.joined_count, first.is_full], [true, 1, false]);
    assert.equal((await join('p1')).status, 409, 'cannot join twice');
    const second = await join('p2');
    assert.deepEqual([second.ok, second.joined_count, second.is_full], [true, 2, true]);
    const third = await join('p3');
    assert.equal(third.ok, false);
    assert.equal(third.status, 409);

    let [row] = await listActiveLfgPosts(db, { id: ids.p1, isStaff: false }, after(1000));
    assert.equal(row.is_full, true);
    assert.equal(row.joined_count, 2);
    assert.equal(row.has_joined, true);
    assert.deepEqual(row.members.map((m) => m.name), ['p1', 'p2']);
    assert.equal(isLfgFull(2, 2), true);
    assert.equal(isLfgFull(2, 1), false);

    assert.equal(((await updateLfgPost(db, { id: ids.host }, post.id, { slots: 1 }, after(1000))) as any).status, 400, 'cannot shrink below joined');
    assert.equal(((await updateLfgPost(db, { id: ids.host }, post.id, { slots: 3 }, after(1000))) as any).ok, true);
    assert.equal((await join('p3')).ok, true, 'raising slots reopens the squad');

    const left = (await leaveLfgPost(db, { id: ids.p1 }, post.id, after(1000))) as any;
    assert.deepEqual([left.ok, left.joined_count, left.is_full], [true, 2, false]);
    assert.equal(((await leaveLfgPost(db, { id: ids.p1 }, post.id, after(1000))) as any).status, 409);
    await removeLfgPost(db, post.id);
  });

  await t.test('simultaneous joins never overfill a post', async () => {
    const post = await create('host', 3, 2);
    const results = (await Promise.all(['p1', 'p2', 'p3', 'mod', 'boss'].map((who) => joinLfgPost(db, { id: ids[who] }, post.id, after(1000))))) as any[];
    assert.equal(results.filter((r) => r.ok).length, 2);
    const count = await db.queryOne<any>('SELECT COUNT(*) AS c FROM lfg_members WHERE post_id = ?', [post.id]);
    assert.equal(Number(count.c), 2);
    await removeLfgPost(db, post.id);
  });

  await t.test('edit and close are author-only; removal is a status change staff record', async () => {
    const post = await create('h2', 3);
    assert.equal(((await updateLfgPost(db, { id: ids.p1 }, post.id, { mode: 'Hijack' }, after(1000))) as any).status, 403);
    assert.equal(((await updateLfgPost(db, { id: ids.mod }, post.id, { mode: 'Hijack' }, after(1000))) as any).status, 403, 'staff remove, they do not edit');
    const edited = (await updateLfgPost(db, { id: ids.h2 }, post.id, { mode: 'Base build', note: null }, after(1000))) as any;
    assert.equal(edited.ok, true);
    assert.equal(edited.post.mode, 'Base build');
    assert.ok(edited.post.edited_at);
    assert.equal(((await closeLfgPost(db, { id: ids.p1 }, post.id, after(1000))) as any).status, 403);
    assert.equal(((await closeLfgPost(db, { id: ids.h2 }, post.id, after(1000))) as any).ok, true);
    assert.equal((await listActiveLfgPosts(db, null, after(2000))).some((p) => p.id === post.id), false);
    assert.equal(((await joinLfgPost(db, { id: ids.p1 }, post.id, after(2000))) as any).status, 409, 'closed');

    const other = await create('h2', 3);
    const removed = (await removeLfgPost(db, other.id)) as any;
    assert.equal(removed.ok, true);
    assert.equal(((await removeLfgPost(db, other.id)) as any).status, 404);
    assert.equal(((await joinLfgPost(db, { id: ids.p1 }, other.id, after(1000))) as any).status, 404);
  });

  await t.test('Discord handles are hidden from signed-out viewers', async () => {
    const post = await create('h3', 3);
    const [anon] = await listActiveLfgPosts(db, null, after(1000));
    const [member] = await listActiveLfgPosts(db, { id: ids.p1, isStaff: false }, after(1000));
    const [staff] = await listActiveLfgPosts(db, { id: ids.mod, isStaff: true }, after(1000));
    assert.equal(anon.discord_handle, null);
    assert.equal(member.discord_handle, 'raider.one');
    assert.equal(anon.can_remove, false);
    assert.equal(member.can_remove, false);
    assert.equal(staff.can_remove, true);
    assert.equal(member.is_author, false);
    await removeLfgPost(db, post.id);
  });

  await t.test('hourly posting cap holds per user', async () => {
    const spammer = ids.boss;
    const parsed = validateLfgCreate({ ...base, duration_hours: 1 }) as any;
    for (let i = 0; i < 6; i += 1) {
      // Close each post right away so only the hourly cap (not the active-post cap) is being tested.
      const r = (await createLfgPost(db, spammer, parsed.input, 1, after(i * 1000))) as any;
      assert.equal(r.ok, true, `post ${i + 1}`);
      await closeLfgPost(db, { id: spammer }, r.id, after(i * 1000 + 500));
    }
    const seventh = (await createLfgPost(db, spammer, parsed.input, 1, after(10_000))) as any;
    assert.equal(seventh.ok, false);
    assert.equal(seventh.status, 429);
    assert.equal(((await createLfgPost(db, spammer, parsed.input, 1, after(2 * HOUR))) as any).ok, true, 'window moves on');
  });

  await t.test('posting caps hold per user', async () => {
    const created: number[] = [];
    for (let i = 0; i < LFG_MAX_ACTIVE_PER_USER; i += 1) {
      const r = await create('p2', 1, 2, after(i * 1000));
      assert.equal(r.ok, true);
      created.push(r.id);
    }
    const capped = await create('p2', 1, 2, after(5000));
    assert.equal(capped.ok, false);
    assert.equal(capped.status, 429);
    // The cap counts active posts only: once they expire the user can post again.
    assert.equal((await create('p2', 1, 2, after(2 * HOUR))).ok, true);
    for (const id of created) await removeLfgPost(db, id);
  });

  await t.test('feedback and bugs: create, caps, member view, staff queue and status changes', async () => {
    const fb = validateFeedbackInput({ category: 'servers', message: 'Please add a second map' }) as any;
    const bug = validateBugInput({ title: 'Page crashes', steps: 'Open the thread, click edit', expected: 'Edit opens', actual: 'Blank screen', page_url: 'https://example.com/a' }) as any;
    const f1 = (await createSubmission(db, ids.p1, fb.input, T0)) as any;
    const b1 = (await createSubmission(db, ids.p1, bug.input, T0)) as any;
    const f2 = (await createSubmission(db, ids.p2, fb.input, T0)) as any;
    assert.deepEqual([f1.ok, b1.ok, f2.ok], [true, true, true]);

    const mine = await listMySubmissions(db, ids.p1);
    assert.equal(mine.length, 2);
    assert.ok(mine.every((item) => item.status === 'new'));
    assert.ok(mine.every((item) => !('staff_note' in item) && !('reviewed_by' in item)));
    assert.equal((await listMySubmissions(db, ids.p1, 'bug')).length, 1);
    assert.equal((await listMySubmissions(db, ids.p3)).length, 0, 'members only see their own');

    let queue = await listSubmissionsForStaff(db, {});
    assert.equal(queue.items.length, 3);
    assert.equal(queue.counts.new, 3);
    assert.equal((await listSubmissionsForStaff(db, { kind: 'bug' })).items.length, 1);

    const reviewing = (await updateSubmission(db, ids.mod, b1.id, { status: 'reviewing', staff_note: 'Repro on Firefox' }, after(1000))) as any;
    assert.equal(reviewing.ok, true);
    assert.deepEqual([reviewing.statusChanged, reviewing.noteChanged, reviewing.previousStatus, reviewing.submission.status], [true, true, 'new', 'reviewing']);
    assert.equal(reviewing.submission.reviewed_by, ids.mod);
    const same = (await updateSubmission(db, ids.mod, b1.id, { status: 'reviewing' }, after(2000))) as any;
    assert.deepEqual([same.statusChanged, same.noteChanged], [false, false], 'no-op updates are not changes');
    const noteOnly = (await updateSubmission(db, ids.boss, b1.id, { staff_note: 'Fix in progress' }, after(3000))) as any;
    assert.deepEqual([noteOnly.statusChanged, noteOnly.noteChanged], [false, true]);
    const fixed = (await updateSubmission(db, ids.boss, b1.id, { status: 'fixed' }, after(4000))) as any;
    assert.deepEqual([fixed.previousStatus, fixed.submission.status], ['reviewing', 'fixed']);
    assert.equal(fixed.submission.staff_note, 'Fix in progress', 'note is kept when only the status changes');
    assert.equal(((await updateSubmission(db, ids.mod, 999999, { status: 'closed' })) as any).status, 404);

    queue = await listSubmissionsForStaff(db, { status: 'fixed' });
    assert.equal(queue.items.length, 1);
    assert.equal(queue.counts.fixed, 1);
    assert.equal(queue.counts.new, 2);
    assert.equal((await listMySubmissions(db, ids.p1, 'bug'))[0].status, 'fixed');

    // Hourly cap per user (across feedback and bugs).
    for (let i = 0; i < SUBMISSIONS_PER_HOUR; i += 1) {
      assert.equal(((await createSubmission(db, ids.p3, fb.input, after(i * 1000))) as any).ok, true);
    }
    const capped = (await createSubmission(db, ids.p3, fb.input, after(10_000))) as any;
    assert.equal(capped.ok, false);
    assert.equal(capped.status, 429);
    assert.equal(((await createSubmission(db, ids.p3, fb.input, after(2 * HOUR))) as any).ok, true, 'window moves on');
  });

  await t.test('schema is created by the seed and re-running it keeps data', async () => {
    const before = await db.queryOne<any>('SELECT COUNT(*) AS c FROM member_submissions');
    await initDb();
    const afterCount = await db.queryOne<any>('SELECT COUNT(*) AS c FROM member_submissions');
    assert.equal(Number(afterCount.c), Number(before.c));
    for (const table of ['lfg_posts', 'lfg_members', 'member_submissions']) {
      const row = await db.queryOne<any>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
      assert.equal(row?.name, table);
    }
  });
});

// ------------------------------------------------------------------- display

test('display helpers: time left and slots', () => {
  const now = Date.parse('2026-12-05T20:00:00Z');
  assert.equal(formatTimeLeft('2026-12-05 22:15:00', now), '2h 15m left');
  assert.equal(formatTimeLeft('2026-12-05 21:00:00', now), '1h left');
  assert.equal(formatTimeLeft('2026-12-05 20:12:00', now), '12m left');
  assert.equal(formatTimeLeft('2026-12-05 19:59:00', now), 'Expired');
  assert.equal(formatSlots(1, 3), '1 of 3 joined');
  assert.equal(formatSlots(3, 3), 'Full (3/3)');
});

// ------------------------------------------------------------- wiring (source)

test('both backends register the shared community routes; nothing about auth changes', () => {
  for (const file of ['../server.ts', '../api/[...path].ts']) {
    const source = read(file);
    assert.match(source, /registerCommunityRoutes\(app, \{ db,/, file);
  }
  assert.match(read('../api/[...path].ts'), /prefixes: \['\/api', ''\]/);
  const routes = read('../src/lib/communityRoutes.ts');
  for (const route of ["'/lfg'", "'/lfg/:id'", "'/lfg/:id/join'", "'/lfg/:id/leave'", "'/feedback'", "'/bugs'", "'/submissions/mine'", "'/admin/submissions'", "'/admin/submissions/:id'"]) {
    assert.ok(routes.includes(`paths(${route})`), `route ${route}`);
  }
  for (const action of ['remove_lfg_post', 'submission_status', 'submission_note']) assert.match(routes, new RegExp(`'${action}'`));
  assert.match(routes, /loadForumActor\(db, getTokenPayload\(req\)\)/, 'roles are re-read from the database');
  assert.doesNotMatch(routes, /jwt|bcrypt|UPDATE users|role = \?/, 'no auth or role-granting code');
  assert.match(routes, /createRateLimiter/);
  // Shared libs must stay Vercel-safe: .js on every runtime relative import.
  for (const file of ['communityRoutes', 'lfg', 'submissions', 'communityAccess', 'rateLimit']) {
    const source = read(`../src/lib/${file}.ts`);
    const bad = [...source.matchAll(/^import\s+(?!type\b)[^;]*from\s+'(\.[^']*)'/gm)].filter((m) => !m[1].endsWith('.js'));
    assert.deepEqual(bad.map((m) => m[1]), [], `${file}.ts has extensionless runtime imports`);
  }
});

test('schema lives in the idempotent seed', () => {
  const db = read('../src/lib/db.ts');
  for (const table of ['lfg_posts', 'lfg_members', 'member_submissions']) assert.match(db, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
});

test('public routes show the real features and keep the Discord how-to as a small note', () => {
  const app = read('../src/App.tsx');
  assert.match(app, /path="lfg"[\s\S]{0,120}<LfgPage \/>/);
  assert.match(app, /path="feedback"[\s\S]{0,120}<FeedbackPage \/>/);
  assert.match(app, /path="bugs"[\s\S]{0,120}<BugReportPage \/>/);
  assert.match(app, /path="commands"[\s\S]{0,120}<CommunityPage \/>/);
  for (const [page, kind] of [['LfgPage', 'lfg'], ['FeedbackPage', 'feedback'], ['BugReportPage', 'bugs']]) {
    const source = read(`../src/pages/${page}.tsx`);
    assert.match(source, new RegExp(`<DiscordHowTo kind="${kind}" />`), page);
    assert.match(source, /apiJson/, page);
    assert.doesNotMatch(source, /\bfetch\(/, page);
  }
  const lfg = read('../src/pages/LfgPage.tsx');
  assert.match(lfg, /data-testid="lfg-empty"/);
  assert.match(lfg, /data-testid="lfg-full"/);
  assert.match(lfg, /data-testid="lfg-remove"/);
  assert.match(lfg, /to="\/login"/, 'signed-out visitors are sent to sign in');
  assert.match(read('../src/components/MySubmissions.tsx'), /data-testid="my-submissions-empty"/);
  assert.match(read('../src/components/DiscordHowTo.tsx'), /<details/);
});

test('staff queue is routed and listed for admins and moderators', () => {
  assert.match(read('../src/App.tsx'), /path="submissions"[\s\S]{0,140}<AdminSubmissionsPage \/>/);
  const layout = read('../src/layouts/AdminLayout.tsx');
  const item = layout.split('\n').find((line) => line.includes("path: '/admin/submissions'")) || '';
  assert.ok(item, 'nav item exists');
  assert.doesNotMatch(item, /roles:/, 'moderators see it too');
  const page = read('../src/pages/admin/AdminSubmissionsPage.tsx');
  assert.match(page, /\/api\/admin\/submissions/);
  assert.match(page, /data-testid="submissions-empty"/);
  assert.match(page, /members never see it/);
});
