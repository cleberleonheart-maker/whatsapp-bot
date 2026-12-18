import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

const payloadFile = config.qrPayloadFile || path.resolve(process.cwd(), 'data/runtime/qr-payload.txt');
const outputFile = path.resolve(process.cwd(), 'data/runtime/qr-latest.png');
const intervalMs = Number(process.env.QR_WATCH_INTERVAL_MS || 5000);

const { default: QRCode } = await import('qrcode');

let lastPayload = '';

async function render() {
  if (!fs.existsSync(payloadFile)) return;
  const payload = fs.readFileSync(payloadFile, 'utf8').trim();
  if (!payload || payload === lastPayload) return;
  lastPayload = payload;
  const tmpFile = `${outputFile}.${process.pid}.tmp`;
  try {
    await QRCode.toFile(tmpFile, payload, { width: 700, margin: 2, errorCorrectionLevel: 'L' });
    fs.renameSync(tmpFile, outputFile);
  } catch {
    try {
      fs.rmSync(tmpFile, { force: true });
    } catch {}
  }
}

await render();
setInterval(() => {
  render().catch(() => {});
}, intervalMs);
