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

function moneyFromCents(value) {
  const cents = Number(value);
  if (!Number.isSafeInteger(cents) || cents < 0) return '—';
  return 'R$ ' + (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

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

const supportColor = () => hexToInt(CONFIG.colors.neutral, 0x626979);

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

function displayMinecraftNick(value, platform = 'bedrock') {
  const nick = String(value || '').trim().replace(/^\++/, '');
  if (!nick) return '—';
  return String(platform).toLowerCase() === 'java' ? nick : '+' + nick;
}

function canBuyKit(kit) {
  return kit?.enabled === true
    && kit?.pluginEnabled === true
    && kit?.storeVisible !== false
    && kit?.manuallyUnavailable !== true
    && kit?.missingFromPlugin !== true
    && kit?.pluginForSale === true
    && kit?.forSale === true
    && Number.isSafeInteger(kit?.priceCents)
    && kit.priceCents > 0
    && (isPermanentBackpackProduct(kit)
      || !(Number.isInteger(kit?.weeklyRemaining) && kit.weeklyRemaining <= 0));
}

export function filterAvailableShopKits(kits = []) {
  return kits.filter(canBuyKit);
}

export function makeMinecraftNickInfoPanel() {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Nick Minecraft')
    .setDescription(
      'Informar o nick é opcional para entrar e jogar. Você pode ver a loja normalmente.\n\n' +
      'O bot só vai pedir seu nick quando você abrir o primeiro pedido de pagamento. Depois, ele fica salvo e é usado como seu apelido no Discord.'
    )
    .setFooter({ text: 'ASTHEN · Minecraft Bedrock' });
  return { embeds: [embed], components: [] };
}

export function makeSupportPanel() {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Atendimento')
    .setFooter({ text: 'Atendimento' })
    .setDescription(
      'Escolha o assunto. Um canal privado será aberto para você conversar com a equipe.\n\n' +
      'Conte o que aconteceu e envie imagens ou mensagens de erro quando forem úteis.'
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

export function makeShopPanel(guildConfig = {}, kits = guildConfig.kits || [], page = 0) {
  const embed = new EmbedBuilder()
    .setColor(brandColor())
    .setTitle('Loja de Kits')
    .setDescription(
      'Escolha um kit para consultar seu conteúdo, valor e disponibilidade antes de realizar um pedido.\\n\\n' +
      'Os kits comuns possuem limite de 10 unidades por semana, com renovação automática aos domingos, às 00h (horário de Brasília).\\n\\n' +
      '**Informações importantes**\\n' +
      'O estoque é atualizado automaticamente. A reserva do kit acontece somente após a aprovação do pagamento. A Mochila é permanente e pode ser concedida uma única vez por jogador. A propriedade é verificada pelo servidor antes da aprovação.\\n\\n' +
      'Selecione um kit abaixo para consultar os detalhes e iniciar seu pedido.'
    );
  const image = safeImageUrl(guildConfig.shopBannerImageUrl);
  if (image) embed.setImage(image);

  const available = filterAvailableShopKits(kits);
  const pageSize = Math.min(25, Math.max(1, Number(CONFIG.shop.maxKits) || 25));
  const totalPages = Math.max(1, Math.ceil(available.length / pageSize));
  const currentPage = Math.min(totalPages - 1, Math.max(0, Number.isInteger(page) ? page : 0));
  const components = [makeCatalogMenu(available, currentPage)];
  const pagination = makeCatalogPaginationRow(currentPage, totalPages);
  if (pagination) components.push(pagination);
  return { embeds: [embed], components };
}

export function makeCatalogMenu(kits = [], page = 0) {
  const pageSize = Math.min(25, Math.max(1, Number(CONFIG.shop.maxKits) || 25));
  const sorted = filterAvailableShopKits(kits)
    .sort((a, b) => displayKitName(a).localeCompare(displayKitName(b), 'pt-BR'));
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(totalPages - 1, Math.max(0, Number.isInteger(page) ? page : 0));
  const listed = sorted.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const menu = new StringSelectMenuBuilder()
    .setCustomId('shop:select:' + currentPage)
    .setPlaceholder(listed.length ? 'Selecione um kit para ver detalhes e continuar...' : 'Nenhum kit disponível')
    .setMinValues(1)
    .setMaxValues(1);

  if (!listed.length) {
    menu.setDisabled(true).addOptions({
      label: 'Nenhum kit disponível',
      description: 'A loja está sendo atualizada. Tente novamente em instantes.',
      value: 'catalog-empty'
    });
    return new ActionRowBuilder().addComponents(menu);
  }

  menu.addOptions(listed.map(kit => {
      const permanentBackpack = isPermanentBackpackProduct(kit);
      const hasWeeklyStock = !permanentBackpack && Number.isInteger(kit.weeklyRemaining);
      const weeklyLimit = Number.isInteger(kit.weeklyLimit) && kit.weeklyLimit > 0
        ? kit.weeklyLimit : 10;
      const stockDescription = permanentBackpack
        ? 'Permanente'
        : hasWeeklyStock
          ? Math.max(0, kit.weeklyRemaining) + '/' + weeklyLimit + ' disponíveis'
          : '';
      const priceDescription = String(kit.price);
      return {
        label: displayKitName(kit).slice(0, 100),
        description: (priceDescription + (stockDescription ? ' · ' + stockDescription : '')).slice(0, 100),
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
  const permanentBackpack = isPermanentBackpackProduct(kit);
  const hasItemCount = Number.isInteger(kit.itemCount) && kit.itemCount >= 0;
  const embed = new EmbedBuilder()
    .setColor(hexToInt(CONFIG.colors.neutral, 0x626979))
    .setTitle(displayKitName(kit))
    .addFields(
      { name: 'Preço', value: String(kit.price || 'Preço indisponível no momento'), inline: true },
      { name: 'Venda', value: kit.forSale === true ? 'Disponível' : 'Indisponível', inline: true }
    );

  // Mochila é uma concessão permanente, não um kit físico com itens contáveis.
  // Quantidades ausentes também são omitidas em vez de exibir um aviso técnico.
  if (!permanentBackpack && hasItemCount) {
    embed.addFields({
      name: 'Itens no kit',
      value: String(kit.itemCount) + (kit.itemCount === 1
        ? ' item incluído no kit.'
        : ' itens incluídos no kit.'),
      inline: false
    });
  }

  if (permanentBackpack) {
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
      .setCustomId('shop:platform:bedrock:' + revision)
      .setLabel('Bedrock (+)')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('shop:platform:java:' + revision)
      .setLabel('Java')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('shop:switch-kit:' + revision)
      .setLabel('Trocar kit')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('shop:cancel:' + revision)
      .setLabel('Cancelar')
      .setStyle(ButtonStyle.Danger)
  );
}

export function makeSupportTicketEmbed(kind, user, minecraftNick = '') {
  const descriptions = CONFIG.support.descriptions;
  return new EmbedBuilder()
    .setColor(supportColor())
    .setTitle(supportTitles[kind] || 'Atendimento')
    .setDescription(
      '**Solicitante:** <@' + user.id + '>' +
      (minecraftNick ? '\n**Minecraft:** ' + normalizeVisibleText(minecraftNick) : '') + '\n\n' +
      normalizeVisibleText(descriptions[kind] || descriptions.outros || 'Descreva o assunto para a equipe.') +
      '\n\nEnvie aqui os detalhes e imagens que ajudem a equipe.'
    )
    .setFooter({ text: 'Atendimento' })
    .setTimestamp();
}


export function makePurchaseReviewEmbed(draft) {
  const kit = draft.kit;
  const permanentBackpack = isPermanentBackpackProduct(kit);
  const hasItemCount = Number.isInteger(kit.itemCount) && kit.itemCount >= 0;
  const kitDescription = String(kit.description || '').trim();
  const coupon = draft.coupon || null;
  const fields = [{ name: 'Kit', value: displayKitName(kit), inline: true }];
  if (coupon) {
    fields.push(
      { name: 'Preço original', value: String(kit.price || '—'), inline: true },
      { name: 'Cupom', value: String(coupon.code), inline: true },
      { name: 'Desconto', value: '-' + moneyFromCents(coupon.discountCents), inline: true },
      { name: 'Total', value: moneyFromCents(coupon.finalPriceCents), inline: true }
    );
  } else {
    fields.push({ name: 'Valor', value: String(kit.price || 'Preço indisponível'), inline: true });
  }
  if (draft.minecraftNick) {
    fields.push({ name: 'Nick Minecraft', value: displayMinecraftNick(draft.minecraftNick, draft.platform), inline: true });
  }
  if (draft.platform) {
    fields.push({ name: 'Plataforma', value: draft.platform === 'java' ? 'Java' : 'Bedrock', inline: true });
  }

  const embed = new EmbedBuilder()
    .setColor(hexToInt(CONFIG.colors.info, 0x536F8C))
    .setTitle('Resumo do pedido')
    .setDescription(
      (kitDescription ? kitDescription.slice(0, 850) + '\n\n' : '') +
      CONFIG.shop.reviewDescription
    )
    .addFields(fields)
    .setFooter({ text: 'Pedido' })
    .setTimestamp();

  if (!permanentBackpack && hasItemCount) {
    embed.addFields({
      name: 'Itens',
      value: String(kit.itemCount) + (kit.itemCount === 1 ? ' item' : ' itens'),
      inline: true
    });
  }

  if (permanentBackpack) {
    embed.addFields({ name: 'Unidades', value: 'Permanente', inline: true });
  } else if (Number.isInteger(kit.weeklyRemaining)) {
    embed.addFields({
      name: 'Estoque semanal',
      value: kit.weeklyRemaining + '/' + (kit.weeklyLimit || 10) +
        ' disponíveis. A reserva acontece após a aprovação do pagamento.',
      inline: false
    });
  }
  const image = safeImageUrl(kit.imageUrl);
  if (image) embed.setThumbnail(image);
  return embed;
}
export function makePurchaseConfirmControls(draft) {
  const revision = String(draft.revision || '0');
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('shop:confirm:' + revision).setLabel('Confirmar pedido').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('shop:cancel:' + revision).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
  );
}

export function makePurchaseReviewControls(draft) {
  const revision = String(draft.revision || '0');
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('shop:confirm:' + revision).setLabel('Finalizar compra').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('shop:switch-kit:' + revision).setLabel('Trocar kit').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('shop:cancel:' + revision).setLabel('Cancelar').setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId((draft.coupon ? 'shop:coupon-remove:' : 'shop:coupon:') + revision)
      .setLabel(draft.coupon ? 'Remover cupom' : 'Adicionar cupom')
      .setStyle(ButtonStyle.Secondary)
  );
}
export function makePlatformControls(draft) {
  const revision = String(draft.revision || '0');
  const menu = new StringSelectMenuBuilder()
    .setCustomId('shop:platform-select:' + revision)
    .setPlaceholder('Escolha Java ou Bedrock')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      { label: 'Minecraft Bedrock', value: 'bedrock' },
      { label: 'Minecraft Java', value: 'java' }
    );
  return [
    new ActionRowBuilder().addComponents(menu),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('shop:continue:' + revision).setLabel('Continuar').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('shop:cancel:' + revision).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
    )
  ];
}


export function makeOrderEmbed({ userId, kit, minecraftNick, platform, coupon = null }) {
  const totalCents = Number.isSafeInteger(kit.priceCents) ? kit.priceCents : null;
  const freeOfCharge = totalCents === 0;
  const price = String(kit.price || '—');
  const description = freeOfCharge
    ? 'O cupom **' + String(coupon?.code || '') + '** cobriu o valor total. Não faça Pix; aguarde a equipe confirmar o pedido.'
    : 'Realize o pagamento via Pix e envie o comprovante nesta conversa. A equipe confirma o pedido após a conferência.';
  const embed = new EmbedBuilder()
    .setColor(hexToInt(CONFIG.colors.pending, 0xB88632))
    .setTitle('Pagamento')
    .setDescription(description)
    .addFields(
      { name: 'Kit', value: displayKitName(kit), inline: true },
      { name: 'Total', value: freeOfCharge ? 'R$ 0,00' : price, inline: true },
      { name: 'Nick Minecraft', value: minecraftNick ? displayMinecraftNick(minecraftNick, platform) : 'Não cadastrado', inline: true }
    );
  if (coupon) {
    embed.addFields(
      { name: 'Cupom', value: String(coupon.code), inline: true },
      { name: 'Desconto', value: '-' + moneyFromCents(coupon.discountCents), inline: true },
      { name: 'Valor original', value: moneyFromCents(coupon.originalPriceCents), inline: true }
    );
  }
  if (!freeOfCharge) embed.setImage('attachment://pix-keybytes.png');
  return embed.setTimestamp();
}

export function makeDeliveryMessage(result) {
  const status = String(result.status || 'UNKNOWN');
  const kit = displayKitName({ displayName: result.kitDisplayName || result.kit, name: result.kit || 'Kit' });
  const player = normalizeVisibleText(result.player || 'jogador');
  const mention = result.userId ? '<@' + result.userId + '> ' : '';

  if (status === 'ALREADY_OWNED' && isPermanentBackpackProduct(result)) {
    return mention + 'Sua compra da mochila foi cancelada: **' + player +
      '** já possui uma mochila permanente. Nenhuma nova concessão foi feita. A equipe foi avisada para verificar o reembolso Pix.';
  }
  if (['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status) && isPermanentBackpackProduct(result)) {
    return mention + 'A mochila permanente foi ativada para **' + player + '** no servidor.';
  }
  if (['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status)) {
    return mention + 'O kit **' + kit + '** foi entregue para **' + player + '** no Minecraft.';
  }
  if (status === 'PENDING' && isPermanentBackpackProduct(result)) {
    return mention + 'A ativação da Mochila está em processamento. A equipe acompanha a confirmação; não é necessário fazer outra compra.';
  }
  if (status === 'KIT_PENDING' || status === 'PENDING') {
    return mention + (result.pendingReason === 'offline'
      ? 'O kit **' + kit + '** ficou reservado e será entregue quando **' + player + '** entrar no servidor.'
      : 'O kit **' + kit + '** está guardado para retirada. Libere espaço no inventário e use **/dk claim** para recebê-lo.');
  }

  const messages = {
    PLAYER_OFFLINE: 'O jogador está offline e a entrega não pôde ser concluída. A equipe vai verificar a próxima tentativa.',
    PLATFORM_MISMATCH: 'Não foi possível validar a conexão do jogador. A equipe vai conferir o acesso ao servidor.',
    PLATFORM_UNVERIFIABLE: 'A conta não pôde ser validada pelo servidor. A equipe foi avisada.',
    KIT_NOT_FOUND: 'O kit não está disponível no servidor neste momento. A equipe foi avisada.',
    KIT_DISABLED: 'Este kit está temporariamente indisponível para entrega. A equipe foi avisada.',
    INVENTORY_FULL: 'O inventário não tem espaço suficiente para receber o kit. A equipe vai verificar o pedido.',
    DELIVERY_DISABLED: 'A entrega automática está temporariamente indisponível. A equipe vai verificar o servidor.',
    KIT_CORRUPT: 'O servidor encontrou um problema ao preparar o kit. A equipe foi avisada.',
    BACKPACK_UNAVAILABLE: 'A Mochila não pôde ser ativada neste momento. A equipe vai verificar a disponibilidade e orientar você.',
    INVALID_REQUEST: 'O servidor não aceitou os dados desta entrega. A equipe vai revisar o pedido.'
  };
  return mention + (messages[status] ||
    'Não foi possível confirmar a entrega de **' + kit + '**. Seu pedido continua registrado e a equipe foi avisada. Não faça outra compra.');
}

export function makeDeliveryEmbed(result) {
  const status = String(result.status || 'UNKNOWN');
  const delivered = ['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status);
  const pending = ['KIT_PENDING', 'PENDING'].includes(status);
  const offlinePending = pending && result.pendingReason === 'offline';
  const color = delivered ? CONFIG.colors.success : pending ? CONFIG.colors.pending : CONFIG.colors.danger;
  const title = delivered ? 'Entrega confirmada'
    : offlinePending ? 'Aguardando o jogador entrar'
      : pending ? 'Entrega pendente'
        : 'Entrega precisa de revisão';
  return new EmbedBuilder()
    .setColor(hexToInt(color, 0x626979))
    .setTitle(title)
    .setDescription(
      String(result.message || 'O resultado foi registrado. Consulte o histórico da solicitação para os detalhes técnicos.') +
      (delivered ? '\n\nO servidor confirmou a entrega.'
        : offlinePending ? '\n\nA entrega será retomada quando o jogador entrar.'
          : pending ? '\n\nO kit permanece reservado no servidor.'
            : '\n\nO pedido foi preservado para análise da equipe.')
    )
    .addFields(
      { name: 'Jogador', value: String(result.player || '—'), inline: true },
      { name: 'Kit', value: String(result.kit || '—'), inline: true },
      { name: 'Plataforma', value: result.platform === 'bedrock' ? 'Bedrock' : result.platform === 'java' ? 'Java' : '—', inline: true },
      { name: 'Situação', value: delivered ? 'Concluída' : pending ? 'Aguardando' : 'Em análise', inline: true }
    )
    .setTimestamp();
}

export function makeDeliveryRetryControls(mode = 'same', ticketId = '') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('delivery:retry:' + mode + (ticketId ? ':' + ticketId : ''))
      .setLabel(mode === 'new' ? 'Criar nova tentativa' : 'Tentar novamente')
      .setStyle(ButtonStyle.Primary)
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

export function makePixCopyControls() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('pix:copy')
      .setLabel('Ver chave Pix')
      .setStyle(ButtonStyle.Secondary)
  );
}

export function makeOrderControls(ticketId = '') {
  const suffix = ticketId ? ':' + ticketId : '';
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('order:approve' + suffix)
      .setLabel('Aprovar pagamento')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('order:reject' + suffix)
      .setLabel('Recusar pedido')
      .setStyle(ButtonStyle.Danger)
  );
}

export function makeFreeOrderControls(ticketId = '') {
  const suffix = ticketId ? ':' + ticketId : '';
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('order:approve' + suffix)
      .setLabel('Confirmar pedido gratuito')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('order:reject' + suffix)
      .setLabel('Recusar pedido')
      .setStyle(ButtonStyle.Danger)
  );
}

export function makeApprovedOrderControls(ticketId = '') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('order:release-stock' + (ticketId ? ':' + ticketId : ''))
      .setLabel('Registrar cancelamento/estorno')
      .setStyle(ButtonStyle.Danger)
  );
}

/** Staff-only: marks a pending kit as delivered after the team checked it in-game (plugin update was lost). */
export function makeManualDeliveryControls(ticketId = '') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('delivery:confirm-manual' + (ticketId ? ':' + ticketId : ''))
      .setLabel('Confirmar entrega manual')
      .setStyle(ButtonStyle.Success)
  );
}

export function makeManualDeliveryConfirmRow(ticketId = '') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('delivery:confirm-manual:yes' + (ticketId ? ':' + ticketId : ''))
      .setLabel('Sim, o kit foi recebido no jogo')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('delivery:confirm-manual:no')
      .setLabel('Cancelar')
      .setStyle(ButtonStyle.Secondary)
  );
}

export function makeCloseRow(ticketId = '', disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:close' + (ticketId ? ':' + ticketId : ''))
      .setLabel('Fechar ticket')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(Boolean(disabled))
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
  const color = approved ? CONFIG.colors.success
    : closed ? CONFIG.colors.neutral
      : CONFIG.colors.danger;
  return new EmbedBuilder()
    .setColor(hexToInt(color, 0x536F8C))
    .setTitle(closed ? 'Pedido fechado sem resultado'
      : approved ? 'Pedido confirmado'
        : alreadyOwned ? 'Mochila já possuída · compra cancelada'
          : released ? 'Pedido cancelado / estornado'
            : 'Pedido recusado')
    .addFields(
      { name: 'Cliente', value: '<@' + ticket.userId + '>', inline: true },
      { name: 'Kit', value: String(ticket.kitDisplayName || ticket.kitName || '—'), inline: true },
      { name: 'Valor', value: String(ticket.kitPrice || '—'), inline: true },
      { name: 'Nick Minecraft', value: displayMinecraftNick(ticket.minecraftNick, ticket.platform), inline: true },
      { name: 'Edição', value: ticket.platform === 'java' ? 'Java' : 'Bedrock', inline: true },
      { name: released ? 'Registrado por' : closed ? 'Fechado por' : 'Responsável', value: String(staffUser), inline: true },
      { name: 'Canal do pedido', value: '<#' + ticket.channelId + '>', inline: true },
      ...(ticket.couponCode ? [
        { name: 'Cupom', value: String(ticket.couponCode), inline: true },
        { name: 'Preço original', value: moneyFromCents(ticket.kitOriginalPriceCents), inline: true },
        { name: 'Desconto', value: '-' + moneyFromCents(ticket.couponDiscountCents), inline: true },
        { name: 'Total cobrado', value: String(ticket.kitPrice || '—'), inline: true }
      ] : []),
      ...((released || alreadyOwned) ? [{
        name: alreadyOwned ? 'Resultado / ação necessária' : 'Motivo',
        value: String(ticket.stockReleaseReason || ticket.backpackCancellationNote || ticket.purchaseCancellationReason || 'Não informado').slice(0, 1000),
        inline: false
      }] : [])
    )
    .setFooter({ text: 'Registro interno' })
    .setTimestamp();
}

export function makeOrderStaffPanelEmbed(ticket, state = 'pending', detail = '') {
  const palette = state === 'delivered' ? CONFIG.colors.success
    : state === 'pending' || state === 'pending-delivery' ? CONFIG.colors.pending
      : state === 'failed' || state === 'cancelled' || state === 'rejected' ? CONFIG.colors.danger
        : CONFIG.colors.info;
  const statusLabels = {
    pending: 'Aguardando análise',
    approved: 'Pagamento confirmado',
    processing: 'Entrega em processamento',
    rejected: 'Pedido recusado',
    cancelled: 'Pedido cancelado',
    closed_without_result: 'Encerrado sem decisão',
    'pending-delivery': 'Entrega pendente',
    delivered: 'Entrega concluída',
    failed: 'Precisa de atenção',
    closed: 'Atendimento encerrado'
  };
  return new EmbedBuilder()
    .setColor(hexToInt(palette, 0x626979))
    .setTitle('Pedido · ' + displayKitName({ displayName: ticket.kitDisplayName, name: ticket.kitName || 'Kit' }))
    .setDescription(detail || statusLabels[state] || 'Pedido registrado para acompanhamento da equipe.')
    .addFields(
      { name: 'Cliente', value: '<@' + ticket.userId + '>', inline: true },
      { name: 'Valor', value: String(ticket.kitPrice || '—'), inline: true },
      { name: 'Nick Minecraft', value: String(ticket.minecraftNick || '—'), inline: true },
      { name: 'Pagamento', value: statusLabels[ticket.orderStatus] || String(ticket.orderStatus || 'Pendente'), inline: true },
      { name: 'Entrega', value: statusLabels[state] || state, inline: true },
      ...(ticket.couponCode ? [{ name: 'Cupom', value: String(ticket.couponCode), inline: true }] : [])
    )
    .setFooter({ text: 'Pedido ' + String(ticket.channelId || 'sem ID') })
    .setTimestamp();
}

export function makeOrderStaffControls(
  ticketId,
  state = 'pending',
  freeOfCharge = false,
  retryMode = 'new',
  canReleaseStock = false,
  canCloseTicket = false
) {
  let rows = [];
  if (state === 'pending') {
    rows = [freeOfCharge ? makeFreeOrderControls(ticketId) : makeOrderControls(ticketId)];
  } else if (state === 'pending-delivery') {
    rows = [makeManualDeliveryControls(ticketId), makeCloseRow(ticketId, true)];
  } else if (state === 'failed') {
    rows = [
      makeDeliveryRetryControls(retryMode, ticketId),
      ...(canReleaseStock ? [makeApprovedOrderControls(ticketId)] : []),
      makeCloseRow(ticketId, !canCloseTicket)
    ];
  } else if (state === 'approved' || state === 'processing') {
    rows = [makeCloseRow(ticketId, true)];
  } else if (state === 'delivered') {
    rows = [
      ...(canReleaseStock ? [makeApprovedOrderControls(ticketId)] : []),
      makeCloseRow(ticketId)
    ];
  } else if (state === 'rejected' || state === 'cancelled' || state === 'closed') {
    rows = [makeCloseRow(ticketId)];
  }

  const buttons = rows.flatMap(row => row.components);
  return buttons.length ? [new ActionRowBuilder().addComponents(...buttons.slice(0, 5))] : [];
}

export function makeBuyerAnnouncement(ticket) {
  const buyer = ticket?.userId ? '**Comprador:** <@' + String(ticket.userId) + '>\n' : '';
  const rawPlayer = String(ticket?.minecraftNick || '').trim().replace(/^\++/, '');
  const isBedrock = String(ticket?.platform || 'bedrock').toLowerCase() !== 'java';
  const player = rawPlayer ? (isBedrock ? '+' : '') + rawPlayer : '';
  const playerLine = player ? '**No Minecraft:** ' + player + '\n' : '';
  const platform = isBedrock ? 'Bedrock' : 'Java';
  return new EmbedBuilder()
    .setColor(hexToInt(CONFIG.colors.neutral, 0x626979))
    .setTitle('Compra concluída')
    .setDescription(buyer + playerLine + 'Levou o kit **' + displayKitName({
      displayName: ticket.kitDisplayName,
      name: ticket.kitName || 'Kit'
    }) + '** para o servidor.')
    .setFooter({ text: 'ASTHEN · Minecraft ' + platform })
    .setTimestamp();
}
