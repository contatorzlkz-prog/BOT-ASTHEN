import { updateTicket } from './store.js';

function isMissingMessage(error) {
  const code = Number(error?.code ?? error?.rawError?.code);
  return code === 10008 || code === 10003 || error?.status === 404;
}

export function isOrderPaymentMessage(message) {
  if (!message?.author?.bot) return false;
  return (message.embeds || []).some(embed =>
    String(embed?.title || '').startsWith('Pagamento ·')
  ) || (message.components || []).some(row =>
    (row.components || []).some(component =>
      String(component.customId || component.custom_id || '').startsWith('order:approve')
    )
  );
}

export async function findOrderTicketMessage(channel, ticket) {
  let message = null;
  const messageId = String(ticket?.orderMessageId || '').trim();
  if (messageId && channel?.messages?.fetch) {
    try {
      message = await channel.messages.fetch(messageId);
      if (!isOrderPaymentMessage(message)) message = null;
    } catch (error) {
      if (!isMissingMessage(error)) throw error;
    }
  }
  if (!message && channel?.messages?.fetch) {
    const recent = await channel.messages.fetch({ limit: 50 });
    message = Array.from(recent.values()).find(isOrderPaymentMessage) || null;
    if (message?.id && ticket?.channelId && message.id !== ticket.orderMessageId) {
      updateTicket(ticket.channelId, { orderMessageId: message.id });
    }
  }
  return message;
}

export async function replaceOrderTicketMessage(channel, ticket, payload) {
  const message = await findOrderTicketMessage(channel, ticket);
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
  if (ticket?.channelId && sent?.id) updateTicket(ticket.channelId, { orderMessageId: sent.id });
  return sent;
}
