// Who may use the member-facing community tools (LFG board, feedback, bug reports) and who is staff.
// Roles are always re-read from the database (see loadForumActor); this does not touch login,
// sessions or how roles are granted. Type-only imports plus .js runtime imports (Vercel Node ESM).
import { isStaffRole, type ForumActor, type PermissionResult } from './forumPermissions.js';

export const SUSPENDED_MESSAGE = 'Suspended accounts cannot use this feature';

/** Anyone signed in whose account is not suspended. */
export function canParticipate(actor: ForumActor | null | undefined): PermissionResult {
  if (!actor) return { allowed: false, status: 401, error: 'Sign in required' };
  if (actor.role === 'suspended') return { allowed: false, status: 403, error: SUSPENDED_MESSAGE };
  return { allowed: true };
}

/** Admins and moderators. */
export function canModerateCommunity(actor: ForumActor | null | undefined): PermissionResult {
  if (!actor) return { allowed: false, status: 401, error: 'Sign in required' };
  if (!isStaffRole(actor.role)) return { allowed: false, status: 403, error: 'Staff access required' };
  return { allowed: true };
}
