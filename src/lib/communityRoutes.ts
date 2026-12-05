// Routes for the LFG board, member feedback / bug reports and the staff submission queue.
// Registered by BOTH server.ts and api/[...path].ts so the two backends cannot drift apart.
// Auth stays with each backend: they pass in how to read the signed-in token. Roles are re-read
// from the database on every request (loadForumActor), nothing here changes login, sessions or role granting.
// Runtime relative imports use .js (Vercel Node ESM); express is imported as a type only.

import type { Express, Request, Response } from 'express';
import type { IDatabase } from './db';
import { loadForumActor, isStaffRole, deniedResponse, type ForumActor } from './forumPermissions.js';
import { canParticipate, canModerateCommunity } from './communityAccess.js';
import { createRateLimiter } from './rateLimit.js';
import { sanitizeUserText } from './sanitize.js';
import {
  LFG_DEFAULT_GAME,
  LFG_DURATION_HOURS,
  LFG_MAX_SLOTS,
  closeLfgPost,
  createLfgPost,
  joinLfgPost,
  leaveLfgPost,
  listActiveLfgPosts,
  removeLfgPost,
  updateLfgPost,
  validateLfgCreate,
  validateLfgEdit,
  type LfgViewer
} from './lfg.js';
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABELS,
  SUBMISSION_STATUSES,
  createSubmission,
  isSubmissionKind,
  isSubmissionStatus,
  listMySubmissions,
  listSubmissionsForStaff,
  updateSubmission,
  validateBugInput,
  validateFeedbackInput,
  validateStaffUpdate
} from './submissions.js';

export interface CommunityRouteDeps {
  db: IDatabase;
  /** Decoded auth token payload for the request, or null when signed out. */
  getTokenPayload: (req: Request) => { id?: unknown } | null | undefined;
  /** Route prefixes to register under, e.g. ['/api'] (Express) or ['/api', ''] (Vercel rewrites). */
  prefixes?: string[];
  now?: () => Date;
}

const parseId = (raw: unknown): number | null => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function registerCommunityRoutes(app: Express, deps: CommunityRouteDeps) {
  const { db, getTokenPayload } = deps;
  const prefixes = deps.prefixes ?? ['/api'];
  const now = () => (deps.now ? deps.now() : new Date());
  const paths = (path: string) => prefixes.map((prefix) => `${prefix}${path}`);

  // Burst limits per signed-in user (in memory). The durable hourly/daily caps live in the database.
  const lfgWriteLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });
  const lfgJoinLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });
  const submissionLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });
  const staffWriteLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

  const tooMany = (res: Response, retryAfterSeconds: number) => {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  };

  const loadActor = async (req: Request): Promise<ForumActor | null> => loadForumActor(db, getTokenPayload(req));

  /** Signed-in, not suspended. Sends the 401/403 itself and returns null when denied. */
  const requireParticipant = async (req: Request, res: Response): Promise<ForumActor | null> => {
    const actor = await loadActor(req);
    const permission = canParticipate(actor);
    if (!permission.allowed) {
      const denied = deniedResponse(permission);
      res.status(denied.status).json(denied.body);
      return null;
    }
    return actor;
  };

  const requireStaff = async (req: Request, res: Response): Promise<ForumActor | null> => {
    const actor = await loadActor(req);
    const permission = canModerateCommunity(actor);
    if (!permission.allowed) {
      const denied = deniedResponse(permission);
      res.status(denied.status).json(denied.body);
      return null;
    }
    return actor;
  };

  const audit = (moderatorId: number, action: string, targetType: string, targetId: number, reason: string) =>
    db.execute(
      'INSERT INTO moderation_actions (moderator_id, action_type, target_type, target_id, reason) VALUES (?, ?, ?, ?, ?)',
      [moderatorId, action, targetType, targetId, reason]
    );

  const fail = (res: Response, err: any, fallback: string) => res.status(500).json({ error: err?.message || fallback });

  // ---------------------------------------------------------------- LFG board

  app.get(paths('/lfg'), async (req: Request, res: Response) => {
    try {
      const actor = await loadActor(req);
      const viewer: LfgViewer | null = actor ? { id: actor.id, role: actor.role, isStaff: isStaffRole(actor.role) } : null;
      const posts = await listActiveLfgPosts(db, viewer, now());
      res.json({
        posts,
        viewer: {
          signed_in: Boolean(actor),
          can_post: canParticipate(actor).allowed,
          is_staff: Boolean(viewer?.isStaff)
        },
        options: { durations: [...LFG_DURATION_HOURS], max_slots: LFG_MAX_SLOTS, default_game: LFG_DEFAULT_GAME }
      });
    } catch (err: any) {
      fail(res, err, 'Failed to load the LFG board');
    }
  });

  app.post(paths('/lfg'), async (req: Request, res: Response) => {
    try {
      const actor = await requireParticipant(req, res);
      if (!actor) return;
      const limit = lfgWriteLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);
      const parsed = validateLfgCreate(req.body);
      if (parsed.ok === false) return res.status(parsed.status).json({ error: parsed.error });
      const created = await createLfgPost(db, actor.id, parsed.input, parsed.durationHours, now());
      if (created.ok === false) return res.status(created.status).json({ error: created.error });
      res.status(201).json({ success: true, id: created.id, expires_at: created.expires_at });
    } catch (err: any) {
      fail(res, err, 'Failed to create the post');
    }
  });

  // Author edit, or close with { status: 'closed' }.
  app.patch(paths('/lfg/:id'), async (req: Request, res: Response) => {
    try {
      const actor = await requireParticipant(req, res);
      if (!actor) return;
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid post id' });
      const limit = lfgWriteLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);

      if (req.body?.status !== undefined) {
        if (req.body.status !== 'closed') return res.status(400).json({ error: 'Posts can only be closed' });
        const closed = await closeLfgPost(db, actor, id, now());
        if (closed.ok === false) return res.status(closed.status).json({ error: closed.error });
        return res.json({ success: true, status: 'closed' });
      }

      const parsed = validateLfgEdit(req.body);
      if (parsed.ok === false) return res.status(parsed.status).json({ error: parsed.error });
      const updated = await updateLfgPost(db, actor, id, parsed.changes, now());
      if (updated.ok === false) return res.status(updated.status).json({ error: updated.error });
      res.json({ success: true });
    } catch (err: any) {
      fail(res, err, 'Failed to update the post');
    }
  });

  app.post(paths('/lfg/:id/join'), async (req: Request, res: Response) => {
    try {
      const actor = await requireParticipant(req, res);
      if (!actor) return;
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid post id' });
      const limit = lfgJoinLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);
      const joined = await joinLfgPost(db, actor, id, now());
      if (joined.ok === false) return res.status(joined.status).json({ error: joined.error });
      res.json({ success: true, joined_count: joined.joined_count, slots: joined.slots, is_full: joined.is_full });
    } catch (err: any) {
      fail(res, err, 'Failed to join the squad');
    }
  });

  app.post(paths('/lfg/:id/leave'), async (req: Request, res: Response) => {
    try {
      const actor = await requireParticipant(req, res);
      if (!actor) return;
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid post id' });
      const limit = lfgJoinLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);
      const left = await leaveLfgPost(db, actor, id, now());
      if (left.ok === false) return res.status(left.status).json({ error: left.error });
      res.json({ success: true, joined_count: left.joined_count, slots: left.slots, is_full: left.is_full });
    } catch (err: any) {
      fail(res, err, 'Failed to leave the squad');
    }
  });

  // Staff removal, with an audit-log entry.
  app.delete(paths('/lfg/:id'), async (req: Request, res: Response) => {
    try {
      const actor = await requireStaff(req, res);
      if (!actor) return;
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid post id' });
      const limit = staffWriteLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);
      const removed = await removeLfgPost(db, id);
      if (removed.ok === false) return res.status(removed.status).json({ error: removed.error });
      const reasonRaw = typeof req.body?.reason === 'string' ? sanitizeUserText(req.body.reason).slice(0, 200) : '';
      const summary = `LFG post removed: ${removed.post.game} - ${removed.post.mode}`;
      await audit(actor.id, 'remove_lfg_post', 'lfg_post', id, reasonRaw ? `${summary}. Reason: ${reasonRaw}` : summary);
      res.json({ success: true });
    } catch (err: any) {
      fail(res, err, 'Failed to remove the post');
    }
  });

  // ------------------------------------------------------- feedback and bugs

  const submit = (kind: 'feedback' | 'bug') => async (req: Request, res: Response) => {
    try {
      const actor = await requireParticipant(req, res);
      if (!actor) return;
      const limit = submissionLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);
      const parsed = kind === 'feedback' ? validateFeedbackInput(req.body) : validateBugInput(req.body);
      if (parsed.ok === false) return res.status(parsed.status).json({ error: parsed.error });
      const created = await createSubmission(db, actor.id, parsed.input, now());
      if (created.ok === false) return res.status(created.status).json({ error: created.error });
      res.status(201).json({ success: true, id: created.id, status: 'new' });
    } catch (err: any) {
      fail(res, err, 'Failed to send your report');
    }
  };
  app.post(paths('/feedback'), submit('feedback'));
  app.post(paths('/bugs'), submit('bug'));

  app.get(paths('/feedback/options'), (_req: Request, res: Response) => {
    res.json({
      categories: FEEDBACK_CATEGORIES.map((value) => ({ value, label: FEEDBACK_CATEGORY_LABELS[value] }))
    });
  });

  app.get(paths('/submissions/mine'), async (req: Request, res: Response) => {
    try {
      const actor = await requireParticipant(req, res);
      if (!actor) return;
      const kind = req.query.kind;
      if (kind !== undefined && !isSubmissionKind(kind)) return res.status(400).json({ error: 'Unknown kind' });
      res.json({ items: await listMySubmissions(db, actor.id, kind as any) });
    } catch (err: any) {
      fail(res, err, 'Failed to load your submissions');
    }
  });

  // ------------------------------------------------------------- staff queue

  app.get(paths('/admin/submissions'), async (req: Request, res: Response) => {
    try {
      const actor = await requireStaff(req, res);
      if (!actor) return;
      const { kind, status } = req.query;
      if (kind !== undefined && kind !== '' && !isSubmissionKind(kind)) return res.status(400).json({ error: 'Unknown kind' });
      if (status !== undefined && status !== '' && !isSubmissionStatus(status)) return res.status(400).json({ error: 'Unknown status' });
      const result = await listSubmissionsForStaff(db, {
        kind: kind ? (kind as any) : undefined,
        status: status ? (status as any) : undefined
      });
      res.json({ ...result, statuses: [...SUBMISSION_STATUSES] });
    } catch (err: any) {
      fail(res, err, 'Failed to load submissions');
    }
  });

  app.patch(paths('/admin/submissions/:id'), async (req: Request, res: Response) => {
    try {
      const actor = await requireStaff(req, res);
      if (!actor) return;
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid submission id' });
      const limit = staffWriteLimiter.check(`u:${actor.id}`);
      if (!limit.ok) return tooMany(res, limit.retryAfterSeconds);
      const parsed = validateStaffUpdate(req.body);
      if (parsed.ok === false) return res.status(parsed.status).json({ error: parsed.error });
      const outcome = await updateSubmission(db, actor.id, id, { status: parsed.status, staff_note: parsed.staff_note }, now());
      if (outcome.ok === false) return res.status(outcome.status).json({ error: outcome.error });
      const label = outcome.submission.kind === 'bug' ? 'Bug report' : 'Feedback';
      if (outcome.statusChanged) {
        await audit(actor.id, 'submission_status', 'submission', id, `${label} #${id}: ${outcome.previousStatus} -> ${outcome.submission.status}`);
      }
      if (outcome.noteChanged) {
        await audit(actor.id, 'submission_note', 'submission', id, `${label} #${id}: staff note ${outcome.submission.staff_note ? 'updated' : 'cleared'}`);
      }
      res.json({ success: true, status: outcome.submission.status, staff_note: outcome.submission.staff_note });
    } catch (err: any) {
      fail(res, err, 'Failed to update the submission');
    }
  });
}
