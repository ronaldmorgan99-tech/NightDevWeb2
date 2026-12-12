import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { KNOWN_ROUTE_SEGMENTS, hashRedirectTarget } from '../src/lib/pathRedirect.ts';

const here = dirname(fileURLToPath(import.meta.url));

test('plain paths for known routes are moved behind the hash', () => {
  assert.equal(hashRedirectTarget('/lfg'), '/#/lfg');
  assert.equal(hashRedirectTarget('/feedback/'), '/#/feedback');
  assert.equal(hashRedirectTarget('/servers', '?x=1', ''), '/#/servers?x=1');
  assert.equal(hashRedirectTarget('/forums/12'), '/#/forums/12');
  assert.equal(hashRedirectTarget('/rules', '', '#'), '/#/rules');
});

test('/site still works: it is rewritten to /#/site, which the router sends to the home page', () => {
  assert.equal(hashRedirectTarget('/site'), '/#/site');
  assert.match(readFileSync(join(here, '../src/App.tsx'), 'utf8'), /path="site"[^>]*Navigate to="\/" replace/);
});

test('no redirect for the home page, existing hash routes, API paths or unknown paths', () => {
  assert.equal(hashRedirectTarget('/'), null);
  assert.equal(hashRedirectTarget('/', '', '#/lfg'), null);
  assert.equal(hashRedirectTarget('/lfg', '', '#/lfg'), null);
  assert.equal(hashRedirectTarget('/api/servers'), null);
  assert.equal(hashRedirectTarget('/api/auth/steam'), null);
  assert.equal(hashRedirectTarget('/assets/index.js'), null);
  assert.equal(hashRedirectTarget('/nope'), null);
});

test('every known redirect segment is a real route in App.tsx', () => {
  const app = readFileSync(join(here, '../src/App.tsx'), 'utf8');
  for (const segment of KNOWN_ROUTE_SEGMENTS) {
    if (segment === 'admin') { assert.match(app, /path="\/admin"/); continue; }
    assert.match(app, new RegExp(`path="${segment}(/|")`), segment);
  }
});

test('main.tsx runs the redirect before rendering', () => {
  const main = readFileSync(join(here, '../src/main.tsx'), 'utf8');
  assert.ok(main.indexOf('redirectPathToHashRoute()') > -1);
  assert.ok(main.indexOf('redirectPathToHashRoute()') < main.indexOf('createRoot('));
});

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : /\.(tsx?|html)$/.test(name) ? [full] : [];
});

test('no in-app <a href> uses a plain route path (use <Link to> or /#/path)', () => {
  const routePattern = new RegExp(`href=\\{?["'\`]/(${KNOWN_ROUTE_SEGMENTS.join('|')})(?:[/?"'\`]|$)`);
  const offenders = walk(join(here, '../src')).filter((file) => routePattern.test(readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, []);
});
