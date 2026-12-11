import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeBuyerAnnouncement, makeDeliveryMessage, makeDeliveryRetryControls, makeOrderStaffControls, makeOrderStaffPanelEmbed, makeOrderEmbed } from '../src/ui.js';
import { listLocalPlugins, loadLocalPlugins } from '../src/plugins.js';
import { startManagerStatusPublisher } from '../src/manager-status.js';
import { CONFIG } from '../src/config.js';
import { isOrderStaffPanelMessage, isStoredOrderStaffPanelMessage } from '../src/order-staff-panels.js';
import { findOrderTicketMessage, replaceOrderTicketMessage } from '../src/order-messages.js';

test('anúncio público identifica o comprador sem expor nick Minecraft ou preço', () => {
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
  assert.match(embed.description, /<@123456789012345678>/);
  assert.doesNotMatch(serialized, /PlayerPrivate|99,90/);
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
  assert.ok(ids.includes('ticket:close:' + '234567890123456789'));
  assert.equal(rows[0].toJSON().components[1].disabled, true);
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
  const start = source.indexOf('export async function refreshRegistrationPanel(');
  const end = source.indexOf('\nexport async function applyRegisteredIdentity', start);
  assert.ok(start >= 0 && end > start);
  const refresh = source.slice(start, end);
  assert.match(refresh, /message\.edit\(makeRegistrationPanel\(\)\)/);
  assert.match(refresh, /duplicate\.delete\(\)/);
  assert.doesNotMatch(refresh, /registrationPanelVersion === REGISTRATION_PANEL_VERSION/);
});

test('decisão do pedido atualiza o painel sem publicar novos registros separados', () => {
  const source = readFileSync(new URL('../src/interactions.js', import.meta.url), 'utf8');
  const start = source.indexOf('async function decideOrder(');
  const end = source.indexOf('\nasync function handleBackupCommand', start);
  assert.ok(start >= 0 && end > start);
  const decision = source.slice(start, end);
  assert.doesNotMatch(decision, /logsChannel\.send\(/);
  assert.match(decision, /await closeTicket\(interaction, \{ alreadyAcknowledged: true \}\)/);
  assert.match(decision, /replaceOrderTicketMessage\(ticketChannel, updated/);
  assert.match(decision, /O ticket continua aberto até a entrega ser concluída/);
});

test('cartões usam títulos curtos e não repetem ASTHEN nos rodapés', () => {
  const payment = makeOrderEmbed({
    userId: '123456789012345678',
    kit: { name: 'Kit_Ferro', displayName: 'Kit Ferro', price: 'R$ 10,00', priceCents: 1000 },
    minecraftNick: 'Player'
  }).toJSON();
  assert.equal(payment.title, 'Pagamento');
  assert.equal(payment.footer, undefined);
  const announcement = makeBuyerAnnouncement({ kitName: 'Kit_Ferro', kitDisplayName: 'Kit Ferro' }).toJSON();
  assert.equal(announcement.title, 'Nova compra');
  assert.equal(announcement.footer.text, 'Minecraft Bedrock');
});

test('plugins locais só carregam quando habilitados e recebem a API Discord', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'asthen-plugins-'));
  const folder = path.join(root, 'plugins', 'example');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'plugin.json'), JSON.stringify({
    id: 'example', name: 'Plugin de teste', version: '1.0.0', main: 'index.js', enabled: true
  }));
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(path.join(folder, 'index.js'),
    'export async function setup({ client, discord }) { client.pluginReady = typeof discord.Client === "function"; }');
  try {
    const entries = listLocalPlugins({ dataDir: root });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].installed, true);
    const client = {};
    const loaded = await loadLocalPlugins(client, { dataDir: root, logger: { info() {}, error() {} } });
    assert.deepEqual(loaded, ['example']);
    assert.equal(client.pluginReady, true);
    const manifestPath = path.join(folder, 'plugin.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.enabled = false;
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.deepEqual(await loadLocalPlugins({}, { dataDir: root, logger: { info() {}, error() {} } }), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a central publica estado compacto de Discord e Minecraft sem ler o console', () => {
  const previous = process.env.ASTHEN_DATA_DIR;
  const root = mkdtempSync(path.join(tmpdir(), 'asthen-status-'));
  process.env.ASTHEN_DATA_DIR = root;
  const stop = startManagerStatusPublisher({
    isReady: () => true,
    user: { tag: 'ASTHEN#0001' },
    guilds: { cache: { size: 2 } }
  }, () => ({
    running: true, pluginOnline: true, pending: 3, kits: [{}, {}],
    lastPluginContactAt: '2026-12-10T00:00:00.000Z'
  }), {
    intervalMs: 60000,
    getCatalogStatus: () => ({
      syncedCount: 2,
      visibleCount: 2,
      saleableCount: 1,
      unavailableCount: 1,
      hiddenCount: 0
    })
  });
  try {
    const state = JSON.parse(readFileSync(path.join(root, 'runtime-status.json'), 'utf8'));
    assert.equal(state.discord.connected, true);
    assert.equal(state.discord.guildCount, 2);
    assert.equal(state.minecraft.pluginOnline, true);
    assert.equal(state.minecraft.pending, 3);
    assert.equal(state.minecraft.receivedKitCount, 2);
    assert.equal(state.minecraft.kitCount, 2);
    assert.equal(state.minecraft.listedKitCount, 2);
    assert.equal(state.minecraft.forSaleKitCount, 1);
  } finally {
    stop();
    if (previous === undefined) delete process.env.ASTHEN_DATA_DIR;
    else process.env.ASTHEN_DATA_DIR = previous;
    rmSync(root, { recursive: true, force: true });
  }
});
