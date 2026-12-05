// Period-over-period trends for the admin dashboard and analytics badges.
// "Trend" = rows created in the last 7 days compared with the 7 days before that.
// Shared by server.ts, api/[...path].ts and the admin pages. No hardcoded percentages.

import type { IDatabase } from './db';

export const TREND_WINDOW_DAYS = 7;

export interface Trend {
  current: number;
  previous: number;
  /** Whole-number percent change, or null when the previous period is empty (no honest percentage exists). */
  change_pct: number | null;
}

export interface AdminTrends {
  users: Trend;
  threads: Trend;
  posts: Trend;
  reports: Trend;
  revenue: Trend;
  window_days: number;
}

export function computeTrend(current: number, previous: number): Trend {
  const cur = Number.isFinite(current) ? current : 0;
  const prev = Number.isFinite(previous) ? previous : 0;
  return {
    current: cur,
    previous: prev,
    change_pct: prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null
  };
}

/** Text for a badge, e.g. "+12%" or "-5%". Returns null when there is nothing honest to show. */
export function formatTrend(trend: Trend | null | undefined): string | null {
  if (!trend || trend.change_pct === null || trend.change_pct === undefined) return null;
  const pct = trend.change_pct;
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

// created_at columns default to CURRENT_TIMESTAMP, stored as 'YYYY-MM-DD HH:MM:SS' in UTC.
export function toDbTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

async function windowCounts(db: IDatabase, table: string, now: Date, sumColumn?: string): Promise<Trend> {
  const dayMs = 24 * 60 * 60 * 1000;
  const currentStart = toDbTimestamp(new Date(now.getTime() - TREND_WINDOW_DAYS * dayMs));
  const previousStart = toDbTimestamp(new Date(now.getTime() - 2 * TREND_WINDOW_DAYS * dayMs));
  const select = sumColumn ? `COALESCE(SUM(${sumColumn}), 0)` : 'COUNT(*)';
  const sql = `SELECT ${select} as value FROM ${table} WHERE created_at >= ? AND created_at < ?`;
  const upper = toDbTimestamp(new Date(now.getTime() + dayMs)); // include rows stamped "now"
  const [cur, prev] = await Promise.all([
    db.queryOne<any>(sql, [currentStart, upper]),
    db.queryOne<any>(sql, [previousStart, currentStart])
  ]);
  return computeTrend(Number(cur?.value || 0), Number(prev?.value || 0));
}

export async function getAdminTrends(db: IDatabase, now: Date = new Date()): Promise<AdminTrends> {
  const [users, threads, posts, reports, revenue] = await Promise.all([
    windowCounts(db, 'users', now),
    windowCounts(db, 'threads', now),
    windowCounts(db, 'posts', now),
    windowCounts(db, 'reports', now),
    windowCounts(db, 'orders', now, 'total_amount')
  ]);
  return { users, threads, posts, reports, revenue, window_days: TREND_WINDOW_DAYS };
}
