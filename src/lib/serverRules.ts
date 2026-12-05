// Rules page content. The list lives in the `site_settings` table (key `server_rules`, a JSON array of
// strings) so staff can edit it from the admin panel. DEFAULT_SERVER_RULES seeds the table and is the
// fallback whenever the stored value is missing or unreadable, so /rules always renders something.

import type { IDatabase } from './db';
import { getSiteSetting } from './siteSettings.js';
import { sanitizeUserText } from './sanitize.js';

export const SERVER_RULES_KEY = 'server_rules';
export const MAX_SERVER_RULES = 40;
export const MAX_RULE_LENGTH = 500;

// Mirrors the rules posted in the Discord #rules channel.
export const DEFAULT_SERVER_RULES: string[] = [
  'Be respectful. No harassment, hate speech, slurs or personal attacks.',
  'No spam or self-promo. That includes unsolicited DMs and invite links.',
  'Keep it SFW. No NSFW, gore or illegal content.',
  'Use the right channel. Chat in #general, clips in #clips, teams in #lfg, ideas via /feedback, bugs via /bug.',
  "Play fair. No cheating, exploit sharing, piracy, or posting anyone's private info.",
  'Keep voice friendly. No mic spam, soundboard abuse or ear-rape.',
  'Listen to staff. Disagree? Message a mod calmly instead of arguing in chat.',
  "Follow Discord's Terms of Service and Community Guidelines."
];

/** Parses the stored JSON. Returns null when it is not a non-empty array of strings. */
export function parseStoredRules(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const rules = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim());
    return rules.length > 0 ? rules : null;
  } catch {
    return null;
  }
}

export type RulesValidation = { ok: true; rules: string[] } | { ok: false; error: string };

/** Validates and sanitizes an edit from the admin panel. Blank lines are dropped. */
export function validateRulesInput(input: unknown): RulesValidation {
  if (!Array.isArray(input)) return { ok: false, error: 'rules must be an array of strings' };
  const rules: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') return { ok: false, error: 'every rule must be text' };
    const clean = sanitizeUserText(item).replace(/\s*\n\s*/g, ' ');
    if (!clean) continue;
    if (clean.length > MAX_RULE_LENGTH) return { ok: false, error: `each rule must be ${MAX_RULE_LENGTH} characters or fewer` };
    rules.push(clean);
  }
  if (rules.length === 0) return { ok: false, error: 'at least one rule is required' };
  if (rules.length > MAX_SERVER_RULES) return { ok: false, error: `no more than ${MAX_SERVER_RULES} rules` };
  return { ok: true, rules };
}

/** Stored rules, or the defaults. Never throws. */
export async function getServerRules(db: IDatabase | undefined): Promise<string[]> {
  const stored = parseStoredRules(await getSiteSetting(db, SERVER_RULES_KEY));
  return stored ?? [...DEFAULT_SERVER_RULES];
}
