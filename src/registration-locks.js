import { runWithKeyedLock } from './keyed-lock.js';

function normalizedNick(value) {
  return String(value || '').trim().toLocaleLowerCase('en-US');
}

/**
 * Serializa a persistência por nick e por jogador dentro do mesmo servidor.
 * A action deve conter apenas validação/gravação; chamadas Discord ficam fora
 * do lock para não bloquear outros registros durante operações de rede.
 */
export function withRegistrationLocks({ guildId, userId, minecraftNick }, action) {
  const guild = String(guildId || '').trim();
  const user = String(userId || '').trim();
  const nick = normalizedNick(minecraftNick);
  if (!guild || !user || !nick || typeof action !== 'function') {
    throw new TypeError('Servidor, jogador, nick e ação são obrigatórios para sincronizar um registro.');
  }

  return runWithKeyedLock('registration:nick:' + guild + ':' + nick, () =>
    runWithKeyedLock('registration:user:' + guild + ':' + user, action)
  );
}
