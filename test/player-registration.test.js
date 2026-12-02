import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStore, getPlayerRegistration, findPlayerRegistrationByNick, savePlayerRegistration, clearPlayerRegistrationsForGuild } from '../src/store.js';
import { applyRegisteredIdentity, memberCanBypassRegistration, reconcileGuildMembers, syncMinecraftNickname, validateMinecraftNick } from '../src/registration.js';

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

test('reset limpa os cadastros do servidor e entradas antigas sem guild_id, preservando outros servidores', () => {
  const guildA = '200000000000000011';
  const guildB = '200000000000000012';
  const playerA = '100000000000000011';
  const playerB = '100000000000000012';
  const legacyPlayer = '100000000000000013';

  savePlayerRegistration(playerA, 'Guild_A', guildA);
  savePlayerRegistration(playerB, 'Guild_B', guildB);
  savePlayerRegistration(legacyPlayer, 'Legacy_Player');

  assert.equal(clearPlayerRegistrationsForGuild(guildA, [playerA, legacyPlayer]), 2);
  assert.equal(getPlayerRegistration(playerA), null);
  assert.equal(getPlayerRegistration(legacyPlayer), null);
  assert.equal(getPlayerRegistration(playerB, guildB).minecraft_nick, 'Guild_B');
  assert.equal(findPlayerRegistrationByNick('guild_a'), null);
  assert.equal(findPlayerRegistrationByNick('guild_b', guildB).discord_id, playerB);
});

test('somente gerência e Administrator bypassam o registro; Staff e cargos de plataforma não', () => {
  const guild = { id: '200000000000000099' };
  const makeMember = roleName => ({
    guild,
    permissions: { has: () => false },
    roles: {
      cache: new Map(roleName ? [['role-id', { id: 'role-id', name: roleName }]] : [])
    }
  });
  const config = { staffRoleId: 'role-id', registrationBypassRoleIds: ['role-id'] };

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
