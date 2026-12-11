import { runWithKeyedLock } from './keyed-lock.js';

function normalizedNick(value) {
  return String(value || '').trim().toLocaleLowerCase('en-US');
}

/**
 * Serializes a player's Minecraft identity update by server, nick, and Discord user.
 * The action should only validate and persist local state; Discord API calls happen
 * after the locks have been released.
 */
export function withPlayerIdentityLocks({ guildId, userId, minecraftNick }, action) {
  const guild = String(guildId || '').trim();
  const user = String(userId || '').trim();
  const nick = normalizedNick(minecraftNick);
  if (!guild || !user || !nick || typeof action !== 'function') {
    throw new TypeError('Servidor, jogador, nick e ação são obrigatórios para salvar a identidade Minecraft.');
  }

  return runWithKeyedLock('player-identity:nick:' + guild + ':' + nick, () =>
    runWithKeyedLock('player-identity:user:' + guild + ':' + user, action)
  );
}
