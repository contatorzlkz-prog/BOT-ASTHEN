import 'dotenv/config';
import { ChannelType, Client, Events, GatewayIntentBits, MessageFlags, PermissionFlagsBits, REST, Routes } from 'discord.js';
import { commandDefinitions } from './commands.js';
import { appendTicketHistory, findTicketByDeliveryRequestId, getGuildConfig, getPluginCatalogStatus, getShopKits, listTickets, loadStore, initializeStoreSync, updateGuildConfig, updateTicket, syncPluginKits } from './store.js';
import { flushSupabaseSync, getSupabaseStatus, releaseWeeklyKitStock } from './supabase.js';
import { makeDeliveryMessage, makeShopPanel, makeSupportPanel, PANEL_LAYOUT_VERSION } from './ui.js';
import { isPermanentBackpackProduct } from './products.js';
import { replaceOrderTicketMessage } from './order-messages.js';
import { handleInteraction, handleCentralAction, handleShopReceiptMessage, recoverShopPaymentTimers, recoverApprovedDeliveries, synchronizeOpenOrderStaffPanels, refreshOrderStaffPanel } from './interactions.js';
import { discoverStandardChannels, messageHasPanel } from './channel-discovery.js';
import { ensureBridgeSecret, getBridgeJob, getBridgeStatus, startBridge } from './bridge.js';
import { startManagerStatusPublisher } from './manager-status.js';
import { loadLocalPlugins } from './plugins.js';
import { startManagerControl } from './manager-control.js';
import { reconcileGuildMinecraftIdentities, reconcileStoredMinecraftNicknames, reconcileMinecraftIdentity, handleMinecraftNicknameUpdate } from './player-identity.js';
import { acquireRuntimeLock, startMaintenance } from './maintenance.js';
import { migrateLegacyTicketPermissions, reconcileGuildTicketPermissions } from './tickets.js';
import { createPluginCatalogSynchronizer } from './plugin-catalog-sync.js';

let releaseRuntimeLock = null;

function assertRuntime() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 22) {
    throw new Error(`Node.js ${process.versions.node} não é compatível. Instale Node.js 22 ou mais recente (recomendado: 26 LTS).`);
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
      console.warn('[Coin Bot] O canal de ' + label + ' não existe mais. Será procurado novamente pelo nome.');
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
        console.warn('[Coin Bot] Sem permissão para verificar mensagens recentes em #' + channel.name + '; painel não será duplicado.');
        return;
      }
      message = recent.find(item => messageHasPanel(item, customId, guild.client.user?.id)) || null;
    }

    if (message) {
      // Painéis fixos são imutáveis após a primeira publicação.
      // Reinicializações nunca editam, apagam ou recriam uma mensagem existente.
      updateGuildConfig(guild.id, {
        [keys.message]: message.id,
        [keys.version]: getGuildConfig(guild.id)[keys.version] || PANEL_LAYOUT_VERSION
      });
      return;
    }

    // Não existe painel anterior: publica uma única mensagem e salva sua versão.
    const created = await channel.send(payload);
    updateGuildConfig(guild.id, {
      [keys.message]: created.id,
      [keys.version]: PANEL_LAYOUT_VERSION
    });
  } catch (error) {
    console.error('[Coin Bot] Não foi possível verificar o painel de ' + label + ' em ' + guild.name + ':', error.message);
  }
}

async function refreshShopCatalogPanel(guild, { refreshExisting = false } = {}) {
  let config = getGuildConfig(guild.id);
  // Canal oficial da loja informado para o COIN MC. Não depende do nome #kits.
  // ID oficial fixo da loja COIN MC. Estado antigo nunca pode redirecionar a publicação.
  const configuredChannelId = '1583868396041408632';
  const channel = guild.channels.cache.get(configuredChannelId)
    ?? await guild.channels.fetch(configuredChannelId).catch(error => {
      console.error('[Coin Bot Shop] Não foi possível acessar o canal configurado da loja:', error.message);
      return null;
    });
  if (!channel || channel.type !== ChannelType.GuildText || channel.guildId !== guild.id) {
    console.error('[Coin Bot Shop] O ID 1583868396041408632 não corresponde a um canal de texto deste servidor.');
    return false;
  }

  if (config.shopPanelChannelId !== channel.id) {
    updateGuildConfig(guild.id, { shopPanelChannelId: channel.id });
    config = getGuildConfig(guild.id);
  }

  const shopPayload = makeShopPanel(config, getShopKits(guild.id));
  let existing = null;

  // Primeiro tenta o ID salvo; se o estado local foi perdido, procura o componente
  // real no histórico. Nunca publica uma segunda mensagem por falta de state.json.
  if (config.shopPanelMessageId) {
    existing = await channel.messages.fetch(config.shopPanelMessageId).catch(error => {
      if (!isMissingDiscordMessage(error)) {
        console.warn('[Coin Bot Shop] Não foi possível consultar o painel salvo:', error.message);
      }
      return null;
    });
    if (existing && !messageHasPanel(existing, 'shop:select:0', guild.client.user?.id)) {
      existing = null;
    }
  }

  if (!existing) {
    let recent;
    try {
      recent = await channel.messages.fetch({ limit: 100 });
    } catch (error) {
      console.warn('[Coin Bot Shop] Sem acesso ao histórico de #' + channel.name +
        '; painel não será publicado para evitar duplicação.');
      return false;
    }
    existing = recent.find(message =>
      messageHasPanel(message, 'shop:select:0', guild.client.user?.id)
    ) || null;
  }

  if (existing) {
    updateGuildConfig(guild.id, {
      shopPanelMessageId: existing.id,
      shopPanelVersion: getGuildConfig(guild.id).shopPanelVersion || PANEL_LAYOUT_VERSION
    });

    // Na inicialização, apenas reconecta a mensagem. Atualizações ocorrem quando
    // o sincronizador detecta mudança real no catálogo do plugin.
    if (refreshExisting) await existing.edit(shopPayload);
    return true;
  }

  const created = await channel.send(shopPayload);
  updateGuildConfig(guild.id, {
    shopPanelMessageId: created.id,
    shopPanelVersion: PANEL_LAYOUT_VERSION
  });
  return true;
}

async function discoverGuildChannels(guild) {
  let channelsFetched = false;
  try {
    await guild.channels.fetch();
    channelsFetched = true;
  } catch (error) {
    console.warn('[Coin Bot] Não foi possível listar os canais de ' + guild.name + ':', error.message);
  }

  const config = getGuildConfig(guild.id);
  const found = discoverStandardChannels(guild.channels.cache);
  const changes = {};
  const messageKeys = {
    supportPanelChannelId: { message: 'supportPanelMessageId', version: 'supportPanelVersion' },
  };

  const channelKeys = [
    'supportPanelChannelId', 'ordersChannelId', 'buyersChannelId', 'registrationChannelId'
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
        '[Coin Bot Bridge] Não foi possível localizar o servidor do ticket ' +
        String(ticket.channelId) + ' (guild ' + String(ticket.guildId) + '):',
        error.message
      );
      return null;
    }
  }
  if (!guild) {
    console.error('[Coin Bot Bridge] Servidor ausente para o ticket ' + String(ticket.channelId) + '.');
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
      console.warn('[Coin Bot Bridge] Resultado preservado; ticket privado já removido (' + String(ticket.channelId) + '). Aviso não será repetido.');
    } else {
      console.error(
        '[Coin Bot Bridge] Não foi possível acessar o canal privado do ticket ' +
        String(ticket.channelId) + '. Verifique ViewChannel/ReadMessageHistory do bot. Código: ' +
        String(code || 'desconhecido') + '. ' + String(error.message || '')
      );
    }
    return null;
  }
}

async function notifyBackpackAlreadyOwnedAdmin(client, ticket, requestId) {
  const current = listTickets().find(item => item.channelId === ticket.channelId) || ticket;
  const guild = client.guilds.cache.get(current.guildId)
    ?? await client.guilds.fetch(current.guildId).catch(() => null);
  if (!guild) throw new Error('Servidor Discord não encontrado para atualizar o pedido.');
  await refreshOrderStaffPanel(guild, current, {
    state: 'cancelled',
    detail: 'O jogador já possui o Kit Keep. A compra foi cancelada e precisa de conferência administrativa.'
  });
  updateTicket(current.channelId, {
    backpackAlreadyOwnedAdminNotificationSent: true,
    backpackAlreadyOwnedAdminNotificationPending: false,
    backpackAlreadyOwnedAdminNotificationError: null
  });
}

async function handleBridgeResult(client, event) {
  const requestId = event?.request?.request_id;
  const ticket = findTicketByDeliveryRequestId(requestId);
  if (!ticket) {
    console.warn('[Coin Bot Bridge] Resultado recebido para request_id sem ticket local:', requestId);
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
      console.error('[Coin Bot Bridge] Não foi possível atualizar o pedido após ALREADY_OWNED:', error.message);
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
          ? 'O jogador já possui a Kit Keep permanente. A compra foi cancelada e o reembolso precisa ser conferido.'
          : staffState === 'failed'
            ? 'A entrega precisa de revisão. Consulte o resultado técnico e escolha a próxima ação.'
            : 'A entrega ainda aguarda reconciliação. O pedido foi preservado.'
  }).catch(error => console.error('[Coin Bot Bridge] Não foi possível atualizar o painel interno da entrega:', error.message));
}

async function handleBridgeDeliveryUpdate(client, event) {
  const requestId = event?.update?.request_id;
  const ticket = findTicketByDeliveryRequestId(requestId);
  if (!ticket) {
    console.error('[Coin Bot Bridge] Atualização de entrega sem ticket local:', requestId);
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
  }).catch(error => console.error('[Coin Bot Bridge] Não foi possível atualizar o painel interno da entrega:', error.message));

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
      console.error('[Coin Bot] Não foi possível recuperar uma notificação pendente do ticket ' +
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
      console.error('[Coin Bot] Não foi possível atualizar o estoque do painel #kits em ' + guild.name + ':', error.message);
    }
  }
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
  const bridgeSecret = ensureBridgeSecret();
  if (bridgeSecret.generated) {
    console.log('[Coin Bot Bridge] Chave de integração criada e salva no .env. Configure o mesmo valor de DKB_SECRET diretamente em bridge.secret no config.yml do plugin; a chave não é exibida no Discord.');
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
    refreshGuildPanel: guild => refreshShopCatalogPanel(guild, { refreshExisting: true }),
    onSyncError: (guild, error, stage) => {
      const label = stage === 'refresh'
        ? 'Kits sincronizados, mas não foi possível conferir o painel da loja em '
        : 'Não foi possível salvar os kits sincronizados em ';
      console.error('[Coin Bot API] ' + label + guild.name + ':', error.message);
    }
  });
  let bridgeServer = null;
  let shutdownPromise = null;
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
    },
    getTicketStatus: () => {
      const all = listTickets().filter(ticket => ticket && typeof ticket === 'object');
      const isOpen = ticket => String(ticket.status || '').trim().toLowerCase() === 'open';
      const isShop = ticket => String(ticket.type || '').trim().toLowerCase() === 'shop';
      const open = all.filter(isOpen);
      const pendingOrders = open.filter(ticket => isShop(ticket)
        && String(ticket.orderStatus || '').trim().toLowerCase() === 'pending');
      const today = new Date();
      const todayStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
      const openedToday = all.filter(ticket => {
        const created = Date.parse(ticket.createdAt || '');
        return Number.isFinite(created) && created >= todayStart.getTime();
      });
      const recent = open
        .slice()
        .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0))
        .slice(0, 100)
        .map(ticket => ({
          channelId: ticket.channelId,
          guildId: ticket.guildId,
          type: isShop(ticket) ? 'shop' : 'support',
          status: ticket.status,
          orderStatus: ticket.orderStatus || null,
          kitName: ticket.kitDisplayName || ticket.kitName || null,
          minecraftNick: ticket.minecraftNick || null,
          price: ticket.kitPrice || null,
          deliveryStatus: ticket.deliveryStatus || null,
          canClose: !isShop(ticket) || (
            String(ticket.orderStatus || '').toLowerCase() === 'approved' && (
              ['KIT_DELIVERED', 'SUCCESS', 'OK'].includes(ticket.deliveryStatus)
              || Boolean(ticket.stockReleasedAt)
            )
          ),
          createdAt: ticket.createdAt || null,
          updatedAt: ticket.updatedAt || ticket.createdAt || null
        }));
      return {
        openCount: open.length,
        supportOpen: open.filter(ticket => !isShop(ticket)).length,
        shopOpen: open.filter(isShop).length,
        ordersPending: pendingOrders.length,
        summaryVersion: 1,
        openedToday: openedToday.length,
        recent
      };
    }
  });

  async function confirmCatalogSnapshotInSupabase(result) {
    if (!result || result.invalid || result.deferred || result.failed || Number(result.synchronizedGuilds) <= 0) return false;

    let database;
    try {
      database = getSupabaseStatus();
    } catch (error) {
      console.error('[Coin Bot Supabase] Não foi possível verificar a configuração antes de salvar o catálogo:', error.message);
      return false;
    }
    if (!database.enabled) {
      console.warn('[Coin Bot Supabase] O catálogo do plugin foi processado localmente, mas a integração Supabase está desativada.');
      return false;
    }

    const saved = await flushSupabaseSync();
    let latest;
    try { latest = getSupabaseStatus(); } catch { latest = database; }
    if (!saved) {
      console.error(
        '[Coin Bot Supabase] O catálogo foi salvo em data/state.json, mas o snapshot remoto não foi confirmado: ' +
        String(latest.lastError || 'a sincronização inicial do Supabase ainda não está pronta.')
      );
      return false;
    }

    console.info(
      '[Coin Bot Supabase] Snapshot do catálogo confirmado · ' +
      Number(result.acceptedCount || 0) + ' kit(s) aceito(s), ' +
      Number(result.rejectedCount || 0) + ' rejeitado(s), ' +
      Number(result.synchronizedGuilds || 0) + ' servidor(es).'
    );
    return true;
  }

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
          if (!result.invalid && !result.failed) {
            await confirmCatalogSnapshotInSupabase(result);
          }
          clearInterval(catalogRetryTimer);
          catalogRetryTimer = null;
        }
      } catch (error) {
        console.error('[Coin Bot Catálogo] Não foi possível concluir a sincronização pendente:', error.message);
      }
    }, 2000);
    catalogRetryTimer.unref?.();
  }

  client.once(Events.ClientReady, async readyClient => {
    console.log('[COIN BOT] Online · ' + readyClient.guilds.cache.size + ' servidor(es).');
    const initialCatalog = await measureSlowTask('sincronização inicial do catálogo', () => catalogSync.flush());
    if (initialCatalog.deferred || initialCatalog.failed || catalogSync.hasPending()) retryPendingCatalogSync();
    else if (!initialCatalog.invalid && Number(initialCatalog.synchronizedGuilds) > 0) {
      await confirmCatalogSnapshotInSupabase(initialCatalog);
    }
    await measureSlowTask('reconciliação dos painéis', () => refreshConfiguredPanels(readyClient));
    for (const guild of readyClient.guilds.cache.values()) {
      try {
        const migration = await measureSlowTask('migração de permissões de tickets em ' + guild.id, () => migrateLegacyTicketPermissions(guild));
        if (migration.errors.length) {
          console.warn('[Coin Bot Permissões] A limpeza de permissões antigas continuará pendente em ' + guild.name + ': ' + migration.errors.join(' | '));
        }
        const permissions = await measureSlowTask('reconciliação de permissões privadas de tickets em ' + guild.id,
          () => reconcileGuildTicketPermissions(guild));
        if (permissions.failed) {
          console.warn('[Coin Bot Permissões] Não foi possível atualizar ' + permissions.failed + ' ticket(s) de ' + guild.name + '.');
        }
      } catch (error) {
        console.error('[Coin Bot Permissões] Não foi possível migrar as permissões dos tickets de ' + guild.name + ':', error.message);
      }
      try {
        await measureSlowTask('sincronização dos nicks Minecraft em ' + guild.id,
          () => reconcileGuildMinecraftIdentities(guild));
      } catch (error) {
        console.error('[Coin Bot Nick] Não foi possível sincronizar os nicks de ' + guild.name + ':', error.message);
      }
    }
    await recoverShopPaymentTimers(readyClient);
    stopMaintenance = startMaintenance(readyClient);
    await measureSlowTask('recuperação de notificações pendentes', () => retryPendingTicketNotifications(readyClient));
    await measureSlowTask('identificação dos painéis internos de pedidos', () => synchronizeOpenOrderStaffPanels(readyClient));
    if (bridgeServer) await measureSlowTask('retomada de entregas aprovadas', () => recoverApprovedDeliveries(readyClient));
  });

  client.on(Events.MessageCreate, async message => {
    if (message.author?.bot) return;

    // Comandos administrativos por prefixo para publicar manualmente os painéis.
    const prefixCommand = String(message.content || '').trim().split(/\\s+/, 1)[0].toLowerCase();
    if (message.guild && (prefixCommand === '+loja' || prefixCommand === '+ticket')) {
      if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
        await message.reply('Você não tem permissão para executar esse comando.').catch(() => {});
        return;
      }

      const isShop = prefixCommand === '+loja';
      const guild = message.guild;
      const config = getGuildConfig(guild.id);
      const targetId = isShop
        ? '1583868396041408632'
        : (config.supportPanelChannelId || discoverStandardChannels(guild.channels.cache).supportPanelChannelId);
      const label = isShop ? 'Loja' : 'Central de Tickets';

      try {
        if (!targetId) throw new Error('Não encontrei o canal #atendimento.');
        const channel = guild.channels.cache.get(targetId)
          ?? await guild.channels.fetch(targetId);
        if (!channel || channel.type !== ChannelType.GuildText || channel.guildId !== guild.id) {
          throw new Error('O canal de destino não é um canal de texto válido deste servidor.');
        }

        const savedMessageId = isShop ? config.shopPanelMessageId : config.supportPanelMessageId;
        let existing = savedMessageId
          ? await channel.messages.fetch(savedMessageId).catch(() => null)
          : null;
        const customId = isShop ? 'shop:select:0' : 'support:select';

        if (existing && !messageHasPanel(existing, customId, client.user?.id)) existing = null;
        if (!existing) {
          const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
          if (recent) existing = recent.find(item => messageHasPanel(item, customId, client.user?.id)) || null;
        }

        if (existing) {
          updateGuildConfig(guild.id, isShop
            ? { shopPanelChannelId: channel.id, shopPanelMessageId: existing.id, shopPanelVersion: PANEL_LAYOUT_VERSION }
            : { supportPanelChannelId: channel.id, supportPanelMessageId: existing.id, supportPanelVersion: PANEL_LAYOUT_VERSION });
          await message.reply(label + ' já está publicada em ' + channel.toString() + ': ' + existing.url);
          return;
        }

        const payload = isShop
          ? makeShopPanel(config, getShopKits(guild.id))
          : makeSupportPanel();
        const published = await channel.send(payload);
        updateGuildConfig(guild.id, isShop
          ? { shopPanelChannelId: channel.id, shopPanelMessageId: published.id, shopPanelVersion: PANEL_LAYOUT_VERSION }
          : { supportPanelChannelId: channel.id, supportPanelMessageId: published.id, supportPanelVersion: PANEL_LAYOUT_VERSION });
        await message.reply(label + ' publicada em ' + channel.toString() + ': ' + published.url);
      } catch (error) {
        console.error('[COIN BOT Comando] Falha ao publicar ' + label + ':', error);
        await message.reply('Não consegui publicar ' + label + ': ' + String(error.message || 'erro desconhecido')).catch(() => {});
      }
      return;
    }

    try {
      await handleShopReceiptMessage(message);
    } catch (error) {
      console.error('[COIN MC] Falha ao processar anexo de comprovante:', error.message);
    }
  });

  client.on(Events.GuildMemberAdd, async member => {
    try {
      await reconcileMinecraftIdentity(member);
    } catch (error) {
      console.error('[Coin Bot Nick] Falha ao sincronizar o nick de um novo membro:', error.message);
    }
  });

  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    try {
      await handleMinecraftNicknameUpdate(oldMember, newMember);
    } catch (error) {
      console.error('[Coin Bot Nick] Falha ao manter o apelido Minecraft:', error.message);
    }
  });

  client.on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    const botMember = newRole.guild.members.me;
    if (!botMember?.roles?.cache?.has?.(newRole.id) || oldRole.position === newRole.position) return;
    try {
      await measureSlowTask('reconciliação de apelidos após mudança de hierarquia em ' + newRole.guild.id,
        () => reconcileStoredMinecraftNicknames(newRole.guild));
    } catch (error) {
      console.error('[Coin Bot Nick] Falha ao reconciliar apelidos após mudança na hierarquia do bot:', error.message);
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
      console.error('[Coin Bot] Erro ao processar interação:', error);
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
        console.error('[Coin Bot] Falha ao responder à interação:', replyError);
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
        console.warn('[Coin Bot Performance] Interação ' + interactionKind +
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
      console.log('[Coin Bot] Encerrando com segurança (' + signal + ')...');
      managerControl?.close();
      stopMaintenance?.();
      if (catalogRetryTimer) clearInterval(catalogRetryTimer);
      catalogRetryTimer = null;
      try {
        await bridgeServer?.close();
      } catch (error) {
        console.error('[Coin Bot Bridge] Não foi possível fechar a API de integração:', error.message);
      }
      await stopManagerStatus?.();
      stopManagerStatus = null;
      try {
        const flush = flushSupabaseSync();
        const completed = await Promise.race([
          flush.then(() => true),
          new Promise(resolve => setTimeout(() => resolve(false), 20_000))
        ]);
        if (!completed) console.error('[Coin Bot Supabase] Limite de encerramento atingido; os dados locais permanecem salvos e a sincronização será tentada no próximo início.');
      } catch (error) {
        console.error('[Coin Bot Supabase] Não foi possível concluir a última sincronização:', error.message);
      }
      client.destroy();
      releaseRuntimeLock?.();
      releaseRuntimeLock = null;
      process.exit(0);
    })();
    return shutdownPromise;
  };
  const managerControl = startManagerControl({
    onShutdown: reason => shutdown(reason),
    onCommand: command => handleCentralAction(client, command)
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
          .catch(error => console.error('[Coin Bot Bridge] Falha ao reconciliar resultado:', error));
      },
      onDeliveryUpdate: event => {
        void measureSlowTask('evento de entrega recebido do plugin/Minecraft', () => handleBridgeDeliveryUpdate(client, event), 500)
          .catch(error => console.error('[Coin Bot Bridge] Falha ao atualizar ticket:', error));
      },
      onKits: async kits => {
        const result = await catalogSync.receive(kits);
        if (result.invalid) {
          console.error('[Coin Bot Catálogo] O plugin enviou um formato de kit inválido; o último catálogo válido foi preservado.');
        } else if (result.failed) {
          console.error('[Coin Bot Catálogo] Alguns kits foram recebidos, mas não puderam ser salvos em todos os servidores. A sincronização será repetida.');
          retryPendingCatalogSync();
        } else if (result.deferred) {
          retryPendingCatalogSync();
        } else {
          await confirmCatalogSnapshotInSupabase(result);
        }
        if (Number(result.rejectedCount) > 0) {
          console.warn('[Coin Bot Catálogo] ' + result.rejectedCount + ' kit(s) ignorados por nome incompatível com a integração.');
        }
      }
    });
    if (client.isReady()) {
      void recoverApprovedDeliveries(client).catch(error => {
        console.error('[Coin Bot] Falha ao recuperar entregas aprovadas após reinício:', error.message);
      });
    }
  } catch (error) {
    console.error('[Coin Bot Bridge] Não foi possível iniciar a API de integração:', error.message);
    console.error('[Coin Bot Bridge] O bot do Discord continuará online, mas a entrega automática ficará indisponível.');
  }
}

process.on('unhandledRejection', error => {
  console.error('[Coin Bot] Erro não tratado:', error);
});

main().catch(error => {
  console.error(`\n[Coin Bot] Inicialização interrompida: ${error.message}\n`);
  releaseRuntimeLock?.();
  releaseRuntimeLock = null;
  process.exitCode = 1;
});
