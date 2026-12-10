import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBuyerAnnouncement, makeDeliveryMessage, makeDeliveryRetryControls, makeOrderStaffControls, makeOrderStaffPanelEmbed } from '../src/ui.js';
import { CONFIG } from '../src/config.js';

test('anúncio público não revela nick, preço ou identidade do comprador', () => {
  const embed = makeBuyerAnnouncement({
    userId: '123456789012345678',
    kitName: 'Kit_Ferro',
    kitDisplayName: 'Kit Ferro',
    kitPrice: 'R$ 99,90',
    minecraftNick: 'PlayerPrivate'
  }).toJSON();
  const serialized = JSON.stringify(embed);
  assert.match(embed.title, /Nova compra/);
  assert.match(embed.description, /Kit Ferro/);
  assert.doesNotMatch(serialized, /123456789012345678|PlayerPrivate|99,90/);
});

test('controles internos são vinculados ao ticket de origem', () => {
  const id = '234567890123456789';
  const rows = makeOrderStaffControls(id, 'failed', false, 'new', true);
  const ids = rows.flatMap(row => row.toJSON().components.map(component => component.custom_id));
  assert.ok(ids.includes('delivery:retry:new:' + id));
  assert.ok(ids.includes('order:release-stock:' + id));
  assert.ok(!ids.includes('ticket:close:' + id));
});

test('produto sem reserva não recebe ação de liberar estoque', () => {
  const rows = makeOrderStaffControls('234567890123456789', 'failed', false, 'new', false);
  const ids = rows.flatMap(row => row.toJSON().components.map(component => component.custom_id));
  assert.ok(!ids.some(id => id.startsWith('order:release-stock:')));
});

test('entrega pendente não oferece cancelamento de estoque prematuro', () => {
  const rows = makeOrderStaffControls('234567890123456789', 'pending-delivery', false, 'new', true);
  const ids = rows.flatMap(row => row.toJSON().components.map(component => component.custom_id));
  assert.ok(ids.some(id => id.startsWith('delivery:confirm-manual:')));
  assert.ok(!ids.some(id => id.startsWith('order:release-stock:')));
  assert.ok(!ids.some(id => id.startsWith('ticket:close:')));
});

test('pedido entregue permite encerramento e estorno apenas quando existe reserva', () => {
  const id = '234567890123456789';
  const rows = makeOrderStaffControls(id, 'delivered', false, 'new', true);
  const ids = rows.flatMap(row => row.toJSON().components.map(component => component.custom_id));
  assert.ok(ids.includes('order:release-stock:' + id));
  assert.ok(ids.includes('ticket:close:' + id));
});
test('painel de entrega em processamento não oferece ações prematuras', () => {
  assert.deepEqual(makeOrderStaffControls('234567890123456789', 'processing'), []);
});

test('painel interno apresenta estados em português e usa cor de falha na recusa', () => {
  const ticket = {
    userId: '123456789012345678',
    kitName: 'Kit_Ferro',
    kitDisplayName: 'Kit Ferro',
    kitPrice: 'R$ 10,00',
    minecraftNick: 'Player_MC',
    orderStatus: 'approved'
  };
  const processing = makeOrderStaffPanelEmbed(ticket, 'processing').toJSON();
  const rejected = makeOrderStaffPanelEmbed({ ...ticket, orderStatus: 'rejected' }, 'rejected').toJSON();
  assert.equal(processing.fields.find(field => field.name === 'Entrega').value, 'Entrega em processamento');
  assert.equal(rejected.color, Number.parseInt(CONFIG.colors.danger.slice(1), 16));
});
test('ação de tentar novamente tem um botão válido', () => {
  const row = makeDeliveryRetryControls('same', '234567890123456789').toJSON();
  assert.equal(row.components.length, 1);
  assert.equal(row.components[0].custom_id, 'delivery:retry:same:234567890123456789');
  assert.equal(row.components[0].label, 'Tentar novamente');
});

test('resposta pública de falha não reproduz status nem detalhe técnico do plugin', () => {
  const message = makeDeliveryMessage({
    status: 'PLATFORM_MISMATCH',
    kit: 'Kit_Ferro',
    player: 'PlayerPrivate',
    message: 'Floodgate internal token mismatch',
    userId: '123456789012345678'
  });
  assert.match(message, /equipe vai conferir/);
  assert.doesNotMatch(message, /PLATFORM_MISMATCH|Floodgate|internal token/i);
});
