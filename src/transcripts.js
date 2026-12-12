import fs from 'node:fs';
import path from 'node:path';
import { getStoreDataDir } from './store.js';

const MAX_MESSAGES = 5000;
const MAX_ARCHIVED_ATTACHMENTS = 40;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 40 * 1024 * 1024;
const MAX_TRANSCRIPT_BYTES = 7 * 1024 * 1024;
const UPLOAD_GROUP_COUNT = 5;
const UPLOAD_GROUP_BYTES = 16 * 1024 * 1024;
const TRANSCRIPT_TIME_ZONE = 'America/Campo_Grande';

function logSlowTranscriptStage(label, startedAt, context = '') {
  const elapsedMs = Date.now() - startedAt;
  if (elapsedMs >= 500) {
    console.warn('[Asthen Performance] Transcrição · ' + label + ' levou ' + elapsedMs + ' ms.' +
      (context ? ' ' + context : ''));
  }
}

function isMissingDiscordMessage(error) {
  const code = Number(error?.code ?? error?.rawError?.code);
  return code === 10008 || code === 10003 || error?.status === 404;
}

async function fetchPreviousLogMessage(logsChannel, messageId) {
  if (!messageId || typeof logsChannel?.messages?.fetch !== 'function') return null;
  try {
    return await logsChannel.messages.fetch(messageId);
  } catch (error) {
    if (isMissingDiscordMessage(error)) return null;
    throw error;
  }
}

async function sendOrReplaceLogMessage(logsChannel, previousMessageId, payload) {
  const previous = await fetchPreviousLogMessage(logsChannel, previousMessageId);
  if (previous) {
    await previous.edit({ ...payload, attachments: [] });
    return previous;
  }
  return logsChannel.send(payload);
}

function safeFileName(value) {
  const name = path.basename(String(value || 'anexo.bin'))
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 90);
  return name || 'anexo.bin';
}

function formatBytes(value) {
  const size = Number(value) || 0;
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
  return (size / (1024 * 1024)).toFixed(2) + ' MB';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function renderText(value) {
  const text = String(value ?? '');
  const pattern = /https?:\/\/[^\s<>"']+/gi;
  const parts = [];
  let cursor = 0;

  for (const match of text.matchAll(pattern)) {
    const raw = match[0];
    const start = match.index ?? 0;
    let link = raw;
    let trailing = '';
    while (/[.,!?;:)\]]$/.test(link)) {
      trailing = link.slice(-1) + trailing;
      link = link.slice(0, -1);
    }

    parts.push(escapeHtml(text.slice(cursor, start)));
    const href = safeHttpUrl(link);
    if (href) {
      parts.push('<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' +
        escapeHtml(link) + '</a>');
    } else {
      parts.push(escapeHtml(link));
    }
    parts.push(escapeHtml(trailing));
    cursor = start + raw.length;
  }

  parts.push(escapeHtml(text.slice(cursor)));
  return parts.join('').replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');
}

function formatDateTime(value) {
  if (value === null || value === undefined || value === '') return 'Não informado';
  const date = typeof value === 'number' ? new Date(value) : new Date(String(value));
  if (!Number.isFinite(date.getTime())) return 'Não informado';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: TRANSCRIPT_TIME_ZONE
  }).format(date);
}

function formatTicketType(value) {
  const type = String(value || '').toLowerCase();
  if (type === 'shop') return 'Compra / Loja';
  if (type === 'support') return 'Atendimento';
  if (type === 'registration') return 'Registro Minecraft';
  return type ? type.replace(/[_-]+/g, ' ') : 'Não informado';
}

function formatOrderStatus(value) {
  const status = String(value || '').toLowerCase();
  const labels = {
    approved: 'Aprovado',
    rejected: 'Recusado',
    cancelled: 'Cancelado',
    pending: 'Pendente',
    refunded: 'Reembolsado'
  };
  return labels[status] || (status ? status.replace(/[_-]+/g, ' ') : 'Não se aplica');
}

function renderAttachment(item) {
  const label = escapeHtml(item.name + ' (' + formatBytes(item.size) + ')');
  if (item.uploadUrl) {
    const href = safeHttpUrl(item.uploadUrl);
    return '<li>' + label + ' · ' +
      (href ? '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">Abrir anexo em #logs</a>' : 'enviado para #logs') +
      '</li>';
  }
  if (item.localPath) {
    return '<li>' + label + ' · cópia preservada no computador host; o envio para #logs não foi concluído</li>';
  }
  return '<li>' + label + ' · não arquivado: ' + escapeHtml(item.reason || 'motivo não informado') + '</li>';
}

function renderEmbed(embed) {
  const parts = [];
  if (embed.title) parts.push('<h4>' + renderText(embed.title) + '</h4>');
  if (embed.description) parts.push('<div class="embed-description">' + renderText(embed.description) + '</div>');

  if (Array.isArray(embed.fields) && embed.fields.length) {
    parts.push('<dl class="embed-fields">' + embed.fields.map(field =>
      '<div><dt>' + renderText(field.name || 'Campo') + '</dt><dd>' + renderText(field.value || '') + '</dd></div>'
    ).join('') + '</dl>');
  }

  if (embed.footer?.text) parts.push('<div class="embed-footer">' + renderText(embed.footer.text) + '</div>');
  const url = safeHttpUrl(embed.url);
  if (url) {
    parts.push('<div class="embed-link"><a href="' + escapeHtml(url) +
      '" target="_blank" rel="noopener noreferrer">Abrir link do embed</a></div>');
  }
  return '<section class="embed">' + parts.join('') + '</section>';
}

function renderMessageCard(message, attachmentResults) {
  const author = message.author?.tag || message.author?.username || 'Autor desconhecido';
  const authorId = message.author?.id || 'Não informado';
  const messageId = message.id || 'Não informado';
  const timestamp = formatDateTime(message.createdTimestamp || message.createdAt);
  const isBot = Boolean(message.author?.bot);
  const isAdmin = !isBot && Boolean(message.member?.permissions?.has?.(8n));
  const authorLabel = isBot ? '<span class="tag bot-tag">BOT</span>'
    : isAdmin ? '<span class="tag admin-tag">EQUIPE</span>' : '<span class="tag player-tag">JOGADOR</span>';
  const editedLabel = message.editedTimestamp ? '<span class="edited-label">editada</span>' : '';
  const body = message.content
    ? '<div class="message-content">' + renderText(message.content) + '</div>'
    : '<div class="message-content muted"><em>Mensagem sem texto.</em></div>';
  const embeds = (message.embeds || []).map(renderEmbed).join('');
  const attachmentList = attachmentResults.length
    ? '<section class="attachments"><h4>Anexos (' + attachmentResults.length + ')</h4><ul>' +
      attachmentResults.map(renderAttachment).join('') + '</ul></section>'
    : '';
  const reply = message.reference?.messageId
    ? '<div class="reply-note">Resposta a outra mensagem deste atendimento.</div>'
    : '';
  const technical = '<details class="technical"><summary>Dados técnicos</summary><dl>' +
    '<div><dt>ID do autor</dt><dd>' + escapeHtml(authorId) + '</dd></div>' +
    '<div><dt>ID da mensagem</dt><dd>' + escapeHtml(messageId) + '</dd></div>' +
    (message.reference?.messageId
      ? '<div><dt>Mensagem respondida</dt><dd>' + escapeHtml(message.reference.messageId) + '</dd></div>'
      : '') +
    '</dl></details>';

  const messageClass = isBot ? ' bot-message' : isAdmin ? ' admin-message' : ' player-message';
  return '<article class="message' + messageClass + '">' +
    '<header class="message-header"><div class="author">' + escapeHtml(author) + ' ' + authorLabel + '</div>' +
    '<div class="message-meta"><time>' + escapeHtml(timestamp) + '</time> ' + editedLabel + '</div></header>' +
    reply + body + embeds + attachmentList + technical + '</article>';
}

function buildTranscriptHtml({
  ticket,
  closedBy,
  closedAt,
  messageCards,
  totalMessages,
  omittedMessages,
  historyLimitReached,
  attachmentCount,
  uploadedAttachmentCount,
  unarchivedAttachmentCount,
  failedAttachmentUploadGroups,
  uploadedGroups,
  complete
}) {
  const warnings = [];
  if (historyLimitReached) {
    warnings.push('O histórico atingiu o limite de ' + MAX_MESSAGES.toLocaleString('pt-BR') +
      ' mensagens. Mensagens anteriores podem não estar incluídas.');
  }
  if (omittedMessages > 0) {
    warnings.push(omittedMessages.toLocaleString('pt-BR') +
      ' mensagens mais antigas foram omitidas para manter o arquivo dentro do limite de tamanho.');
  }
  if (unarchivedAttachmentCount > 0) {
    warnings.push(unarchivedAttachmentCount.toLocaleString('pt-BR') +
      ' anexos não puderam ser copiados para o arquivo.');
  }
  if (failedAttachmentUploadGroups > 0) {
    warnings.push('Um ou mais lotes de anexos não foram enviados ao Discord. Cópias locais disponíveis foram preservadas no computador host.');
  }

  const metadata = [
    ['Identificador do ticket', ticket.channelId],
    ['Tipo de atendimento', formatTicketType(ticket.type)],
    ['ID do cliente no Discord', ticket.userId || 'Não informado'],
    ['Criado em', formatDateTime(ticket.createdAt)],
    ['Fechado por', closedBy?.tag || closedBy?.username || closedBy?.id || 'Não informado'],
    ['Fechado em', formatDateTime(closedAt)],
    ['Situação do pedido', formatOrderStatus(ticket.orderStatus)],
    ['Kit', ticket.kitDisplayName || ticket.kitName || 'Não se aplica'],
    ['Valor', ticket.kitPrice || 'Não informado'],
    ['Mensagens incluídas', messageCards.length.toLocaleString('pt-BR') + ' de ' + totalMessages.toLocaleString('pt-BR')],
    ['Anexos enviados ao Discord', uploadedAttachmentCount + ' de ' + attachmentCount]
  ];
  const auditEvents = Array.isArray(ticket.history) ? ticket.history : [];
  const auditHtml = auditEvents.length
    ? '<section class="audit-records"><h2>Registros de pagamento e administração</h2>' +
      auditEvents.map(event => {
        const kind = String(event?.type || 'registro');
        const when = formatDateTime(event?.at);
        const details = Object.entries(event || {})
          .filter(([key]) => !['type', 'at', 'eventId'].includes(key))
          .map(([key, value]) => key + ': ' + (typeof value === 'string' ? value : JSON.stringify(value)))
          .join(' · ');
        return '<article class="audit-record"><strong>' + escapeHtml(kind) + '</strong>' +
          '<time>' + escapeHtml(when) + '</time><p>' + escapeHtml(details || 'Registro sem detalhes adicionais.') + '</p></article>';
      }).join('') + '</section>'
    : '';
  const metadataHtml = metadata.map(([label, value]) =>
    '<div class="meta-item"><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd></div>'
  ).join('');

  const warningHtml = warnings.length
    ? '<section class="notice"><strong>Observações sobre esta exportação</strong><ul>' +
      warnings.map(item => '<li>' + escapeHtml(item) + '</li>').join('') + '</ul></section>'
    : '';

  const attachmentGroupsHtml = uploadedGroups.length
    ? '<section class="file-groups"><h2>Arquivos anexados no Discord</h2><ul>' +
      uploadedGroups.map((url, index) => {
        const href = safeHttpUrl(url);
        return '<li>' + (href
          ? '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">Lote de anexos ' + (index + 1) + '</a>'
          : 'Lote de anexos ' + (index + 1)) + '</li>';
      }).join('') + '</ul></section>'
    : '';

  return '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light">' +
    '<title>ASTHEN · Histórico do ticket ' + escapeHtml(ticket.channelId) + '</title>' +
    '<style>' +
    ':root{font-family:Inter,Segoe UI,Arial,sans-serif;color:#20232b;background:#f4f5f8;font-synthesis:none;text-rendering:optimizeLegibility}' +
    '*{box-sizing:border-box}body{margin:0;padding:28px 16px 48px;background:#f4f5f8;line-height:1.55}' +
    '.container{max-width:980px;margin:0 auto}.hero,.summary,.message,.notice,.file-groups,.audit-records{background:#fff;border:1px solid #e2e4e9;border-radius:8px}' +
    '.hero{padding:24px 26px;border-top:4px solid #753389;margin-bottom:14px}.eyebrow{font-size:11px;font-weight:700;letter-spacing:.12em;color:#753389;text-transform:uppercase}' +
    'h1{font-size:25px;line-height:1.2;margin:7px 0 6px}h2{font-size:17px;margin:0 0 12px}.subtitle{color:#626a78;font-size:13px;margin:0}' +
    '.status{display:inline-block;margin-top:15px;padding:4px 9px;border-radius:4px;background:' + (complete ? '#edf7f0' : '#fff4e7') +
      ';color:' + (complete ? '#24663d' : '#8a5200') + ';font-size:12px;font-weight:700}' +
    '.summary{padding:20px 22px;margin-bottom:18px}.audit-records{padding:17px 20px;margin:0 0 16px}.audit-record{padding:10px 0;border-top:1px solid #eceef1}.audit-record:first-of-type{border-top:0}.audit-record time{float:right;color:#6d7480;font-size:11px}.audit-record p{margin:5px 0 0;font-size:12px;overflow-wrap:anywhere}.meta-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px 22px;margin:0}' +
    '.meta-item{min-width:0}.meta-item dt,.technical dt,.embed-fields dt{font-size:11px;color:#6d7480;font-weight:650;margin-bottom:2px}' +
    '.meta-item dd,.technical dd,.embed-fields dd{font-size:13px;margin:0;overflow-wrap:anywhere}.conversation-title{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:22px 2px 12px}' +
    '.counter{font-size:12px;color:#6d7480}.message{padding:15px 18px;margin:0 0 10px;border-left:3px solid #c9cbd2;overflow-wrap:anywhere}' +
    '.bot-message{border-left-color:#753389}.message-header{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:9px}' +
    '.author{font-size:14px;font-weight:700}.message-meta{font-size:11px;color:#6d7480;text-align:right;white-space:nowrap}.tag{display:inline-block;font-size:9px;padding:2px 5px;border-radius:3px;vertical-align:2px}' +
    '.bot-tag{color:#753389;background:#f3edf6}.admin-tag{color:#24558a;background:#eaf2fb}.player-tag{color:#46515f;background:#edf0f4}.admin-message{border-left-color:#3978b8}.player-message{border-left-color:#aeb5bf}.edited-label{color:#8a6b2d}.message-content{font-size:13px;line-height:1.65;overflow-wrap:anywhere}.message-content a,.embed a,.attachments a,.file-groups a{color:#623078;text-decoration:underline;text-underline-offset:2px}' +
    '.muted{color:#747b86}.reply-note{font-size:11px;color:#687080;margin:0 0 8px;padding-left:9px;border-left:2px solid #cdd1d8}' +
    '.embed{margin-top:10px;padding:11px 13px;background:#f8f8fa;border:1px solid #e8e9ed;border-left:3px solid #a7a0af;border-radius:5px}' +
    '.embed h4,.attachments h4{font-size:12px;margin:0 0 6px}.embed-description{font-size:12px}.embed-fields{margin:9px 0 0;display:grid;gap:8px}' +
    '.embed-fields dd{white-space:pre-wrap}.embed-footer{font-size:10px;color:#727987;margin-top:8px}.embed-link{font-size:11px;margin-top:8px}' +
    '.attachments{margin-top:11px}.attachments ul,.file-groups ul,.notice ul{padding-left:19px;margin:5px 0 0}.attachments li,.file-groups li,.notice li{font-size:12px;margin:3px 0;overflow-wrap:anywhere}' +
    '.technical{margin-top:11px;border-top:1px solid #eceef1;padding-top:7px;color:#737a86}.technical summary{cursor:pointer;font-size:11px}.technical dl{display:grid;gap:5px;margin:9px 0 0}' +
    '.notice{padding:14px 17px;margin:0 0 16px;border-left:3px solid #c58c36;background:#fffdf8}.notice strong{font-size:12px}.file-groups{padding:16px 18px;margin-top:18px}' +
    '.footer{font-size:11px;color:#7d8490;text-align:center;margin-top:20px}' +
    '@media(max-width:620px){body{padding:12px 9px 30px}.hero{padding:19px 17px}h1{font-size:21px}.summary{padding:16px}.meta-grid{grid-template-columns:1fr}.message{padding:13px}.message-header{display:block}.message-meta{text-align:left;margin-top:3px;white-space:normal}}' +
    '@media print{body{background:#fff;padding:0}.container{max-width:none}.hero,.summary,.message,.notice,.file-groups{break-inside:avoid;box-shadow:none}.message{break-inside:avoid}a{color:inherit}}' +
    '</style></head><body><main class="container">' +
    '<header class="hero"><div class="eyebrow">ASTHEN BOT · Registro de atendimento</div>' +
    '<h1>Histórico do ticket</h1><p class="subtitle">Resumo organizado da conversa, dos anexos e das decisões relacionadas a este atendimento.</p>' +
    '<span class="status">' + (complete ? 'Exportação completa' : 'Exportação parcial · ticket preservado') + '</span></header>' +
    '<section class="summary"><h2>Resumo do atendimento</h2><dl class="meta-grid">' + metadataHtml + '</dl></section>' +
    auditHtml + warningHtml +
    '<div class="conversation-title"><h2>Conversa em ordem cronológica</h2><span class="counter">' +
      messageCards.length.toLocaleString('pt-BR') + ' mensagem(ns)</span></div>' +
    '<section class="conversation">' + messageCards.join('') + '</section>' +
    attachmentGroupsHtml +
    '<footer class="footer">Arquivo gerado pelo ASTHEN BOT · Horários em Mato Grosso do Sul (America/Campo_Grande).</footer>' +
    '</main></body></html>';
}

async function fetchChannelMessages(channel) {
  const messages = new Map();
  let before;
  let truncated = false;
  while (messages.size < MAX_MESSAGES) {
    const options = { limit: 100 };
    if (before) options.before = before;
    const batch = await channel.messages.fetch(options);
    if (!batch.size) break;
    for (const message of batch.values()) messages.set(message.id, message);
    const oldest = [...batch.values()].reduce((a, b) =>
      a.createdTimestamp <= b.createdTimestamp ? a : b);
    before = oldest.id;
    if (batch.size < 100) break;
  }
  if (messages.size >= MAX_MESSAGES) truncated = true;
  return {
    messages: [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp),
    truncated
  };
}

async function downloadAttachment(attachment, destination, ticketId) {
  let url;
  try { url = new URL(attachment.url); } catch { return { ok: false, reason: 'URL inválida' }; }
  if (url.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) {
    return { ok: false, reason: 'host de anexo não permitido' };
  }
  if (Number(attachment.size) > MAX_ATTACHMENT_BYTES) return { ok: false, reason: 'maior que 8 MB' };

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    if (!response.ok) {
      const reason = 'download HTTP ' + response.status;
      console.warn('[Asthen Transcript] Não foi possível baixar o anexo "' + safeFileName(attachment.name) +
        '" do ticket ' + ticketId + ': ' + reason + '.');
      return { ok: false, reason };
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_ATTACHMENT_BYTES) return { ok: false, reason: 'maior que 8 MB' };
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > MAX_ATTACHMENT_BYTES) return { ok: false, reason: 'maior que 8 MB' };
    fs.writeFileSync(destination, data, { mode: 0o600 });
    if (process.platform !== 'win32') {
      try { fs.chmodSync(destination, 0o600); } catch {}
    }
    return { ok: true, bytes: data.length };
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT';
    const code = String(error?.code || '').slice(0, 40);
    const detail = String(error?.message || error || 'erro desconhecido').slice(0, 220);
    console.warn('[Asthen Transcript] Falha ao baixar o anexo "' + safeFileName(attachment.name) +
      '" do ticket ' + ticketId + (code ? ' (' + code + ')' : '') + ': ' + detail);
    return { ok: false, reason: timedOut ? 'tempo limite no download' : 'falha no download; confira o console' };
  }
}

function groupAttachments(items) {
  const groups = [];
  let group = [];
  let bytes = 0;
  for (const item of items) {
    if (!item.localPath) continue;
    if (group.length >= UPLOAD_GROUP_COUNT || bytes + item.size > UPLOAD_GROUP_BYTES) {
      if (group.length) groups.push(group);
      group = [];
      bytes = 0;
    }
    group.push(item);
    bytes += item.size;
  }
  if (group.length) groups.push(group);
  return groups;
}

export function shouldSkipShortTranscript({ ticket, humanMessageCount, attachmentCount, hasPreviousExport = false, hasImportantRecord = false }) {
  const history = Array.isArray(ticket?.history) ? ticket.history : [];
  const hasRelevantAudit = history.some(event =>
    /payment|order|coupon|delivery|decision|stock|admin/i.test(String(event?.type || ''))
  );
  const hasOrderOrAuditData = hasImportantRecord === true
    || Boolean(ticket?.orderStatus && ticket.orderStatus !== '')
    || hasRelevantAudit;
  return !hasOrderOrAuditData
    && Number(humanMessageCount) < 2
    && Number(attachmentCount) === 0
    && hasPreviousExport !== true;
}

export async function exportTicketTranscript({
  channel,
  ticket,
  logsChannel,
  closedBy,
  previousExport = null,
  onProgress = null
}) {
  if (!channel?.messages?.fetch || !ticket?.channelId || !logsChannel?.send) {
    throw new Error('Não foi possível preparar a exportação deste ticket.');
  }
  if (channel.id === logsChannel.id) throw new Error('O canal de logs não pode ser o próprio ticket.');

  const progress = {
    logMessageId: String(previousExport?.logMessageId || '').trim() || null,
    attachmentGroupMessageIds: Array.isArray(previousExport?.attachmentGroupMessageIds)
      ? [...previousExport.attachmentGroupMessageIds]
      : []
  };
  const persistProgress = async () => {
    if (typeof onProgress !== 'function') return;
    await onProgress({
      logMessageId: progress.logMessageId,
      attachmentGroupMessageIds: [...progress.attachmentGroupMessageIds],
      updatedAt: new Date().toISOString()
    });
  };

  const messageFetchStartedAt = Date.now();
  const { messages, truncated } = await fetchChannelMessages(channel);
  logSlowTranscriptStage('leitura do histórico do ticket', messageFetchStartedAt,
    'ticket ' + ticket.channelId + ' · ' + messages.length + ' mensagem(ns).');

  const attachmentCount = messages.reduce((total, message) => total + message.attachments.size, 0);
  const humanMessageCount = messages.filter(message => !message.author?.bot).length;
  const relevantMessageCount = messages.filter(message =>
    Boolean(String(message.content || '').trim())
    || (message.embeds?.length || 0) > 0
    || (message.attachments?.size || 0) > 0
  ).length;
  if (shouldSkipShortTranscript({
    ticket,
    humanMessageCount: relevantMessageCount < 2 ? relevantMessageCount : humanMessageCount,
    attachmentCount,
    hasPreviousExport: Boolean(progress.logMessageId),
    hasImportantRecord: Array.isArray(ticket.history) && ticket.history.some(event => /payment|order|coupon|delivery|decision|stock|admin/i.test(String(event?.type || '')))
  })) {
    return {
      skipped: true,
      reason: 'conversa_curta',
      complete: false,
      messageCount: messages.length,
      humanMessageCount,
      attachmentCount,
      exportedAt: new Date().toISOString()
    };
  }

  const archiveDir = path.join(getStoreDataDir(), 'archives', String(ticket.guildId), String(ticket.channelId));
  fs.mkdirSync(archiveDir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(archiveDir, 0o700); } catch {}
  }

  const allAttachments = [];
  let attachmentIndex = 0;
  let totalArchivedBytes = 0;
  let attachmentDownloadMs = 0;
  for (const message of messages) {
    for (const attachment of message.attachments.values()) {
      attachmentIndex += 1;
      const item = {
        name: safeFileName(attachment.name),
        size: Number(attachment.size) || 0,
        url: attachment.url,
        localPath: null,
        uploadUrl: null,
        reason: null
      };
      if (attachmentIndex > MAX_ARCHIVED_ATTACHMENTS) {
        item.reason = 'limite de ' + MAX_ARCHIVED_ATTACHMENTS + ' anexos por ticket';
      } else if (totalArchivedBytes + item.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        item.reason = 'limite total de 40 MB por ticket';
      } else {
        const fileName = String(attachmentIndex).padStart(3, '0') + '-' + item.name;
        const target = path.join(archiveDir, fileName);
        const downloadStartedAt = Date.now();
        const result = await downloadAttachment(attachment, target, ticket.channelId);
        attachmentDownloadMs += Date.now() - downloadStartedAt;
        if (result.ok && totalArchivedBytes + result.bytes <= MAX_TOTAL_ATTACHMENT_BYTES) {
          item.localPath = target;
          item.size = result.bytes;
          totalArchivedBytes += result.bytes;
        } else if (result.ok) {
          fs.rmSync(target, { force: true });
          item.reason = 'limite total de 40 MB por ticket';
        } else {
          item.reason = result.reason;
        }
      }
      allAttachments.push({ messageId: message.id, item });
    }
  }
  if (attachmentDownloadMs >= 500) {
    console.warn('[Asthen Performance] Transcrição · download de anexos levou ' +
      attachmentDownloadMs + ' ms. ticket ' + ticket.channelId + ' · ' + attachmentIndex + ' anexo(s).');
  }

  const uploadedGroups = [];
  let failedAttachmentUploadGroups = 0;
  const localItems = allAttachments.filter(entry => entry.item.localPath).map(entry => entry.item);
  const attachmentGroups = groupAttachments(localItems);
  for (const [index, group] of attachmentGroups.entries()) {
    const previousMessageId = progress.attachmentGroupMessageIds[index] || null;
    const uploadStartedAt = Date.now();
    try {
      const uploaded = await sendOrReplaceLogMessage(logsChannel, previousMessageId, {
        content: 'Anexos arquivados do ticket ' + ticket.channelId +
          ' · lote ' + (index + 1) + '/' + attachmentGroups.length,
        files: group.map(item => ({ attachment: item.localPath, name: path.basename(item.localPath) })),
        allowedMentions: { parse: [] }
      });
      const link = 'https://discord.com/channels/' + ticket.guildId + '/' + logsChannel.id + '/' + uploaded.id;
      for (const item of group) item.uploadUrl = link;
      uploadedGroups.push(link);
      progress.attachmentGroupMessageIds[index] = uploaded.id;
      await persistProgress();
    } catch (error) {
      failedAttachmentUploadGroups += 1;
      for (const item of group) item.reason = 'upload no Discord falhou';
      console.warn('[Asthen Transcript] Anexos mantidos no arquivo local, mas não enviados aos logs:', error.message);
    } finally {
      logSlowTranscriptStage('upload de lote de anexos', uploadStartedAt,
        'ticket ' + ticket.channelId + ' · lote ' + (index + 1) + '/' + attachmentGroups.length + '.');
    }
  }

  // If a retry needs fewer attachment batches, clear obsolete batches rather than
  // leaving stale files or generating another set of audit messages.
  for (let index = attachmentGroups.length; index < progress.attachmentGroupMessageIds.length; index += 1) {
    const previousMessageId = progress.attachmentGroupMessageIds[index];
    if (!previousMessageId) continue;
    try {
      const previous = await fetchPreviousLogMessage(logsChannel, previousMessageId);
      if (previous) {
        await previous.edit({
          content: 'Os anexos deste lote foram consolidados em uma nova exportação do ticket ' + ticket.channelId + '.',
          attachments: [],
          files: [],
          allowedMentions: { parse: [] }
        });
      }
      progress.attachmentGroupMessageIds[index] = null;
      await persistProgress();
    } catch (error) {
      failedAttachmentUploadGroups += 1;
      console.warn('[Asthen Transcript] Não foi possível limpar um lote antigo de anexos:', error.message);
    }
  }

  const attachmentByMessage = new Map();
  for (const entry of allAttachments) {
    if (!attachmentByMessage.has(entry.messageId)) attachmentByMessage.set(entry.messageId, []);
    attachmentByMessage.get(entry.messageId).push(entry.item);
  }

  const closedAt = new Date().toISOString();
  const unarchivedAttachmentCount = allAttachments.filter(entry => !entry.item.localPath).length;
  const uploadedAttachmentCount = localItems.filter(item => item.uploadUrl).length;
  const completeWithoutSizeLimit = !truncated
    && unarchivedAttachmentCount === 0
    && failedAttachmentUploadGroups === 0;

  const messageCards = messages.map(message =>
    renderMessageCard(message, attachmentByMessage.get(message.id) || [])
  );
  const renderFrom = startIndex => buildTranscriptHtml({
    ticket,
    closedBy,
    closedAt,
    messageCards: messageCards.slice(startIndex),
    totalMessages: messages.length,
    omittedMessages: startIndex,
    historyLimitReached: truncated,
    attachmentCount: allAttachments.length,
    uploadedAttachmentCount,
    unarchivedAttachmentCount,
    failedAttachmentUploadGroups,
    uploadedGroups,
    complete: completeWithoutSizeLimit && startIndex === 0
  });

  let transcript = renderFrom(0);
  let transcriptTruncated = false;
  let omittedMessages = 0;
  if (Buffer.byteLength(transcript, 'utf8') > MAX_TRANSCRIPT_BYTES) {
    let low = 1;
    let high = messages.length;
    let bestStart = -1;

    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const candidate = renderFrom(middle);
      if (Buffer.byteLength(candidate, 'utf8') <= MAX_TRANSCRIPT_BYTES) {
        bestStart = middle;
        transcript = candidate;
        high = middle - 1;
      } else {
        low = middle + 1;
      }
    }

    if (bestStart < 0) {
      throw new Error('O resumo e os metadados do ticket excederam o limite de tamanho da transcrição.');
    }
    omittedMessages = bestStart;
    transcriptTruncated = omittedMessages > 0;
  }

  // Re-render once with the accurate omission count for the exported message.
  if (transcriptTruncated) {
    transcript = renderFrom(omittedMessages);
  }

  const buffer = Buffer.from(transcript, 'utf8');
  const filename = 'ticket-' + ticket.channelId + '.html';
  const localTranscript = path.join(archiveDir, filename);
  fs.writeFileSync(localTranscript, buffer, { mode: 0o600 });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(localTranscript, 0o600); } catch {}
  }

  const complete = completeWithoutSizeLimit && !transcriptTruncated;
  const includedMessageCount = messages.length - omittedMessages;
  const summaryUploadStartedAt = Date.now();
  let posted;
  try {
    posted = await sendOrReplaceLogMessage(logsChannel, progress.logMessageId, {
      content: 'Transcrição ' + (complete ? 'completa' : 'parcial') +
        ' arquivada · ticket ' + ticket.channelId + ' · ' + includedMessageCount +
        ' de ' + messages.length + ' mensagens incluídas · ' + uploadedAttachmentCount + '/' + allAttachments.length + ' anexo(s) enviados.',
      embeds: [{
        color: 0x753389,
        title: 'Histórico do atendimento',
        description: complete
          ? 'O arquivo HTML abaixo contém o histórico organizado em ordem cronológica.'
          : 'A exportação tem pendências. O canal do ticket será mantido aberto até a exportação ficar completa.',
        fields: [
          { name: 'Tipo', value: formatTicketType(ticket.type), inline: true },
          { name: 'Mensagens', value: includedMessageCount + '/' + messages.length, inline: true },
          { name: 'Anexos', value: uploadedAttachmentCount + '/' + allAttachments.length, inline: true }
        ],
        footer: { text: 'ASTHEN BOT · Histórico de tickets' }
      }],
      files: [{ attachment: buffer, name: filename }],
      allowedMentions: { parse: [] }
    });
  } finally {
    logSlowTranscriptStage('envio da transcrição para #logs', summaryUploadStartedAt,
      'ticket ' + ticket.channelId + '.');
  }
  progress.logMessageId = posted.id;
  await persistProgress();

  return {
    exportedAt: closedAt,
    logMessageId: posted.id,
    attachmentGroupMessageIds: [...progress.attachmentGroupMessageIds],
    messageCount: messages.length,
    includedMessageCount,
    attachmentCount: allAttachments.length,
    archivedAttachmentCount: uploadedAttachmentCount,
    localAttachmentCount: localItems.length,
    unarchivedAttachmentCount,
    failedAttachmentUploadGroups,
    truncated,
    transcriptTruncated,
    complete,
    localTranscriptPath: localTranscript
  };
}
