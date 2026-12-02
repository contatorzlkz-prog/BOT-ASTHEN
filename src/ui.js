import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder
} from 'discord.js';
import { CONFIG, hexToInt } from './config.js';
import { isPermanentBackpackProduct } from './products.js';

export const PANEL_LAYOUT_VERSION = '2.25.0';

const brandColor = () => hexToInt(CONFIG.brand.color);

function safeImageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

const supportOptions = [
  {
    value: 'compras',
    label: 'Compras & Kits',
    description: 'Dúvidas sobre kits, pedidos e pagamentos.',
    emoji: '🛒'
  },
  {
    value: 'servidor',
    label: 'Ajuda no Servidor',
    description: 'Problemas para entrar, jogar ou usar comandos.',
    emoji: '⛏️'
  },
  {
    value: 'bugs',
    label: 'Reportar Problema',
    description: 'Erros, falhas e comportamentos inesperados.',
    emoji: '🐛'
  },
  {
    value: 'denuncias',
    label: 'Denúncias',
    description: 'Relate jogadores ou situações que precisam de análise.',
    emoji: '🛡️'
  },
  {
    value: 'outros',
    label: 'Outros Assuntos',
    description: 'Sugestões e assuntos que não se encaixam acima.',
    emoji: '💬'
  }
];

const supportTitles = {
  ...Object.fromEntries(supportOptions.map(option => [option.value, option.label])),
  bug: 'Reportar bug',
  hack: 'Reportar hack',
  duvida: 'Tirar dúvida',
  geral: 'Outro assunto'
};

const supportColor = kind => hexToInt(CONFIG.support.colors[kind], brandColor());

function displayKitName(kit) {
  const value = String(kit?.displayName || kit?.name || 'Kit');
  return value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

function normalizeVisibleText(value) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\\t/g, '\t');
}

function canBuyKit(kit) {
  return kit?.enabled !== false
    && kit?.manuallyUnavailable !== true
    && kit?.missingFromPlugin !== true
    && kit?.pluginForSale === true
    && kit?.forSale === true
    && (isPermanentBackpackProduct(kit)
      || !(Number.isInteger(kit?.weeklyRemaining) && kit.weeklyRemaining <= 0));
}

export function makeRegistrationPanel() {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Registro Minecraft')
    .setDescription(
      'Libere seu acesso ao servidor vinculando seu Discord ao seu nick Minecraft.\n\n' +
      '**Como funciona**\n' +
      '1. Clique em Registrar Minecraft e informe seu nick.\n' +
      '2. Confira o nick e confirme novamente.\n' +
      '3. Aguarde 3 segundos para receber o cargo Membro.\n\n' +
      'Quando o cargo for aplicado, este canal ficará oculto automaticamente para você. ' +
      'O canal não será apagado: ele continuará disponível para quem ainda precisa se registrar.'
    );
  const button = new ButtonBuilder()
    .setCustomId('registration:open')
    .setLabel('Registrar Minecraft')
    .setStyle(ButtonStyle.Primary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

export function makeSupportPanel() {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Atendimento')
    .setDescription(
      'Precisa de ajuda? Escolha o assunto no menu abaixo. O bot abrirá um canal privado para você e para a equipe de atendimento.\n\n' +
      'Explique o que aconteceu e envie prints ou logs quando ajudarem. A equipe continuará a conversa nesse canal.'
    );

  const menu = new StringSelectMenuBuilder()
    .setCustomId('support:select')
    .setPlaceholder('Selecione o assunto do atendimento...')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(supportOptions.map(option => ({
      label: option.label,
      description: option.description,
      value: option.value,
      emoji: option.emoji
    })));

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

export function makeShopPanel() {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Loja ASTHEN')
    .setDescription(
      CONFIG.shop.panelDescription +
      '\n\nAbra o catálogo para consultar os kits, preços e disponibilidade atualizados.'
    );
  const button = new ButtonBuilder()
    .setCustomId('shop:catalog')
    .setLabel('Ver kits disponíveis')
    .setStyle(ButtonStyle.Primary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}


export function makeCatalogMenu(kits = [], page = 0) {
  const pageSize = Math.min(25, Math.max(1, Number(CONFIG.shop.maxKits) || 25));
  const sorted = [...kits]
    .sort((a, b) => Number(canBuyKit(b)) - Number(canBuyKit(a)));
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(totalPages - 1, Math.max(0, Number.isInteger(page) ? page : 0));
  const listed = sorted.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const menu = new StringSelectMenuBuilder()
    .setCustomId('shop:select:' + currentPage)
    .setPlaceholder(listed.length ? 'Escolha um kit para ver os detalhes...' : 'Nenhum kit disponível')
    .setMinValues(1)
    .setMaxValues(1);

  if (!listed.length) {
    menu.setDisabled(true).addOptions({
      label: 'Nenhum kit disponível',
      description: 'Aguardando sincronização do DiscordKitBridge.',
      value: 'catalog-empty'
    });
    return new ActionRowBuilder().addComponents(menu);
  }

  menu.addOptions(listed.map(kit => {
      const permanentBackpack = isPermanentBackpackProduct(kit);
      const hasWeeklyStock = !permanentBackpack && Number.isInteger(kit.weeklyRemaining);
      const soldOut = hasWeeklyStock && kit.weeklyRemaining <= 0;
      const available = canBuyKit(kit);
      const weeklyLimit = Number.isInteger(kit.weeklyLimit) && kit.weeklyLimit > 0
        ? kit.weeklyLimit : 10;
      const stockDescription = permanentBackpack
        ? 'Permanente'
        : hasWeeklyStock
          ? Math.max(0, kit.weeklyRemaining) + '/' + weeklyLimit + ' disponíveis'
          : '';
      const priceDescription = String(kit.price || 'Preço indisponível');
      const reason = soldOut
        ? 'Limite semanal atingido · ' + stockDescription + ' · volta domingo 00h'
        : kit.missingFromPlugin
          ? 'Removido do servidor'
          : kit.manuallyUnavailable
            ? 'Indisponível pela equipe'
            : kit.pluginEnabled === false || kit.enabled === false
              ? 'Desativado no servidor'
              : kit.pluginForSale !== true
                ? (kit.priceCents ? 'Venda desativada no plugin' : 'Preço ainda não definido no Minecraft')
                : priceDescription + (stockDescription ? ' · ' + stockDescription : '');
      return {
        label: (soldOut ? 'Esgotado · ' : available ? '' : 'Indisponível · ')
          .concat(displayKitName(kit)).slice(0, 100),
        description: reason.slice(0, 100),
        value: String(kit.id)
      };
    }));
  return new ActionRowBuilder().addComponents(menu);
}

export function makeCatalogPaginationRow(page, totalPages) {
  if (totalPages <= 1) return null;
  const currentPage = Math.min(totalPages - 1, Math.max(0, Number(page) || 0));
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('shop:page:' + (currentPage - 1))
      .setLabel('Anterior')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(currentPage <= 0),
    new ButtonBuilder()
      .setCustomId('shop:page:info')
      .setLabel('Página ' + (currentPage + 1) + '/' + totalPages)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId('shop:page:' + (currentPage + 1))
      .setLabel('Próxima')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(currentPage >= totalPages - 1)
  );
}

export function makeKitAdminMenu(kits = [], page = 0) {
  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(kits.length / pageSize));
  const currentPage = Math.min(totalPages - 1, Math.max(0, Number.isInteger(page) ? page : 0));
  const listed = kits.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const menu = new StringSelectMenuBuilder()
    .setCustomId('kit:edit-select')
    .setPlaceholder('Selecione um kit · página ' + (currentPage + 1) + '/' + totalPages)
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(listed.map(kit => {
      const status = kit.storeVisible === false
        ? 'Retirado da loja'
        : kit.missingFromPlugin
          ? 'Removido do servidor'
          : kit.pluginEnabled === false
            ? 'Desativado no Minecraft'
            : kit.pluginForSale !== true
              ? (kit.priceCents ? 'Venda desativada' : 'Sem preço no Minecraft')
              : String(kit.price || 'À venda');
      return {
        label: (kit.storeVisible === false ? 'Fora da loja · ' : canBuyKit(kit) ? '' : 'Indisponível · ')
          .concat(displayKitName(kit)).slice(0, 100),
        description: (status + ' · ' + String(kit.name)).slice(0, 100),
        value: String(kit.id)
      };
    }));
  return new ActionRowBuilder().addComponents(menu);
}

export function makeKitAdminPaginationRow(page, totalPages) {
  if (totalPages <= 1) return null;
  const currentPage = Math.min(totalPages - 1, Math.max(0, Number(page) || 0));
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('kit:admin-page:edit:' + (currentPage - 1))
      .setLabel('Anterior')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(currentPage <= 0),
    new ButtonBuilder()
      .setCustomId('kit:admin-page:edit:info')
      .setLabel('Página ' + (currentPage + 1) + '/' + totalPages)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId('kit:admin-page:edit:' + (currentPage + 1))
      .setLabel('Próxima')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(currentPage >= totalPages - 1)
  );
}

export function makeKitEditFieldMenu(kit) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('kit:edit-field:' + kit.id)
    .setPlaceholder('O que deseja alterar?')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      { label: 'Nome exibido na loja', description: 'Nome que o cliente verá no catálogo.', value: 'displayName' },
      { label: 'Descrição', description: 'Texto que aparece na prévia da loja.', value: 'description' },
      { label: 'Imagem', description: 'Link HTTPS da imagem do kit.', value: 'imageUrl' },
      {
        label: kit.storeVisible === false ? 'Recolocar na loja' : 'Excluir da loja',
        description: kit.storeVisible === false
          ? 'Volta a aparecer no catálogo do Discord.'
          : 'Remove só do catálogo do Discord; não apaga no Minecraft.',
        value: kit.storeVisible === false ? 'restoreFromStore' : 'removeFromStore'
      }
    );
  return new ActionRowBuilder().addComponents(menu);
}

export function makeKitStoreDeleteControls(kit) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('kit:store-delete:confirm:' + kit.id)
      .setLabel('Confirmar exclusão')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('kit:store-delete:cancel:' + kit.id)
      .setLabel('Cancelar')
      .setStyle(ButtonStyle.Secondary)
  );
}

export function makeKitPreviewEmbed(kit) {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle(displayKitName(kit))
    .setDescription(normalizeVisibleText(kit.description || 'Descrição em atualização.'))
    .addFields(
      { name: 'Preço', value: String(kit.price || 'Não definido no Minecraft'), inline: true },
      { name: 'Venda', value: kit.forSale === true ? 'Disponível' : 'Indisponível', inline: true }
    );
  if (isPermanentBackpackProduct(kit)) {
    embed.addFields({ name: 'Unidades', value: 'Permanente', inline: true });
  } else if (Number.isInteger(kit.weeklyRemaining)) {
    embed.addFields({
      name: 'Estoque desta semana',
      value: kit.weeklyRemaining + '/' + (kit.weeklyLimit || 10) +
        ' unidades disponíveis. Reinicia domingo às 00:00 (Brasília).',
      inline: false
    });
  }
  const image = safeImageUrl(kit.imageUrl);
  if (image) embed.setImage(image);
  return embed;
}

export function makeKitPreviewControls(draft) {
  const revision = String(draft.revision || '0');
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('shop:switch-kit:' + revision)
      .setLabel('Trocar kit')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('shop:kit-confirm:' + revision)
      .setLabel('Confirmar kit')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('shop:cancel:' + revision)
      .setLabel('Cancelar')
      .setStyle(ButtonStyle.Danger)
  );
}

export function makeSupportTicketEmbed(kind, user, minecraftNick = '') {
  const descriptions = CONFIG.support.descriptions;
  return new EmbedBuilder()
    .setColor(supportColor(kind))
    .setTitle(supportTitles[kind] || 'Atendimento')
    .setDescription(
      '**Solicitante:** <@' + user.id + '>' +
      (minecraftNick ? '\n**Minecraft:** ' + normalizeVisibleText(minecraftNick) : '') + '\n\n' +
      normalizeVisibleText(descriptions[kind] || descriptions.outros || 'Descreva o assunto para a equipe.') +
      '\n\nEnvie aqui os detalhes e imagens que ajudem a equipe.'
    )
    .setTimestamp();
}


export function makePurchaseReviewEmbed(draft) {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Confira sua compra')
    .setDescription(CONFIG.shop.reviewDescription)
    .addFields(
      { name: 'Kit', value: displayKitName(draft.kit), inline: true },
      { name: 'Preço', value: String(draft.kit.price), inline: true },
      { name: 'Identificação Minecraft', value: String(draft.minecraftNick || 'Não cadastrada'), inline: true }
    );
  if (isPermanentBackpackProduct(draft.kit)) {
    embed.addFields({ name: 'Unidades', value: 'Permanente', inline: true });
  } else if (Number.isInteger(draft.kit.weeklyRemaining)) {
    embed.addFields({
      name: 'Estoque semanal',
      value: draft.kit.weeklyRemaining + '/' + (draft.kit.weeklyLimit || 10) +
        ' disponíveis no momento. A unidade só é reservada quando a equipe confirma o pagamento.',
      inline: false
    });
  }
  const image = safeImageUrl(draft.kit.imageUrl);
  if (image) embed.setThumbnail(image);
  return embed;
}

export function makePurchaseReviewControls(draft) {
  const revision = String(draft.revision || '0');
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('shop:confirm:' + revision).setLabel('Confirmar pedido').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('shop:switch-kit:' + revision).setLabel('Trocar kit').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('shop:cancel:' + revision).setLabel('Cancelar').setStyle(ButtonStyle.Danger)
  );
}

export function makePlatformControls(draft) {
  const revision = String(draft.revision || '0');
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('shop:platform:java:' + revision).setLabel('Minecraft Java').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('shop:platform:bedrock:' + revision).setLabel('Minecraft Bedrock').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('shop:cancel:' + revision).setLabel('Cancelar').setStyle(ButtonStyle.Danger)
  );
}


export function makeOrderEmbed({ userId, kit, minecraftNick, platform }) {
  const backpack = isPermanentBackpackProduct(kit);
  const description = backpack
    ? 'Pague **' + String(kit.price || '—') + '** via Pix e envie o comprovante neste ticket. O servidor verifica se o jogador já possui a mochila.'
    : 'Pague **' + String(kit.price || '—') + '** via Pix e envie o comprovante neste ticket. A equipe confirma após conferir o pagamento.';
  return new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Pagamento · ' + displayKitName(kit))
    .setDescription(description)
    .addFields({
      name: 'Nick Minecraft',
      value: String(minecraftNick || 'Não cadastrado'),
      inline: true
    })
    .setImage('attachment://pix-keybytes.png')
    .setTimestamp();
}

export function makeDeliveryMessage(result) {
  const status = String(result.status || 'UNKNOWN');
  const kit = displayKitName({ displayName: result.kitDisplayName || result.kit, name: result.kit || 'Kit' });
  const player = normalizeVisibleText(result.player || 'jogador');
  const mention = result.userId ? '<@' + result.userId + '> ' : '';
  if (status === 'ALREADY_OWNED' && isPermanentBackpackProduct(result)) {
    return mention + '❌ Sua compra da mochila foi cancelada: **' + player + '** já possui uma mochila permanente. Nenhuma nova mochila foi concedida. A equipe foi avisada para verificar o reembolso Pix.';
  }
  if (['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status) && isPermanentBackpackProduct(result)) {
    return mention + '✅ A mochila permanente foi ativada para **' + player + '** no servidor.';
  }
  if (status === 'KIT_DELIVERED' || status === 'SUCCESS' || status === 'OK') {
    return mention + '✅ Kit **' + kit + '** entregue para **' + player + '** no Minecraft.';
  }
  if (status === 'PENDING' && isPermanentBackpackProduct(result)) {
    return mention + '🕒 A concessão da mochila permanente está pendente no servidor. A equipe foi avisada; não é necessário liberar espaço no inventário nem usar /dk claim.';
  }
  if (status === 'KIT_PENDING' || status === 'PENDING') {
    return mention + (result.pendingReason === 'offline'
      ? '🕒 O kit **' + kit + '** foi reservado. Ele será entregue quando **' + player + '** entrar no servidor.'
      : '🕒 O kit **' + kit + '** ficou guardado. Libere um espaço no inventário e use /dk claim para receber.');
  }
  const detail = normalizeVisibleText(result.message || 'A equipe precisa verificar a integração e o servidor.');
  return mention + '⚠️ Não foi possível entregar **' + kit + '** para **' + player + '**. ' + detail + ' (status: ' + status + ').';
}

export function makeDeliveryEmbed(result) {
  const status = String(result.status || 'UNKNOWN');
  const delivered = status === 'KIT_DELIVERED';
  const pending = status === 'KIT_PENDING';
  const offlinePending = pending && result.pendingReason === 'offline';
  return new EmbedBuilder()
    .setColor(delivered ? 0x3BA55D : pending ? 0xD4A72C : 0xD45B5B)
    .setTitle(
      delivered ? 'Kit entregue no Minecraft'
        : offlinePending ? 'Kit reservado até o jogador entrar'
          : pending ? 'Kit guardado para retirada'
            : 'Resultado da entrega'
    )
    .setDescription(
      String(result.message || (delivered
        ? 'O plugin confirmou a entrega do kit.'
        : pending
          ? 'O plugin guardou o kit completo como pendente.'
          : 'O plugin não confirmou a entrega. Confira o resultado e tente novamente quando necessário.')) +
      (delivered
        ? '\n\nO kit foi entregue dentro de uma Shulker Box.'
        : offlinePending
          ? '\n\nO servidor tentará entregar automaticamente quando o jogador entrar.'
          : pending
            ? '\n\nO jogador deve liberar espaço no inventário e usar /dk claim para receber a Shulker Box.'
            : '')
    )
    .addFields(
      { name: 'Jogador', value: String(result.player || '—'), inline: true },
      { name: 'Kit', value: String(result.kit || '—'), inline: true },
      { name: 'Plataforma', value: result.platform === 'bedrock' ? 'Bedrock' : result.platform === 'java' ? 'Java' : '—', inline: true },
      { name: 'Status', value: status, inline: true }
    )
    .setTimestamp();
}

export function makeDeliveryRetryControls(mode = 'same') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('delivery:retry:' + mode)
      .setLabel(mode === 'new' ? 'Criar nova tentativa' : 'Tentar novamente')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('ticket:close')
      .setLabel('Fechar')
      .setStyle(ButtonStyle.Secondary)
  );
}

export function makeDeliveryPlatformControls() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('delivery:set-platform:java')
      .setLabel('Definir Java')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('delivery:set-platform:bedrock')
      .setLabel('Definir Bedrock')
      .setStyle(ButtonStyle.Success)
  );
}

export function makeOrderControls() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:close')
      .setLabel('Fechar')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('order:approve')
      .setLabel('Confirmar')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('order:reject')
      .setLabel('Recusar')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('pix:copy')
      .setLabel('Copiar Pix')
      .setStyle(ButtonStyle.Primary)
  );
}

export function makeApprovedOrderControls() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('order:release-stock')
      .setLabel('Registrar cancelamento/estorno')
      .setStyle(ButtonStyle.Danger)
  );
}

export function makeCloseRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:close')
      .setLabel('Fechar')
      .setStyle(ButtonStyle.Secondary)
  );
}

export function makeChannelLinkRow(channel) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Ir para o canal')
      .setStyle(ButtonStyle.Link)
      .setURL('https://discord.com/channels/' + channel.guild.id + '/' + channel.id)
  );
}

export function makeOrderLogEmbed({ ticket, decision, staffUser }) {
  const closed = decision === 'closed_without_result';
  const approved = decision === 'approved';
  const released = decision === 'refunded';
  const alreadyOwned = decision === 'already_owned';
  return new EmbedBuilder()
    .setColor(closed ? 0xD49B42 : approved ? 0x3BA55D : released || alreadyOwned ? 0xD45B5B : 0xD45B5B)
    .setTitle(closed ? 'Pedido fechado sem resultado'
      : approved ? 'Pedido confirmado'
        : alreadyOwned ? 'Mochila já possuída · compra cancelada'
          : released ? 'Pedido cancelado / estornado'
            : 'Pedido recusado')
    .addFields(
      { name: 'Cliente', value: '<@' + ticket.userId + '>', inline: true },
      { name: 'Kit', value: String(ticket.kitName || '—'), inline: true },
      { name: 'Valor', value: String(ticket.kitPrice || '—'), inline: true },
      { name: 'Nick Minecraft', value: String(ticket.minecraftNick || '—'), inline: true },
      { name: 'Edição', value: 'Bedrock', inline: true },
      { name: released ? 'Registrado por' : closed ? 'Fechado por' : 'Responsável', value: String(staffUser), inline: true },
      { name: 'Canal do pedido', value: '<#' + ticket.channelId + '>', inline: true },
      ...(ticket.stockReservationId ? [{
        name: 'Reserva semanal',
        value: [
          'ID: ' + String(ticket.stockReservationId),
          ticket.stockWeekStart ? 'Semana: ' + String(ticket.stockWeekStart) : null,
          Number.isInteger(ticket.stockReservedCount) ? 'Reservado: ' + String(ticket.stockReservedCount) + '/10' : null,
          Number.isInteger(ticket.stockRemaining) ? 'Restante: ' + String(ticket.stockRemaining) : null,
          ticket.stockReleasedAt ? 'Liberado: ' + String(ticket.stockReleasedAt) : null,
          Number.isInteger(ticket.stockReleaseRemaining) ? 'Restante após liberação: ' + String(ticket.stockReleaseRemaining) : null
        ].filter(Boolean).join(' · ').slice(0, 1000),
        inline: false
      }] : []),
      ...((released || alreadyOwned || (decision === 'rejected' && ticket.stockReleasedAt)) ? [{
        name: alreadyOwned ? 'Resultado / ação necessária' : released ? 'Motivo' : 'Reserva de estoque',
        value: String(ticket.stockReleaseReason || ticket.backpackCancellationNote || ticket.purchaseCancellationReason || 'Não informado').slice(0, 1000),
        inline: false
      }] : [])
    )
    .setFooter({ text: 'ASTHEN-TICKET:' + ticket.channelId + '|ACTION:' + decision })
    .setTimestamp();
}

export function makeBuyerAnnouncement(ticket) {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Compra confirmada')
    .setDescription(
      '<@' + ticket.userId + '> comprou **' + displayKitName({ displayName: ticket.kitDisplayName, name: ticket.kitName || 'Kit' }) + '**.'
    )
    .addFields(
      { name: 'Valor', value: String(ticket.kitPrice || '—'), inline: true },
      { name: 'Nick', value: String(ticket.minecraftNick || '—'), inline: true },
      { name: 'Edição', value: 'Bedrock', inline: true }
    )
    .setFooter({ text: 'ASTHEN-BUYER-ANNOUNCEMENT:' + ticket.channelId })
    .setTimestamp();
  return embed;
}

export function makeKitWizardEmbed(wizard) {
  const complete = [wizard.name, wizard.price, wizard.description].filter(Boolean).length;
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Novo kit')
    .setDescription('Cadastre o identificador do plugin, o preço, a descrição e, se tiver, uma imagem comercial.')
    .addFields(
      { name: 'Nome exato no plugin', value: wizard.name || 'Pendente', inline: true },
      { name: 'Preço', value: wizard.price || 'Pendente', inline: true },
      { name: 'Descrição', value: wizard.description || 'Pendente', inline: false },
      { name: 'Imagem', value: wizard.imageUrl ? 'Imagem configurada' : 'Sem imagem (opcional)', inline: false },
      { name: 'Progresso', value: complete + '/3 etapas', inline: false }
    );
  const image = safeImageUrl(wizard.imageUrl);
  if (image) embed.setImage(image);
  return embed;
}

export function makeWizardButton(customId, label, style = ButtonStyle.Primary) {
  return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
}
