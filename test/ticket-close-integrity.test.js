import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { loadStore, saveTicket, getTicket } from '../src/store.js';
import { archiveAndDeleteTicket } from '../src/tickets.js';
import { exportTicketTranscript } from '../src/transcripts.js';

loadStore();

const makeMessage = ({ id = 'message-1', content = 'Mensagem de teste', attachments = new Map() } = {}) => ({
  id,
  createdTimestamp: 1_700_000_000_000,
  author: { id: '100000000000000001', tag: 'Player#0001', username: 'Player', bot: false },
  content,
  embeds: [],
  reference: null,
  attachments
});

function makeMessageCollection(messages) {
  return new Map(messages.map(message => [message.id, message]));
}

function saveOpenTicket(channelId) {
  saveTicket({
    channelId,
    guildId: '200000000000000001',
    userId: '100000000000000001',
    type: 'support',
    status: 'open',
    createdAt: new Date(1_700_000_000_000).toISOString()
  });
}

test('falha ao excluir ticket mantém o registro aberto e não grava ticket_closed', async () => {
  const channelId = '300000000000000001';
  saveOpenTicket(channelId);
  const channel = {
    id: channelId,
    delete: async () => {
      const error = new Error('Missing Permissions');
      error.code = 50013;
      throw error;
    }
  };

  await assert.rejects(
    archiveAndDeleteTicket({ channel, closedById: '100000000000000002', closeDelaySeconds: 0 }),
    /Missing Permissions/
  );

  const ticket = getTicket(channelId);
  assert.equal(ticket.status, 'open');
  assert.equal((ticket.history || []).some(item => item.type === 'ticket_closed'), false);
});

test('ticket só recebe status fechado depois que Discord confirma a exclusão', async () => {
  const channelId = '300000000000000002';
  saveOpenTicket(channelId);
  let deleted = false;
  const channel = {
    id: channelId,
    delete: async () => { deleted = true; return true; }
  };

  await archiveAndDeleteTicket({ channel, closedById: '100000000000000003', closeDelaySeconds: 0 });

  assert.equal(deleted, true);
  const ticket = getTicket(channelId);
  assert.equal(ticket.status, 'closed');
  assert.ok(ticket.history.some(item => item.type === 'ticket_closed'));
});

test('canal já removido externamente é tratado como exclusão concluída', async () => {
  const channelId = '300000000000000003';
  saveOpenTicket(channelId);
  const channel = {
    id: channelId,
    delete: async () => {
      const error = new Error('Unknown Channel');
      error.code = 10003;
      throw error;
    }
  };

  await archiveAndDeleteTicket({ channel, closedById: '100000000000000004', closeDelaySeconds: 0 });
  assert.equal(getTicket(channelId).status, 'closed');
});

test('transcrição completa informa que pode ser arquivada com segurança', async () => {
  const channelId = '300000000000000004';
  const message = makeMessage();
  const reply = makeMessage({ id: 'message-2', content: 'Resposta da equipe' });
  let page = 0;
  const channel = {
    id: channelId,
    messages: {
      fetch: async () => {
        page += 1;
        return page === 1 ? makeMessageCollection([message, reply]) : makeMessageCollection([]);
      }
    }
  };
  const logsChannel = {
    id: 'logs',
    send: async () => ({ id: 'log-message-1' })
  };

  const result = await exportTicketTranscript({
    channel,
    ticket: {
      channelId,
      guildId: '200000000000000001',
      userId: '100000000000000001',
      type: 'support'
    },
    logsChannel,
    closedBy: { id: '100000000000000002', username: 'Admin' }
  });

  assert.equal(result.complete, true);
  assert.equal(result.truncated, false);
  assert.equal(result.transcriptTruncated, false);
  assert.equal(result.unarchivedAttachmentCount, 0);
  assert.ok(result.localTranscriptPath);
});

test('anexo que excede o limite marca a transcrição como incompleta', async () => {
  const channelId = '300000000000000005';
  const attachment = {
    name: 'arquivo-grande.zip',
    size: 9 * 1024 * 1024,
    url: 'https://cdn.discordapp.com/attachments/123/456/arquivo-grande.zip'
  };
  const message = makeMessage({ attachments: new Map([['attachment-1', attachment]]) });
  let page = 0;
  const channel = {
    id: channelId,
    messages: {
      fetch: async () => {
        page += 1;
        return page === 1 ? makeMessageCollection([message]) : makeMessageCollection([]);
      }
    }
  };
  const logsChannel = {
    id: 'logs',
    send: async () => ({ id: 'log-message-2' })
  };

  const result = await exportTicketTranscript({
    channel,
    ticket: {
      channelId,
      guildId: '200000000000000001',
      userId: '100000000000000001',
      type: 'support'
    },
    logsChannel,
    closedBy: { id: '100000000000000002', username: 'Admin' }
  });

  assert.equal(result.complete, false);
  assert.equal(result.unarchivedAttachmentCount, 1);
});


test('repetir exportação incompleta atualiza a mesma mensagem de auditoria, sem duplicar logs', async () => {
  const channelId = '300000000000000006';
  const attachment = {
    name: 'arquivo-grande.zip',
    size: 9 * 1024 * 1024,
    url: 'https://cdn.discordapp.com/attachments/123/456/arquivo-grande.zip'
  };
  const message = makeMessage({ attachments: new Map([['attachment-1', attachment]]) });
  let page = 0;
  const channel = {
    id: channelId,
    messages: {
      fetch: async options => {
        if (options?.before) return makeMessageCollection([]);
        page += 1;
        return makeMessageCollection([message]);
      }
    }
  };

  let sends = 0;
  let edits = 0;
  const savedMessages = new Map();
  const logsChannel = {
    id: 'logs',
    messages: {
      fetch: async id => savedMessages.get(id) || null
    },
    send: async payload => {
      sends += 1;
      const posted = {
        id: 'transcript-log-' + sends,
        edit: async nextPayload => { edits += 1; posted.payload = nextPayload; return posted; },
        payload
      };
      savedMessages.set(posted.id, posted);
      return posted;
    }
  };

  const first = await exportTicketTranscript({
    channel,
    ticket: {
      channelId,
      guildId: '200000000000000001',
      userId: '100000000000000001',
      type: 'support'
    },
    logsChannel,
    closedBy: { id: '100000000000000002', username: 'Admin' }
  });
  const second = await exportTicketTranscript({
    channel,
    ticket: {
      channelId,
      guildId: '200000000000000001',
      userId: '100000000000000001',
      type: 'support'
    },
    logsChannel,
    closedBy: { id: '100000000000000002', username: 'Admin' },
    previousExport: { logMessageId: first.logMessageId, attachmentGroupMessageIds: first.attachmentGroupMessageIds }
  });

  assert.equal(first.complete, false);
  assert.equal(second.complete, false);
  assert.equal(sends, 1, 'a nova tentativa deve editar a mensagem de transcrição existente');
  assert.equal(edits, 1);
  assert.equal(second.logMessageId, first.logMessageId);
});

test('repetir exportação completa reutiliza os lotes de anexos e a mensagem principal', async () => {
  const channelId = '300000000000000007';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(Buffer.from('file'), {
    status: 200,
    headers: { 'content-length': '4' }
  });

  try {
    const attachment = {
      name: 'comprovante.png',
      size: 4,
      url: 'https://cdn.discordapp.com/attachments/123/789/comprovante.png'
    };
    const message = makeMessage({ attachments: new Map([['attachment-1', attachment]]) });
    const channel = {
      id: channelId,
      messages: {
        fetch: async options => options?.before
          ? makeMessageCollection([])
          : makeMessageCollection([message])
      }
    };

    let sends = 0;
    let edits = 0;
    const savedMessages = new Map();
    const logsChannel = {
      id: 'logs',
      messages: {
        fetch: async id => savedMessages.get(id) || null
      },
      send: async payload => {
        sends += 1;
        const posted = {
          id: 'log-' + sends,
          edit: async nextPayload => { edits += 1; posted.payload = nextPayload; return posted; },
          payload
        };
        savedMessages.set(posted.id, posted);
        return posted;
      }
    };

    const first = await exportTicketTranscript({
      channel,
      ticket: {
        channelId,
        guildId: '200000000000000001',
        userId: '100000000000000001',
        type: 'support'
      },
      logsChannel,
      closedBy: { id: '100000000000000002', username: 'Admin' }
    });
    const second = await exportTicketTranscript({
      channel,
      ticket: {
        channelId,
        guildId: '200000000000000001',
        userId: '100000000000000001',
        type: 'support'
      },
      logsChannel,
      closedBy: { id: '100000000000000002', username: 'Admin' },
      previousExport: {
        logMessageId: first.logMessageId,
        attachmentGroupMessageIds: first.attachmentGroupMessageIds
      }
    });

    assert.equal(first.complete, true);
    assert.equal(second.complete, true);
    assert.equal(sends, 2, 'um lote de anexos e uma transcrição são publicados só uma vez');
    assert.equal(edits, 2, 'a nova tentativa substitui os dois registros existentes');
    assert.deepEqual(second.attachmentGroupMessageIds, first.attachmentGroupMessageIds);
    assert.equal(second.logMessageId, first.logMessageId);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('transcrição HTML organiza o histórico e neutraliza HTML enviado por usuários', async () => {
  const channelId = '300000000000000008';
  const message = makeMessage({
    content: '<script>alert("x")</script>\nConversa do jogador.'
  });
  const reply = makeMessage({ id: 'html-reply', content: 'Resposta da equipe.' });
  message.embeds = [{
    title: 'Comprovante <não confiável>',
    description: 'Detalhes do pedido',
    fields: [{ name: 'Situação', value: 'Em análise' }],
    url: 'javascript:alert(1)'
  }];
  let page = 0;
  const channel = {
    id: channelId,
    messages: {
      fetch: async () => {
        page += 1;
        return page === 1 ? makeMessageCollection([message, reply]) : makeMessageCollection([]);
      }
    }
  };
  const logsChannel = {
    id: 'logs',
    send: async payload => ({ id: 'html-transcript-log', payload })
  };

  const result = await exportTicketTranscript({
    channel,
    ticket: {
      channelId,
      guildId: '200000000000000001',
      userId: '100000000000000001',
      type: 'support',
      createdAt: new Date(1_700_000_000_000).toISOString()
    },
    logsChannel,
    closedBy: { id: '100000000000000002', username: 'Admin' }
  });

  const html = fs.readFileSync(result.localTranscriptPath, 'utf8');
  assert.match(result.localTranscriptPath, /\.html$/);
  assert.match(html, /Histórico do ticket/);
  assert.match(html, /Resumo do atendimento/);
  assert.match(html, /Conversa em ordem cronológica/);
  assert.match(html, /Dados técnicos/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /javascript:alert/);
  assert.equal(result.complete, true);
  assert.equal(result.includedMessageCount, 2);
});
