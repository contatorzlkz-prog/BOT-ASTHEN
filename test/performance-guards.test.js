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
  assert.ok(select.includes('deferReply') && select.includes('deferUpdate'));
  assert.ok(select.indexOf('deferReply') < select.indexOf('getWeeklyKitStock'));
  assert.ok(select.indexOf('deferUpdate') < select.indexOf('getWeeklyKitStock'));
  assert.ok(select.includes('interaction.editReply'));
});

test('paginação reconhece o clique antes de consultar o Supabase', () => {
  const source = read('src/interactions.js');
  const page = functionBlock(source, 'async function handleCatalogPage(', 'async function handleCatalogSelection');
  assert.ok(page.indexOf('deferUpdate') >= 0);
  assert.ok(page.indexOf('deferUpdate') < page.indexOf('withCurrentStock'));
  assert.ok(page.includes('interaction.editReply'));
});

test('telemetria diferencia interações, serviços externos e gravações lentas', () => {
  const index = read('src/index.js');
  const store = read('src/store.js');
  const interactions = read('src/interactions.js');
  assert.ok(index.includes('Coin Bot Performance') && index.includes('Interação'));
  assert.ok(index.includes('effectiveMs >= 1200'));
  assert.ok(index.includes('measureSlowTask'));
  assert.ok(store.includes('Asthen Performance') && store.includes('Gravação de state.json'));
  assert.ok(store.includes('elapsedMs >= 50'));
  assert.ok(interactions.includes('reserva atômica de estoque no Supabase'));
  assert.ok(interactions.includes('resposta da Bridge/plugin Minecraft'));
});

test('finalização manual confirma a ação antes de excluir o canal e não exporta transcrição', () => {
  const source = read('src/interactions.js');
  const close = functionBlock(source, 'async function closeTicket(interaction,', 'function createCentralActionInteraction');
  const deleteCall = close.indexOf('await archiveAndDeleteTicket(');
  const preDeleteReply = close.indexOf("await interaction.editReply({ content: 'Finalizando ticket…' })");
  assert.ok(deleteCall >= 0);
  assert.ok(preDeleteReply >= 0 && preDeleteReply < deleteCall);
  assert.ok(close.includes('closeDelaySeconds: 0'));
  assert.doesNotMatch(close, /transcript|exportTicketTranscript/i);
});

test('pedido em processamento não pode ser finalizado antes da entrega', () => {
  const source = read('src/ui.js');
  const controls = functionBlock(source, 'export function makeOrderStaffControls(', 'export function makeBuyerAnnouncement');
  assert.ok(controls.includes("state === 'processing'"));
  assert.ok(controls.includes('makeCloseRow(ticketId, true)'));
});

test('aprovação e recusa são registradas em logs e protegidas por Administrator', () => {
  const interactions = read('src/interactions.js');
  const permissions = read('src/permissions.js');
  const decision = functionBlock(interactions, 'async function decideOrder(', 'async function handleBackupCommand');
  assert.ok(decision.includes('logsChannel.send('));
  assert.ok(decision.includes('Pedido aprovado'));
  assert.ok(decision.includes('Pedido recusado'));
  assert.ok(permissions.includes("'order:approve'"));
  assert.ok(permissions.includes("'order:reject'"));
  assert.ok(permissions.includes('PermissionFlagsBits.Administrator'));
  assert.doesNotMatch(interactions, /makePixCopyControls|pix:copy/);
});
