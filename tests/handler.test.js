import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMessage } from '../src/handler.js';
import { commands } from '../src/commands/index.js';

function makeFixtures() {
  const sent = [];
  const sessions = new Map();
  const user = { xp: 0, level: 1, messages: 0, commands: 0, wins: 0, lastDaily: 0 };
  const stats = { messages: 0, commands: 0, startedAt: Date.now() };
  const sock = {
    sendMessage: async (jid, payload) => {
      sent.push({ jid, payload });
      return { key: { id: 'reply' } };
    },
  };
  const store = {
    allow: () => true,
    trackActivity: () => {},
    user: () => user,
    stats,
    group: () => ({}),
    session: (key, value) => {
      sessions.set(key, { ...value, updatedAt: Date.now() });
      return sessions.get(key);
    },
    getSession: (key) => sessions.get(key) || null,
    touchSession: (key, value) => {
      const session = sessions.get(key);
      if (session) Object.assign(session, value, { updatedAt: Date.now() });
      return session;
    },
    deleteSession: (key) => sessions.delete(key),
  };
  return { sent, sock, store, stats, sessions };
}

function makeMessage(text) {
  return {
    key: {
      remoteJid: '55519550270931@s.whatsapp.net',
      participant: '55519550270931@s.whatsapp.net',
      fromMe: true,
      id: 'owner-command',
    },
    message: { conversation: text },
  };
}

test('handler aceita comando com prefixo enviado pelo próprio número', async () => {
  const { sent, sock, store, stats } = makeFixtures();

  await handleMessage(sock, makeMessage('!piada'), store, commands);

  assert.equal(stats.commands, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].payload.text, /Piada/);
  assert.match(sent[0].payload.text, /— 🔥 \*Fênix\*/);
});

test('handler ignora mensagem sem prefixo enviada pelo próprio número', async () => {
  const { sent, sock, store, stats } = makeFixtures();

  await handleMessage(sock, makeMessage('oi'), store, commands);

  assert.equal(stats.commands, 0);
  assert.equal(sent.length, 0);
});

test('handler aceita palpite de adivinha enviado pelo próprio número', async () => {
  const { sent, sock, store, stats, sessions } = makeFixtures();
  const jid = '55519550270931@s.whatsapp.net';
  sessions.set(`${jid}:${jid}:adivinha`, {
    type: 'adivinha',
    secret: 42,
    max: 100,
    attempts: 0,
    updatedAt: Date.now(),
  });

  await handleMessage(sock, makeMessage('50'), store, commands);

  assert.equal(stats.commands, 0);
  assert.equal(sent.length, 1);
  assert.match(sent[0].payload.text, /É menor/);
});

test('handler ignora comando duplicado reenviado pelo WhatsApp', async () => {
  const { sent, sock, store, stats } = makeFixtures();
  const base = makeMessage('!charada');
  base.key.remoteJid = '5551977777777@s.whatsapp.net';
  base.key.participant = '5551977777777@s.whatsapp.net';

  await handleMessage(sock, base, store, commands);
  await handleMessage(sock, { ...base, key: { ...base.key, id: 'owner-command-2' } }, store, commands);

  assert.equal(stats.commands, 1);
  assert.equal(sent.length, 1);
});

test('handler executa de novo comandos diferentes com o mesmo remetente', async () => {
  const { sent, sock, store, stats } = makeFixtures();
  const base = makeMessage('!charada');
  base.key.remoteJid = '5551966666666@s.whatsapp.net';
  base.key.participant = '5551966666666@s.whatsapp.net';

  await handleMessage(sock, base, store, commands);
  await handleMessage(
    sock,
    { ...base, key: { ...base.key, id: 'owner-command-3' }, message: { conversation: '!curiosidade' } },
    store,
    commands
  );

  assert.equal(stats.commands, 2);
  assert.equal(sent.length, 2);
});
