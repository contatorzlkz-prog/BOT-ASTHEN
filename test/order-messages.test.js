import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceOrderTicketMessage } from '../src/order-messages.js';

test('edita o cartão Pix antigo em vez de enviar uma segunda mensagem', async () => {
  let sent = false;
  let editPayload = null;
  const original = {
    id: 'old-order-message',
    author: { bot: true },
    embeds: [{ title: 'Pagamento · Kit Neth OP' }],
    components: [],
    async edit(payload) {
      editPayload = payload;
      return this;
    }
  };
  const channel = {
    messages: {
      async fetch(arg) {
        if (typeof arg === 'string') throw Object.assign(new Error('Unknown Message'), { code: 10008 });
        return new Map([[original.id, original]]);
      }
    },
    async send() {
      sent = true;
      return { id: 'new-message' };
    }
  };

  const result = await replaceOrderTicketMessage(channel, {
    channelId: '123456789012345678'
  }, {
    content: 'Kit entregue.',
    components: [],
    allowedMentions: { users: [], roles: [] }
  });

  assert.equal(result.id, 'old-order-message');
  assert.equal(sent, false);
  assert.equal(editPayload.content, 'Kit entregue.');
  assert.deepEqual(editPayload.embeds, []);
  assert.deepEqual(editPayload.attachments, []);
});
