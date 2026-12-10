import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionsBitField } from 'discord.js';
import {
  findPlayerRegistrationByNick,
  getGuildConfig,
  getPlayerRegistration,
  hasUnresolvedLegacyPlayerRegistration,
  savePlayerRegistration,
  updateGuildConfig
} from './store.js';
import { makeRegistrationPanel } from './ui.js';
import { ticketOwnerId } from './permissions.js';
import { withRegistrationLocks } from './registration-locks.js';

const REGISTRATION_PANEL_VERSION = 'registration-flow-v2';

const FLAGS = PermissionsBitField.Flags;

// Canal #registro que deve ficar oculto para quem recebe o cargo Membro.
export const REGISTRATION_CHANNEL_ID = '1575653966853972029';

// ID confirmado do cargo Membro do servidor ASTHEN.
export const DEFAULT_MEMBER_ROLE_ID = '1548836149672288260';

export function validateMinecraftNick(value) {
  const nick = String(value ?? '');
  return nick === nick.trim() && /^[A-Za-z0-9_. ]{1,32}$/.test(nick);
}

const REGISTRATION_MANAGER_NAMES = new Set([
  'proprietario', 'gerhost', 'gerdiscord', 'gerserver'
]);

function isMemberRoleName(value) {
  return normalizeRegistrationRoleName(value).includes('membro');
}

export function findMemberRole(roles, configuredRoleId = null) {
  const cache = roles?.cache || roles;
  const confirmedRole = cache?.get?.(DEFAULT_MEMBER_ROLE_ID);
  if (confirmedRole) return confirmedRole;

  const configuredRole = configuredRoleId ? cache?.get?.(String(configuredRoleId)) : null;
  if (isMemberRoleName(configuredRole?.name)) return configuredRole;

  const values = typeof cache?.values === 'function' ? [...cache.values()] : Array.isArray(cache) ? cache : [];
  return values.find(role =>
    ['membro', 'membros'].includes(normalizeRegistrationRoleName(role?.name))
  ) || null;
}

async function resolveMemberRole(guild, config) {
  let role = findMemberRole(guild.roles, config.memberRoleId);
  if (!role && typeof guild.roles?.fetch === 'function') {
    for (const roleId of [...new Set([DEFAULT_MEMBER_ROLE_ID, config.memberRoleId].filter(Boolean).map(String))]) {
      const fetched = await guild.roles.fetch(roleId).catch(() => null);
      if (fetched && (roleId === DEFAULT_MEMBER_ROLE_ID || isMemberRoleName(fetched.name))) {
        role = fetched;
        break;
      }
    }
  }
  if (!role && typeof guild.roles?.fetch === 'function') {
    await guild.roles.fetch().catch(() => null);
    role = findMemberRole(guild.roles, config.memberRoleId);
  }
  if (role && String(config.memberRoleId || '') !== String(role.id)) {
    updateGuildConfig(guild.id, { memberRoleId: role.id });
    console.info('[Asthen Registro] Cargo Membro recuperado e configuração corrigida: ' + role.id);
  }
  return role;
}

function normalizeRegistrationRoleName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function memberCanBypassRegistration(member, config = getGuildConfig(member.guild.id)) {
  if (member.permissions?.has?.(FLAGS.Administrator)
      || member.permissions?.has?.(FLAGS.ManageGuild)) return true;
  const roles = [...(member.roles?.cache?.values?.() || [])];
  const configuredBypassIds = new Set((config.registrationBypassRoleIds || []).map(String));
  if (roles.some(role =>
    configuredBypassIds.has(String(role.id))
    && normalizeRegistrationRoleName(role.name) !== 'staff'
  )) return true;
  return roles.some(role => REGISTRATION_MANAGER_NAMES.has(normalizeRegistrationRoleName(role.name)));
}

async function sendRegistrationLog(guild, { title, description, color = 0x7652c7 }) {
  const config = getGuildConfig(guild.id);
  const channel = config.logsChannelId
    ? (guild.channels.cache.get(config.logsChannelId) || await guild.channels.fetch(config.logsChannelId).catch(() => null))
    : null;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title || 'Registro Minecraft')
    .setDescription(String(description || ''))
    .setTimestamp(new Date());
  if (channel?.isTextBased?.() && channel.send) {
    try {
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
      return true;
    } catch (error) {
      console.warn('[Asthen Registro] Não foi possível publicar o registro consolidado no canal de logs:', error.message);
    }
  }
  console.info('[Asthen Registro] ' + String(description || '').replace(/\n/g, ' | '));
  return false;
}

async function updateMemberTicketVisibility(member, registered, config = getGuildConfig(member.guild.id)) {
  const canView = Boolean(registered || memberCanBypassRegistration(member, config));
  let updated = 0;
  const failed = [];
  for (const channel of member.guild.channels.cache.values()) {
    if (!String(channel.topic || '').startsWith('ASTHEN|type:')) continue;
    if (ticketOwnerId(channel) !== member.id || !channel.permissionOverwrites?.edit) continue;
    try {
      await channel.permissionOverwrites.edit(member.id, {
        ViewChannel: canView,
        ReadMessageHistory: canView,
        SendMessages: canView,
        AttachFiles: canView,
        EmbedLinks: canView
      }, 'ASTHEN: acesso ao ticket condicionado ao registro Minecraft');
      updated += 1;
    } catch (error) {
      failed.push('#' + channel.name + ': ' + error.message);
    }
  }
  return { updated, failed };
}

export async function ensureRegistrationChannelHiddenForMemberRole(guild, role) {
  if (!guild?.id || !role?.id) {
    throw new Error('Servidor e cargo Membro são obrigatórios para ocultar o canal de registro.');
  }

  let channel = guild.channels?.cache?.get?.(REGISTRATION_CHANNEL_ID) || null;
  if (!channel && typeof guild.channels?.fetch === 'function') {
    channel = await guild.channels.fetch(REGISTRATION_CHANNEL_ID).catch(() => null);
  }
  if (!channel) {
    throw new Error('Não encontrei o canal #registro com ID ' + REGISTRATION_CHANNEL_ID + '.');
  }
  if (String(channel.guildId || channel.guild?.id || guild.id) !== String(guild.id)) {
    throw new Error('O canal configurado para registro não pertence a este servidor.');
  }
  if (typeof channel.isTextBased === 'function' && !channel.isTextBased()) {
    throw new Error('O canal configurado para registro não é um canal de texto.');
  }
  if (typeof channel.permissionOverwrites?.edit !== 'function') {
    throw new Error('Não foi possível editar as permissões do canal #registro.');
  }

  const existing = channel.permissionOverwrites.cache?.get?.(String(role.id));
  if (existing?.deny?.has?.(FLAGS.ViewChannel)) return false;

  await channel.permissionOverwrites.edit(
    role.id,
    { ViewChannel: false },
    'ASTHEN: ocultar #registro para jogadores com o cargo Membro'
  );
  return true;
}

async function updateMemberRole(member, shouldHaveRole, config) {
  const role = await resolveMemberRole(member.guild, config);
  if (!role) {
    throw new Error('Não encontrei o cargo Membro. Verifique o ID ' + DEFAULT_MEMBER_ROLE_ID +
      ' ou mantenha um cargo chamado Membro no servidor.');
  }

  // Prepara a negação de visualização antes de conceder o cargo, evitando
  // que o jogador receba Membro e continue vendo #registro.
  let visibilityError = null;
  if (shouldHaveRole) {
    try {
      await ensureRegistrationChannelHiddenForMemberRole(member.guild, role);
    } catch (error) {
      visibilityError = error;
    }
  }

  const hasRole = member.roles.cache.has(role.id);
  if (hasRole === shouldHaveRole) return { role, visibilityError };

  const botMember = member.guild.members.me;
  if (!botMember?.permissions?.has?.(FLAGS.ManageRoles)) {
    throw new Error('O bot precisa da permissão Gerenciar cargos.');
  }
  if (role.managed || !botMember.roles.highest || botMember.roles.highest.comparePositionTo(role) <= 0) {
    throw new Error('O cargo de membro precisa estar abaixo do cargo mais alto do bot.');
  }
  if (shouldHaveRole) await member.roles.add(role, 'ASTHEN: jogador Minecraft registrado');
  else await member.roles.remove(role, 'ASTHEN: jogador ainda não registrado');
  return { role, visibilityError };
}
export async function syncMinecraftNickname(member, minecraftNick) {
  const nick = String(minecraftNick ?? '');
  if (!validateMinecraftNick(nick)) {
    throw new Error('O nick Minecraft salvo não é válido para uso como apelido do Discord.');
  }
  if (member.nickname === nick || member.displayName === nick) return false;
  // The guild owner cannot have their nickname changed by bots. Treat this as an intentional skip,
  // not a synchronization failure, so startup reconciliation does not report a permanent pending item.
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

  await member.setNickname(nick, 'ASTHEN: apelido sincronizado com o nick Minecraft registrado');
  return true;
}

export async function refreshRegistrationPanel(guild) {
  const config = getGuildConfig(guild.id);
  if (!config.registrationChannelId) return false;
  const channel = guild.channels.cache.get(config.registrationChannelId)
    || await guild.channels.fetch(config.registrationChannelId).catch(() => null);
  if (!channel?.isTextBased?.() || !channel.messages?.fetch) {
    console.warn('[Asthen Registro] O canal configurado para registro não está disponível em ' + guild.name + '.');
    return false;
  }

  const isRegistrationPanel = item => item?.author?.id === guild.client.user?.id
    && item.components?.some(row => row.components?.some(component =>
      (component.customId || component.data?.custom_id) === 'registration:open'
    ));

  let message = null;
  if (config.registrationPanelMessageId) {
    message = await channel.messages.fetch(config.registrationPanelMessageId).catch(() => null);
    if (!isRegistrationPanel(message)) message = null;
  }

  let matches = [];
  try {
    const recent = await channel.messages.fetch({ limit: 100 });
    matches = Array.from(recent.values()).filter(isRegistrationPanel);
    if (!message) message = matches[0] || null;
  } catch (error) {
    if (!message) {
      console.warn('[Asthen Registro] Não foi possível localizar o painel existente; nenhuma cópia foi publicada:', error.message);
      return false;
    }
  }

  if (message) {
    await message.edit(makeRegistrationPanel());
    for (const duplicate of matches) {
      if (duplicate.id === message.id) continue;
      await duplicate.delete().catch(error => {
        console.warn('[Asthen Registro] Não foi possível remover uma cópia antiga do painel:', error.message);
      });
    }
    updateGuildConfig(guild.id, {
      registrationPanelMessageId: message.id,
      registrationPanelVersion: REGISTRATION_PANEL_VERSION
    });
    return true;
  }

  const created = await channel.send(makeRegistrationPanel());
  updateGuildConfig(guild.id, {
    registrationPanelMessageId: created.id,
    registrationPanelVersion: REGISTRATION_PANEL_VERSION
  });
  return true;
}

export async function applyRegisteredIdentity(member, record = getPlayerRegistration(member.id, member.guild.id)) {
  const config = getGuildConfig(member.guild.id);
  const errors = [];

  // A ausência de registro não comprova que o usuário se desregistrou. Um snapshot
  // incompleto ou indisponível nunca deve remover o cargo Membro automaticamente.
  if (!record?.minecraft_nick || String(record.guild_id || '') !== String(member.guild.id)) {
    return { registered: false, errors, ticketsUpdated: 0, unchanged: true };
  }
  let memberRoleReady = memberCanBypassRegistration(member, config);
  if (!memberRoleReady) {
    try {
      const roleSync = await updateMemberRole(member, true, config);
      memberRoleReady = true;
      if (roleSync?.visibilityError) {
        errors.push('canal #registro: ' + roleSync.visibilityError.message);
      }
    } catch (error) {
      errors.push('cargo Membro: ' + error.message);
    }
  }
  try {
    await syncMinecraftNickname(member, record.minecraft_nick);
  } catch (error) {
    errors.push('apelido Discord: ' + error.message);
  }
  const tickets = await updateMemberTicketVisibility(member, true, config);
  errors.push(...tickets.failed.map(item => 'ticket ' + item));
  return { registered: true, errors, ticketsUpdated: tickets.updated, memberRoleReady };
}

export function validateRegistrationForMember(member, minecraftNick) {
  const config = getGuildConfig(member.guild.id);
  const nick = String(minecraftNick ?? '');
  if (!validateMinecraftNick(nick)) {
    throw new Error('Informe um nick Minecraft válido, sem espaços no começo/fim e com até 32 caracteres.');
  }
  const existing = findPlayerRegistrationByNick(nick, member.guild.id);
  if (existing && existing.discord_id !== member.id) {
    throw new Error('Este nick Minecraft já está vinculado a outra conta Discord neste servidor.');
  }
  return { nick, previous: getPlayerRegistration(member.id, member.guild.id) };
}

export async function registerPlayerForMember(member, minecraftNick, source = 'autoatendimento') {
  // A validação e a gravação são síncronas dentro dos locks: duas contas não
  // conseguem reivindicar o mesmo nick no servidor ao mesmo tempo.
  const persisted = await withRegistrationLocks({
    guildId: member.guild.id,
    userId: member.id,
    minecraftNick
  }, () => {
    const { nick, previous } = validateRegistrationForMember(member, minecraftNick);
    const record = savePlayerRegistration(member.id, nick, member.guild.id);
    return { nick, previous, record };
  });
  const { nick, previous, record } = persisted;
  const sync = await applyRegisteredIdentity(member, record);
  const status = sync.errors.length
    ? '\n**Pendências:** ' + sync.errors.join('; ')
    : '\nCargo e acessos de membro sincronizados.';
  await sendRegistrationLog(member.guild, {
    title: previous ? 'Nick Minecraft atualizado' : 'Novo registro Minecraft',
    description:
      '**Jogador:** <@' + member.id + '>\n' +
      '**Minecraft:** ' + nick + '\n' +
      '**Origem:** ' + String(source).slice(0, 80) + status,
    color: sync.errors.length ? 0xd99a32 : 0x2eaa72
  });
  return { record, previous, sync };
}

export async function reconcileGuildMember(member) {
  const record = getPlayerRegistration(member.id, member.guild.id);
  return applyRegisteredIdentity(member, record);
}

export async function reconcileGuildMembers(guild) {
  const members = await guild.members.fetch();
  let registered = 0;
  let pending = 0;
  const pendingDetails = [];
  for (const member of members.values()) {
    try {
      const result = await reconcileGuildMember(member);
      if (result.registered) registered += 1;
      if (result.errors?.length) {
        pending += 1;
        pendingDetails.push(...result.errors.slice(0, 2));
      }
    } catch (error) {
      pending += 1;
      pendingDetails.push(error.message);
    }
  }
  if (pending) {
    console.warn('[Asthen Registro] ' + pending + ' membro(s) com pendência de sincronização' +
      (pendingDetails.length ? ': ' + pendingDetails.slice(0, 2).join(' · ') : '.') );
  }
  return { registered, pending, total: members.size };
}


export async function reconcileRegisteredNicknames(guild) {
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

export async function sweepUnregisteredMembers(guild, { execute = false } = {}) {
  if (!guild?.id || !guild.members?.fetch) {
    throw new Error('Não foi possível acessar os membros deste servidor.');
  }

  const config = getGuildConfig(guild.id);
  const role = await resolveMemberRole(guild, config);
  if (!role) {
    throw new Error('Não encontrei o cargo Membro. Verifique o ID ' + DEFAULT_MEMBER_ROLE_ID +
      ' ou mantenha um cargo chamado Membro no servidor.');
  }

  let botMember = guild.members.me;
  if (!botMember && typeof guild.members.fetchMe === 'function') {
    botMember = await guild.members.fetchMe().catch(() => null);
  }
  if (!botMember?.permissions?.has?.(FLAGS.ManageRoles)) {
    throw new Error('O bot precisa da permissão Gerenciar cargos para executar esta verificação.');
  }
  if (role.managed || !botMember.roles?.highest
      || typeof botMember.roles.highest.comparePositionTo !== 'function'
      || botMember.roles.highest.comparePositionTo(role) <= 0) {
    throw new Error('Mova o cargo do bot para acima do cargo Membro antes de executar este comando.');
  }

  const members = await guild.members.fetch();
  const targets = [];
  const stats = {
    total: members.size,
    registered: 0,
    unregistered: 0,
    botsSkipped: 0,
    legacySkipped: 0,
    roleCandidates: 0,
    dmsSent: 0,
    dmFailures: 0,
    rolesRemoved: 0,
    roleRemovalFailures: 0
  };

  for (const member of members.values()) {
    if (member.user?.bot) {
      stats.botsSkipped += 1;
      continue;
    }

    const record = getPlayerRegistration(member.id, guild.id);
    if (record?.minecraft_nick && String(record.guild_id || '') === String(guild.id)) {
      stats.registered += 1;
      continue;
    }

    // A legacy row without guild_id cannot safely be attributed to this server.
    // Leave that member untouched rather than treating an ambiguous record as absent.
    if (hasUnresolvedLegacyPlayerRegistration(member.id)) {
      stats.legacySkipped += 1;
      continue;
    }

    targets.push(member);
    if (member.roles?.cache?.has?.(role.id)) stats.roleCandidates += 1;
  }

  stats.unregistered = targets.length;
  if (!execute || !targets.length) return stats;

  const registrationChannel = config.registrationChannelId
    ? guild.channels.cache.get(config.registrationChannelId)
      || await guild.channels.fetch(config.registrationChannelId).catch(() => null)
    : null;
  const registrationUrl = registrationChannel
    ? 'https://discord.com/channels/' + guild.id + '/' + registrationChannel.id
    : null;

  const reminderEmbed = new EmbedBuilder()
    .setColor(0x753389)
    .setTitle('Registro Minecraft pendente')
    .setDescription(
      'Falta vincular seu nick Minecraft. Abra #registro, confirme seu nick e conclua o cadastro para liberar o acesso de Membro.'
    )
    .setFooter({ text: 'ASTHEN · Minecraft Bedrock' })
    .setTimestamp();

  const reminderPayload = {
    embeds: [reminderEmbed],
    components: registrationUrl
      ? [new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Abrir registro')
          .setStyle(ButtonStyle.Link)
          .setURL(registrationUrl)
      )]
      : [],
    allowedMentions: { parse: [] }
  };

  let nextIndex = 0;
  const workerCount = Math.min(3, targets.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < targets.length) {
      const member = targets[nextIndex++];
      const hasRole = member.roles?.cache?.has?.(role.id) === true;

      const dmTask = Promise.resolve().then(() => member.send(reminderPayload));
      const roleTask = hasRole
        ? Promise.resolve().then(() => member.roles.remove(
          role,
          'ASTHEN: membro sem registro Minecraft confirmado'
        ))
        : Promise.resolve(null);

      const [dmResult, roleResult] = await Promise.allSettled([dmTask, roleTask]);
      if (dmResult.status === 'fulfilled') stats.dmsSent += 1;
      else stats.dmFailures += 1;

      if (hasRole) {
        if (roleResult.status === 'fulfilled') stats.rolesRemoved += 1;
        else stats.roleRemovalFailures += 1;
      }
    }
  });

  await Promise.all(workers);
  return stats;
}

export async function handleRegisteredNicknameUpdate(oldMember, newMember) {
  if (!oldMember || !newMember) return;
  const oldRoleIds = [...(oldMember.roles?.cache?.keys?.() || [])].sort();
  const newRoleIds = [...(newMember.roles?.cache?.keys?.() || [])].sort();
  const rolesChanged = oldRoleIds.length !== newRoleIds.length
    || oldRoleIds.some((roleId, index) => roleId !== newRoleIds[index]);
  const nicknameChanged = oldMember.nickname !== newMember.nickname;
  if (!rolesChanged && !nicknameChanged) return;

  const record = getPlayerRegistration(newMember.id, newMember.guild.id);
  if (!record?.minecraft_nick) return;

  if (rolesChanged) await updateMemberTicketVisibility(newMember, true);
  if (nicknameChanged && newMember.nickname !== record.minecraft_nick) {
    await syncMinecraftNickname(newMember, record.minecraft_nick);
  }
}
