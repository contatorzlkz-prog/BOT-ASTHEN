import test from 'node:test';
import assert from 'node:assert/strict';
import { flushSupabaseSync, initializeSupabaseSync, scheduleSupabaseSync, mergeSnapshots } from '../src/supabase.js';

test('flush aguarda sincronização em andamento e envia o snapshot mais recente', { timeout: 15000 }, async () => {
  const previous = {
    url: process.env.SUPABASE_URL,
    secret: process.env.SUPABASE_SECRET_KEY,
    table: process.env.SUPABASE_TABLE,
    kitsTable: process.env.SUPABASE_KITS_TABLE,
    stockTable: process.env.SUPABASE_WEEKLY_STOCK_TABLE,
    fetch: globalThis.fetch
  };
  process.env.SUPABASE_URL = 'https://asthen-test.supabase.co';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key_for_isolated_tests';
  process.env.SUPABASE_TABLE = 'asthen_bot_state';
  process.env.SUPABASE_KITS_TABLE = 'asthen_bot_kits';
  process.env.SUPABASE_WEEKLY_STOCK_TABLE = 'asthen_bot_weekly_stock';

  let signalFirstPostStarted;
  const firstPostStarted = new Promise(resolve => {
    signalFirstPostStarted = resolve;
  });
  let releaseFirstPost;
  const firstPostGate = new Promise(resolve => {
    releaseFirstPost = resolve;
  });
  const snapshots = [];
  let allowBootstrap = false;

  globalThis.fetch = async (_url, options = {}) => {
    if (options.method === 'GET') {
      if (!allowBootstrap) {
        return new Response('temporarily unavailable', { status: 503 });
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    const body = JSON.parse(options.body || '{}');
    snapshots.push(body.payload);
    if (snapshots.length === 1) {
      signalFirstPostStarted();
      await firstPostGate;
    }
    return new Response(null, { status: 204 });
  };

  try {
    let current = { guilds: {}, tickets: {}, purchaseDrafts: {} };
    const context = {
      getSnapshot: () => current,
      applySnapshot: remote => { current = remote; },
      saveLocal: () => {}
    };
    const unavailable = await initializeSupabaseSync(context);
    assert.equal(unavailable.enabled, true);
    assert.equal(unavailable.syncReady, false, 'a bootstrap temporariamente indisponível não deve marcar o remoto como sincronizado');

    allowBootstrap = true;
    const recovered = await initializeSupabaseSync(context);
    assert.equal(recovered.enabled, true);
    assert.equal(recovered.syncReady, true, 'a reconexão deve restaurar e liberar a sincronização');

    current = { guilds: {}, tickets: { version: 1 }, purchaseDrafts: {} };
    scheduleSupabaseSync(current);
    const firstFlush = flushSupabaseSync();
    await firstPostStarted;

    current = { guilds: {}, tickets: { version: 2 }, purchaseDrafts: {} };
    scheduleSupabaseSync(current);
    const secondFlush = flushSupabaseSync();

    let secondSettled = false;
    secondFlush.then(() => { secondSettled = true; });
    await Promise.resolve();
    assert.equal(secondSettled, false, 'flush concorrente não pode retornar antes da sincronização mais recente');

    releaseFirstPost();
    const [firstResult, secondResult] = await Promise.all([firstFlush, secondFlush]);
    assert.equal(firstResult, true);
    assert.equal(secondResult, true);
    assert.equal(snapshots.length, 2);
    assert.deepEqual(snapshots[1], current);
  } finally {
    releaseFirstPost?.();
      globalThis.fetch = previous.fetch;
    if (previous.url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previous.url;
    if (previous.secret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previous.secret;
    if (previous.table === undefined) delete process.env.SUPABASE_TABLE;
    else process.env.SUPABASE_TABLE = previous.table;
    if (previous.kitsTable === undefined) delete process.env.SUPABASE_KITS_TABLE;
    else process.env.SUPABASE_KITS_TABLE = previous.kitsTable;
    if (previous.stockTable === undefined) delete process.env.SUPABASE_WEEKLY_STOCK_TABLE;
    else process.env.SUPABASE_WEEKLY_STOCK_TABLE = previous.stockTable;
  }
});


test('merge após reinício mantém uma única chave por registro e separa servidores', () => {
  const discordId = '100000000000000101';
  const guildA = '200000000000000101';
  const guildB = '200000000000000102';
  const local = {
    players: {
      [guildA + ':' + discordId]: {
        discord_id: discordId,
        guild_id: guildA,
        minecraft_nick: 'Local_Nick',
        updated_at: '2026-12-02T12:00:00.000Z'
      }
    }
  };
  const remote = {
    players: {
      [guildA + ':' + discordId]: {
        discord_id: discordId,
        guild_id: guildA,
        minecraft_nick: 'Remote_Older',
        updated_at: '2026-12-02T11:00:00.000Z'
      },
      [guildB + ':' + discordId]: {
        discord_id: discordId,
        guild_id: guildB,
        minecraft_nick: 'Other_Guild',
        updated_at: '2026-12-02T11:30:00.000Z'
      }
    }
  };

  const merged = mergeSnapshots(local, remote);
  assert.equal(Object.keys(merged.players).length, 2);
  assert.equal(merged.players[guildA + ':' + discordId].minecraft_nick, 'Local_Nick');
  assert.equal(merged.players[guildB + ':' + discordId].minecraft_nick, 'Other_Guild');
});
