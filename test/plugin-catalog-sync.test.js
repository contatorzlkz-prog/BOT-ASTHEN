import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginCatalogSynchronizer } from '../src/plugin-catalog-sync.js';

test('preserva kits recebidos antes do Discord ficar pronto e sincroniza todos os servidores depois', async () => {
  let ready = false;
  let guilds = [];
  const synchronized = [];
  const refreshed = [];
  const catalog = createPluginCatalogSynchronizer({
    isReady: () => ready,
    getGuilds: () => guilds,
    syncGuild: (guildId, kits) => {
      synchronized.push({ guildId, names: kits.map(kit => kit.name) });
      return { changed: true };
    },
    refreshGuildPanel: async guild => refreshed.push(guild.id)
  });

  const received = await catalog.receive([
    { name: 'Kit_Ferro', enabled: true },
    { name: 'Kit_Dima', enabled: true }
  ]);

  assert.equal(received.deferred, true);
  assert.equal(catalog.hasPending(), true);
  assert.deepEqual(synchronized, []);

  ready = true;
  guilds = [{ id: 'guild-a' }, { id: 'guild-b' }];
  const flushed = await catalog.flush();

  assert.equal(flushed.deferred, false);
  assert.equal(flushed.synchronizedGuilds, 2);
  assert.deepEqual(synchronized, [
    { guildId: 'guild-a', names: ['Kit_Ferro', 'Kit_Dima'] },
    { guildId: 'guild-b', names: ['Kit_Ferro', 'Kit_Dima'] }
  ]);
  assert.deepEqual(refreshed, ['guild-a', 'guild-b']);
  assert.equal(catalog.hasPending(), false);
});

test('usa a lista completa mais recente quando várias sincronizações chegam antes do Ready', async () => {
  let ready = false;
  const synchronized = [];
  const catalog = createPluginCatalogSynchronizer({
    isReady: () => ready,
    getGuilds: () => [{ id: 'guild-a' }],
    syncGuild: (_guildId, kits) => {
      synchronized.push(kits.map(kit => kit.name));
      return { changed: false };
    }
  });

  await catalog.receive([{ name: 'Kit_Antigo' }]);
  await catalog.receive([{ name: 'Kit_Atual' }, { name: 'Mochila' }]);
  ready = true;
  await catalog.flush();

  assert.deepEqual(synchronized, [['Kit_Atual', 'Mochila']]);
  assert.equal(catalog.hasPending(), false);
});

test('não descarta o catálogo se o cache ainda estiver vazio depois do Ready', async () => {
  let guilds = [];
  const synchronized = [];
  const catalog = createPluginCatalogSynchronizer({
    isReady: () => true,
    getGuilds: () => guilds,
    syncGuild: guildId => {
      synchronized.push(guildId);
      return { changed: false };
    }
  });

  const received = await catalog.receive([{ name: 'Kit_Ferro' }]);
  assert.equal(received.deferred, true);
  assert.equal(catalog.hasPending(), true);

  guilds = [{ id: 'guild-a' }];
  await catalog.flush();

  assert.deepEqual(synchronized, ['guild-a']);
  assert.equal(catalog.hasPending(), false);
});

test('uma lista vazia é uma sincronização válida e substitui um catálogo pendente', async () => {
  let ready = false;
  const synchronized = [];
  const catalog = createPluginCatalogSynchronizer({
    isReady: () => ready,
    getGuilds: () => [{ id: 'guild-a' }],
    syncGuild: (_guildId, kits) => {
      synchronized.push(kits.map(kit => kit.name));
      return { changed: false };
    }
  });

  await catalog.receive([{ name: 'Kit_Ferro' }]);
  await catalog.receive([]);
  ready = true;
  await catalog.flush();

  assert.deepEqual(synchronized, [[]]);
  assert.equal(catalog.hasPending(), false);
});

test('processa uma nova lista recebida enquanto a atualização anterior do painel está pendente', async () => {
  let releaseRefresh;
  const synchronized = [];
  const catalog = createPluginCatalogSynchronizer({
    isReady: () => true,
    getGuilds: () => [{ id: 'guild-a' }],
    syncGuild: (_guildId, kits) => {
      synchronized.push(kits.map(kit => kit.name));
      return { changed: true };
    },
    refreshGuildPanel: () => {
      if (synchronized.length === 1) {
        return new Promise(resolve => {
          releaseRefresh = resolve;
        });
      }
      return Promise.resolve();
    }
  });

  const first = catalog.receive([{ name: 'Kit_Antigo' }]);
  // Let the first snapshot reach its asynchronous panel refresh.
  await Promise.resolve();
  const second = catalog.receive([{ name: 'Kit_Atual' }]);
  releaseRefresh();

  await Promise.all([first, second]);
  assert.deepEqual(synchronized, [['Kit_Antigo'], ['Kit_Atual']]);
  assert.equal(catalog.hasPending(), false);
});


test('descarta payload malformado sem manter uma repetição infinita', async () => {
  let errors = 0;
  let writes = 0;
  const catalog = createPluginCatalogSynchronizer({
    isReady: () => true,
    getGuilds: () => [{ id: 'guild-a' }],
    syncGuild: () => {
      writes += 1;
      return { invalid: true };
    },
    onSyncError: () => { errors += 1; }
  });

  const result = await catalog.receive([{ kitName: 'Kit_Invalido' }]);
  assert.equal(result.invalid, true);
  assert.equal(result.deferred, false);
  assert.equal(catalog.hasPending(), false);
  assert.equal(writes, 1);
  assert.equal(errors, 1);
});
