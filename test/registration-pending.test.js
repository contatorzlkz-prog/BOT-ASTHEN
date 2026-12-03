import test from 'node:test';
import assert from 'node:assert/strict';
import { RegistrationConfirmationRegistry } from '../src/registration-pending.js';

const base = {
  guildId: '200000000000000001',
  userId: '100000000000000001',
  minecraftNick: 'Player_One'
};

test('nova solicitação invalida a confirmação anterior do mesmo jogador', () => {
  const registry = new RegistrationConfirmationRegistry();
  registry.create({ ...base, token: 'token-a' });
  registry.create({ ...base, token: 'token-b', minecraftNick: 'Player_Two' });
  assert.equal(registry.get('token-a'), null);
  assert.equal(registry.get('token-b').minecraftNick, 'Player_Two');
  assert.equal(registry.size, 1);
});

test('não permite duas reivindicações pendentes do mesmo nick no servidor', () => {
  const registry = new RegistrationConfirmationRegistry();
  registry.create({ ...base, token: 'token-a' });
  assert.throws(() => registry.create({
    ...base,
    token: 'token-b',
    userId: '100000000000000002'
  }), /outra conta/);
});

test('o mesmo nick pode ficar pendente em servidores diferentes', () => {
  const registry = new RegistrationConfirmationRegistry();
  registry.create({ ...base, token: 'token-a' });
  assert.doesNotThrow(() => registry.create({
    ...base,
    token: 'token-b',
    guildId: '200000000000000002',
    userId: '100000000000000002'
  }));
});

test('uma confirmação só pode ser iniciada uma vez', () => {
  const registry = new RegistrationConfirmationRegistry();
  registry.create({ ...base, token: 'token-a' });
  assert.equal(registry.begin('token-a', base.guildId, base.userId).status, 'started');
  assert.equal(registry.begin('token-a', base.guildId, base.userId).status, 'processing');
});

test('solicitação em processamento não pode ser invalidada nem cancelada', () => {
  const registry = new RegistrationConfirmationRegistry();
  registry.create({ ...base, token: 'token-a' });
  registry.begin('token-a', base.guildId, base.userId);
  assert.throws(() => registry.create({ ...base, token: 'token-b' }), /já está sendo processado/);
  assert.equal(registry.cancel('token-a', base.guildId, base.userId), false);
});

test('tokens expirados são removidos e deixam de reservar jogador e nick', () => {
  let now = 1000;
  const registry = new RegistrationConfirmationRegistry({ ttlMs: 100, now: () => now });
  registry.create({ ...base, token: 'token-a' });
  now = 1101;
  assert.equal(registry.get('token-a'), null);
  assert.equal(registry.size, 0);
  assert.doesNotThrow(() => registry.create({ ...base, token: 'token-b' }));
});

test('token não pode ser confirmado por outro usuário ou servidor', () => {
  const registry = new RegistrationConfirmationRegistry();
  registry.create({ ...base, token: 'token-a' });
  assert.equal(registry.begin('token-a', base.guildId, '100000000000000099').status, 'forbidden');
  assert.equal(registry.begin('token-a', '200000000000000099', base.userId).status, 'forbidden');
  assert.equal(registry.begin('token-a', base.guildId, base.userId).status, 'started');
});
