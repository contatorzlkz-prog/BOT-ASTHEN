import {
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  ButtonStyle,
  ModalBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle
} from 'discord.js';
import { randomUUID } from 'node:crypto';
import {
  appendTicketHistory,
  createCoupon,
  deleteCoupon,
  finalizeCouponUse,
  formatCouponBrlCents,
  getCoupon,
  listCoupons,
  listCouponUses,
  normalizeCouponCode,
  previewCoupon,
  releaseCouponUse,
  reserveCouponUse,
  resolveCouponExpiry,
  deletePurchaseDraft,
  findOpenTicket,
  getGuildConfig,
  getPluginCatalogStatus,
  getPlayerRegistration,
  getPurchaseDraft,
  getTicket,
  listTickets,
  makeKitDisplayName,
  getShopKits,
  savePurchaseDraft,
  updateGuildConfig,
  updateKit,
  updateTicket
} from './store.js';
import {
  makeBuyerAnnouncement,
  filterAvailableShopKits,
  makeCatalogMenu,
  makeCatalogPaginationRow,
  makeChannelLinkRow,
  makeCloseRow,
  makeKitAdminMenu,
  makeKitAdminPaginationRow,
  makeKitEditFieldMenu,
  makeKitPreviewEmbed,
  makeKitPreviewControls,
  makeKitStoreDeleteControls,
  makeShopPanel,
  makeDeliveryMessage,
  makeDeliveryRetryControls,
  makeManualDeliveryConfirmRow,
  makeManualDeliveryControls,
  makeOrderControls,
  makeFreeOrderControls,
  makePixCopyControls,
  makeOrderStaffPanelEmbed,
  makeOrderStaffControls,
  makeApprovedOrderControls,
  makeOrderEmbed,
  makePurchaseReviewControls,
  makePurchaseConfirmControls,
  makePurchaseReviewEmbed,
  makePlatformControls,
  makeSupportTicketEmbed,
} from './ui.js';
import { archiveAndDeleteTicket, createPrivateTicket } from './tickets.js';
import { CONFIG } from './config.js';
import { deliverKit, getBridgeJob, getBridgeStatus } from './bridge.js';
import { PIX_KEY_DEFAULT, PIX_QR_FILENAME, PIX_QR_IMAGE_PATH } from './pix.js';
import { getSupabaseStatus, getWeeklyKitStock, reserveWeeklyKitStock, releaseWeeklyKitStock } from './supabase.js';
import { exportTicketTranscript } from './transcripts.js';
import { createBackup, listBackups } from './maintenance.js';
import { saveMinecraftIdentityForMember } from './player-identity.js';
import { publishTikTokVideo } from './tiktok.js';
import { normalizeChannelName } from './channel-discovery.js';
import { isPermanentBackpackProduct } from './products.js';
import { findOrderTicketMessage, replaceOrderTicketMessage } from './order-messages.js';
import { isOrderStaffPanelMessage, isStoredOrderStaffPanelMessage } from './order-staff-panels.js';
import { getRequiredOrdersChannel, getOptionalBuyerAnnouncementChannel, publishBuyerAnnouncement, createOrderDecisionGuard, createStockReservationId } from './order-channels.js';
import { hasAdministratorPermission, isInteractionAuthorized, requiresAdministrator } from './permissions.js';

const closingTickets = new Set();
const orderDecisionGuard = createOrderDecisionGuard();
const deliveryAttemptsInFlight = new Set();
const purchaseCreationInFlight = new Set();
const stockReleaseAttemptsInFlight = new Set();

function getInteractionPlayerRegistration(interaction) {
  const guildId = interaction.guildId || interaction.guild?.id;
  return guildId ? getPlayerRegistration(interaction.user.id, guildId) : null;
}

function normalizeImageUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function isAdministrator(interaction) {
  return hasAdministratorPermission(interaction);
}

function isKitPurchasable(kit) {
  return Boolean(kit)
    && kit.enabled === true
    && kit.pluginEnabled === true
    && kit.storeVisible !== false
    && kit.manuallyUnavailable !== true
    && kit.missingFromPlugin !== true
    && kit.forSale === true
    && kit.pluginForSale === true
    && Number.isSafeInteger(kit.priceCents)
    && kit.priceCents > 0;
}

function withWeeklyStock(kits, snapshot) {
  return kits.map(kit => {
    if (isPermanentBackpackProduct(kit)) return kit;
    const current = snapshot.items?.[kit.id];
    const weeklyLimit = Number.isInteger(current?.limit) ? current.limit : snapshot.limit || 10;
    return {
      ...kit,
      weeklyRemaining: Number.isInteger(current?.remaining) ? current.remaining : weeklyLimit,
      weeklyLimit,
      weeklyWeekStart: snapshot.weekStart
    };
  });
}

function makeCatalogComponents(kits, page = 0) {
  const pageSize = Math.min(25, Math.max(1, Number(CONFIG.shop.maxKits) || 25));
  const totalPages = Math.max(1, Math.ceil(filterAvailableShopKits(kits).length / pageSize));
  const components = [makeCatalogMenu(kits, page)];
  const pagination = makeCatalogPaginationRow(page, totalPages);
  if (pagination) components.push(pagination);
  return components;
}

function makeKitAdminComponents(kits, page = 0) {
  const totalPages = Math.max(1, Math.ceil(kits.length / 25));
  const components = [makeKitAdminMenu(kits, page)];
  const pagination = makeKitAdminPaginationRow(page, totalPages);
  if (pagination) components.push(pagination);
  components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('kit:store-image')
      .setLabel('Configurar imagem da loja')
      .setStyle(ButtonStyle.Secondary)
  ));
  return components;
}

async function withCurrentStock(guildId, kits) {
  const hasWeeklyKit = kits.some(kit =>
    !isPermanentBackpackProduct(kit) && isKitPurchasable(kit)
  );
  if (!hasWeeklyKit) return kits;
  const snapshot = await measureInteractionStage('consulta de estoque semanal', () => getWeeklyKitStock(guildId));
  return kits.map(kit => isPermanentBackpackProduct(kit)
    ? kit
    : withWeeklyStock([kit], snapshot)[0]);
}


function catalogPromptText(kits) {
  if (!kits.length) {
    return 'Nenhum kit está disponível no momento. A loja está sendo atualizada; tente novamente em instantes.';
  }
  const hasWeeklyKits = kits.some(kit =>
    !isPermanentBackpackProduct(kit) && isKitPurchasable(kit)
  );
  const hasBackpack = kits.some(kit =>
    isPermanentBackpackProduct(kit) && isKitPurchasable(kit)
  );
  const notes = [];
  if (hasWeeklyKits) notes.push('Kits comuns têm até 10 unidades por semana; o estoque reinicia domingo às 00:00 (horário de Brasília).');
  if (hasBackpack) notes.push('A mochila é permanente e pode ser concedida uma única vez por jogador; o servidor verifica a propriedade antes de aprovar a concessão.');
  return notes.length ? CONFIG.shop.catalogPrompt + '\n\n' + notes.join('\n') : CONFIG.shop.catalogPrompt;
}

function weeklyStockErrorMessage(error) {
  console.error('[Asthen Stock] Não foi possível consultar o estoque semanal:', error);
  return 'Não consegui confirmar o estoque deste kit agora. Tente novamente em instantes; seu pedido não foi concluído.';
}

function replyPrivate(interaction, content, components = [], embeds = []) {
  const payload = { content, components, embeds, flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}

async function measureInteractionStage(label, task, thresholdMs = 500) {
  const startedAt = Date.now();
  try {
    return await task();
  } finally {
    const elapsedMs = Date.now() - startedAt;
    if (process.env.ASTHEN_VERBOSE_PERFORMANCE === '1' && elapsedMs >= thresholdMs) {
      console.info('[Performance] ' + label + ': ' + elapsedMs + ' ms.');
    }
  }
}

async function fetchTextChannel(guild, channelId) {
  if (!channelId) return null;
  return measureInteractionStage('consulta de canal no Discord', async () => {
    const channel = guild.channels.cache.get(channelId)
      ?? await guild.channels.fetch(channelId).catch(() => null);
    return channel?.isTextBased() && typeof channel.send === 'function' ? channel : null;
  });
}
function getActionTicketChannelId(interaction) {
  const customId = String(interaction?.customId || '');
  const candidate = customId.split(':').at(-1);
  return /^\d{17,20}$/.test(candidate) ? candidate : interaction?.channelId;
}

async function findExistingOrderStaffPanel(ordersChannel, ticket) {
  if (ticket.staffPanelMessageId && ordersChannel.messages?.fetch) {
    try {
      const saved = await ordersChannel.messages.fetch(ticket.staffPanelMessageId);
      if (isStoredOrderStaffPanelMessage(saved, ticket)) {
        return { message: saved, duplicateCount: 1 };
      }
    } catch (error) {
      const code = Number(error?.code ?? error?.rawError?.code);
      if (code !== 10008 && code !== 10003 && error?.status !== 404) throw error;
    }
  }

  if (!ordersChannel.messages?.fetch) return { message: null, duplicateCount: 0 };
  const recent = await ordersChannel.messages.fetch({ limit: 100 });
  const matches = Array.from(recent.values()).filter(message => isOrderStaffPanelMessage(message, ticket));
  if (matches.length > 1) {
    console.warn('[Asthen Orders] Foram encontrados ' + matches.length +
      ' painéis do mesmo pedido em #pedidos; somente o painel identificado será atualizado (' +
      ticket.channelId + ').');
  }
  return { message: matches[0] || null, duplicateCount: matches.length };
}

async function makeOrderStaffPanelPayload(guild, ticket, {
  state = 'pending',
  detail = '',
  retryMode = 'new'
} = {}) {
  const ticketChannel = await fetchTextChannel(guild, ticket.channelId);
  const freeOfCharge = Number(ticket.kitPriceCents) === 0;
  const deliveryStatus = String(ticket.deliveryStatus || '');
  const finalDeliveryFailures = new Set([
    'PLAYER_OFFLINE', 'PLATFORM_MISMATCH', 'PLATFORM_UNVERIFIABLE',
    'KIT_NOT_FOUND', 'KIT_DISABLED', 'INVENTORY_FULL', 'DELIVERY_DISABLED',
    'KIT_CORRUPT', 'INVALID_REQUEST', 'BACKPACK_UNAVAILABLE'
  ]);
  const bridgeJob = getBridgeJob(ticket.deliveryRequestId || '');
  const pluginFinalTimeout = deliveryStatus === 'TIMEOUT'
    && (ticket.deliveryPluginFinal === true || bridgeJob?.result?.status === 'TIMEOUT');
  const canReleaseStock = Boolean(ticket.stockReservationId) && (
    ['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(deliveryStatus)
    || finalDeliveryFailures.has(deliveryStatus)
    || pluginFinalTimeout
  );
  const buttons = makeOrderStaffControls(
    ticket.channelId,
    state,
    freeOfCharge,
    retryMode,
    canReleaseStock,
    Boolean(ticket.stockReleasedAt)
  ).flatMap(row => row.components);
  if (ticketChannel) buttons.push(...makeChannelLinkRow(ticketChannel).components);
  return {
    embeds: [makeOrderStaffPanelEmbed(ticket, state, detail)],
    components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons.slice(0, 5))] : [],
    allowedMentions: { users: [], roles: [] }
  };
}

async function findOrderStaffPanelContext(guild, ticket) {
  const config = getGuildConfig(ticket.guildId || guild.id);
  const ordersChannel = await fetchTextChannel(guild, config.ordersChannelId);
  if (!ordersChannel) {
    console.error('[Asthen Orders] #pedidos não está disponível para identificar o painel do pedido ' + ticket.channelId + '.');
    return null;
  }
  return { ordersChannel, ...(await findExistingOrderStaffPanel(ordersChannel, ticket)) };
}

export async function refreshOrderStaffPanel(guild, ticket, options = {}) {
  const context = await findOrderStaffPanelContext(guild, ticket);
  if (!context) {
    updateTicket(ticket.channelId, { staffPanelMissing: true });
    return false;
  }
  if (!context.message) {
    updateTicket(ticket.channelId, { staffPanelMissing: true });
    console.warn('[Asthen Orders] O painel existente do pedido ' + ticket.channelId +
      ' não foi encontrado. Nenhuma cópia será criada durante a atualização.');
    return false;
  }
  await context.message.edit(await makeOrderStaffPanelPayload(guild, ticket, options));
  updateTicket(ticket.channelId, {
    staffPanelMessageId: context.message.id,
    staffPanelMissing: false
  });
  return true;
}

async function ensureOrderStaffPanel(guild, ticket, options = {}) {
  const context = await findOrderStaffPanelContext(guild, ticket);
  if (!context) return false;
  const payload = await makeOrderStaffPanelPayload(guild, ticket, options);
  // Usado somente na abertura de um pedido novo. A busca anterior torna a
  // criação idempotente caso o processo repita a mesma operação.
  const message = context.message || await context.ordersChannel.send(payload);
  if (context.message) await message.edit(payload);
  updateTicket(ticket.channelId, {
    staffPanelMessageId: message.id,
    staffPanelMissing: false,
    staffPanelPending: false
  });
  return true;
}

async function refreshPublishedShopPanel(guild, guildId) {
  const config = getGuildConfig(guildId);
  if (!config.shopPanelChannelId) return null;
  try {
    const channel = await fetchTextChannel(guild, config.shopPanelChannelId);
    if (!channel) return false;
    if (!config.shopPanelMessageId) return true;
    const message = await channel.messages.fetch(config.shopPanelMessageId).catch(() => null);
    if (!message || message.author?.id !== guild.client?.user?.id) return false;
    await message.edit(makeShopPanel(config));
    return true;
  } catch (error) {
    console.error('[Asthen] Não foi possível localizar o painel da loja:', error.message);
    return false;
  }
}
function shopPanelRefreshNotice(refreshed) {
  return refreshed === false
    ? '\nNão consegui atualizar automaticamente a mensagem do canal #kits. Confira as permissões de envio e histórico do bot nesse canal.'
    : '';
}




function makeKitEditModal(kit, field) {
  const fields = {
    displayName: { title: 'Nome na loja', label: 'Nome que o cliente verá', placeholder: 'Ex.: Kit do Guerreiro', max: 80, style: TextInputStyle.Short },
    description: { title: 'Descrição do kit', label: 'Descrição exibida na loja', placeholder: 'Explique brevemente o que o kit oferece', max: 800, style: TextInputStyle.Paragraph },
    imageUrl: { title: 'Imagem do kit', label: 'Link HTTPS da imagem', placeholder: 'https://.../imagem.png', max: 500, style: TextInputStyle.Short }
  };
  const config = fields[field];
  if (!config) throw new Error('Campo de edição desconhecido.');

  const input = new TextInputBuilder()
    .setCustomId('value')
    .setLabel(config.label)
    .setPlaceholder(config.placeholder)
    .setStyle(config.style)
    .setMaxLength(config.max)
    .setRequired(field !== 'imageUrl' && field !== 'description');

  const current = String(kit[field] || '');
  if (current) input.setValue(current.slice(0, config.max));

  return new ModalBuilder()
    .setCustomId('kit:edit-modal:' + field + ':' + kit.id)
    .setTitle(config.title)
    .addComponents(new ActionRowBuilder().addComponents(input));
}


function makeShopImageModal(currentImage = '') {
  const input = new TextInputBuilder()
    .setCustomId('value')
    .setLabel('Link HTTPS da imagem de capa')
    .setPlaceholder('https://.../banner.png')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(500)
    .setRequired(false);
  if (currentImage) input.setValue(String(currentImage).slice(0, 500));
  return new ModalBuilder()
    .setCustomId('kit:edit-modal:shop-image')
    .setTitle('Imagem da loja Coin MC')
    .addComponents(new ActionRowBuilder().addComponents(input));
}

function couponUsageCount(coupon) {
  return (coupon.uses || []).filter(use => use.status === 'redeemed').length;
}

function couponDisplayValue(coupon) {
  return coupon.type === 'percent'
    ? coupon.value + '%'
    : formatCouponBrlCents(coupon.value);
}

function couponExpiryLabel(coupon) {
  if (!coupon.expiresAt) return 'Sem vencimento';
  const timestamp = Math.floor(Date.parse(coupon.expiresAt) / 1000);
  return Number.isFinite(timestamp)
    ? '<t:' + timestamp + ':F> · <t:' + timestamp + ':R>'
    : 'Validade inválida';
}

function couponStatusLabel(coupon, now = Date.now()) {
  if (coupon.deletedAt) return 'excluído';
  if (coupon.active !== true) return 'inativo';
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) <= now) return 'expirado';
  return 'ativo';
}

function makeCouponPanelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('coupon-admin:create')
      .setLabel('Criar cupom')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('coupon-admin:list')
      .setLabel('Ver cupons')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('coupon-admin:history-list')
      .setLabel('Histórico')
      .setStyle(ButtonStyle.Secondary)
  );
}

function makeCouponBackRow(customId = 'coupon-admin:back') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(customId)
      .setLabel('Voltar')
      .setStyle(ButtonStyle.Secondary)
  );
}

function makeCouponSelectRow(coupons, customId, placeholder) {
  const options = coupons.slice(0, 25).map(coupon => {
    const uses = couponUsageCount(coupon);
    const limit = coupon.maxUses === null || coupon.maxUses === undefined
      ? uses + '/∞ usos'
      : uses + '/' + coupon.maxUses + ' usos';
    const description = couponDisplayValue(coupon) + ' · ' +
      couponStatusLabel(coupon) + ' · ' + limit;
    return {
      label: coupon.code.slice(0, 100),
      description: description.slice(0, 100),
      value: coupon.code
    };
  });
  if (!options.length) return null;
  const menu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder(placeholder)
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(options);
  return new ActionRowBuilder().addComponents(menu);
}

function couponPanelText() {
  return [
    '**Cupons da loja Coin MC**',
    'Crie códigos de desconto, acompanhe os usos ou exclua um cupom.',
    '',
    'Informe o desconto como **10%** ou **R$ 5,00**.',
    'A validade é uma duração a partir da criação: **12h**, **7d**, **2 semanas** ou **sem prazo**.',
    'O limite de usos é opcional.'
  ].join('\n');
}

function couponDetailsText(coupon) {
  const uses = couponUsageCount(coupon);
  const limit = coupon.maxUses === null || coupon.maxUses === undefined
    ? uses + ' · ilimitado'
    : uses + ' de ' + coupon.maxUses;
  return [
    '**Cupom ' + coupon.code + '**',
    'Desconto: **' + couponDisplayValue(coupon) + '**',
    'Estado: ' + couponStatusLabel(coupon),
    'Validade: ' + couponExpiryLabel(coupon),
    'Usos: ' + limit,
    coupon.deletedAt
      ? 'Este código foi excluído e não pode mais ser aplicado. O histórico foi preservado.'
      : 'Escolha uma ação abaixo.'
  ].join('\n');
}

function makeCouponDetailRow(coupon) {
  const buttons = [
    new ButtonBuilder()
      .setCustomId('coupon-admin:history:' + coupon.code)
      .setLabel('Ver usos')
      .setStyle(ButtonStyle.Secondary)
  ];
  if (!coupon.deletedAt) {
    buttons.push(new ButtonBuilder()
      .setCustomId('coupon-admin:delete:' + coupon.code)
      .setLabel('Excluir cupom')
      .setStyle(ButtonStyle.Danger));
  }
  buttons.push(new ButtonBuilder()
    .setCustomId('coupon-admin:list')
    .setLabel('Voltar')
    .setStyle(ButtonStyle.Secondary));
  return new ActionRowBuilder().addComponents(buttons);
}

function makeCouponCreateModal() {
  const code = new TextInputBuilder()
    .setCustomId('code')
    .setLabel('Código do cupom')
    .setPlaceholder('Ex.: COIN10')
    .setMinLength(3)
    .setMaxLength(24)
    .setRequired(true)
    .setStyle(TextInputStyle.Short);
  const discount = new TextInputBuilder()
    .setCustomId('discount')
    .setLabel('Desconto')
    .setPlaceholder('10% ou R$ 5,00')
    .setMaxLength(20)
    .setRequired(true)
    .setStyle(TextInputStyle.Short);
  const duration = new TextInputBuilder()
    .setCustomId('duration')
    .setLabel('Validade')
    .setPlaceholder('12h, 7d, 2 semanas ou sem prazo')
    .setMaxLength(24)
    .setRequired(false)
    .setStyle(TextInputStyle.Short);
  const limit = new TextInputBuilder()
    .setCustomId('limit')
    .setLabel('Limite de usos (opcional)')
    .setPlaceholder('Ex.: 50 · deixe vazio para ilimitado')
    .setMaxLength(10)
    .setRequired(false)
    .setStyle(TextInputStyle.Short);
  return new ModalBuilder()
    .setCustomId('coupon-admin:create-submit')
    .setTitle('Criar cupom')
    .addComponents(
      new ActionRowBuilder().addComponents(code),
      new ActionRowBuilder().addComponents(discount),
      new ActionRowBuilder().addComponents(duration),
      new ActionRowBuilder().addComponents(limit)
    );
}

function parseCouponDiscountInput(input) {
  const raw = String(input || '').trim();
  if (/%$/.test(raw)) {
    const percent = Number(raw.slice(0, -1).trim().replace(',', '.'));
    if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
      throw new Error('O percentual precisa ser um número inteiro entre 1% e 100%.');
    }
    return { type: 'percent', value: percent };
  }
  let amount = raw.replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (amount.includes(',')) {
    amount = amount.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(amount)) {
    amount = amount.replace(/\./g, '');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
    throw new Error('Use um desconto percentual (10%) ou em reais (R$ 5,00).');
  }
  const cents = Math.round(Number(amount) * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 99999999) {
    throw new Error('O valor fixo precisa estar entre R$ 0,01 e R$ 999.999,99.');
  }
  return { type: 'fixed', value: cents };
}

function parseCouponLimitInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) {
    throw new Error('O limite precisa ser um número inteiro entre 1 e 1.000.000.');
  }
  return value;
}

async function showCouponPanel(interaction, update = false) {
  const payload = {
    content: couponPanelText(),
    embeds: [],
    components: [makeCouponPanelRow()]
  };
  return update
    ? interaction.update(payload)
    : replyPrivate(interaction, payload.content, payload.components);
}

async function showCouponList(interaction, includeDeleted = false) {
  const coupons = listCoupons(interaction.guildId, { includeDeleted });
  const title = includeDeleted ? '**Histórico de cupons**' : '**Cupons cadastrados**';
  if (!coupons.length) {
    return interaction.update({
      content: title + '\n' + (includeDeleted
        ? 'Ainda não há histórico de cupons.'
        : 'Nenhum cupom ativo cadastrado. Use **Criar cupom** para adicionar um.'),
      embeds: [],
      components: [makeCouponBackRow()]
    });
  }
  const lines = coupons.slice(0, 15).map(coupon => {
    const uses = couponUsageCount(coupon);
    const max = coupon.maxUses === null || coupon.maxUses === undefined
      ? 'ilimitado'
      : String(coupon.maxUses);
    return '• **' + coupon.code + '** · ' + couponDisplayValue(coupon) +
      ' · ' + couponStatusLabel(coupon) + ' · ' + uses + '/' + max +
      ' usos · ' + (coupon.expiresAt ? couponExpiryLabel(coupon) : 'sem validade');
  });
  const selectRow = makeCouponSelectRow(
    coupons,
    includeDeleted ? 'coupon-admin:history-select' : 'coupon-admin:manage-select',
    includeDeleted ? 'Selecione um cupom para ver os usos' : 'Selecione um cupom para gerenciar'
  );
  const components = [];
  if (selectRow) components.push(selectRow);
  components.push(makeCouponBackRow());
  return interaction.update({
    content: title + ' · ' + coupons.length + '\n' + lines.join('\n'),
    embeds: [],
    components
  });
}

async function showCouponHistory(interaction, code) {
  let uses;
  let normalized;
  try {
    normalized = normalizeCouponCode(code);
    uses = listCouponUses(interaction.guildId, normalized);
  } catch (error) {
    return interaction.update({
      content: error.message || 'Código inválido.',
      embeds: [],
      components: [makeCouponBackRow()]
    });
  }
  if (uses === null) {
    return interaction.update({
      content: 'Não encontrei esse cupom neste servidor.',
      embeds: [],
      components: [makeCouponBackRow()]
    });
  }
  const lines = uses.slice(0, 15).map(use => {
    const date = use.redeemedAt
      ? new Date(use.redeemedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
      : 'data indisponível';
    const order = use.ticketId ? ' · <#' + use.ticketId + '>' : '';
    return '<@' + use.userId + '> · desconto ' + formatCouponBrlCents(use.discountCents) +
      ' · ' + date + order;
  });
  return interaction.update({
    content: '**Histórico de ' + normalized + ' · ' + uses.length + ' uso(s)**\n' +
      (lines.length ? lines.join('\n') : 'Este cupom ainda não foi utilizado.'),
    embeds: [],
    components: [makeCouponBackRow('coupon-admin:history-list-back')],
    allowedMentions: { parse: [] }
  });
}

async function handleCouponSelection(interaction) {
  const code = interaction.values[0];
  if (interaction.customId === 'coupon-admin:history-select') {
    return showCouponHistory(interaction, code);
  }
  const coupon = getCoupon(interaction.guildId, code);
  if (!coupon) {
    return interaction.update({
      content: 'Esse cupom não existe mais. Atualize a lista e tente novamente.',
      embeds: [],
      components: [makeCouponBackRow('coupon-admin:list')]
    });
  }
  return interaction.update({
    content: couponDetailsText(coupon),
    embeds: [],
    components: [makeCouponDetailRow(coupon)]
  });
}

async function handleCouponAdminButton(interaction) {
  const id = interaction.customId;
  if (id === 'coupon-admin:create') return interaction.showModal(makeCouponCreateModal());
  if (id === 'coupon-admin:list') return showCouponList(interaction, false);
  if (id === 'coupon-admin:history-list' || id === 'coupon-admin:history-list-back') {
    return showCouponList(interaction, true);
  }
  if (id === 'coupon-admin:back') return showCouponPanel(interaction, true);
  if (id === 'coupon-admin:delete-cancel') return showCouponList(interaction, false);

  if (id.startsWith('coupon-admin:delete-confirm:')) {
    const code = id.slice('coupon-admin:delete-confirm:'.length);
    let coupon;
    try {
      coupon = deleteCoupon(interaction.guildId, code, interaction.user.id);
    } catch (error) {
      return interaction.update({
        content: error.message || 'Não foi possível excluir o cupom.',
        embeds: [],
        components: [makeCouponBackRow('coupon-admin:list')]
      });
    }
    return interaction.update({
      content: coupon
        ? '**Cupom excluído.** ' + coupon.code +
          ' não pode mais ser aplicado. Os resgates anteriores foram preservados no histórico.'
        : 'Não encontrei esse cupom neste servidor.',
      embeds: [],
      components: [makeCouponBackRow('coupon-admin:list')]
    });
  }
  if (id.startsWith('coupon-admin:delete:')) {
    const code = id.slice('coupon-admin:delete:'.length);
    const coupon = getCoupon(interaction.guildId, code);
    if (!coupon || coupon.deletedAt) {
      return interaction.update({
        content: 'Esse cupom não está disponível para exclusão.',
        embeds: [],
        components: [makeCouponBackRow('coupon-admin:list')]
      });
    }
    return interaction.update({
      content: '**Excluir o cupom ' + coupon.code + '?**\nEle deixará de funcionar imediatamente. O histórico dos usos será preservado.',
      embeds: [],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('coupon-admin:delete-confirm:' + coupon.code)
          .setLabel('Confirmar exclusão')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('coupon-admin:delete-cancel')
          .setLabel('Cancelar')
          .setStyle(ButtonStyle.Secondary)
      )]
    });
  }
  if (id.startsWith('coupon-admin:history:')) {
    return showCouponHistory(interaction, id.slice('coupon-admin:history:'.length));
  }
  if (id === 'coupon-admin:history-back') return showCouponPanel(interaction, true);
  return replyPrivate(interaction, 'Esta ação de cupom não é mais válida.');
}

async function handleCouponCreateSubmit(interaction) {
  const code = interaction.fields.getTextInputValue('code');
  const discountInput = interaction.fields.getTextInputValue('discount');
  const duration = interaction.fields.getTextInputValue('duration');
  const limitInput = interaction.fields.getTextInputValue('limit');
  try {
    const discount = parseCouponDiscountInput(discountInput);
    const coupon = createCoupon(interaction.guildId, {
      code,
      ...discount,
      expiresAt: resolveCouponExpiry(duration),
      maxUses: parseCouponLimitInput(limitInput),
      createdBy: interaction.user.id
    });
    return replyPrivate(interaction, [
      '**Cupom criado com sucesso**',
      'Código: **' + coupon.code + '**',
      'Desconto: **' + couponDisplayValue(coupon) + '**',
      'Validade: ' + couponExpiryLabel(coupon),
      'Limite: ' + (coupon.maxUses === null ? 'ilimitado' : coupon.maxUses + ' usos'),
      '',
      'O cupom já pode ser usado na loja.'
    ].join('\n'), [makeCouponBackRow()]);
  } catch (error) {
    return replyPrivate(interaction, error.message || 'Não foi possível criar o cupom.', [makeCouponBackRow()]);
  }
}

async function handleCouponCommand(interaction) {
  if (!isAdministrator(interaction)) {
    return replyPrivate(interaction, 'Somente membros com a permissão Administrador no Discord podem gerenciar cupons.');
  }
  return showCouponPanel(interaction);
}


async function handleKitCommand(interaction) {
  if (!isAdministrator(interaction)) {
    return replyPrivate(interaction, 'Somente administradores podem configurar os kits.');
  }
  if (interaction.options.getSubcommand() !== 'configurar') {
    return replyPrivate(interaction, 'Use /kit configurar.');
  }
  const pluginKits = getGuildConfig(interaction.guildId).kits.filter(kit => kit.pluginManaged === true);
  if (!pluginKits.length) {
    return replyPrivate(interaction, 'Nenhum kit foi sincronizado ainda. Crie os kits no Minecraft e confira /minecraft status.');
  }
  return interaction.reply({
    content: 'Configuração da loja Coin MC · edite nome, descrição e imagem de cada kit, ou defina a imagem de identidade da loja.',
    components: makeKitAdminComponents(pluginKits, 0),
    flags: MessageFlags.Ephemeral
  });
}

async function handleKitAdminPage(interaction, requestedPage) {
  if (!isAdministrator(interaction)) {
    return replyPrivate(interaction, 'Somente administradores podem editar kits.');
  }
  if (!Number.isInteger(requestedPage) || requestedPage < 0) {
    return replyPrivate(interaction, 'Página inválida. Abra /kit configurar novamente.');
  }
  const kits = getGuildConfig(interaction.guildId).kits.filter(kit => kit.pluginManaged === true);
  const totalPages = Math.max(1, Math.ceil(kits.length / 25));
  if (!kits.length || requestedPage >= totalPages) {
    return replyPrivate(interaction, 'Esta página não existe mais. Abra /kit configurar novamente.');
  }
  return interaction.update({
    content: 'Selecione um kit sincronizado do Minecraft para editar.',
    embeds: [],
    components: makeKitAdminComponents(kits, requestedPage)
  });
}

async function handleKitAdminSelection(interaction) {
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem editar kits.');
  const kitId = interaction.values[0];
  const kit = getGuildConfig(interaction.guildId).kits.find(item => item.id === kitId && item.pluginManaged === true);
  if (!kit) return replyPrivate(interaction, 'Este kit não está mais sincronizado. Confira /minecraft status.');
  return interaction.update({
    content: 'Kit selecionado: **' + String(kit.displayName || makeKitDisplayName(kit.name)) + '**. Escolha o que deseja editar.',
    embeds: [makeKitPreviewEmbed(kit)],
    components: [makeKitEditFieldMenu(kit)]
  });
}

async function handleKitEditFieldSelection(interaction) {
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem editar kits.');
  const kitId = interaction.customId.split(':')[2];
  const field = interaction.values[0];
  const kit = getGuildConfig(interaction.guildId).kits.find(item => item.id === kitId && item.pluginManaged === true);
  if (!kit) return replyPrivate(interaction, 'Este kit não está mais sincronizado com o Minecraft.');

  if (field === 'removeFromStore') {
    if (kit.storeVisible === false) return replyPrivate(interaction, 'Este kit já está fora da loja.');
    return interaction.update({
      content: 'Confirme a exclusão de **' + String(kit.displayName || makeKitDisplayName(kit.name)) + '** da loja do Discord.\n\nIsso não apaga o kit do Minecraft nem do Plugin-ASTHEN. Ele apenas deixa de aparecer no catálogo e não aceitará novos pedidos pela loja.',
      embeds: [makeKitPreviewEmbed(kit)],
      components: [makeKitStoreDeleteControls(kit)]
    });
  }

  if (field === 'restoreFromStore') {
    if (kit.storeVisible !== false) return replyPrivate(interaction, 'Este kit já aparece na loja.');
    await interaction.deferUpdate();
    const updated = updateKit(interaction.guildId, kitId, { storeVisible: true });
    if (!updated) return interaction.editReply({ content: 'Não foi possível recolocar o kit na loja.', embeds: [], components: [] });
    const refreshed = await refreshPublishedShopPanel(interaction.guild, interaction.guildId);
    return interaction.editReply({
      content: 'Kit recolocado no catálogo do Discord.' + shopPanelRefreshNotice(refreshed),
      embeds: [makeKitPreviewEmbed(updated)],
      components: [makeKitEditFieldMenu(updated)]
    });
  }

  if (!['displayName', 'description', 'imageUrl'].includes(field)) {
    return replyPrivate(interaction, 'Campo de edição inválido.');
  }
  return interaction.showModal(makeKitEditModal(kit, field));
}

async function handleKitStoreDeleteConfirm(interaction) {
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem excluir kits da loja.');
  const kitId = interaction.customId.split(':').at(-1);
  const kit = getGuildConfig(interaction.guildId).kits.find(item => item.id === kitId && item.pluginManaged === true);
  if (!kit) return replyPrivate(interaction, 'Este kit não está mais sincronizado com o Minecraft.');
  if (kit.storeVisible === false) return replyPrivate(interaction, 'Este kit já foi retirado da loja.');

  await interaction.deferUpdate();
  const updated = updateKit(interaction.guildId, kitId, { storeVisible: false });
  if (!updated) return interaction.editReply({ content: 'Não foi possível retirar o kit da loja.', embeds: [], components: [] });
  const refreshed = await refreshPublishedShopPanel(interaction.guild, interaction.guildId);
  return interaction.editReply({
    content: 'Kit retirado da loja do Discord. Ele continua cadastrado no Minecraft/Plugin-ASTHEN e pode ser recolocado pelo menu de edição.' + shopPanelRefreshNotice(refreshed),
    embeds: [makeKitPreviewEmbed(updated)],
    components: [makeKitEditFieldMenu(updated)]
  });
}

async function handleKitStoreDeleteCancel(interaction) {
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem editar kits.');
  const kitId = interaction.customId.split(':').at(-1);
  const kit = getGuildConfig(interaction.guildId).kits.find(item => item.id === kitId && item.pluginManaged === true);
  if (!kit) return replyPrivate(interaction, 'Este kit não está mais sincronizado com o Minecraft.');
  return interaction.update({
    content: 'Exclusão cancelada. O kit continua na loja.',
    embeds: [makeKitPreviewEmbed(kit)],
    components: [makeKitEditFieldMenu(kit)]
  });
}

async function handleKitEditModal(interaction) {
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem editar kits.');
  if (interaction.customId === 'kit:edit-modal:shop-image') {
    const value = interaction.fields.getTextInputValue('value').trim();
    const imageUrl = normalizeImageUrl(value);
    if (value && !imageUrl) return replyPrivate(interaction, 'A imagem da loja precisa ser um link HTTPS válido.');
    updateGuildConfig(interaction.guildId, { shopBannerImageUrl: imageUrl });
    const refreshed = await refreshPublishedShopPanel(interaction.guild, interaction.guildId);
    return interaction.reply({
      content: 'Imagem da loja atualizada.' + shopPanelRefreshNotice(refreshed),
      embeds: makeShopPanel(getGuildConfig(interaction.guildId)).embeds,
      flags: MessageFlags.Ephemeral
    });
  }
  const [, , field, kitId] = interaction.customId.split(':');
  const current = getGuildConfig(interaction.guildId).kits.find(item => item.id === kitId && item.pluginManaged === true);
  if (!current) return replyPrivate(interaction, 'Este kit não está mais no catálogo.');

  const value = interaction.fields.getTextInputValue('value').trim();
  const changes = {};

  if (field === 'displayName') {
    if (value.length < 2) return replyPrivate(interaction, 'O nome exibido precisa ter pelo menos 2 caracteres.');
    changes.displayName = value;
  } else if (field === 'description') {
    changes.description = value;
  } else if (field === 'imageUrl') {
    const imageUrl = normalizeImageUrl(value);
    if (value && !imageUrl) return replyPrivate(interaction, 'A imagem precisa ser um link HTTPS válido.');
    changes.imageUrl = imageUrl || '';
  } else {
    return replyPrivate(interaction, 'Campo de edição inválido.');
  }

  const updated = updateKit(interaction.guildId, kitId, changes);
  return interaction.reply({
    content: 'Informação do kit atualizada. Você pode selecionar outro campo para editar.',
    embeds: updated ? [makeKitPreviewEmbed(updated)] : [],
    components: updated ? [makeKitEditFieldMenu(updated)] : [],
    flags: MessageFlags.Ephemeral
  });
}

function makeMinecraftNickModal(customId, currentNick = '') {
  const input = new TextInputBuilder()
    .setCustomId('minecraft-nick')
    .setLabel('Nick do Minecraft')
    .setPlaceholder('Digite seu nick exatamente como aparece no servidor')
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(32)
    .setRequired(true);

  if (currentNick) input.setValue(currentNick);

  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle('Nick Minecraft')
    .addComponents(new ActionRowBuilder().addComponents(input));
}


async function openCatalog(interaction) {
  const player = getInteractionPlayerRegistration(interaction);

  // Acknowledge the Discord interaction before channel lookups or the Supabase stock request.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const catalogKits = getShopKits(interaction.guildId);
  if (!catalogKits.length) {
    return interaction.editReply({ content: 'A loja ainda não recebeu kits do servidor.' });
  }
  const existing = findOpenTicket(interaction.guildId, interaction.user.id, 'shop');
  if (existing) {
    const channel = await fetchTextChannel(interaction.guild, existing.channelId);
    if (channel) {
      return interaction.editReply({
        content: 'Você já tem um pedido em andamento. Continue a conversa no canal existente.',
        components: [makeChannelLinkRow(channel)],
        embeds: []
      });
    }
  }

  let stockedKits;
  try {
    stockedKits = await withCurrentStock(interaction.guildId, catalogKits);
  } catch (error) {
    return interaction.editReply({ content: weeklyStockErrorMessage(error) });
  }

  const existingDraft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (existingDraft) {
    const currentKit = stockedKits.find(kit => kit.id === existingDraft.kit?.id);
    if (currentKit) {
      existingDraft.kit = { ...existingDraft.kit, ...currentKit };
      existingDraft.minecraftNick = existingDraft.minecraftNick || player?.minecraft_nick || null;
      existingDraft.platform = ['java', 'bedrock'].includes(existingDraft.platform) ? existingDraft.platform : null;
      existingDraft.stage = 'review';
      existingDraft.revision = randomUUID().slice(0, 8);
      savePurchaseDraft(interaction.guildId, interaction.user.id, existingDraft);
      return interaction.editReply({
        content: 'Seu pedido está pronto para continuar. Confira os dados antes de finalizar.',
        embeds: [makePurchaseReviewEmbed(existingDraft)],
        components: [makePurchaseReviewControls(existingDraft)]
      });
    }
    deletePurchaseDraft(interaction.guildId, interaction.user.id);
  }

  return interaction.editReply({
    content: catalogPromptText(stockedKits),
    components: makeCatalogComponents(stockedKits, 0),
    embeds: []
  });
}
async function continuePurchase(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision || draft.stage !== 'platform') {
    return replyPrivate(interaction, 'Esta etapa da compra ficou desatualizada. Abra a loja novamente.');
  }
  if (!['java', 'bedrock'].includes(draft.platform)) {
    return replyPrivate(interaction, 'Selecione Java ou Bedrock antes de continuar.');
  }
  draft.stage = 'review';
  draft.revision = randomUUID().slice(0, 8);
  savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
  return confirmPurchase(interaction, draft.revision);
}

async function beginPurchaseWithKit(interaction, kitId, updateExistingMessage = false) {
  const config = getGuildConfig(interaction.guildId);
  const kit = config.kits.find(item => item.id === kitId);

  const player = getInteractionPlayerRegistration(interaction);
  if (!isKitPurchasable(kit)) {
    return replyPrivate(interaction, 'Este kit está indisponível para compra. Ele continua no catálogo para consulta.');
  }

  // Components must be acknowledged before the weekly stock request reaches Supabase.
  if (updateExistingMessage) await interaction.deferUpdate();
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let stockedKit = kit;
  if (!isPermanentBackpackProduct(kit)) {
    let stockSnapshot;
    try {
      stockSnapshot = await getWeeklyKitStock(interaction.guildId);
    } catch (error) {
      return interaction.editReply({ content: weeklyStockErrorMessage(error), embeds: [], components: [] });
    }
    stockedKit = withWeeklyStock([kit], stockSnapshot)[0];
    if (stockedKit.weeklyRemaining <= 0) {
      return interaction.editReply({
        content: 'As 10 unidades deste kit já foram reservadas nesta semana. O estoque volta no domingo às 00:00 (horário de Brasília).',
        embeds: [],
        components: []
      });
    }
  }

  const existing = findOpenTicket(interaction.guildId, interaction.user.id, 'shop');
  if (existing) {
    const channel = await fetchTextChannel(interaction.guild, existing.channelId);
    if (channel) {
      return interaction.editReply({
        content: 'Você já tem um pedido aberto.',
        components: [makeChannelLinkRow(channel)],
        embeds: []
      });
    }
  }

  const draft = {
    kit: {
      id: stockedKit.id,
      name: stockedKit.name,
      displayName: stockedKit.displayName || makeKitDisplayName(stockedKit.name),
      price: stockedKit.price,
      priceCents: stockedKit.priceCents,
      description: stockedKit.description,
      itemCount: stockedKit.itemCount,
      imageUrl: stockedKit.imageUrl || '',
      weeklyRemaining: stockedKit.weeklyRemaining,
      weeklyLimit: stockedKit.weeklyLimit,
      weeklyWeekStart: stockedKit.weeklyWeekStart
    },
    minecraftNick: player?.minecraft_nick || null,
    platform: null,
    stage: 'platform',
    revision: randomUUID().slice(0, 8)
  };
  savePurchaseDraft(interaction.guildId, interaction.user.id, draft);

  return interaction.editReply({
    content: 'Escolha Minecraft Java ou Bedrock. No Bedrock, o prefixo + será aplicado automaticamente.',
    embeds: [makePurchaseReviewEmbed(draft)],
    components: makePlatformControls(draft)
  });
}
async function handleCatalogPage(interaction, requestedPage) {
  if (!Number.isInteger(requestedPage) || requestedPage < 0) {
    return replyPrivate(interaction, 'Página de catálogo inválida. Abra a loja novamente.');
  }

  // Acknowledge the component before waiting for the remote stock snapshot.
  await interaction.deferUpdate();

  const catalogKits = getShopKits(interaction.guildId);
  let stockedKits;
  try {
    stockedKits = await withCurrentStock(interaction.guildId, catalogKits);
  } catch (error) {
    return replyPrivate(interaction, weeklyStockErrorMessage(error));
  }
  const pageSize = Math.min(25, Math.max(1, Number(CONFIG.shop.maxKits) || 25));
  const totalPages = Math.max(1, Math.ceil(filterAvailableShopKits(stockedKits).length / pageSize));
  if (requestedPage >= totalPages) {
    return replyPrivate(interaction, 'Esta página não existe mais. Abra o catálogo novamente.');
  }

  const sourceIsEphemeral = interaction.message?.flags?.has?.(MessageFlags.Ephemeral) === true;
  if (!sourceIsEphemeral) {
    return interaction.message.edit(makeShopPanel(getGuildConfig(interaction.guildId), stockedKits, requestedPage));
  }
  return interaction.editReply({
    content: catalogPromptText(stockedKits),
    embeds: [],
    components: makeCatalogComponents(stockedKits, requestedPage)
  });
}

async function handleCatalogSelection(interaction) {
  const kitId = interaction.values[0];
  if (kitId === 'catalog-empty') {
    return replyPrivate(interaction, 'A loja está atualizando o catálogo. Tente novamente em instantes.');
  }
  const sourceIsEphemeral = interaction.message?.flags?.has?.(MessageFlags.Ephemeral) === true;
  return beginPurchaseWithKit(interaction, kitId, sourceIsEphemeral);
}

async function confirmSelectedKit(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision || draft.stage !== 'selected') {
    return replyPrivate(interaction, 'Esta prévia ficou desatualizada. Abra o catálogo novamente.');
  }

  const player = getInteractionPlayerRegistration(interaction);
  draft.minecraftNick = draft.minecraftNick || player?.minecraft_nick || null;
  draft.platform = ['java', 'bedrock'].includes(draft.platform) ? draft.platform : null;
  draft.stage = 'platform';
  draft.revision = randomUUID().slice(0, 8);
  savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
  return interaction.update({
    content: 'Escolha Minecraft Java ou Bedrock. No Bedrock, o prefixo + será aplicado automaticamente.',
    embeds: [makePurchaseReviewEmbed(draft)],
    components: makePlatformControls(draft)
  });
}
async function switchPurchaseKit(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision) {
    return replyPrivate(interaction, 'Esta prévia ficou desatualizada. Abra o catálogo novamente.');
  }
  const catalogKits = getShopKits(interaction.guildId);
  if (!catalogKits.length) return replyPrivate(interaction, 'A loja ainda não recebeu kits do servidor.');
  try {
    const stockedKits = await withCurrentStock(interaction.guildId, catalogKits);
    return interaction.update({
      content: catalogPromptText(stockedKits),
      embeds: [],
      components: makeCatalogComponents(stockedKits, 0)
    });
  } catch (error) {
    return replyPrivate(interaction, weeklyStockErrorMessage(error));
  }
}


async function sendOrderTicketMessage(guild, channel, user, kit, minecraftNick, platform, coupon = null) {
  const freeOfCharge = Number(kit.priceCents) === 0;
  const message = await channel.send({
    embeds: [makeOrderEmbed({ userId: user.id, kit, minecraftNick, platform, coupon })],
    files: freeOfCharge ? [] : [{ attachment: PIX_QR_IMAGE_PATH, name: PIX_QR_FILENAME }],
    components: freeOfCharge ? [] : [makePixCopyControls()],
    allowedMentions: { users: [], roles: [] }
  });
  updateTicket(channel.id, { orderMessageId: message.id });
  const ticket = getTicket(channel.id);
  let panelCreated = false;
  try {
    panelCreated = await ensureOrderStaffPanel(guild, ticket, {
      state: 'pending',
      detail: 'Novo pedido recebido. Confira o pagamento no ticket antes de aprovar.'
    });
  } catch (error) {
    console.error('[Asthen Orders] Não foi possível criar o painel interno do pedido:', error);
  }
  if (!panelCreated) {
    updateTicket(channel.id, { staffPanelPending: true });
    await message.edit({
      content: 'Seu pedido foi registrado, mas a equipe ainda não recebeu o painel de análise. **Não faça o Pix até receber uma nova orientação.**',
      embeds: [],
      attachments: [],
      components: [],
      allowedMentions: { users: [], roles: [] }
    }).catch(async error => {
      console.error('[Asthen Orders] Não foi possível suspender o cartão de pagamento:', error);
      await message.delete().catch(() => null);
    });
  } else {
    updateTicket(channel.id, { staffPanelPending: false });
  }
  return message;
}

async function setPurchasePlatform(interaction, platform, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || (requestedRevision && draft.revision !== requestedRevision)) {
    return replyPrivate(interaction, 'Esta etapa da compra ficou desatualizada. Abra a loja novamente.');
  }
  if (!['bedrock', 'java'].includes(String(platform).toLowerCase())) {
    return replyPrivate(interaction, 'Escolha Bedrock ou Java para continuar.');
  }
  draft.platform = String(platform).toLowerCase();
  draft.stage = 'platform';
  savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
  return interaction.update({
    content: 'Plataforma selecionada: ' + (draft.platform === 'java' ? 'Java' : 'Bedrock') + '. Clique em Continuar para abrir seu pedido.',
    embeds: [makePurchaseReviewEmbed(draft)],
    components: makePlatformControls(draft)
  });
}

async function forcePurchaseBedrock(interaction, requestedRevision) {
  return setPurchasePlatform(interaction, 'bedrock', requestedRevision);
}

async function cancelPurchase(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision) {
    return replyPrivate(interaction, 'Esta revisão da compra já foi atualizada. Confira a mensagem mais recente.');
  }
  deletePurchaseDraft(interaction.guildId, interaction.user.id);
  return interaction.update({
    content: 'Compra cancelada. Nenhum ticket foi aberto.',
    embeds: [],
    components: []
  });
}


function kitPriceCents(kit) {
  if (Number.isSafeInteger(kit?.priceCents) && kit.priceCents > 0) return kit.priceCents;
  const raw = String(kit?.price || '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 && amount <= 999999.99
    ? Math.round(amount * 100) : null;
}

function makeCouponModal(revision) {
  const input = new TextInputBuilder()
    .setCustomId('code')
    .setLabel('Código do cupom')
    .setPlaceholder('Ex.: COIN10')
    .setMinLength(3)
    .setMaxLength(24)
    .setRequired(true);
  return new ModalBuilder()
    .setCustomId('shop:coupon-submit:' + revision)
    .setTitle('Aplicar cupom')
    .addComponents(new ActionRowBuilder().addComponents(input));
}

async function openPurchaseCouponModal(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision || draft.stage !== 'review') {
    return replyPrivate(interaction, 'Esta tela ficou desatualizada. Abra o catálogo novamente.');
  }
  if (draft.coupon) return replyPrivate(interaction, 'Já existe um cupom aplicado. Remova-o antes de trocar o código.');
  return interaction.showModal(makeCouponModal(requestedRevision));
}

async function applyPurchaseCoupon(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision || draft.stage !== 'review') {
    return replyPrivate(interaction, 'Esta tela ficou desatualizada. Abra o catálogo novamente.');
  }
  const code = interaction.fields.getTextInputValue('code').trim();
  const subtotalCents = kitPriceCents(draft.kit);
  if (!subtotalCents) return replyPrivate(interaction, 'O preço deste kit não está disponível para aplicar um cupom.');
  const preview = previewCoupon(interaction.guildId, code, interaction.user.id, subtotalCents);
  if (!preview.ok) return replyPrivate(interaction, preview.reason || 'Não foi possível aplicar esse cupom.');

  draft.coupon = {
    code: preview.code,
    type: preview.type,
    value: preview.value,
    discountCents: preview.discountCents,
    originalPriceCents: preview.originalPriceCents,
    finalPriceCents: preview.finalPriceCents,
    discountLabel: preview.discountLabel
  };
  draft.revision = randomUUID().slice(0, 8);
  savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
  return interaction.update({
    content: 'Cupom ' + preview.code + ' aplicado. Desconto de ' +
      formatCouponBrlCents(preview.discountCents) + ' no pedido.',
    embeds: [makePurchaseReviewEmbed(draft)],
    components: [makePurchaseReviewControls(draft)]
  });
}

async function removePurchaseCoupon(interaction, requestedRevision) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision || draft.stage !== 'review') {
    return replyPrivate(interaction, 'Esta tela ficou desatualizada. Confira a mensagem mais recente da loja.');
  }
  if (!draft.coupon) return replyPrivate(interaction, 'Não há cupom aplicado neste pedido.');
  delete draft.coupon;
  draft.revision = randomUUID().slice(0, 8);
  savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
  return interaction.update({
    content: 'Cupom removido. O pedido voltou ao valor original.',
    embeds: [makePurchaseReviewEmbed(draft)],
    components: [makePurchaseReviewControls(draft)]
  });
}

async function confirmPurchase(interaction, requestedRevision, options = {}) {
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || !draft.kit) {
    return replyPrivate(interaction, 'Não encontrei um pedido pronto para abrir. Selecione um kit no catálogo.');
  }
  if (draft.revision !== requestedRevision) {
    return replyPrivate(interaction, 'Esta tela ficou desatualizada. Confira a mensagem mais recente da loja.');
  }
  if (draft.stage === 'creating') {
    return replyPrivate(interaction, 'Seu ticket já está sendo aberto. Aguarde a mensagem com o link.');
  }
  if (draft.stage !== 'review') {
    return replyPrivate(interaction, 'Volte ao catálogo e selecione o kit novamente.');
  }

  const player = getInteractionPlayerRegistration(interaction);
  const minecraftNick = draft.minecraftNick || player?.minecraft_nick || '';
  if (!minecraftNick) {
    return interaction.showModal(makeMinecraftNickModal('shop:nick-submit:' + draft.revision));
  }

  const lockKey = interaction.guildId + ':' + interaction.user.id;
  if (purchaseCreationInFlight.has(lockKey)) {
    return replyPrivate(interaction, 'Seu pedido já está sendo processado. Aguarde o link do ticket.');
  }
  purchaseCreationInFlight.add(lockKey);
  draft.minecraftNick = minecraftNick;
  draft.platform = ['java', 'bedrock'].includes(draft.platform) ? draft.platform : 'bedrock';

  let couponReservation = null;
  let createdTicket = null;
  try {
    if (!options.alreadyAcknowledged) await interaction.deferUpdate();

    const currentKit = getGuildConfig(interaction.guildId).kits.find(kit => kit.id === draft.kit.id);
    if (!isKitPurchasable(currentKit)) {
      deletePurchaseDraft(interaction.guildId, interaction.user.id);
      return interaction.editReply({
        content: 'Este kit não está mais disponível. Volte ao catálogo para escolher outro.',
        embeds: [],
        components: []
      });
    }

    const currentPriceCents = kitPriceCents(currentKit);
    const reviewedPriceCents = kitPriceCents(draft.kit);
    if (currentPriceCents !== reviewedPriceCents) {
      draft.kit = {
        ...draft.kit,
        ...currentKit,
        weeklyRemaining: draft.kit.weeklyRemaining,
        weeklyLimit: draft.kit.weeklyLimit,
        weeklyWeekStart: draft.kit.weeklyWeekStart
      };
      let couponNotice = '';
      if (draft.coupon) {
        const refreshedCoupon = previewCoupon(
          interaction.guildId,
          draft.coupon.code,
          interaction.user.id,
          currentPriceCents
        );
        if (refreshedCoupon.ok) {
          draft.coupon = {
            code: refreshedCoupon.code,
            type: refreshedCoupon.type,
            value: refreshedCoupon.value,
            discountCents: refreshedCoupon.discountCents,
            originalPriceCents: refreshedCoupon.originalPriceCents,
            finalPriceCents: refreshedCoupon.finalPriceCents,
            discountLabel: refreshedCoupon.discountLabel
          };
          couponNotice = ' O cupom foi recalculado para o novo valor.';
        } else {
          delete draft.coupon;
          couponNotice = ' O cupom foi removido porque não está mais válido: ' + refreshedCoupon.reason;
        }
      }
      draft.revision = randomUUID().slice(0, 8);
      savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
      return interaction.editReply({
        content: 'O preço do kit mudou desde a seleção. Confira o valor atualizado antes de abrir o ticket.' + couponNotice,
        embeds: [makePurchaseReviewEmbed(draft)],
        components: [makePurchaseReviewControls(draft)]
      });
    }

    let currentKitWithStock = currentKit;
    if (!isPermanentBackpackProduct(currentKit)) {
      let stockSnapshot;
      try {
        stockSnapshot = await getWeeklyKitStock(interaction.guildId);
      } catch (error) {
        return interaction.editReply({
          content: weeklyStockErrorMessage(error) + '\n\nSeu pedido continua salvo. Tente novamente.',
          embeds: [makePurchaseReviewEmbed(draft)],
          components: [makePurchaseReviewControls(draft)]
        });
      }
      currentKitWithStock = withWeeklyStock([currentKit], stockSnapshot)[0];
      if (currentKitWithStock.weeklyRemaining <= 0) {
        deletePurchaseDraft(interaction.guildId, interaction.user.id);
        return interaction.editReply({
          content: 'Este kit esgotou nesta semana. O estoque volta no domingo, à meia-noite (horário de Brasília).',
          embeds: [],
          components: []
        });
      }
    }

    const existing = findOpenTicket(interaction.guildId, interaction.user.id, 'shop');
    if (existing) {
      const channel = await fetchTextChannel(interaction.guild, existing.channelId);
      if (channel) {
        deletePurchaseDraft(interaction.guildId, interaction.user.id);
        return interaction.editReply({
          content: 'Você já tem um pedido em andamento. Continue pelo canal abaixo.',
          embeds: [],
          components: [makeChannelLinkRow(channel)]
        });
      }
    }

    let orderKit = currentKitWithStock;
    let couponTicketData = null;
    if (draft.coupon) {
      couponReservation = reserveCouponUse(
        interaction.guildId,
        draft.coupon.code,
        interaction.user.id,
        kitPriceCents(currentKitWithStock)
      );
      if (!couponReservation.ok) {
        delete draft.coupon;
        draft.revision = randomUUID().slice(0, 8);
        savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
        return interaction.editReply({
          content: 'O cupom não pôde ser reservado: ' + couponReservation.reason + ' O pedido continua disponível sem desconto.',
          embeds: [makePurchaseReviewEmbed(draft)],
          components: [makePurchaseReviewControls(draft)]
        });
      }

      couponTicketData = {
        code: couponReservation.code,
        type: couponReservation.type,
        originalPriceCents: couponReservation.originalPriceCents,
        discountCents: couponReservation.discountCents,
        finalPriceCents: couponReservation.finalPriceCents,
        reservationId: couponReservation.reservationId
      };
      orderKit = {
        ...currentKitWithStock,
        priceCents: couponReservation.finalPriceCents,
        price: formatCouponBrlCents(couponReservation.finalPriceCents)
      };
    }

    draft.stage = 'creating';
    savePurchaseDraft(interaction.guildId, interaction.user.id, draft);

    const result = await createPrivateTicket({
      guild: interaction.guild,
      user: interaction.user,
      type: 'shop',
      kit: orderKit,
      minecraftNick,
      platform: draft.platform,
      coupon: couponTicketData
    });

    if (result.alreadyOpen) {
      if (couponReservation?.ok) {
        releaseCouponUse(interaction.guildId, couponReservation.code, couponReservation.reservationId, 'Já havia um pedido aberto.');
        couponReservation = null;
      }
      deletePurchaseDraft(interaction.guildId, interaction.user.id);
      return interaction.editReply({
        content: 'Você já tem um pedido em andamento. Continue pelo canal abaixo.',
        embeds: [],
        components: [makeChannelLinkRow(result.channel)]
      });
    }

    createdTicket = result.ticket || getTicket(result.channel.id);
    if (couponReservation?.ok) {
      const finalized = finalizeCouponUse(
        interaction.guildId,
        couponReservation.code,
        couponReservation.reservationId,
        result.channel.id
      );
      if (!finalized) {
        console.error('[Asthen Coupon] O ticket foi criado, mas o resgate não foi finalizado:', couponReservation.code);
      } else {
        appendTicketHistory(result.channel.id, {
          type: 'coupon_redeemed',
          eventId: 'coupon-redeemed:' + couponReservation.reservationId,
          couponCode: couponReservation.code,
          discountCents: couponReservation.discountCents,
          originalPriceCents: couponReservation.originalPriceCents,
          finalPriceCents: couponReservation.finalPriceCents
        });
      }
      couponReservation = null;
    }

    await sendOrderTicketMessage(
      interaction.guild,
      result.channel,
      interaction.user,
      orderKit,
      minecraftNick,
      draft.platform,
      couponTicketData
    );

    deletePurchaseDraft(interaction.guildId, interaction.user.id);
    const orderTicket = getTicket(result.channel.id);
    const successMessage = orderTicket?.staffPanelPending
      ? 'Seu pedido foi registrado, mas o pagamento está temporariamente suspenso. A equipe precisa reativar o painel de análise antes de receber o Pix.'
      : 'Pedido aberto. Envie o comprovante no canal de pagamento.';
    const nicknameNotice = options.identityErrors?.length
      ? '\\nO nick foi salvo, mas o apelido do Discord ficou pendente: ' + options.identityErrors.join('; ')
      : '';
    return interaction.editReply({
      content: successMessage + nicknameNotice,
      embeds: [],
      components: [makeChannelLinkRow(result.channel)]
    });
  } catch (error) {
    if (couponReservation?.ok && !createdTicket) {
      releaseCouponUse(
        interaction.guildId,
        couponReservation.code,
        couponReservation.reservationId,
        'Falha ao abrir o ticket de pagamento.'
      );
    }
    console.error('[Asthen Shop] Não foi possível abrir o ticket de pagamento:', error);
    if (createdTicket) {
      deletePurchaseDraft(interaction.guildId, interaction.user.id);
      await interaction.editReply({
        content: 'O pedido foi criado, mas houve uma falha ao preparar a mensagem de pagamento. Não faça outro pedido; a equipe deve conferir o canal antes de continuar.',
        embeds: [],
        components: [makeChannelLinkRow(interaction.guild.channels.cache.get(createdTicket.channelId) || { guild: interaction.guild, id: createdTicket.channelId })]
      }).catch(replyError => {
        console.warn('[Asthen Shop] Não foi possível informar o canal do ticket criado:', replyError.message);
      });
    } else {
      draft.stage = 'review';
      savePurchaseDraft(interaction.guildId, interaction.user.id, draft);
      await interaction.editReply({
        content: 'Não consegui abrir o ticket agora. Seu pedido foi mantido; tente novamente pelo botão abaixo.',
        embeds: [makePurchaseReviewEmbed(draft)],
        components: [makePurchaseReviewControls(draft)]
      }).catch(replyError => {
        console.warn('[Asthen Shop] Não foi possível atualizar a confirmação da compra:', replyError.message);
      });
    }
  } finally {
    purchaseCreationInFlight.delete(lockKey);
  }
}
async function showPixKey(interaction) {
  const ticket = getTicket(interaction.channelId);
  if (!ticket || ticket.type !== 'shop') {
    return replyPrivate(interaction, 'Este botão só funciona em tickets de compra.');
  }
  return replyPrivate(
    interaction,
    'Chave Pix da loja:\n```' + PIX_KEY_DEFAULT + '```\nToque e segure para copiar.'
  );
}

async function closeTicket(interaction, { alreadyAcknowledged = false } = {}) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket) return replyPrivate(interaction, 'Este canal não está registrado como ticket.');
  const ticketChannel = await fetchTextChannel(interaction.guild, channelId);
  if (!ticketChannel) return replyPrivate(interaction, 'Não encontrei o canal deste ticket. Confira se ele ainda existe.');

  const config = getGuildConfig(interaction.guildId);
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem fechar este ticket.');
  if (ticket.status !== 'open' || closingTickets.has(channelId)) return replyPrivate(interaction, 'Este ticket já está sendo fechado.');
  if (deliveryAttemptsInFlight.has(channelId)) return replyPrivate(interaction, 'A entrega ainda está sendo processada. Aguarde a confirmação antes de fechar este pedido.');
  if (ticket.type === 'shop' && ticket.orderStatus === 'approved'
      && (!ticket.deliveryStatus || ['PLATFORM_REQUIRED', 'QUEUED', 'TIMEOUT', 'WAITING', 'KIT_PENDING', 'PENDING'].includes(ticket.deliveryStatus))) {
    return replyPrivate(
      interaction,
      'Não é possível fechar este pedido enquanto a entrega estiver pendente ou sem confirmação. Aguarde a atualização do Minecraft ou confirme a entrega no painel interno.',
      [makeManualDeliveryControls(channelId)]
    );
  }
  if (ticket.type === 'shop' && ticket.orderStatus === 'approved'
      && !['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(ticket.deliveryStatus)
      && !ticket.stockReleasedAt) {
    return replyPrivate(interaction, 'A entrega não foi confirmada. Antes de fechar, conclua a entrega ou registre o cancelamento/estorno no painel interno.');
  }

  const logsChannel = await fetchTextChannel(interaction.guild, config.logsChannelId);
  if (!logsChannel) return replyPrivate(interaction, 'Não posso fechar este ticket sem arquivar a conversa. Confira se #logs está disponível para o bot.');

  closingTickets.add(channelId);
  let channelDeleted = false;
  try {
    if (!alreadyAcknowledged) await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (ticket.type === 'shop' && ticket.orderStatus === 'pending') {
      // O painel interativo em #pedidos já é o registro do pedido; não cria um segundo embed.
      updateTicket(channelId, {
        orderStatus: 'closed_without_result',
        closedWithoutResultBy: interaction.user.id,
        closedWithoutResultAt: new Date().toISOString()
      });
    }

    let transcript = null;
    if (!ticket.transcriptExportedAt) {
      const transcriptStartedAt = Date.now();
      transcript = await exportTicketTranscript({
        channel: ticketChannel,
        ticket,
        logsChannel,
        closedBy: interaction.user,
        previousExport: {
          logMessageId: ticket.transcriptLastAttemptMessageId,
          attachmentGroupMessageIds: ticket.transcriptAttachmentGroupMessageIds || []
        },
        onProgress: progress => updateTicket(channelId, {
          transcriptLastAttemptAt: progress.updatedAt,
          transcriptLastAttemptMessageId: progress.logMessageId,
          transcriptAttachmentGroupMessageIds: progress.attachmentGroupMessageIds
        })
      });
      const transcriptElapsedMs = Date.now() - transcriptStartedAt;
      if (transcriptElapsedMs >= 1200) {
        console.warn('[Asthen Performance] Exportação da transcrição do ticket ' +
          channelId + ' levou ' + transcriptElapsedMs + ' ms.');
      }

      if (transcript.skipped) {
        updateTicket(channelId, {
          transcriptSkippedAt: transcript.exportedAt,
          transcriptSkipReason: transcript.reason,
          transcriptIncomplete: false,
          transcriptIncompleteReason: null,
          transcriptSkippedMessageCount: transcript.messageCount,
          transcriptSkippedAttachmentCount: transcript.attachmentCount
        });
        appendTicketHistory(channelId, {
          type: 'transcript_skipped',
          eventId: 'transcript-skipped:' + channelId,
          reason: transcript.reason,
          messageCount: transcript.messageCount,
          humanMessageCount: transcript.humanMessageCount,
          attachmentCount: transcript.attachmentCount
        });
        await interaction.editReply({
          content: 'Ainda há poucas mensagens para gerar uma transcrição útil. O ticket foi mantido aberto para consulta; feche novamente quando houver conteúdo suficiente.'
        }).catch(error => {
          console.warn('[Asthen Transcript] Não foi possível informar que o ticket foi mantido aberto:', error.message);
        });
        return;
      } else if (transcript.complete !== true) {
        const details = [
          transcript.truncated ? 'limite de mensagens atingido' : null,
          transcript.transcriptTruncated ? 'arquivo de texto excedeu o limite' : null,
          transcript.unarchivedAttachmentCount
            ? transcript.unarchivedAttachmentCount + ' anexo(s) não arquivado(s)'
            : null,
          transcript.failedAttachmentUploadGroups
            ? transcript.failedAttachmentUploadGroups + ' lote(s) de anexos não enviado(s) a #logs'
            : null
        ].filter(Boolean).join('; ') || 'exportação incompleta';

        updateTicket(channelId, {
          transcriptIncomplete: true,
          transcriptLastAttemptAt: transcript.exportedAt,
          transcriptLastAttemptMessageId: transcript.logMessageId,
          transcriptLastAttemptMessageCount: transcript.messageCount,
          transcriptLastAttemptAttachmentCount: transcript.attachmentCount,
          transcriptLastAttemptLocalPath: transcript.localTranscriptPath,
          transcriptAttachmentGroupMessageIds: transcript.attachmentGroupMessageIds,
          transcriptIncompleteReason: details
        });
        appendTicketHistory(channelId, {
          type: 'transcript_incomplete',
          eventId: 'transcript-incomplete:' + channelId,
          logMessageId: transcript.logMessageId,
          localTranscriptPath: transcript.localTranscriptPath,
          reason: details,
          messageCount: transcript.messageCount,
          attachmentCount: transcript.attachmentCount
        });

        await interaction.editReply({
          content: 'A transcrição foi preservada parcialmente em #logs, mas está incompleta (' +
            details + '). O canal foi mantido para não perder a conversa. Corrija a exportação e tente novamente.'
        }).catch(error => {
          console.warn('[Asthen Transcript] Não foi possível atualizar a resposta privada da transcrição incompleta:', error.message);
        });
        return;
      } else {
        updateTicket(channelId, {
          transcriptExportedAt: transcript.exportedAt,
          transcriptMessageId: transcript.logMessageId,
          transcriptExportedBy: interaction.user.id,
          transcriptMessageCount: transcript.messageCount,
          transcriptAttachmentCount: transcript.attachmentCount,
          transcriptLogMessageId: transcript.logMessageId,
          transcriptAttachmentGroupMessageIds: transcript.attachmentGroupMessageIds,
          transcriptIncomplete: false,
          transcriptIncompleteReason: null
        });
        appendTicketHistory(channelId, {
          type: 'transcript_exported',
          eventId: 'transcript-exported:' + channelId,
          logMessageId: transcript.logMessageId,
          messageCount: transcript.messageCount,
          attachmentCount: transcript.attachmentCount
        });
      }
    }

    const closeDelaySeconds = Math.max(0, Number(CONFIG.tickets.closeDelaySeconds) || 0);
    await ticketChannel.send({
      content: (transcript?.skipped
        ? 'Atendimento curto encerrado sem transcrição em #logs por '
        : 'Este atendimento foi arquivado em #logs por ') + interaction.user.toString() +
        '. O canal será excluído em ' + closeDelaySeconds + ' segundo(s).',
      allowedMentions: { users: [interaction.user.id], roles: [] }
    });

    const finalMessage = transcript?.skipped
      ? 'Conversa curta: ticket fechado sem criar transcrição em #logs.'
      : transcript
        ? 'Ticket arquivado em #logs. Transcrição: ' + transcript.messageCount + ' mensagens · ' + transcript.attachmentCount + ' anexos.'
        : 'Ticket já possuía uma transcrição arquivada em #logs e será fechado.';
    await interaction.editReply({ content: finalMessage }).catch(error => {
      console.warn('[Asthen Transcript] A transcrição foi arquivada, mas a confirmação privada não pôde ser atualizada:', error.message);
    });

    interaction.__asthenIntentionalWaitMs =
      (Number(interaction.__asthenIntentionalWaitMs) || 0) + closeDelaySeconds * 1000;
    await archiveAndDeleteTicket({
      channel: ticketChannel,
      closedById: interaction.user.id,
      closeDelaySeconds
    });
    channelDeleted = true;
    const closedTicket = getTicket(channelId) || ticket;
    await interaction.message?.edit?.({
      embeds: [makeOrderStaffPanelEmbed(closedTicket, 'closed', transcript?.skipped
        ? 'Atendimento curto encerrado sem transcrição.'
        : 'Atendimento encerrado e transcrição arquivada em #logs.')],
      components: []
    }).catch(() => null);
  } catch (error) {
    if (error?.channelDeleted) channelDeleted = true;
    console.error('[Asthen Transcript] Não foi possível arquivar/fechar o ticket:', error);
    if (!channelDeleted && (interaction.deferred || interaction.replied)) {
      await interaction.editReply({
        content: 'Não consegui concluir o fechamento. O canal foi mantido para não perder a conversa. Verifique as permissões e tente novamente.'
      }).catch(replyError => {
        console.warn('[Asthen Transcript] Não foi possível enviar a confirmação privada da falha:', replyError.message);
      });
    }
  } finally {
    closingTickets.delete(channelId);
  }
}


function createCentralActionInteraction(guild, channelId) {
  const centralUser = {
    id: 'central',
    username: 'ASTHEN Central',
    tag: 'ASTHEN Central',
    toString() { return 'ASTHEN Central'; }
  };
  const interaction = {
    guild,
    guildId: guild.id,
    channelId,
    customId: '',
    user: centralUser,
    memberPermissions: { has: () => true },
    message: null,
    deferred: false,
    replied: false,
    __centralResult: null,
    deferReply: async function () { this.deferred = true; return this; },
    reply: async function (payload) { this.replied = true; this.__centralResult = payload; return this; },
    followUp: async function (payload) { this.__centralResult = payload; return this; },
    editReply: async function (payload) { this.__centralResult = payload; return this; }
  };
  return interaction;
}

/**
 * Ações solicitadas pelo operador local da ASTHEN Central.
 * Reutiliza as mesmas rotinas de decisão/arquivamento usadas pelos botões do Discord,
 * preservando reserva de estoque, entrega, transcrição e histórico.
 */
export async function handleCentralAction(client, command) {
  const action = String(command?.action || '');
  const channelId = String(command?.channelId || '');
  if (!/^\d{17,20}$/.test(channelId)) throw new Error('Ticket inválido.');

  const ticket = getTicket(channelId);
  if (!ticket || ticket.status !== 'open') throw new Error('Este ticket não está aberto.');
  const guild = client.guilds.cache.get(ticket.guildId)
    ?? await client.guilds.fetch(ticket.guildId).catch(() => null);
  if (!guild) throw new Error('O servidor do Discord não está disponível.');
  const channel = await fetchTextChannel(guild, channelId);
  if (!channel) throw new Error('O canal do ticket não existe ou não está acessível.');

  const interaction = createCentralActionInteraction(guild, channelId);

  if (action === 'ticket.close') {
    if (ticket.type === 'shop' && ticket.orderStatus === 'pending') {
      throw new Error('Pedido pendente: use Aprovar ou Recusar para registrar uma decisão.');
    }
    await closeTicket(interaction);
    const latest = getTicket(channelId);
    if (latest?.status !== 'closed') {
      throw new Error(String(interaction.__centralResult?.content || 'O fechamento não foi concluído. Confira o histórico.'));
    }
    return { action, channelId, status: 'closed', message: 'Ticket arquivado com transcrição.' };
  }

  if (action === 'order.approve' || action === 'order.reject') {
    if (ticket.type !== 'shop' || ticket.orderStatus !== 'pending') {
      throw new Error('Este pedido não está aguardando aprovação.');
    }
    const config = getGuildConfig(ticket.guildId || guild.id);
    const ordersChannel = await fetchTextChannel(guild, config.ordersChannelId);
    if (!ordersChannel) throw new Error('O canal #pedidos não está disponível.');
    const context = await findExistingOrderStaffPanel(ordersChannel, ticket);
    if (!context.message) throw new Error('O painel original do pedido não foi encontrado em #pedidos. Nenhuma cópia foi criada.');
    interaction.message = context.message;
    await decideOrder(interaction, action === 'order.approve' ? 'approved' : 'rejected');
    const latest = getTicket(channelId);
    if (action === 'order.approve' && latest?.orderStatus !== 'approved') {
      throw new Error(String(interaction.__centralResult?.content || 'A aprovação não foi concluída.'));
    }
    if (action === 'order.reject' && latest?.orderStatus !== 'rejected') {
      throw new Error(String(interaction.__centralResult?.content || 'A recusa não foi concluída.'));
    }
    return {
      action,
      channelId,
      orderStatus: latest.orderStatus,
      deliveryStatus: latest.deliveryStatus || null,
      message: action === 'order.approve'
        ? 'Pagamento aprovado. A entrega segue pelo plugin Minecraft.'
        : 'Pedido recusado e ticket arquivado.'
    };
  }

  throw new Error('Ação desconhecida.');
}

async function decideOrder(interaction, decision) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket || ticket.type !== 'shop') return replyPrivate(interaction, 'Este canal não contém um pedido válido.');
  const ticketChannel = await fetchTextChannel(interaction.guild, channelId);
  if (!ticketChannel) return replyPrivate(interaction, 'Não encontrei o canal deste pedido.');

  const config = getGuildConfig(interaction.guildId);
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem confirmar ou recusar um pedido.');
  if (ticket.status !== 'open') return replyPrivate(interaction, 'Este pedido já está fechado.');
  if (ticket.orderStatus !== 'pending') return replyPrivate(interaction, 'Este pedido já foi analisado.');
  const releaseDecisionLock = orderDecisionGuard.acquire(channelId);
  if (!releaseDecisionLock) return replyPrivate(interaction, 'Este pedido já está sendo analisado por outro administrador.');

  try {
    const ordersChannel = await measureInteractionStage('consulta de #pedidos', () => getRequiredOrdersChannel(
      interaction.guild, config.ordersChannelId, fetchTextChannel, console
    ));
    if (!ordersChannel) return replyPrivate(interaction, 'O canal #pedidos não está disponível. A decisão foi interrompida.');
    if (String(interaction.message?.channelId || '') !== String(ordersChannel.id)
        || !isOrderStaffPanelMessage(interaction.message, ticket)) {
      return replyPrivate(interaction, 'Abra o painel deste pedido em #pedidos para aprovar ou recusar. Nenhum registro separado será criado.');
    }

    const buyersChannel = decision === 'approved'
      ? await measureInteractionStage('consulta de #compradores', () => getOptionalBuyerAnnouncementChannel(
        interaction.guild, config.buyersChannelId, fetchTextChannel, console
      ))
      : null;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let reservation = null;
    const reservationId = createStockReservationId(channelId);
    const permanentBackpackOrder = isPermanentBackpackProduct(ticket);
    if (decision === 'approved' && !permanentBackpackOrder) {
      try {
        reservation = await measureInteractionStage('reserva atômica de estoque no Supabase', () => reserveWeeklyKitStock({
          guildId: ticket.guildId || interaction.guildId,
          kitId: ticket.kitId,
          requestId: reservationId
        }), 500);
      } catch (error) {
        console.error('[Asthen Stock] Não foi possível reservar o estoque:', error);
        await interaction.editReply({
          content: 'Pagamento não aprovado: não foi possível reservar uma unidade. Tente novamente após verificar o banco de dados.'
        });
        return;
      }
      if (!reservation.ok) {
        await interaction.editReply({
          content: 'O limite semanal deste kit foi atingido. O pedido continua pendente.'
        });
        await interaction.message.edit({
          embeds: [makeOrderStaffPanelEmbed(ticket, 'pending', 'Aprovação bloqueada: não há unidades disponíveis nesta semana.')],
          components: makeOrderStaffControls(channelId, 'pending', Number(ticket.kitPriceCents) === 0)
        }).catch(error => console.warn('[Asthen Stock] Não foi possível atualizar o painel do pedido:', error.message));
        return;
      }
    }

    const reviewedAt = new Date().toISOString();
    updateTicket(channelId, {
      orderStatus: decision,
      reviewedBy: interaction.user.id,
      reviewedAt,
      ...(reservation ? {
        stockReservationId: reservationId,
        stockWeekStart: reservation.week_start,
        stockReservedAt: reviewedAt,
        stockReservedCount: reservation.reserved_count,
        stockRemaining: reservation.remaining
      } : {})
    });
    appendTicketHistory(channelId, {
      type: 'order_decision',
      eventId: 'order-decision:' + channelId,
      decision,
      staffId: interaction.user.id,
      stockReservationId: reservation ? reservationId : null,
      stockWeekStart: reservation ? reservation.week_start : null,
      at: reviewedAt
    });

    if (reservation) await refreshPublishedShopPanel(interaction.guild, interaction.guildId);
    if (decision === 'approved') {
      await measureInteractionStage('aviso em #compradores', () => publishBuyerAnnouncement(buyersChannel, ticket, makeBuyerAnnouncement, console));
    }

    const updated = getTicket(channelId) || { ...ticket, orderStatus: decision };
    if (decision === 'rejected') {
      await interaction.message.edit({
        embeds: [makeOrderStaffPanelEmbed(updated, 'rejected', 'Pedido recusado. O ticket será arquivado automaticamente.')],
        components: makeOrderStaffControls(channelId, 'rejected')
      });

      await replaceOrderTicketMessage(ticketChannel, updated, {
        content: 'Pedido recusado. Este atendimento será encerrado e arquivado.',
        embeds: [],
        attachments: [],
        components: [],
        allowedMentions: { users: [ticket.userId], roles: [] }
      }).catch(error => {
        console.warn('[Asthen Orders] Não foi possível atualizar o cartão original do pedido recusado:', error.message);
      });

      await closeTicket(interaction, { alreadyAcknowledged: true });
      return;
    }

    const processingButtons = makeOrderStaffControls(channelId, 'processing')
      .flatMap(row => row.components);
    processingButtons.push(...makeChannelLinkRow(ticketChannel).components);
    await interaction.message.edit({
      embeds: [makeOrderStaffPanelEmbed(updated, 'processing', 'Pagamento confirmado. A entrega foi iniciada.')],
      components: [new ActionRowBuilder().addComponents(...processingButtons.slice(0, 5))]
    });
    await replaceOrderTicketMessage(ticketChannel, updated, {
      content: 'Pagamento confirmado. A entrega do pedido foi iniciada.',
      embeds: [],
      attachments: [],
      components: [],
      allowedMentions: { users: [ticket.userId], roles: [] }
    }).catch(error => {
      console.error('[Asthen Orders] Não foi possível atualizar o cartão original do pagamento:', error);
    });
    void processApprovedDelivery(ticketChannel, updated, { interaction })
      .catch(error => console.error('[Asthen] Falha ao iniciar entrega do kit:', error));
    await interaction.editReply({ content: 'Pagamento confirmado. O ticket continua aberto até a entrega ser concluída.' });
  } finally {
    releaseDecisionLock();
  }
}

async function handleBackupCommand(interaction) {
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem consultar ou criar backups.');
  const action = interaction.options.getSubcommand();
  const colors = CONFIG.colors || {};
  const color = value => Number.parseInt(String(value || '#596579').replace('#', ''), 16);
  if (action === 'listar' || action === 'status') {
    const backups = listBackups();
    const valid = backups.filter(item => item.valid);
    const latest = backups[0] || null;
    const lines = backups.slice(0, 6).map(item =>
      (item.valid ? '✓' : '✕') + '  **' + String(item.id) + '** · ' +
      (item.createdAt ? new Date(item.createdAt).toLocaleString('pt-BR') : 'Data indisponível') +
      ' · ' + (Number(item.bytes || 0) / 1024).toFixed(1) + ' KB'
    );
    const embed = new EmbedBuilder()
      .setColor(color(!backups.length ? colors.pending : valid.length === backups.length ? colors.success : colors.danger))
      .setTitle('Backups do Coin Bot')
      .setDescription(!backups.length ? 'Nenhuma cópia de segurança foi criada ainda.' : lines.join('\n'))
      .addFields(
        { name: 'Disponíveis', value: String(backups.length), inline: true },
        { name: 'Íntegros', value: String(valid.length), inline: true },
        { name: 'Mais recente', value: latest?.createdAt ? new Date(latest.createdAt).toLocaleString('pt-BR') : '—', inline: true }
      )
      .setFooter({ text: 'COIN BOT · ADMINISTRAÇÃO' })
      .setTimestamp();
    if (backups.length) embed.addFields({
      name: 'Restauração',
      value: 'Feche o bot e execute **RESTAURAR.bat** na pasta do projeto.',
      inline: false
    });
    return replyPrivate(interaction, '', [], [embed]);
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const result = createBackup({ reason: 'manual pelo Discord · administrador ' + interaction.user.id });
    const embed = new EmbedBuilder()
      .setColor(color(colors.success))
      .setTitle('Backup criado e verificado')
      .setDescription('A cópia de segurança foi concluída e passou pela verificação de integridade.')
      .addFields(
        { name: 'Identificador', value: String(result.id), inline: true },
        { name: 'Arquivos', value: String(result.files), inline: true },
        { name: 'Tamanho', value: (result.bytes / 1024).toFixed(1) + ' KB', inline: true }
      )
      .setFooter({ text: 'COIN BOT · ADMINISTRAÇÃO' })
      .setTimestamp();
    return interaction.editReply({ content: '', embeds: [embed] });
  } catch (error) {
    console.error('[Asthen Backup] Falha ao criar backup manual:', error);
    const embed = new EmbedBuilder()
      .setColor(color(colors.danger))
      .setTitle('Não foi possível criar o backup')
      .setDescription('Confira o espaço disponível no disco e consulte o console do bot para o diagnóstico.')
      .setFooter({ text: 'COIN BOT · ADMINISTRAÇÃO' })
      .setTimestamp();
    return interaction.editReply({ content: '', embeds: [embed] });
  }
}

async function handleBridgeCommand(interaction) {
  if (!isAdministrator(interaction)) {
    return replyPrivate(interaction, 'Somente administradores com a permissão Administrator podem usar este comando.');
  }
  const action = interaction.options.getSubcommand();
  if (action !== 'status') {
    return replyPrivate(interaction, 'A chave não é exibida no Discord. Consulte DKB_SECRET no .env local e use o mesmo valor na configuração do plugin.');
  }

  const status = getBridgeStatus();
  const database = getSupabaseStatus();
  const catalog = getPluginCatalogStatus(interaction.guildId);
  const shopKits = getShopKits(interaction.guildId);
  const colors = CONFIG.colors || {};
  const color = value => Number.parseInt(String(value || '#596579').replace('#', ''), 16);
  const pluginLabel = !status.lastPluginContactAt
    ? 'Aguardando primeiro contato'
    : status.pluginOnline
      ? 'Conectado'
      : 'Sem comunicação recente';
  const stockLabel = database.weeklyStockHealth === 'ready'
    ? 'Operacional'
    : database.weeklyStockHealth === 'error'
      ? 'Com falha'
      : database.weeklyStockHealth === 'not_checked'
        ? 'Aguardando verificação'
        : 'Não configurado';
  const catalogProblem = status.kits.length > 0 && catalog.syncedCount === 0;
  const overall = status.running && status.pluginOnline && database.enabled
    && database.weeklyStockHealth === 'ready' && !catalogProblem
    ? colors.success
    : !status.running || database.weeklyStockHealth === 'error'
      ? colors.danger : colors.pending;
  const kitLines = shopKits.slice(0, 8).map(kit => {
    const price = Number.isSafeInteger(kit.priceCents) && kit.priceCents > 0
      ? 'R$ ' + (kit.priceCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : 'Sem preço';
    const saleable = kit.enabled === true && kit.pluginEnabled === true
      && kit.pluginForSale === true && kit.forSale === true
      && Number.isSafeInteger(kit.priceCents) && kit.priceCents > 0;
    const state = saleable
      ? 'à venda'
      : kit.missingFromPlugin
        ? 'não recebido nesta sincronização'
        : kit.enabled === false
          ? 'desativado no plugin'
          : 'venda não configurada';
    return (saleable ? '• ' : '– ') + String(kit.displayName || kit.name) + ' · ' + price + ' · ' + state;
  });
  const embed = new EmbedBuilder()
    .setColor(color(overall))
    .setTitle('Integração Minecraft')
    .setDescription(status.running && status.pluginOnline
      ? catalogProblem
        ? 'A API recebeu kits, mas eles ainda não foram confirmados no catálogo da loja.'
        : 'A comunicação com o servidor está ativa.'
      : 'A integração precisa de atenção. Consulte os indicadores abaixo.')
    .addFields(
      { name: 'API local', value: status.running ? 'Online\nhttp://' + status.host + ':' + status.port : 'Offline', inline: true },
      { name: 'Plugin', value: pluginLabel, inline: true },
      { name: 'Pedidos na fila', value: String(status.pending), inline: true },
      { name: 'Banco de dados', value: database.enabled ? 'Configurado' : 'Desativado', inline: true },
      { name: 'Estoque semanal', value: stockLabel, inline: true },
      { name: 'Recebidos pela API', value: String(status.kits.length), inline: true },
      { name: 'No catálogo da loja', value: String(catalog.visibleCount), inline: true },
      { name: 'Disponíveis para venda', value: String(catalog.saleableCount), inline: true }
    );
  const lastContact = status.lastPluginContactAt
    ? new Date(status.lastPluginContactAt).toLocaleString('pt-BR')
    : 'Ainda não houve contato autenticado nesta execução.';
  const oldest = status.oldestPendingAgeMs === null || status.oldestPendingAgeMs === undefined
    ? 'Nenhum pedido aguardando.'
    : Math.floor(status.oldestPendingAgeMs / 1000) + ' s';
  const lastSnapshot = database.lastSyncedAt
    ? new Date(database.lastSyncedAt).toLocaleString('pt-BR')
    : 'Ainda não confirmado';
  embed.addFields(
    { name: 'Último contato', value: lastContact, inline: true },
    { name: 'Pedido mais antigo', value: oldest, inline: true },
    { name: 'Última sincronização de kits', value: status.lastKitsSyncAt ? String(status.lastKitsSyncAt) : 'Aguardando sincronização', inline: true },
    { name: 'Snapshot Supabase', value: !database.enabled ? 'Desativado' : database.snapshotReadReady ? lastSnapshot : 'Aguardando leitura inicial', inline: true }
  );
  if (status.lastUnauthorizedAt) {
    const rejectedAt = new Date(status.lastUnauthorizedAt).toLocaleString('pt-BR');
    const route = String(status.lastUnauthorizedRoute || 'rota não identificada').slice(0, 100);
    embed.addFields({
      name: 'Autenticação recusada',
      value: 'O plugin chegou à Bridge, mas o segredo foi recusado em ' + route + ' (' + rejectedAt + '). Confira se bridge.secret no config.yml é exatamente igual a DKB_SECRET no .env do bot. O segredo não é exibido aqui.',
      inline: false
    });
  } else if (!status.lastPluginContactAt) {
    embed.addFields({
      name: 'Diagnóstico de conexão',
      value: 'Nenhuma chamada autenticada chegou à Bridge. No mesmo PC, confira bridge.enabled: true, bridge.mode: "poll" e bridge.poll.url: "http://127.0.0.1:8787". Se o Paper estiver em outro computador, 127.0.0.1 não aponta para o PC do bot.',
      inline: false
    });
  }
  if (kitLines.length) embed.addFields({ name: 'Itens no catálogo', value: kitLines.join('\n').slice(0, 1000), inline: false });
  if (catalog.hiddenCount > 0) {
    embed.addFields({ name: 'Ocultos da loja', value: String(catalog.hiddenCount) + ' kit(s) retirados do catálogo pelo administrador.', inline: true });
  }
  if (status.kits.length > 0 && catalog.syncedCount === 0) {
    embed.addFields({
      name: 'Diagnóstico do catálogo',
      value: 'A Bridge recebeu ' + status.kits.length + ' kit(s), mas nenhum foi gravado na loja deste servidor. A última versão válida foi preservada.',
      inline: false
    });
  } else if (catalog.visibleCount > 0 && catalog.saleableCount === 0) {
    embed.addFields({
      name: 'Diagnóstico do catálogo',
      value: 'Os kits chegaram à loja, mas nenhum está vendável. Confira preço, ativação e venda no DiscordKitBridge.',
      inline: false
    });
  }
  if (database.weeklyStockHealth === 'error' || database.lastError) {
    embed.addFields({
      name: 'Diagnóstico interno',
      value: String(database.lastStockCheckError || database.lastError || 'A verificação do banco falhou.').slice(0, 900),
      inline: false
    });
  }
  embed.setFooter({ text: 'COIN BOT · ADMINISTRAÇÃO' }).setTimestamp();
  return replyPrivate(interaction, '', [], [embed]);
}

const MANUAL_CONFIRMABLE_STATUSES = new Set(['KIT_PENDING', 'PENDING']);

/** Staff-only, step 1: explains the risk and asks for a second click. Changes nothing. */
async function requestManualDeliveryConfirmation(interaction) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket || ticket.type !== 'shop' || ticket.orderStatus !== 'approved') {
    return replyPrivate(interaction, 'Este canal não contém um pedido aprovado.');
  }
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem confirmar uma entrega manualmente.');
  if (ticket.status !== 'open') return replyPrivate(interaction, 'Este ticket já está fechado.');
  if (!MANUAL_CONFIRMABLE_STATUSES.has(ticket.deliveryStatus)) {
    return replyPrivate(interaction, 'A confirmação manual só está disponível para entregas pendentes. Situação atual: ' + String(ticket.deliveryStatus || 'indefinida') + '.');
  }
  return replyPrivate(
    interaction,
    'Confirme somente depois de verificar no jogo que o kit de **' + (ticket.minecraftNick || 'jogador') +
    '** já foi recebido. Esta ação apenas registra a confirmação no bot; ela não entrega o produto.',
    [makeManualDeliveryConfirmRow(channelId)]
  );
}

async function confirmManualDelivery(interaction) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket || ticket.type !== 'shop' || ticket.orderStatus !== 'approved') {
    return replyPrivate(interaction, 'Este canal não contém um pedido aprovado.');
  }
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem confirmar uma entrega manualmente.');
  if (ticket.status !== 'open') return replyPrivate(interaction, 'Este ticket já está fechado.');
  if (deliveryAttemptsInFlight.has(channelId)) return replyPrivate(interaction, 'A entrega ainda está sendo processada. Aguarde a conclusão.');
  if (!MANUAL_CONFIRMABLE_STATUSES.has(ticket.deliveryStatus)) {
    return replyPrivate(interaction, 'A situação do pedido mudou e a confirmação manual não foi aplicada.');
  }

  const ticketChannel = await fetchTextChannel(interaction.guild, channelId);
  if (!ticketChannel) return replyPrivate(interaction, 'Não encontrei o canal deste pedido.');
  const at = new Date().toISOString();
  updateTicket(channelId, {
    deliveryStatus: 'KIT_DELIVERED',
    deliveryResponse: 'Confirmado manualmente pela equipe após verificação no jogo.',
    deliveryUpdatedAt: at,
    deliveryCompletedAt: at,
    deliveryError: null,
    deliveryPluginFinal: true,
    deliveryResultNotificationPending: false,
    deliveryResultNotificationSent: true,
    deliveryUpdateNotificationPending: false,
    deliveryUpdateNotificationSent: true,
    manualDeliveryConfirmedBy: interaction.user.id,
    manualDeliveryConfirmedAt: at
  });
  appendTicketHistory(channelId, {
    type: 'delivery_manual_confirmation',
    eventId: 'delivery-manual:' + channelId + ':' + at,
    requestId: ticket.deliveryRequestId || null,
    previousStatus: ticket.deliveryStatus,
    confirmedById: interaction.user.id,
    at
  });

  await ticketChannel.send({
    content: makeDeliveryMessage({
      status: 'KIT_DELIVERED',
      userId: ticket.userId,
      player: ticket.minecraftNick,
      kitDisplayName: ticket.kitDisplayName,
      kit: ticket.kitName
    }),
    allowedMentions: { users: [ticket.userId], roles: [] }
  }).catch(error => console.error('[Asthen] Não foi possível publicar a confirmação manual:', error.message));
  const updated = getTicket(channelId) || ticket;
  await refreshOrderStaffPanel(interaction.guild, updated, {
    state: 'delivered',
    detail: 'Entrega conferida manualmente por ' + interaction.user.username + '.'
  });
  return replyPrivate(interaction, 'Entrega registrada. O painel interno foi atualizado.');
}

async function requestStockRelease(interaction) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket || ticket.type !== 'shop') return replyPrivate(interaction, 'Este canal não contém um pedido válido.');
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem registrar o cancelamento/estorno.');
  if (ticket.orderStatus !== 'approved') return replyPrivate(interaction, 'Somente pedidos aprovados podem liberar uma reserva semanal.');
  if (ticket.stockReleasedAt) return replyPrivate(interaction, 'A reserva semanal deste pedido já foi liberada.');
  if (!ticket.stockReservationId) return replyPrivate(interaction, 'Este pedido não possui uma reserva identificada. Confira o histórico manualmente.');
  if (deliveryAttemptsInFlight.has(channelId)) return replyPrivate(interaction, 'A entrega ainda está em processamento. Aguarde um resultado definitivo antes de cancelar.');

  const status = String(ticket.deliveryStatus || 'UNKNOWN');
  if (['KIT_PENDING', 'PENDING'].includes(status)) {
    return replyPrivate(interaction, 'Este kit ainda pode ser recebido no Minecraft. Resolva a pendência no servidor antes de registrar um estorno.');
  }
  const safeFinalFailures = new Set([
    'PLAYER_OFFLINE', 'PLATFORM_MISMATCH', 'PLATFORM_UNVERIFIABLE',
    'KIT_NOT_FOUND', 'KIT_DISABLED', 'INVENTORY_FULL', 'DELIVERY_DISABLED',
    'KIT_CORRUPT', 'INVALID_REQUEST', 'BACKPACK_UNAVAILABLE'
  ]);
  const pluginFinalTimeout = status === 'TIMEOUT'
    && (ticket.deliveryPluginFinal === true || getBridgeJob(ticket.deliveryRequestId || '')?.result?.status === 'TIMEOUT');
  if (!['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status)
      && !safeFinalFailures.has(status) && !pluginFinalTimeout) {
    return replyPrivate(interaction, 'Ainda não existe um resultado final seguro para liberar o estoque. Não cancele enquanto a entrega puder ser concluída.');
  }

  const modal = new ModalBuilder()
    .setCustomId('order:release-stock:submit:' + channelId)
    .setTitle('Registrar cancelamento / estorno');
  const reason = new TextInputBuilder()
    .setCustomId('reason')
    .setLabel('Motivo do cancelamento ou estorno')
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(5)
    .setMaxLength(300)
    .setRequired(true);
  const confirmation = new TextInputBuilder()
    .setCustomId('confirmation')
    .setLabel('Digite ESTORNO CONFIRMADO')
    .setStyle(TextInputStyle.Short)
    .setMinLength(18)
    .setMaxLength(18)
    .setRequired(true);
  modal.addComponents(
    new ActionRowBuilder().addComponents(reason),
    new ActionRowBuilder().addComponents(confirmation)
  );
  const gameConfirmation = new TextInputBuilder()
    .setCustomId('game-confirmation')
    .setLabel('Confirmação do estado do kit no Minecraft')
    .setPlaceholder(status === 'KIT_DELIVERED' ? 'KIT REMOVIDO' : 'NAO ENTREGUE')
    .setStyle(TextInputStyle.Short)
    .setMinLength(12)
    .setMaxLength(12)
    .setRequired(true);
  modal.addComponents(new ActionRowBuilder().addComponents(gameConfirmation));
  return interaction.showModal(modal);
}

async function submitStockRelease(interaction) {
  const channelId = getActionTicketChannelId(interaction);
  if (stockReleaseAttemptsInFlight.has(channelId)) {
    return replyPrivate(interaction, 'A liberação desta reserva já está sendo processada.');
  }
  stockReleaseAttemptsInFlight.add(channelId);
  try {
    return await submitStockReleaseInternal(interaction);
  } finally {
    stockReleaseAttemptsInFlight.delete(channelId);
  }
}

async function submitStockReleaseInternal(interaction) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket || ticket.type !== 'shop' || ticket.orderStatus !== 'approved') {
    return replyPrivate(interaction, 'Este pedido não está aprovado ou já foi encerrado.');
  }
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem registrar o cancelamento/estorno.');
  if (ticket.stockReleasedAt) return replyPrivate(interaction, 'A reserva semanal deste pedido já foi liberada.');
  if (deliveryAttemptsInFlight.has(channelId)) return replyPrivate(interaction, 'A entrega ainda está em processamento. Aguarde um resultado definitivo.');

  const reason = interaction.fields.getTextInputValue('reason').trim();
  const confirmation = interaction.fields.getTextInputValue('confirmation').trim().toUpperCase();
  if (reason.length < 5 || confirmation !== 'ESTORNO CONFIRMADO') {
    return replyPrivate(interaction, 'Confirmação inválida. Registre somente depois de concluir o cancelamento/estorno fora do bot.');
  }

  const status = String(ticket.deliveryStatus || 'UNKNOWN');
  const safeFinalFailures = new Set([
    'PLAYER_OFFLINE', 'PLATFORM_MISMATCH', 'PLATFORM_UNVERIFIABLE',
    'KIT_NOT_FOUND', 'KIT_DISABLED', 'INVENTORY_FULL', 'DELIVERY_DISABLED',
    'KIT_CORRUPT', 'INVALID_REQUEST', 'BACKPACK_UNAVAILABLE'
  ]);
  const pluginFinalTimeout = status === 'TIMEOUT'
    && (ticket.deliveryPluginFinal === true || getBridgeJob(ticket.deliveryRequestId || '')?.result?.status === 'TIMEOUT');
  if (status === 'KIT_PENDING') {
    return replyPrivate(interaction, 'A pendência ainda pode ser recebida no Minecraft. Resolva-a no servidor antes de liberar o estoque.');
  }
  const gameConfirmation = interaction.fields.getTextInputValue('game-confirmation').trim().toUpperCase();
  if (status === 'KIT_DELIVERED') {
    if (gameConfirmation !== 'KIT REMOVIDO') {
      return replyPrivate(interaction, 'Não liberei o estoque. Primeiro remova o kit do jogador no Minecraft e confirme com KIT REMOVIDO.');
    }
  } else {
    if (gameConfirmation !== 'NAO ENTREGUE') {
      return replyPrivate(interaction, 'Confirme NAO ENTREGUE somente depois de verificar que nenhuma entrega está pendente.');
    }
    if (!safeFinalFailures.has(status) && !pluginFinalTimeout) {
      return replyPrivate(interaction, 'Este estado não permite liberar a reserva com segurança. Aguarde a reconciliação da entrega.');
    }
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let release;
  try {
    release = await releaseWeeklyKitStock({
      guildId: ticket.guildId || interaction.guildId,
      requestId: ticket.stockReservationId
    });
  } catch (error) {
    console.error('[Asthen Stock] Não foi possível liberar a reserva semanal:', error);
    return interaction.editReply('Não consegui confirmar a liberação no Supabase. A reserva continua registrada; repetir esta ação é seguro.');
  }

  if (!release.ok) {
    const detail = release.reason === 'reservation_not_found'
      ? 'A reserva não foi encontrada no Supabase.'
      : 'O Supabase não confirmou a liberação (' + String(release.reason || 'motivo desconhecido') + ').';
    return interaction.editReply(detail + ' Nenhum status local foi alterado.');
  }

  const releasedAt = new Date().toISOString();
  const updated = updateTicket(channelId, {
    orderStatus: 'cancelled',
    stockReleasedAt: releasedAt,
    stockReleaseReason: reason,
    stockReleasedBy: interaction.user.id,
    stockReleaseAlreadyApplied: release.already_released === true
  }) || ticket;
  appendTicketHistory(channelId, {
    type: 'stock_released',
    eventId: 'stock-release:' + ticket.stockReservationId,
    reservationId: ticket.stockReservationId,
    staffId: interaction.user.id,
    reason,
    alreadyReleased: release.already_released === true,
    remaining: release.remaining,
    at: releasedAt
  });

  await refreshPublishedShopPanel(interaction.guild, interaction.guildId);
  const ticketChannel = await fetchTextChannel(interaction.guild, channelId);
  if (ticketChannel) {
    await replaceOrderTicketMessage(ticketChannel, updated, {
      content: '<@' + ticket.userId + '> O pedido foi cancelado e a reserva semanal do kit foi liberada pela equipe.',
      embeds: [],
      attachments: [],
      components: [],
      allowedMentions: { users: [ticket.userId], roles: [] }
    }).catch(error => {
      console.warn('[Asthen Stock] Não foi possível atualizar o cartão original do pedido:', error.message);
    });
  }
  await refreshOrderStaffPanel(interaction.guild, updated, { state: 'cancelled', detail: 'Cancelamento/estorno registrado por ' + interaction.user.username + '.' });
  return interaction.editReply(
    'Cancelamento registrado. A reserva semanal foi liberada no Supabase' +
    (release.already_released ? ' (a operação já havia sido aplicada)' : '') +
    '. Restante nesta semana: ' + String(release.remaining ?? '—') + '.'
  );
}

async function notifyAdminPrivately(interaction, content) {
  if (!interaction) return;
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch (error) {
    console.warn('[Asthen] Não foi possível enviar o aviso privado à equipe:', error.message);
  }
}

async function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}


function friendlyDeliveryMessage(status, originalMessage = '') {
  const original = String(originalMessage || '').toLowerCase();
  if (status === 'KIT_PENDING' && original.includes('offline')) {
    return 'O jogador estava offline. A entrega ficou reservada e será retomada quando ele entrar no servidor.';
  }
  if (status === 'KIT_PENDING') {
    return 'O inventário estava cheio. O kit foi guardado para retirada; libere espaço e use /dk claim para recebê-lo.';
  }
  const messages = {
    KIT_DELIVERED: 'Entrega confirmada pelo servidor.',
    PLAYER_OFFLINE: 'O jogador está offline e a entrega não pôde ser iniciada.',
    KIT_NOT_FOUND: 'O kit não foi encontrado no catálogo do servidor.',
    PLATFORM_MISMATCH: 'A conexão do jogador não foi identificada como Bedrock.',
    PLATFORM_UNVERIFIABLE: 'Não foi possível validar a conta do jogador.',
    KIT_DISABLED: 'O kit está desativado no servidor.',
    KIT_CORRUPT: 'O plugin encontrou dados inválidos ao preparar o kit.',
    INVENTORY_FULL: 'O inventário está cheio e o plugin não conseguiu guardar o kit.',
    DELIVERY_DISABLED: 'A entrega pelo Discord está desativada na configuração do plugin.',
    BACKPACK_UNAVAILABLE: 'A Mochila permanente não está disponível no servidor.',
    INVALID_REQUEST: 'O servidor recusou os dados enviados para a entrega.'
  };
  return messages[status] || (originalMessage
    ? 'Resposta técnica recebida do servidor; consulte o registro interno.'
    : 'O plugin não confirmou a entrega.');
}

async function deliverWithTimeoutRetry(payload) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await deliverKit(payload);
    } catch (error) {
      if (error.code !== 'BRIDGE_TIMEOUT' || attempt === 2) throw error;
      await wait(1500);
    }
  }
  throw new Error('Não foi possível concluir a entrega.');
}

async function processApprovedDelivery(channel, ticket, options = {}) {
  if (!ticket?.channelId) throw new Error('Ticket inválido para iniciar entrega.');
  const alreadyHeld = deliveryAttemptsInFlight.has(ticket.channelId);
  if (alreadyHeld && options.lockAlreadyHeld !== true) {
    return { skipped: true, reason: 'delivery_in_flight' };
  }
  if (!alreadyHeld) deliveryAttemptsInFlight.add(ticket.channelId);
  try {
    return await processApprovedDeliveryInternal(channel, ticket, options);
  } finally {
    deliveryAttemptsInFlight.delete(ticket.channelId);
  }
}

async function processApprovedDeliveryInternal(channel, ticket, { newRequest = false, interaction = null, recovery = false } = {}) {
  const retryableFinalFailures = new Set([
    'PLAYER_OFFLINE',
    'PLATFORM_MISMATCH',
    'PLATFORM_UNVERIFIABLE',
    'KIT_NOT_FOUND',
    'KIT_DISABLED',
    'INVENTORY_FULL',
    'DELIVERY_DISABLED',
    'KIT_CORRUPT',
    'INVALID_REQUEST',
    'BACKPACK_UNAVAILABLE'
  ]);
  if (['KIT_PENDING', 'PENDING', 'KIT_DELIVERED', 'SUCCESS', 'OK'].includes(ticket.deliveryStatus)) {
    throw new Error('Este pedido já está pendente/entregue e não pode gerar outra entrega.');
  }
  const previousPluginTimedOut = ticket.deliveryStatus === 'TIMEOUT'
    && (ticket.deliveryPluginFinal === true || getBridgeJob(ticket.deliveryRequestId || '')?.result?.status === 'TIMEOUT');
  if (newRequest && !retryableFinalFailures.has(ticket.deliveryStatus) && !previousPluginTimedOut) {
    throw new Error('Não é seguro criar outro request_id para o estado ' + String(ticket.deliveryStatus || 'desconhecido') + '.');
  }
  const requestId = newRequest
    ? 'ticket-' + ticket.channelId + '-' + randomUUID().slice(0, 8)
    : (ticket.deliveryRequestId || 'ticket-' + ticket.channelId);
  const persistedJob = getBridgeJob(ticket.deliveryRequestId || requestId);
  const requestPlatform = newRequest ? 'bedrock' : (persistedJob?.payload?.platform || ticket.platform || 'bedrock');
  const current = updateTicket(ticket.channelId, {
    deliveryRequestId: requestId,
    platform: requestPlatform,
    deliveryStatus: 'QUEUED',
    deliveryUpdatedAt: new Date().toISOString(),
    deliveryError: null,
    deliveryPluginFinal: false,
    deliveryResultNotificationPending: true,
    deliveryResultNotificationSent: false
  }) || ticket;
  appendTicketHistory(ticket.channelId, {
    type: 'delivery_queued',
    eventId: 'delivery-queued:' + requestId,
    requestId,
    player: current.minecraftNick,
    platform: current.platform,
    kit: current.kitName,
    newAttempt: newRequest === true
  });

  // A primeira mensagem de resultado será enviada apenas depois da resposta do plugin.

  let result;
  try {
    result = await measureInteractionStage('resposta da Bridge/plugin Minecraft', () => deliverWithTimeoutRetry({
      requestId,
      player: current.minecraftNick,
      platform: current.platform,
      kit: current.kitName,
      guildId: current.guildId,
      ticketId: current.channelId,
      timeoutMs: 60000
    }), 1200);
  } catch (error) {
    const timedOut = error.code === 'BRIDGE_TIMEOUT';
    const nextStatus = timedOut ? 'TIMEOUT' : 'WAITING';
    updateTicket(ticket.channelId, {
      deliveryStatus: nextStatus,
      deliveryError: String(error.message || 'Falha ao solicitar a entrega.'),
      deliveryPluginFinal: false,
      deliveryUpdatedAt: new Date().toISOString()
    });
    appendTicketHistory(ticket.channelId, {
      type: 'delivery_transport_error',
      requestId,
      status: nextStatus,
      message: String(error.message || '').slice(0, 500)
    });
    try {
      await replaceOrderTicketMessage(channel, current, {
        content: timedOut
          ? 'A entrega ainda não recebeu confirmação do Minecraft. O pedido continua salvo e pode ser consultado novamente com o mesmo identificador.'
          : 'A conexão com o Minecraft está indisponível. O pedido permanece salvo para recuperação; não crie outra compra.',
        components: [],
        allowedMentions: { users: [ticket.userId], roles: [] }
      });
    } catch (notificationError) {
      console.error('[Asthen] Não foi possível publicar o aviso de falha de conexão:', notificationError.message);
    }
    await refreshOrderStaffPanel(channel.guild, getTicket(ticket.channelId) || current, {
      state: 'failed',
      retryMode: 'same',
      detail: 'A comunicação com o servidor não respondeu. O pedido foi preservado e pode ser consultado novamente com o mesmo identificador.'
    }).catch(panelError => console.error('[Asthen] Não foi possível atualizar o painel interno da entrega:', panelError.message));
    try {
      await notifyAdminPrivately(
        interaction,
        (timedOut ? 'A entrega excedeu o tempo limite nas duas tentativas automáticas.' : 'Não foi possível alcançar a Bridge do Minecraft.') +
        ' O pedido foi preservado com o mesmo identificador. Detalhe técnico: ' +
        String(error.message || 'Sem resposta.')
      );
    } catch (staffError) {
      console.error('[Asthen] Não foi possível notificar a equipe sobre a falha de conexão:', staffError.message);
    }
    return;
  }

  const status = String(result.status || 'UNKNOWN');
  const alreadyOwnedBackpack = status === 'ALREADY_OWNED'
    && isPermanentBackpackProduct(current);
  const resultAt = new Date().toISOString();
  updateTicket(ticket.channelId, {
    ...(alreadyOwnedBackpack ? {
      orderStatus: 'cancelled',
      purchaseCancellationReason: 'ALREADY_OWNED',
      purchaseCancelledAt: resultAt,
      refundStatus: 'manual_required'
    } : {}),
    deliveryStatus: status,
    deliveryResponse: String(result.message || ''),
    deliveryUpdatedAt: resultAt,
    deliveryError: null,
    deliveryPluginFinal: true,
    deliveryResultNotificationSent: false
  });
  appendTicketHistory(ticket.channelId, {
    type: 'delivery_result',
    eventId: 'delivery-result:' + requestId,
    requestId,
    status,
    message: String(result.message || '').slice(0, 500),
    at: resultAt
  });

  const success = ['KIT_DELIVERED', 'KIT_PENDING', 'SUCCESS', 'OK', 'PENDING'].includes(status);
  const pluginFinalTimeout = status === 'TIMEOUT'
    && getBridgeJob(requestId)?.result?.status === 'TIMEOUT';
  const canRetryWithNewRequest = retryableFinalFailures.has(status) || pluginFinalTimeout;
  try {
    const resultMessage = makeDeliveryMessage({
      ...result,
      status,
      userId: ticket.userId,
      player: result.player || current.minecraftNick,
      kitDisplayName: current.kitDisplayName,
      kit: current.kitName,
      message: friendlyDeliveryMessage(status, result.message),
      pendingReason: ['KIT_PENDING', 'PENDING'].includes(status) && /offline/i.test(String(result.message || '')) ? 'offline' : 'inventory'
    });
    const resultComponents = [];
    await replaceOrderTicketMessage(channel, current, {
      content: resultMessage,
      components: resultComponents,
      allowedMentions: { users: [ticket.userId], roles: [] }
    });
    const latestTicket = getTicket(ticket.channelId) || current;
    const staffState = alreadyOwnedBackpack
      ? 'cancelled'
      : ['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status)
        ? 'delivered'
        : ['KIT_PENDING', 'PENDING'].includes(status)
          ? 'pending-delivery'
          : 'failed';
    await refreshOrderStaffPanel(channel.guild, latestTicket, {
      state: staffState,
      retryMode: canRetryWithNewRequest ? 'new' : 'same',
      detail: staffState === 'delivered'
        ? 'O servidor confirmou a entrega.'
        : staffState === 'pending-delivery'
          ? 'O kit permanece reservado no servidor. Acompanhe a atualização antes de encerrar o pedido.'
          : alreadyOwnedBackpack
            ? 'O jogador já possui a Mochila permanente. A compra foi cancelada e o reembolso precisa ser verificado manualmente.'
            : 'A entrega não foi concluída. Consulte o diagnóstico privado e escolha a próxima ação.'
    });
    updateTicket(ticket.channelId, {
      deliveryResultNotificationPending: false,
      deliveryResultNotificationSent: true,
      deliveryNotificationError: null
    });


  } catch (notificationError) {
    // The Minecraft result is already final. Never relabel a delivered kit as WAITING
    // merely because Discord failed to publish the embed.
    updateTicket(ticket.channelId, {
      deliveryResultNotificationPending: true,
      deliveryResultNotificationSent: false,
      deliveryNotificationError: String(notificationError.message || 'Falha ao notificar o ticket.')
    });
    console.error('[Asthen] A entrega foi processada, mas o embed do resultado não pôde ser publicado:', notificationError.message);
    try {
      await notifyAdminPrivately(interaction, 'A entrega respondeu com status ' + status +
        ', mas a mensagem de resultado não foi publicada no ticket. Request ID: ' + requestId);
    } catch (staffError) {
      console.error('[Asthen] Não foi possível notificar a equipe sobre a falha de mensagem:', staffError.message);
    }
  }

  if (alreadyOwnedBackpack) {
    await notifyAdminPrivately(
      interaction,
      'DiscordKitBridge respondeu ALREADY_OWNED. O jogador já possui uma mochila permanente; o pedido foi cancelado no bot e nenhuma nova concessão foi feita. O Pix precisa ser conferido e reembolsado manualmente pela equipe, pois o bot não está conectado a um provedor de estorno.'
    );
  } else if (!success) {
    try {
      await notifyAdminPrivately(
        interaction,
        'A entrega não foi concluída. Status: ' + status + '. ' +
        String(result.message || 'Confira a configuração do plugin.') +
        '\nO pedido foi preservado.'
      );
    } catch (staffError) {
      console.error('[Asthen] Não foi possível notificar a equipe sobre o resultado da entrega:', staffError.message);
    }
  }
}

async function setLegacyTicketPlatform(interaction) {
  const ticket = getTicket(interaction.channelId);
  if (!ticket || ticket.type !== 'shop' || ticket.orderStatus !== 'approved') {
    return replyPrivate(interaction, 'Este canal não contém um pedido aprovado que precise da migração.');
  }
  if (!isAdministrator(interaction)) {
    return replyPrivate(interaction, 'Somente administradores podem atualizar este pedido.');
  }
  const existingJob = getBridgeJob(ticket.deliveryRequestId || '');
  const platform = existingJob?.payload?.platform || 'bedrock';
  updateTicket(interaction.channelId, { platform });
  await interaction.reply({
    content: 'Este pedido foi migrado para Bedrock. Uma entrega já enfileirada mantém o payload original.',
    flags: MessageFlags.Ephemeral
  });
  void processApprovedDelivery(interaction.channel, getTicket(interaction.channelId), { interaction })
    .catch(error => console.error('[Asthen] Falha na entrega de pedido antigo:', error));
}



async function retryApprovedDelivery(interaction, mode) {
  const channelId = getActionTicketChannelId(interaction);
  const ticket = getTicket(channelId);
  if (!ticket || ticket.type !== 'shop' || ticket.orderStatus !== 'approved') {
    return replyPrivate(interaction, 'Este canal não possui um pedido pago aguardando entrega.');
  }
  if (!isAdministrator(interaction)) return replyPrivate(interaction, 'Somente administradores podem solicitar outra tentativa de entrega.');
  const ticketChannel = await fetchTextChannel(interaction.guild, channelId);
  if (!ticketChannel) return replyPrivate(interaction, 'Não encontrei o canal deste pedido.');
  if (deliveryAttemptsInFlight.has(channelId)) return replyPrivate(interaction, 'Já existe uma tentativa de entrega em andamento para este pedido.');
  if (['KIT_PENDING', 'PENDING'].includes(ticket.deliveryStatus)) {
    return replyPrivate(interaction, 'O produto já está pendente no servidor. O plugin atualizará este pedido quando concluir a entrega.');
  }
  if (['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(ticket.deliveryStatus)) {
    return replyPrivate(interaction, 'O servidor já confirmou a entrega deste produto. Uma nova tentativa não será criada.');
  }
  if (mode !== 'same' && mode !== 'new') return replyPrivate(interaction, 'Modo de tentativa inválido.');
  if (mode === 'same' && !ticket.deliveryRequestId) {
    return replyPrivate(interaction, 'Não encontrei o identificador da entrega anterior. A equipe precisa revisar o histórico antes de tentar novamente.');
  }

  const retryableFinalFailures = new Set([
    'PLAYER_OFFLINE', 'PLATFORM_MISMATCH', 'PLATFORM_UNVERIFIABLE',
    'KIT_NOT_FOUND', 'KIT_DISABLED', 'INVENTORY_FULL', 'DELIVERY_DISABLED',
    'KIT_CORRUPT', 'INVALID_REQUEST', 'BACKPACK_UNAVAILABLE'
  ]);
  const previousJob = getBridgeJob(ticket.deliveryRequestId || '');
  const previousPluginTimedOut = ticket.deliveryStatus === 'TIMEOUT'
    && (ticket.deliveryPluginFinal === true || previousJob?.result?.status === 'TIMEOUT');
  if (mode === 'new' && !retryableFinalFailures.has(ticket.deliveryStatus) && !previousPluginTimedOut) {
    return replyPrivate(interaction,
      'Não é seguro criar outra solicitação para este estado. Reutilize o mesmo identificador quando a falha for apenas de comunicação; uma nova tentativa exige resultado final do plugin.');
  }

  deliveryAttemptsInFlight.add(channelId);
  try {
    await interaction.reply({
      content: mode === 'new'
        ? 'Uma nova tentativa foi autorizada após falha final confirmada.'
        : 'A entrega será consultada novamente com o mesmo identificador, sem criar outra compra.',
      flags: MessageFlags.Ephemeral
    });
  } catch (error) {
    deliveryAttemptsInFlight.delete(channelId);
    throw error;
  }
  void processApprovedDelivery(ticketChannel, ticket, {
    newRequest: mode === 'new',
    interaction,
    lockAlreadyHeld: true
  }).catch(error => {
    console.error('[Asthen] Falha ao tentar entregar o kit:', error);
  });
}

async function openSupportTicket(interaction, kind) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const player = getInteractionPlayerRegistration(interaction);
  const result = await createPrivateTicket({
    guild: interaction.guild,
    user: interaction.user,
    type: kind,
    minecraftNick: player?.minecraft_nick || null
  });

  if (!result.alreadyOpen) {
    await result.channel.send({
      embeds: [makeSupportTicketEmbed(kind, interaction.user, player?.minecraft_nick || '')],
      components: [makeCloseRow()],
      allowedMentions: { users: [interaction.user.id], roles: [] }
    });
  }

  return interaction.editReply({
    content: result.alreadyOpen ? 'Você já tem um atendimento aberto.' : 'Atendimento aberto.',
    components: [makeChannelLinkRow(result.channel)]
  });
}

async function handleShopNickSubmit(interaction, requestedRevision) {
  if (!interaction.guild) return replyPrivate(interaction, 'Use a loja dentro do servidor Coin MC.');
  const draft = getPurchaseDraft(interaction.guildId, interaction.user.id);
  if (!draft || draft.revision !== requestedRevision || draft.stage !== 'review') {
    return replyPrivate(interaction, 'Esta compra expirou ou já está sendo processada. Abra a loja novamente.');
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const identity = await saveMinecraftIdentityForMember(
      member,
      String(interaction.fields.getTextInputValue('minecraft-nick') || '').trim().replace(/^\++/, ''),
      'loja',
      draft.platform
    );

    draft.minecraftNick = identity.record.minecraft_nick;
    savePurchaseDraft(interaction.guildId, interaction.user.id, draft);

    return confirmPurchase(interaction, requestedRevision, {
      alreadyAcknowledged: true,
      identityErrors: identity.sync.errors
    });
  } catch (error) {
    return interaction.editReply({
      content: error.message || 'Não foi possível salvar seu nick Minecraft.'
    });
  }
}

async function handleTikTokCommand(interaction) {
  if (!isAdministrator(interaction)) {
    return replyPrivate(interaction, 'Somente administradores podem publicar vídeos no canal de novidades.');
  }
  if (normalizeChannelName(interaction.channel?.name) !== 'comandosadm') {
    return replyPrivate(interaction, 'Use este comando no canal #comandos-adm. O vídeo será enviado automaticamente para #vídeos-novos.');
  }

  const link = interaction.options.getString('link', true);
  const frame = interaction.options.getAttachment('frame', false);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const result = await publishTikTokVideo(interaction.guild, link, frame);
    const frameText = result.frameAttached
      ? 'A imagem enviada foi incluída no card.'
      : 'O card foi publicado sem imagem de capa.';
    return interaction.editReply(
      '**Publicação no ar em #' + result.channel.name + '!**\n' +
      (result.title ? '**' + result.title.replace(/[*_~|]/g, '') + '**\n' : '') +
      frameText + '\n[Ver anúncio no Discord](' + result.message.url + ')'
    );
  } catch (error) {
    console.error('[Asthen TikTok] Falha ao publicar vídeo:', error);
    return interaction.editReply('**Não foi possível publicar.** ' + (error.message || 'Confira o link e tente novamente.'));
  }
}
async function handleCommand(interaction) {
  if (!interaction.guild) return replyPrivate(interaction, 'Use este comando dentro do servidor.');
  if (interaction.commandName === 'kit') return handleKitCommand(interaction);
  if (interaction.commandName === 'cupom') return handleCouponCommand(interaction);
  if (interaction.commandName === 'videos') return handleTikTokCommand(interaction);
  if (interaction.commandName === 'backup') return handleBackupCommand(interaction);
  if (interaction.commandName === 'minecraft') return handleBridgeCommand(interaction);
}

export async function handleInteraction(interaction) {
  if (requiresAdministrator(interaction) && !isInteractionAuthorized(interaction)) {
    return replyPrivate(interaction, 'Esta ação exige a permissão Administrator do Discord no servidor.');
  }
  if (interaction.isChatInputCommand()) return handleCommand(interaction);

  if (interaction.isButton()) {
    if (interaction.customId.startsWith('coupon-admin:')) return handleCouponAdminButton(interaction);
    if (interaction.customId === 'kit:store-image') return interaction.showModal(makeShopImageModal(getGuildConfig(interaction.guildId).shopBannerImageUrl));
    if (interaction.customId.startsWith('support:open:')) {
      return openSupportTicket(interaction, interaction.customId.split(':')[2]);
    }

    if (interaction.customId === 'shop:catalog') return openCatalog(interaction);
    if (interaction.customId.startsWith('shop:page:')) {
      return handleCatalogPage(interaction, Number(interaction.customId.split(':')[2]));
    }
    if (interaction.customId.startsWith('kit:admin-page:edit:')) {
      return handleKitAdminPage(interaction, Number(interaction.customId.split(':')[3]));
    }
    if (interaction.customId.startsWith('kit:store-delete:confirm:')) return handleKitStoreDeleteConfirm(interaction);
    if (interaction.customId.startsWith('kit:store-delete:cancel:')) return handleKitStoreDeleteCancel(interaction);
    if (interaction.customId.startsWith('shop:buy:')) {
      return beginPurchaseWithKit(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('shop:continue:')) return continuePurchase(interaction, interaction.customId.split(':').at(-1));
    if (interaction.customId.startsWith('shop:switch-kit:')) {
      return switchPurchaseKit(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('shop:kit-confirm:')) {
      return confirmSelectedKit(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('shop:edit-platform:')) {
      return setPurchasePlatform(interaction, 'bedrock', interaction.customId.split(':').at(-1));
    }
    if (interaction.customId.startsWith('shop:platform:')) {
      const parts = interaction.customId.split(':');
      return setPurchasePlatform(interaction, parts[2], parts.at(-1));
    }
    if (interaction.customId.startsWith('delivery:set-platform:')) {
      return setLegacyTicketPlatform(interaction);
    }
    if (interaction.customId.startsWith('shop:coupon-remove:')) {
      return removePurchaseCoupon(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('shop:coupon:')) {
      return openPurchaseCouponModal(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('shop:confirm:')) {
      return confirmPurchase(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('shop:cancel:')) {
      return cancelPurchase(interaction, interaction.customId.split(':')[2]);
    }
    if (interaction.customId.startsWith('ticket:close')) return closeTicket(interaction);
    if (interaction.customId === 'pix:copy') return showPixKey(interaction);
    if (interaction.customId.startsWith('order:approve')) return decideOrder(interaction, 'approved');
    if (interaction.customId.startsWith('order:reject')) return decideOrder(interaction, 'rejected');
    if (interaction.customId.startsWith('order:release-stock')) return requestStockRelease(interaction);
    if (interaction.customId.startsWith('delivery:confirm-manual:yes')) return confirmManualDelivery(interaction);
    if (interaction.customId === 'delivery:confirm-manual:no') {
      return replyPrivate(interaction, 'Confirmação cancelada. Nada foi alterado no pedido.');
    }
    if (interaction.customId.startsWith('delivery:confirm-manual')) return requestManualDeliveryConfirmation(interaction);
    if (interaction.customId.startsWith('delivery:retry:')) {
      return retryApprovedDelivery(interaction, interaction.customId.split(':')[2]);
    }
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('coupon-admin:')) {
    return handleCouponSelection(interaction);
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'support:select') {
    return openSupportTicket(interaction, interaction.values[0]);
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('shop:platform-select:')) {
    return setPurchasePlatform(interaction, interaction.values[0], interaction.customId.split(':').at(-1));
  }
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('shop:select')) {
    return handleCatalogSelection(interaction);
  }
  if (interaction.isStringSelectMenu() && interaction.customId === 'kit:edit-select') {
    return handleKitAdminSelection(interaction);
  }
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('kit:edit-field:')) {
    return handleKitEditFieldSelection(interaction);
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === 'coupon-admin:create-submit') return handleCouponCreateSubmit(interaction);
    if (interaction.customId.startsWith('shop:nick-submit:')) {
      return handleShopNickSubmit(interaction, interaction.customId.split(':').at(-1));
    }
    if (interaction.customId === 'order:release-stock:submit' || interaction.customId.startsWith('order:release-stock:submit:')) return submitStockRelease(interaction);
    if (interaction.customId.startsWith('kit:edit-modal:')) return handleKitEditModal(interaction);
    if (interaction.customId.startsWith('shop:coupon-submit:')) return applyPurchaseCoupon(interaction, interaction.customId.split(':')[2]);
  }}

// Reativa o cartão de pagamento original depois que o painel existente da equipe
// foi identificado. A rotina de inicialização nunca publica um segundo cartão.
async function restoreBuyerPaymentCard(guild, ticket) {
  const channel = await fetchTextChannel(guild, ticket.channelId);
  if (!channel) throw new Error('Canal do pedido indisponível.');
  const message = await findOrderTicketMessage(channel, ticket);
  if (!message) throw new Error('O cartão de pagamento original não foi encontrado; nenhuma mensagem nova foi criada.');

  const freeOfCharge = Number(ticket.kitPriceCents) === 0;
  const kit = {
    name: ticket.kitName || 'Kit',
    displayName: ticket.kitDisplayName || ticket.kitName || 'Kit',
    price: ticket.kitPrice || '—',
    priceCents: ticket.kitPriceCents
  };
  const coupon = ticket.couponCode ? {
    code: ticket.couponCode,
    originalPriceCents: ticket.kitOriginalPriceCents,
    discountCents: ticket.couponDiscountCents,
    finalPriceCents: ticket.kitPriceCents
  } : null;
  await message.edit({
    content: '',
    embeds: [makeOrderEmbed({
      userId: ticket.userId,
      kit,
      minecraftNick: ticket.minecraftNick,
      platform: ticket.platform || 'bedrock',
      coupon
    })],
    files: freeOfCharge ? [] : [{ attachment: PIX_QR_IMAGE_PATH, name: PIX_QR_FILENAME }],
    attachments: [],
    components: freeOfCharge ? [] : [makePixCopyControls()],
    allowedMentions: { users: [], roles: [] }
  });
  updateTicket(ticket.channelId, { orderMessageId: message.id, staffPanelPending: false });
  return true;
}

async function suspendBuyerPaymentCard(guild, ticket) {
  const channel = await fetchTextChannel(guild, ticket.channelId);
  if (!channel) return false;
  const message = await findOrderTicketMessage(channel, ticket);
  if (!message) return false;
  const alreadySuspended = String(message.content || '').includes('Não faça o Pix')
    && !(message.embeds || []).length
    && !(message.components || []).length;
  if (!alreadySuspended) {
    await message.edit({
      content: 'Este pedido está aguardando a equipe. **Não faça o Pix até o painel de análise ser restabelecido.**',
      embeds: [],
      attachments: [],
      components: [],
      allowedMentions: { users: [], roles: [] }
    });
  }
  updateTicket(ticket.channelId, { orderMessageId: message.id, staffPanelPending: true });
  return true;
}

export async function synchronizeOpenOrderStaffPanels(client) {
  const candidates = listTickets().filter(ticket =>
    ticket.type === 'shop' && ticket.status === 'open' &&
    ['pending', 'approved'].includes(ticket.orderStatus)
  );
  let updated = 0;
  for (const ticket of candidates) {
    const guild = client.guilds.cache.get(ticket.guildId)
      ?? await client.guilds.fetch(ticket.guildId).catch(() => null);
    if (!guild) continue;
    let state = 'pending';
    let detail = 'Pedido aguardando análise da equipe.';
    let retryMode = 'same';
    if (ticket.orderStatus === 'approved') {
      const status = String(ticket.deliveryStatus || '');
      if (['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status)) {
        state = 'delivered';
        detail = 'O servidor confirmou a entrega.';
      } else if (['KIT_PENDING', 'PENDING'].includes(status)) {
        state = 'pending-delivery';
        detail = 'O kit permanece reservado no servidor. Acompanhe a atualização antes de encerrar.';
      } else if (['TIMEOUT', 'WAITING'].includes(status)) {
        state = 'failed';
        detail = 'A comunicação com o servidor precisa ser consultada novamente. O pedido foi preservado.';
        const bridgeJob = getBridgeJob(ticket.deliveryRequestId || '');
        const pluginFinalTimeout = status === 'TIMEOUT'
          && (ticket.deliveryPluginFinal === true || bridgeJob?.result?.status === 'TIMEOUT');
        retryMode = pluginFinalTimeout ? 'new' : 'same';
      } else if (['PLAYER_OFFLINE', 'PLATFORM_MISMATCH', 'PLATFORM_UNVERIFIABLE', 'KIT_NOT_FOUND', 'KIT_DISABLED', 'INVENTORY_FULL', 'DELIVERY_DISABLED', 'KIT_CORRUPT', 'INVALID_REQUEST', 'BACKPACK_UNAVAILABLE'].includes(status)) {
        state = 'failed';
        detail = 'A entrega precisa de revisão. Consulte o diagnóstico e escolha a próxima ação.';
        retryMode = 'new';
      } else {
        state = 'processing';
        detail = 'Pagamento confirmado. A entrega está em processamento ou aguarda reconciliação.';
      }
    }
    try {
      const panelUpdated = await refreshOrderStaffPanel(guild, ticket, { state, detail, retryMode });
      if (panelUpdated) {
        updated += 1;
        if (ticket.orderStatus === 'pending' && ticket.staffPanelPending === true) {
          await restoreBuyerPaymentCard(guild, ticket);
        } else if (ticket.orderStatus === 'approved' && ticket.staffPanelPending === true) {
          updateTicket(ticket.channelId, { staffPanelPending: false });
        }
      } else if (ticket.orderStatus === 'pending' && ticket.staffPanelPending !== true) {
        await suspendBuyerPaymentCard(guild, ticket);
      }
    } catch (error) {
      console.warn('[Asthen Orders] Não foi possível identificar/atualizar o painel do pedido ' + ticket.channelId + ': ' + error.message);
      if (ticket.orderStatus === 'pending' && ticket.staffPanelPending !== true) {
        await suspendBuyerPaymentCard(guild, ticket).catch(suspendError => {
          console.error('[Asthen Orders] Não foi possível suspender o cartão Pix do pedido ' + ticket.channelId + ':', suspendError.message);
        });
      }
    }
  }
  return { checked: candidates.length, updated };
}

export async function recoverApprovedDeliveries(client) {
  const recoverableStatuses = new Set([undefined, null, 'QUEUED', 'TIMEOUT', 'WAITING']);
  const candidates = listTickets().filter(ticket =>
    ticket.type === 'shop'
    && ticket.status !== 'closed'
    && ticket.orderStatus === 'approved'
    && recoverableStatuses.has(ticket.deliveryStatus)
  );

  for (const ticket of candidates) {
    if (deliveryAttemptsInFlight.has(ticket.channelId)) continue;
    const requestId = ticket.deliveryRequestId || ('ticket-' + ticket.channelId);
    const job = getBridgeJob(requestId);
    if (job?.result) continue; // the Bridge replays the persisted result to the ticket handler
    const platform = job?.payload?.platform || ticket.platform || 'bedrock';
    if (ticket.platform !== platform) updateTicket(ticket.channelId, { platform });

    const guild = client.guilds.cache.get(ticket.guildId)
      ?? await client.guilds.fetch(ticket.guildId).catch(() => null);
    if (!guild) continue;
    const channel = guild.channels.cache.get(ticket.channelId)
      ?? await guild.channels.fetch(ticket.channelId).catch(() => null);
    if (!channel?.send) continue;

    try {
      await processApprovedDelivery(channel, { ...ticket, platform }, { recovery: true });
    } catch (error) {
      console.error('[Asthen] Não foi possível retomar a entrega ' + requestId + ':', error.message);
    }
  }
}
