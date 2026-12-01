import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeliveryEmbed, makeDeliveryMessage, makeOrderEmbed } from '../src/ui.js';

test('cartão Pix compacto mantém QR, valor e nick sem campos repetidos', () => {
  const data = makeOrderEmbed({
    userId: '123456789012345678',
    kit: { name: 'KIT_NETH_OP', displayName: 'Kit Neth OP', price: 'R$ 15,00' },
    minecraftNick: 'ElberXS1',
    platform: 'bedrock'
  }).toJSON();

  assert.equal(data.title, 'Pagamento · Kit Neth OP');
  assert.match(data.description, /R\$ 15,00/);
  assert.match(data.description, /comprovante/);
  assert.deepEqual(data.fields.map(field => field.name), ['Nick Minecraft']);
  assert.equal(data.image.url, 'attachment://pix-keybytes.png');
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

test('PENDING aparece como pendência no embed de status', () => {
  const embed = makeDeliveryEmbed({
    status: 'PENDING',
    player: 'ElberXS1',
    kit: 'KIT_NETH_OP',
    message: 'O kit está pendente no servidor.'
  }).toJSON();

  assert.equal(embed.title, 'Kit guardado para retirada');
  assert.equal(embed.fields.find(field => field.name === 'Status').value, 'PENDING');
});

test('SUCCESS aparece como entrega concluída no embed de status', () => {
  const embed = makeDeliveryEmbed({
    status: 'SUCCESS',
    player: 'ElberXS1',
    kit: 'mochila'
  }).toJSON();

  assert.equal(embed.title, 'Kit entregue no Minecraft');
  assert.equal(embed.fields.find(field => field.name === 'Status').value, 'SUCCESS');
});

test('PENDING da mochila não orienta o jogador a usar claim ou esperar item físico', () => {
  const embed = makeDeliveryEmbed({
    status: 'PENDING',
    kit: 'mochila',
    player: 'ElberXS1',
    message: 'Concessão pendente no servidor.'
  }).toJSON();

  assert.equal(embed.title, 'Mochila permanente pendente');
  assert.doesNotMatch(embed.description, /Shulker|inventário|dk claim/i);
});
