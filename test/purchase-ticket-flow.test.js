import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionsBitField } from 'discord.js';
import {
  decideOrder,
  submitStockRelease,
  recoverApprovedDeliveries
} from '../src/interactions.js';
import {
  getTicket,
  saveTicket,
  updateTicket,
  updateGuildConfig
} from '../src/store.js';
import { retryPendingTicketNotifications } from '../src/index.js';

let sequence = 0;
function collectionFrom(map) {
  const result = new Map(map);
  result.find = predicate => [...result.values()].find(predicate);
  return result;
}

function makeTextChannel(id, { failSend = false } = {}) {
  const messages = new Map();
  const channel = {
    id,
    sends: [],
    isTextBased: () => true,
    messages: {
      fetch: async () => collectionFrom(messages)
    },
    send: async payload => {
      if (failSend) throw new Error('Missing Permissions');
      sequence += 1;
      const message = {
        id: 'message-' + sequence,
        embeds: (payload.embeds || []).map(embed => embed.toJSON ? embed.toJSON() : embed),
        components: payload.components || [],
        author: { bot: true },
        createdTimestamp: Date.now(),
        edit: async next => Object.assign(message, next)
      };
      messages.set(message.id, message);
      channel.sends.push(payload);
      return message;
    }
  };
  return channel;
}

function makeTicket(guildId, channelId, overrides = {}) {
  return {
    channelId,
    guildId,
    userId: '100000000000000001',
    type: 'shop',
    kitId: 'kit-ferro',
    kitName: 'Kit_Ferro',
    kitDisplayName: 'Kit Ferro',
    kitPrice: 'R$ 10,00',
    minecraftNick: 'Ruan_MC',
    platform: 'bedrock',
    orderStatus: 'pending',
    status: 'open',
    createdAt: new Date().toISOString(),
    ...overrides
  };
}

function makeInteraction({
  guildId,
  channelId,
  admin = true,
  logsChannel,
  buyersChannel = null,
  staffRole = false,
  fields = {}
}) {
  const channel = makeTextChannel(channelId);
  const channels = new Map([[logsChannel.id, logsChannel], [channelId, channel]]);
  if (buyersChannel) channels.set(buyersChannel.id, buyersChannel);
  const guild = {
    id: guildId,
    name: 'ASTHEN Test',
    channels: {
      cache: channels,
      fetch: async id => channels.get(id) || null
    }
  };
  const messages = [];
  const interaction = {
    guild,
    guildId,
    channel,
    channelId,
    user: {
      id: '100000000000000091',
      username: 'TestUser',
      tag: 'TestUser#0001',
      toString: () => '<@100000000000000091>'
    },
    member: {
      roles: { cache: new Map(staffRole ? [['role-staff', { id: 'role-staff' }]] : []) }
    },
    memberPermissions: {
      has: flag => admin && flag === PermissionsBitField.Flags.Administrator
    },
    message: {
      edit: async payload => { messages.push({ type: 'message-edit', payload }); }
    },
    fields: {
      getTextInputValue: key => fields[key] || ''
    },
    deferred: false,
    replied: false,
    deferUpdate: async () => { interaction.deferred = true; },
    deferReply: async () => { interaction.deferred = true; },
    reply: async payload => { interaction.replied = true; messages.push({ type: 'reply', payload }); },
    followUp: async payload => { messages.push({ type: 'followUp', payload }); },
    editReply: async payload => { messages.push({ type: 'editReply', payload }); },
    replies: messages
  };
  return interaction;
}

async function withSupabase(run) {
  const keys = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_KEY'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  process.env.SUPABASE_URL = 'https://asthen-purchase-test.supabase.co';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_purchase_test_key';
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_KEY;
  try {
    await run({
      setFetch: handler => { globalThis.fetch = handler; }
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

test('somente administradores aprovam ou rejeitam; cargo Staff não concede permissão', async () => {
  const guildId = '200000000000000201';
  const channelId = '300000000000000201';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { staffRoleId: 'role-staff', logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({
    guildId, channelId, admin: false, staffRole: true, logsChannel: logs
  });

  await decideOrder(interaction, 'approved');

  assert.equal(getTicket(channelId).orderStatus, 'pending');
  assert.equal(getTicket(channelId).stockReservationId, undefined);
  assert.equal(logs.sends.length, 0);
  assert.ok(interaction.replies.some(item =>
    item.type === 'reply' && /Somente administradores/.test(item.payload.content)
  ));
});

test('aprovação reserva estoque, grava auditoria e continua mesmo sem #compradores', async () => {
  const guildId = '200000000000000202';
  const channelId = '300000000000000202';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { logsChannelId: 'logs', buyersChannelId: null });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs });
  const requests = [];

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (_url, options = {}) => {
      const body = JSON.parse(options.body || '{}');
      requests.push(body);
      return new Response(JSON.stringify({
        ok: true,
        already_reserved: requests.length > 1,
        week_start: body.p_week_start,
        reserved_count: 1,
        weekly_limit: 10,
        remaining: 9
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    await decideOrder(interaction, 'approved');
    await new Promise(resolve => setTimeout(resolve, 10));
  });

  const saved = getTicket(channelId);
  assert.equal(saved.orderStatus, 'approved');
  assert.equal(saved.stockReservationId, 'ticket-' + channelId);
  assert.equal(saved.orderAuditPending, false);
  assert.match(saved.orderAuditMessageId, /^message-/);
  assert.equal(saved.buyerAnnouncementPending, true);
  assert.equal(saved.deliveryRequestId, 'ticket-' + channelId);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].p_guild_id, guildId);
  assert.equal(requests[0].p_kit_id, 'kit-ferro');
  assert.equal(requests[0].p_request_id, 'ticket-' + channelId);
  assert.equal(logs.sends.length, 1);
});

test('falha no anúncio de #compradores não desfaz aprovação nem impede entrega', async () => {
  const guildId = '200000000000000203';
  const channelId = '300000000000000203';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { logsChannelId: 'logs', buyersChannelId: 'buyers' });
  const logs = makeTextChannel('logs');
  const buyers = makeTextChannel('buyers', { failSend: true });
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs, buyersChannel: buyers });

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (_url, options = {}) => {
      const body = JSON.parse(options.body || '{}');
      return new Response(JSON.stringify({
        ok: true,
        already_reserved: false,
        week_start: body.p_week_start,
        reserved_count: 2,
        weekly_limit: 10,
        remaining: 8
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    await decideOrder(interaction, 'approved');
    await new Promise(resolve => setTimeout(resolve, 10));
  });

  const saved = getTicket(channelId);
  assert.equal(saved.orderStatus, 'approved');
  assert.equal(saved.orderAuditPending, false);
  assert.equal(saved.buyerAnnouncementPending, true);
  assert.ok(saved.deliveryRequestId);
  assert.equal(logs.sends.length, 1);
});

test('falha em #logs mantém a compra pendente e não inicia a entrega', async () => {
  const guildId = '200000000000000204';
  const channelId = '300000000000000204';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs', { failSend: true });
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs });
  let reserveCalls = 0;

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (_url, options = {}) => {
      reserveCalls += 1;
      const body = JSON.parse(options.body || '{}');
      return new Response(JSON.stringify({
        ok: true,
        already_reserved: reserveCalls > 1,
        week_start: body.p_week_start,
        reserved_count: 1,
        weekly_limit: 10,
        remaining: 9
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    await decideOrder(interaction, 'approved');
  });

  let saved = getTicket(channelId);
  assert.equal(saved.orderStatus, 'pending');
  assert.equal(saved.pendingOrderDecision, 'approved');
  assert.equal(saved.orderAuditPending, true);
  assert.equal(saved.stockReservationId, 'ticket-' + channelId);
  assert.equal(saved.deliveryRequestId, undefined);
  assert.equal(reserveCalls, 1);

  logs.send = async payload => {
    sequence += 1;
    const message = {
      id: 'message-' + sequence,
      embeds: (payload.embeds || []).map(embed => embed.toJSON ? embed.toJSON() : embed)
    };
    const collection = logs.messages.fetch;
    const oldFetch = collection;
    const map = new Map();
    map.set(message.id, message);
    logs.messages.fetch = async () => collectionFrom(map);
    return message;
  };

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (_url, options = {}) => {
      reserveCalls += 1;
      const body = JSON.parse(options.body || '{}');
      return new Response(JSON.stringify({
        ok: true,
        already_reserved: true,
        week_start: body.p_week_start,
        reserved_count: 1,
        weekly_limit: 10,
        remaining: 9
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    await decideOrder(interaction, 'approved');
    await new Promise(resolve => setTimeout(resolve, 10));
  });

  saved = getTicket(channelId);
  assert.equal(reserveCalls, 2);
  assert.equal(saved.orderStatus, 'approved');
  assert.equal(saved.orderAuditPending, false);
  assert.ok(saved.deliveryRequestId);
});

test('rejeição grava auditoria sem reservar estoque', async () => {
  const guildId = '200000000000000205';
  const channelId = '300000000000000205';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs });
  let fetchCalls = 0;

  await withSupabase(async ({ setFetch }) => {
    setFetch(async () => {
      fetchCalls += 1;
      throw new Error('Não deveria consultar o estoque para rejeitar');
    });
    await decideOrder(interaction, 'rejected');
  });

  assert.equal(getTicket(channelId).orderStatus, 'rejected');
  assert.equal(getTicket(channelId).orderAuditPending, false);
  assert.equal(fetchCalls, 0);
  assert.equal(logs.sends.length, 1);
});

test('rejeição de aprovação interrompida libera a reserva antes de concluir a auditoria', async () => {
  const guildId = '200000000000000211';
  const channelId = '300000000000000211';
  const reservationId = 'ticket-' + channelId;
  saveTicket(makeTicket(guildId, channelId, {
    pendingOrderDecision: 'approved',
    pendingOrderDecisionBy: '100000000000000211',
    pendingOrderDecisionAt: new Date().toISOString(),
    orderAuditPending: true,
    stockReservationId: reservationId,
    stockWeekStart: '2026-11-29',
    stockReservedCount: 1,
    stockRemaining: 9
  }));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs });
  const calls = [];

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (url, options = {}) => {
      calls.push({ url: String(url), body: JSON.parse(options.body || '{}') });
      assert.match(String(url), /release_asthen_weekly_kit_stock$/);
      return new Response(JSON.stringify({
        ok: true,
        already_released: false,
        remaining: 10
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    await decideOrder(interaction, 'rejected');
  });

  const saved = getTicket(channelId);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, {
    p_guild_id: guildId,
    p_request_id: reservationId
  });
  assert.equal(saved.orderStatus, 'rejected');
  assert.ok(saved.stockReleasedAt);
  assert.equal(saved.stockReleaseRemaining, 10);
  assert.equal(saved.orderAuditPending, false);
  assert.equal(logs.sends.length, 1);
  assert.ok(saved.history.some(item => item.type === 'stock_released'));
  assert.ok(saved.history.some(item => item.type === 'order_decision'));
});

test('anúncio pendente de #compradores é recuperado uma vez após reinício', async () => {
  const guildId = '200000000000000212';
  const channelId = '300000000000000212';
  const ticket = makeTicket(guildId, channelId, {
    orderStatus: 'approved',
    buyerAnnouncementPending: true,
    buyerAnnouncementSent: false
  });
  saveTicket(ticket);
  updateGuildConfig(guildId, { buyersChannelId: 'buyers' });
  const buyers = makeTextChannel('buyers');
  const guild = {
    id: guildId,
    channels: {
      cache: new Map([['buyers', buyers]]),
      fetch: async requestedId => requestedId === 'buyers' ? buyers : null
    }
  };
  const client = {
    guilds: {
      cache: new Map([[guildId, guild]]),
      fetch: async requestedId => requestedId === guildId ? guild : null
    }
  };

  await retryPendingTicketNotifications(client);
  assert.equal(getTicket(channelId).buyerAnnouncementPending, false);
  assert.equal(getTicket(channelId).buyerAnnouncementSent, true);
  assert.equal(buyers.sends.length, 1);

  await retryPendingTicketNotifications(client);
  assert.equal(buyers.sends.length, 1);
});

test('mochila permanente é aprovada sem reserva semanal', async () => {
  const guildId = '200000000000000206';
  const channelId = '300000000000000206';
  saveTicket(makeTicket(guildId, channelId, {
    kitName: 'Mochila',
    kitDisplayName: 'Mochila Permanente'
  }));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs });
  let fetchCalls = 0;

  await withSupabase(async ({ setFetch }) => {
    setFetch(async () => {
      fetchCalls += 1;
      throw new Error('Mochila não deve usar estoque semanal');
    });
    await decideOrder(interaction, 'approved');
    await new Promise(resolve => setTimeout(resolve, 10));
  });

  assert.equal(getTicket(channelId).orderStatus, 'approved');
  assert.equal(fetchCalls, 0);
  assert.equal(getTicket(channelId).stockReservationId, undefined);
  assert.ok(getTicket(channelId).deliveryRequestId);
});

test('liberação manual de estoque exige administrador, resultado seguro e log administrativo', async () => {
  const guildId = '200000000000000207';
  const channelId = '300000000000000207';
  saveTicket(makeTicket(guildId, channelId, {
    orderStatus: 'approved',
    deliveryStatus: 'PLAYER_OFFLINE',
    stockReservationId: 'ticket-' + channelId
  }));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({
    guildId,
    channelId,
    logsChannel: logs,
    fields: {
      reason: 'Falha final confirmada',
      confirmation: 'ESTORNO CONFIRMADO',
      'game-confirmation': 'NAO ENTREGUE'
    }
  });
  let rpcCalls = 0;

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (url, options = {}) => {
      rpcCalls += 1;
      assert.match(String(url), /release_asthen_weekly_kit_stock$/);
      const body = JSON.parse(options.body || '{}');
      assert.equal(body.p_guild_id, guildId);
      assert.equal(body.p_request_id, 'ticket-' + channelId);
      return new Response(JSON.stringify({
        ok: true,
        already_released: false,
        remaining: 10
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    await submitStockRelease(interaction);
  });

  const saved = getTicket(channelId);
  assert.equal(rpcCalls, 1);
  assert.equal(saved.orderStatus, 'cancelled');
  assert.ok(saved.stockReleasedAt);
  assert.equal(saved.stockReleaseRemaining, 10);
  assert.equal(saved.stockReleaseAuditPending, false);
  assert.equal(saved.stockReleaseAuditSent, true);
  assert.equal(logs.sends.length, 1);
  assert.equal(interaction.replies.some(item =>
    String(item.payload?.content || '').includes('reembolso automático')
  ), false);

  await withSupabase(async ({ setFetch }) => {
    setFetch(async () => {
      rpcCalls += 1;
      throw new Error('Liberação duplicada não deveria ser chamada');
    });
    await submitStockRelease(interaction);
  });
  assert.equal(rpcCalls, 1);
});


test('aprovações concorrentes do mesmo ticket geram somente uma reserva', async () => {
  const guildId = '200000000000000208';
  const channelId = '300000000000000208';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const first = makeInteraction({ guildId, channelId, logsChannel: logs });
  const second = makeInteraction({ guildId, channelId, logsChannel: logs });
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  let releaseFetch;
  const gate = new Promise(resolve => { releaseFetch = resolve; });
  let reserveCalls = 0;

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (_url, options = {}) => {
      reserveCalls += 1;
      signalStarted();
      await gate;
      const body = JSON.parse(options.body || '{}');
      return new Response(JSON.stringify({
        ok: true,
        already_reserved: false,
        week_start: body.p_week_start,
        reserved_count: 1,
        weekly_limit: 10,
        remaining: 9
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const firstAttempt = decideOrder(first, 'approved');
    await started;
    await decideOrder(second, 'approved');
    assert.equal(reserveCalls, 1, 'a segunda interação deve ser bloqueada enquanto a primeira reserva está em andamento');
    releaseFetch();
    await firstAttempt;
    await new Promise(resolve => setTimeout(resolve, 10));
  });

  assert.equal(getTicket(channelId).orderStatus, 'approved');
  assert.equal(reserveCalls, 1);
});

test('recuperação após falha de entrega reutiliza o mesmo request_id sem reservar novamente', async () => {
  const guildId = '200000000000000209';
  const channelId = '300000000000000209';
  saveTicket(makeTicket(guildId, channelId));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const interaction = makeInteraction({ guildId, channelId, logsChannel: logs });
  let reserveCalls = 0;

  await withSupabase(async ({ setFetch }) => {
    setFetch(async (_url, options = {}) => {
      reserveCalls += 1;
      const body = JSON.parse(options.body || '{}');
      return new Response(JSON.stringify({
        ok: true,
        already_reserved: false,
        week_start: body.p_week_start,
        reserved_count: 1,
        weekly_limit: 10,
        remaining: 9
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    await decideOrder(interaction, 'approved');
    await new Promise(resolve => setTimeout(resolve, 15));
    const before = getTicket(channelId);
    assert.equal(before.orderStatus, 'approved');
    assert.equal(before.deliveryStatus, 'WAITING');
    const originalRequestId = before.deliveryRequestId;

    const client = {
      guilds: {
        cache: new Map([[guildId, interaction.guild]]),
        fetch: async requestedGuildId => requestedGuildId === guildId ? interaction.guild : null
      }
    };
    await recoverApprovedDeliveries(client);
    await new Promise(resolve => setTimeout(resolve, 10));

    const after = getTicket(channelId);
    assert.equal(after.orderStatus, 'approved');
    assert.equal(after.deliveryRequestId, originalRequestId);
    assert.equal(after.deliveryStatus, 'WAITING');
    assert.equal(reserveCalls, 1, 'recovery de entrega não pode reservar outra unidade');
  });
});

test('auditoria de aprovação pendente é recuperada no reinício sem duplicar mensagem', async () => {
  const guildId = '200000000000000210';
  const channelId = '300000000000000210';
  const reviewerId = '100000000000000210';
  const reviewedAt = '2026-12-02T12:00:00.000Z';
  saveTicket(makeTicket(guildId, channelId, {
    pendingOrderDecision: 'approved',
    pendingOrderDecisionBy: reviewerId,
    pendingOrderDecisionAt: reviewedAt,
    orderAuditPending: true,
    stockReservationId: 'ticket-' + channelId,
    stockWeekStart: '2026-11-29',
    stockReservedAt: reviewedAt
  }));
  updateGuildConfig(guildId, { logsChannelId: 'logs' });
  const logs = makeTextChannel('logs');
  const guild = {
    id: guildId,
    channels: {
      cache: new Map([['logs', logs]]),
      fetch: async channelIdValue => channelIdValue === 'logs' ? logs : null
    }
  };
  const client = {
    guilds: {
      cache: new Map([[guildId, guild]]),
      fetch: async idValue => idValue === guildId ? guild : null
    }
  };

  await retryPendingTicketNotifications(client);
  const recovered = getTicket(channelId);
  assert.equal(recovered.orderStatus, 'approved');
  assert.equal(recovered.orderAuditPending, false);
  assert.equal(recovered.reviewedBy, reviewerId);
  assert.equal(recovered.reviewedAt, reviewedAt);
  assert.match(recovered.orderAuditMessageId, /^message-/);
  assert.equal(logs.sends.length, 1);

  // Simulate a crash after the log send but before the local state update.
  updateTicket(channelId, {
    orderStatus: 'pending',
    pendingOrderDecision: 'approved',
    pendingOrderDecisionBy: reviewerId,
    pendingOrderDecisionAt: reviewedAt,
    orderAuditPending: true
  });
  await retryPendingTicketNotifications(client);
  assert.equal(getTicket(channelId).orderStatus, 'approved');
  assert.equal(logs.sends.length, 1, 'footer idempotency marker prevents a duplicate #logs message');
});
