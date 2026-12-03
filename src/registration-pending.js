function memberKey(guildId, userId) {
  return String(guildId) + ':' + String(userId);
}

function nickKey(guildId, minecraftNick) {
  return String(guildId) + ':' + String(minecraftNick || '').trim().toLocaleLowerCase('en-US');
}

export class RegistrationConfirmationRegistry {
  constructor({ ttlMs = 5 * 60 * 1000, now = Date.now } = {}) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0 || typeof now !== 'function') {
      throw new TypeError('ttlMs e now inválidos para confirmações pendentes.');
    }
    this.ttlMs = ttlMs;
    this.now = now;
    this.byToken = new Map();
    this.byMember = new Map();
    this.byNick = new Map();
  }

  cleanupExpired() {
    const now = this.now();
    for (const [token, pending] of this.byToken) {
      // Depois da confirmação, o TTL deixa de invalidar o processamento em curso.
      if (pending.expiresAt <= now && !pending.processing) this.delete(token);
    }
  }

  create({ token, guildId, userId, minecraftNick }) {
    this.cleanupExpired();
    const id = String(token || '').trim();
    const guild = String(guildId || '').trim();
    const user = String(userId || '').trim();
    const nick = String(minecraftNick || '').trim();
    if (!id || !guild || !user || !nick) {
      throw new TypeError('Token, servidor, jogador e nick são obrigatórios.');
    }

    const ownerKey = memberKey(guild, user);
    const oldToken = this.byMember.get(ownerKey);
    const oldPending = oldToken ? this.byToken.get(oldToken) : null;
    if (oldPending?.processing) {
      throw new Error('Seu registro já está sendo processado. Aguarde a conclusão antes de iniciar outro.');
    }

    const claimKey = nickKey(guild, nick);
    const claimToken = this.byNick.get(claimKey);
    const claim = claimToken ? this.byToken.get(claimToken) : null;
    if (claim && claim.userId !== user) {
      // Só invalida a confirmação anterior depois de validar a nova reivindicação.
      throw new Error('Este nick Minecraft já está sendo confirmado por outra conta neste servidor.');
    }
    if (oldToken) this.delete(oldToken);

    const pending = {
      token: id,
      guildId: guild,
      userId: user,
      minecraftNick: nick,
      expiresAt: this.now() + this.ttlMs,
      processing: false,
      ownerKey,
      claimKey
    };
    this.byToken.set(id, pending);
    this.byMember.set(ownerKey, id);
    this.byNick.set(claimKey, id);
    return pending;
  }

  get(token) {
    this.cleanupExpired();
    return this.byToken.get(String(token || '')) || null;
  }

  begin(token, guildId, userId) {
    const pending = this.get(token);
    if (!pending) return { status: 'expired', pending: null };
    if (pending.guildId !== String(guildId || '') || pending.userId !== String(userId || '')) {
      return { status: 'forbidden', pending: null };
    }
    if (pending.processing) return { status: 'processing', pending };
    pending.processing = true;
    return { status: 'started', pending };
  }

  cancel(token, guildId, userId) {
    const pending = this.get(token);
    if (!pending
        || pending.guildId !== String(guildId || '')
        || pending.userId !== String(userId || '')
        || pending.processing) return false;
    this.delete(token);
    return true;
  }

  delete(token) {
    const id = String(token || '');
    const pending = this.byToken.get(id);
    if (!pending) return false;
    this.byToken.delete(id);
    if (this.byMember.get(pending.ownerKey) === id) this.byMember.delete(pending.ownerKey);
    if (this.byNick.get(pending.claimKey) === id) this.byNick.delete(pending.claimKey);
    return true;
  }

  get size() {
    this.cleanupExpired();
    return this.byToken.size;
  }
}
