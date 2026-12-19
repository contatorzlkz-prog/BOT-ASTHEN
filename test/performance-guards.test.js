import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const functionBlock = (source, start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.notEqual(from, -1, 'função ausente: ' + start);
  assert.notEqual(to, -1, 'fim da função ausente: ' + end);
  return source.slice(from, to);
};

test('loja reconhece a interação antes de consultar estoque remoto', () => {
  const source = read('src/interactions.js');
  const open = functionBlock(source, 'async function openCatalog(interaction)', 'async function beginPurchaseWithKit');
  assert.ok(open.indexOf('deferReply') >= 0);
  assert.ok(open.indexOf('deferReply') < open.indexOf('withCurrentStock'));
  assert.ok(open.includes('interaction.editReply'));

  const select = functionBlock(source, 'async function beginPurchaseWithKit(', 'async function handleCatalogPage');
  assert.ok(select.indexOf('deferReply') >= 0);
  assert.ok(select.indexOf('deferUpdate') >= 0);
  assert.ok(select.indexOf('deferReply') < select.indexOf('getWeeklyKitStock'));
  assert.ok(select.indexOf('deferUpdate') < select.indexOf('getWeeklyKitStock'));
  assert.ok(select.includes('interaction.editReply'));
});

test('paginação do catálogo reconhece o clique antes de consultar o Supabase', () => {
  const source = read('src/interactions.js');
  const page = functionBlock(source, 'async function handleCatalogPage(', 'async function handleCatalogSelection');
  assert.ok(page.indexOf('deferUpdate') >= 0);
  assert.ok(page.indexOf('deferUpdate') < page.indexOf('withCurrentStock'));
  assert.ok(page.includes('interaction.editReply'));
});

test('telemetria diferencia operações externas e gravações lentas', () => {
  const index = read('src/index.js');
  const store = read('src/store.js');
  const interactions = read('src/interactions.js');
  assert.match(index, /Coin Bot Performance.*Interação/);
  assert.match(index, /effectiveMs >= 1200/);
  assert.match(index, /measureSlowTask/);
  assert.match(store, /Asthen Performance.*Gravação de state\\.json/);
  assert.match(store, /elapsedMs >= 50/);
  assert.match(interactions, /reserva atômica de estoque no Supabase/);
  assert.match(interactions, /resposta da Bridge\\/plugin Minecraft/);
});

test('finalização manual confirma a ação antes de excluir o canal e não exporta transcrição', () => {
  const source = read('src/interactions.js');
  const close = functionBlock(source, 'async function closeTicket(interaction,', 'function createCentralActionInteraction');
  const deleteCall = close.indexOf('await archiveAndDeleteTicket(');
  const preDeleteReply = close.indexOf("await interaction.editReply({ content: 'Finalizando ticket…' })");
  assert.ok(deleteCall >= 0);
  assert.ok(preDeleteReply >= 0 && preDeleteReply < deleteCall);
  assert.match(close, /closeDelaySeconds: 0/);
  assert.doesNotMatch(close, /transcript|exportTicketTranscript/i);
});

test('pedido em processamento não pode ser finalizado antes da entrega', () => {
  const source = read('src/ui.js');
  const controls = functionBlock(source, 'export function makeOrderStaffControls(', 'export function makeBuyerAnnouncement');
  assert.match(controls, /makeCloseRow\(ticketId, true\)/);
  assert.match(controls, /state === 'processing'/);
});

test('aprovação e recusa são registradas em #logs e protegidas por Administrator', () => {
  const interactions = read('src/interactions.js');
  const permissions = read('src/permissions.js');
  const decision = functionBlock(interactions, 'async function decideOrder(', 'async function handleBackupCommand');
  assert.match(decision, /logsChannel\\.send\\(/);
  assert.match(decision, /Pedido aprovado/);
  assert.match(decision, /Pedido recusado/);
  assert.match(permissions, /'order:approve'/);
  assert.match(permissions, /'order:reject'/);
  assert.match(permissions, /PermissionFlagsBits\\.Administrator/);
  assert.doesNotMatch(interactions, /makePixCopyControls|pix:copy/);
});
