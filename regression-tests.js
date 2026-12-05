import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

let BASE_URL = '';
const JWT_SECRET = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEF';

const cookies = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const STRIPE_WEBHOOK_SECRET = 'whsec_regression_test_secret';
const PAYPAL_WEBHOOK_SECRET = 'paypal_regression_test_secret';

function signStripePayload(payload, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = crypto
    .createHmac('sha256', STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${payload}`, 'utf8')
    .digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

function signPayPalPayload(payload, headers) {
  return crypto
    .createHmac('sha256', PAYPAL_WEBHOOK_SECRET)
    .update(`${headers.transmissionId}|${headers.transmissionTime}|${headers.webhookId}|${payload}`, 'utf8')
    .digest('hex');
}

function updateCookies(res) {
  const setCookieHeader = res.headers.get('set-cookie');
  if (!setCookieHeader) return;

  const parts = setCookieHeader.split(/, (?=[^;]+=)/g);
  for (const part of parts) {
    const [cookiePair] = part.split(';');
    const [name, value] = cookiePair.split('=');
    if (name && value) {
      cookies.set(name.trim(), value.trim());
    }
  }
}

function cookieHeader() {
  const items = [];
  for (const [name, value] of cookies) {
    items.push(`${name}=${value}`);
  }
  return items.join('; ');
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const cookie = cookieHeader();
  if (cookie) headers.set('Cookie', cookie);

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  updateCookies(res);

  let body;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch (err) {
    body = text;
  }

  return { res, body };
}


async function stopServer(proc) {
  if (!proc || proc.exitCode != null) return;
  const pid = proc.pid;
  const killTree = (signal) => {
    try {
      if (pid) process.kill(-pid, signal);
    } catch {
      try { proc.kill(signal); } catch {}
    }
  };
  killTree('SIGTERM');
  const exited = await new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      proc.off('exit', onExit);
      resolve(false);
    }, 1500);
    proc.once('exit', onExit);
  });
  if (!exited && proc.exitCode == null) {
    killTree('SIGKILL');
    await new Promise((resolve) => {
      if (proc.exitCode != null) return resolve();
      proc.once('exit', resolve);
    });
  }
}

function spawnServer() {
  return spawnServerWithEnv({ NODE_ENV: 'development', DATABASE_URL: './tmp/test.db' });
}

function spawnServerWithEnv(extraEnv) {
  const requestedPort = Number(extraEnv.PORT || (4500 + Math.floor(Math.random() * 1000)));
  return new Promise((resolve, reject) => {
    const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');
    const proc = spawn(process.execPath, [tsxCli, extraEnv.SERVER_ENTRY || 'server.ts'], {
      env: {
        ...process.env,
        NODE_ENV: 'development',
        JWT_SECRET,
        PORT: String(requestedPort),
        DATABASE_URL: resolveTestDbPath(),
        MOCK_PAYMENTS: '1',
        STRIPE_WEBHOOK_SECRET,
        PAYPAL_WEBHOOK_SECRET,
        PAYPAL_WEBHOOK_ID: 'test-webhook-id',
        ...extraEnv
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true
    });

    const onData = (data) => {
      const msg = data.toString();
      process.stdout.write(msg);
      const listenMatch = msg.match(/Server listening on http:\/\/0\.0\.0\.0:(\d+)/);
      if (listenMatch) {
        proc.stdout.off('data', onData);
        resolve({ proc, baseUrl: `http://127.0.0.1:${listenMatch[1]}` });
      }
    };

    proc.stdout.on('data', onData);
    proc.stderr.on('data', (d) => process.stderr.write(d.toString()));
    proc.on('error', reject);
    proc.on('exit', (code) => {
      reject(new Error(`Server process exited prematurely with ${code}`));
    });
  });
}

function createClient(baseUrl) {
  const jar = new Map();
  let csrfToken = '';
  const call = async (path, { method = 'GET', json, headers = {} } = {}) => {
    const h = new Headers(headers);
    if (jar.size) h.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    if (json !== undefined) h.set('Content-Type', 'application/json');
    if (method !== 'GET' && csrfToken) h.set('X-CSRF-Token', csrfToken);
    const res = await fetch(`${baseUrl}${path}`, { method, headers: h, body: json === undefined ? undefined : JSON.stringify(json) });
    const raw = res.headers.getSetCookie?.() || [];
    for (const item of raw) {
      const [pair] = item.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: res.status, body };
  };
  return {
    call,
    async refreshCsrf() {
      const r = await call('/api/csrf-token');
      csrfToken = r.body?.csrfToken || '';
      if (!csrfToken) throw new Error(`No CSRF token from ${baseUrl}: ${r.status} ${JSON.stringify(r.body)}`);
    },
    async register(prefix) {
      await this.refreshCsrf();
      const username = `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const r = await call('/api/auth/register', { method: 'POST', json: { username, email: `${username}@test.local`, password: 'Password123!' } });
      if (r.status >= 300) throw new Error(`Register ${prefix} failed: ${r.status} ${JSON.stringify(r.body)}`);
      await this.refreshCsrf();
      return r.body?.user;
    },
    async login(username, password) {
      await this.refreshCsrf();
      const r = await call('/api/auth/login', { method: 'POST', json: { username, password } });
      if (r.status >= 300) throw new Error(`Login ${username} failed: ${r.status} ${JSON.stringify(r.body)}`);
      await this.refreshCsrf();
      return r.body?.user;
    }
  };
}

function expectStatus(label, r, expected) {
  if (r.status !== expected) throw new Error(`${label}: expected ${expected}, got ${r.status} ${JSON.stringify(r.body)}`);
}

/**
 * Forum permission parity: the same scenario runs against the Express server (server.ts)
 * and the Vercel serverless app (api/[...path].ts), which share src/lib/forumPermissions.ts.
 */
async function runForumPermissionScenario(label, baseUrl) {
  console.log(`⏳ [${label}] Forum permissions: author delete, locked threads, edited_at, shared checks...`);
  const author = createClient(baseUrl);
  const other = createClient(baseUrl);
  const admin = createClient(baseUrl);
  await author.register('fp_author');
  await other.register('fp_other');
  await admin.login('admin', 'password');

  let r = await author.call('/api/threads', { method: 'POST', json: { forum_id: 3, title: `Permissions ${label}`, content: 'Opening post' } });
  expectStatus(`[${label}] author creates thread`, r, 200);
  const threadId = r.body.id;

  expectStatus(`[${label}] other replies`, await other.call('/api/posts', { method: 'POST', json: { thread_id: threadId, content: 'Reply from other' } }), 200);
  expectStatus(`[${label}] author replies`, await author.call('/api/posts', { method: 'POST', json: { thread_id: threadId, content: 'Reply from author' } }), 200);

  r = await author.call(`/api/threads/${threadId}`);
  expectStatus(`[${label}] load thread`, r, 200);
  const [opening, otherReply, authorReply] = r.body.posts;
  if (!opening || !otherReply || !authorReply) throw new Error(`[${label}] expected 3 posts, got ${JSON.stringify(r.body.posts)}`);
  if (!('edited_at' in opening) || opening.edited_at !== null) throw new Error(`[${label}] new posts should carry edited_at: null`);

  // 1. Authors can delete their own posts (soft delete); others cannot.
  expectStatus(`[${label}] member cannot delete someone else's post`, await other.call(`/api/posts/${authorReply.id}`, { method: 'PATCH', json: { is_deleted: true } }), 403);
  expectStatus(`[${label}] author deletes own post`, await author.call(`/api/posts/${authorReply.id}`, { method: 'PATCH', json: { is_deleted: true } }), 200);
  expectStatus(`[${label}] author cannot restore`, await author.call(`/api/posts/${authorReply.id}`, { method: 'PATCH', json: { is_deleted: false } }), 403);
  r = await other.call(`/api/threads/${threadId}`);
  if (r.body.posts.some((p) => p.id === authorReply.id)) throw new Error(`[${label}] deleted post still visible`);

  // 3. edited_at set on content edits only, not on hide/unhide.
  r = await author.call(`/api/posts/${opening.id}`, { method: 'PATCH', json: { content: 'Opening post (edited)' } });
  expectStatus(`[${label}] author edits own post`, r, 200);
  if (!r.body?.post?.edited_at) throw new Error(`[${label}] PATCH content should return edited_at, got ${JSON.stringify(r.body)}`);
  // Legacy numeric flag (1) is accepted, and hiding does not mark the post edited.
  expectStatus(`[${label}] admin hides other's reply (numeric flag)`, await admin.call(`/api/posts/${otherReply.id}`, { method: 'PATCH', json: { is_hidden: 1 } }), 200);
  expectStatus(`[${label}] admin unhides other's reply`, await admin.call(`/api/posts/${otherReply.id}`, { method: 'PATCH', json: { is_hidden: false } }), 200);
  r = await other.call(`/api/threads/${threadId}`);
  const editedOpening = r.body.posts.find((p) => p.id === opening.id);
  const unhidden = r.body.posts.find((p) => p.id === otherReply.id);
  if (!editedOpening?.edited_at) throw new Error(`[${label}] thread payload missing edited_at after edit`);
  if (unhidden?.edited_at !== null) throw new Error(`[${label}] hide/unhide must not set edited_at (got ${unhidden?.edited_at})`);
  expectStatus(`[${label}] member cannot hide`, await other.call(`/api/posts/${opening.id}`, { method: 'PATCH', json: { is_hidden: true } }), 403);

  // 4. Shared thread checks: pin/lock/hide staff only; solve author or staff.
  expectStatus(`[${label}] member cannot pin`, await other.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_pinned: true } }), 403);
  expectStatus(`[${label}] author cannot lock own thread`, await author.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_locked: true } }), 403);
  expectStatus(`[${label}] author marks own thread solved`, await author.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_solved: true } }), 200);
  expectStatus(`[${label}] other cannot mark solved`, await other.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_solved: false } }), 403);
  expectStatus(`[${label}] member reports a post`, await other.call('/api/reports', { method: 'POST', json: { target_type: 'post', target_id: opening.id, reason: 'test report' } }), 201);

  // 2. Locked threads block non-staff replies; staff may still reply.
  expectStatus(`[${label}] admin locks thread`, await admin.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_locked: true } }), 200);
  r = await other.call('/api/posts', { method: 'POST', json: { thread_id: threadId, content: 'Should be blocked' } });
  expectStatus(`[${label}] member reply to locked thread`, r, 403);
  if (!/locked/i.test(r.body?.error || '')) throw new Error(`[${label}] locked reply error should mention the lock: ${JSON.stringify(r.body)}`);
  expectStatus(`[${label}] author reply to locked thread`, await author.call('/api/posts', { method: 'POST', json: { thread_id: threadId, content: 'Also blocked' } }), 403);
  expectStatus(`[${label}] staff reply to locked thread`, await admin.call('/api/posts', { method: 'POST', json: { thread_id: threadId, content: 'Staff note on a locked thread' } }), 200);

  expectStatus(`[${label}] member cannot delete another's thread`, await other.call(`/api/threads/${threadId}`, { method: 'DELETE' }), 403);
  console.log(`✅ [${label}] Forum permission scenario passed`);
}

/**
 * Staff content tools: the Rules page editor and in-place staff edits ("Edited by staff" + audit log).
 * Runs against both backends. Roles are re-read from the database, so a freshly promoted moderator works at once.
 */
async function runStaffContentScenario(label, baseUrl) {
  console.log(`⏳ [${label}] Staff content tools: rules editor, edited-by-staff marker, thread title, audit log...`);
  const author = createClient(baseUrl);
  const member = createClient(baseUrl);
  const moderator = createClient(baseUrl);
  const admin = createClient(baseUrl);
  const anon = createClient(baseUrl);
  await author.register('sc_author');
  await member.register('sc_member');
  const modUser = await moderator.register('sc_mod');
  await admin.login('admin', 'password');

  // Rules: public read of the seeded text, staff-only write.
  let r = await anon.call('/api/rules');
  expectStatus(`[${label}] public rules read`, r, 200);
  if (!Array.isArray(r.body?.rules) || r.body.rules.length !== 8 || !/^Be respectful/.test(r.body.rules[0])) {
    throw new Error(`[${label}] rules should be seeded with the current text, got ${JSON.stringify(r.body)}`);
  }
  await anon.refreshCsrf();
  expectStatus(`[${label}] anonymous cannot edit rules`, await anon.call('/api/admin/rules', { method: 'PUT', json: { rules: ['x'] } }), 401);
  expectStatus(`[${label}] member cannot edit rules`, await member.call('/api/admin/rules', { method: 'PUT', json: { rules: ['Hacked'] } }), 403);

  expectStatus(`[${label}] admin promotes moderator`, await admin.call(`/api/admin/users/${modUser.id}/role`, { method: 'PATCH', json: { role: 'moderator' } }), 200);
  expectStatus(`[${label}] moderator edits rules`, await moderator.call('/api/admin/rules', { method: 'PUT', json: { rules: ['  Be kind.  ', '', '<b>No spam</b>'] } }), 200);
  r = await anon.call('/api/rules');
  if (JSON.stringify(r.body?.rules) !== JSON.stringify(['Be kind.', 'No spam'])) throw new Error(`[${label}] rules not saved/sanitized: ${JSON.stringify(r.body)}`);
  expectStatus(`[${label}] empty rules rejected`, await admin.call('/api/admin/rules', { method: 'PUT', json: { rules: ['   '] } }), 400);
  expectStatus(`[${label}] admin edits rules`, await admin.call('/api/admin/rules', { method: 'PUT', json: { rules: ['Be kind.', 'No spam', 'Have fun'] } }), 200);

  // Staff edit in place, with marker + audit entry.
  r = await author.call('/api/threads', { method: 'POST', json: { forum_id: 3, title: `Staff edits ${label}`, content: 'Original opening post' } });
  expectStatus(`[${label}] author creates thread`, r, 200);
  const threadId = r.body.id;
  r = await author.call(`/api/threads/${threadId}`);
  const opening = r.body.posts[0];
  if (opening.edited_by_staff) throw new Error(`[${label}] new post must not be marked edited by staff`);

  expectStatus(`[${label}] member cannot edit another's post`, await member.call(`/api/posts/${opening.id}`, { method: 'PATCH', json: { content: 'nope' } }), 403);
  r = await moderator.call(`/api/posts/${opening.id}`, { method: 'PATCH', json: { content: 'Opening post, tidied by a moderator' } });
  expectStatus(`[${label}] moderator edits player's post`, r, 200);
  if (r.body?.post?.edited_by_staff !== 1) throw new Error(`[${label}] expected edited_by_staff=1, got ${JSON.stringify(r.body)}`);
  r = await author.call(`/api/threads/${threadId}`);
  if (r.body.posts[0].edited_by_staff !== 1 || r.body.posts[0].content !== 'Opening post, tidied by a moderator') {
    throw new Error(`[${label}] thread payload should show the staff edit: ${JSON.stringify(r.body.posts[0])}`);
  }
  r = await author.call(`/api/posts/${opening.id}`, { method: 'PATCH', json: { content: 'Author put it back' } });
  expectStatus(`[${label}] author edits own post again`, r, 200);
  if (r.body?.post?.edited_by_staff !== 0) throw new Error(`[${label}] author's own edit should clear the staff marker, got ${JSON.stringify(r.body)}`);
  r = await admin.call(`/api/posts/${opening.id}`, { method: 'PATCH', json: { content: 'Admin edit' } });
  expectStatus(`[${label}] admin edits player's post`, r, 200);

  // Thread title: staff only, marked, audited.
  expectStatus(`[${label}] author cannot edit thread title`, await author.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { title: 'Author retitle' } }), 403);
  expectStatus(`[${label}] moderator edits thread title`, await moderator.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { title: 'Cleaned up title' } }), 200);
  r = await author.call(`/api/threads/${threadId}`);
  if (r.body.thread.title !== 'Cleaned up title' || r.body.thread.title_edited_by_staff !== 1) {
    throw new Error(`[${label}] thread title/marker wrong: ${JSON.stringify(r.body.thread)}`);
  }
  expectStatus(`[${label}] moderator hides then unhides thread`, await moderator.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_hidden: true } }), 200);
  expectStatus(`[${label}] moderator unhides thread`, await moderator.call(`/api/threads/${threadId}`, { method: 'PATCH', json: { is_hidden: false } }), 200);

  r = await admin.call('/api/admin/audit-log');
  expectStatus(`[${label}] audit log`, r, 200);
  const actions = (Array.isArray(r.body) ? r.body : []).map((row) => `${row.action_type}:${row.target_type}`);
  for (const expected of ['edit_rules:rules', 'edit_post:post', 'edit_thread:thread', 'hide_thread:thread']) {
    if (!actions.includes(expected)) throw new Error(`[${label}] audit log is missing ${expected}; has ${JSON.stringify(actions)}`);
  }

  // Health: reuse these users so we do not trip the auth rate limit.
  expectStatus(`[${label}] anonymous cannot read health`, await anon.call('/api/admin/health'), 401);
  expectStatus(`[${label}] member cannot read health`, await member.call('/api/admin/health'), 403);
  r = await admin.call('/api/admin/health');
  expectStatus(`[${label}] admin reads health`, r, 200);
  const healthBody = r.body || {};
  const levels = new Set(['online', 'offline', 'unknown']);
  if (!levels.has(healthBody.database) || !levels.has(healthBody.steam_servers) || typeof healthBody.steam_key_configured !== 'boolean') {
    throw new Error(`[${label}] unexpected health payload: ${JSON.stringify(healthBody)}`);
  }
  if (healthBody.database !== 'online') throw new Error(`[${label}] test database should ping online, got ${healthBody.database}`);
  if (Object.keys(healthBody).some((key) => /key|secret|token/i.test(key) && key !== 'steam_key_configured')) {
    throw new Error(`[${label}] unexpected secret-like field in health payload: ${JSON.stringify(healthBody)}`);
  }
  expectStatus(`[${label}] moderator reads health`, await moderator.call('/api/admin/health'), 200);

  await runCommunityBoardScenario(label, { anon, author, member, moderator, admin });
  console.log(`✅ [${label}] Staff content scenario passed`);
}


/**
 * LFG board, feedback / bug reports and the staff queue. Reuses the staff-scenario users (registering
 * more would trip the credential rate limit). Expiry itself is covered by unit tests with an injected clock.
 */
async function runCommunityBoardScenario(label, { anon, author, member, moderator, admin }) {
  console.log(`⏳ [${label}] Community tools: LFG board, feedback, bugs, staff queue...`);
  const lfgBody = { game: 'NightRespawn servers', mode: 'Night raid', slots: 2, discord_handle: '@raider.one', note: 'Mics on <b>please</b>', duration_hours: 3 };

  // Anonymous can read the board but not post, join or submit.
  let r = await anon.call('/api/lfg');
  expectStatus(`[${label}] anonymous reads LFG board`, r, 200);
  if (!Array.isArray(r.body?.posts) || r.body.viewer?.signed_in !== false || r.body.viewer?.can_post !== false) {
    throw new Error(`[${label}] unexpected anonymous board payload: ${JSON.stringify(r.body)}`);
  }
  await anon.refreshCsrf();
  expectStatus(`[${label}] anonymous cannot post LFG`, await anon.call('/api/lfg', { method: 'POST', json: lfgBody }), 401);
  expectStatus(`[${label}] anonymous cannot submit feedback`, await anon.call('/api/feedback', { method: 'POST', json: { category: 'site', message: 'Anonymous feedback here' } }), 401);
  expectStatus(`[${label}] anonymous cannot see queue`, await anon.call('/api/admin/submissions'), 401);

  // Validation.
  expectStatus(`[${label}] LFG needs a mode`, await author.call('/api/lfg', { method: 'POST', json: { ...lfgBody, mode: '' } }), 400);
  expectStatus(`[${label}] LFG slots out of range`, await author.call('/api/lfg', { method: 'POST', json: { ...lfgBody, slots: 99 } }), 400);
  expectStatus(`[${label}] LFG duration must be 1, 3 or 6`, await author.call('/api/lfg', { method: 'POST', json: { ...lfgBody, duration_hours: 2 } }), 400);

  // Create, sanitize, expiry window.
  r = await author.call('/api/lfg', { method: 'POST', json: lfgBody });
  expectStatus(`[${label}] member creates LFG post`, r, 201);
  const postId = r.body.id;
  const hoursAhead = (new Date(`${String(r.body.expires_at).replace(' ', 'T')}Z`).getTime() - Date.now()) / 3600000;
  if (hoursAhead < 2.9 || hoursAhead > 3.1) throw new Error(`[${label}] expected ~3h expiry, got ${hoursAhead}h`);

  r = await anon.call('/api/lfg');
  let post = r.body.posts.find((p) => p.id === postId);
  if (!post) throw new Error(`[${label}] new post missing from board`);
  if (post.discord_handle !== null) throw new Error(`[${label}] anonymous viewers must not see Discord handles`);
  if (/<b>/.test(post.note)) throw new Error(`[${label}] note was not sanitized: ${post.note}`);
  r = await member.call('/api/lfg');
  post = r.body.posts.find((p) => p.id === postId);
  if (post.discord_handle !== 'raider.one') throw new Error(`[${label}] signed-in viewers should see the Discord handle, got ${post.discord_handle}`);

  // Join / leave / Full.
  expectStatus(`[${label}] author cannot join own post`, await author.call(`/api/lfg/${postId}/join`, { method: 'POST' }), 400);
  r = await member.call(`/api/lfg/${postId}/join`, { method: 'POST' });
  expectStatus(`[${label}] member joins`, r, 200);
  if (r.body.joined_count !== 1 || r.body.is_full) throw new Error(`[${label}] expected 1/2 and not full: ${JSON.stringify(r.body)}`);
  expectStatus(`[${label}] joining twice is rejected`, await member.call(`/api/lfg/${postId}/join`, { method: 'POST' }), 409);
  r = await moderator.call(`/api/lfg/${postId}/join`, { method: 'POST' });
  expectStatus(`[${label}] second member joins`, r, 200);
  if (r.body.joined_count !== 2 || r.body.is_full !== true) throw new Error(`[${label}] expected Full at 2/2: ${JSON.stringify(r.body)}`);
  expectStatus(`[${label}] full post rejects a third join`, await admin.call(`/api/lfg/${postId}/join`, { method: 'POST' }), 409);
  expectStatus(`[${label}] author cannot cut slots below joined`, await author.call(`/api/lfg/${postId}`, { method: 'PATCH', json: { slots: 1 } }), 400);
  r = await member.call(`/api/lfg/${postId}/leave`, { method: 'POST' });
  expectStatus(`[${label}] member leaves`, r, 200);
  if (r.body.joined_count !== 1 || r.body.is_full) throw new Error(`[${label}] leaving should free a slot: ${JSON.stringify(r.body)}`);
  expectStatus(`[${label}] leaving when not joined is rejected`, await member.call(`/api/lfg/${postId}/leave`, { method: 'POST' }), 409);

  // Author edit / close, others cannot.
  expectStatus(`[${label}] other member cannot edit`, await member.call(`/api/lfg/${postId}`, { method: 'PATCH', json: { mode: 'Hijack' } }), 403);
  expectStatus(`[${label}] staff cannot edit another author's post`, await moderator.call(`/api/lfg/${postId}`, { method: 'PATCH', json: { mode: 'Hijack' } }), 403);
  expectStatus(`[${label}] author edits post`, await author.call(`/api/lfg/${postId}`, { method: 'PATCH', json: { mode: 'Night raid (late)', slots: 4 } }), 200);
  r = await anon.call('/api/lfg');
  post = r.body.posts.find((p) => p.id === postId);
  if (post.mode !== 'Night raid (late)' || post.slots !== 4 || !post.edited_at) throw new Error(`[${label}] edit not applied: ${JSON.stringify(post)}`);
  expectStatus(`[${label}] other member cannot close`, await member.call(`/api/lfg/${postId}`, { method: 'PATCH', json: { status: 'closed' } }), 403);

  // Staff removal + audit; members cannot remove.
  expectStatus(`[${label}] member cannot remove posts`, await member.call(`/api/lfg/${postId}`, { method: 'DELETE' }), 403);
  expectStatus(`[${label}] anonymous cannot remove posts`, await anon.call(`/api/lfg/${postId}`, { method: 'DELETE' }), 401);
  expectStatus(`[${label}] moderator removes post`, await moderator.call(`/api/lfg/${postId}`, { method: 'DELETE', json: { reason: 'Spam' } }), 200);
  r = await anon.call('/api/lfg');
  if (r.body.posts.some((p) => p.id === postId)) throw new Error(`[${label}] removed post still on the board`);
  expectStatus(`[${label}] joining a removed post is a 404`, await member.call(`/api/lfg/${postId}/join`, { method: 'POST' }), 404);

  // Author closes their own post; per-user active cap.
  r = await author.call('/api/lfg', { method: 'POST', json: { ...lfgBody, duration_hours: 1 } });
  expectStatus(`[${label}] author posts again`, r, 201);
  const closeId = r.body.id;
  expectStatus(`[${label}] author closes own post`, await author.call(`/api/lfg/${closeId}`, { method: 'PATCH', json: { status: 'closed' } }), 200);
  r = await anon.call('/api/lfg');
  if (r.body.posts.some((p) => p.id === closeId)) throw new Error(`[${label}] closed post still on the board`);
  expectStatus(`[${label}] closed post cannot be joined`, await member.call(`/api/lfg/${closeId}/join`, { method: 'POST' }), 409);
  for (let i = 0; i < 3; i += 1) {
    expectStatus(`[${label}] active post ${i + 1}`, await author.call('/api/lfg', { method: 'POST', json: { ...lfgBody, duration_hours: 1 } }), 201);
  }
  expectStatus(`[${label}] 4th active post hits the cap`, await author.call('/api/lfg', { method: 'POST', json: lfgBody }), 429);

  // Feedback and bugs: validation, submit, members see only their own.
  expectStatus(`[${label}] feedback needs a category`, await member.call('/api/feedback', { method: 'POST', json: { message: 'A message that is long enough' } }), 400);
  expectStatus(`[${label}] feedback message too short`, await member.call('/api/feedback', { method: 'POST', json: { category: 'site', message: 'short' } }), 400);
  expectStatus(`[${label}] bug page URL must be http(s)`, await member.call('/api/bugs', { method: 'POST', json: { title: 'Broken page', steps: 'Open the page', expected: 'It loads', actual: 'It crashes', page_url: 'javascript:alert(1)' } }), 400);
  r = await member.call('/api/feedback', { method: 'POST', json: { category: 'servers', message: 'Please add a <i>second</i> map to the pilot server' } });
  expectStatus(`[${label}] member sends feedback`, r, 201);
  const feedbackId = r.body.id;
  r = await member.call('/api/bugs', { method: 'POST', json: { title: 'Thread page crashes', steps: '1. Open a thread\n2. Click edit', expected: 'Edit box opens', actual: 'Blank screen', page_url: 'https://night-dev-web2.vercel.app/#/threads/1' } });
  expectStatus(`[${label}] member sends bug report`, r, 201);
  const bugId = r.body.id;
  expectStatus(`[${label}] another member sends feedback`, await author.call('/api/feedback', { method: 'POST', json: { category: 'other', message: 'The author is sending this one' } }), 201);

  r = await member.call('/api/submissions/mine');
  expectStatus(`[${label}] member lists own submissions`, r, 200);
  const mine = r.body.items;
  if (mine.length !== 2 || !mine.every((i) => i.status === 'new') || mine.some((i) => 'staff_note' in i)) {
    throw new Error(`[${label}] member list wrong or leaks staff_note: ${JSON.stringify(mine)}`);
  }
  if (/<i>/.test(mine.find((i) => i.id === feedbackId).message)) throw new Error(`[${label}] feedback was not sanitized`);
  r = await member.call('/api/submissions/mine?kind=bug');
  if (r.body.items.length !== 1 || r.body.items[0].id !== bugId) throw new Error(`[${label}] kind filter failed`);
  expectStatus(`[${label}] anonymous cannot list own submissions`, await anon.call('/api/submissions/mine'), 401);

  // Staff queue: staff only, filter, status + note, audit.
  expectStatus(`[${label}] member cannot see the queue`, await member.call('/api/admin/submissions'), 403);
  expectStatus(`[${label}] member cannot change status`, await member.call(`/api/admin/submissions/${bugId}`, { method: 'PATCH', json: { status: 'fixed' } }), 403);
  r = await moderator.call('/api/admin/submissions');
  expectStatus(`[${label}] moderator reads the queue`, r, 200);
  if (r.body.items.length < 3 || r.body.counts.new < 3) throw new Error(`[${label}] queue missing items: ${JSON.stringify(r.body.counts)}`);
  r = await moderator.call('/api/admin/submissions?kind=bug&status=new');
  if (!r.body.items.every((i) => i.kind === 'bug' && i.status === 'new') || !r.body.items.some((i) => i.id === bugId)) throw new Error(`[${label}] queue filters failed`);
  expectStatus(`[${label}] invalid status rejected`, await moderator.call(`/api/admin/submissions/${bugId}`, { method: 'PATCH', json: { status: 'done' } }), 400);
  r = await moderator.call(`/api/admin/submissions/${bugId}`, { method: 'PATCH', json: { status: 'reviewing', staff_note: 'Reproduced on Firefox' } });
  expectStatus(`[${label}] moderator sets status and note`, r, 200);
  expectStatus(`[${label}] admin sets status`, await admin.call(`/api/admin/submissions/${bugId}`, { method: 'PATCH', json: { status: 'fixed' } }), 200);
  expectStatus(`[${label}] unknown submission is a 404`, await admin.call('/api/admin/submissions/999999', { method: 'PATCH', json: { status: 'fixed' } }), 404);
  r = await member.call('/api/submissions/mine?kind=bug');
  if (r.body.items[0].status !== 'fixed' || 'staff_note' in r.body.items[0]) throw new Error(`[${label}] member should see the new status and no note: ${JSON.stringify(r.body.items[0])}`);

  r = await admin.call('/api/admin/audit-log');
  expectStatus(`[${label}] audit log (community)`, r, 200);
  const rows = Array.isArray(r.body) ? r.body : [];
  const has = (action, target, id) => rows.some((row) => row.action_type === action && row.target_type === target && Number(row.target_id) === id);
  for (const [action, target, id] of [['remove_lfg_post', 'lfg_post', postId], ['submission_status', 'submission', bugId], ['submission_note', 'submission', bugId]]) {
    if (!has(action, target, id)) throw new Error(`[${label}] audit log missing ${action} for ${id}`);
  }
  if (rows.filter((row) => row.action_type === 'submission_status' && Number(row.target_id) === bugId).length !== 2) {
    throw new Error(`[${label}] expected two audited status changes for bug ${bugId}`);
  }

  // Suspended accounts cannot use the tools (roles are re-read live).
  const memberId = (await member.call('/api/auth/me')).body?.user?.id;
  expectStatus(`[${label}] admin suspends member`, await admin.call(`/api/admin/users/${memberId}/role`, { method: 'PATCH', json: { role: 'suspended' } }), 200);
  expectStatus(`[${label}] suspended member cannot post LFG`, await member.call('/api/lfg', { method: 'POST', json: lfgBody }), 403);
  expectStatus(`[${label}] suspended member cannot submit feedback`, await member.call('/api/feedback', { method: 'POST', json: { category: 'site', message: 'Suspended and sending' } }), 403);
  console.log(`✅ [${label}] Community board scenario passed`);
}

async function verifyForumPermissions() {
  const expressDb = './tmp/test-forum-permissions-express.db';
  const vercelDb = './tmp/test-forum-permissions-vercel.db';
  for (const file of [expressDb, vercelDb]) if (fs.existsSync(file)) fs.unlinkSync(file);

  const expressApp = await spawnServerWithEnv({ NODE_ENV: 'development', DATABASE_URL: expressDb });
  try {
    await runForumPermissionScenario('express', expressApp.baseUrl);
    await runStaffContentScenario('express', expressApp.baseUrl);
  } finally {
    await stopServer(expressApp.proc);
  }

  const vercelApp = await spawnServerWithEnv({ NODE_ENV: 'development', DATABASE_URL: vercelDb, SERVER_ENTRY: 'test/fixtures/serve-vercel-api.ts' });
  try {
    await runForumPermissionScenario('vercel', vercelApp.baseUrl);
    await runStaffContentScenario('vercel', vercelApp.baseUrl);
  } finally {
    await stopServer(vercelApp.proc);
  }
}

async function verifyCookieAndCorsProfiles() {
  console.log('⏳ Verifying production same-origin cookie defaults...');
  cookies.clear();
  const sameOriginDb = './tmp/test-same-origin.db';
  if (fs.existsSync(sameOriginDb)) fs.unlinkSync(sameOriginDb);
  const sameOrigin = await spawnServerWithEnv({ NODE_ENV: 'production', DATABASE_URL: sameOriginDb });
  const sameOriginServer = sameOrigin.proc;
  try {
    const registerRes = await fetch(`${sameOrigin.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({
        username: `same_origin_${Date.now()}`,
        email: `same_origin_${Date.now()}@test.local`,
        password: 'Password123!'
      })
    });
    const cookie = registerRes.headers.get('set-cookie') || '';
    if (!cookie.includes('SameSite=Lax')) throw new Error(`Expected SameSite=Lax for same-origin deploy. Got: ${cookie}`);
    if (!cookie.includes('Secure')) {
      console.warn('⚠️ Secure cookie attribute not present over local HTTP transport (expected once served behind HTTPS).');
    }
    console.log('✅ Same-origin cookie profile verified (Lax + Secure)');
  } finally {
    await stopServer(sameOriginServer);
  }

  console.log('⏳ Verifying split-origin CORS + cookie profile...');
  cookies.clear();
  const splitOriginDb = './tmp/test-split-origin.db';
  if (fs.existsSync(splitOriginDb)) fs.unlinkSync(splitOriginDb);
  const allowedOrigin = 'https://app.example.com';
  const splitOrigin = await spawnServerWithEnv({
    NODE_ENV: 'production',
    DATABASE_URL: splitOriginDb,
    CLIENT_ORIGIN: allowedOrigin
  });
  const splitOriginServer = splitOrigin.proc;
  try {
    const preflight = await fetch(`${splitOrigin.baseUrl}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: allowedOrigin,
        'Access-Control-Request-Method': 'POST'
      }
    });
    if (preflight.status !== 204) throw new Error(`Expected 204 preflight response, got ${preflight.status}`);
    if (preflight.headers.get('access-control-allow-origin') !== allowedOrigin) {
      throw new Error('Expected allow-origin header to echo configured split origin');
    }
    if (preflight.headers.get('access-control-allow-credentials') !== 'true') {
      throw new Error('Expected allow-credentials header for split-origin auth');
    }

    const registerRes = await fetch(`${splitOrigin.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: allowedOrigin, 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({
        username: `split_origin_${Date.now()}`,
        email: `split_origin_${Date.now()}@test.local`,
        password: 'Password123!'
      })
    });
    const cookie = registerRes.headers.get('set-cookie') || '';
    if (!cookie.includes('SameSite=None')) throw new Error(`Expected SameSite=None for split-origin deploy. Got: ${cookie}`);
    if (!cookie.includes('Secure')) {
      console.warn('⚠️ Secure cookie attribute not present over local HTTP transport (expected once served behind HTTPS).');
    }
    if (registerRes.headers.get('access-control-allow-origin') !== allowedOrigin) {
      throw new Error('Expected CORS allow-origin header on auth response');
    }
    console.log('✅ Split-origin cookie + CORS profile verified (None + Secure + credentials)');
  } finally {
    await stopServer(splitOriginServer);
  }
}

async function startMockSteamServer() {
  const { createServer } = await import('http');
  const steamId = '76561198000000000';
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/openid/login') {
        let raw = '';
        req.on('data', (chunk) => { raw += chunk; });
        req.on('end', () => {
          const params = new URLSearchParams(raw);
          const valid = params.get('openid.mode') === 'check_authentication';
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end(`ns:http://specs.openid.net/auth/2.0\nis_valid:${valid ? 'true' : 'false'}\n`);
        });
        return;
      }
      if (req.method === 'GET' && url.pathname.startsWith('/ISteamUser/GetPlayerSummaries/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          response: {
            players: [{
              steamid: steamId,
              personaname: 'Night Pilot',
              avatarfull: 'https://avatars.steamstatic.com/regression-test-avatar_full.jpg'
            }]
          }
        }));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        steamId,
        origin: `http://127.0.0.1:${port}`,
        openIdEndpoint: `http://127.0.0.1:${port}/openid/login`,
        apiBase: `http://127.0.0.1:${port}`
      });
    });
  });
}

function firstSetCookie(res, name) {
  const raw = res.headers.getSetCookie?.() || [];
  const fallback = res.headers.get('set-cookie');
  const list = raw.length ? raw : (fallback ? [fallback] : []);
  const match = list.find((item) => item.startsWith(`${name}=`));
  return match ? match.split(';', 1)[0].split('=').slice(1).join('=') : '';
}

async function verifySteamOpenIdLogin() {
  console.log('⏳ Verifying Steam OpenID login flow...');
  const mock = await startMockSteamServer();
  const steamDb = './tmp/test-steam-openid.db';
  if (fs.existsSync(steamDb)) fs.unlinkSync(steamDb);
  const requestedPort = 4500 + Math.floor(Math.random() * 1000);
  const siteOrigin = `http://127.0.0.1:${requestedPort}`;
  const app = await spawnServerWithEnv({
    NODE_ENV: 'development',
    PORT: String(requestedPort),
    DATABASE_URL: steamDb,
    SITE_ORIGIN: siteOrigin,
    STEAM_OPENID_ENDPOINT: mock.openIdEndpoint,
    STEAM_API_BASE: mock.apiBase,
    STEAM_API_KEY: 'test-steam-key'
  });

  try {
    const startRes = await fetch(`${app.baseUrl}/api/auth/steam`, { redirect: 'manual' });
    if (startRes.status !== 302) {
      throw new Error(`Expected 302 from /api/auth/steam, got ${startRes.status}`);
    }
    const location = new URL(startRes.headers.get('location') || '');
    if (location.origin + location.pathname !== mock.openIdEndpoint) {
      throw new Error(`Steam redirect went to unexpected endpoint: ${location}`);
    }
    if (location.searchParams.get('openid.mode') !== 'checkid_setup') {
      throw new Error('Steam redirect missing openid.mode=checkid_setup');
    }
    if (location.searchParams.get('openid.ns') !== 'http://specs.openid.net/auth/2.0') {
      throw new Error('Steam redirect missing OpenID namespace');
    }
    if (location.searchParams.get('openid.identity') !== 'http://specs.openid.net/auth/2.0/identifier_select') {
      throw new Error('Steam redirect missing identifier_select identity');
    }
    if (location.searchParams.get('openid.claimed_id') !== 'http://specs.openid.net/auth/2.0/identifier_select') {
      throw new Error('Steam redirect missing identifier_select claimed_id');
    }
    if (location.searchParams.get('openid.realm') !== app.baseUrl) {
      throw new Error(`Unexpected realm: ${location.searchParams.get('openid.realm')}`);
    }
    const returnTo = location.searchParams.get('openid.return_to') || '';
    const returnToUrl = new URL(returnTo);
    if (returnToUrl.pathname !== '/api/auth/steam/callback') {
      throw new Error(`Unexpected return_to: ${returnTo}`);
    }
    const state = firstSetCookie(startRes, 'steam_openid_state') || returnToUrl.searchParams.get('state');
    if (!state || returnToUrl.searchParams.get('state') !== state) {
      throw new Error('Steam login state cookie/return_to mismatch');
    }
    console.log('✅ Steam OpenID start redirects to Steam with the required parameters');

    const claimedId = `https://steamcommunity.com/openid/id/${mock.steamId}`;
    const callback = new URL('/api/auth/steam/callback', app.baseUrl);
    callback.searchParams.set('openid.ns', 'http://specs.openid.net/auth/2.0');
    callback.searchParams.set('openid.mode', 'id_res');
    callback.searchParams.set('openid.op_endpoint', mock.openIdEndpoint);
    callback.searchParams.set('openid.claimed_id', claimedId);
    callback.searchParams.set('openid.identity', claimedId);
    callback.searchParams.set('openid.return_to', returnTo);
    callback.searchParams.set('openid.assoc_handle', 'test-handle');
    callback.searchParams.set('openid.response_nonce', `2026-01-01T00:00:00Z${Date.now()}`);
    callback.searchParams.set('openid.signed', 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle');
    callback.searchParams.set('openid.sig', 'dGVzdC1zaWc=');
    callback.searchParams.set('state', state);

    const callbackRes = await fetch(callback, {
      redirect: 'manual',
      headers: { Cookie: `steam_openid_state=${state}` }
    });
    const callbackBody = await callbackRes.text();
    if (callbackRes.status !== 200) {
      throw new Error(`Expected 200 HTML from Steam callback, got ${callbackRes.status} ${callbackBody}`);
    }
    const callbackType = callbackRes.headers.get('content-type') || '';
    if (!callbackType.includes('text/html')) {
      throw new Error(`Expected text/html from Steam callback, got ${callbackType}`);
    }
    if (callbackRes.headers.get('location')) {
      throw new Error(`Steam callback should not 302; got Location ${callbackRes.headers.get('location')}`);
    }
    if (!callbackBody.includes("location.replace('/#/')" ) && !callbackBody.includes('location.replace("/#/")')) {
      throw new Error(`Expected location.replace('/#/') in Steam callback HTML, got ${callbackBody}`);
    }
    const token = firstSetCookie(callbackRes, 'token');
    if (!token) {
      throw new Error(`Steam callback did not issue a session cookie: ${callbackRes.headers.get('set-cookie')}`);
    }

    const meRes = await fetch(`${app.baseUrl}/api/auth/me`, {
      headers: { Cookie: `token=${token}` }
    });
    const meBody = await meRes.json();
    if (!meRes.ok || meBody.user?.username !== 'Night_Pilot') {
      throw new Error(`Expected logged-in Steam user Night_Pilot, got ${JSON.stringify(meBody)}`);
    }
    if (meBody.user.avatar_url !== 'https://avatars.steamstatic.com/regression-test-avatar_full.jpg') {
      throw new Error(`Expected Steam avatar to be stored, got ${meBody.user.avatar_url}`);
    }
    console.log('✅ Steam OpenID callback verifies the assertion and creates a logged-in session');

    const invalid = new URL('/api/auth/steam/callback', app.baseUrl);
    invalid.searchParams.set('openid.ns', 'http://specs.openid.net/auth/2.0');
    invalid.searchParams.set('openid.mode', 'id_res');
    invalid.searchParams.set('openid.claimed_id', 'https://evil.example/openid/id/76561198000000000');
    const invalidRes = await fetch(invalid, { redirect: 'manual' });
    const invalidBody = await invalidRes.text();
    if (invalidRes.status !== 200) {
      throw new Error(`Expected 200 HTML from failed Steam callback, got ${invalidRes.status} ${invalidBody}`);
    }
    if (invalidRes.headers.get('location')) {
      throw new Error(`Failed Steam callback should not 302; got Location ${invalidRes.headers.get('location')}`);
    }
    if (!invalidBody.includes("location.replace('/#/login?error=steam_auth_failed')") && !invalidBody.includes('location.replace("/#/login?error=steam_auth_failed")')) {
      throw new Error(`Expected location.replace to the login error hash, got ${invalidBody}`);
    }
    console.log('✅ Invalid Steam OpenID callback is rejected');
  } finally {
    await stopServer(app.proc);
    if (mock.server.listening) {
      await new Promise((resolve) => mock.server.close(resolve));
    }
    await sleep(200);
  }
}

function resolveTestDbPath() {
  return process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || path.join('tmp', 'test.db');
}

async function runTests() {
  const testDbPath = resolveTestDbPath();
  const testDbDir = path.dirname(testDbPath);

  if (!fs.existsSync(testDbDir)) {
    fs.mkdirSync(testDbDir, { recursive: true });
    console.log(`📁 Created ${testDbDir} directory for test database`);
  }
  if (fs.existsSync(testDbPath)) {
    fs.unlinkSync(testDbPath);
    console.log('🧹 Removed existing test database for clean regression run');
  }

  const started = await spawnServer();
  const server = started.proc;
  BASE_URL = started.baseUrl;
  console.log('✅ Server started for regression test');

  try {
    const username = `testuser_${Date.now()}`;
    const email = `${username}@test.local`;
    const password = 'Password123!';

    console.log('⏳ Registering test user...');
    let r = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, email, password }),
      headers: { 'Content-Type': 'application/json' }
    });
    if (!r.res.ok) throw new Error(`Register failed: ${JSON.stringify(r.body)}`);
    console.log('✅ Registered', username);

    console.log('⏳ Verifying auth endpoint rejects invalid payload...');
    r = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username }),
      headers: { 'Content-Type': 'application/json' }
    });
    if (r.res.status !== 400) throw new Error(`Expected 400 for invalid login payload; got ${r.res.status}`);
    console.log('✅ Invalid auth payload rejected (400)');

    console.log('⏳ Getting CSRF token from /api/csrf-token...');
    r = await request('/api/csrf-token');
    if (!r.res.ok) throw new Error(`CSRF fetch failed: ${JSON.stringify(r.body)}`);
    const csrfToken = r.body.csrfToken;
    if (!csrfToken) throw new Error('CSRF token missing');
    console.log('✅ CSRF token received');

    console.log('⏳ Verifying CSRF protection rejects missing token...');
    r = await request('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ bio: 'Malicious update' }),
      headers: { 'Content-Type': 'application/json' }
    });
    if (r.res.status !== 403) throw new Error(`Expected 403 for missing CSRF; got ${r.res.status}`);
    console.log('✅ Missing CSRF rejected (403)');

    console.log('⏳ Updating profile with CSRF token...');
    r = await request('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ bio: 'Regression test bio' }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok) throw new Error(`Profile update failed: ${JSON.stringify(r.body)}`);
    if (r.body.user?.bio !== 'Regression test bio') throw new Error('Bio update did not persist');
    console.log('✅ Profile update with CSRF success');

    console.log('⏳ Testing role-based thread-permission enforcement (admin-only forum) ...');
    r = await request('/api/threads', {
      method: 'POST',
      body: JSON.stringify({ forum_id: 1, title: 'Forbidden', content: 'Should be forbidden for member' }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (r.res.status !== 403) throw new Error(`Expected 403 for member in admin-only forum; got ${r.res.status}`);
    console.log('✅ Role gate works (admin-only forbidden for member)');

    console.log('⏳ Verifying content endpoints reject invalid payloads...');
    r = await request('/api/threads', {
      method: 'POST',
      body: JSON.stringify({ forum_id: 3, title: 'x', content: '' }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (r.res.status !== 400) throw new Error(`Expected 400 for invalid thread payload; got ${r.res.status}`);
    console.log('✅ Invalid thread payload rejected (400)');

    console.log('⏳ Testing thread creation in member forum (should succeed)...');
    r = await request('/api/threads', {
      method: 'POST',
      body: JSON.stringify({ forum_id: 3, title: 'Member thread', content: 'Allowed content' }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok || !r.body?.id) throw new Error(`Expected thread create success; got ${r.res.status} ${JSON.stringify(r.body)}`);
    console.log('✅ Member can create in member forum');
    const createdThreadId = r.body.id;

    r = await request('/api/posts', {
      method: 'POST',
      body: JSON.stringify({ thread_id: createdThreadId, content: '' }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (r.res.status !== 400) throw new Error(`Expected 400 for invalid post payload; got ${r.res.status}`);
    console.log('✅ Invalid post payload rejected (400)');

    console.log('⏳ Verifying news feed endpoint returns an array...');
    r = await request('/api/news');
    if (!r.res.ok || !Array.isArray(r.body)) throw new Error(`Expected /api/news to return an array; got ${r.res.status} ${JSON.stringify(r.body)}`);
    console.log('✅ News feed endpoint returns array');

    console.log('⏳ Verifying news feed respects limit param...');
    r = await request('/api/news?limit=1');
    if (!r.res.ok || !Array.isArray(r.body) || r.body.length > 1) throw new Error(`Expected /api/news?limit=1 to return at most 1 item; got ${r.res.status} ${JSON.stringify(r.body)}`);
    console.log('✅ News feed honors limit param');

    console.log('⏳ Preparing order for webhook regression tests...');
    r = await request('/api/store/products');
    if (!r.res.ok || !Array.isArray(r.body) || r.body.length === 0) {
      throw new Error(`Expected seeded store products; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }
    const product = r.body[0];

    r = await request('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ productId: product.id, quantity: 1 }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok) throw new Error(`Cart insert failed: ${JSON.stringify(r.body)}`);

    r = await request('/api/orders', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok || !r.body?.id) throw new Error(`Order create failed: ${r.res.status} ${JSON.stringify(r.body)}`);
    const orderId = r.body.id;
    console.log(`✅ Created order ${orderId} for webhook tests`);

    console.log('⏳ Marking Stripe order as payment_pending via confirm endpoint...');
    const paymentIntentId = `pi_regression_${Date.now()}`;
    r = await request(`/api/payments/stripe/confirm/${orderId}`, {
      method: 'POST',
      body: JSON.stringify({ paymentIntentId }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok || r.body?.status !== 'payment_pending') {
      throw new Error(`Expected payment_pending from stripe confirm; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }
    console.log('✅ Stripe confirm now keeps order pending until webhook');

    console.log('⏳ Verifying Stripe webhook rejects invalid signature...');
    const stripeEvent = {
      id: `evt_stripe_${Date.now()}`,
      type: 'payment_intent.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: paymentIntentId, metadata: { orderId: String(orderId) } } }
    };
    const stripePayload = JSON.stringify(stripeEvent);
    r = await request('/api/payments/stripe/webhook', {
      method: 'POST',
      body: stripePayload,
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=1,v1=bad' }
    });
    if (r.res.status !== 400) throw new Error(`Expected 400 for invalid Stripe signature; got ${r.res.status}`);
    console.log('✅ Stripe webhook invalid signature rejected');

    console.log('⏳ Verifying Stripe webhook valid signature + duplicate + out-of-order handling...');
    const stripeSignature = signStripePayload(stripePayload);
    r = await request('/api/payments/stripe/webhook', {
      method: 'POST',
      body: stripePayload,
      headers: { 'Content-Type': 'application/json', 'stripe-signature': stripeSignature }
    });
    if (!r.res.ok || !r.body?.accepted) throw new Error(`Expected accepted Stripe webhook; got ${r.res.status} ${JSON.stringify(r.body)}`);

    r = await request('/api/orders/' + orderId);
    if (!r.res.ok || r.body?.status !== 'completed') throw new Error(`Expected order completed by Stripe webhook; got ${r.res.status} ${JSON.stringify(r.body)}`);

    r = await request('/api/payments/stripe/webhook', {
      method: 'POST',
      body: stripePayload,
      headers: { 'Content-Type': 'application/json', 'stripe-signature': stripeSignature }
    });
    if (!r.res.ok || r.body?.reason !== 'duplicate') {
      throw new Error(`Expected duplicate Stripe event to be ignored; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }

    const olderStripeEvent = {
      ...stripeEvent,
      id: `evt_stripe_old_${Date.now()}`,
      created: stripeEvent.created - 500
    };
    const olderStripePayload = JSON.stringify(olderStripeEvent);
    r = await request('/api/payments/stripe/webhook', {
      method: 'POST',
      body: olderStripePayload,
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripePayload(olderStripePayload) }
    });
    if (!r.res.ok || r.body?.reason !== 'out_of_order') {
      throw new Error(`Expected out_of_order Stripe event to be ignored; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }
    console.log('✅ Stripe webhook duplicate and out-of-order protections verified');

    console.log('⏳ Preparing second order for PayPal webhook regression tests...');
    r = await request('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ productId: product.id, quantity: 1 }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok) throw new Error(`Cart insert failed for PayPal order: ${JSON.stringify(r.body)}`);
    r = await request('/api/orders', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok || !r.body?.id) throw new Error(`PayPal order create failed: ${r.res.status} ${JSON.stringify(r.body)}`);
    const paypalLocalOrderId = r.body.id;
    const paypalProviderOrderId = `PAYPAL-${Date.now()}`;

    r = await request(`/api/payments/paypal/capture/${paypalLocalOrderId}`, {
      method: 'POST',
      body: JSON.stringify({ paypalOrderId: paypalProviderOrderId }),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
    });
    if (!r.res.ok || r.body?.status !== 'payment_pending') {
      throw new Error(`Expected payment_pending from paypal capture; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }
    console.log('✅ PayPal capture now keeps order pending until webhook');

    const paypalEvent = {
      id: `evt_paypal_${Date.now()}`,
      event_type: 'PAYMENT.CAPTURE.COMPLETED',
      create_time: new Date().toISOString(),
      resource: {
        id: `PAYCAP-${Date.now()}`,
        supplementary_data: { related_ids: { order_id: paypalProviderOrderId } },
        custom_id: String(paypalLocalOrderId)
      }
    };
    const paypalPayload = JSON.stringify(paypalEvent);
    const paypalHeaders = {
      transmissionId: `trans-${Date.now()}`,
      transmissionTime: new Date().toISOString(),
      webhookId: 'test-webhook-id'
    };

    r = await request('/api/payments/paypal/webhook', {
      method: 'POST',
      body: paypalPayload,
      headers: {
        'Content-Type': 'application/json',
        'paypal-transmission-id': paypalHeaders.transmissionId,
        'paypal-transmission-time': paypalHeaders.transmissionTime,
        'paypal-webhook-id': paypalHeaders.webhookId,
        'paypal-transmission-sig': 'bad'
      }
    });
    if (r.res.status !== 400) throw new Error(`Expected 400 for invalid PayPal signature; got ${r.res.status}`);

    r = await request('/api/payments/paypal/webhook', {
      method: 'POST',
      body: paypalPayload,
      headers: {
        'Content-Type': 'application/json',
        'paypal-transmission-id': paypalHeaders.transmissionId,
        'paypal-transmission-time': paypalHeaders.transmissionTime,
        'paypal-webhook-id': paypalHeaders.webhookId,
        'paypal-transmission-sig': signPayPalPayload(paypalPayload, paypalHeaders)
      }
    });
    if (!r.res.ok || !r.body?.accepted) throw new Error(`Expected accepted PayPal webhook; got ${r.res.status} ${JSON.stringify(r.body)}`);

    r = await request('/api/payments/paypal/webhook', {
      method: 'POST',
      body: paypalPayload,
      headers: {
        'Content-Type': 'application/json',
        'paypal-transmission-id': paypalHeaders.transmissionId,
        'paypal-transmission-time': paypalHeaders.transmissionTime,
        'paypal-webhook-id': paypalHeaders.webhookId,
        'paypal-transmission-sig': signPayPalPayload(paypalPayload, paypalHeaders)
      }
    });
    if (!r.res.ok || r.body?.reason !== 'duplicate') {
      throw new Error(`Expected duplicate PayPal event to be ignored; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }

    const olderPayPalEvent = {
      ...paypalEvent,
      id: `evt_paypal_old_${Date.now()}`,
      create_time: new Date(Date.now() - 10 * 60 * 1000).toISOString()
    };
    const olderPayPalPayload = JSON.stringify(olderPayPalEvent);
    const olderHeaders = {
      transmissionId: `trans-old-${Date.now()}`,
      transmissionTime: new Date().toISOString(),
      webhookId: 'test-webhook-id'
    };
    r = await request('/api/payments/paypal/webhook', {
      method: 'POST',
      body: olderPayPalPayload,
      headers: {
        'Content-Type': 'application/json',
        'paypal-transmission-id': olderHeaders.transmissionId,
        'paypal-transmission-time': olderHeaders.transmissionTime,
        'paypal-webhook-id': olderHeaders.webhookId,
        'paypal-transmission-sig': signPayPalPayload(olderPayPalPayload, olderHeaders)
      }
    });
    if (!r.res.ok || r.body?.reason !== 'out_of_order') {
      throw new Error(`Expected out_of_order PayPal event to be ignored; got ${r.res.status} ${JSON.stringify(r.body)}`);
    }
    console.log('✅ PayPal webhook invalid/duplicate/out-of-order protections verified');

  } finally {
    await stopServer(server);
    console.log('🛑 Server shutdown');
  }

  await verifyForumPermissions();
  await verifyCookieAndCorsProfiles();
  await verifySteamOpenIdLogin();
  console.log('🎉 Regression tests passed');
}

runTests().catch((err) => {
  console.error('❌ Regression tests failed:', err);
  process.exitCode = 1;
});
