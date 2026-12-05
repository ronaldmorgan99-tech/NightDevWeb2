// Display helpers for the LFG board. Frontend only, no network.

/** DB timestamps are UTC 'YYYY-MM-DD HH:MM:SS'. */
export function parseDbTimestamp(value: string): number {
  return new Date(`${String(value).replace(' ', 'T')}Z`).getTime();
}

/** "2h 15m left", "12m left", "Expiring…" or "Expired". */
export function formatTimeLeft(expiresAt: string, now: number = Date.now()): string {
  const ms = parseDbTimestamp(expiresAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const totalMinutes = Math.ceil(ms / 60000);
  if (totalMinutes < 1) return 'Expiring…';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m left`;
  return minutes === 0 ? `${hours}h left` : `${hours}h ${minutes}m left`;
}

/** "2 of 4 joined", or "Full" once every slot is taken. */
export function formatSlots(joined: number, slots: number): string {
  return joined >= slots ? `Full (${slots}/${slots})` : `${joined} of ${slots} joined`;
}
