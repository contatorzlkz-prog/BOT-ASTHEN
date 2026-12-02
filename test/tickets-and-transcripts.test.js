import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ChannelType, PermissionsBitField } from 'discord.js';
import {
  createPrivateTicket,
  reconcileGuildTicketPermissions,
  archiveAndDeleteTicket
} from '../src/tickets.js';
import { closeTicket } from '../src/interactions.js';
import {
  getTicket,
  saveTicket,
  updateGuildConfig
} from '../src/store.js';

function id() {
  return randomUUID().replace(/-/g, '').slice(0, 18);
}

function collectionFrom(values) {
  const result = new Map(values.map(value => [value.id, value]));
  result.find = predicate => [...result.values()].find(predicate);
  return result;
}

function makeMessage(idValue, timestamp) {
  return {
    id: String(idValue),
    createdTimestamp: timestamp,
    author: { id: '100000000000000901', username: 'Player', tag: 'Player#0001' },
    content: 'Mensagem de teste ' + idValue,
    attachments: new Map(),
    embeds: [],
    reference: null
  };
}

test('ticket de suporte pode ser aberto sem registro Minecraft e só permite owner + bot', async () => {
  const guildId = '200000000000000901';
  const ownerId = '100000000000000902';
  const supportPanel = { id: 'support-panel', type: ChannelType.GuildText, parentId: null };
  let createOptions = null;
  const ticketChannel = {
    id: 'support-ticket-1',
    send: async () => ({ id: 'message-1' }),
    permissionOverwrites: { set: async () => {} }
  };
  const guild = {
    id: guildId,
    roles: { everyone: { id: 'everyone' } },
    members: { me: { id: 'bot-id' } },
    channels: {
      cache: new Map([[supportPanel.id, supportPanel]]),
      fetch: async channelId => channelId === supportPanel.id ? supportPanel : null,
      create: async options => {
        createOptions = options;
        return ticketChannel;
      }
    }
  };
  updateGuildConfig(guildId, { supportPanelChannelId: supportPanel.id });
  const user = { id: ownerId, username: 'Player', tag: 'Player#0001' };

  const result = await createPrivateTicket({
    guild,
    user,
    type: 'support',
    minecraftNick: null
  });

  assert.equal(result.alreadyOpen, false);
  assert.equal(result.ticket.minecraftNick, null);
  assert.equal(result.ticket.type, 'support');
  const overwriteIds = createOptions.permissionOverwrites.map(entry => entry.id);
  assert.deepEqual(overwriteIds, ['everyone', ownerId, 'bot-id']);
  assert.equal(overwriteIds.includes('role-staff'), false);
  const ownerOverwrite = createOptions.permissionOverwrites.find(entry => entry.id === ownerId);
  assert.ok(ownerOverwrite.allow.includes(PermissionsBitField.Flags.ViewChannel));
});

test('reconciliação remove acesso legado de cargos não administradores aos tickets existentes', async () => {
  const guildId = '200000000000000903';
  const ownerId = '100000000000000903';
  const channelId = '300000000000000903';
  saveTicket({
    channelId, guildId, userId: ownerId, type: 'support',
    status: 'open', createdAt: new Date().toISOString()
  });

  let applied = null;
  const channel = {
    id: channelId,
    permissionOverwrites: {
      set: async (overwrites, reason) => { applied = { overwrites, reason }; }
    }
  };
  const guild = {
    id: guildId,
    roles: { everyone: { id: 'everyone' } },
    members: { me: { id: 'bot-id' } },
    channels: {
      cache: new Map([[channelId, channel]]),
      fetch: async idValue => idValue === channelId ? channel : null
    }
  };

  const result = await reconcileGuildTicketPermissions(guild);
  assert.deepEqual(result, { checked: 1, updated: 1, failed: 0 });
  assert.deepEqual(applied.overwrites.map(item => item.id), ['everyone', ownerId, 'bot-id']);
  assert.equal(applied.overwrites.some(item => item.id === 'role-staff'), false);
});

test('falha ao excluir ticket não marca o histórico como fechado', async () => {
  const guildId = '200000000000000904';
  const channelId = '300000000000000904';
  saveTicket({
    channelId, guildId, userId: '100000000000000904',
    type: 'support', status: 'open'
  });
  const channel = {
    id: channelId,
    delete: async () => {
      const error = new Error('Missing Permissions');
      error.code = 50013;
      throw error;
    }
  };

  await assert.rejects(
    archiveAndDeleteTicket({ channel, closedById: 'admin', closeDelaySeconds: 0 }),
    /Missing Permissions/
  );
  assert.equal(getTicket(channelId).status, 'open');
});

test('transcrição incompleta mantém o canal e não exclui o ticket', async () => {
  const guildId = '200000000000000905';
  const channelId = '300000000000000905';
  const ownerId = '100000000000000905';
  saveTicket({
    channelId, guildId, userId: ownerId,
    type: 'support', status: 'open',
    createdAt: new Date().toISOString()
  });
  updateGuildConfig(guildId, { logsChannelId: 'logs' });

  let page = 0;
  let deleteCalls = 0;
  let logsSends = 0;
  const ticketChannel = {
    id: channelId,
    messages: {
      fetch: async () => {
        page += 1;
        const values = [];
        const newest = 5000 - ((page - 1) * 100);
        for (let i = 0; i < 100; i += 1) {
          const messageId = newest - i;
          values.push(makeMessage(messageId, messageId * 1000));
        }
        return collectionFrom(values);
      }
    },
    send: async () => ({ id: 'ticket-message' }),
    delete: async () => { deleteCalls += 1; }
  };
  const logsChannel = {
    id: 'logs',
    isTextBased: () => true,
    send: async () => {
      logsSends += 1;
      return { id: 'transcript-message' };
    }
  };
  const channels = new Map([['logs', logsChannel], [channelId, ticketChannel]]);
  const guild = {
    id: guildId,
    channels: {
      cache: channels,
      fetch: async channelIdValue => channels.get(channelIdValue) || null
    }
  };
  const replies = [];
  const interaction = {
    guild,
    guildId,
    channelId,
    channel: ticketChannel,
    user: {
      id: '100000000000000906',
      tag: 'Admin#0001',
      toString: () => '<@100000000000000906>'
    },
    memberPermissions: {
      has: flag => flag === PermissionsBitField.Flags.Administrator
    },
    deferred: false,
    replied: false,
    deferReply: async () => { interaction.deferred = true; },
    editReply: async content => { replies.push(content); }
  };

  await closeTicket(interaction);

  assert.equal(page, 50);
  assert.equal(logsSends, 1, 'o arquivo parcial ainda deve ser preservado em #logs');
  assert.equal(deleteCalls, 0, 'canal não pode ser excluído com transcrição parcial');
  assert.equal(getTicket(channelId).status, 'open');
  assert.equal(getTicket(channelId).transcriptIncomplete, true);
  assert.ok(replies.some(reply => /incompleta/.test(reply)));
});


test('ticket cujo canal sumiu externamente preserva marca de transcrição indisponível', async () => {
  const guildId = '200000000000000906';
  const ownerId = '100000000000000907';
  const supportPanel = { id: 'support-panel-missing', type: ChannelType.GuildText, parentId: null };
  const oldChannelId = '300000000000000906';
  saveTicket({
    channelId: oldChannelId,
    guildId,
    userId: ownerId,
    type: 'support',
    status: 'open',
    createdAt: new Date().toISOString()
  });
  updateGuildConfig(guildId, { supportPanelChannelId: supportPanel.id });
  const newChannel = { id: 'new-ticket-channel', send: async () => ({ id: 'new-message' }) };
  const guild = {
    id: guildId,
    roles: { everyone: { id: 'everyone' } },
    members: { me: { id: 'bot-id' } },
    channels: {
      cache: new Map([[supportPanel.id, supportPanel]]),
      fetch: async channelIdValue => channelIdValue === supportPanel.id ? supportPanel : null,
      create: async () => newChannel
    }
  };

  const result = await createPrivateTicket({
    guild,
    user: { id: ownerId, username: 'Player', tag: 'Player#0001' },
    type: 'support',
    minecraftNick: null
  });

  assert.equal(result.alreadyOpen, false);
  assert.equal(getTicket(oldChannelId).status, 'closed');
  assert.equal(getTicket(oldChannelId).transcriptUnavailable, true);
  assert.equal(getTicket(oldChannelId).transcriptUnavailableReason, 'CHANNEL_DELETED_EXTERNALLY');
  assert.ok(getTicket(oldChannelId).history.some(item => item.type === 'ticket_channel_missing'));
});


test('reconciliação também restringe ticket marcado fechado cujo canal ainda existe', async () => {
  const guildId = '200000000000000908';
  const ownerId = '100000000000000908';
  const channelId = '300000000000000908';
  saveTicket({
    channelId, guildId, userId: ownerId,
    type: 'support', status: 'closed'
  });

  let applied = null;
  const channel = {
    id: channelId,
    permissionOverwrites: {
      set: async overwrites => { applied = overwrites; }
    }
  };
  const channels = new Map([[channelId, channel]]);
  const guild = {
    id: guildId,
    roles: { everyone: { id: 'everyone' } },
    members: { me: { id: 'bot-id' } },
    channels: {
      cache: channels,
      fetch: async idValue => channels.get(idValue) || null
    }
  };

  const result = await reconcileGuildTicketPermissions(guild);
  assert.deepEqual(result, { checked: 1, updated: 1, failed: 0 });
  assert.deepEqual(applied.map(item => item.id), ['everyone', ownerId, 'bot-id']);
});

test('busca marcadores de auditoria além das últimas 100 mensagens', async () => {
  const { findMessageByEmbedFooter } = await import('../src/order-messages.js');
  const marker = 'ASTHEN-TICKET:old|ACTION:approved';
  let pages = 0;
  const channel = {
    messages: {
      fetch: async ({ before } = {}) => {
        pages += 1;
        const start = before ? Number(before) - 1 : 400;
        const values = [];
        for (let i = 0; i < 100; i += 1) {
          const idValue = start - i;
          values.push({
            id: String(idValue),
            embeds: idValue === 1 ? [{ footer: { text: marker } }] : []
          });
        }
        return collectionFrom(values);
      }
    }
  };

  const found = await findMessageByEmbedFooter(channel, marker);
  assert.equal(found.id, '1');
  assert.equal(pages, 4);
});
