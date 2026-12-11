import test from 'node:test';
import assert from 'node:assert/strict';
import { withPlayerIdentityLocks } from '../src/player-identity-locks.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('registros do mesmo nick no mesmo servidor são serializados', async () => {
  let active = 0;
  let maximum = 0;
  const action = async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await delay(30);
    active -= 1;
  };
  await Promise.all([
    withPlayerIdentityLocks({ guildId: 'guild-a', userId: 'user-a', minecraftNick: 'SharedNick' }, action),
    withPlayerIdentityLocks({ guildId: 'guild-a', userId: 'user-b', minecraftNick: 'sharednick' }, action)
  ]);
  assert.equal(maximum, 1);
});

test('operações simultâneas do mesmo jogador são serializadas mesmo ao trocar de nick', async () => {
  let active = 0;
  let maximum = 0;
  const action = async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await delay(30);
    active -= 1;
  };
  await Promise.all([
    withPlayerIdentityLocks({ guildId: 'guild-a', userId: 'user-a', minecraftNick: 'NickOne' }, action),
    withPlayerIdentityLocks({ guildId: 'guild-a', userId: 'user-a', minecraftNick: 'NickTwo' }, action)
  ]);
  assert.equal(maximum, 1);
});

test('servidores diferentes não bloqueiam o mesmo nick entre si', async () => {
  let active = 0;
  let maximum = 0;
  const action = async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await delay(30);
    active -= 1;
  };
  await Promise.all([
    withPlayerIdentityLocks({ guildId: 'guild-a', userId: 'user-a', minecraftNick: 'SharedNick' }, action),
    withPlayerIdentityLocks({ guildId: 'guild-b', userId: 'user-b', minecraftNick: 'SharedNick' }, action)
  ]);
  assert.equal(maximum, 2);
});
