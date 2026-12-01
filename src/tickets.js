import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { appendTicketHistory, findOpenTicket, getGuildConfig, saveTicket, updateTicket } from './store.js';
import { CONFIG } from './config.js';
import { runWithKeyedLock } from './keyed-lock.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
    const existingChannel = guild.channels.cache.get(existing.channelId)
      ?? await guild.channels.fetch(existing.channelId).catch(() => null);
    if (existingChannel) return { channel: existingChannel, alreadyOpen: true };
    updateTicket(existing.channelId, { status: 'closed', closedAt: new Date().toISOString() });
  }

  const panelChannel = guild.channels.cache.get(panelId)
    ?? await guild.channels.fetch(panelId).catch(() => null);
  if (!panelChannel || panelChannel.type !== ChannelType.GuildText) {
    throw new Error('O canal do painel não existe mais. Verifique se #kits ou #atendimento continua existindo.');
  }

  const parent = panelChannel.parentId || null;
  if (parent && !guild.channels.cache.has(parent)) {
    throw new Error('A categoria do painel não existe mais. Confira a categoria do canal #kits ou #atendimento.');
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
      await channel.delete('ASTHEN: rollback após falha ao registrar o ticket');
    } catch (cleanupError) {
      throw new Error(
        'Falha ao registrar o ticket localmente (' + error.message +
        '). O canal privado ' + channel.id + ' também não pôde ser removido (' + cleanupError.message + ').',
        { cause: error }
      );
    }
    throw error;
  }
  return { channel, alreadyOpen: false, ticket };
}

export async function archiveAndDeleteTicket({ channel, closedById }) {
  const closedAt = new Date().toISOString();
  updateTicket(channel.id, {
    status: 'closed',
    closedBy: closedById,
    closedAt
  });
  appendTicketHistory(channel.id, {
    type: 'ticket_closed',
    closedById,
    channelId: channel.id,
    at: closedAt
  });

  await sleep(CONFIG.tickets.closeDelaySeconds * 1000);
  try {
    await channel.delete('Ticket fechado');
  } catch (error) {
    if (error?.code !== 10003) throw error;
  }
}
