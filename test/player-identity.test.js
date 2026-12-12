import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findPlayerRegistrationByNick,
  getPlayerRegistration,
  loadStore,
  savePlayerRegistration
} from '../src/store.js';
import {
  saveMinecraftIdentityForMember,
  validateMinecraftIdentityForMember,
  validateMinecraftNick,
  reconcileMinecraftIdentity,
  formatMinecraftNickname
} from '../src/player-identity.js';

loadStore();

function makeMember(id, guildId, options = {}) {
  const member = {
    id,
    nickname: options.nickname || 'DiscordName',
    displayName: options.nickname || 'DiscordName',
    guild: {
      id: guildId,
      ownerId: '100000000000000099',
      channels: { cache: new Map() },
      members: {
        me: {
          permissions: { has: () => options.canManageNicknames !== false },
          roles: { highest: { comparePositionTo: () => 1 } }
        }
      }
    },
    roles: { highest: { id: 'player-role' } },
    setNickname: async nick => {
      member.nickname = nick;
      member.displayName = nick;
      member.nicknameCalls.push(nick);
    },
    nicknameCalls: []
  };
  return member;
}

test('mensagem de #registro deixa claro que nick é opcional para entrar e jogar', async () => {
  const { makeMinecraftNickInfoPanel } = await import('../src/ui.js');
  const panel = makeMinecraftNickInfoPanel();
  const description = panel.embeds[0].toJSON().description;

  assert.match(description, /opcional para entrar e jogar/i);
  assert.match(description, /primeiro pedido de pagamento/i);
  assert.match(description, /apelido no Discord/i);
  assert.deepEqual(panel.components, []);
});

test('nick Minecraft aceita caracteres Bedrock simples e rejeita formato inválido', () => {
  assert.equal(validateMinecraftNick('Ruan_123'), true);
  assert.equal(validateMinecraftNick('Ruan Carlos'), true);
  assert.equal(validateMinecraftNick(' Ruan'), false);
  assert.equal(validateMinecraftNick('Ruan '), false);
  assert.equal(validateMinecraftNick(''), false);
  assert.equal(validateMinecraftNick('x'.repeat(33)), false);
  assert.equal(validateMinecraftNick('Nick/Inválido'), false);
});

test('nick só é salvo quando enviado no pedido e sincroniza o apelido Discord', async () => {
  const member = makeMember('100000000000000201', '200000000000000201');

  const result = await saveMinecraftIdentityForMember(member, 'Player_MC', 'loja', 'bedrock');

  assert.equal(result.previous, null);
  assert.equal(result.record.discord_id, member.id);
  assert.equal(result.record.guild_id, member.guild.id);
  assert.equal(result.record.minecraft_nick, 'Player_MC');
  assert.equal(getPlayerRegistration(member.id, member.guild.id).minecraft_nick, 'Player_MC');
  assert.equal(findPlayerRegistrationByNick('player_mc', member.guild.id).discord_id, member.id);
  assert.equal(getPlayerRegistration(member.id, member.guild.id).platform, 'bedrock');
  assert.deepEqual(member.nicknameCalls, ['+Player_MC']);
  assert.equal(member.nickname, '+Player_MC');
  assert.deepEqual(result.sync.errors, []);
});

test('o mesmo jogador pode atualizar seu nick salvo sem criar outro registro', async () => {
  const member = makeMember('100000000000000202', '200000000000000202');

  const first = await saveMinecraftIdentityForMember(member, 'Player_Old', 'loja');
  const second = await saveMinecraftIdentityForMember(member, 'Player_New', 'loja');

  assert.equal(second.previous.minecraft_nick, 'Player_Old');
  assert.equal(second.record.minecraft_nick, 'Player_New');
  assert.equal(second.record.created_at, first.record.created_at);
  assert.equal(getPlayerRegistration(member.id, member.guild.id).minecraft_nick, 'Player_New');
  assert.deepEqual(member.nicknameCalls, ['+Player_Old', '+Player_New']);
});

test('o nick de outra conta não pode ser usado no mesmo servidor', () => {
  const guildId = '200000000000000203';
  savePlayerRegistration('100000000000000203', 'Taken_Nick', guildId);
  const member = makeMember('100000000000000204', guildId);

  assert.throws(
    () => validateMinecraftIdentityForMember(member, 'taken_nick'),
    /já está vinculado a outra conta/i
  );
});

test('a falha ao mudar apelido não apaga o nick já salvo', async () => {
  const member = makeMember('100000000000000205', '200000000000000205', {
    canManageNicknames: false
  });

  const result = await saveMinecraftIdentityForMember(member, 'Saved_Nick', 'loja');

  assert.equal(result.record.minecraft_nick, 'Saved_Nick');
  assert.equal(getPlayerRegistration(member.id, member.guild.id).minecraft_nick, 'Saved_Nick');
  assert.match(result.sync.errors[0], /Gerenciar apelidos/i);
  assert.deepEqual(member.nicknameCalls, []);
});

test('Java mantém o apelido sem prefixo e reconcilia com a mesma plataforma salva', async () => {
  const member = makeMember('100000000000000206', '200000000000000206');
  const result = await saveMinecraftIdentityForMember(member, 'JavaPlayer', 'loja', 'java');

  assert.equal(result.record.platform, 'java');
  assert.deepEqual(member.nicknameCalls, ['JavaPlayer']);
  member.nickname = 'OutroNome';
  member.displayName = 'OutroNome';
  await reconcileMinecraftIdentity(member);
  assert.deepEqual(member.nicknameCalls, ['JavaPlayer', 'JavaPlayer']);
});

test('prefixo Bedrock é normalizado e Java permanece sem prefixo', () => {
  assert.equal(formatMinecraftNickname('+Ruan_MC', 'bedrock'), '+Ruan_MC');
  assert.equal(formatMinecraftNickname('++Ruan_MC', 'bedrock'), '+Ruan_MC');
  assert.equal(formatMinecraftNickname('+Ruan_MC', 'java'), 'Ruan_MC');
});
