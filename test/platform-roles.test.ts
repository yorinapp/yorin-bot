/** Release pings: each app pings only its own platform roles. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlatformRoles, platformRoleIds } from '../src/platform-roles.ts';

const roles = [
  { id: '1', name: 'iOS' },
  { id: '2', name: 'Android' },
  { id: '3', name: 'Android TV' },
  { id: '4', name: 'desktop' },
  { id: '5', name: 'Beta Tester' },
  { id: '6', name: 'Announcements Ping' },
];

test('each app pings only its own roles', () => {
  assert.deepEqual(platformRoleIds('ios', roles), ['1']);
  assert.deepEqual(platformRoleIds('android', roles), ['2', '3']);
  assert.deepEqual(platformRoleIds('desktop', roles), ['4']);
});

test('no matching role means no ping', () => {
  assert.deepEqual(platformRoleIds('ios', [{ id: '9', name: 'Moderator' }]), []);
});

test('PLATFORM_ROLES overrides only the apps it names', () => {
  const names = parsePlatformRoles('ios=Apple; desktop = PC , Mac');
  assert.deepEqual(names.ios, ['Apple']);
  assert.deepEqual(names.desktop, ['PC', 'Mac']);
  assert.deepEqual(names.android, ['Android', 'Android TV']);
  assert.deepEqual(platformRoleIds('ios', [{ id: '7', name: 'apple' }, ...roles], names), ['7']);
});
