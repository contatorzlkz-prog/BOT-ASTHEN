import { EmbedBuilder, PermissionsBitField } from 'discord.js';
import {
  findPlayerRegistrationByNick,
  getGuildConfig,
  getPlayerRegistration,
  savePlayerRegistration,
  updateGuildConfig
} from './store.js';
import { makeMinecraftNickInfoPanel } from './ui.js';
import { withPlayerIdentityLocks } from './player-identity-locks.js';

const FLAGS = PermissionsBitField.Flags;
const REGISTRATION_CHANNEL_ID = '1575653966853972029';
const INFO_PANEL_VERSION = 'minecraft-nick-info-v1';

// O Floodgate do servidor marca nicks Bedrock com um prefixo (configurado em
// floodgate-prefix no config.yml do Floodgate; este servidor usa "+"). Guardamos o nick
// sempre "limpo" (sem prefixo) e só aplicamos o prefixo na hora da entrega, conforme a
// plataforma escolhida — assim um jogador que já digita "+Nick" não tem o "+" duplicado.
export const FLOODGATE_PREFIX = (process.env.FLOODGATE_PREFIX || '+').trim() || '+';

/** Remove o prefixo do Floodgate do início do nick, mesmo se repetido (ex.: "++Nick" -> "Nick"). */
export function stripBedrockPrefix(value) {
  let nick = String(value ?? '');
  while (FLOODGATE_PREFIX && nick.startsWith(FLOODGATE_PREFIX)) {
    nick = nick.slice(FLOODGATE_PREFIX.length);
  }
  return nick;
}

/**
 * Nome a enviar na entrega do kit: no Bedrock, garante exatamente um prefixo do Floodgate
 * (ignorando qualquer "+" que o jogador já tenha digitado ao salvar o nick); no Java, nunca
 * leva prefixo.
 */
export function resolveDeliveryPlayerName(minecraftNick, platform) {
  const bare = stripBedrockPrefix(minecraftNick);
  return platform === 'bedrock' ? FLOODGATE_PREFIX + bare : bare;
}

export function validateMinecraftNick(value) {
  const nick = String(value ?? '');
  return nick === nick.trim() && /^[A-Za-z0-9_. ]{1,32}$/.test(nick);
}

export function validateMinecraftIdentityForMember(member, minecraftNick) {
  if (!member?.guild?.id || !member?.id) {
    throw new Error('Não foi possível identificar sua conta neste servidor.');
  }
  // Se o jogador já digitar o nick com o prefixo Bedrock (ex.: "+Nick"), removemos antes de
  // validar e salvar: o nick guardado fica sempre sem prefixo (veja resolveDeliveryPlayerName).
  const nick = stripBedrockPrefix(String(minecraftNick ?? ''));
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
      '**Origem:** ' + String(source || 'pedido').slice(0, 80) +
      (errors.length ? '\n\n**Apelido pendente:** ' + errors.join('; ') : '')
    )
    .setTimestamp();

  if (channel?.isTextBased?.() && channel.send) {
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(error => {
      console.warn('[Asthen Nick] Não foi possível publicar no canal de logs:', error.message);
    });
  }
}

export async function saveMinecraftIdentityForMember(member, minecraftNick, source = 'pedido') {
  const persisted = await withPlayerIdentityLocks({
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

export async function refreshMinecraftNickInfoPanel(guild) {
  if (!guild?.id || !guild.channels) return false;
  const config = getGuildConfig(guild.id);
  const channel = (config.registrationChannelId
    ? guild.channels.cache.get(config.registrationChannelId)
      || await guild.channels.fetch(config.registrationChannelId).catch(() => null)
    : null) || guild.channels.cache.get(REGISTRATION_CHANNEL_ID)
      || await guild.channels.fetch(REGISTRATION_CHANNEL_ID).catch(() => null);

  if (!channel?.isTextBased?.() || !channel.messages?.fetch || !channel.send) return false;

  const botId = guild.client?.user?.id;
  const isInfoOrLegacyPanel = message => {
    if (!message || message.author?.id !== botId) return false;
    const oldPanelButton = message.components?.some(row => row.components?.some(component => {
      const id = component.customId || component.data?.custom_id || '';
      return id === 'registration:open' || id === 'registration:skip';
    }));
    const title = message.embeds?.[0]?.title || '';
    return oldPanelButton
      || ['Nick Minecraft', 'Sobre o nick Minecraft', 'Bem-vindo ao ASTHEN'].includes(title);
  };

  let savedMessage = null;
  if (config.registrationPanelMessageId) {
    savedMessage = await channel.messages.fetch(config.registrationPanelMessageId).catch(() => null);
    if (!isInfoOrLegacyPanel(savedMessage)) savedMessage = null;
  }

  let recent;
  try {
    recent = await channel.messages.fetch({ limit: 100 });
  } catch (error) {
    console.warn('[Asthen Nick] Não foi possível localizar a mensagem de #registro:', error.message);
    if (!savedMessage) return false;
    recent = new Map([[savedMessage.id, savedMessage]]);
  }

  const matches = [...recent.values()].filter(isInfoOrLegacyPanel);
  let message = savedMessage || matches[0] || null;
  if (savedMessage && !matches.some(item => item.id === savedMessage.id)) {
    matches.unshift(savedMessage);
  }

  if (message) {
    await message.edit(makeMinecraftNickInfoPanel());
    for (const duplicate of matches) {
      if (duplicate.id === message.id) continue;
      await duplicate.delete().catch(error => {
        console.warn('[Asthen Nick] Não foi possível remover um painel antigo duplicado:', error.message);
      });
    }
  } else {
    message = await channel.send(makeMinecraftNickInfoPanel());
  }

  updateGuildConfig(guild.id, {
    registrationChannelId: channel.id,
    registrationPanelMessageId: message.id,
    registrationPanelVersion: INFO_PANEL_VERSION
  });
  return true;
}
export async function reconcileMinecraftIdentity(member) {
  if (!member?.guild?.id || !member?.id) return false;
  const record = getPlayerRegistration(member.id, member.guild.id);
  if (!record?.minecraft_nick) return false;
  return syncMinecraftNickname(member, record.minecraft_nick);
}

export async function reconcileStoredMinecraftNicknames(guild) {
  if (!guild?.id || !guild.members?.fetch) return 0;
  const members = await guild.members.fetch();
  let reconciled = 0;
  for (const member of members.values()) {
    const record = getPlayerRegistration(member.id, guild.id);
    if (!record?.minecraft_nick) continue;
    await syncMinecraftNickname(member, record.minecraft_nick);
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
  if (previous === current && current === record.minecraft_nick) return false;
  return syncMinecraftNickname(newMember, record.minecraft_nick);
}
