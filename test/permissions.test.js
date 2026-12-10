import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import {
  ticketOwnerId,
  hasAdministratorPermission,
  requiresAdministrator,
  isInteractionAuthorized
} from '../src/permissions.js';

test('tickets ASTHEN mantêm o dono identificado pelo tópico interno', () => {
  const ownerId = '123456789012345678';
  assert.equal(ticketOwnerId({ topic: 'ASTHEN|type:support|owner:' + ownerId }), ownerId);
  assert.equal(ticketOwnerId({ topic: 'ASTHEN|type:shop|owner:' + ownerId + '|kit:ferro' }), ownerId);
  assert.equal(ticketOwnerId({ topic: 'ASTHEN|type:support|owner:invalid' }), null);
  assert.equal(ticketOwnerId({ topic: '' }), null);
});


test('Staff legado e ManageGuild não autorizam operações administrativas', () => {
  const legacyStaffConfig = { staffRoleId: 'legacy-staff-role' };
  const staffInteraction = {
    memberPermissions: new PermissionsBitField([PermissionFlagsBits.ManageGuild]),
    member: { roles: { cache: new Map([['legacy-staff-role', { id: 'legacy-staff-role', name: 'Staff' }]]) } },
    guildConfig: legacyStaffConfig,
    isButton: () => true,
    customId: 'order:approve'
  };
  assert.equal(hasAdministratorPermission(staffInteraction), false);
  assert.equal(requiresAdministrator(staffInteraction), true);
  assert.equal(isInteractionAuthorized(staffInteraction), false);

  const adminInteraction = {
    memberPermissions: new PermissionsBitField([PermissionFlagsBits.Administrator]),
    isButton: () => true,
    customId: 'order:approve'
  };
  assert.equal(hasAdministratorPermission(adminInteraction), true);
  assert.equal(isInteractionAuthorized(adminInteraction), true);
});

test('todas as operações administrativas passam pelo gate Administrator', () => {
  const cases = [
    ...['kit', 'cupom', 'videos', 'backup', 'minecraft'].map(commandName => ({
      isChatInputCommand: () => true, commandName
    })),
    ...['ticket:close', 'ticket:close:234567890123456789', 'order:approve', 'order:approve:234567890123456789',
      'order:reject', 'order:reject:234567890123456789', 'order:release-stock', 'order:release-stock:234567890123456789',
      'delivery:set-platform:legacy', 'delivery:retry:same', 'delivery:retry:new:234567890123456789',
      'delivery:confirm-manual:234567890123456789', 'delivery:confirm-manual:yes:234567890123456789', 'kit:admin-page:edit:0',
      'kit:store-delete:confirm:kit', 'kit:store-delete:cancel:kit',
      'coupon-admin:create', 'coupon-admin:list', 'coupon-admin:delete:ASTHEN10']
      .map(customId => ({ isButton: () => true, customId })),
    ...['kit:edit-select', 'kit:edit-field:kit', 'coupon-admin:manage-select', 'coupon-admin:history-select']
      .map(customId => ({ isStringSelectMenu: () => true, customId })),
    ...['order:release-stock:submit', 'order:release-stock:submit:234567890123456789', 'kit:edit-modal:displayName:kit', 'coupon-admin:create-submit']
      .map(customId => ({ isModalSubmit: () => true, customId }))
  ];
  for (const interaction of cases) {
    assert.equal(requiresAdministrator(interaction), true, String(interaction.commandName || interaction.customId));
    assert.equal(isInteractionAuthorized(interaction), false, 'nega sem Administrator');
    assert.equal(isInteractionAuthorized({
      ...interaction,
      memberPermissions: new PermissionsBitField([PermissionFlagsBits.Administrator])
    }), true, 'permite com Administrator');
  }
});

test('registro, consulta de kits, compras e abertura de tickets continuam acessíveis a membros comuns', () => {
  const cases = [
    { isButton: () => true, customId: 'registration:open' },
    { isButton: () => true, customId: 'shop:catalog' },
    { isButton: () => true, customId: 'shop:buy:kit' },
    { isButton: () => true, customId: 'shop:confirm:revision' },
    { isButton: () => true, customId: 'pix:copy' },
    { isButton: () => true, customId: 'support:open:server' },
    { isStringSelectMenu: () => true, customId: 'support:select' }
  ];
  for (const interaction of cases) {
    assert.equal(requiresAdministrator(interaction), false);
    assert.equal(isInteractionAuthorized(interaction), true);
  }
});


test('membro que clica em Confirmar ou Recusar recebe negativa privada sem executar a ação', async () => {
  const { MessageFlags } = await import('discord.js');
  const { handleInteraction } = await import('../src/interactions.js');

  for (const customId of ['order:approve', 'order:reject']) {
    let response = null;
    let stateChanges = 0;
    const interaction = {
      customId,
      memberPermissions: new PermissionsBitField([]),
      deferred: false,
      replied: false,
      isButton: () => true,
      isChatInputCommand: () => false,
      reply: async payload => { response = payload; },
      deferUpdate: async () => { stateChanges += 1; },
      deferReply: async () => { stateChanges += 1; },
      editReply: async () => { stateChanges += 1; },
      channel: { send: async () => { stateChanges += 1; } },
      message: { edit: async () => { stateChanges += 1; } }
    };

    await handleInteraction(interaction);

    assert.ok(response, customId + ': deve responder ao clique');
    assert.match(response.content, /Administrator/);
    assert.equal(response.flags, MessageFlags.Ephemeral);
    assert.equal(stateChanges, 0, customId + ': nenhuma alteração pode ocorrer');
  }
});
