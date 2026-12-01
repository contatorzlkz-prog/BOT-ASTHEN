import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDeliveryDelivered,
  isDeliveryPending,
  isFinalDeliveryOutcome,
  isRetryableFinalDeliveryFailure
} from '../src/delivery-status.js';

test('trata SUCCESS e OK como entrega concluída', () => {
  for (const status of ['KIT_DELIVERED', 'SUCCESS', 'OK']) {
    assert.equal(isDeliveryDelivered(status), true);
    assert.equal(isDeliveryPending(status), false);
  }
});

test('trata PENDING e KIT_PENDING como pendência não repetível', () => {
  for (const status of ['KIT_PENDING', 'PENDING']) {
    assert.equal(isDeliveryPending(status), true);
    assert.equal(isDeliveryDelivered(status), false);
    assert.equal(isFinalDeliveryOutcome(status), true);
  }
});

test('reconhece apenas falhas finais recuperáveis para uma nova tentativa', () => {
  assert.equal(isRetryableFinalDeliveryFailure('INVENTORY_FULL'), true);
  assert.equal(isRetryableFinalDeliveryFailure('PLAYER_OFFLINE'), true);
  assert.equal(isRetryableFinalDeliveryFailure('ALREADY_OWNED'), false);
  assert.equal(isRetryableFinalDeliveryFailure('TIMEOUT'), false);
  assert.equal(isFinalDeliveryOutcome('ALREADY_OWNED'), true);
});

test('a comparação de status ignora espaços e caixa', () => {
  assert.equal(isDeliveryDelivered(' success '), true);
  assert.equal(isDeliveryPending('pending'), true);
});
