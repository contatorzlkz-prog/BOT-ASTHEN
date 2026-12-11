export function createPluginCatalogSynchronizer({
  isReady,
  getGuilds,
  syncGuild,
  refreshGuildPanel,
  onSyncError = () => {}
}) {
  if (typeof isReady !== 'function'
      || typeof getGuilds !== 'function'
      || typeof syncGuild !== 'function') {
    throw new TypeError('O sincronizador do catálogo precisa de isReady, getGuilds e syncGuild.');
  }

  let pendingKits = null;
  let running = null;
  let lastReceipt = emptyReceipt();

  function emptyReceipt() {
    return {
      receivedCount: 0,
      acceptedCount: 0,
      rejectedCount: 0,
      synchronizedGuilds: 0,
      refreshedGuilds: 0,
      deferred: false,
      failed: false,
      invalid: false
    };
  }

  async function drain() {
    const totals = {
      ...lastReceipt,
      synchronizedGuilds: 0,
      refreshedGuilds: 0,
      failed: false,
      invalid: false
    };

    while (pendingKits !== null && isReady()) {
      const snapshot = pendingKits;
      pendingKits = null;
      const guilds = Array.from(getGuilds() || []);

      if (!guilds.length) {
        pendingKits = snapshot;
        totals.deferred = true;
        return totals;
      }

      let failed = false;
      for (const guild of guilds) {
        try {
          const result = await syncGuild(guild.id, snapshot);
          if (result?.invalid) {
            // The same malformed payload cannot be repaired by retrying it.
            // Discard it and preserve each guild's last known-good store data.
            totals.invalid = true;
            onSyncError(guild, new Error('Formato de kit incompatível; catálogo anterior preservado.'), 'payload');
            pendingKits = null;
            lastReceipt = { ...totals, deferred: false };
            return lastReceipt;
          }

          totals.synchronizedGuilds += 1;
          totals.acceptedCount += Math.max(0, Number(result?.acceptedCount) || 0);
          totals.rejectedCount += Math.max(0, Number(result?.rejectedCount) || 0);

          if (result?.changed && typeof refreshGuildPanel === 'function') {
            try {
              await refreshGuildPanel(guild);
              totals.refreshedGuilds += 1;
            } catch (error) {
              onSyncError(guild, error, 'refresh');
            }
          }
        } catch (error) {
          failed = true;
          onSyncError(guild, error, 'sync');
        }
      }

      if (failed) {
        if (pendingKits === null) pendingKits = snapshot;
        totals.failed = true;
        totals.deferred = true;
        return totals;
      }
    }

    totals.deferred = pendingKits !== null;
    lastReceipt = { ...totals };
    return totals;
  }

  function flush() {
    if (running) return running;
    if (pendingKits === null || !isReady()) {
      return Promise.resolve({
        ...lastReceipt,
        synchronizedGuilds: 0,
        refreshedGuilds: 0,
        deferred: pendingKits !== null
      });
    }

    const operation = drain();
    running = operation;
    return operation.finally(() => {
      if (running === operation) running = null;
    });
  }

  function receive(kits) {
    if (!Array.isArray(kits)) {
      return Promise.resolve({
        ...emptyReceipt(),
        invalid: true
      });
    }

    pendingKits = kits.map(kit => (
      kit && typeof kit === 'object' && !Array.isArray(kit) ? { ...kit } : kit
    ));
    lastReceipt = {
      ...emptyReceipt(),
      receivedCount: kits.length,
      deferred: true
    };
    return flush();
  }

  return {
    receive,
    flush,
    hasPending: () => pendingKits !== null
  };
}
