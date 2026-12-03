import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRequiredOrderLogChannel,
  getOptionalBuyerAnnouncementChannel,
  publishBuyerAnnouncement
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
  assert.match(logger.errors.at(-1), /sem acesso/);
});

test('falha de anúncio público não desfaz aprovação nem propaga erro', async () => {
  const logger = makeLogger();
  const ok = await publishBuyerAnnouncement({
    send: async () => { throw new Error('mensagem recusada'); }
  }, { userId: '100000000000000001' }, () => ({ title: 'Compra' }), logger);
  assert.equal(ok, false);
  assert.match(logger.warnings.at(-1), /Compra foi aprovada/);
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
