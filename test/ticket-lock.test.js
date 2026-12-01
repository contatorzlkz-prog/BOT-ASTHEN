import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithKeyedLock } from '../src/keyed-lock.js';
import { getTicket, saveTicket } from '../src/store.js';
import { archiveAndDeleteTicket } from '../src/tickets.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('operações da mesma chave são serializadas', async () => {
  let active = 0;
  let maximum = 0;
  const order = [];

  const operation = id => runWithKeyedLock('guild:user:shop', async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    order.push('start-' + id);
    await wait(15);
    order.push('end-' + id);
    active -= 1;
    return id;
  });

  const result = await Promise.all([operation(1), operation(2), operation(3)]);
  assert.deepEqual(result, [1, 2, 3]);
  assert.equal(maximum, 1);
  assert.deepEqual(order, [
    'start-1', 'end-1',
    'start-2', 'end-2',
    'start-3', 'end-3'
  ]);
});

test('chaves diferentes não bloqueiam umas às outras', async () => {
  let active = 0;
  let maximum = 0;

  const operation = key => runWithKeyedLock(key, async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await wait(20);
    active -= 1;
  });

  await Promise.all([operation('guild:user:shop'), operation('guild:user:support')]);
  assert.equal(maximum, 2);
});

test('uma falha não deixa a chave bloqueada', async () => {
  await assert.rejects(
    runWithKeyedLock('same-key', async () => { throw new Error('expected'); }),
    /expected/
  );
  assert.equal(await runWithKeyedLock('same-key', async () => 'released'), 'released');
});

test('falha ao excluir canal restaura o ticket para aberto', async () => {
  const channelId = '157000000000000091';
  saveTicket({
    channelId,
    guildId: '157000000000000092',
    userId: '157000000000000093',
    type: 'support',
    status: 'open'
  });

  const channel = {
    id: channelId,
    async delete() {
      throw Object.assign(new Error('Missing Permissions'), { code: 50013 });
    }
  };

  await assert.rejects(
    archiveAndDeleteTicket({ channel, closedById: '157000000000000094', delayMs: 0 }),
    /Missing Permissions/
  );
  assert.equal(getTicket(channelId).status, 'open');
  assert.equal(getTicket(channelId).closeError, 'Missing Permissions');
});

test('ticket só recebe status closed depois que Discord confirma a exclusão', async () => {
  const channelId = '157000000000000095';
  saveTicket({
    channelId,
    guildId: '157000000000000092',
    userId: '157000000000000093',
    type: 'support',
    status: 'open'
  });

  let deleted = false;
  const result = await archiveAndDeleteTicket({
    channel: {
      id: channelId,
      async delete() { deleted = true; }
    },
    closedById: '157000000000000094',
    delayMs: 0
  });

  assert.equal(deleted, true);
  assert.equal(result.closed, true);
  assert.equal(getTicket(channelId).status, 'closed');
  assert.ok(getTicket(channelId).closedAt);
});
