function hasOrderPanelTitle(message) {
  return message?.author?.bot === true
    && (message.embeds || []).some(embed =>
      String(embed?.title || '').startsWith('Pedido ·')
    );
}

export function isOrderStaffPanelMessage(message, ticket) {
  if (!hasOrderPanelTitle(message) || !ticket?.channelId || !ticket?.guildId) return false;
  const expectedFooter = 'ASTHEN · Painel interno · Pedido ' + ticket.channelId;
  const hasIdentityFooter = (message.embeds || []).some(embed =>
    String(embed?.footer?.text || '') === expectedFooter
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
