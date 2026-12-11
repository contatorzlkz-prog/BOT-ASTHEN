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

  async function drain() {
    let synchronizedGuilds = 0;

    while (pendingKits !== null && isReady()) {
      const snapshot = pendingKits;
      pendingKits = null;
      const guilds = Array.from(getGuilds() || []);

      // A Bridge can receive the first plugin POST before Discord finishes
      // populating the guild cache. Keep the full snapshot for the ready event.
      if (!guilds.length) {
        pendingKits = snapshot;
        return { synchronizedGuilds, deferred: true, failed: false };
      }

      let failed = false;
      for (const guild of guilds) {
        try {
          const result = syncGuild(guild.id, snapshot);
          synchronizedGuilds += 1;

          if (result?.changed && typeof refreshGuildPanel === 'function') {
            try {
              await refreshGuildPanel(guild);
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
        // Do not lose the snapshot if one guild could not be written.
        // A later receive()/flush() retries it without blocking other guilds.
        if (pendingKits === null) pendingKits = snapshot;
        return { synchronizedGuilds, deferred: true, failed: true };
      }
    }

    return {
      synchronizedGuilds,
      deferred: pendingKits !== null,
      failed: false
    };
  }

  function flush() {
    if (running) return running;
    if (pendingKits === null || !isReady()) {
      return Promise.resolve({
        synchronizedGuilds: 0,
        deferred: pendingKits !== null,
        failed: false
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
        synchronizedGuilds: 0,
        deferred: false,
        failed: false,
        invalid: true
      });
    }

    // A complete plugin snapshot replaces an older pending snapshot. Empty
    // arrays are valid and mean the plugin currently has no kits for sale.
    pendingKits = kits.map(kit => (
      kit && typeof kit === 'object' && !Array.isArray(kit) ? { ...kit } : kit
    ));
    return flush();
  }

  return {
    receive,
    flush,
    hasPending: () => pendingKits !== null
  };
}
