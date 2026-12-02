export const DEFAULT_GUILD_ID = '1577060565275123734';
export const FALLBACK_INVITE = 'https://discord.gg/5q5Uem3Nuz';

export function widgetJsonUrl(guildId: string): string {
  return `https://discord.com/api/guilds/${guildId}/widget.json`;
}

export function resolveInvite(_instantInvite?: string | null, fallback = FALLBACK_INVITE): string {
  // Discord widget instant_invite URLs expire and rotate. Always use the
  // permanent NightRespawn invite instead of the widget.json field.
  return fallback || FALLBACK_INVITE;
}

export function memberInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed[0].toUpperCase() : '?';
}

export function isBotName(name: string): boolean {
  return /\bbot\b/i.test(name);
}

export function sortChannels<T extends { position?: number }>(channels: T[]): T[] {
  return [...channels].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}
