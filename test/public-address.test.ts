import assert from 'node:assert/strict';
import test from 'node:test';
import { redactPrivateIp, isPrivateAddress, isPrivateHost, parsePublicEndpoint } from '../src/lib/publicAddress.ts';

test('private, loopback and non-routable hosts are detected', () => {
  for (const host of ['10.1.2.3', '172.16.0.1', '172.30.0.2', '172.31.255.255', '192.168.0.1', '127.0.0.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', 'localhost', '::1', 'fd00::1', 'fe80::1', 'myhost', 'box.local']) {
    assert.equal(isPrivateHost(host), true, host);
  }
});

test('public hosts are accepted', () => {
  for (const host of ['8.8.8.8', '172.32.0.1', '172.15.0.1', 'play.example.com', '203.0.113.9']) {
    assert.equal(isPrivateHost(host), false, host);
  }
});

test('parsePublicEndpoint and isPrivateAddress', () => {
  assert.deepEqual(parsePublicEndpoint('play.example.com:27015'), { host: 'play.example.com', port: 27015 });
  assert.equal(parsePublicEndpoint('172.30.0.2:27015'), null);
  assert.equal(parsePublicEndpoint('nonsense'), null);
  assert.equal(parsePublicEndpoint('play.example.com:99999'), null);
  assert.equal(isPrivateAddress('172.30.0.2:27015'), true);
  assert.equal(isPrivateAddress('90298158635345928'), false);
  assert.equal(isPrivateAddress('play.example.com:27015'), false);
  assert.equal(isPrivateAddress(''), false);
});

test('redactPrivateIp blanks private ips and leaves public ones', () => {
  assert.equal(redactPrivateIp({ ip: '172.30.0.2:27015', name: 'a' }).ip, '');
  assert.equal(redactPrivateIp({ ip: '127.0.0.1:25565' }).ip, '');
  assert.equal(redactPrivateIp({ ip: 'play.example.com:27015' }).ip, 'play.example.com:27015');
  assert.equal(redactPrivateIp({ ip: '90298158635345928' }).ip, '90298158635345928');
});
