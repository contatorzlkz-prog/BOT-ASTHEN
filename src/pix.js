export const PIX_KEY = String(process.env.PIX_KEY || '').trim();

export function getPixKey() {
  if (!PIX_KEY) throw new Error('PIX_KEY não foi configurada no arquivo .env.');
  return PIX_KEY;
}

function field(id, value) {
  const text = String(value);
  return id + String(text.length).padStart(2, '0') + text;
}

function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function makePixPayload(amountCents) {
  const key = getPixKey();
  const amount = Number(amountCents);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Valor Pix inválido.');
  const merchantAccount = field('00', 'br.gov.bcb.pix') + field('01', key);
  const amountText = (amount / 100).toFixed(2);
  const payload = [
    field('00', '01'),
    field('01', '12'),
    field('26', merchantAccount),
    field('52', '0000'),
    field('53', '986'),
    field('54', amountText),
    field('58', 'BR'),
    field('59', 'COIN MC'),
    field('60', 'BRASILIA'),
    field('62', field('05', 'COINMC')),
    '6304'
  ].join('');
  return payload + crc16(payload);
}

export function getPixQrUrl(amountCents) {
  const payload = makePixPayload(amountCents);
  return 'https://api.qrserver.com/v1/create-qr-code/?size=320x320&format=png&data=' + encodeURIComponent(payload);
}
