import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRequiredOrderLogChannel,
  getOptionalBuyerAnnouncementChannel,
  publishBuyerAnnouncement,
  publishRequiredOrderLog,
  createOrderDecisionGuard,
  createStockReservationId
} from '../src/order-channels.js';

const makeLogger = () => ({
  warnings: [],
  errors: [],
  warn(message) { this.warnings.push(String(message)); },
  error(message) { this.errors.push(String(message)); }
});

test('aprovação pode obter #compradores quando o canal existe', async () => {
  const logger = makeLogger();
  const logs = { id: 'logs' };
  const buyers = { id: 'buyers' };
  const fetch = async (_guild, id) => id === 'logs' ? logs : buyers;
  assert.equal(await getRequiredOrderLogChannel({}, 'logs', fetch, logger), logs);
  assert.equal(await getOptionalBuyerAnnouncementChannel({}, 'buyers', fetch, logger), buyers);
});

test('ausência de #compradores não bloqueia o fluxo e gera aviso', async () => {
  const logger = makeLogger();
  const channel = await getOptionalBuyerAnnouncementChannel({}, null, async () => null, logger);
  assert.equal(channel, null);
  assert.match(logger.warnings.at(-1), /aprovação continuará/i);
});

test('falha ao consultar #compradores é tratada como ausência, não como falha de aprovação', async () => {
  const logger = makeLogger();
  const channel = await getOptionalBuyerAnnouncementChannel({}, 'buyers', async () => {
    throw new Error('Discord indisponível');
  }, logger);
  assert.equal(channel, null);
  assert.match(logger.warnings.at(-1), /Discord indisponível/);
});

test('#logs continua obrigatório para aprovação', async () => {
  const logger = makeLogger();
  const channel = await getRequiredOrderLogChannel({}, 'logs', async () => null, logger);
  assert.equal(channel, null);
  const failed = await getRequiredOrderLogChannel({}, 'logs', async () => {
    throw new Error('sem acesso');
  }, logger);
  assert.equal(failed, null);
  assert.match(logger.errors.at(-1), /sem acesso/i);
});

test('falha de anúncio público não desfaz aprovação nem propaga erro', async () => {
  const logger = makeLogger();
  const ok = await publishBuyerAnnouncement({
    send: async () => { throw new Error('mensagem recusada'); }
  }, { userId: '100000000000000001' }, () => ({ title: 'Compra' }), logger);
  assert.equal(ok, false);
  assert.match(logger.warnings.at(-1), /compra foi aprovada/i);
});

test('anúncio é publicado quando #compradores está disponível', async () => {
  const logger = makeLogger();
  let sent = null;
  const ok = await publishBuyerAnnouncement({
    send: async payload => { sent = payload; }
  }, { userId: '100000000000000001' }, () => ({ title: 'Compra' }), logger);
  assert.equal(ok, true);
  assert.equal(sent.embeds[0].title, 'Compra');
  assert.deepEqual(sent.allowedMentions.users, ['100000000000000001']);
});


test('falha de envio em #logs impede a decisão e pode ser tratada pelo chamador', async () => {
  const logger = makeLogger();
  const ok = await publishRequiredOrderLog({
    send: async () => { throw new Error('sem permissão de envio'); }
  }, { content: 'decisão' }, logger);
  assert.equal(ok, false);
  assert.match(logger.errors.at(-1), /sem permissão de envio/);
});

test('lock impede aprovações simultâneas do mesmo ticket e libera após concluir', () => {
  const guard = createOrderDecisionGuard();
  const release = guard.acquire('ticket-123');
  assert.equal(typeof release, 'function');
  assert.equal(guard.acquire('ticket-123'), null);
  assert.equal(guard.acquire('ticket-456') instanceof Function, true);
  release();
  assert.equal(guard.has('ticket-123'), false);
  assert.equal(typeof guard.acquire('ticket-123'), 'function');
});

test('nova tentativa de aprovação usa um request_id de estoque distinto após uma liberação anterior', () => {
  const first = createStockReservationId('ticket-channel');
  const second = createStockReservationId('ticket-channel');
  assert.notEqual(first, second);
  assert.match(first, /^ticket-ticket-channel-[0-9a-f-]{36}$/);
  assert.match(second, /^ticket-ticket-channel-[0-9a-f-]{36}$/);
});
