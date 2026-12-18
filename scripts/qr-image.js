import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

const payloadFile = config.qrPayloadFile || path.resolve(process.cwd(), 'data/runtime/qr-payload.txt');
const outputFile = path.resolve(process.cwd(), 'data/runtime/qr-latest.png');

if (!fs.existsSync(payloadFile)) {
  console.error(`Payload do QR não encontrado: ${payloadFile}`);
  process.exit(1);
}

const payload = fs.readFileSync(payloadFile, 'utf8').trim();
if (!payload) {
  console.error('Payload do QR está vazio.');
  process.exit(1);
}

const { default: QRCode } = await import('qrcode');
await QRCode.toFile(outputFile, payload, { width: 700, margin: 2, errorCorrectionLevel: 'L' });
console.log(`QR gerado: ${outputFile}`);
