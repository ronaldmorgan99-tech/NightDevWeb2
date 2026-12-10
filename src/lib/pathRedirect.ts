// The app uses hash routing (/#/lfg). A link shared without the "#" (for example /lfg from a
// Discord bot) would load the SPA at the home route. This maps such a path onto its hash route.

/** First path segments that are real app routes (see src/App.tsx). Never includes "api". */
export const KNOWN_ROUTE_SEGMENTS = [
  'forums', 'threads', 'members', 'profile', 'store', 'support', 'contact', 'help', 'rules', 'privacy',
  'terms', 'settings', 'messages', 'discord', 'lfg', 'feedback', 'bugs', 'commands', 'tickets', 'site',
  'servers', 'news', 'login', 'register', 'studio', 'admin'
] as const;

const KNOWN = new Set<string>(KNOWN_ROUTE_SEGMENTS);

/**
 * Returns the URL to replace the current one with (path + query moved behind "#"), or null when no
 * redirect applies: there is already a hash route, or the path is not a known route.
 */
export function hashRedirectTarget(pathname: string, search = '', hash = ''): string | null {
  if (hash && hash !== '#') return null;
  const trimmed = pathname.replace(/\/+$/, '');
  const first = trimmed.split('/')[1];
  if (!first || !KNOWN.has(first.toLowerCase())) return null;
  return `/#${trimmed}${search}`;
}

/** Rewrites location in place (no reload) so HashRouter sees the right route. */
export function redirectPathToHashRoute(win: Pick<Window, 'location' | 'history'> = window): boolean {
  const target = hashRedirectTarget(win.location.pathname, win.location.search, win.location.hash);
  if (!target) return false;
  win.history.replaceState(null, '', target);
  return true;
}
