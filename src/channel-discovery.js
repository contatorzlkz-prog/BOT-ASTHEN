import { ChannelType } from 'discord.js';

export const STANDARD_CHANNELS = Object.freeze([
  { key: 'supportPanelChannelId', name: 'atendimento' },
  { key: 'shopPanelChannelId', name: 'kits' },
  { key: 'logsChannelId', name: 'logs' },
  { key: 'ordersChannelId', name: 'pedidos' },
  { key: 'buyersChannelId', name: 'compradores' },
  { key: 'registrationChannelId', name: 'registro' }
]);

export function normalizeChannelName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Finds standard channels by their final name, ignoring emoji and separators. */
export function discoverStandardChannels(channels) {
  const list = Array.from(channels?.values?.() ?? channels ?? []);
  const found = {};

  for (const binding of STANDARD_CHANNELS) {
    const channel = list.find(item =>
      item?.type === ChannelType.GuildText &&
      normalizeChannelName(item.name) === binding.name
    );
    if (channel) found[binding.key] = channel.id;
  }

  return found;
}

/**
 * Discord Components V2 places interactive controls several levels below the
 * message's top-level container. Walk the complete component tree instead of
 * checking only the first row, otherwise an existing panel is reposted on boot.
 */
export function messageHasPanel(message, customId, botUserId) {
  if (!message || !customId || !botUserId || message.author?.id !== botUserId) return false;

  const acceptedIds = new Set([customId]);
  if (customId === 'shop:select:0') acceptedIds.add('shop:catalog');
  if (customId === 'shop:catalog') acceptedIds.add('shop:select:0');

  const visited = new Set();
  const stack = [...(Array.isArray(message.components) ? message.components : [])];
  while (stack.length) {
    const current = stack.pop();
    if (!current || typeof current !== 'object' || visited.has(current)) continue;
    visited.add(current);

    const id = current.customId ?? current.custom_id ?? current.data?.custom_id;
    if (typeof id === 'string' && acceptedIds.has(id)) return true;

    for (const value of Object.values(current)) {
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === 'object') stack.push(value);
    }
  }

  return false;
}
