import 'dotenv/config';
import { ChannelType, Client, Events, GatewayIntentBits, MessageFlags, PermissionFlagsBits, REST, Routes } from 'discord.js';
import { commandDefinitions } from './commands.js';
import { appendTicketHistory, findTicketByDeliveryRequestId, getGuildConfig, getPluginCatalogStatus, getUnresolvedLegacyPlayerRegistrationCount, listTickets, loadStore, initializeStoreSync, updateGuildConfig, updateTicket, syncPluginKits } from './store.js';
import { flushSupabaseSync, getNextBrasiliaSundayAt, releaseWeeklyKitStock } from './supabase.js';
import { makeDeliveryMessage, makeOrderLogEmbed, makeShopPanel, makeSupportPanel, PANEL_LAYOUT_VERSION } from './ui.js';
import { isPermanentBackpackProduct } from './products.js';
import { replaceOrderTicketMessage } from './order-messages.js';
import { handleInteraction, recoverApprovedDeliveries, synchronizeOpenOrderStaffPanels, refreshOrderStaffPanel } from './interactions.js';
import { discoverStandardChannels, messageHasPanel } from './channel-discovery.js';
import { ensureBridgeSecret, getBridgeJob, getBridgeStatus, startBridge } from './bridge.js';
import { startManagerStatusPublisher } from './manager-status.js';
import { loadLocalPlugins } from './plugins.js';
import { startManagerControl } from './manager-control.js';
import { refreshRegistrationPanel, reconcileGuildMembers, reconcileGuildMember, reconcileRegisteredNicknames, handleRegisteredNicknameUpdate, sweepUnregisteredMembers } from './registration.js';
import { acquireRuntimeLock, startMaintenance } from './maintenance.js';
import { migrateLegacyTicketPermissions, reconcileGuildTicketPermissions } from './tickets.js';
import { createPluginCatalogSynchronizer } from './plugin-catalog-sync.js';

let releaseRuntimeLock = null;
const unregisteredSweepConfirmations = new Map();
const unregisteredSweepsInProgress = new Set();
const UNREGISTERED_SWEEP_CONFIRMATION_TTL_MS = 2 * 60 * 1000;

function assertRuntime() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 22) {
    throw new Error(`Node.js ${process.versions.node} não é compatível. Instale Node.js 22 ou mais recente (recomendado: 26 LTS).`);
  }
}


function isGuildAdministrator(message) {
  return message.author?.id === message.guild?.ownerId
    || message.member?.permissions?.has?.(PermissionFlagsBits.Administrator) === true;
}

async function sendUnregisteredSweepMessage(message, content) {
  try {
    await message.reply({
      content,
      allowedMentions: { repliedUser: false, parse: [] }
    });
  } catch (error) {
    console.warn('[Asthen Registro] Não foi possível responder ao comando +desregistrados:', error.message);
  }
}

async function handleUnregisteredSweepMessage(message) {
  if (!message.guild || message.author?.bot) return;
  const command = String(message.content || '').trim().toLocaleLowerCase('pt-BR');
  if (command !== '+desregistrados' && command !== '+desregistrados confirmar') return;

  if (!isGuildAdministrator(message)) {
    await sendUnregisteredSweepMessage(message, 'Este comando exige a permissão **Administrator** do Discord.');
    return;
  }

  const guildId = message.guild.id;
  const key = guildId + ':' + message.author.id;

  if (unregisteredSweepsInProgress.has(guildId)) {
    await sendUnregisteredSweepMessage(message, 'Já existe uma verificação em andamento neste servidor. Aguarde ela terminar.');
    return;
  }

  if (command === '+desregistrados') {
    try {
      const stats = await sweepUnregisteredMembers(message.guild);
      unregisteredSweepConfirmations.set(key, { createdAt: Date.now() });
      await sendUnregisteredSweepMessage(message,
        '**Prévia da verificação de registro**\n' +
        '• Membros não registrados: **' + stats.unregistered + '**\n' +
        '• Com cargo Membro que seria removido: **' + stats.roleCandidates + '**\n' +
        '• Registros confirmados preservados: **' + stats.registered + '**\n' +
        '• Registros antigos ambíguos preservados: **' + stats.legacySkipped + '**\n' +
        '• Contas de bot ignoradas: **' + stats.botsSkipped + '**\n\n' +
        'A verificação inclui também administradores e o proprietário do servidor quando não possuem registro confirmado.\n' +
        '**Nenhuma DM foi enviada e nenhum cargo foi alterado nesta prévia.**\n\n' +
        'Para executar, envie +desregistrados confirmar em até 2 minutos. A ação apenas remove o cargo Membro; ninguém será expulso ou banido.'
      );
    } catch (error) {
      await sendUnregisteredSweepMessage(message, 'Não foi possível preparar a prévia: ' + String(error.message || 'erro desconhecido'));
    }
    return;
  }

  const pending = unregisteredSweepConfirmations.get(key);
  if (!pending || Date.now() - pending.createdAt > UNREGISTERED_SWEEP_CONFIRMATION_TTL_MS) {
    unregisteredSweepConfirmations.delete(key);
    await sendUnregisteredSweepMessage(message, 'A prévia não existe ou expirou. Execute +desregistrados primeiro.');
    return;
  }

  unregisteredSweepConfirmations.delete(key);
  unregisteredSweepsInProgress.add(guildId);
  try {
    const stats = await sweepUnregisteredMembers(message.guild, { execute: true });
    await sendUnregisteredSweepMessage(message,
      '**Verificação concluída**\n' +
      '• Membros não registrados identificados: **' + stats.unregistered + '**\n' +
      '• DMs enviadas: **' + stats.dmsSent + '**\n' +
      '• DMs não entregues: **' + stats.dmFailures + '**\n' +
      '• Cargos Membro removidos: **' + stats.rolesRemoved + '**\n' +
      '• Falhas ao remover cargo: **' + stats.roleRemovalFailures + '**\n' +
      '• Registros antigos ambíguos preservados: **' + stats.legacySkipped + '**\n\n' +
      'A ação não expulsa nem bane ninguém. Quem estiver sem registro pode se cadastrar em #registro.'
    );
  } catch (error) {
    await sendUnregisteredSweepMessage(message, 'A execução foi interrompida: ' + String(error.message || 'erro desconhecido'));
  } finally {
    unregisteredSweepsInProgress.delete(guildId);
  }
}

function isMissingDiscordMessage(error) {
  const code = Number(error?.code ?? error?.rawError?.code);
  return code === 10008 || code === 10003 || error?.status === 404;
}

async function refreshPanelMessage(guild, channelId, messageId, payload, label, keys, customId) {
  if (!channelId) return;

  try {
    const channel = guild.channels.cache.get(channelId)
      ?? await guild.channels.fetch(channelId).catch(error => {
        if (isMissingDiscordMessage(error)) return null;
        throw error;
      });

    if (!channel || channel.type !== ChannelType.GuildText) {
      updateGuildConfig(guild.id, { [keys.channel]: null, [keys.message]: null, [keys.version]: null });
      console.warn('[Asthen] O canal de ' + label + ' não existe mais. Será procurado novamente pelo nome.');
      return;
    }

    let message = null;
    if (messageId) {
      try {
        message = await channel.messages.fetch(messageId);
        if (!messageHasPanel(message, customId, guild.client.user?.id)) message = null;
      } catch (error) {
        if (!isMissingDiscordMessage(error)) throw error;
      }
    }

    // state.json pode ter sido restaurado sem o ID da mensagem. Procura o painel
    // existente antes de publicar outro, evitando duplicatas em reinicializações.
    if (!message) {
      let recent;
      try {
        recent = await channel.messages.fetch({ limit: 50 });
      } catch (error) {
        // Without history permission we cannot know whether the panel already exists.
        // Do not post a second copy when discovery is inconclusive.
        console.warn('[Asthen] Sem permissão para verificar mensagens recentes em #' + channel.name + '; painel não será duplicado.');
        return;
      }
      message = recent.find(item => messageHasPanel(item, customId, guild.client.user?.id)) || null;
    }

    if (message) {
      // Nunca edita uma mensagem já publicada. Só reconcilia o ID salvo no estado.
      updateGuildConfig(guild.id, {
        [keys.message]: message.id,
        [keys.version]: PANEL_LAYOUT_VERSION
      });
      return;
    }

    // No boot, só publica se o painel não existir. Mensagens atuais não são editadas.
    const created = await channel.send(payload);
    updateGuildConfig(guild.id, {
      [keys.message]: created.id,
      [keys.version]: PANEL_LAYOUT_VERSION
    });
  } catch (error) {
    console.error('[Asthen] Não foi possível verificar o painel de ' + label + ' em ' + guild.name + ':', error.message);
  }
}

async function refreshShopCatalogPanel(guild) {
  const config = getGuildConfig(guild.id);
  if (!config.shopPanelChannelId) return;
  const channel = guild.channels.cache.get(config.shopPanelChannelId)
    ?? await guild.channels.fetch(config.shopPanelChannelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) return;
  const shopPayload = makeShopPanel();

  let message = null;
  if (config.shopPanelMessageId) {
    message = await channel.messages.fetch(config.shopPanelMessageId).catch(error => {
      if (isMissingDiscordMessage(error)) return null;
      throw error;
    });
  }
  if (message) {
    // O painel é estático: o catálogo atualizado é aberto em resposta ao clique.
    // A mensagem pública existente nunca é editada durante sincronizações ou boots.
    updateGuildConfig(guild.id, {
      shopPanelMessageId: message.id,
      shopPanelVersion: PANEL_LAYOUT_VERSION
    });
    return;
  }
  updateGuildConfig(guild.id, { shopPanelMessageId: null, shopPanelVersion: null });
  await refreshPanelMessage(
    guild,
    config.shopPanelChannelId,
    null,
    shopPayload,
    'kits',
    { channel: 'shopPanelChannelId', message: 'shopPanelMessageId', version: 'shopPanelVersion' },
    'shop:catalog'
  );
}

async function discoverGuildChannels(guild) {
  let channelsFetched = false;
  try {
    await guild.channels.fetch();
    channelsFetched = true;
  } catch (error) {
    console.warn('[Asthen] Não foi possível listar os canais de ' + guild.name + ':', error.message);
  }

  const config = getGuildConfig(guild.id);
  const found = discoverStandardChannels(guild.channels.cache);
  const changes = {};
  if (!config.memberRoleId) {
    const memberRole = guild.roles.cache.find(role =>
      ['membro', 'membros'].includes(String(role.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
    );
    if (memberRole) changes.memberRoleId = memberRole.id;
  }
  const messageKeys = {
    supportPanelChannelId: { message: 'supportPanelMessageId', version: 'supportPanelVersion' },
    shopPanelChannelId: { message: 'shopPanelMessageId', version: 'shopPanelVersion' },
    registrationChannelId: { message: 'registrationPanelMessageId', version: 'registrationPanelVersion' }
  };

  const channelKeys = [
    'supportPanelChannelId', 'shopPanelChannelId', 'logsChannelId', 'buyersChannelId', 'registrationChannelId'
  ];
  for (const key of channelKeys) {
    const current = config[key] ? guild.channels.cache.get(config[key]) : null;
    const detectedId = found[key] || null;
    // An exact standard channel name wins over a stale manual ID.
    if (detectedId) {
      if (detectedId !== config[key]) changes[key] = detectedId;
      continue;
    }
    if (channelsFetched && config[key] && current?.type !== ChannelType.GuildText) {
      changes[key] = null;
      if (messageKeys[key]) {
        changes[messageKeys[key].message] = null;
        changes[messageKeys[key].version] = null;
      }
    }
  }

  if (Object.keys(changes).length) {
    updateGuildConfig(guild.id, changes);
  }


}

async function findTicketChannel(client, ticket) {
  if (!ticket) return null;

  let guild = client.guilds.cache.get(ticket.guildId);
  if (!guild) {
    try {
      guild = await client.guilds.fetch(ticket.guildId);
    } catch (error) {
      console.error(
        '[Asthen Bridge] Não foi possível localizar o servidor do ticket ' +
        String(ticket.channelId) + ' (guild ' + String(ticket.guildId) + '):',
        error.message
      );
      return null;
    }
  }
  if (!guild) {
    console.error('[Asthen Bridge] Servidor ausente para o ticket ' + String(ticket.channelId) + '.');
    return null;
  }

  const cached = guild.channels.cache.get(ticket.channelId);
  if (cached) return cached;

  try {
    return await guild.channels.fetch(ticket.channelId);
  } catch (error) {
    const code = Number(error?.code ?? error?.rawError?.code ?? error?.status);
    if (code === 10003 || code === 404) {
      updateTicket(ticket.channelId, {
        deliveryResultNotificationPending: false,
        deliveryUpdateNotificationPending: false,
        ticketChannelUnavailableAt: new Date().toISOString(),
        ticketChannelUnavailableReason: 'CHANNEL_DELETED'
      });
      console.warn('[Asthen Bridge] Resultado preservado; ticket privado já removido (' + String(ticket.channelId) + '). Aviso não será repetido.');
    } else {
      console.error(
        '[Asthen Bridge] Não foi possível acessar o canal privado do ticket ' +
        String(ticket.channelId) + '. Verifique ViewChannel/ReadMessageHistory do bot. Código: ' +
        String(code || 'desconhecido') + '. ' + String(error.message || '')
      );
    }
    return null;
  }
}

async function notifyBackpackAlreadyOwnedAdmin(client, ticket, requestId) {
  const current = listTickets().find(item => item.channelId === ticket.channelId) || ticket;
  if (current.backpackAlreadyOwnedAdminNotificationSent === true) return;
  const guild = client.guilds.cache.get(current.guildId)
    ?? await client.guilds.fetch(current.guildId).catch(() => null);
  if (!guild) throw new Error('Servidor Discord não encontrado para registrar ALREADY_OWNED.');

  const config = getGuildConfig(current.guildId);
  const logsChannel = config.logsChannelId
    ? guild.channels.cache.get(config.logsChannelId)
      ?? await guild.channels.fetch(config.logsChannelId).catch(() => null)
    : null;
  if (!logsChannel?.send) throw new Error('Canal #logs não está disponível para registrar ALREADY_OWNED.');

  let stockNote = 'A mochila não utiliza reserva semanal.';
  if (current.stockReservationId && !current.stockReleasedAt) {
    try {
      const release = await releaseWeeklyKitStock({
        guildId: current.guildId,
        requestId: current.stockReservationId
      });
      if (release.ok) {
        stockNote = 'A reserva semanal antiga foi liberada automaticamente.';
        updateTicket(current.channelId, {
          stockReleasedAt: new Date().toISOString(),
          stockReleaseReason: 'ALREADY_OWNED: produto já possuído; reserva liberada automaticamente.',
          stockReleasedBy: 'DiscordKitBridge'
        });
      } else {
        stockNote = 'A reserva semanal não foi liberada automaticamente (' + String(release.reason || 'motivo desconhecido') + '); a equipe precisa conferir o estoque.';
      }
    } catch (error) {
      stockNote = 'Falha ao liberar uma reserva semanal antiga: ' + String(error.message || 'erro desconhecido');
    }
  }

  const cancellationNote = [
    'ALREADY_OWNED: o jogador já possui a mochila permanente.',
    'Compra cancelada no BOT-ASTHEN; o plugin não concedeu outra mochila.',
    'Reembolso Pix manual necessário: o bot não possui integração de estorno.',
    stockNote
  ].join(' ');

  await logsChannel.send({
    content: 'ALREADY_OWNED · pedido cancelado · reembolso Pix precisa de conferência manual. Request ID: ' + String(requestId || '—'),
    embeds: [makeOrderLogEmbed({
      ticket: {
        ...current,
        orderStatus: 'cancelled',
        purchaseCancellationReason: 'ALREADY_OWNED',
        stockReleaseReason: cancellationNote
      },
      decision: 'already_owned',
      staffUser: 'DiscordKitBridge'
    })],
    allowedMentions: { users: [], roles: [] }
  });
  updateTicket(current.channelId, {
    backpackAlreadyOwnedAdminNotificationSent: true,
    backpackAlreadyOwnedAdminNotificationPending: false,
    backpackCancellationNote: cancellationNote
  });
}

async function handleBridgeResult(client, event) {
  const requestId = event?.request?.request_id;
  const ticket = findTicketByDeliveryRequestId(requestId);
  if (!ticket) {
    console.warn('[Asthen Bridge] Resultado recebido para request_id sem ticket local:', requestId);
    return;
  }

  const result = event.result || {};
  const status = String(result.status || 'UNKNOWN');
  const alreadyOwnedBackpack = status === 'ALREADY_OWNED'
    && isPermanentBackpackProduct(ticket);
  if (ticket.deliveryResultNotificationSent === true
      && (!alreadyOwnedBackpack || ticket.backpackAlreadyOwnedAdminNotificationSent === true)) return;

  const resultAt = new Date().toISOString();
  updateTicket(ticket.channelId, {
    ...(alreadyOwnedBackpack ? {
      orderStatus: 'cancelled',
      purchaseCancellationReason: 'ALREADY_OWNED',
      purchaseCancelledAt: resultAt,
      refundStatus: 'manual_required',
      backpackAlreadyOwnedAdminNotificationPending: true
    } : {}),
    deliveryStatus: status,
    deliveryResponse: String(result.message || ''),
    deliveryUpdatedAt: resultAt,
    deliveryError: null,
    deliveryPluginFinal: true,
    deliveryResultNotificationPending: true
  });
  appendTicketHistory(ticket.channelId, {
    type: 'delivery_result',
    eventId: 'delivery-result:' + requestId,
    requestId,
    status,
    message: String(result.message || '').slice(0, 500)
  });

  if (alreadyOwnedBackpack) {
    try {
      await notifyBackpackAlreadyOwnedAdmin(client, {
        ...ticket,
        orderStatus: 'cancelled',
        purchaseCancellationReason: 'ALREADY_OWNED',
        refundStatus: 'manual_required'
      }, requestId);
    } catch (error) {
      console.error('[Asthen Bridge] Não foi possível registrar ALREADY_OWNED em #logs:', error.message);
      updateTicket(ticket.channelId, {
        backpackAlreadyOwnedAdminNotificationPending: true,
        backpackAlreadyOwnedAdminNotificationError: String(error.message || 'Falha ao avisar a equipe.')
      });
    }
  }

  // Normal in-process delivery displays its own response. This path is for
  // results recovered after a bot restart or received after the original timeout.
  if (!event.resumed) return;
  await retryPendingDeliveryNotification(client, ticket.channelId);
}

async function retryPendingDeliveryNotification(client, channelId) {
  const ticket = listTickets().find(item => item.channelId === channelId);
  if (!ticket || ticket.deliveryResultNotificationPending !== true) return;
  const channel = await findTicketChannel(client, ticket);
  if (!channel?.send) return;

  const status = String(ticket.deliveryStatus || 'UNKNOWN');
  const result = {
    status,
    message: String(ticket.deliveryResponse || 'O plugin respondeu à solicitação.'),
    player: ticket.minecraftNick,
    platform: ticket.platform,
    kit: ticket.kitDisplayName || ticket.kitName,
    kitDisplayName: ticket.kitDisplayName,
    pendingReason: ['KIT_PENDING', 'PENDING'].includes(status) && /offline/i.test(String(ticket.deliveryResponse || ''))
      ? 'offline'
      : 'inventory'
  };
  const retryableFinalFailures = new Set([
    'PLAYER_OFFLINE', 'PLATFORM_MISMATCH', 'PLATFORM_UNVERIFIABLE',
    'KIT_NOT_FOUND', 'KIT_DISABLED', 'INVENTORY_FULL', 'DELIVERY_DISABLED',
    'KIT_CORRUPT', 'INVALID_REQUEST', 'BACKPACK_UNAVAILABLE'
  ]);
  const bridgeJob = getBridgeJob(ticket.deliveryRequestId || '');
  const pluginFinalTimeout = status === 'TIMEOUT'
    && (ticket.deliveryPluginFinal === true || bridgeJob?.result?.status === 'TIMEOUT');
  const canRetryWithNewRequest = retryableFinalFailures.has(status) || pluginFinalTimeout;
  const canRetryWithSameRequest = status === 'WAITING'
    || (status === 'TIMEOUT' && Boolean(bridgeJob) && !bridgeJob.result);
  const retryMode = canRetryWithNewRequest ? 'new' : 'same';
  const staffState = ticket.orderStatus === 'cancelled'
    ? 'cancelled'
    : ['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(status)
      ? 'delivered'
      : ['KIT_PENDING', 'PENDING'].includes(status)
        ? 'pending-delivery'
        : canRetryWithNewRequest || canRetryWithSameRequest
          ? 'failed'
          : 'processing';

  await replaceOrderTicketMessage(channel, ticket, {
    content: makeDeliveryMessage({ ...result, userId: ticket.userId }),
    components: [],
    allowedMentions: { users: [ticket.userId], roles: [] }
  });
  updateTicket(ticket.channelId, {
    deliveryResultNotificationPending: false,
    deliveryResultNotificationSent: true,
    deliveryNotificationError: null
  });
  const current = listTickets().find(item => item.channelId === ticket.channelId) || ticket;
  await refreshOrderStaffPanel(channel.guild, current, {
    state: staffState,
    retryMode,
    detail: staffState === 'delivered'
      ? 'O servidor confirmou a entrega.'
      : staffState === 'pending-delivery'
        ? 'O kit permanece reservado no servidor. Acompanhe a atualização antes de encerrar.'
        : staffState === 'cancelled'
          ? 'O jogador já possui a Mochila permanente. A compra foi cancelada e o reembolso precisa ser conferido.'
          : staffState === 'failed'
            ? 'A entrega precisa de revisão. Consulte o resultado técnico e escolha a próxima ação.'
            : 'A entrega ainda aguarda reconciliação. O pedido foi preservado.'
  }).catch(error => console.error('[Asthen Bridge] Não foi possível atualizar o painel interno da entrega:', error.message));
}

async function handleBridgeDeliveryUpdate(client, event) {
  const requestId = event?.update?.request_id;
  const ticket = findTicketByDeliveryRequestId(requestId);
  if (!ticket) {
    console.error('[Asthen Bridge] Atualização de entrega sem ticket local:', requestId);
    return;
  }

  const update = event.update || {};
  const alreadySent = ticket.deliveryUpdateNotificationSent === true;
  updateTicket(ticket.channelId, {
    deliveryStatus: 'KIT_DELIVERED',
    deliveryResponse: String(update.message || 'Kit entregue após retirada da pendência.'),
    deliveryUpdatedAt: update.updated_at || new Date().toISOString(),
    deliveryError: null,
    deliveryCompletedAt: update.updated_at || new Date().toISOString(),
    deliveryPluginFinal: true,
    deliveryUpdateNotificationPending: !alreadySent
  });
  appendTicketHistory(ticket.channelId, {
    type: 'delivery_result',
    eventId: 'delivery-result:' + requestId,
    requestId,
    status: 'KIT_PENDING',
    message: String(event.initialResult?.message || ticket.deliveryResponse || '').slice(0, 500),
    at: ticket.deliveryUpdatedAt || new Date().toISOString()
  });
  appendTicketHistory(ticket.channelId, {
    type: 'delivery_update',
    eventId: 'delivery-update:' + requestId,
    requestId,
    status: 'KIT_DELIVERED',
    message: String(update.message || '').slice(0, 500),
    at: update.updated_at || new Date().toISOString()
  });

  const channel = await findTicketChannel(client, ticket);
  if (!channel?.send) return;
  const current = listTickets().find(item => item.channelId === ticket.channelId) || ticket;
  await refreshOrderStaffPanel(channel.guild, current, {
    state: 'delivered',
    detail: 'O Minecraft confirmou a entrega após a retirada da pendência.'
  }).catch(error => console.error('[Asthen Bridge] Não foi possível atualizar o painel interno da entrega:', error.message));

  if (alreadySent) return;
  await replaceOrderTicketMessage(channel, ticket, {
    content: makeDeliveryMessage({
      status: 'KIT_DELIVERED',
      userId: ticket.userId,
      player: ticket.minecraftNick,
      kitDisplayName: ticket.kitDisplayName,
      kit: ticket.kitName
    }),
    components: [],
    allowedMentions: { users: [ticket.userId], roles: [] }
  });
  updateTicket(ticket.channelId, {
    deliveryUpdateNotificationPending: false,
    deliveryUpdateNotificationSent: true
  });
}

async function retryPendingTicketNotifications(client) {
  for (const ticket of listTickets()) {
    try {
      if (ticket.backpackAlreadyOwnedAdminNotificationPending === true) {
        await notifyBackpackAlreadyOwnedAdmin(client, ticket, ticket.deliveryRequestId);
      }
      if (ticket.deliveryResultNotificationPending === true) {
        await retryPendingDeliveryNotification(client, ticket.channelId);
      }
      if (ticket.deliveryUpdateNotificationPending === true
          && ticket.deliveryUpdateNotificationSent !== true) {
        await handleBridgeDeliveryUpdate(client, {
          request: { request_id: ticket.deliveryRequestId },
          update: {
            request_id: ticket.deliveryRequestId,
            status: 'KIT_DELIVERED',
            message: ticket.deliveryResponse,
            updated_at: ticket.deliveryCompletedAt || ticket.deliveryUpdatedAt
          }
        });
      }
    } catch (error) {
      console.error('[Asthen] Não foi possível recuperar uma notificação pendente do ticket ' +
        ticket.channelId + ':', error.message);
    }
  }
}

async function refreshConfiguredPanels(client) {
  for (const guild of client.guilds.cache.values()) {
    await discoverGuildChannels(guild);
    const config = getGuildConfig(guild.id);
    await refreshPanelMessage(
      guild,
      config.supportPanelChannelId,
      config.supportPanelMessageId,
      makeSupportPanel(),
      'atendimento',
      { channel: 'supportPanelChannelId', message: 'supportPanelMessageId', version: 'supportPanelVersion' },
      'support:select'
    );
    try {
      // Refresh even if the saved panel layout version is unchanged.
      await refreshShopCatalogPanel(guild);
    } catch (error) {
      console.error('[Asthen] Não foi possível atualizar o estoque do painel #kits em ' + guild.name + ':', error.message);
    }
    try {
      await refreshRegistrationPanel(guild);
    } catch (error) {
      console.error('[Asthen Registro] Não foi possível atualizar o painel de registro em ' + guild.name + ':', error.message);
    }
  }
}

function scheduleWeeklyShopRefresh(client) {
  let timer = null;
  let stopped = false;

  const schedule = delay => {
    if (stopped) return;
    timer = setTimeout(run, Math.min(2_147_000_000, Math.max(1_000, delay)));
    timer.unref?.();
  };

  const run = async () => {
    let failed = false;
    for (const guild of client.guilds.cache.values()) {
      if (!getGuildConfig(guild.id).shopPanelChannelId) continue;
      try {
        await refreshShopCatalogPanel(guild);
      } catch (error) {
        failed = true;
        console.error('[Asthen] Falha ao atualizar o estoque semanal do painel #kits em ' + guild.name + ':', error.message);
      }
    }
    const nextDelay = failed
      ? 5 * 60 * 1000
      : getNextBrasiliaSundayAt().getTime() - Date.now();
    schedule(nextDelay);
  };

  schedule(getNextBrasiliaSundayAt().getTime() - Date.now());
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

async function measureSlowTask(label, task, thresholdMs = 1500) {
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
async function main() {
  assertRuntime();
  releaseRuntimeLock = acquireRuntimeLock();
  process.once('exit', () => releaseRuntimeLock?.());
  const token = process.env.DISCORD_TOKEN?.trim();
  const clientId = process.env.CLIENT_ID?.trim();
  const guildId = process.env.GUILD_ID?.trim();

  if (!token || token === 'COLOQUE_SEU_TOKEN_AQUI') {
    throw new Error('DISCORD_TOKEN não configurado. Execute INSTALAR.bat e informe o token do bot.');
  }
  if (!clientId || clientId === 'COLOQUE_O_APPLICATION_ID_AQUI') {
    throw new Error('CLIENT_ID não configurado no arquivo .env.');
  }

  loadStore();
  await initializeStoreSync();
  const unresolvedLegacyRegistrations = getUnresolvedLegacyPlayerRegistrationCount();
  if (unresolvedLegacyRegistrations > 0) {
    console.warn('[Asthen Registro] ' + unresolvedLegacyRegistrations +
      ' registro(s) antigo(s) sem guild_id foram preservados e não serão usados para bloquear nicks em outros servidores. A origem não foi inferida automaticamente.');
  }
  const bridgeSecret = ensureBridgeSecret();
  if (bridgeSecret.generated) {
    console.log('[Asthen Bridge] Chave de integração criada e salva no .env. Configure o mesmo valor de DKB_SECRET diretamente em bridge.secret no config.yml do plugin; a chave não é exibida no Discord.');
  }
  const rest = new REST({ version: '10' }).setToken(token);
  const body = commandDefinitions.map(command => command.toJSON());

  if (guildId) {
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
    // Remove comandos globais antigos para não deixar opções da versão anterior no Discord.
    await rest.put(Routes.applicationCommands(clientId), { body: [] });
  } else {
    // PUT substitui a lista global inteira, removendo os comandos que não existem nesta versão.
    await rest.put(Routes.applicationCommands(clientId), { body });
  }

  const client = new Client({ intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ] });
  const catalogSync = createPluginCatalogSynchronizer({
    isReady: () => client.isReady(),
    getGuilds: () => client.guilds.cache.values(),
    syncGuild: syncPluginKits,
    refreshGuildPanel: refreshShopCatalogPanel,
    onSyncError: (guild, error, stage) => {
      const label = stage === 'refresh'
        ? 'Kits sincronizados, mas não foi possível conferir o painel da loja em '
        : 'Não foi possível salvar os kits sincronizados em ';
      console.error('[Asthen API] ' + label + guild.name + ':', error.message);
    }
  });
  let bridgeServer = null;
  let shutdownPromise = null;
  let stopWeeklyShopRefresh = null;
  let stopMaintenance = null;
  let stopManagerStatus = null;
  let catalogRetryTimer = null;

  stopManagerStatus = startManagerStatusPublisher(client, getBridgeStatus, {
    getCatalogStatus: () => {
      const total = {
        syncedCount: 0,
        visibleCount: 0,
        saleableCount: 0,
        unavailableCount: 0,
        hiddenCount: 0
      };
      // Discord guilds mirror the same Minecraft server catalog. Use the
      // highest per-guild count instead of adding the same kits repeatedly.
      for (const guild of client.guilds.cache.values()) {
        const status = getPluginCatalogStatus(guild.id);
        for (const key of Object.keys(total)) {
          total[key] = Math.max(total[key], Number(status[key]) || 0);
        }
      }
      return total;
    }
  });

  function retryPendingCatalogSync() {
    if (catalogRetryTimer) return;
    catalogRetryTimer = setInterval(async () => {
      if (!client.isReady()) return;
      if (!catalogSync.hasPending()) {
        clearInterval(catalogRetryTimer);
        catalogRetryTimer = null;
        return;
      }
      try {
        const result = await catalogSync.flush();
        if (!result.deferred && !catalogSync.hasPending()) {
          clearInterval(catalogRetryTimer);
          catalogRetryTimer = null;
        }
      } catch (error) {
        console.error('[Asthen Catálogo] Não foi possível concluir a sincronização pendente:', error.message);
      }
    }, 2000);
    catalogRetryTimer.unref?.();
  }

  client.once(Events.ClientReady, async readyClient => {
    console.log('[ASTHEN] Online · ' + readyClient.guilds.cache.size + ' servidor(es).');
    const initialCatalog = await measureSlowTask('sincronização inicial do catálogo', () => catalogSync.flush());
    if (initialCatalog.deferred || catalogSync.hasPending()) retryPendingCatalogSync();
    await measureSlowTask('reconciliação dos painéis', () => refreshConfiguredPanels(readyClient));
    for (const guild of readyClient.guilds.cache.values()) {
      try {
        const migration = await measureSlowTask('migração de permissões de tickets em ' + guild.id, () => migrateLegacyTicketPermissions(guild));
        if (migration.errors.length) {
          console.warn('[Asthen Permissões] A limpeza de permissões antigas continuará pendente em ' + guild.name + ': ' + migration.errors.join(' | '));
        }
        const permissions = await measureSlowTask('reconciliação de permissões privadas de tickets em ' + guild.id,
          () => reconcileGuildTicketPermissions(guild));
        if (permissions.failed) {
          console.warn('[Asthen Permissões] Não foi possível atualizar ' + permissions.failed + ' ticket(s) de ' + guild.name + '.');
        }
      } catch (error) {
        console.error('[Asthen Permissões] Não foi possível migrar as permissões dos tickets de ' + guild.name + ':', error.message);
      }
      try {
        await measureSlowTask('reconciliação de membros em ' + guild.id, () => reconcileGuildMembers(guild));
      } catch (error) {
        console.error('[Asthen Registro] Não foi possível reconciliar os jogadores de ' + guild.name + ':', error.message);
      }
    }
    stopWeeklyShopRefresh = scheduleWeeklyShopRefresh(readyClient);
    stopMaintenance = startMaintenance(readyClient);
    await measureSlowTask('recuperação de notificações pendentes', () => retryPendingTicketNotifications(readyClient));
    await measureSlowTask('identificação dos painéis internos de pedidos', () => synchronizeOpenOrderStaffPanels(readyClient));
    if (bridgeServer) await measureSlowTask('retomada de entregas aprovadas', () => recoverApprovedDeliveries(readyClient));
  });

  client.on(Events.GuildMemberAdd, async member => {
    try {
      await reconcileGuildMember(member);
    } catch (error) {
      console.error('[Asthen Registro] Falha ao sincronizar membro recém-chegado ' + member.id + ':', error.message);
    }
  });

  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    try {
      await handleRegisteredNicknameUpdate(oldMember, newMember);
    } catch (error) {
      console.error('[Asthen Registro] Falha ao validar apelido atualizado de ' + newMember.id + ':', error.message);
    }
  });

  client.on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    const botMember = newRole.guild.members.me;
    if (!botMember?.roles?.cache?.has?.(newRole.id) || oldRole.position === newRole.position) return;
    try {
      await measureSlowTask('reconciliação de apelidos após mudança de hierarquia em ' + newRole.guild.id,
        () => reconcileRegisteredNicknames(newRole.guild));
    } catch (error) {
      console.error('[Asthen Registro] Falha ao reconciliar apelidos após mudança na hierarquia do bot:', error.message);
    }
  });

  client.on(Events.MessageCreate, async message => {
    try {
      await handleUnregisteredSweepMessage(message);
    } catch (error) {
      console.error('[Asthen Registro] Falha no comando +desregistrados:', error);
    }
  });

  client.on(Events.InteractionCreate, async interaction => {
    const startedAt = Date.now();
    const interactionKind = interaction.isChatInputCommand()
      ? '/' + interaction.commandName
      : interaction.isButton() ? 'button'
        : interaction.isStringSelectMenu() ? 'select'
          : interaction.isModalSubmit() ? 'modal' : 'other';
    try {
      await handleInteraction(interaction);
    } catch (error) {
      console.error('[Asthen] Erro ao processar interação:', error);
      const message = error?.message?.includes('Missing Permissions')
        ? 'O bot não tem permissões para criar ou administrar esse canal. Verifique o cargo e as permissões dele.'
        : error?.message || 'Não foi possível concluir essa ação. Verifique as configurações e tente novamente.';
      try {
        if (interaction.isRepliable()) {
          const payload = { content: message, flags: MessageFlags.Ephemeral };
          if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
          else await interaction.reply(payload);
        }
      } catch (replyError) {
        console.error('[Asthen] Falha ao responder à interação:', replyError);
      }
    } finally {
      const elapsedMs = Date.now() - startedAt;
      const intentionalWaitMs = Math.min(
        elapsedMs,
        Math.max(0, Number(interaction.__asthenIntentionalWaitMs) || 0)
      );
      const effectiveMs = Math.max(0, elapsedMs - intentionalWaitMs);
      if (process.env.ASTHEN_VERBOSE_PERFORMANCE === '1' && effectiveMs >= 1200) {
        const intentionalNote = intentionalWaitMs > 0
          ? ' de trabalho + ' + intentionalWaitMs + ' ms de espera intencional (total ' + elapsedMs + ' ms)'
          : ' para concluir';
        console.warn('[Asthen Performance] Interação ' + interactionKind +
          ' levou ' + effectiveMs + ' ms' + intentionalNote + '.');
      }
    }
  });

  await loadLocalPlugins(client, {
    dataDir: process.env.ASTHEN_DATA_DIR,
    logger: console
  });
  await client.login(token);

  const shutdown = signal => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      console.log('[Asthen] Encerrando com segurança (' + signal + ')...');
      managerControl?.close();
      stopWeeklyShopRefresh?.();
      stopMaintenance?.();
      if (catalogRetryTimer) clearInterval(catalogRetryTimer);
      catalogRetryTimer = null;
      try {
        await bridgeServer?.close();
      } catch (error) {
        console.error('[Asthen Bridge] Não foi possível fechar a API de integração:', error.message);
      }
      await stopManagerStatus?.();
      stopManagerStatus = null;
      try {
        const flush = flushSupabaseSync();
        const completed = await Promise.race([
          flush.then(() => true),
          new Promise(resolve => setTimeout(() => resolve(false), 20_000))
        ]);
        if (!completed) console.error('[Asthen Supabase] Limite de encerramento atingido; os dados locais permanecem salvos e a sincronização será tentada no próximo início.');
      } catch (error) {
        console.error('[Asthen Supabase] Não foi possível concluir a última sincronização:', error.message);
      }
      client.destroy();
      releaseRuntimeLock?.();
      releaseRuntimeLock = null;
      process.exit(0);
    })();
    return shutdownPromise;
  };
  const managerControl = startManagerControl({
    onShutdown: reason => shutdown(reason)
  });
  process.once('SIGINT', () => { void shutdown('SIGINT'); });
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });

  try {
    bridgeServer = await startBridge({
      token: bridgeSecret.token,
      host: process.env.DKB_HOST?.trim() || '127.0.0.1',
      port: Number(process.env.DKB_PORT || 8787),
      onResult: event => {
        void measureSlowTask('resultado recebido do plugin/Minecraft', () => handleBridgeResult(client, event), 500)
          .catch(error => console.error('[Asthen Bridge] Falha ao reconciliar resultado:', error));
      },
      onDeliveryUpdate: event => {
        void measureSlowTask('evento de entrega recebido do plugin/Minecraft', () => handleBridgeDeliveryUpdate(client, event), 500)
          .catch(error => console.error('[Asthen Bridge] Falha ao atualizar ticket:', error));
      },
      onKits: async kits => {
        const result = await catalogSync.receive(kits);
        if (result.invalid) {
          console.error('[Asthen Catálogo] O plugin enviou um formato de kit inválido; o último catálogo válido foi preservado.');
        } else if (result.failed) {
          console.error('[Asthen Catálogo] Alguns kits foram recebidos, mas não puderam ser salvos em todos os servidores.');
        } else if (result.deferred) {
          retryPendingCatalogSync();
        }
        if (Number(result.rejectedCount) > 0) {
          console.warn('[Asthen Catálogo] ' + result.rejectedCount + ' kit(s) ignorados por nome incompatível com a integração.');
        }
      }
    });
    if (client.isReady()) {
      void recoverApprovedDeliveries(client).catch(error => {
        console.error('[Asthen] Falha ao recuperar entregas aprovadas após reinício:', error.message);
      });
    }
  } catch (error) {
    console.error('[Asthen Bridge] Não foi possível iniciar a API de integração:', error.message);
    console.error('[Asthen Bridge] O bot do Discord continuará online, mas a entrega automática ficará indisponível.');
  }
}

process.on('unhandledRejection', error => {
  console.error('[Asthen] Erro não tratado:', error);
});

main().catch(error => {
  console.error(`\n[Asthen] Inicialização interrompida: ${error.message}\n`);
  releaseRuntimeLock?.();
  releaseRuntimeLock = null;
  process.exitCode = 1;
});
