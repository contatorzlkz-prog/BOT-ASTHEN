import { EmbedBuilder, PermissionsBitField } from 'discord.js';
import {
  findPlayerRegistrationByNick,
  getGuildConfig,
  getPlayerRegistration,
  clearPlayerRegistrationsForGuild,
  savePlayerRegistration,
  updateGuildConfig
} from './store.js';
import { makeRegistrationPanel } from './ui.js';
import { runWithKeyedLock } from './keyed-lock.js';

const REGISTRATION_PANEL_VERSION = 'registration-flow-v2';

const FLAGS = PermissionsBitField.Flags;

export function validateMinecraftNick(value) {
  const nick = String(value ?? '');
  return nick === nick.trim() && /^[A-Za-z0-9_. ]{1,32}$/.test(nick);
}

const REGISTRATION_STAFF_NAMES = new Set([
  'proprietario', 'gerhost', 'gerdiscord', 'gerserver', 'staff'
]);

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
  if (config.staffRoleId && member.roles?.cache?.has?.(config.staffRoleId)) return true;
  if ((config.registrationBypassRoleIds || []).some(roleId => member.roles?.cache?.has?.(roleId))) return true;
  return [...(member.roles?.cache?.values?.() || [])]
    .some(role => REGISTRATION_STAFF_NAMES.has(normalizeRegistrationRoleName(role.name)));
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

function ticketOwnerId(channel) {
  const match = String(channel?.topic || '').match(/(?:^|\|)owner:(\d{17,20})(?:\||$)/);
  return match ? match[1] : null;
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

async function updateMemberRole(member, shouldHaveRole, config) {
  if (!config.memberRoleId) return null;
  const role = member.guild.roles.cache.get(config.memberRoleId)
    || await member.guild.roles.fetch(config.memberRoleId).catch(() => null);
  if (!role) throw new Error('O cargo de membro configurado não existe mais.');
  const hasRole = member.roles.cache.has(role.id);
  if (hasRole === shouldHaveRole) return null;

  const botMember = member.guild.members.me;
  if (!botMember?.permissions?.has?.(FLAGS.ManageRoles)) {
    throw new Error('O bot precisa da permissão Gerenciar cargos.');
  }
  if (role.managed || !botMember.roles.highest || botMember.roles.highest.comparePositionTo(role) <= 0) {
    throw new Error('O cargo de membro precisa estar abaixo do cargo mais alto do bot.');
  }
  if (shouldHaveRole) await member.roles.add(role, 'ASTHEN: jogador Minecraft registrado');
  else await member.roles.remove(role, 'ASTHEN: jogador ainda não registrado');
  return role;
}

export async function syncMinecraftNickname(member, minecraftNick) {
  const nick = String(minecraftNick ?? '');
  if (!validateMinecraftNick(nick)) {
    throw new Error('O nick Minecraft salvo não é válido para uso como apelido do Discord.');
  }
  if (member.nickname === nick || member.displayName === nick) return false;
  if (member.id === member.guild.ownerId) {
    throw new Error('O Discord não permite que o bot altere o apelido do proprietário do servidor.');
  }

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

  let message = null;
  if (config.registrationPanelMessageId) {
    message = await channel.messages.fetch(config.registrationPanelMessageId).catch(() => null);
  }
  if (!message) {
    try {
      const recent = await channel.messages.fetch({ limit: 50 });
      message = recent.find(item => item.author?.id === guild.client.user?.id
        && item.components?.some(row => row.components?.some(component =>
          (component.customId || component.data?.custom_id) === 'registration:open'
        ))) || null;
    } catch (error) {
      console.warn('[Asthen Registro] Sem histórico para localizar o painel existente; evitando publicar uma cópia:', error.message);
      return false;
    }
  }

  // Mensagens publicadas nunca são editadas. Quando o painel muda de versão,
  // publique um novo painel uma única vez e preserve o anterior como histórico.
  if (message && config.registrationPanelVersion === REGISTRATION_PANEL_VERSION) {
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
      await updateMemberRole(member, true, config);
      memberRoleReady = true;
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
  if (!config.memberRoleId) {
    throw new Error('O cargo Membro ainda não está configurado. Peça à equipe para verificar o registro.');
  }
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

function sameRegistrationVersion(current, expected) {
  if (expected === null) return !current;
  if (!current || !expected) return false;
  return ['discord_id', 'guild_id', 'minecraft_nick', 'created_at', 'updated_at']
    .every(key => String(current[key] ?? '') === String(expected[key] ?? ''));
}

export async function registerPlayerForMember(
  member,
  minecraftNick,
  source = 'autoatendimento',
  expectedPrevious = undefined
) {
  const lockKey = 'registration:' + String(member.guild.id) + ':' + String(member.id);
  return runWithKeyedLock(lockKey, async () => {
    const { nick, previous } = validateRegistrationForMember(member, minecraftNick);

    // The nick and previous record were shown in the first confirmation step.
    // Reject a stale confirmation instead of silently overwriting a newer one.
    if (expectedPrevious !== undefined && !sameRegistrationVersion(previous, expectedPrevious)) {
      throw new Error('Este registro foi alterado enquanto sua confirmação estava aberta. Inicie o formulário novamente.');
    }

    const record = savePlayerRegistration(member.id, nick, member.guild.id);
    const sync = await applyRegisteredIdentity(member, record);
    const status = sync.errors.length
      ? '\n**Pendências:** ' + sync.errors.join('; ')
      : '\nCargo e apelido sincronizados.';
    await sendRegistrationLog(member.guild, {
      title: previous ? 'Nick Minecraft atualizado' : 'Novo registro Minecraft',
      description:
        '**Jogador:** <@' + member.id + '>\n' +
        '**Minecraft:** ' + nick + '\n' +
        '**Origem:** ' + String(source).slice(0, 80) + status,
      color: sync.errors.length ? 0xd99a32 : 0x2eaa72
    });
    return { record, previous, sync };
  });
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

export async function prepareGuildRegistrationReset(guild, memberRole = null) {
  const config = getGuildConfig(guild.id);
  const role = memberRole
    || (config.memberRoleId && (guild.roles.cache.get(config.memberRoleId)
      || await guild.roles.fetch(config.memberRoleId).catch(() => null)));
  if (!role || role.id === guild.roles.everyone.id || role.managed) {
    throw new Error('O cargo Membro configurado não existe ou não pode ser gerenciado.');
  }

  const botMember = guild.members.me || await guild.members.fetchMe();
  if (!botMember?.permissions?.has?.(FLAGS.ManageRoles)) {
    throw new Error('O bot precisa da permissão Gerenciar cargos.');
  }
  if (!botMember.roles.highest || botMember.roles.highest.comparePositionTo(role) <= 0) {
    throw new Error('Coloque o cargo do bot acima de Membro na hierarquia.');
  }

  const members = await guild.members.fetch();
  const blocked = [...members.values()].filter(member =>
    member.roles.cache.has(role.id)
    && member.id !== guild.client.user?.id
    && member.id !== guild.ownerId
    && member.roles.highest.comparePositionTo(botMember.roles.highest) >= 0
  );
  if (blocked.length) {
    throw new Error(
      'Não iniciei a alteração: o bot não consegue remover Membro de ' +
      blocked.length + ' conta(s) por causa da hierarquia (' +
      blocked.slice(0, 4).map(member => member.user.tag || member.id).join(', ') +
      '). Coloque o cargo do bot acima dos cargos dessas pessoas e tente novamente.'
    );
  }

  return { role, members, botMember };
}

export async function resetGuildRegistrations(guild, { prepared = null, log = true } = {}) {
  const plan = prepared || await prepareGuildRegistrationReset(guild);
  const { role, members, botMember } = plan;
  let rolesRemoved = 0;
  let skippedProtected = 0;
  const failed = [];
  for (const member of members.values()) {
    if (!member.roles.cache.has(role.id)) continue;
    if (member.id === guild.client.user?.id || member.id === guild.ownerId) {
      skippedProtected += 1;
      continue;
    }
    try {
      await member.roles.remove(role, 'ASTHEN: novo ciclo de registro obrigatório');
      rolesRemoved += 1;
    } catch (error) {
      failed.push((member.user.tag || member.id) + ': ' + error.message);
    }
  }

  // Clear saved registrations even after an unexpected Discord API failure.
  // The next reconciliation sees no record and retries removing Membro.
  const recordsCleared = clearPlayerRegistrationsForGuild(guild.id, members.keys());
  let ticketPending = 0;
  for (const member of members.values()) {
    if (member.id === guild.client.user?.id) continue;
    const tickets = await updateMemberTicketVisibility(member, false);
    ticketPending += tickets.failed.length;
  }

  if (log) {
    await sendRegistrationLog(guild, {
      title: 'Reinício dos registros Minecraft',
      description:
        '**Cargo removido de:** ' + rolesRemoved + ' membro(s)\n' +
        '**Cadastros antigos limpos:** ' + recordsCleared + '\n' +
        (skippedProtected ? '**Contas protegidas pelo Discord:** ' + skippedProtected + '\n' : '') +
        (failed.length ? '**Remoções pendentes:** ' + failed.slice(0, 4).join('; ') + '\n' : '') +
        (ticketPending ? '**Tickets pendentes:** ' + ticketPending : 'Todos deverão se registrar novamente.'),
      color: failed.length || ticketPending ? 0xd99a32 : 0x2eaa72
    });
  }

  return {
    total: members.size,
    rolesRemoved,
    recordsCleared,
    skippedProtected,
    failed,
    ticketPending,
    complete: failed.length === 0 && ticketPending === 0
  };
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
      const changed = await syncMinecraftNickname(member, record.minecraft_nick);
      if (changed) updated += 1;
    } catch {
      // Permission and hierarchy checks happen before the Discord API call.
      // A later role/hierarchy event or normal startup reconciliation can retry.
      pending += 1;
    }
  }
  return { checked, updated, pending, total: members.size };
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
  // A role change may have fixed Manage Nicknames or hierarchy without changing
  // the player's nickname. Retry on that relevant reconciliation event as well.
  if (newMember.nickname !== record.minecraft_nick) {
    await syncMinecraftNickname(newMember, record.minecraft_nick);
  }
}
