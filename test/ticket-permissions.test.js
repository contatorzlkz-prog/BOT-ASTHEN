import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, ChannelType } from 'discord.js';
import {
  getGuildConfig,
  getPendingTicketRoleCleanupId,
  updateGuildConfig,
  saveTicket
} from '../src/store.js';
import { createPrivateTicket, migrateLegacyTicketPermissions, reconcileGuildTicketPermissions } from '../src/tickets.js';

test('ticket novo fica privado para o dono e o bot; não concede acesso a Staff', async () => {
  const guildId = '300000000000000001';
  const ownerId = '300000000000000011';
  const botId = '300000000000000012';
  const panelId = '300000000000000013';
  const legacyRoleId = '300000000000000014';
  updateGuildConfig(guildId, {
    supportPanelChannelId: panelId,
    staffRoleId: legacyRoleId,
    registrationBypassRoleIds: [legacyRoleId]
  });

  let creation;
  const panel = { id: panelId, type: ChannelType.GuildText, parentId: null };
  const ticketChannel = { id: '300000000000000015' };
  const guild = {
    id: guildId,
    roles: { everyone: { id: guildId }, cache: new Map() },
    members: { me: { id: botId } },
    channels: {
      cache: new Map([[panelId, panel]]),
      fetch: async id => id ? panel : undefined,
      create: async payload => { creation = payload; return ticketChannel; }
    }
  };
  const user = { id: ownerId, username: 'cliente', tag: 'cliente#0001' };

  await createPrivateTicket({ guild, user, type: 'support' });

  assert.equal(creation.permissionOverwrites.length, 3);
  const everyone = creation.permissionOverwrites.find(item => item.id === guildId);
  const owner = creation.permissionOverwrites.find(item => item.id === ownerId);
  const bot = creation.permissionOverwrites.find(item => item.id === botId);
  assert.deepEqual(everyone.deny, [PermissionFlagsBits.ViewChannel]);
  assert.ok(owner.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(owner.allow.includes(PermissionFlagsBits.ReadMessageHistory));
  assert.ok(bot.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(bot.allow.includes(PermissionFlagsBits.ManageChannels));
  assert.equal(creation.permissionOverwrites.some(item => item.id === legacyRoleId), false);
  assert.equal(getGuildConfig(guildId).staffRoleId, undefined);
});

test('migração remove somente o overwrite de cargo Staff em tickets ASTHEN e preserva dono, bot e canais comuns', async () => {
  const guildId = '300000000000000101';
  const ownerId = '300000000000000111';
  const botId = '300000000000000112';
  const legacyRoleId = '300000000000000113';
  const otherRoleId = '300000000000000114';
  updateGuildConfig(guildId, {
    staffRoleId: legacyRoleId,
    registrationBypassRoleIds: [legacyRoleId, otherRoleId]
  });

  const makeChannel = (id, topic, overwrites) => {
    const cache = new Map(overwrites.map(item => [item.id, item]));
    const removed = [];
    return {
      id,
      name: id,
      topic,
      permissionOverwrites: {
        cache,
        delete: async (targetId, reason) => {
          removed.push({ targetId, reason });
          cache.delete(targetId);
        }
      },
      removed
    };
  };

  const ticket = makeChannel('300000000000000121',
    'ASTHEN|type:support|owner:' + ownerId,
    [
      { id: legacyRoleId, type: 0, allow: ['ViewChannel'] },
      { id: ownerId, type: 1, allow: ['ViewChannel'] },
      { id: botId, type: 1, allow: ['ViewChannel'] },
      { id: otherRoleId, type: 0, allow: ['SendMessages'] }
    ]);
  const normalChannel = makeChannel('300000000000000122', 'Canal público', [
    { id: legacyRoleId, type: 0, allow: ['ViewChannel'] }
  ]);
  const guild = {
    id: guildId,
    channels: {
      cache: new Map([[ticket.id, ticket], [normalChannel.id, normalChannel]]),
      fetch: async () => guild.channels.cache
    }
  };

  assert.equal(getPendingTicketRoleCleanupId(guildId), legacyRoleId);
  const result = await migrateLegacyTicketPermissions(guild);

  assert.equal(result.pending, false);
  assert.equal(result.scanned, 1);
  assert.equal(result.removed, 1);
  assert.deepEqual(ticket.removed.map(item => item.targetId), [legacyRoleId]);
  assert.equal(ticket.permissionOverwrites.cache.has(legacyRoleId), false);
  assert.equal(ticket.permissionOverwrites.cache.has(ownerId), true);
  assert.equal(ticket.permissionOverwrites.cache.has(botId), true);
  assert.equal(ticket.permissionOverwrites.cache.has(otherRoleId), true);
  assert.equal(normalChannel.permissionOverwrites.cache.has(legacyRoleId), true);
  assert.equal(getPendingTicketRoleCleanupId(guildId), null);
  assert.equal(getGuildConfig(guildId).registrationBypassRoleIds.includes(legacyRoleId), false);
});


test('reconcilia sobrescritas antigas somente em tickets ASTHEN e evita gravação quando já estão corretas', async () => {
  const guildId = '300000000000000201';
  const ownerId = '300000000000000211';
  const botId = '300000000000000212';
  const oldStaffRoleId = '300000000000000213';
  const ticketChannelId = '300000000000000221';
  updateGuildConfig(guildId, { supportPanelChannelId: '300000000000000222' });
  saveTicket({
    channelId: ticketChannelId,
    guildId,
    userId: ownerId,
    type: 'support',
    status: 'closed',
    createdAt: new Date().toISOString()
  });

  const cache = new Map([
    [guildId, { id: guildId, type: 0, allow: { bitfield: 0n }, deny: { bitfield: BigInt(PermissionFlagsBits.ViewChannel) } }],
    [ownerId, { id: ownerId, type: 1, allow: { bitfield: BigInt(PermissionFlagsBits.ViewChannel) }, deny: { bitfield: 0n } }],
    [oldStaffRoleId, { id: oldStaffRoleId, type: 0, allow: { bitfield: BigInt(PermissionFlagsBits.ViewChannel) }, deny: { bitfield: 0n } }]
  ]);
  const permissionOverwrites = {
    cache,
    set: async (entries, reason) => {
      calls.push({ entries, reason });
      cache.clear();
      for (const entry of entries) {
        const mask = flags => (flags || []).reduce((value, flag) => value | BigInt(flag), 0n);
        cache.set(entry.id, {
          id: entry.id,
          type: entry.id === guildId ? 0 : 1,
          allow: { bitfield: mask(entry.allow) },
          deny: { bitfield: mask(entry.deny) }
        });
      }
    }
  };
  const calls = [];
  const ticketChannel = { id: ticketChannelId, permissionOverwrites };
  const ordinaryChannel = {
    id: '300000000000000223',
    permissionOverwrites: { set: async () => { throw new Error('canal comum não deve ser alterado'); } }
  };
  const guild = {
    id: guildId,
    roles: { everyone: { id: guildId } },
    members: { me: { id: botId } },
    channels: {
      cache: new Map([[ticketChannelId, ticketChannel], [ordinaryChannel.id, ordinaryChannel]]),
      fetch: async id => guild.channels.cache.get(id) || null
    }
  };

  const first = await reconcileGuildTicketPermissions(guild);
  assert.deepEqual(first, { checked: 1, updated: 1, failed: 0 });
  assert.equal(calls.length, 1);
  assert.deepEqual(new Set(calls[0].entries.map(entry => entry.id)), new Set([guildId, ownerId, botId]));
  assert.equal(cache.has(oldStaffRoleId), false);
  assert.ok(calls[0].reason.includes('proprietário, bot e administradores'));

  const second = await reconcileGuildTicketPermissions(guild);
  assert.deepEqual(second, { checked: 1, updated: 0, failed: 0 });
  assert.equal(calls.length, 1, 'não deve reescrever permissões que já estão corretas');
});
