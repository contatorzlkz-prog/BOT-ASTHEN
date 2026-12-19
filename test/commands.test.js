import test from 'node:test';
import assert from 'node:assert/strict';
import { commandDefinitions } from '../src/commands.js';

test('registra somente os comandos administrativos ativos', () => {
  const commands = commandDefinitions.map(command => command.toJSON());
  const byName = new Map(commands.map(command => [command.name, command]));

  assert.deepEqual(commands.map(command => command.name), ['kit', 'backup', 'minecraft']);
  assert.equal(byName.has('admin'), false);

  assert.deepEqual(byName.get('kit').options.map(option => option.name), ['configurar']);
  assert.deepEqual(byName.get('backup').options.map(option => option.name), ['status', 'criar']);
  assert.deepEqual(byName.get('minecraft').options.map(option => option.name), ['status']);

  for (const name of ['kit', 'backup', 'minecraft']) {
    assert.equal(byName.get(name).default_member_permissions, '8');
  }
});
