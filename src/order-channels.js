import { randomUUID } from 'node:crypto';

export async function getRequiredOrdersChannel(guild, channelId, fetchTextChannel, logger = console) {
  try {
    return await fetchTextChannel(guild, channelId);
  } catch (error) {
    logger.error?.('[Asthen] Não foi possível consultar #pedidos: ' + (error?.message || error));
    return null;
  }
}

export async function getOptionalBuyerAnnouncementChannel(guild, channelId, fetchTextChannel, logger = console) {
  if (!channelId) {
    logger.warn?.('[Asthen] #compradores não está configurado; a aprovação continuará sem anúncio público.');
    return null;
  }
  try {
    const channel = await fetchTextChannel(guild, channelId);
    if (!channel) logger.warn?.('[Asthen] #compradores está indisponível; a aprovação continuará sem anúncio público.');
    return channel || null;
  } catch (error) {
    logger.warn?.('[Asthen] Falha ao consultar #compradores; a aprovação continuará sem anúncio público: ' + (error?.message || error));
    return null;
  }
}

export async function publishBuyerAnnouncement(channel, ticket, makeBuyerAnnouncement, logger = console) {
  if (!channel) return false;
  try {
    await channel.send({
      embeds: [makeBuyerAnnouncement(ticket)],
      allowedMentions: { users: ticket?.userId ? [ticket.userId] : [], roles: [] }
    });
    return true;
  } catch (error) {
    logger.warn?.('[Asthen] A compra foi aprovada, mas o anúncio em #compradores falhou: ' + (error?.message || error));
    return false;
  }
}

export async function publishRequiredOrderEntry(channel, payload, logger = console) {
  if (!channel) return false;
  try {
    await channel.send(payload);
    return true;
  } catch (error) {
    logger.error?.('[Asthen] Não foi possível gravar o registro em #pedidos: ' + (error?.message || error));
    return false;
  }
}

export function createOrderDecisionGuard() {
  const active = new Set();
  return {
    acquire(key) {
      const id = String(key || '');
      if (!id || active.has(id)) return null;
      active.add(id);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active.delete(id);
      };
    },
    has(key) {
      return active.has(String(key || ''));
    }
  };
}

export function createStockReservationId(ticketChannelId, attemptId = randomUUID()) {
  const ticketId = String(ticketChannelId || '').trim();
  const attempt = String(attemptId || '').trim();
  if (!ticketId || !attempt) throw new TypeError('Ticket e identificador da tentativa são obrigatórios.');
  return 'ticket-' + ticketId + '-' + attempt;
}
