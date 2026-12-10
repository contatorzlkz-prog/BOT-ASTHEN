import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStore, getPlayerRegistration, findPlayerRegistrationByNick, savePlayerRegistration, getUnresolvedLegacyPlayerRegistrationCount, hasUnresolvedLegacyPlayerRegistration, updateGuildConfig } from '../src/store.js';
import { DEFAULT_MEMBER_ROLE_ID, REGISTRATION_CHANNEL_ID, applyRegisteredIdentity, ensureRegistrationChannelHiddenForMemberRole, memberCanBypassRegistration, reconcileGuildMembers, syncMinecraftNickname, sweepUnregisteredMembers, validateMinecraftNick } from '../src/registration.js';

loadStore();

test('nick Minecraft mantém compatibilidade com gamertags Bedrock aceitas pelo fluxo legado', () => {
  assert.equal(validateMinecraftNick('Ruan_123'), true);
  assert.equal(validateMinecraftNick('Ruan Carlos'), true);
  assert.equal(validateMinecraftNick(' Ruan'), false);
  assert.equal(validateMinecraftNick('Ruan '), false);
  assert.equal(validateMinecraftNick(''), false);
  assert.equal(validateMinecraftNick('x'.repeat(33)), false);
  assert.equal(validateMinecraftNick('Nick/Inválido'), false);
});

test('registro é indexado pelo ID Discord e consultável pelo nick', () => {
  const discordId = '100000000000000001';
  const record = savePlayerRegistration(discordId, 'Ruan_MC', '200000000000000001');
  assert.equal(record.discord_id, discordId);
  assert.equal(record.minecraft_nick, 'Ruan_MC');
  assert.ok(record.created_at);
  assert.ok(record.updated_at);
  assert.equal(getPlayerRegistration(discordId).minecraft_nick, 'Ruan_MC');
  assert.equal(findPlayerRegistrationByNick('ruan_mc').discord_id, discordId);
});

test('nick duplicado é bloqueado no mesmo servidor', () => {
  const guildId = '200000000000000020';
  savePlayerRegistration('100000000000000002', 'Player_One', guildId);
  assert.throws(() => savePlayerRegistration('100000000000000003', 'player_one', guildId), /já está vinculado/i);
});

test('uma conta Discord pode ter registros separados em servidores diferentes', () => {
  const discordId = '100000000000000021';
  const guildA = '200000000000000021';
  const guildB = '200000000000000022';
  savePlayerRegistration(discordId, 'Player_A', guildA);
  savePlayerRegistration(discordId, 'Player_B', guildB);
  assert.equal(getPlayerRegistration(discordId, guildA).minecraft_nick, 'Player_A');
  assert.equal(getPlayerRegistration(discordId, guildB).minecraft_nick, 'Player_B');
  assert.equal(getPlayerRegistration(discordId), null);
  assert.equal(findPlayerRegistrationByNick('player_a', guildB), null);
});

test('alterar nick preserva created_at e atualiza o dado canônico', () => {
  const discordId = '100000000000000004';
  const first = savePlayerRegistration(discordId, 'Old_Name');
  const updated = savePlayerRegistration(discordId, 'New_Name');
  assert.equal(updated.created_at, first.created_at);
  assert.equal(updated.minecraft_nick, 'New_Name');
  assert.ok(Date.parse(updated.updated_at) >= Date.parse(first.updated_at));
});

test('somente gerência e Administrator bypassam o registro; Staff e cargos de plataforma não', () => {
  const guild = { id: '200000000000000099' };
  const makeMember = roleName => {
    const roleId = roleName === 'Staff'
      ? 'legacy-staff-role'
      : 'role-' + String(roleName || 'none').toLowerCase().replace(/[^a-z0-9]/g, '-');
    return {
      guild,
      permissions: { has: () => false },
      roles: {
        cache: new Map(roleName ? [[roleId, { id: roleId, name: roleName }]] : [])
      }
    };
  };
  const config = {
    staffRoleId: 'legacy-staff-role',
    registrationBypassRoleIds: ['legacy-staff-role']
  };

  assert.equal(memberCanBypassRegistration(makeMember('Ger. Host'), config), true);
  assert.equal(memberCanBypassRegistration(makeMember('Staff'), config), false);
  assert.equal(memberCanBypassRegistration(makeMember('PC'), config), false);
  assert.equal(memberCanBypassRegistration(makeMember('Mobile'), config), false);
  assert.equal(memberCanBypassRegistration(makeMember('Console'), config), false);
  assert.equal(memberCanBypassRegistration(makeMember('Ping Eventos'), config), false);
});



test('reconciliação retorna a quantidade de membros registrados sem falhar no encerramento', async () => {
  const guildId = '200000000000000031';
  const registeredId = '100000000000000031';
  savePlayerRegistration(registeredId, 'Registered_Player', guildId);

  const members = new Map();
  const role = { id: DEFAULT_MEMBER_ROLE_ID, name: 'Membro', managed: false };
  updateGuildConfig(guildId, { memberRoleId: DEFAULT_MEMBER_ROLE_ID });
  const registrationOverwriteCache = new Map([[role.id, {
    deny: { has: () => true }
  }]]);
  const registrationChannel = {
    id: REGISTRATION_CHANNEL_ID,
    guildId,
    isTextBased: () => true,
    permissionOverwrites: {
      cache: registrationOverwriteCache,
      edit: async (roleId, permissions) => {
        registrationOverwriteCache.set(String(roleId), {
          deny: { has: () => permissions.ViewChannel === false }
        });
      }
    }
  };
  const guild = {
    id: guildId,
    roles: { cache: new Map([[role.id, role]]) },
    channels: { cache: new Map([[REGISTRATION_CHANNEL_ID, registrationChannel]]) },
    members: { fetch: async () => members }
  };
  const makeMember = id => ({
    id,
    guild,
    nickname: id === registeredId ? 'Registered_Player' : null,
    displayName: id === registeredId ? 'Registered_Player' : 'Unregistered_Player',
    permissions: { has: () => false },
    roles: { cache: id === registeredId ? new Map([[role.id, role]]) : new Map() }
  });
  members.set(registeredId, makeMember(registeredId));
  members.set('100000000000000032', makeMember('100000000000000032'));

  const result = await reconcileGuildMembers(guild);
  assert.deepEqual(result, { registered: 1, pending: 0, total: 2 });
});

test('canal #registro fica oculto para Membro usando apenas o ID configurado', async () => {
  const guildId = '200000000000000098';
  const role = { id: DEFAULT_MEMBER_ROLE_ID, name: 'Membro' };
  const overwriteCache = new Map();
  const edits = [];
  const channel = {
    id: REGISTRATION_CHANNEL_ID,
    guildId,
    isTextBased: () => true,
    permissionOverwrites: {
      cache: overwriteCache,
      edit: async (targetRoleId, permissions, reason) => {
        edits.push({ targetRoleId, permissions, reason });
        overwriteCache.set(String(targetRoleId), {
          deny: { has: () => permissions.ViewChannel === false }
        });
      }
    }
  };
  const guild = {
    id: guildId,
    channels: { cache: new Map([[REGISTRATION_CHANNEL_ID, channel]]) }
  };

  assert.equal(REGISTRATION_CHANNEL_ID, '1575653966853972029');
  assert.equal(await ensureRegistrationChannelHiddenForMemberRole(guild, role), true);
  assert.equal(edits.length, 1);
  assert.deepEqual(edits[0].permissions, { ViewChannel: false });
  assert.match(edits[0].reason, /ocultar #registro/);

  // Chamadas seguintes reconhecem a negação existente e não fazem novas alterações.
  assert.equal(await ensureRegistrationChannelHiddenForMemberRole(guild, role), false);
  assert.equal(edits.length, 1);
});

test('registro ausente não remove cargo Membro nem altera permissões', async () => {
  const calls = [];
  const member = {
    id: '100000000000000099',
    guild: { id: '200000000000000099' },
    roles: {
      cache: new Map([['role-membro', { id: 'role-membro' }]]),
      add: async () => calls.push('add'),
      remove: async () => calls.push('remove')
    }
  };
  const result = await applyRegisteredIdentity(member, null);
  assert.equal(result.registered, false);
  assert.equal(result.unchanged, true);
  assert.deepEqual(calls, []);
});


test('apelido do Discord é sincronizado com o nick Minecraft quando o bot tem permissão e hierarquia', async () => {
  const calls = [];
  const member = {
    id: '100000000000000041',
    nickname: 'Discord_Old',
    displayName: 'Discord_Old',
    guild: {
      ownerId: '100000000000000099',
      members: {
        me: {
          permissions: { has: () => true },
          roles: { highest: { comparePositionTo: () => 1 } }
        }
      }
    },
    roles: { highest: { id: 'role-player' } },
    setNickname: async (nick, reason) => {
      calls.push({ nick, reason });
      member.nickname = nick;
      member.displayName = nick;
    }
  };

  assert.equal(await syncMinecraftNickname(member, 'Player_MC'), true);
  assert.equal(member.nickname, 'Player_MC');
  assert.equal(calls.length, 1);
  assert.match(calls[0].reason, /nick Minecraft registrado/);
});

test('apelido já correto não exige permissão nem gera atualização', async () => {
  const member = {
    id: '100000000000000042',
    nickname: 'Player_MC',
    displayName: 'Player_MC',
    guild: { ownerId: '100000000000000099', members: {} },
    roles: {},
    setNickname: async () => { throw new Error('não deveria alterar'); }
  };
  assert.equal(await syncMinecraftNickname(member, 'Player_MC'), false);
});

test('proprietário do servidor é ignorado sem gerar pendência de apelido', async () => {
  let nicknameCalls = 0;
  const ownerId = '100000000000000099';
  const member = {
    id: ownerId,
    nickname: 'Discord_Owner',
    displayName: 'Discord_Owner',
    guild: { ownerId, members: {} },
    roles: {},
    setNickname: async () => { nicknameCalls += 1; }
  };

  assert.equal(await syncMinecraftNickname(member, 'Minecraft_Owner'), false);
  assert.equal(nicknameCalls, 0);
});

test('sincronização do apelido informa quando falta Gerenciar apelidos', async () => {
  const member = {
    id: '100000000000000043',
    nickname: 'Outro',
    displayName: 'Outro',
    guild: {
      ownerId: '100000000000000099',
      members: { me: { permissions: { has: () => false }, roles: { highest: { comparePositionTo: () => 1 } } } }
    },
    roles: { highest: {} },
    setNickname: async () => {}
  };
  await assert.rejects(syncMinecraftNickname(member, 'Player_MC'), /Gerenciar apelidos/);
});

test('sincronização do apelido respeita a hierarquia de cargos do Discord', async () => {
  const member = {
    id: '100000000000000044',
    nickname: 'Outro',
    displayName: 'Outro',
    guild: {
      ownerId: '100000000000000099',
      members: { me: { permissions: { has: () => true }, roles: { highest: { comparePositionTo: () => 0 } } } }
    },
    roles: { highest: {} },
    setNickname: async () => {}
  };
  await assert.rejects(syncMinecraftNickname(member, 'Player_MC'), /acima dos cargos do jogador/);
});


test('registros sem guild_id são preservados e não bloqueiam o nick em servidores desconhecidos', () => {
  const legacyId = '100000000000000071';
  const guildA = '200000000000000071';
  const guildB = '200000000000000072';
  const legacy = savePlayerRegistration(legacyId, 'Legacy_Nick');
  assert.equal(legacy.guild_id, undefined);
  const countBefore = getUnresolvedLegacyPlayerRegistrationCount();
  assert.ok(countBefore >= 1);
  assert.equal(findPlayerRegistrationByNick('legacy_nick', guildA), null);
  assert.equal(findPlayerRegistrationByNick('legacy_nick', guildB), null);

  const scoped = savePlayerRegistration('100000000000000072', 'Legacy_Nick', guildA);
  assert.equal(scoped.guild_id, guildA);
  assert.equal(findPlayerRegistrationByNick('Legacy_Nick', guildA).discord_id, scoped.discord_id);
  assert.equal(findPlayerRegistrationByNick('Legacy_Nick', guildB), null);
  assert.equal(getUnresolvedLegacyPlayerRegistrationCount(), countBefore);
  assert.equal(getPlayerRegistration(legacyId).minecraft_nick, 'Legacy_Nick');
});

test('registros com guild_id só reservam nick dentro do mesmo servidor', () => {
  const guildA = '200000000000000081';
  const guildB = '200000000000000082';
  savePlayerRegistration('100000000000000081', 'Multi_Server', guildA);
  assert.equal(findPlayerRegistrationByNick('multi_server', guildB), null);
  assert.doesNotThrow(() => savePlayerRegistration('100000000000000082', 'Multi_Server', guildB));
  assert.throws(() => savePlayerRegistration('100000000000000083', 'multi_server', guildA), /já está vinculado/i);
});


test('varredura de não registrados envia DM e remove apenas Membro após confirmação', async () => {
  const guildId = '200000000000000091';
  const memberRoleId = '300000000000000091';
  const registeredId = '100000000000000091';
  const ordinaryId = '100000000000000092';
  const adminId = '100000000000000093';
  const ownerId = '100000000000000094';
  const botId = '100000000000000095';
  const legacyId = '100000000000000096';
  const role = { id: memberRoleId, name: 'Membro', managed: false };

  savePlayerRegistration(registeredId, 'Registered_Player', guildId);
  savePlayerRegistration(legacyId, 'Legacy_Player');
  assert.equal(hasUnresolvedLegacyPlayerRegistration(legacyId), true);

  updateGuildConfig(guildId, {
    memberRoleId,
    registrationChannelId: null
  });

  const sentDMs = [];
  const removedRoles = [];
  const makeMember = (id, { isBot = false, hasRole = true, isAdmin = false } = {}) => {
    const roles = {
      cache: new Map(hasRole ? [[memberRoleId, role]] : []),
      remove: async (targetRole, reason) => {
        removedRoles.push({ id, roleId: targetRole.id, reason });
        roles.cache.delete(targetRole.id);
      }
    };
    return {
      id,
      user: { bot: isBot },
      roles,
      permissions: { has: permission => isAdmin && permission === 'Administrator' },
      send: async payload => sentDMs.push({ id, payload })
    };
  };

  const registered = makeMember(registeredId);
  const ordinary = makeMember(ordinaryId);
  const admin = makeMember(adminId, { isAdmin: true });
  const owner = makeMember(ownerId);
  const bot = makeMember(botId, { isBot: true });
  const legacy = makeMember(legacyId);
  const members = new Map([registered, ordinary, admin, owner, bot, legacy].map(member => [member.id, member]));
  const guild = {
    id: guildId,
    ownerId,
    roles: { cache: new Map([[memberRoleId, role]]), fetch: async () => role },
    members: {
      me: {
        permissions: { has: () => true },
        roles: { highest: { comparePositionTo: () => 1 } }
      },
      fetch: async () => members
    },
    channels: { cache: new Map(), fetch: async () => null }
  };

  const preview = await sweepUnregisteredMembers(guild);
  assert.equal(preview.registered, 1);
  assert.equal(preview.unregistered, 3);
  assert.equal(preview.roleCandidates, 3);
  assert.equal(preview.botsSkipped, 1);
  assert.equal(preview.legacySkipped, 1);
  assert.equal(sentDMs.length, 0);
  assert.equal(removedRoles.length, 0);

  const result = await sweepUnregisteredMembers(guild, { execute: true });
  assert.equal(result.dmsSent, 3);
  assert.equal(result.dmFailures, 0);
  assert.equal(result.rolesRemoved, 3);
  assert.equal(result.roleRemovalFailures, 0);
  assert.deepEqual(new Set(sentDMs.map(item => item.id)), new Set([ordinaryId, adminId, ownerId]));
  assert.deepEqual(new Set(removedRoles.map(item => item.id)), new Set([ordinaryId, adminId, ownerId]));
  assert.equal(registered.roles.cache.has(memberRoleId), true);
  assert.equal(bot.roles.cache.has(memberRoleId), true);
  assert.equal(legacy.roles.cache.has(memberRoleId), true);
});

test('varredura exige cargo Membro abaixo do bot e permissão Gerenciar cargos', async () => {
  const guildId = '200000000000000092';
  const roleId = '300000000000000092';
  const role = { id: roleId, name: 'Membro', managed: false };
  updateGuildConfig(guildId, { memberRoleId: roleId });
  const guild = {
    id: guildId,
    roles: { cache: new Map([[roleId, role]]) },
    members: {
      me: {
        permissions: { has: () => false },
        roles: { highest: { comparePositionTo: () => 1 } }
      },
      fetch: async () => new Map()
    }
  };
  await assert.rejects(sweepUnregisteredMembers(guild), /Gerenciar cargos/);
});
