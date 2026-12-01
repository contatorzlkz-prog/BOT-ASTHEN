import test from 'node:test';
import assert from 'node:assert/strict';
import { isPermanentBackpackProduct } from '../src/products.js';

test('reconhece a mochila permanente pelos nomes sincronizados do plugin', () => {
  assert.equal(isPermanentBackpackProduct('mochila'), true);
  assert.equal(isPermanentBackpackProduct('Mochila Permanente'), true);
  assert.equal(isPermanentBackpackProduct({ name: 'mochila', displayName: 'Mochila' }), true);
  assert.equal(isPermanentBackpackProduct({ kitName: 'Mochila', kitDisplayName: 'Mochila Permanente' }), true);
});

test('não classifica kits comuns como mochila permanente', () => {
  assert.equal(isPermanentBackpackProduct('Kit_Ferro'), false);
  assert.equal(isPermanentBackpackProduct('espada'), false);
  assert.equal(isPermanentBackpackProduct({ name: 'Kit_Ferro', displayName: 'Kit Ferro' }), false);
});
