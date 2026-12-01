import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPendingDelivery,
  isSuccessfulDelivery,
  requiresDeliveredItemRemoval
} from '../src/delivery-status.js';

test('aliases antigos e novos de sucesso compartilham o mesmo tratamento', () => {
  for (const status of ['KIT_DELIVERED', 'SUCCESS', 'OK']) {
    assert.equal(isSuccessfulDelivery(status), true, status);
    assert.equal(requiresDeliveredItemRemoval(status), true, status);
    assert.equal(isPendingDelivery(status), false, status);
  }
});

test('aliases de pendência bloqueiam estorno até a resolução no Minecraft', () => {
  for (const status of ['KIT_PENDING', 'PENDING']) {
    assert.equal(isPendingDelivery(status), true, status);
    assert.equal(isSuccessfulDelivery(status), false, status);
    assert.equal(requiresDeliveredItemRemoval(status), false, status);
  }
});

test('resultados finais de falha não são tratados como sucesso ou pendência', () => {
  for (const status of ['PLAYER_OFFLINE', 'INVENTORY_FULL', 'ALREADY_OWNED', 'TIMEOUT']) {
    assert.equal(isSuccessfulDelivery(status), false, status);
    assert.equal(isPendingDelivery(status), false, status);
    assert.equal(requiresDeliveredItemRemoval(status), false, status);
  }
});
