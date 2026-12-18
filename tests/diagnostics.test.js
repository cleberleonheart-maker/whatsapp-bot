import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getDiagnostics,
  recordCommand,
  recordConnect,
  recordDuplicateMessage,
  recordError,
  recordIgnoredMessage,
  recordMessage,
  recordPairing,
  recordReconnect,
  recordSessionFailure,
  recordStaleMessage,
  relativeTime,
  resetDiagnostics,
} from '../src/diagnostics.js';
import { backupSessionSnapshot } from '../src/session-snapshot.js';

test('diagnostics registra eventos e contadores', () => {
  resetDiagnostics();
  recordConnect({ device: '555195502709:45', version: '2.3000', registered: true });
  recordMessage();
  recordMessage();
  recordStaleMessage();
  recordDuplicateMessage();
  recordIgnoredMessage();
  recordCommand();
  recordSessionFailure('Bad MAC');
  recordError('falha simulada');
  recordReconnect();
  recordPairing();

  const data = getDiagnostics();
  assert.equal(data.connects, 1);
  assert.equal(data.messagesReceived, 2);
  assert.equal(data.messagesStale, 1);
  assert.equal(data.messagesDuplicate, 1);
  assert.equal(data.messagesIgnored, 1);
  assert.equal(data.commandsExecuted, 1);
  assert.equal(data.sessionFailures, 1);
  assert.equal(data.reconnects, 1);
  assert.equal(data.device, '555195502709:45');
  assert.equal(data.whatsAppVersion, '2.3000');
  assert.equal(data.registered, true);
  assert.match(data.lastError, /falha simulada/);
  assert.ok(data.lastMessageAt > 0);
  assert.ok(data.lastCommandAt > 0);
  assert.ok(data.pairingAt > 0);
});

test('relativeTime formata intervalos', () => {
  const now = Date.now();
  assert.equal(relativeTime(0, now), 'nunca');
  assert.match(relativeTime(now - 5 * 1000, now), /s atrás/);
  assert.match(relativeTime(now - 5 * 60 * 1000, now), /min atrás/);
  assert.match(relativeTime(now - 5 * 60 * 60 * 1000, now), /h atrás/);
  assert.match(relativeTime(now - 5 * 24 * 60 * 60 * 1000, now), /d atrás/);
});

test('backupSessionSnapshot cria snapshot uma vez por intervalo', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brincabot-snapshot-'));
  const sessionDir = path.join(root, 'auth_info');
  const backupRoot = path.join(root, 'backups');
  const stateFile = path.join(root, 'state.json');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'creds.json'), '{}');

  const first = backupSessionSnapshot({ sessionDir, backupRoot, stateFile, now: 1000 });
  assert.ok(first);
  assert.ok(fs.existsSync(path.join(first, 'creds.json')));

  const second = backupSessionSnapshot({ sessionDir, backupRoot, stateFile, now: 2000 });
  assert.equal(second, null);

  const third = backupSessionSnapshot({
    sessionDir,
    backupRoot,
    stateFile,
    now: 1000 + 25 * 60 * 60 * 1000,
  });
  assert.ok(third);

  fs.rmSync(root, { recursive: true, force: true });
});

test('comando diagnostico mostra device e contadores', async () => {
  const { findCommand } = await import('../src/commands/index.js');
  const command = findCommand('diagnostico');
  assert.ok(command);
  assert.equal(command.ownerOnly, true);

  const sent = [];
  const ctx = {
    sock: { sendMessage: async () => ({ key: { id: 'x' } }) },
    jid: '120363000000000001@g.us',
    sender: '551195502709@s.whatsapp.net',
    isOwner: true,
    prefix: '!',
    config: { botName: 'Fênix', timezone: 'America/Sao_Paulo' },
    msg: { key: { remoteJid: '120363000000000001@g.us' }, message: {} },
    reply: async (text) => {
      sent.push(text);
      return { key: { id: 'x' } };
    },
  };
  await command.run(ctx);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Device:/);
  assert.match(sent[0], /Reconexões:/);
  assert.match(sent[0], /Última mensagem:/);
});
