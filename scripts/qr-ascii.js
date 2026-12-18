import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

const payloadFile = config.qrPayloadFile || path.resolve(process.cwd(), 'data/runtime/qr-payload.txt');
const outputFile = path.resolve(process.cwd(), 'data/runtime/qr-live.txt');
const watch = process.argv.includes('--watch');
const mono = process.argv.includes('--mono');

const { default: QRCode } = await import('qrcode');

function renderMono(payload) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'L' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const margin = 4;
  const lines = [];
  for (let row = -margin; row < size + margin; row += 1) {
    let line = '';
    for (let col = -margin; col < size + margin; col += 1) {
      const inRange = row >= 0 && row < size && col >= 0 && col < size;
      const dark = inRange && data[row * size + col];
      line += dark ? '##' : '  ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

async function update() {
  if (!fs.existsSync(payloadFile)) return;
  const payload = fs.readFileSync(payloadFile, 'utf8').trim();
  if (!payload) return;
  const text = mono
    ? renderMono(payload)
    : await QRCode.toString(payload, { type: 'terminal', small: true, errorCorrectionLevel: 'L' });
  fs.writeFileSync(outputFile, `${text}\n`);
  if (!watch) console.log(text);
}

await update();

if (watch) {
  setInterval(() => {
    update().catch(() => {});
  }, 1500);
}
