import { updateTicket } from './store.js';

function isMissingMessage(error) {
  const code = Number(error?.code ?? error?.rawError?.code);
  return code === 10008 || code === 10003 || error?.status === 404;
}

function isOrderPaymentMessage(message) {
  if (!message?.author?.bot) return false;
  return (message.embeds || []).some(embed =>
    String(embed?.title || '').startsWith('Pagamento ·')
  ) || (message.components || []).some(row =>
    (row.components || []).some(component =>
      component.customId === 'order:approve'
    )
  );
}

export async function replaceOrderTicketMessage(channel, ticket, payload) {
  let message = null;
  const messageId = String(ticket?.orderMessageId || '').trim();

  if (messageId && channel?.messages?.fetch) {
    try {
      message = await channel.messages.fetch(messageId);
    } catch (error) {
      if (!isMissingMessage(error)) throw error;
    }
  }

  // Older open tickets do not have orderMessageId yet. Find their original
  // payment card so the first post-upgrade result edits it instead of duplicating it.
  if (!message && channel?.messages?.fetch) {
    const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    message = recent?.find(isOrderPaymentMessage) || null;
    if (message?.id && ticket?.channelId) {
      updateTicket(ticket.channelId, { orderMessageId: message.id });
    }
  }

  if (message) {
    await message.edit({
      ...payload,
      embeds: payload.embeds || [],
      attachments: [],
      allowedMentions: payload.allowedMentions || { users: [], roles: [] }
    });
    return message;
  }

  const sent = await channel.send(payload);
  if (ticket?.channelId && sent?.id) {
    updateTicket(ticket.channelId, { orderMessageId: sent.id });
  }
  return sent;
}

/**
 * Find an idempotency marker anywhere in a channel's history.
 * Full pagination is intentional: a retry after a long outage must not post a
 * duplicate just because the original audit message is older than the newest
 * 100 messages.
 */
export async function findMessageByEmbedFooter(channel, marker) {
  if (!marker) throw new Error('Marcador de mensagem ausente.');
  if (!channel?.messages?.fetch) {
    throw new Error('O bot precisa de Ler histórico de mensagens para verificar marcadores.');
  }

  let before;
  while (true) {
    const options = { limit: 100 };
    if (before) options.before = before;
    const batch = await channel.messages.fetch(options);
    const messages = [...(batch?.values?.() || [])];
    const found = messages.find(message =>
      (message.embeds || []).some(embed => embed.footer?.text === marker)
    );
    if (found) return found;
    if (messages.length < 100) return null;

    const oldest = messages[messages.length - 1];
    if (!oldest?.id || oldest.id === before) return null;
    before = oldest.id;
  }
}
