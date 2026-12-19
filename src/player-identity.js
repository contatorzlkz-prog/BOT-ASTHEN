import { PermissionsBitField } from 'discord.js';
import {
  findPlayerRegistrationByNick,
  getPlayerRegistration,
  savePlayerRegistration
} from './store.js';
import { withPlayerIdentityLocks } from './player-identity-locks.js';

const FLAGS = PermissionsBitField.Flags;

export function validateMinecraftNick(value) {
  const nick = String(value ?? '');
  return nick === nick.trim() && /^[A-Za-z0-9_. ]{1,32}$/.test(nick);
}

export function validateMinecraftIdentityForMember(member, minecraftNick) {
  if (!member?.guild?.id || !member?.id) {
    throw new Error('Não foi possível identificar sua conta neste servidor.');
  }
  const nick = String(minecraftNick ?? '').trim().replace(/^\++/, '');
  if (!validateMinecraftNick(nick)) {
    throw new Error('Informe um nick Minecraft válido, sem espaços no começo/fim e com até 32 caracteres.');
  }
  const existing = findPlayerRegistrationByNick(nick, member.guild.id);
  if (existing && existing.discord_id !== member.id) {
    throw new Error('Este nick Minecraft já está vinculado a outra conta neste servidor.');
  }
  return { nick, previous: getPlayerRegistration(member.id, member.guild.id) };
}

export function formatMinecraftNickname(minecraftNick, platform = 'bedrock') {
  const nick = String(minecraftNick ?? '').trim().replace(/^\++/, '');
  if (!validateMinecraftNick(nick)) throw new Error('O nick Minecraft salvo não é válido para uso como apelido do Discord.');
  return nick;
}

export async function syncMinecraftNickname(member, minecraftNick, platform = 'bedrock') {
  const nick = formatMinecraftNickname(minecraftNick, platform);
  if (!validateMinecraftNick(String(minecraftNick ?? '').trim().replace(/^\++/, ''))) {
    throw new Error('O nick Minecraft salvo não é válido para uso como apelido do Discord.');
  }
  if (member.nickname === nick || member.displayName === nick) return false;
  if (member.id === member.guild.ownerId) return false;

  let botMember = member.guild.members.me;
  if (!botMember && typeof member.guild.members.fetchMe === 'function') {
    botMember = await member.guild.members.fetchMe().catch(() => null);
  }
  if (!botMember?.permissions?.has?.(FLAGS.ManageNicknames)) {
    throw new Error('O bot precisa da permissão Gerenciar apelidos.');
  }
  if (!botMember.roles?.highest || !member.roles?.highest
      || typeof botMember.roles.highest.comparePositionTo !== 'function'
      || botMember.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
    throw new Error('O cargo mais alto do bot precisa ficar acima dos cargos do jogador para alterar o apelido.');
  }
  if (typeof member.setNickname !== 'function') {
    throw new Error('Não foi possível acessar a alteração de apelido deste membro.');
  }

  await member.setNickname(nick, 'COIN MC: apelido sincronizado com o nick Bedrock');
  return true;
}


export async function saveMinecraftIdentityForMember(member, minecraftNick, source = 'pedido', platform = 'bedrock') {
  const persisted = await withPlayerIdentityLocks({
    guildId: member.guild.id,
    userId: member.id,
    minecraftNick
  }, () => {
    const { nick, previous } = validateMinecraftIdentityForMember(member, minecraftNick);
    const record = savePlayerRegistration(member.id, nick, member.guild.id, platform);
    return { nick, previous, record };
  });

  const { nick, previous, record } = persisted;
  const errors = [];
  try {
    await syncMinecraftNickname(member, nick, platform);
  } catch (error) {
    errors.push(error.message || 'Não foi possível atualizar o apelido do Discord.');
  }

  return { record, previous, sync: { errors } };
}

export async function reconcileMinecraftIdentity(member) {
  if (!member?.guild?.id || !member?.id) return false;
  const record = getPlayerRegistration(member.id, member.guild.id);
  if (!record?.minecraft_nick) return false;
  return syncMinecraftNickname(member, record.minecraft_nick, record.platform || 'bedrock');
}

export async function reconcileStoredMinecraftNicknames(guild) {
  if (!guild?.id || !guild.members?.fetch) return 0;
  const members = await guild.members.fetch();
  let reconciled = 0;
  for (const member of members.values()) {
    const record = getPlayerRegistration(member.id, guild.id);
    if (!record?.minecraft_nick) continue;
    await syncMinecraftNickname(member, record.minecraft_nick, record.platform || 'bedrock');
    reconciled++;
  }
  return reconciled;
}

export async function reconcileGuildMinecraftIdentities(guild) {
  return reconcileStoredMinecraftNicknames(guild);
}

export async function handleMinecraftNicknameUpdate(oldMember, newMember) {
  if (!newMember?.guild?.id || !newMember?.id) return false;
  const record = getPlayerRegistration(newMember.id, newMember.guild.id);
  if (!record?.minecraft_nick) return false;
  const previous = oldMember?.nickname ?? oldMember?.displayName;
  const current = newMember.nickname ?? newMember.displayName;
  if (previous === current && current === formatMinecraftNickname(record.minecraft_nick, record.platform || 'bedrock')) return false;
  return syncMinecraftNickname(newMember, record.minecraft_nick, record.platform || 'bedrock');
}
