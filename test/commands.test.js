import test from 'node:test';
import assert from 'node:assert/strict';
import { commandDefinitions } from '../src/commands.js';

test('comandos administrativos usam nomes diretos sem o grupo admin', () => {
  const commands = commandDefinitions.map(command => command.toJSON());
  const byName = new Map(commands.map(command => [command.name, command]));

  assert.deepEqual(commands.map(command => command.name), [
    'registrar',
    'kit',
    'cupom',
    'videos',
    'backup',
    'minecraft'
  ]);
  assert.equal(byName.has('admin'), false);

  assert.deepEqual(byName.get('videos').options.map(option => option.name), ['publicar']);
  assert.deepEqual(byName.get('backup').options.map(option => option.name), ['status', 'criar']);
  assert.deepEqual(byName.get('minecraft').options.map(option => option.name), ['status']);

  assert.equal(byName.get('cupom').options?.length ?? 0, 0);

  assert.equal(byName.get('registrar').default_member_permissions, undefined);
  for (const name of ['kit', 'cupom', 'videos', 'backup', 'minecraft']) {
    assert.equal(byName.get(name).default_member_permissions, '8');
  }
});
