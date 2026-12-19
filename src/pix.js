import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export const PIX_KEY = String(process.env.PIX_KEY || '').trim();
export const PIX_QR_FILENAME = 'pix-keybytes.png';
export const PIX_QR_IMAGE_PATH = path.resolve(currentDir, '../assets', PIX_QR_FILENAME);

export function getPixKey() {
  if (!PIX_KEY) throw new Error('PIX_KEY não foi configurada no arquivo .env.');
  return PIX_KEY;
}
