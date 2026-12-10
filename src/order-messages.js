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
    // Não confunda falta de permissão ou falha de rede com ausência do cartão antigo.
    // Se o histórico não puder ser lido, propague o erro em vez de criar uma mensagem duplicada.
    const recent = await channel.messages.fetch({ limit: 50 });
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
