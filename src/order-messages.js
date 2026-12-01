import { updateTicket } from './store.js';

function isMissingMessage(error) {
  const code = Number(error?.code ?? error?.rawError?.code);
  return code === 10008 || code === 10003 || error?.status === 404;
}

export async function replaceOrderTicketMessage(channel, ticket, payload) {
  const messageId = String(ticket?.orderMessageId || '').trim();
  if (messageId && channel?.messages?.fetch) {
    try {
      const message = await channel.messages.fetch(messageId);
      await message.edit({
        ...payload,
        embeds: payload.embeds || [],
        attachments: [],
        allowedMentions: payload.allowedMentions || { users: [], roles: [] }
      });
      return message;
    } catch (error) {
      if (!isMissingMessage(error)) {
        // A missing original message is recoverable by posting one replacement.
        // Permission/network errors are not silently hidden.
        throw error;
      }
    }
  }

  const message = await channel.send(payload);
  if (ticket?.channelId && message?.id) {
    updateTicket(ticket.channelId, { orderMessageId: message.id });
  }
  return message;
}
