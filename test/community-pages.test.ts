import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOT_COMMANDS, DEEP_LINKS, SERVER_RULES, DISCORD_INVITE, deepLink } from '../src/lib/community.ts';

const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');

test('bot deep-link routes are registered in App', () => {
  for (const path of ['rules', 'lfg', 'feedback', 'bugs', 'commands']) {
    assert.match(appSource, new RegExp(`path="${path}"`), `missing route ${path}`);
  }
  assert.match(appSource, /path="tickets"[^>]*Navigate to="\/support"/);
});

test('/site redirects to the home page', () => {
  assert.match(appSource, /path="site"[^>]*Navigate to="\/" replace/);
  assert.equal(DEEP_LINKS.site, '/site');
});

test('every deep link points at a registered route', () => {
  for (const path of Object.values(DEEP_LINKS)) {
    if (path === '/') continue;
    assert.match(appSource, new RegExp(`path="${path.slice(1)}"`), `route for ${path}`);
  }
});

test('deepLink builds hash-route URLs on the production site', () => {
  assert.equal(deepLink('/'), 'https://night-dev-web2.vercel.app/');
  assert.equal(deepLink('/rules'), 'https://night-dev-web2.vercel.app/#/rules');
});

test('community content uses the permanent Discord invite and flags unreleased commands', () => {
  assert.equal(DISCORD_INVITE, 'https://discord.gg/5q5Uem3Nuz');
  assert.equal(SERVER_RULES.length, 8);
  const lfg = BOT_COMMANDS.find((c) => c.command === '/lfg');
  assert.equal(lfg?.status, 'coming-soon');
  assert.ok(BOT_COMMANDS.every((c) => c.status === 'live' || c.status === 'coming-soon'));
});
