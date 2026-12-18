import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { config } from '../src/config.js';

const root = path.resolve(process.cwd(), 'data/runtime');
const port = Number(process.env.QR_HTTP_PORT || 8099);
const payloadFile = config.qrPayloadFile || path.join(root, 'qr-payload.txt');
const qrFile = path.join(root, 'qr-latest.png');
let cachedPayload = '';

async function renderQr(payload) {
  const { default: QRCode } = await import('qrcode');
  const tmpFile = `${qrFile}.${process.pid}.tmp`;
  await QRCode.toFile(tmpFile, payload, { width: 700, margin: 2, errorCorrectionLevel: 'L' });
  fs.renameSync(tmpFile, qrFile);
}

http
  .createServer(async (req, res) => {
    const name = path.basename(req.url.split('?')[0] || '');
    console.log(`${new Date().toISOString()} ${req.method} ${req.url} -> ${name}`);
    if (!name) {
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>QR Fenix</title><style>body{background:#111;color:#eee;font-family:sans-serif;text-align:center;margin:0;padding:24px}img{width:min(90vw,520px);background:#fff;padding:12px;border-radius:12px}p{font-size:18px}</style></head><body><p>Escaneie com o WhatsApp &rarr; Aparelhos conectados &rarr; Conectar aparelho</p><img src="/qr-latest.png?t=${Date.now()}" alt="QR"></body></html>`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(html);
      return;
    }
    if (!name.endsWith('.png')) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const payload = fs.existsSync(payloadFile) ? fs.readFileSync(payloadFile, 'utf8').trim() : '';
    if (!payload) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('QR indisponivel');
      return;
    }
    if (payload !== cachedPayload) {
      try {
        await renderQr(payload);
        cachedPayload = payload;
      } catch (error) {
        console.error(`Falha ao gerar QR: ${error.message}`);
      }
    }
    const data = fs.existsSync(qrFile) ? fs.readFileSync(qrFile) : Buffer.alloc(0);
    if (!data.length) {
      res.writeHead(503, { 'content-type': 'text/plain' });
      res.end('QR em geracao');
      return;
    }
    res.writeHead(200, {
      'content-type': 'image/png',
      'content-length': data.length,
      'cache-control': 'no-store, no-cache, must-revalidate',
      pragma: 'no-cache',
      expires: '0',
    });
    res.end(data);
  })
  .listen(port, '::', () => console.log(`QR server em http://0.0.0.0:${port}/qr-latest.png`));
