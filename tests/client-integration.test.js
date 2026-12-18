import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mock } from 'node:test';

const JID = '120363000000000001@g.us';
const SENDER = '5511999999999@s.whatsapp.net';
const sockets = [];

function createSock() {
  const ev = new EventEmitter();
  const sock = {
    ev,
    sends: [],
    ended: false,
    nameSynced: false,
    user: { id: '555195502709.38@s.whatsapp.net' },
    sendMessage: async (jid, payload, options = {}) => {
      sock.sends.push({ jid, payload, options });
      return { key: { id: `enviada-${sock.sends.length}` } };
    },
    end: () => {
      sock.ended = true;
    },
    groupMetadata: async () => ({ participants: [] }),
    updateProfileName: async () => {
      sock.nameSynced = true;
    },
    requestPairingCode: async () => 'TESTE12',
  };
  sockets.push(sock);
  return sock;
}

mock.module('@whiskeysockets/baileys', {
  defaultExport: () => createSock(),
  namedExports: {
    Browsers: { ubuntu: () => ({ name: 'Chrome' }) },
    DisconnectReason: { loggedOut: 401, restartRequired: 515 },
    fetchLatestBaileysVersion: async () => ({ version: [2, 300, 0], isLatest: true }),
    fetchLatestWaWebVersion: async () => ({ version: [2, 300, 0], isLatest: true }),
    makeCacheableSignalKeyStore: (keys) => keys,
    useMultiFileAuthState: async () => {
      const keys = { get: async () => undefined, set: async () => {} };
      return { state: { creds: { registered: true }, keys }, saveCreds: async () => {} };
    },
  },
});

const { connect } = await import('../src/client.js');
const { config } = await import('../src/config.js');

async function emit(sock, event, payload, waitMs = 30) {
  sock.ev.emit(event, payload);
  await new Promise((resolve) => setTimeout(resolve, waitMs));
}

function pingMessage(id, timestamp = Math.floor(Date.now() / 1000)) {
  return {
    key: { remoteJid: JID, participant: SENDER, id },
    message: { conversation: '!ping' },
    messageTimestamp: timestamp,
  };
}

function pongCount(sock) {
  return sock.sends.filter((entry) => String(entry.payload.text || '').startsWith('🏓 Pong!')).length;
}

test('connection.update: notify duplicado e append não executam comando', async () => {
  const sock = await connect();
  const message = pingMessage('dup-integracao');
  await emit(sock, 'messages.upsert', { type: 'notify', messages: [message] });
  await emit(sock, 'messages.upsert', { type: 'notify', messages: [message] });
  await emit(sock, 'messages.upsert', { type: 'append', messages: [pingMessage('append-integracao')] });
  assert.equal(pongCount(sock), 1);
});

test('connection.update: mensagem antiga é descartada', async () => {
  const sock = await connect();
  const old = pingMessage('antiga-integracao', Math.floor(Date.now() / 1000) - 3600);
  await emit(sock, 'messages.upsert', { type: 'notify', messages: [old] });
  assert.equal(pongCount(sock), 0);
});

test('connection.update: open sincroniza nome do perfil', async () => {
  const sock = await connect();
  await emit(sock, 'connection.update', { connection: 'open' });
  assert.equal(sock.nameSynced, true);
});

test('connection.update: logout encerra sem reconectar', async () => {
  const before = sockets.length;
  const sock = await connect();
  await emit(
    sock,
    'connection.update',
    {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } },
    },
    100
  );
  assert.equal(sock.ended, true);
  assert.equal(sockets.length, before + 1);
});

test('connection.update: close normal agenda reconexão', async () => {
  const previousDelay = config.reconnectDelay;
  config.reconnectDelay = 1;
  const before = sockets.length;
  const sock = await connect();
  await emit(sock, 'connection.update', {
    connection: 'close',
    lastDisconnect: { error: { output: { statusCode: 515 } } },
  });
  const deadline = Date.now() + 4000;
  while (sockets.length < before + 2 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  config.reconnectDelay = previousDelay;
  assert.equal(sock.ended, true);
  assert.ok(sockets.length >= before + 2);
});
