// LFG ("looking for group") board: validation, expiry, slots and DB operations.
// Shared by server.ts and api/[...path].ts through communityRoutes.ts.
// Posts live in lfg_posts, joins in lfg_members. A post is "active" while status = 'open' and it has
// not expired; closed, removed and expired posts drop off the board.

import type { IDatabase } from './db';
import { sanitizeUserText } from './sanitize.js';
import { toDbTimestamp } from './adminTrends.js';
import { userDisplayNameSql } from './userDisplay.js';

export const LFG_DEFAULT_GAME = 'NightRespawn servers';
export const LFG_DURATION_HOURS = [1, 3, 6] as const;
export const LFG_DEFAULT_DURATION_HOURS = 3;
export const LFG_MIN_SLOTS = 1;
export const LFG_MAX_SLOTS = 15;
export const LFG_MAX_GAME = 60;
export const LFG_MAX_MODE = 60;
export const LFG_MAX_DISCORD = 40;
export const LFG_MAX_NOTE = 280;
/** Durable per-user caps (checked in the database, so they hold across serverless instances). */
export const LFG_MAX_ACTIVE_PER_USER = 3;
export const LFG_MAX_POSTS_PER_HOUR = 6;
export const LFG_BOARD_LIMIT = 100;

export type LfgFail = { ok: false; status: number; error: string };
export type LfgResult<T = {}> = ({ ok: true } & T) | LfgFail;
const fail = (status: number, error: string): LfgFail => ({ ok: false, status, error });

export interface LfgInput {
  game: string;
  mode: string;
  slots: number;
  discord_handle: string | null;
  note: string | null;
}

const clean = (value: unknown): string => (typeof value === 'string' ? sanitizeUserText(value).replace(/\s+/g, ' ') : '');
const DISCORD_PATTERN = /^[A-Za-z0-9_.#-]{2,40}$/;

function parseSlots(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n)) return null;
  if (n < LFG_MIN_SLOTS || n > LFG_MAX_SLOTS) return null;
  return n;
}

export function parseDurationHours(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return (LFG_DURATION_HOURS as readonly number[]).includes(n as number) ? (n as number) : null;
}

function validateDiscord(value: unknown): { ok: true; value: string | null } | LfgFail {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return fail(400, 'Discord handle must be text');
  const handle = clean(value).replace(/^@/, '');
  if (!handle) return { ok: true, value: null };
  if (!DISCORD_PATTERN.test(handle)) return fail(400, 'Discord handle can only use letters, numbers, dots, underscores, dashes and #');
  return { ok: true, value: handle };
}

/** Validates a create request. Returns the sanitized post plus the chosen duration. */
export function validateLfgCreate(body: any): LfgResult<{ input: LfgInput; durationHours: number }> {
  const game = clean(body?.game) || LFG_DEFAULT_GAME;
  if (game.length > LFG_MAX_GAME) return fail(400, `Game must be ${LFG_MAX_GAME} characters or fewer`);
  const mode = clean(body?.mode);
  if (mode.length < 2) return fail(400, 'Tell people the mode or activity (at least 2 characters)');
  if (mode.length > LFG_MAX_MODE) return fail(400, `Mode must be ${LFG_MAX_MODE} characters or fewer`);
  const slots = parseSlots(body?.slots);
  if (slots === null) return fail(400, `Slots needed must be a whole number from ${LFG_MIN_SLOTS} to ${LFG_MAX_SLOTS}`);
  const discord = validateDiscord(body?.discord_handle);
  if (discord.ok === false) return discord;
  const noteRaw = body?.note === undefined || body?.note === null ? '' : body.note;
  if (typeof noteRaw !== 'string') return fail(400, 'Note must be text');
  const note = sanitizeUserText(noteRaw);
  if (note.length > LFG_MAX_NOTE) return fail(400, `Note must be ${LFG_MAX_NOTE} characters or fewer`);
  const durationHours = body?.duration_hours === undefined ? LFG_DEFAULT_DURATION_HOURS : parseDurationHours(body.duration_hours);
  if (durationHours === null) return fail(400, 'Choose 1, 3 or 6 hours');
  return { ok: true, input: { game, mode, slots, discord_handle: discord.value, note: note || null }, durationHours };
}

export type LfgChanges = Partial<LfgInput>;

/** Validates an author edit. Only the provided fields are checked and returned. */
export function validateLfgEdit(body: any): LfgResult<{ changes: LfgChanges }> {
  const changes: LfgChanges = {};
  if (body?.game !== undefined) {
    const game = clean(body.game);
    if (!game) return fail(400, 'Game cannot be empty');
    if (game.length > LFG_MAX_GAME) return fail(400, `Game must be ${LFG_MAX_GAME} characters or fewer`);
    changes.game = game;
  }
  if (body?.mode !== undefined) {
    const mode = clean(body.mode);
    if (mode.length < 2) return fail(400, 'Tell people the mode or activity (at least 2 characters)');
    if (mode.length > LFG_MAX_MODE) return fail(400, `Mode must be ${LFG_MAX_MODE} characters or fewer`);
    changes.mode = mode;
  }
  if (body?.slots !== undefined) {
    const slots = parseSlots(body.slots);
    if (slots === null) return fail(400, `Slots needed must be a whole number from ${LFG_MIN_SLOTS} to ${LFG_MAX_SLOTS}`);
    changes.slots = slots;
  }
  if (body?.discord_handle !== undefined) {
    const discord = validateDiscord(body.discord_handle);
    if (discord.ok === false) return discord;
    changes.discord_handle = discord.value;
  }
  if (body?.note !== undefined) {
    if (body.note !== null && typeof body.note !== 'string') return fail(400, 'Note must be text');
    const note = sanitizeUserText(body.note ?? '');
    if (note.length > LFG_MAX_NOTE) return fail(400, `Note must be ${LFG_MAX_NOTE} characters or fewer`);
    changes.note = note || null;
  }
  if (Object.keys(changes).length === 0) return fail(400, 'Nothing to update');
  return { ok: true, changes };
}

export function computeLfgExpiry(now: Date, durationHours: number): string {
  return toDbTimestamp(new Date(now.getTime() + durationHours * 60 * 60 * 1000));
}

export interface LfgPostRow {
  id: number;
  author_id: number;
  game: string;
  mode: string;
  slots: number;
  discord_handle: string | null;
  note: string | null;
  status: string;
  expires_at: string;
  created_at: string;
  edited_at?: string | null;
}

/** open + not past expires_at. Timestamps are UTC 'YYYY-MM-DD HH:MM:SS' strings, so they compare as text. */
export function isLfgActive(post: Pick<LfgPostRow, 'status' | 'expires_at'>, now: Date): boolean {
  return post.status === 'open' && String(post.expires_at) > toDbTimestamp(now);
}

export function isLfgFull(slots: number, joined: number): boolean {
  return Number(joined) >= Number(slots);
}

export function lfgExpiryIso(expiresAt: string): string {
  return `${String(expiresAt).replace(' ', 'T')}Z`;
}

export interface LfgViewer {
  id: number;
  role?: string | null;
  isStaff: boolean;
}

export interface LfgBoardPost {
  id: number;
  game: string;
  mode: string;
  slots: number;
  joined_count: number;
  is_full: boolean;
  /** Only signed-in viewers get the author's Discord handle. */
  discord_handle: string | null;
  note: string | null;
  author_id: number;
  author_name: string;
  author_avatar: string | null;
  created_at: string;
  edited_at: string | null;
  expires_at: string;
  members: { user_id: number; name: string }[];
  is_author: boolean;
  has_joined: boolean;
  can_remove: boolean;
}

export async function listActiveLfgPosts(db: IDatabase, viewer: LfgViewer | null, now: Date = new Date()): Promise<LfgBoardPost[]> {
  const rows = await db.query<any>(
    `SELECT p.id, p.author_id, p.game, p.mode, p.slots, p.discord_handle, p.note, p.status, p.expires_at, p.created_at, p.edited_at,
            ${userDisplayNameSql('u')} AS author_name, u.avatar_url AS author_avatar,
            (SELECT COUNT(*) FROM lfg_members m WHERE m.post_id = p.id) AS joined_count
     FROM lfg_posts p
     JOIN users u ON u.id = p.author_id
     WHERE p.status = 'open' AND p.expires_at > ?
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT ${LFG_BOARD_LIMIT}`,
    [toDbTimestamp(now)]
  );
  if (rows.length === 0) return [];

  const ids = rows.map((row) => Number(row.id));
  const memberRows = await db.query<any>(
    `SELECT m.post_id, m.user_id, ${userDisplayNameSql('u')} AS name
     FROM lfg_members m
     JOIN users u ON u.id = m.user_id
     WHERE m.post_id IN (${ids.map(() => '?').join(', ')})
     ORDER BY m.id ASC`,
    ids
  );
  const byPost = new Map<number, { user_id: number; name: string }[]>();
  for (const member of memberRows) {
    const list = byPost.get(Number(member.post_id)) || [];
    list.push({ user_id: Number(member.user_id), name: String(member.name) });
    byPost.set(Number(member.post_id), list);
  }

  return rows.map((row) => {
    const members = byPost.get(Number(row.id)) || [];
    const slots = Number(row.slots);
    const joined = Number(row.joined_count) || 0;
    return {
      id: Number(row.id),
      game: row.game,
      mode: row.mode,
      slots,
      joined_count: joined,
      is_full: isLfgFull(slots, joined),
      discord_handle: viewer ? row.discord_handle ?? null : null,
      note: row.note ?? null,
      author_id: Number(row.author_id),
      author_name: String(row.author_name),
      author_avatar: row.author_avatar ?? null,
      created_at: row.created_at,
      edited_at: row.edited_at ?? null,
      expires_at: row.expires_at,
      members,
      is_author: Boolean(viewer && viewer.id === Number(row.author_id)),
      has_joined: Boolean(viewer && members.some((m) => m.user_id === viewer.id)),
      can_remove: Boolean(viewer?.isStaff)
    };
  });
}

async function getPost(db: IDatabase, id: number): Promise<LfgPostRow | null> {
  return db.queryOne<LfgPostRow>('SELECT * FROM lfg_posts WHERE id = ?', [id]);
}

async function joinedCount(db: IDatabase, postId: number): Promise<number> {
  const row = await db.queryOne<any>('SELECT COUNT(*) AS count FROM lfg_members WHERE post_id = ?', [postId]);
  return Number(row?.count || 0);
}

export async function createLfgPost(
  db: IDatabase,
  authorId: number,
  input: LfgInput,
  durationHours: number,
  now: Date = new Date()
): Promise<LfgResult<{ id: number; expires_at: string }>> {
  const active = await db.queryOne<any>(
    "SELECT COUNT(*) AS count FROM lfg_posts WHERE author_id = ? AND status = 'open' AND expires_at > ?",
    [authorId, toDbTimestamp(now)]
  );
  if (Number(active?.count || 0) >= LFG_MAX_ACTIVE_PER_USER) {
    return fail(429, `You already have ${LFG_MAX_ACTIVE_PER_USER} active posts. Close one or wait for it to expire.`);
  }
  const recent = await db.queryOne<any>(
    'SELECT COUNT(*) AS count FROM lfg_posts WHERE author_id = ? AND created_at >= ?',
    [authorId, toDbTimestamp(new Date(now.getTime() - 60 * 60 * 1000))]
  );
  if (Number(recent?.count || 0) >= LFG_MAX_POSTS_PER_HOUR) {
    return fail(429, 'You are posting too fast. Please try again later.');
  }

  const expiresAt = computeLfgExpiry(now, durationHours);
  const result = await db.execute(
    'INSERT INTO lfg_posts (author_id, game, mode, slots, discord_handle, note, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [authorId, input.game, input.mode, input.slots, input.discord_handle, input.note, 'open', expiresAt, toDbTimestamp(now)]
  );
  const id = Number(result.lastInsertRowid || result.insertId);
  return { ok: true, id, expires_at: expiresAt };
}

/** Loads a post the caller wants to change and checks it is still active. */
async function loadActivePost(db: IDatabase, id: number, now: Date): Promise<LfgResult<{ post: LfgPostRow }>> {
  const post = await getPost(db, id);
  if (!post || post.status === 'removed') return fail(404, 'Post not found');
  if (post.status === 'closed') return fail(409, 'This post is closed');
  if (!isLfgActive(post, now)) return fail(410, 'This post has expired');
  return { ok: true, post };
}

export async function updateLfgPost(
  db: IDatabase,
  actor: { id: number },
  id: number,
  changes: LfgChanges,
  now: Date = new Date()
): Promise<LfgResult<{ post: LfgPostRow }>> {
  const loaded = await loadActivePost(db, id, now);
  if (loaded.ok === false) return loaded;
  const { post } = loaded;
  if (Number(post.author_id) !== Number(actor.id)) return fail(403, 'Only the author can edit this post');

  if (changes.slots !== undefined) {
    const joined = await joinedCount(db, id);
    if (changes.slots < joined) {
      return fail(400, `${joined} ${joined === 1 ? 'player has' : 'players have'} already joined, so slots cannot go below ${joined}`);
    }
  }

  const sets: string[] = [];
  const params: any[] = [];
  for (const key of ['game', 'mode', 'slots', 'discord_handle', 'note'] as const) {
    if (changes[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(changes[key]);
    }
  }
  sets.push('edited_at = ?');
  params.push(toDbTimestamp(now), id);
  await db.execute(`UPDATE lfg_posts SET ${sets.join(', ')} WHERE id = ?`, params);
  return { ok: true, post: (await getPost(db, id)) as LfgPostRow };
}

export async function closeLfgPost(db: IDatabase, actor: { id: number }, id: number, now: Date = new Date()): Promise<LfgResult> {
  const loaded = await loadActivePost(db, id, now);
  if (loaded.ok === false) return loaded;
  if (Number(loaded.post.author_id) !== Number(actor.id)) return fail(403, 'Only the author can close this post');
  await db.execute("UPDATE lfg_posts SET status = 'closed', edited_at = ? WHERE id = ?", [toDbTimestamp(now), id]);
  return { ok: true };
}

/** Staff removal. The caller records the audit-log entry from the returned details. */
export async function removeLfgPost(db: IDatabase, id: number): Promise<LfgResult<{ post: LfgPostRow }>> {
  const post = await getPost(db, id);
  if (!post || post.status === 'removed') return fail(404, 'Post not found');
  await db.execute("UPDATE lfg_posts SET status = 'removed' WHERE id = ?", [id]);
  return { ok: true, post };
}

export async function joinLfgPost(
  db: IDatabase,
  actor: { id: number },
  id: number,
  now: Date = new Date()
): Promise<LfgResult<{ joined_count: number; slots: number; is_full: boolean }>> {
  const loaded = await loadActivePost(db, id, now);
  if (loaded.ok === false) return loaded;
  const { post } = loaded;
  if (Number(post.author_id) === Number(actor.id)) return fail(400, 'You started this squad, so you are already in it');

  const existing = await db.queryOne<any>('SELECT id FROM lfg_members WHERE post_id = ? AND user_id = ?', [id, actor.id]);
  if (existing) return fail(409, 'You already joined this squad');

  // Conditional insert: only succeeds while there is still a free slot, so two people joining at once cannot overfill it.
  try {
    await db.execute(
      `INSERT INTO lfg_members (post_id, user_id, created_at)
       SELECT ?, ?, ? FROM lfg_posts
       WHERE id = ? AND status = 'open' AND expires_at > ?
         AND (SELECT COUNT(*) FROM lfg_members WHERE post_id = ?) < slots`,
      [id, actor.id, toDbTimestamp(now), id, toDbTimestamp(now), id]
    );
  } catch {
    return fail(409, 'You already joined this squad');
  }

  const joined = await joinedCount(db, id);
  const mine = await db.queryOne<any>('SELECT id FROM lfg_members WHERE post_id = ? AND user_id = ?', [id, actor.id]);
  if (!mine) return fail(409, 'This squad is full');
  const slots = Number(post.slots);
  return { ok: true, joined_count: joined, slots, is_full: isLfgFull(slots, joined) };
}

export async function leaveLfgPost(
  db: IDatabase,
  actor: { id: number },
  id: number,
  now: Date = new Date()
): Promise<LfgResult<{ joined_count: number; slots: number; is_full: boolean }>> {
  const loaded = await loadActivePost(db, id, now);
  if (loaded.ok === false) return loaded;
  const existing = await db.queryOne<any>('SELECT id FROM lfg_members WHERE post_id = ? AND user_id = ?', [id, actor.id]);
  if (!existing) return fail(409, 'You have not joined this squad');
  await db.execute('DELETE FROM lfg_members WHERE post_id = ? AND user_id = ?', [id, actor.id]);
  const joined = await joinedCount(db, id);
  const slots = Number(loaded.post.slots);
  return { ok: true, joined_count: joined, slots, is_full: isLfgFull(slots, joined) };
}
