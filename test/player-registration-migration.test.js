import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getStoreDataDir,
  getPlayerRegistration,
  loadStore,
  migrateLegacyPlayerRegistrations
} from '../src/store.js';

test('migra apenas chaves antigas com servidor e Discord identificáveis, após criar backup', () => {
  loadStore();
  const stateFile = path.join(getStoreDataDir(), 'state.json');
  const original = fs.readFileSync(stateFile, 'utf8');
  const guildId = '200000000000000081';
  const scopedPlayer = '100000000000000081';
  const unscopedPlayer = '100000000000000082';
  const snapshot = JSON.parse(original);
  snapshot.players[guildId + ':' + scopedPlayer] = {
    discord_id: scopedPlayer,
    minecraft_nick: 'Scoped_Legacy',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z'
  };
  snapshot.players[unscopedPlayer] = {
    discord_id: unscopedPlayer,
    minecraft_nick: 'Unknown_Server',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z'
  };

  try {
    fs.writeFileSync(stateFile, JSON.stringify(snapshot, null, 2) + '\n');
    loadStore();
    const result = migrateLegacyPlayerRegistrations();

    assert.equal(result.migrated, 1);
    assert.ok(result.unscopedPreserved >= 1);
    assert.ok(fs.existsSync(result.backupPath));
    const backup = JSON.parse(fs.readFileSync(result.backupPath, 'utf8'));
    assert.equal(backup.players[guildId + ':' + scopedPlayer].guild_id, undefined);
    assert.equal(getPlayerRegistration(scopedPlayer, guildId).minecraft_nick, 'Scoped_Legacy');
    assert.equal(getPlayerRegistration(unscopedPlayer).minecraft_nick, 'Unknown_Server');
    assert.equal(getPlayerRegistration(unscopedPlayer, guildId), null);
    assert.equal(migrateLegacyPlayerRegistrations().migrated, 0);
  } finally {
    fs.writeFileSync(stateFile, original);
    loadStore();
  }
});
