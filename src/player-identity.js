import { EmbedBuilder, PermissionsBitField } from 'discord.js';
import {
  findPlayerRegistrationByNick,
  getGuildConfig,
  getPlayerRegistration,
  savePlayerRegistration,
  updateGuildConfig
} from './store.js';
import { withRegistrationLocks } from './registration-locks.js';

const FLAGS = PermissionsBitField.Flags;

export function validateMinecraftNick(value) {
  const nick = String(value ?? '');
  return nick === nick.trim() && /^[A-Za-z0-9_. ]{1,32}$/.test(nick);
}

export function validateMinecraftIdentityForMember(member, minecraftNick) {
  if (!member?.guild?.id || !member?.id) {
    throw new Error('Não foi possível identificar sua conta neste servidor.');
  }
  const nick = String(minecraftNick ?? '');
  if (!validateMinecraftNick(nick)) {
    throw new Error('Informe um nick Minecraft válido, sem espaços no começo/fim e com até 32 caracteres.');
  }
  const existing = findPlayerRegistrationByNick(nick, member.guild.id);
  if (existing && existing.discord_id !== member.id) {
    throw new Error('Este nick Minecraft já está vinculado a outra conta neste servidor.');
  }
  return { nick, previous: getPlayerRegistration(member.id, member.guild.id) };
}

export async function syncMinecraftNickname(member, minecraftNick) {
  const nick = String(minecraftNick ?? '');
  if (!validateMinecraftNick(nick)) {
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

  await member.setNickname(nick, 'ASTHEN: apelido sincronizado com o nick Minecraft');
  return true;
}

async function sendIdentityLog(guild, member, nick, source, errors) {
  const config = getGuildConfig(guild.id);
  const channel = config.logsChannelId
    ? guild.channels.cache.get(config.logsChannelId)
      || await guild.channels.fetch(config.logsChannelId).catch(() => null)
    : null;
  const embed = new EmbedBuilder()
    .setColor(errors.length ? 0xd99a32 : 0x2eaa72)
    .setTitle('Nick Minecraft salvo')
    .setDescription(
      '**Jogador:** <@' + member.id + '>\n' +
      '**Minecraft:** ' + nick + '\n' +
      '**Origem:** ' + String(source || 'ticket').slice(0, 80) +
      (errors.length ? '\n\n**Apelido pendente:** ' + errors.join('; ') : '')
    )
    .setTimestamp();

  if (channel?.isTextBased?.() && channel.send) {
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(error => {
      console.warn('[Asthen Nick] Não foi possível publicar no canal de logs:', error.message);
    });
  }
}

export async function saveMinecraftIdentityForMember(member, minecraftNick, source = 'ticket') {
  const persisted = await withRegistrationLocks({
    guildId: member.guild.id,
    userId: member.id,
    minecraftNick
  }, () => {
    const { nick, previous } = validateMinecraftIdentityForMember(member, minecraftNick);
    const record = savePlayerRegistration(member.id, nick, member.guild.id);
    return { nick, previous, record };
  });

  const { nick, previous, record } = persisted;
  const errors = [];
  try {
    await syncMinecraftNickname(member, nick);
  } catch (error) {
    errors.push(error.message || 'Não foi possível atualizar o apelido do Discord.');
  }

  await sendIdentityLog(member.guild, member, nick, source, errors);
  return { record, previous, sync: { errors } };
}

export async function reconcileMinecraftIdentity(member, record = getPlayerRegistration(member.id, member.guild.id)) {
  if (!record?.minecraft_nick || String(record.guild_id || '') !== String(member.guild.id)) {
    return { identified: false, errors: [], unchanged: true };
  }
  const errors = [];
  try {
    await syncMinecraftNickname(member, record.minecraft_nick);
  } catch (error) {
    errors.push(error.message || 'Não foi possível atualizar o apelido do Discord.');
  }
  return { identified: true, errors };
}

export async function reconcileGuildMinecraftIdentities(guild) {
  const members = await guild.members.fetch();
  let identified = 0;
  let pending = 0;
  const pendingDetails = [];

  for (const member of members.values()) {
    try {
      const result = await reconcileMinecraftIdentity(member);
      if (result.identified) identified += 1;
      if (result.errors.length) {
        pending += 1;
        pendingDetails.push(...result.errors.slice(0, 2));
      }
    } catch (error) {
      pending += 1;
      pendingDetails.push(error.message);
    }
  }

  if (pending) {
    console.warn('[Asthen Nick] ' + pending + ' apelido(s) pendente(s)' +
      (pendingDetails.length ? ': ' + pendingDetails.slice(0, 2).join(' · ') : '.'));
  }
  return { identified, pending, total: members.size };
}

export async function reconcileStoredMinecraftNicknames(guild) {
  const members = await guild.members.fetch();
  let checked = 0;
  let updated = 0;
  let pending = 0;

  for (const member of members.values()) {
    const record = getPlayerRegistration(member.id, guild.id);
    if (!record?.minecraft_nick || member.nickname === record.minecraft_nick
        || member.displayName === record.minecraft_nick) continue;
    checked += 1;
    try {
      if (await syncMinecraftNickname(member, record.minecraft_nick)) updated += 1;
    } catch {
      pending += 1;
    }
  }
  return { checked, updated, pending, total: members.size };
}

export async function handleMinecraftNicknameUpdate(oldMember, newMember) {
  if (!oldMember || !newMember || oldMember.nickname === newMember.nickname) return;
  const record = getPlayerRegistration(newMember.id, newMember.guild.id);
  if (!record?.minecraft_nick || newMember.nickname === record.minecraft_nick) return;
  await syncMinecraftNickname(newMember, record.minecraft_nick);
}

export async function removeLegacyRegistrationPanel(guild) {
  if (!guild?.id || !guild.channels) return 0;
  const config = getGuildConfig(guild.id);
  let channel = config.registrationChannelId
    ? guild.channels.cache.get(config.registrationChannelId)
      || await guild.channels.fetch(config.registrationChannelId).catch(() => null)
    : null;

  if (!channel) {
    channel = guild.channels.cache.find(item =>
      String(item.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]/g, '') === 'registro'
    ) || null;
  }
  let removed = 0;
  if (channel?.isTextBased?.() && channel.messages?.fetch) {
    const messages = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    for (const message of messages?.values?.() || []) {
      if (message.author?.id !== guild.client.user?.id) continue;
      const isLegacyPanel = message.components?.some(row => row.components?.some(component => {
        const id = component.customId || component.data?.custom_id || '';
        return id === 'registration:open' || id === 'registration:skip';
      }));
      if (!isLegacyPanel) continue;
      await message.delete().then(() => { removed += 1; }).catch(error => {
        console.warn('[Asthen Nick] Não foi possível remover o painel antigo:', error.message);
      });
    }
  }

  if (config.registrationPanelMessageId || config.registrationPanelVersion) {
    updateGuildConfig(guild.id, {
      registrationPanelMessageId: null,
      registrationPanelVersion: null
    });
  }
  return removed;
}
