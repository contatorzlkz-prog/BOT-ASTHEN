import { PermissionFlagsBits } from 'discord.js';

// Helpers puros de autorização: nenhum cargo ou nome de cargo substitui Administrator.

export function normalizePermissionName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const MANAGER_NAMES = new Set(['proprietario', 'gerhost', 'gerdiscord', 'gerserver']);
const PLATFORM_NAMES = new Set(['pc', 'mobile', 'console']);
const SERVICE_NAMES = new Set(['bot', 'asthinho', 'loritta', 'disboardorg']);
const ADMIN_CATEGORY_NAMES = new Set(['administracao', 'admin', 'moderacao']);

export function classifyPermissionRole(value) {
  const name = normalizePermissionName(typeof value === 'string' ? value : value?.name);
  if (name === 'membro') return 'member';
  if (PLATFORM_NAMES.has(name)) return 'platform';
  if (MANAGER_NAMES.has(name)) return 'manager';
  if (SERVICE_NAMES.has(name)) return 'service';
  if (name === 'booster') return 'booster';
  if (name.startsWith('ping')) return 'ping';
  return 'other';
}

export function classifyPermissionChannel({
  name,
  topic = '',
  parentName = '',
  channelId = '',
  registrationChannelId = ''
}) {
  const channel = normalizePermissionName(name);
  const parent = normalizePermissionName(parentName);
  if (channelId && registrationChannelId && channelId === registrationChannelId) return 'registration';
  if (channel === 'registro') return 'registration';
  if (channel === 'videosnovos') return 'video-feed';
  if (String(topic || '').startsWith('ASTHEN|type:')) return 'ticket';
  if (channel === 'logs') return 'logs';
  if (channel === 'comandosadm') return 'admin-command';
  if (ADMIN_CATEGORY_NAMES.has(parent)) return 'admin';
  return 'member';
}

const ADMIN_COMMANDS = new Set(['kit', 'videos', 'backup', 'minecraft']);
const ADMIN_BUTTON_IDS = new Set([
  'ticket:close',
  'order:approve',
  'order:reject',
  'order:release-stock'
]);
const ADMIN_BUTTON_PREFIXES = [
  'kit:admin-page:edit:',
  'kit:store-delete:confirm:',
  'kit:store-delete:cancel:',
  'delivery:set-platform:',
  'delivery:retry:'
];
const ADMIN_SELECT_IDS = new Set(['kit:edit-select']);
const ADMIN_SELECT_PREFIXES = ['kit:edit-field:'];

export function hasAdministratorPermission(interaction) {
  return Boolean(interaction?.memberPermissions?.has?.(PermissionFlagsBits.Administrator));
}

export function requiresAdministrator(interaction) {
  if (interaction?.isChatInputCommand?.()) {
    return ADMIN_COMMANDS.has(interaction.commandName);
  }
  if (interaction?.isButton?.()) {
    const id = String(interaction.customId || '');
    return ADMIN_BUTTON_IDS.has(id) || ADMIN_BUTTON_PREFIXES.some(prefix => id.startsWith(prefix));
  }
  if (interaction?.isStringSelectMenu?.()) {
    const id = String(interaction.customId || '');
    return ADMIN_SELECT_IDS.has(id) || ADMIN_SELECT_PREFIXES.some(prefix => id.startsWith(prefix));
  }
  if (interaction?.isModalSubmit?.()) {
    const id = String(interaction.customId || '');
    return id === 'order:release-stock:submit' || id.startsWith('kit:edit-modal:');
  }
  return false;
}

export function isInteractionAuthorized(interaction) {
  return !requiresAdministrator(interaction) || hasAdministratorPermission(interaction);
}

export function ticketOwnerId(channel) {
  const match = String(channel?.topic || '').match(/(?:^|\|)owner:(\d{17,20})(?:\||$)/);
  return match ? match[1] : null;
}
