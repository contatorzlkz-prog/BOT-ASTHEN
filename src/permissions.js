import { PermissionFlagsBits } from 'discord.js';

const ADMIN_COMMANDS = new Set(['kit', 'videos', 'backup', 'minecraft', 'cupom']);
const ADMIN_BUTTON_IDS = new Set([
  'ticket:close',
  'order:approve',
  'order:reject',
  'order:release-stock',
  'delivery:confirm-manual'
]);
const ADMIN_BUTTON_PREFIXES = [
  'ticket:close:',
  'order:approve:',
  'order:reject:',
  'order:release-stock:',
  'kit:admin-page:edit:',
  'kit:store-delete:confirm:',
  'kit:store-delete:cancel:',
  'delivery:set-platform:',
  'delivery:retry:',
  'delivery:confirm-manual:',
  'coupon-admin:'
];
const ADMIN_SELECT_IDS = new Set(['kit:edit-select', 'coupon-admin:manage-select', 'coupon-admin:history-select']);
const ADMIN_SELECT_PREFIXES = ['kit:edit-field:'];

// memberPermissions is Discord's effective permission set for the member,
// including Administrator granted by any assigned role in the server.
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
    return id === 'order:release-stock:submit'
      || id.startsWith('order:release-stock:submit:')
      || id.startsWith('kit:edit-modal:')
      || id === 'coupon-admin:create-submit';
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
