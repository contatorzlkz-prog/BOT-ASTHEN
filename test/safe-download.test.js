import test from 'node:test';
import assert from 'node:assert/strict';
import { readResponseBuffer } from '../src/safe-download.js';

test('lê resposta dentro do limite', async () => {
  const response = new Response(new Uint8Array([1, 2, 3, 4]));
  const buffer = await readResponseBuffer(response, 4);
  assert.deepEqual([...buffer], [1, 2, 3, 4]);
});

test('rejeita content-length acima do limite antes de carregar o corpo', async () => {
  const response = new Response(new Uint8Array([1]), {
    headers: { 'content-length': '1024' }
  });
  await assert.rejects(
    readResponseBuffer(response, 32),
    error => error instanceof RangeError && /limite de 32 bytes/.test(error.message)
  );
});

test('interrompe streaming que ultrapassa o limite mesmo sem content-length', async () => {
  let cancelled = false;
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      sent += 1;
      controller.enqueue(new Uint8Array(4));
    },
    cancel() {
      cancelled = true;
    }
  });
  const response = new Response(stream);
  await assert.rejects(
    readResponseBuffer(response, 8),
    error => error instanceof RangeError
  );
  assert.equal(cancelled, true);
});
