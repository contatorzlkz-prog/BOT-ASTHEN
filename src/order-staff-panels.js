function hasOrderPanelTitle(message) {
  return message?.author?.bot === true
    && (message.embeds || []).some(embed =>
      String(embed?.title || '').startsWith('Pedido ·')
    );
}

export function isOrderStaffPanelMessage(message, ticket) {
  if (!hasOrderPanelTitle(message) || !ticket?.channelId || !ticket?.guildId) return false;
  const expectedFooters = new Set([
    'Pedido ' + ticket.channelId,
    'ASTHEN · Painel interno · Pedido ' + ticket.channelId
  ]);
  const hasIdentityFooter = (message.embeds || []).some(embed =>
    expectedFooters.has(String(embed?.footer?.text || ''))
  );
  if (hasIdentityFooter) return true;
  const expectedUrl = 'https://discord.com/channels/' + ticket.guildId + '/' + ticket.channelId;
  return (message.components || []).some(row =>
    (row.components || []).some(component => component.url === expectedUrl)
  );
}

export function isStoredOrderStaffPanelMessage(message, ticket) {
  return isOrderStaffPanelMessage(message, ticket);
}
