import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { summarizeNetworkStatus } from '../src/lib/networkStatus.ts';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('banner state follows the live check: checking, online, offline, unavailable', () => {
  assert.equal(summarizeNetworkStatus(undefined, { isLoading: true }).state, 'checking');
  assert.equal(summarizeNetworkStatus(undefined, { isError: true }).state, 'unknown');

  const online = summarizeNetworkStatus([{ name: 'NightRespawnPilot', status: 'online', players: 3, latency_ms: 41 }]);
  assert.equal(online.state, 'online');
  assert.equal(online.players, 3);
  assert.equal(online.latencyMs, 41);
  assert.match(online.label, /NightRespawnPilot online · 3 players/);

  const offline = summarizeNetworkStatus([{ name: 'NightRespawnPilot', status: 'offline', players: 0 }]);
  assert.equal(offline.state, 'offline');
  assert.equal(offline.latencyMs, null);
  assert.match(offline.label, /offline/);

  assert.equal(summarizeNetworkStatus([{ name: 'x', status: 'unknown' }]).state, 'unknown');
  assert.equal(summarizeNetworkStatus([]).state, 'unknown');
});

test('latency is only reported when the check measured one', () => {
  assert.equal(summarizeNetworkStatus([{ status: 'online', players: 1, latency_ms: null }]).latencyMs, null);
  assert.equal(summarizeNetworkStatus([{ status: 'online', players: 1 }]).latencyMs, null);
});

test('the home page and sidebar no longer ship hardcoded status text', () => {
  const home = read('../src/pages/HomePage.tsx');
  const layout = read('../src/layouts/MainLayout.tsx');
  for (const source of [home, layout]) {
    assert.doesNotMatch(source, /SYSTEM ONLINE/);
    assert.doesNotMatch(source, /V2\.5\.0/);
    assert.doesNotMatch(source, /LATENCY: 12MS/);
    assert.doesNotMatch(source, /UPLINK: STABLE/);
  }
  assert.match(home, /data-testid="home-status-banner"/);
  assert.match(home, /summarizeNetworkStatus/);
  assert.match(layout, /data-testid="sidebar-status"/);
  assert.doesNotMatch(layout, />Live<\/span>/);
});
