import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { appendTicketHistory, findOpenTicket, getGuildConfig, listTickets, saveTicket, updateTicket } from './store.js';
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

    // The channel was deleted outside the bot. Keep an explicit tombstone in
    // the local ticket history; never pretend a transcript was exported.
    const missingAt = new Date().toISOString();
    updateTicket(existing.channelId, {
      status: 'closed',
      closedAt: missingAt,
      transcriptUnavailable: true,
      transcriptUnavailableAt: missingAt,
      transcriptUnavailableReason: 'CHANNEL_DELETED_EXTERNALLY'
    });
    appendTicketHistory(existing.channelId, {
      type: 'ticket_channel_missing',
      eventId: 'ticket-channel-missing:' + existing.channelId,
      channelId: existing.channelId,
      reason: 'CHANNEL_DELETED_EXTERNALLY',
      transcriptExported: false,
      at: missingAt
    });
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

  const botMember = guild.members.me
    || (typeof guild.members.fetchMe === 'function'
      ? await guild.members.fetchMe().catch(() => null)
      : null);
  // Administrator permissions bypass channel overwrites. The only ordinary
  // account explicitly allowed here is the ticket owner; no configurable
  // non-admin role receives access to other users' private tickets.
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
  saveTicket(ticket);
  return { channel, alreadyOpen: false, ticket };
}

export async function reconcileGuildTicketPermissions(guild) {
  const botMember = guild.members.me
    || (typeof guild.members.fetchMe === 'function'
      ? await guild.members.fetchMe().catch(() => null)
      : null);
  if (!botMember) return { checked: 0, updated: 0, failed: 0 };

  // Include legacy rows marked closed by the old delete-first logic: the Discord
  // channel may still exist if deletion failed, so its private overwrites matter.
  const tickets = listTickets().filter(ticket => ticket.guildId === guild.id);
  let checked = 0;
  let updated = 0;
  let failed = 0;

  for (const ticket of tickets) {
    checked += 1;
    const channel = guild.channels.cache.get(ticket.channelId)
      || await guild.channels.fetch(ticket.channelId).catch(() => null);
    if (!channel?.permissionOverwrites?.set) continue;

    try {
      await channel.permissionOverwrites.set([
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel]
        },
        {
          id: ticket.userId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks
          ]
        },
        {
          id: botMember.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.ManageChannels
          ]
        }
      ], 'ASTHEN: restringir ticket ao proprietário, bot e administradores Discord');
      updated += 1;
    } catch (error) {
      failed += 1;
      console.warn('[Asthen Tickets] Não foi possível reconciliar as permissões do ticket ' +
        ticket.channelId + ': ' + error.message);
    }
  }

  return { checked, updated, failed };
}

export async function archiveAndDeleteTicket({ channel, closedById, closeDelaySeconds = CONFIG.tickets.closeDelaySeconds }) {
  await sleep(Math.max(0, Number(closeDelaySeconds) || 0) * 1000);
  try {
    await channel.delete('Ticket fechado');
  } catch (error) {
    // Discord 10003 means the channel was already deleted; treat that as success.
    if (error?.code !== 10003) throw error;
  }

  // Commit the closed state only after the channel deletion succeeds. A
  // permission/API failure leaves the ticket open and recoverable.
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
}
