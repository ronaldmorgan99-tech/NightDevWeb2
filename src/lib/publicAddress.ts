// Helpers for deciding whether an address is safe to show or query publicly.
// Private (RFC1918), loopback, link-local, CGNAT and other non-routable addresses must never be
// rendered on public pages, and must never be used as a status-query target from the site.

export type HostPort = { host: string; port: number };

const parseIPv4 = (value: string): number[] | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p >= 0 && p <= 255) ? parts : null;
};

/** True for loopback, RFC1918, link-local, CGNAT, multicast/reserved IPv4, and local/private IPv6 and names. */
export function isPrivateHost(rawHost: string): boolean {
  let host = String(rawHost || '').trim().toLowerCase();
  if (!host) return true;
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);

  const v4 = parseIPv4(host);
  if (v4) {
    const [a, b] = v4;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }

  if (host.includes(':')) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return isPrivateHost(mapped[1]);
    return (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb')
    );
  }

  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.');
}

/** Parses "host:port". Returns null when malformed. Does not judge whether the host is public. */
export function parseHostPort(value: string | undefined | null): HostPort | null {
  const text = String(value || '').trim();
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+):(\d{1,5})$/i.exec(text);
  if (!m) return null;
  const port = Number(m[2]);
  if (port < 1 || port > 65535) return null;
  return { host: m[1], port };
}

/** Parses "host:port" and returns it only when the host is publicly routable. */
export function parsePublicEndpoint(value: string | undefined | null): HostPort | null {
  const parsed = parseHostPort(value);
  return parsed && !isPrivateHost(parsed.host) ? parsed : null;
}

/**
 * Returns a copy of a server row that is safe to send to the public: a private/loopback `ip` is
 * blanked so internal network addresses never leave the API.
 */
export function redactPrivateIp<T extends { ip?: unknown }>(row: T): T {
  return typeof row.ip === 'string' && isPrivateAddress(row.ip) ? { ...row, ip: '' } : row;
}

/** True when a connection string (host or host:port) points at a private/loopback host. */
export function isPrivateAddress(value: string | undefined | null): boolean {
  const text = String(value || '').trim();
  if (!text) return false;
  if (/^\d{17}$/.test(text)) return false; // Steam relay server code, not a network address
  const parsed = parseHostPort(text);
  return isPrivateHost(parsed ? parsed.host : text.replace(/:\d+$/, ''));
}
