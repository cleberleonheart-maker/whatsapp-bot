import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';

mock.module('@whiskeysockets/baileys', {
  namedExports: {
    downloadMediaMessage: async () => {
      throw new Error('mídia indisponível no teste');
    },
  },
});

const { findCommand } = await import('../src/commands/index.js');
const { audioToOpus } = await import('../src/commands/midia.js');

function makeCtx(overrides = {}) {
  const sent = [];
  const sock = {
    sendMessage: async (jid, payload, options = {}) => {
      sent.push({ jid, payload, options });
      return { key: { id: 'mock' } };
    },
  };
  const ctx = {
    sock,
    jid: '120363000000000001@g.us',
    sender: '5511999999999@s.whatsapp.net',
    isGroup: true,
    prefix: '!',
    text: '',
    msg: { key: { remoteJid: '120363000000000001@g.us' }, message: {} },
    sent,
    reply: async (text) => {
      sent.push({ jid: ctx.jid, payload: { text }, options: {} });
      return { key: { id: 'mock' } };
    },
    react: async (emoji) => {
      sent.push({ jid: ctx.jid, payload: { react: { text: emoji } }, options: {} });
    },
  };
  return Object.assign(ctx, overrides);
}

test('comando figurinhasom existe com aliases registrados', () => {
  const command = findCommand('figurinhasom');
  assert.ok(command);
  assert.equal(command.category, 'Mídia');
  assert.equal(findCommand('stickercomaudio'), command);
  assert.equal(findCommand('figurinhaaudio'), command);
});

test('figurinhasom pede imagem e áudio quando faltar mídia', async () => {
  const command = findCommand('figurinhasom');
  const ctx = makeCtx();
  await command.run(ctx);
  assert.equal(ctx.sent.length, 1);
  assert.match(ctx.sent[0].payload.text, /imagem/i);
  assert.match(ctx.sent[0].payload.text, /áudio/i);
});

test('figurinhasom detecta imagem e áudio em mensagens diferentes', async () => {
  const command = findCommand('figurinhasom');
  const ctx = makeCtx({
    msg: {
      key: { remoteJid: '120363000000000001@g.us' },
      message: {
        audioMessage: { mimetype: 'audio/ogg', ptt: true },
        extendedTextMessage: {
          text: '!figurinhasom',
          contextInfo: { quotedMessage: { imageMessage: { mimetype: 'image/jpeg' } } },
        },
      },
    },
  });
  await command.run(ctx);
  const reply = ctx.sent.find((entry) => entry.payload?.text);
  assert.ok(reply);
  assert.match(reply.payload.text, /não consegui baixar a mídia/i);
});

function buildWav(seconds = 1, sampleRate = 8000) {
  const samples = sampleRate * seconds;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < samples; index += 1) {
    buffer.writeInt16LE(Math.round(Math.sin(index / 10) * 8000), 44 + index * 2);
  }
  return buffer;
}

test('audioToOpus converte áudio em ogg opus', async () => {
  const opus = await audioToOpus(buildWav(), 5);
  assert.ok(opus.length > 100);
  assert.equal(opus.subarray(0, 4).toString('latin1'), 'OggS');
});
