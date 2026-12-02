import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import {
  classifyPermissionChannel,
  classifyPermissionRole,
  normalizePermissionName,
  ticketOwnerId,
  hasAdministratorPermission,
  requiresAdministrator,
  isInteractionAuthorized
} from '../src/permissions.js';

test('nomes dos cargos são normalizados sem depender de emoji ou pontuação', () => {
  assert.equal(normalizePermissionName('Ger. Host'), 'gerhost');
  assert.equal(normalizePermissionName('Ping Atualizações'), 'pingatualizacoes');
  assert.equal(normalizePermissionName('📝・registro'), 'registro');
});

test('PC, Mobile e Console são tratados como cargos cosméticos do Onboarding', () => {
  assert.equal(classifyPermissionRole('PC'), 'platform');
  assert.equal(classifyPermissionRole('Mobile'), 'platform');
  assert.equal(classifyPermissionRole('Console'), 'platform');
});

test('cargos gerenciais são reconhecidos, mas Staff não recebe classificação privilegiada', () => {
  assert.equal(classifyPermissionRole('Proprietario'), 'manager');
  assert.equal(classifyPermissionRole('Ger. Host'), 'manager');
  assert.equal(classifyPermissionRole('Ger. Discord'), 'manager');
  assert.equal(classifyPermissionRole('Ger. Server'), 'manager');
  assert.equal(classifyPermissionRole('Staff'), 'other');
});

test('Booster, bots de serviço, ping e cargos desconhecidos não recebem acesso por padrão', () => {
  assert.equal(classifyPermissionRole('Booster'), 'booster');
  assert.equal(classifyPermissionRole('Bot'), 'service');
  assert.equal(classifyPermissionRole('Asthinho'), 'service');
  assert.equal(classifyPermissionRole('Loritta'), 'service');
  assert.equal(classifyPermissionRole('DISBOARD.org'), 'service');
  assert.equal(classifyPermissionRole('Ping Eventos'), 'ping');
  assert.equal(classifyPermissionRole('Cargo VIP'), 'other');
});

test('canais são classificados por propósito sem depender dos cargos cosméticos', () => {
  assert.equal(classifyPermissionChannel({ name: '📝・registro' }), 'registration');
  assert.equal(classifyPermissionChannel({ name: 'logs' }), 'logs');
  assert.equal(classifyPermissionChannel({ name: 'comandos-adm' }), 'admin-command');
  assert.equal(classifyPermissionChannel({ name: 'chat-staff' }), 'member');
  assert.equal(classifyPermissionChannel({ name: 'punições' }), 'member');
  assert.equal(classifyPermissionChannel({ name: 'comandos', parentName: 'Administração' }), 'admin');
  assert.equal(classifyPermissionChannel({ name: 'chat-geral' }), 'member');
  assert.equal(classifyPermissionChannel({ name: '📱・vídeos-novos' }), 'video-feed');
});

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
    ...['kit', 'videos', 'backup', 'minecraft'].map(commandName => ({
      isChatInputCommand: () => true, commandName
    })),
    ...['ticket:close', 'order:approve', 'order:reject', 'order:release-stock',
      'delivery:set-platform:legacy', 'delivery:retry:same', 'kit:admin-page:edit:0',
      'kit:store-delete:confirm:kit', 'kit:store-delete:cancel:kit']
      .map(customId => ({ isButton: () => true, customId })),
    ...['kit:edit-select', 'kit:edit-field:kit']
      .map(customId => ({ isStringSelectMenu: () => true, customId })),
    ...['order:release-stock:submit', 'kit:edit-modal:displayName:kit']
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
    { isButton: () => true, customId: 'support:open:server' },
    { isStringSelectMenu: () => true, customId: 'support:select' }
  ];
  for (const interaction of cases) {
    assert.equal(requiresAdministrator(interaction), false);
    assert.equal(isInteractionAuthorized(interaction), true);
  }
});
