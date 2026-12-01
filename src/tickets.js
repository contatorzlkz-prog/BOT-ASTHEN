import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { appendTicketHistory, findOpenTicket, getGuildConfig, saveTicket, updateTicket } from './store.js';
import { CONFIG } from './config.js';
import { runWithKeyedLock } from './keyed-lock.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isMissingChannel(error) {
  const code = Number(error?.code ?? error?.rawError?.code ?? error?.status);
  return code === 10003 || code === 404;
}

async function fetchChannelOrNull(guild, channelId) {
  const cached = guild.channels.cache.get(channelId);
  if (cached) return cached;
  try {
    return await guild.channels.fetch(channelId);
  } catch (error) {
    if (isMissingChannel(error)) return null;
    throw new Error('Não foi possível acessar o canal ' + String(channelId) +
      '. Verifique as permissões do bot. Detalhe: ' + String(error.message || error));
  }
}

function slug(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30) || 'membro';
}

export async function createPrivateTicket(options) {
  const guild = options?.guild;
  const user = options?.user;
  const type = options?.type;
  if (!guild?.id || !user?.id || typeof type !== 'string' || !type) {
    throw new Error('Dados insuficientes para criar o ticket.');
  }

  const kind = type === 'shop' ? 'shop' : 'support';
  const lockKey = guild.id + ':' + user.id + ':' + kind;
  return runWithKeyedLock(lockKey, () => createPrivateTicketUnlocked(options));
}

async function createPrivateTicketUnlocked({ guild, user, type, kit = null, minecraftNick = null, platform = null }) {
  const config = getGuildConfig(guild.id);
  const isShop = type === 'shop';
  const panelId = isShop ? config.shopPanelChannelId : config.supportPanelChannelId;

  if (!panelId) {
    throw new Error(isShop
      ? 'Não encontrei o canal #kits. Confira o nome e permita que o bot envie mensagens e leia o histórico.'
      : 'Não encontrei o canal #atendimento. Confira o nome e permita que o bot envie mensagens e leia o histórico.');
  }

  const existing = findOpenTicket(guild.id, user.id, isShop ? 'shop' : 'support');
  if (existing) {
    const existingChannel = await fetchChannelOrNull(guild, existing.channelId);
    if (existingChannel) return { channel: existingChannel, alreadyOpen: true };
    updateTicket(existing.channelId, { status: 'closed', closedAt: new Date().toISOString() });
  }

  const panelChannel = await fetchChannelOrNull(guild, panelId);
  if (!panelChannel || panelChannel.type !== ChannelType.GuildText) {
    throw new Error('O canal do painel não existe mais. Verifique se #kits ou #atendimento continua existindo.');
  }

  const parent = panelChannel.parentId || null;
  if (parent) {
    const parentChannel = await fetchChannelOrNull(guild, parent);
    if (!parentChannel) {
      throw new Error('A categoria do painel não existe mais. Confira a categoria do canal #kits ou #atendimento.');
    }
  }

  const staffRole = config.staffRoleId ? guild.roles.cache.get(config.staffRoleId) : null;
  const botMember = guild.members.me;
  const permissions = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel]
    },
    {
      id: user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks
      ]
    }
  ];

  if (staffRole) {
    permissions.push({
      id: staffRole.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks
      ]
    });
  }

  if (botMember) {
    permissions.push({
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels
      ]
    });
  }

  const prefix = isShop ? 'pedido' : 'ticket';
  const channelName = (prefix + '-' + slug(user.username)).slice(0, 90);
  const channel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent,
    topic: 'ASTHEN|type:' + type + '|owner:' + user.id,
    permissionOverwrites: permissions,
    reason: 'Ticket aberto por ' + (user.tag ?? user.username)
  });

  const ticket = {
    channelId: channel.id,
    guildId: guild.id,
    userId: user.id,
    type,
    kitId: kit?.id ?? null,
    kitName: kit?.name ?? null,
    kitDisplayName: kit?.displayName ?? kit?.name ?? null,
    kitPrice: kit?.price ?? null,
    kitDescription: kit?.description ?? null,
    kitImageUrl: kit?.imageUrl ?? null,
    kitWeeklyLimit: Number.isInteger(kit?.weeklyLimit) ? kit.weeklyLimit : 10,
    kitWeeklyRemainingAtOrder: Number.isInteger(kit?.weeklyRemaining) ? kit.weeklyRemaining : null,
    kitWeekStart: kit?.weeklyWeekStart ?? null,
    minecraftNick,
    platform: isShop ? 'bedrock' : platform,
    orderStatus: isShop ? 'pending' : null,
    status: 'open',
    createdAt: new Date().toISOString()
  };
  try {
    saveTicket(ticket);
  } catch (error) {
    try {
      await channel.delete('Rollback: não foi possível salvar o ticket localmente');
    } catch (cleanupError) {
      error.message += ' O canal criado também não pôde ser removido: ' + String(cleanupError.message || cleanupError);
    }
    throw error;
  }
  return { channel, alreadyOpen: false, ticket };
}

export async function archiveAndDeleteTicket({ channel, closedById, delayMs } = {}) {
  if (!channel?.id) throw new Error('Canal inválido para fechar o ticket.');
  const closingAt = new Date().toISOString();
  const delay = Number.isFinite(Number(delayMs))
    ? Math.max(0, Number(delayMs))
    : CONFIG.tickets.closeDelaySeconds * 1000;

  updateTicket(channel.id, {
    status: 'closing',
    closingBy: closedById,
    closingStartedAt: closingAt,
    closeError: null
  });
  appendTicketHistory(channel.id, {
    type: 'ticket_closing',
    eventId: 'ticket-closing:' + channel.id + ':' + closingAt,
    closedById,
    channelId: channel.id,
    at: closingAt
  });

  await sleep(delay);
  try {
    await channel.delete('Ticket fechado');
  } catch (error) {
    if (!isMissingChannel(error)) {
      const failureAt = new Date().toISOString();
      updateTicket(channel.id, {
        status: 'open',
        closingBy: null,
        closingStartedAt: null,
        closeError: String(error.message || 'Não foi possível excluir o canal.'),
        closeFailedAt: failureAt
      });
      appendTicketHistory(channel.id, {
        type: 'ticket_close_failed',
        eventId: 'ticket-close-failed:' + channel.id + ':' + failureAt,
        closedById,
        message: String(error.message || 'Falha ao excluir o canal.').slice(0, 500),
        at: failureAt
      });
      throw error;
    }
  }

  const closedAt = new Date().toISOString();
  updateTicket(channel.id, {
    status: 'closed',
    closedBy: closedById,
    closedAt,
    closingBy: null,
    closingStartedAt: null,
    closeError: null
  });
  appendTicketHistory(channel.id, {
    type: 'ticket_closed',
    eventId: 'ticket-closed:' + channel.id,
    closedById,
    channelId: channel.id,
    at: closedAt
  });
  return { closed: true, alreadyDeleted: false, closedAt };
}
