import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PermissionsBitField } from 'discord.js';
import {
  loadStore,
  getStoreDataDir,
  getPlayerRegistration,
  findPlayerRegistrationByNick,
  savePlayerRegistration,
  clearPlayerRegistrationsForGuild,
  migrateLegacyPlayerRegistrations,
  updateGuildConfig
} from '../src/store.js';
import {
  applyRegisteredIdentity,
  memberCanBypassRegistration,
  reconcileGuildMembers,
  syncMinecraftNickname,
  validateMinecraftNick,
  validateRegistrationForMember,
  registerPlayerForMember,
  handleRegisteredNicknameUpdate
} from '../src/registration.js';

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
  assert.equal(getPlayerRegistration(discordId), null, 'lookup sem guild_id não pode inferir o servidor');
  assert.equal(findPlayerRegistrationByNick('ruan_mc', '200000000000000001').discord_id, discordId);
  assert.equal(findPlayerRegistrationByNick('ruan_mc'), null, 'lookup sem guild_id não pode inferir o servidor');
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


test('consulta Discord sem guild_id não retorna registro de outro servidor', () => {
  const discordId = '100000000000000061';
  const guildA = '200000000000000061';
  const guildB = '200000000000000062';
  savePlayerRegistration(discordId, 'Only_In_A', guildA);

  assert.equal(getPlayerRegistration(discordId), null);
  assert.equal(getPlayerRegistration(discordId, guildB), null);
  assert.equal(getPlayerRegistration(discordId, guildA).minecraft_nick, 'Only_In_A');
});

test('alterar nick preserva created_at e atualiza o dado canônico', () => {
  const discordId = '100000000000000004';
  const first = savePlayerRegistration(discordId, 'Old_Name');
  const updated = savePlayerRegistration(discordId, 'New_Name');
  assert.equal(updated.created_at, first.created_at);
  assert.equal(updated.minecraft_nick, 'New_Name');
  assert.ok(Date.parse(updated.updated_at) >= Date.parse(first.updated_at));
});

test('reset remove somente registros identificados para o servidor e preserva registros antigos ambíguos', () => {
  const guildA = '200000000000000011';
  const guildB = '200000000000000012';
  const playerA = '100000000000000011';
  const playerB = '100000000000000012';
  const legacyPlayer = '100000000000000013';

  savePlayerRegistration(playerA, 'Guild_A', guildA);
  savePlayerRegistration(playerB, 'Guild_B', guildB);
  savePlayerRegistration(legacyPlayer, 'Legacy_Player');

  assert.equal(clearPlayerRegistrationsForGuild(guildA, [playerA, legacyPlayer]), 1);
  assert.equal(getPlayerRegistration(playerA), null);
  assert.equal(getPlayerRegistration(legacyPlayer).minecraft_nick, 'Legacy_Player');
  assert.equal(getPlayerRegistration(legacyPlayer, guildA), null);
  assert.equal(findPlayerRegistrationByNick('legacy_player', guildA), null);
  assert.equal(getPlayerRegistration(playerB, guildB).minecraft_nick, 'Guild_B');
  assert.equal(findPlayerRegistrationByNick('guild_a'), null);
  assert.equal(findPlayerRegistrationByNick('guild_b', guildB).discord_id, playerB);
});

test('somente equipe e gerência autorizadas bypassam o registro; cargos de plataforma não', () => {
  const guild = { id: '200000000000000099' };
  const makeMember = roleName => ({
    guild,
    permissions: { has: () => false },
    roles: {
      cache: new Map(roleName ? [['role-id', { id: 'role-id', name: roleName }]] : [])
    }
  });
  const config = { staffRoleId: null, registrationBypassRoleIds: [] };

  assert.equal(memberCanBypassRegistration(makeMember('Ger. Host'), config), true);
  assert.equal(memberCanBypassRegistration(makeMember('Staff'), config), true);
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
  const guild = {
    id: guildId,
    channels: { cache: new Map() },
    members: { fetch: async () => members }
  };
  const makeMember = id => ({
    id,
    guild,
    nickname: id === registeredId ? 'Registered_Player' : null,
    displayName: id === registeredId ? 'Registered_Player' : 'Unregistered_Player',
    permissions: { has: () => false },
    roles: { cache: new Map() }
  });
  members.set(registeredId, makeMember(registeredId));
  members.set('100000000000000032', makeMember('100000000000000032'));

  const result = await reconcileGuildMembers(guild);
  assert.deepEqual(result, { registered: 1, pending: 0, total: 2 });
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

test('registro antigo sem guild_id não é atribuído nem bloqueia automaticamente nenhum servidor', () => {
  const legacyPlayer = '100000000000000071';
  const otherPlayer = '100000000000000072';
  const guildA = '200000000000000071';
  const guildB = '200000000000000072';

  savePlayerRegistration(legacyPlayer, 'Legacy_Identity');
  assert.equal(findPlayerRegistrationByNick('legacy_identity', guildA), null);
  assert.equal(findPlayerRegistrationByNick('legacy_identity', guildB), null);

  savePlayerRegistration(otherPlayer, 'Legacy_Identity', guildA);
  savePlayerRegistration('100000000000000073', 'Legacy_Identity', guildB);
  assert.equal(findPlayerRegistrationByNick('legacy_identity', guildA).discord_id, otherPlayer);
  assert.equal(findPlayerRegistrationByNick('legacy_identity', guildB).discord_id, '100000000000000073');
  assert.equal(getPlayerRegistration(legacyPlayer, guildA), null);
});

test('migração antiga exige chave guildId:discordId, cria backup e é idempotente', () => {
  const guildId = '200000000000000081';
  const scopedPlayer = '100000000000000081';
  const unscopedPlayer = '100000000000000082';
  const stateFile = path.join(getStoreDataDir(), 'state.json');
  const snapshot = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  snapshot.players[guildId + ':' + scopedPlayer] = {
    discord_id: scopedPlayer,
    minecraft_nick: 'Scoped_Legacy',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z'
  };
  snapshot.players[unscopedPlayer] = {
    discord_id: unscopedPlayer,
    minecraft_nick: 'Unknown_Server',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z'
  };
  fs.writeFileSync(stateFile, JSON.stringify(snapshot, null, 2));
  loadStore();

  const migration = migrateLegacyPlayerRegistrations();
  assert.equal(migration.migrated, 1);
  assert.ok(migration.unscopedPreserved >= 1);
  assert.ok(fs.existsSync(migration.backupPath));

  const backup = JSON.parse(fs.readFileSync(migration.backupPath, 'utf8'));
  assert.equal(backup.players[guildId + ':' + scopedPlayer].guild_id, undefined);
  assert.equal(getPlayerRegistration(scopedPlayer, guildId).minecraft_nick, 'Scoped_Legacy');
  assert.equal(getPlayerRegistration(unscopedPlayer).minecraft_nick, 'Unknown_Server');
  assert.equal(getPlayerRegistration(unscopedPlayer, guildId), null, 'registro sem servidor não pode ser adotado pelo servidor da chave de teste');

  // A scoped record plus an ambiguous legacy record for the same Discord ID
  // must keep unscoped lookup ambiguous.
  savePlayerRegistration(unscopedPlayer, 'Known_Guild_Record', '200000000000000082');
  assert.equal(getPlayerRegistration(unscopedPlayer), null);

  const repeated = migrateLegacyPlayerRegistrations();
  assert.equal(repeated.migrated, 0);
  assert.equal(repeated.backupPath, null);
});

function makeRegistrationMember({
  guildId,
  discordId,
  canManageRoles = true,
  canManageNicknames = true,
  nickname = 'Discord_Old'
}) {
  const memberRole = { id: 'role-membro-' + guildId, name: 'Membro', managed: false };
  const memberRoleCache = new Map();
  const nicknameCalls = [];
  const botPermissions = {
    has(flag) {
      if (flag === PermissionsBitField.Flags.ManageRoles) return canManageRoles;
      if (flag === PermissionsBitField.Flags.ManageNicknames) return canManageNicknames;
      return true;
    }
  };
  const guild = {
    id: guildId,
    name: 'Test Guild',
    ownerId: '100000000000000099',
    channels: { cache: new Map() },
    roles: { cache: new Map([[memberRole.id, memberRole]]) },
    members: {
      me: {
        permissions: botPermissions,
        roles: { highest: { comparePositionTo: () => 1 } }
      }
    }
  };
  const member = {
    id: discordId,
    guild,
    nickname,
    displayName: nickname,
    permissions: { has: () => false },
    roles: {
      cache: memberRoleCache,
      highest: { id: 'player-role', comparePositionTo: () => -1 },
      add: async role => memberRoleCache.set(role.id, role),
      remove: async role => memberRoleCache.delete(role.id)
    },
    setNickname: async next => {
      nicknameCalls.push(next);
      member.nickname = next;
      member.displayName = next;
    }
  };
  return { member, memberRole, nicknameCalls };
}

test('confirmações concorrentes para o mesmo Discord não sobrescrevem uma à outra', async () => {
  const guildId = '200000000000000091';
  const discordId = '100000000000000091';
  const { member, memberRole } = makeRegistrationMember({ guildId, discordId });
  updateGuildConfig(guildId, { memberRoleId: memberRole.id });

  const prepared = validateRegistrationForMember(member, 'First_Nick');
  const results = await Promise.allSettled([
    registerPlayerForMember(member, 'First_Nick', 'test-concurrency', prepared.previous),
    registerPlayerForMember(member, 'Second_Nick', 'test-concurrency', prepared.previous)
  ]);

  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(results.filter(item => item.status === 'rejected').length, 1);
  assert.match(results.find(item => item.status === 'rejected').reason.message, /confirmação estava aberta|alterado enquanto/i);
  const saved = getPlayerRegistration(discordId, guildId);
  assert.ok(['First_Nick', 'Second_Nick'].includes(saved.minecraft_nick));
});

test('falha de permissão para apelido preserva o registro e não chama repetidamente a API', async () => {
  const guildId = '200000000000000092';
  const discordId = '100000000000000092';
  const { member, memberRole, nicknameCalls } = makeRegistrationMember({
    guildId,
    discordId,
    canManageNicknames: false
  });
  updateGuildConfig(guildId, { memberRoleId: memberRole.id });

  const result = await registerPlayerForMember(member, 'Saved_Nick', 'test-permission');
  assert.equal(result.record.minecraft_nick, 'Saved_Nick');
  assert.ok(result.sync.errors.some(item => /Gerenciar apelidos/.test(item)));
  assert.equal(getPlayerRegistration(discordId, guildId).minecraft_nick, 'Saved_Nick');
  assert.deepEqual(nicknameCalls, []);
});

test('mudança de cargo dispara nova tentativa de nickname quando a hierarquia muda', async () => {
  const guildId = '200000000000000093';
  const discordId = '100000000000000093';
  savePlayerRegistration(discordId, 'Retry_Nick', guildId);
  const { member, nicknameCalls } = makeRegistrationMember({ guildId, discordId });

  const oldMember = {
    ...member,
    nickname: 'Discord_Old',
    displayName: 'Discord_Old',
    roles: { ...member.roles, cache: new Map() }
  };
  const newMember = {
    ...member,
    nickname: 'Discord_Old',
    displayName: 'Discord_Old',
    roles: { ...member.roles, cache: new Map([['cosmetic-role', { id: 'cosmetic-role' }]]) }
  };

  await handleRegisteredNicknameUpdate(oldMember, newMember);
  assert.deepEqual(nicknameCalls, ['Retry_Nick']);
});

test('falha de permissão para atribuir Membro preserva o vínculo Minecraft', async () => {
  const guildId = '200000000000000094';
  const discordId = '100000000000000094';
  const { member, memberRole } = makeRegistrationMember({
    guildId,
    discordId,
    canManageRoles: false
  });
  updateGuildConfig(guildId, { memberRoleId: memberRole.id });

  const result = await registerPlayerForMember(member, 'Role_Pending', 'test-role-permission');
  assert.equal(result.record.minecraft_nick, 'Role_Pending');
  assert.ok(result.sync.errors.some(item => /Gerenciar cargos/.test(item)));
  assert.equal(getPlayerRegistration(discordId, guildId).minecraft_nick, 'Role_Pending');
});

test('falha inesperada do Discord para mudar nickname gera uma única tentativa e preserva o registro', async () => {
  const guildId = '200000000000000095';
  const discordId = '100000000000000095';
  const { member, memberRole } = makeRegistrationMember({ guildId, discordId });
  let attempts = 0;
  member.setNickname = async () => {
    attempts += 1;
    const error = new Error('Missing Permissions');
    error.code = 50013;
    throw error;
  };
  updateGuildConfig(guildId, { memberRoleId: memberRole.id });

  const result = await registerPlayerForMember(member, 'Discord_API_Failure', 'test-api-failure');
  assert.equal(attempts, 1);
  assert.equal(result.record.minecraft_nick, 'Discord_API_Failure');
  assert.equal(getPlayerRegistration(discordId, guildId).minecraft_nick, 'Discord_API_Failure');
  assert.ok(result.sync.errors.some(item => /Missing Permissions/.test(item)));
});
