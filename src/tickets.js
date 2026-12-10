import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { appendTicketHistory, findOpenTicket, getGuildConfig, getPendingTicketRoleCleanupId, completeTicketRoleCleanup, listTickets, saveTicket, updateTicket } from './store.js';
import { CONFIG } from './config.js';
import { runWithKeyedLock } from './keyed-lock.js';
import { ticketOwnerId } from './permissions.js';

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

async function createPrivateTicketUnlocked({ guild, user, type, kit = null, minecraftNick = null, platform = null, coupon = null }) {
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
    kitPriceCents: Number.isSafeInteger(kit?.priceCents) ? kit.priceCents : null,
    kitOriginalPriceCents: Number.isSafeInteger(coupon?.originalPriceCents) ? coupon.originalPriceCents : (Number.isSafeInteger(kit?.priceCents) ? kit.priceCents : null),
    couponCode: coupon?.code || null,
    couponType: coupon?.type || null,
    couponDiscountCents: Number.isSafeInteger(coupon?.discountCents) ? coupon.discountCents : 0,
    couponReservationId: coupon?.reservationId || null,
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

/**
 * Remove a autorização explícita do antigo cargo Staff somente em tickets criados
 * pelo ASTHEN. Sobrescritas de membros, o dono, o bot e canais comuns são preservados.
 */
export async function migrateLegacyTicketPermissions(guild) {
  if (!guild?.id) return { pending: false, scanned: 0, removed: 0, errors: [] };
  const roleId = getPendingTicketRoleCleanupId(guild.id);
  if (!roleId) return { pending: false, scanned: 0, removed: 0, errors: [] };
  try {
    await guild.channels.fetch();
  } catch (error) {
    return { pending: true, roleId, scanned: 0, removed: 0, errors: [String(error.message || error)] };
  }
  const tickets = [...guild.channels.cache.values()].filter(channel =>
    String(channel.topic || '').startsWith('ASTHEN|type:') && ticketOwnerId(channel)
  );
  let removed = 0;
  const errors = [];
  for (const channel of tickets) {
    const overwrite = channel.permissionOverwrites?.cache?.get(roleId);
    if (!overwrite || overwrite.type !== 0) continue;
    if (typeof channel.permissionOverwrites?.delete !== 'function') {
      errors.push('#' + String(channel.name || channel.id) + ': gerenciador de permissões indisponível');
      continue;
    }
    try {
      await channel.permissionOverwrites.delete(
        roleId,
        'ASTHEN: remoção da autorização legada de Staff em ticket privado'
      );
      removed += 1;
    } catch (error) {
      errors.push('#' + String(channel.name || channel.id) + ': ' + String(error.message || error));
    }
  }
  if (!errors.length) completeTicketRoleCleanup(guild.id, roleId);
  return { pending: errors.length > 0, roleId, scanned: tickets.length, removed, errors };
}

/**
 * Reconcile only channels that are still present and have a persisted ASTHEN ticket.
 * Administrators keep access through Discord's native Administrator permission;
 * explicit overwrites are limited to @everyone, the ticket owner and the bot.
 */
export async function reconcileGuildTicketPermissions(guild) {
  if (!guild?.id) return { checked: 0, updated: 0, failed: 0 };
  const botMember = guild.members?.me
    || (typeof guild.members?.fetchMe === 'function'
      ? await guild.members.fetchMe().catch(() => null)
      : null);
  if (!botMember?.id) return { checked: 0, updated: 0, failed: 0 };

  const tickets = listTickets().filter(ticket =>
    ticket.guildId === guild.id && ticket.channelId && ticket.userId
  );
  let checked = 0;
  let updated = 0;
  let failed = 0;

  const bitfield = flags => flags.reduce((value, flag) => value | BigInt(flag), 0n);
  const expected = ticket => new Map([
    [guild.roles.everyone.id, {
      allow: 0n,
      deny: bitfield([PermissionFlagsBits.ViewChannel])
    }],
    [ticket.userId, {
      allow: bitfield([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks
      ]),
      deny: 0n
    }],
    [botMember.id, {
      allow: bitfield([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels
      ]),
      deny: 0n
    }]
  ]);

  for (const ticket of tickets) {
    checked += 1;
    const channel = guild.channels.cache.get(ticket.channelId)
      || await guild.channels.fetch(ticket.channelId).catch(() => null);
    if (!channel?.permissionOverwrites?.set) continue;

    const wanted = expected(ticket);
    const cache = channel.permissionOverwrites.cache;
    const alreadyCorrect = cache?.size === wanted.size
      && [...wanted.entries()].every(([id, values]) => {
        const overwrite = cache.get(id);
        if (!overwrite) return false;
        try {
          return BigInt(overwrite.allow?.bitfield ?? 0n) === values.allow
            && BigInt(overwrite.deny?.bitfield ?? 0n) === values.deny
            && overwrite.type === (id === guild.roles.everyone.id ? 0 : 1);
        } catch {
          return false;
        }
      });
    if (alreadyCorrect) continue;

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

export async function archiveAndDeleteTicket({
  channel,
  closedById,
  closeDelaySeconds = CONFIG.tickets.closeDelaySeconds
}) {
  const delayMs = Math.max(0, Number(closeDelaySeconds) || 0) * 1000;
  if (delayMs > 0) await sleep(delayMs);

  let channelDeleted = false;
  try {
    await channel.delete('Ticket fechado');
    channelDeleted = true;
  } catch (error) {
    // Discord 10003 means the channel was already deleted; treat that as success.
    if (error?.code !== 10003) throw error;
    channelDeleted = true;
  }

  // Do not mark the ticket closed before Discord confirms deletion. If the API
  // rejects the delete (for example, missing ManageChannels), keep it recoverable.
  const closedAt = new Date().toISOString();
  try {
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
  } catch (error) {
    // The channel is already gone; callers must not try editing the interaction
    // response in a channel that no longer exists.
    error.channelDeleted = channelDeleted;
    throw error;
  }

  return { deleted: channelDeleted, closedAt };
}
