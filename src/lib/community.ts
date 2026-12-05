// Static content for the community "bot companion" pages (/lfg, /feedback, /bugs,
// /commands, /tickets) and the Discord server rules mirrored on /rules.
// Frontend-only: no network calls, no live stats.
import { FALLBACK_INVITE } from './discordWidget.ts';

export const DISCORD_INVITE = FALLBACK_INVITE;

export type BotCommandStatus = 'live' | 'coming-soon';

export interface BotCommand {
  command: string;
  description: string;
  status: BotCommandStatus;
  /** Where the command is used or where its result appears. */
  where: string;
}

// Mirrors the rules posted in the Discord #rules channel.
// TODO(Ronald): confirm this wording is final; update here and in the Discord #rules embed together.
export const SERVER_RULES: string[] = [
  'Be respectful. No harassment, hate speech, slurs or personal attacks.',
  'No spam or self-promo. That includes unsolicited DMs and invite links.',
  'Keep it SFW. No NSFW, gore or illegal content.',
  'Use the right channel. Chat in #general, clips in #clips, teams in #lfg, ideas via /feedback, bugs via /bug.',
  "Play fair. No cheating, exploit sharing, piracy, or posting anyone's private info.",
  'Keep voice friendly. No mic spam, soundboard abuse or ear-rape.',
  'Listen to staff. Disagree? Message a mod calmly instead of arguing in chat.',
  "Follow Discord's Terms of Service and Community Guidelines."
];

// "live" = already registered in the bot repo today; "coming-soon" = planned, not available yet.
export const BOT_COMMANDS: BotCommand[] = [
  { command: '/feedback', description: 'Post a suggestion for the site, bot or server as a clean embed.', status: 'live', where: '#feedback' },
  { command: '/bug', description: 'Report something broken with a title and steps to reproduce.', status: 'live', where: '#bug-reports' },
  { command: '/site', description: 'Get a link to the NightRespawn website.', status: 'coming-soon', where: 'Any channel' },
  { command: '/lfg', description: 'Post a looking-for-group card with a "Join squad" button.', status: 'coming-soon', where: '#lfg' },
  { command: 'Vote buttons', description: 'Upvote and downvote suggestions posted in #feedback.', status: 'coming-soon', where: '#feedback' },
  { command: 'Status buttons', description: 'Mark bug reports as open, investigating or fixed.', status: 'coming-soon', where: '#bug-reports' },
  { command: 'Tickets', description: 'Open a private support ticket from Discord.', status: 'coming-soon', where: 'Discord' },
  { command: 'XP levels', description: 'Earn XP and levels by taking part in the server.', status: 'coming-soon', where: 'Discord' }
];

// Stable hash-route deep links. Prefix with `${SITE_URL}/#` when sharing.
export const SITE_URL = 'https://night-dev-web2.vercel.app';
export const DEEP_LINKS = {
  home: '/',
  site: '/site',
  rules: '/rules',
  discord: '/discord',
  lfg: '/lfg',
  feedback: '/feedback',
  bugs: '/bugs',
  commands: '/commands',
  tickets: '/tickets',
  support: '/support'
} as const;

export function deepLink(path: string): string {
  return path === '/' ? `${SITE_URL}/` : `${SITE_URL}/#${path}`;
}
