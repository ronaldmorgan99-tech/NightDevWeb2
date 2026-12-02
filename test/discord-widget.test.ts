import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  DEFAULT_GUILD_ID,
  FALLBACK_INVITE,
  isBotName,
  memberInitial,
  resolveInvite,
  sortChannels,
  widgetJsonUrl
} from '../src/lib/discordWidget.ts';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
const page = read('../src/pages/DiscordPage.tsx');
const component = read('../src/components/DiscordWidget.tsx');

test('Discord page renders the custom widget and no longer embeds the default iframe', () => {
  assert.match(page, /import DiscordWidget from '\.\.\/components\/DiscordWidget';/);
  assert.match(page, /<DiscordWidget \/>/);
  assert.doesNotMatch(page, /<iframe/);
  assert.doesNotMatch(page, /discord\.com\/widget\?/);
  assert.match(page, /https:\/\/discord\.gg\/5q5Uem3Nuz/);
});

test('widget helpers use the NightRespawn guild and fallback invite', () => {
  assert.equal(DEFAULT_GUILD_ID, '1577060565275123734');
  assert.equal(FALLBACK_INVITE, 'https://discord.gg/5q5Uem3Nuz');
  assert.equal(
    widgetJsonUrl(DEFAULT_GUILD_ID),
    'https://discord.com/api/guilds/1577060565275123734/widget.json'
  );
  assert.equal(resolveInvite('https://discord.com/invite/K2UvBJPn'), FALLBACK_INVITE);
  assert.equal(resolveInvite('https://discord.gg/K2UvBJPn'), FALLBACK_INVITE);
  assert.equal(resolveInvite(null), FALLBACK_INVITE);
  assert.equal(resolveInvite(undefined), FALLBACK_INVITE);
  assert.equal(resolveInvite(''), FALLBACK_INVITE);
});

test('member initials, bot labels, and channel order are stable', () => {
  assert.equal(memberInitial('NightRespawn'), 'N');
  assert.equal(memberInitial('  night'), 'N');
  assert.equal(memberInitial(''), '?');
  assert.equal(memberInitial('   '), '?');
  assert.equal(isBotName('NightRespawn Bot'), true);
  assert.equal(isBotName('NightRespawn'), false);
  const ordered = sortChannels([
    { name: 'late', position: 2 },
    { name: 'General', position: 0 },
    { name: 'mid' }
  ]);
  assert.deepEqual(ordered.map((c) => c.name), ['General', 'mid', 'late']);
});

test('custom widget component fetches widget.json and has loading and error paths', () => {
  assert.match(component, /from '\.\.\/lib\/discordWidget\.ts'/);
  assert.match(component, /fetch\(widgetJsonUrl\(guildId\)/);
  assert.match(component, /setStatus\('loading'\)/);
  assert.match(component, /setStatus\('error'\)/);
  assert.match(component, /Widget offline/);
  assert.match(component, /Join Server/);
  assert.doesNotMatch(component, /<iframe/);
});

test('Join button always uses the permanent invite, not widget.json instant_invite', () => {
  assert.match(component, /resolveInvite\(data\?\.instant_invite, fallbackInvite\)/);
  assert.match(component, /<JoinButton href=\{invite\} \/>/);
  assert.match(component, /<JoinButton href=\{fallbackInvite\} \/>/);
  assert.doesNotMatch(component, /href=\{data\?\.instant_invite/);
});

test('Discord hero copy is honest and prefers the live widget presence count', () => {
  assert.doesNotMatch(page, /thousands of operatives/i);
  assert.doesNotMatch(page, /Active Operatives/);
  assert.doesNotMatch(page, /\/api\/community\/stats/);
  assert.match(page, /widgetJsonUrl\(DEFAULT_GUILD_ID\)/);
  assert.match(page, /presence_count/);
  assert.match(page, /online now/);
  assert.match(page, /Connect with other operatives/);
});
