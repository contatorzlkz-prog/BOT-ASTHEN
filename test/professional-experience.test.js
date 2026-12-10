import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBuyerAnnouncement, makeDeliveryMessage, makeDeliveryRetryControls, makeOrderStaffControls, makeOrderStaffPanelEmbed } from '../src/ui.js';
import { CONFIG } from '../src/config.js';
import { isOrderStaffPanelMessage, isStoredOrderStaffPanelMessage } from '../src/order-staff-panels.js';
import { findOrderTicketMessage, replaceOrderTicketMessage } from '../src/order-messages.js';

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
  assert.ok(ids.includes('ticket:close:' + id));
  assert.equal(rows[0].toJSON().components.at(-1).disabled, true);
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
test('pedido em processamento mostra fechamento bloqueado até a entrega', () => {
  const rows = makeOrderStaffControls('234567890123456789', 'processing');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].toJSON().components[0].label, 'Fechar ticket');
  assert.equal(rows[0].toJSON().components[0].disabled, true);
});

test('painel interno apresenta estados em português e usa cor de falha na recusa', () => {
  const ticket = {
    userId: '123456789012345678',
    kitName: 'Kit_Ferro',
    kitDisplayName: 'Kit Ferro',
    kitPrice: 'R$ 10,00',
    minecraftNick: 'Player_MC',
    channelId: '222222222222222222',
    guildId: '111111111111111111',
    orderStatus: 'approved'
  };
  const processing = makeOrderStaffPanelEmbed(ticket, 'processing').toJSON();
  const rejected = makeOrderStaffPanelEmbed({ ...ticket, orderStatus: 'rejected' }, 'rejected').toJSON();
  assert.equal(processing.fields.find(field => field.name === 'Entrega').value, 'Entrega em processamento');
  assert.equal(processing.footer.text, 'Pedido 222222222222222222');
  assert.equal(rejected.color, Number.parseInt(CONFIG.colors.danger.slice(1), 16));
});
test('painel de pedido é identificado pelo marcador do ID', () => {
  const ticket = { guildId: '111111111111111111', channelId: '222222222222222222' };
  const message = {
    author: { bot: true },
    embeds: [{
      title: 'Pedido · Kit Ferro',
      footer: { text: 'ASTHEN · Painel interno · Pedido ' + ticket.channelId }
    }],
    components: []
  };
  assert.equal(isOrderStaffPanelMessage(message, ticket), true);
  assert.equal(isStoredOrderStaffPanelMessage(message, ticket), true);
});

test('painel antigo é identificado pelo botão que aponta para o ticket correto', () => {
  const ticket = { guildId: '111111111111111111', channelId: '222222222222222222' };
  const message = {
    author: { bot: true },
    embeds: [{ title: 'Pedido · Kit Dima', footer: { text: 'ASTHEN · Painel interno' } }],
    components: [{
      components: [{
        style: 5,
        url: 'https://discord.com/channels/' + ticket.guildId + '/' + ticket.channelId
      }]
    }]
  };
  assert.equal(isOrderStaffPanelMessage(message, ticket), true);
});

test('identificação não associa painel de outro pedido ou mensagem de usuário', () => {
  const ticket = { guildId: '111111111111111111', channelId: '222222222222222222' };
  const otherTicket = {
    author: { bot: true },
    embeds: [{ title: 'Pedido · Kit Ferro' }],
    components: [{
      components: [{
        url: 'https://discord.com/channels/111111111111111111/333333333333333333'
      }]
    }]
  };
  const userMessage = {
    author: { bot: false },
    embeds: [{ title: 'Pedido · Kit Ferro', footer: { text: 'ASTHEN · Painel interno · Pedido 222222222222222222' } }]
  };
  assert.equal(isOrderStaffPanelMessage(otherTicket, ticket), false);
  assert.equal(isOrderStaffPanelMessage(userMessage, ticket), false);
});

test('localização do cartão de pagamento não cria uma mensagem substituta', async () => {
  let sends = 0;
  const channel = {
    messages: { fetch: async () => new Map() },
    send: async () => { sends += 1; return { id: 'new-message' }; }
  };
  const message = await findOrderTicketMessage(channel, {
    channelId: '222222222222222222',
    orderMessageId: '999999999999999999'
  });
  assert.equal(message, null);
  assert.equal(sends, 0);
});

test('ação de tentar novamente tem um botão válido', () => {
  const row = makeDeliveryRetryControls('same', '234567890123456789').toJSON();
  assert.equal(row.components.length, 1);
  assert.equal(row.components[0].custom_id, 'delivery:retry:same:234567890123456789');
  assert.equal(row.components[0].label, 'Tentar novamente');
});

test('inicialização atualiza o painel identificado e não publica outro', () => {
  const source = readFileSync(new URL('../src/interactions.js', import.meta.url), 'utf8');
  const refreshStart = source.indexOf('export async function refreshOrderStaffPanel');
  const ensureStart = source.indexOf('async function ensureOrderStaffPanel', refreshStart);
  const syncStart = source.indexOf('export async function synchronizeOpenOrderStaffPanels', ensureStart);
  const recoveryStart = source.indexOf('export async function recoverApprovedDeliveries', syncStart);
  assert.ok(refreshStart >= 0 && ensureStart > refreshStart && syncStart > ensureStart && recoveryStart > syncStart);
  const refresh = source.slice(refreshStart, ensureStart);
  const ensure = source.slice(ensureStart, syncStart);
  const sync = source.slice(syncStart, recoveryStart);
  assert.doesNotMatch(refresh, /logsChannel\.send\(/);
  assert.match(ensure, /context\.logsChannel\.send\(payload\)/);
  assert.match(sync, /refreshOrderStaffPanel\(guild, ticket/);
  assert.doesNotMatch(sync, /ensureOrderStaffPanel\(/);
  assert.match(sync, /ticket\.staffPanelPending === true/);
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

test('edição do cartão de pagamento mantém os anexos e nunca publica uma cópia', async () => {
  const edits = [];
  let sends = 0;
  const message = {
    id: '999999999999999999',
    channelId: '222222222222222222',
    author: { bot: true },
    edit: async payload => edits.push(payload)
  };
  const channel = {
    messages: { fetch: async id => id === message.id ? message : new Map() },
    send: async () => { sends += 1; }
  };
  await replaceOrderTicketMessage(channel, {
    channelId: message.channelId,
    orderMessageId: message.id
  }, { content: 'Pagamento confirmado.', embeds: [] });
  assert.equal(edits.length, 1);
  assert.equal(Object.hasOwn(edits[0], 'attachments'), false);
  assert.equal(sends, 0);
});

test('painel de registro existente é editado e as cópias antigas são removidas', () => {
  const source = readFileSync(new URL('../src/registration.js', import.meta.url), 'utf8');
  assert.match(source, /message\.edit\(makeRegistrationPanel\(\)\)/);
  assert.match(source, /duplicate\.delete\(\)/);
  assert.doesNotMatch(source, /registrationPanelVersion === REGISTRATION_PANEL_VERSION/);
});
