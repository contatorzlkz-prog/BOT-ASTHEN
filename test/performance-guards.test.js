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

test('bot registra interações, etapas de inicialização e gravações lentas', () => {
  const index = read('src/index.js');
  const store = read('src/store.js');
  assert.match(index, /Coin Bot Performance.*Interação/);
  assert.match(index, /effectiveMs >= 1200/);
  assert.match(index, /measureSlowTask/);
  assert.match(store, /Asthen Performance.*Gravação de state\.json/);
  assert.match(store, /elapsedMs >= 50/);
});

test('fechamento manual confirma a ação antes de apagar o canal e não exporta transcrição', () => {
  const source = read('src/interactions.js');
  const close = functionBlock(source, 'async function closeTicket(interaction,', 'function createCentralActionInteraction');
  const deleteCall = close.indexOf('await archiveAndDeleteTicket(');
  const preDeleteReply = close.indexOf("await interaction.editReply({ content: 'Finalizando ticket…' })");
  assert.ok(deleteCall >= 0);
  assert.ok(preDeleteReply >= 0 && preDeleteReply < deleteCall);
  assert.match(close, /closeDelaySeconds: 0/);
  assert.doesNotMatch(close, /transcript|exportTicketTranscript/i);
});

test('aprovação e recusa continuam protegidas e não exibem botão Pix', () => {
  const ui = read('src/ui.js');
  const permissions = read('src/permissions.js');
  const orderControls = functionBlock(ui, "export function makeOrderControls(ticketId = '')", 'export function makeFreeOrderControls');
  assert.match(orderControls, /setCustomId\\('order:approve' \\+ suffix\\)/);
  assert.match(orderControls, /setCustomId\\('order:reject' \\+ suffix\\)/);
  assert.doesNotMatch(ui, /makePixCopyControls|pix:copy/);
  assert.match(permissions, /'order:approve'/);
  assert.match(permissions, /'order:reject'/);
  assert.match(permissions, /PermissionFlagsBits\\.Administrator/);
});

test('telemetria mantém etapas externas e não mede mais exportação de transcrição', () => {
  const interactions = read('src/interactions.js');
  const index = read('src/index.js');
  const supabase = read('src/supabase.js');
  assert.match(interactions, /consulta de canal no Discord/);
  assert.match(interactions, /reserva atômica de estoque no Supabase/);
  assert.match(interactions, /resposta da Bridge\\/plugin Minecraft/);
  assert.doesNotMatch(interactions, /exportação da transcrição do ticket/i);
  assert.match(supabase, /Supabase .* levou .* ms/);
  assert.match(index, /intentionalWaitMs/);
  assert.match(index, /effectiveMs/);
  assert.match(index, /resultado recebido do plugin\\/Minecraft/);
  assert.match(index, /evento de entrega recebido do plugin\\/Minecraft/);
});

test('encerramento não exporta HTML nem cria eventos de transcrição', () => {
  const interactions = read('src/interactions.js');
  const close = functionBlock(interactions, 'async function closeTicket(interaction,', 'function createCentralActionInteraction');
  assert.doesNotMatch(close, /exportTicketTranscript|transcript-incomplete|previousExport/);
  assert.match(close, /archiveAndDeleteTicket/);
});

test('botões Confirmar e Recusar permanecem visíveis sem remover a proteção Administrator', () => {
  const ui = read('src/ui.js');
  const permissions = read('src/permissions.js');
  const orderControls = functionBlock(ui, 'export function makeOrderControls(ticketId = \'\')', 'export function makeFreeOrderControls');

  assert.match(orderControls, /setCustomId\('order:approve' \+ suffix\)/);
  assert.match(orderControls, /setCustomId\('order:reject' \+ suffix\)/);
  assert.doesNotMatch(orderControls, /pix:copy|ticket:close/);
  assert.match(ui, /export function makePixCopyControls\(\)/);
  assert.match(ui, /setCustomId\('pix:copy'\)/);
  assert.match(ui, /export function makeOrderStaffControls\(\s*ticketId/);
  assert.match(permissions, /'order:approve'/);
  assert.match(permissions, /'order:reject'/);
  assert.match(permissions, /PermissionFlagsBits\.Administrator/);
});


test('telemetria separa Discord, Supabase, Bridge e espera intencional do fechamento', () => {
  const interactions = read('src/interactions.js');
  const index = read('src/index.js');
  const supabase = read('src/supabase.js');
  const transcripts = read('src/transcripts.js');
  const config = read('src/config.js');

  assert.match(interactions, /consulta de canal no Discord/);
  assert.match(interactions, /reserva atômica de estoque no Supabase/);
  assert.match(interactions, /resposta da Bridge\/plugin Minecraft/);
  assert.match(interactions, /exportação da transcrição do ticket/i);
  assert.match(supabase, /Supabase .* levou .* ms/);
  assert.match(transcripts, /leitura do histórico do ticket/);
  assert.match(transcripts, /download de anexos/);
  assert.match(transcripts, /upload de lote de anexos/);
  assert.match(transcripts, /envio da transcrição para #logs/);
  assert.match(index, /intentionalWaitMs/);
  assert.match(index, /effectiveMs/);
  assert.match(index, /resultado recebido do plugin\/Minecraft/);
  assert.match(index, /evento de entrega recebido do plugin\/Minecraft/);
  assert.match(config, /closeDelaySeconds: 3/);
  assert.match(interactions, /interaction\.__asthenIntentionalWaitMs/);
});

test('tentativas repetidas de exportação reutilizam os IDs de auditoria e não criam eventos duplicados', () => {
  const interactions = read('src/interactions.js');
  const transcripts = read('src/transcripts.js');
  const close = functionBlock(interactions, 'async function closeTicket(interaction,', 'async function decideOrder');
  assert.match(close, /previousExport:/);
  assert.match(close, /onProgress:/);
  assert.match(close, /transcript-incomplete:' \+ channelId/);
  assert.match(transcripts, /sendOrReplaceLogMessage/);
  assert.match(transcripts, /attachmentGroupMessageIds/);
});
