import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeliveryMessage, makeOrderEmbed } from '../src/ui.js';

test('cartão Pix compacto mantém QR, valor e nick sem campos repetidos', () => {
  const data = makeOrderEmbed({
    userId: '123456789012345678',
    kit: { name: 'KIT_NETH_OP', displayName: 'Kit Neth OP', price: 'R$ 15,00' },
    minecraftNick: 'ElberXS1',
    platform: 'bedrock'
  }).toJSON();

  assert.equal(data.title, 'PAGAMENTO DO PEDIDO');
  assert.match(data.description, /comprovante/);
  assert.deepEqual(data.fields.map(field => field.name), ['Kit', 'Total', 'Nick Bedrock']);
  assert.equal(data.fields[0].value, 'Kit Neth OP');
  assert.equal(data.fields[1].value, 'R$ 15,00');
  assert.match(data.image.url, /^https:\/\/api\.qrserver\.com\/v1\/create-qr-code\//);
});

test('ALREADY_OWNED informa cancelamento e mochila já possuída', () => {
  const message = makeDeliveryMessage({
    status: 'ALREADY_OWNED',
    kit: 'mochila',
    player: 'ElberXS1',
    userId: '123456789012345678'
  });

  assert.match(message, /já possui uma mochila permanente/);
  assert.match(message, /compra da mochila foi cancelada/);
  assert.match(message, /reembolso Pix/);
});

test('SUCCESS da mochila confirma concessão sem falar em item físico', () => {
  const message = makeDeliveryMessage({
    status: 'SUCCESS',
    kit: 'mochila',
    player: 'ElberXS1'
  });

  assert.match(message, /mochila permanente foi ativada/);
  assert.doesNotMatch(message, /Shulker|inventário|item físico/i);
});
