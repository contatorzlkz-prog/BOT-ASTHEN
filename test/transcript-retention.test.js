import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSkipShortTranscript } from '../src/transcripts.js';

test('ticket curto de suporte não gera transcrição', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support' },
    humanMessageCount: 1,
    attachmentCount: 0
  }), true);
});

test('pedido de loja com pouca conversa não gera transcrição vazia', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'shop' },
    humanMessageCount: 1,
    attachmentCount: 0
  }), true);
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'shop' },
    humanMessageCount: 0,
    attachmentCount: 0
  }), true);
});

test('anexo ou conversa com duas mensagens mantém transcrição', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support' },
    humanMessageCount: 1,
    attachmentCount: 1
  }), false);
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support' },
    humanMessageCount: 2,
    attachmentCount: 0
  }), false);
});

test('exportação anterior incompleta é retomada mesmo em ticket curto', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support' },
    humanMessageCount: 0,
    attachmentCount: 0,
    hasPreviousExport: true
  }), false);
});

test('registro de pedido ou decisão administrativa preserva transcrição curta', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support', orderStatus: 'approved' },
    humanMessageCount: 0,
    attachmentCount: 0
  }), false);
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support' },
    humanMessageCount: 0,
    attachmentCount: 0,
    hasImportantRecord: true
  }), false);
});

test('histórico administrativo preserva transcrição curta de atendimento', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support', history: [{ type: 'order_decision', decision: 'rejected' }] },
    humanMessageCount: 0,
    attachmentCount: 0
  }), false);
});

test('registro curto com evento de pagamento preserva a transcrição', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'shop', history: [{ type: 'payment_approved', decision: 'approved' }] },
    humanMessageCount: 0,
    attachmentCount: 0
  }), false);
});

test('marcador de transcrição ignorada não vira registro importante', () => {
  assert.equal(shouldSkipShortTranscript({
    ticket: { type: 'support', history: [{ type: 'transcript_skipped' }] },
    humanMessageCount: 1,
    attachmentCount: 0
  }), true);
});
