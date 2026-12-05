// Member feedback and bug reports (/feedback, /bugs) plus the staff queue.
// One table, member_submissions, with kind = 'feedback' | 'bug'. Support tickets stay as they are:
// they are private conversations with open/pending/closed states, while these are one-way reports
// with the new / reviewing / planned / fixed / closed workflow.
// Shared by server.ts and api/[...path].ts through communityRoutes.ts.

import type { IDatabase } from './db';
import { sanitizeUserText } from './sanitize.js';
import { toDbTimestamp } from './adminTrends.js';
import { userDisplayNameSql } from './userDisplay.js';

export const SUBMISSION_KINDS = ['feedback', 'bug'] as const;
export type SubmissionKind = typeof SUBMISSION_KINDS[number];

export const SUBMISSION_STATUSES = ['new', 'reviewing', 'planned', 'fixed', 'closed'] as const;
export type SubmissionStatus = typeof SUBMISSION_STATUSES[number];

export const FEEDBACK_CATEGORIES = ['site', 'servers', 'discord', 'store', 'other'] as const;
export type FeedbackCategory = typeof FEEDBACK_CATEGORIES[number];
export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  site: 'Website',
  servers: 'Game servers',
  discord: 'Discord / bot',
  store: 'Store',
  other: 'Something else'
};

export const MAX_FEEDBACK_MESSAGE = 2000;
export const MIN_FEEDBACK_MESSAGE = 10;
export const MAX_BUG_TITLE = 120;
export const MIN_BUG_TITLE = 4;
export const MAX_BUG_FIELD = 2000;
export const MIN_BUG_FIELD = 5;
export const MAX_PAGE_URL = 500;
export const MAX_STAFF_NOTE = 1000;
/** Durable per-user caps (rows created in the last hour / day, across feedback and bugs). */
export const SUBMISSIONS_PER_HOUR = 5;
export const SUBMISSIONS_PER_DAY = 20;
export const QUEUE_LIMIT = 200;

export type SubmissionFail = { ok: false; status: number; error: string };
export type SubmissionResult<T = {}> = ({ ok: true } & T) | SubmissionFail;
const fail = (status: number, error: string): SubmissionFail => ({ ok: false, status, error });

export const isSubmissionKind = (value: unknown): value is SubmissionKind =>
  typeof value === 'string' && (SUBMISSION_KINDS as readonly string[]).includes(value);
export const isSubmissionStatus = (value: unknown): value is SubmissionStatus =>
  typeof value === 'string' && (SUBMISSION_STATUSES as readonly string[]).includes(value);

export interface SubmissionInput {
  kind: SubmissionKind;
  category: string | null;
  title: string;
  message: string | null;
  steps: string | null;
  expected: string | null;
  actual: string | null;
  page_url: string | null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? sanitizeUserText(value) : '';
}

function checkLength(label: string, value: string, min: number, max: number): SubmissionFail | null {
  if (value.length < min) return fail(400, `${label} must be at least ${min} characters`);
  if (value.length > max) return fail(400, `${label} must be ${max} characters or fewer`);
  return null;
}

/** Only http(s) links are accepted. Anything else (javascript:, data:, relative text) is rejected. */
export function validatePageUrl(value: unknown): SubmissionResult<{ value: string | null }> {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return fail(400, 'Page URL must be text');
  const raw = sanitizeUserText(value);
  if (!raw) return { ok: true, value: null };
  if (raw.length > MAX_PAGE_URL) return fail(400, `Page URL must be ${MAX_PAGE_URL} characters or fewer`);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return fail(400, 'Page URL must be a full link starting with http:// or https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fail(400, 'Page URL must start with http:// or https://');
  }
  return { ok: true, value: parsed.toString() };
}

export function validateFeedbackInput(body: any): SubmissionResult<{ input: SubmissionInput }> {
  const category = typeof body?.category === 'string' ? body.category : '';
  if (!(FEEDBACK_CATEGORIES as readonly string[]).includes(category)) return fail(400, 'Choose a feedback category');
  const message = text(body?.message);
  const problem = checkLength('Message', message, MIN_FEEDBACK_MESSAGE, MAX_FEEDBACK_MESSAGE);
  if (problem) return problem;
  const title = message.replace(/\s+/g, ' ').slice(0, 80);
  return {
    ok: true,
    input: { kind: 'feedback', category, title, message, steps: null, expected: null, actual: null, page_url: null }
  };
}

export function validateBugInput(body: any): SubmissionResult<{ input: SubmissionInput }> {
  const title = text(body?.title).replace(/\s+/g, ' ');
  let problem = checkLength('Title', title, MIN_BUG_TITLE, MAX_BUG_TITLE);
  if (problem) return problem;
  const steps = text(body?.steps);
  problem = checkLength('Steps to reproduce', steps, MIN_BUG_FIELD, MAX_BUG_FIELD);
  if (problem) return problem;
  const expected = text(body?.expected);
  problem = checkLength('Expected result', expected, MIN_BUG_FIELD, MAX_BUG_FIELD);
  if (problem) return problem;
  const actual = text(body?.actual);
  problem = checkLength('Actual result', actual, MIN_BUG_FIELD, MAX_BUG_FIELD);
  if (problem) return problem;
  const url = validatePageUrl(body?.page_url);
  if (url.ok === false) return url;
  return {
    ok: true,
    input: { kind: 'bug', category: null, title, message: null, steps, expected, actual, page_url: url.value }
  };
}

export interface SubmissionRow {
  id: number;
  user_id: number;
  kind: SubmissionKind;
  category: string | null;
  title: string;
  message: string | null;
  steps: string | null;
  expected: string | null;
  actual: string | null;
  page_url: string | null;
  status: SubmissionStatus;
  staff_note: string | null;
  reviewed_by: number | null;
  created_at: string;
  updated_at: string | null;
}

export async function createSubmission(
  db: IDatabase,
  userId: number,
  input: SubmissionInput,
  now: Date = new Date()
): Promise<SubmissionResult<{ id: number }>> {
  const hour = await db.queryOne<any>(
    'SELECT COUNT(*) AS count FROM member_submissions WHERE user_id = ? AND created_at >= ?',
    [userId, toDbTimestamp(new Date(now.getTime() - 60 * 60 * 1000))]
  );
  if (Number(hour?.count || 0) >= SUBMISSIONS_PER_HOUR) {
    return fail(429, `You can send ${SUBMISSIONS_PER_HOUR} reports per hour. Please try again later.`);
  }
  const day = await db.queryOne<any>(
    'SELECT COUNT(*) AS count FROM member_submissions WHERE user_id = ? AND created_at >= ?',
    [userId, toDbTimestamp(new Date(now.getTime() - 24 * 60 * 60 * 1000))]
  );
  if (Number(day?.count || 0) >= SUBMISSIONS_PER_DAY) {
    return fail(429, `You can send ${SUBMISSIONS_PER_DAY} reports per day. Please try again tomorrow.`);
  }

  const stamp = toDbTimestamp(now);
  const result = await db.execute(
    `INSERT INTO member_submissions
       (user_id, kind, category, title, message, steps, expected, actual, page_url, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
    [userId, input.kind, input.category, input.title, input.message, input.steps, input.expected, input.actual, input.page_url, stamp, stamp]
  );
  return { ok: true, id: Number(result.lastInsertRowid || result.insertId) };
}

/** What a member sees about their own submission. The staff note and reviewer are internal and never included. */
export function toMemberSubmission(row: SubmissionRow) {
  return {
    id: Number(row.id),
    kind: row.kind,
    category: row.category,
    title: row.title,
    message: row.message,
    steps: row.steps,
    expected: row.expected,
    actual: row.actual,
    page_url: row.page_url,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

export async function listMySubmissions(db: IDatabase, userId: number, kind?: SubmissionKind) {
  const rows = await db.query<SubmissionRow>(
    `SELECT * FROM member_submissions WHERE user_id = ? ${kind ? 'AND kind = ?' : ''} ORDER BY created_at DESC, id DESC LIMIT 100`,
    kind ? [userId, kind] : [userId]
  );
  return rows.map(toMemberSubmission);
}

export async function listSubmissionsForStaff(db: IDatabase, filters: { kind?: SubmissionKind; status?: SubmissionStatus }) {
  const where: string[] = [];
  const params: any[] = [];
  if (filters.kind) { where.push('s.kind = ?'); params.push(filters.kind); }
  if (filters.status) { where.push('s.status = ?'); params.push(filters.status); }
  const items = await db.query<any>(
    `SELECT s.*, ${userDisplayNameSql('u')} AS author_name, ${userDisplayNameSql('r')} AS reviewer_name
     FROM member_submissions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN users r ON r.id = s.reviewed_by
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY CASE s.status WHEN 'new' THEN 0 WHEN 'reviewing' THEN 1 WHEN 'planned' THEN 2 ELSE 3 END, s.created_at DESC, s.id DESC
     LIMIT ${QUEUE_LIMIT}`,
    params
  );
  // Counts ignore the status filter so the filter tabs can show how many are in each state.
  const countRows = await db.query<any>(
    `SELECT status, COUNT(*) AS count FROM member_submissions ${filters.kind ? 'WHERE kind = ?' : ''} GROUP BY status`,
    filters.kind ? [filters.kind] : []
  );
  const counts: Record<string, number> = { new: 0, reviewing: 0, planned: 0, fixed: 0, closed: 0 };
  for (const row of countRows) counts[String(row.status)] = Number(row.count) || 0;
  return { items, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

export function validateStaffUpdate(body: any): SubmissionResult<{ status?: SubmissionStatus; staff_note?: string | null }> {
  const out: { status?: SubmissionStatus; staff_note?: string | null } = {};
  if (body?.status !== undefined) {
    if (!isSubmissionStatus(body.status)) return fail(400, 'Status must be new, reviewing, planned, fixed or closed');
    out.status = body.status;
  }
  if (body?.staff_note !== undefined) {
    if (body.staff_note !== null && typeof body.staff_note !== 'string') return fail(400, 'Staff note must be text');
    const note = sanitizeUserText(body.staff_note ?? '');
    if (note.length > MAX_STAFF_NOTE) return fail(400, `Staff note must be ${MAX_STAFF_NOTE} characters or fewer`);
    out.staff_note = note || null;
  }
  if (out.status === undefined && out.staff_note === undefined) return fail(400, 'Nothing to update');
  return { ok: true, ...out };
}

export interface SubmissionUpdateOutcome {
  submission: SubmissionRow;
  previousStatus: SubmissionStatus;
  statusChanged: boolean;
  noteChanged: boolean;
}

export async function updateSubmission(
  db: IDatabase,
  staffId: number,
  id: number,
  changes: { status?: SubmissionStatus; staff_note?: string | null },
  now: Date = new Date()
): Promise<SubmissionResult<SubmissionUpdateOutcome>> {
  const before = await db.queryOne<SubmissionRow>('SELECT * FROM member_submissions WHERE id = ?', [id]);
  if (!before) return fail(404, 'Submission not found');

  const statusChanged = changes.status !== undefined && changes.status !== before.status;
  const noteChanged = changes.staff_note !== undefined && (changes.staff_note ?? null) !== (before.staff_note ?? null);
  if (statusChanged || noteChanged) {
    await db.execute(
      'UPDATE member_submissions SET status = ?, staff_note = ?, reviewed_by = ?, updated_at = ? WHERE id = ?',
      [
        changes.status ?? before.status,
        changes.staff_note !== undefined ? changes.staff_note : before.staff_note,
        staffId,
        toDbTimestamp(now),
        id
      ]
    );
  }
  const submission = (await db.queryOne<SubmissionRow>('SELECT * FROM member_submissions WHERE id = ?', [id])) as SubmissionRow;
  return { ok: true, submission, previousStatus: before.status, statusChanged, noteChanged };
}
