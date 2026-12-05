import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeTrend, formatTrend, getAdminTrends, toDbTimestamp } from '../src/lib/adminTrends.ts';

test('computeTrend and formatTrend are real percentages with no invented baseline', () => {
  assert.deepEqual(computeTrend(12, 10), { current: 12, previous: 10, change_pct: 20 });
  assert.equal(formatTrend(computeTrend(12, 10)), '+20%');
  assert.equal(formatTrend(computeTrend(5, 10)), '-50%');
  assert.equal(formatTrend(computeTrend(10, 10)), '0%');
  // No previous period: no percentage, so no badge.
  assert.equal(computeTrend(4, 0).change_pct, null);
  assert.equal(formatTrend(computeTrend(4, 0)), null);
  assert.equal(formatTrend(undefined), null);
  assert.equal(formatTrend(null), null);
});

test('no hardcoded trend percentages remain in the admin pages', () => {
  for (const file of ['../src/pages/admin/AdminDashboard.tsx', '../src/pages/admin/AdminAnalyticsPage.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /['"`][+-]\d+%['"`]/, `${file} has a literal trend like '+12%'`);
    assert.doesNotMatch(source, /\s12%/, `${file} has a literal 12% badge`);
    assert.match(source, /TrendBadge/);
  }
});

const dir = mkdtempSync(join(tmpdir(), 'nd-admin-trends-'));

test('getAdminTrends compares the last 7 days with the 7 days before, using real rows', async (t) => {
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.DATABASE_URL = join(dir, 'trends.db');
  delete process.env.TURSO_DATABASE_URL;
  const { default: db, initDb } = await import('../src/lib/db.ts');
  await initDb();

  const now = new Date('2026-12-05T12:00:00Z');
  const daysAgo = (n: number) => toDbTimestamp(new Date(now.getTime() - n * 86_400_000));

  // users: 3 this week, 2 the week before, 1 older than that (ignored)
  for (const [i, ago] of [1, 2, 6, 8, 13, 20].entries()) {
    await db.execute('INSERT INTO users (username, email, password, created_at) VALUES (?, ?, ?, ?)', [`u${i}`, `u${i}@x.test`, 'h', daysAgo(ago)]);
  }
  // orders: 30.50 this week, 10 the week before
  await db.execute('INSERT INTO users (username, email, password, created_at) VALUES (?, ?, ?, ?)', ['buyer', 'b@x.test', 'h', daysAgo(40)]);
  const buyer = await db.queryOne<any>('SELECT id FROM users WHERE username = ?', ['buyer']);
  for (const [amount, ago] of [[20.5, 1], [10, 3], [10, 9]] as Array<[number, number]>) {
    await db.execute('INSERT INTO orders (user_id, total_amount, status, created_at) VALUES (?, ?, ?, ?)', [buyer.id, amount, 'paid', daysAgo(ago)]);
  }

  const trends = await getAdminTrends(db, now);
  assert.equal(trends.window_days, 7);
  // 'buyer' is 40 days old, so it is outside both windows.
  assert.equal(trends.users.current, 3);
  assert.equal(trends.users.previous, 2);
  assert.equal(trends.users.change_pct, 50);
  assert.equal(trends.revenue.current, 30.5);
  assert.equal(trends.revenue.previous, 10);
  assert.equal(trends.revenue.change_pct, 205);
  // Tables with no rows produce no percentage rather than a made-up one.
  assert.equal(trends.reports.change_pct, null);
  assert.equal(trends.posts.change_pct, null);
});
