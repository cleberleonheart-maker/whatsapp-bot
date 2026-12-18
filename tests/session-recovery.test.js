import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  backupAndClearSession,
  backupAndClearSignalSessions,
  sessionFileMatchesJids,
} from '../src/session-recovery.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brinca-recovery-'));
}

test('backupAndClearSession salva a sessão em backup e limpa auth_info', () => {
  const root = tempDir();
  const sessionDir = path.join(root, 'auth_info');
  const backupRoot = path.join(root, 'backups');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'creds.json'), '{}');
  fs.writeFileSync(path.join(sessionDir, 'session-a.json'), '{}');

  const target = backupAndClearSession({ sessionDir, backupRoot, reason: 'teste', now: 123 });

  assert.equal(target, path.join(backupRoot, 'teste-123'));
  assert.equal(fs.existsSync(sessionDir), false);
  assert.equal(fs.existsSync(path.join(target, 'creds.json')), true);
  assert.equal(fs.existsSync(path.join(target, 'session-a.json')), true);
});

test('backupAndClearSession não faz nada sem sessão salva', () => {
  const root = tempDir();
  const sessionDir = path.join(root, 'auth_info');
  fs.mkdirSync(sessionDir, { recursive: true });

  const target = backupAndClearSession({ sessionDir, backupRoot: path.join(root, 'backups') });

  assert.equal(target, null);
  assert.equal(fs.existsSync(sessionDir), true);
});

test('backupAndClearSignalSessions move só sessões Signal e preserva credenciais', () => {
  const root = tempDir();
  const sessionDir = path.join(root, 'auth_info');
  const backupRoot = path.join(root, 'backups');
  fs.mkdirSync(sessionDir, { recursive: true });
  for (const name of [
    'creds.json',
    'pre-key-1.json',
    'app-state-sync-key-1.json',
    'session-a.json',
    'sender-key-b.json',
    'sender-key-memory-c.json',
  ]) {
    fs.writeFileSync(path.join(sessionDir, name), '{}');
  }

  const target = backupAndClearSignalSessions({ sessionDir, backupRoot, reason: 'cripto', now: 456 });

  assert.equal(target, path.join(backupRoot, 'cripto-456'));
  for (const name of ['creds.json', 'pre-key-1.json', 'app-state-sync-key-1.json']) {
    assert.equal(fs.existsSync(path.join(sessionDir, name)), true, `${name} deveria permanecer`);
  }
  for (const name of ['session-a.json', 'sender-key-b.json', 'sender-key-memory-c.json']) {
    assert.equal(fs.existsSync(path.join(sessionDir, name)), false, `${name} deveria sair`);
    assert.equal(fs.existsSync(path.join(target, name)), true, `${name} deveria estar no backup`);
  }
});

test('backupAndClearSignalSessions retorna null quando não há sessões Signal', () => {
  const root = tempDir();
  const sessionDir = path.join(root, 'auth_info');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'creds.json'), '{}');

  const target = backupAndClearSignalSessions({ sessionDir, backupRoot: path.join(root, 'backups') });

  assert.equal(target, null);
  assert.equal(fs.existsSync(path.join(sessionDir, 'creds.json')), true);
});

test('sessionFileMatchesJids identifica sessões e sender keys do jid', () => {
  const users = new Set(['6438793568280']);

  assert.equal(sessionFileMatchesJids('session-6438793568280.35.json', users), true);
  assert.equal(sessionFileMatchesJids('session-555195502709.0.json', users), false);
  assert.equal(sessionFileMatchesJids('sender-key-120363@g.us--6438793568280--0.json', users), true);
  assert.equal(sessionFileMatchesJids('sender-key-120363@g.us--555195502709--45.json', users), false);
  assert.equal(sessionFileMatchesJids('creds.json', users), false);
});

test('backupAndClearSignalSessions move apenas sessões dos jids informados', () => {
  const root = tempDir();
  const sessionDir = path.join(root, 'auth_info');
  const backupRoot = path.join(root, 'backups');
  fs.mkdirSync(sessionDir, { recursive: true });
  for (const name of [
    'creds.json',
    'session-6438793568280.35.json',
    'session-555195502709.0.json',
    'sender-key-120363@g.us--6438793568280--0.json',
    'sender-key-120363@g.us--555195502709--45.json',
  ]) {
    fs.writeFileSync(path.join(sessionDir, name), '{}');
  }

  const target = backupAndClearSignalSessions({
    sessionDir,
    backupRoot,
    reason: 'cripto-dirigido',
    now: 789,
    jids: ['6438793568280:35@lid'],
  });

  assert.equal(target, path.join(backupRoot, 'cripto-dirigido-789'));
  assert.equal(fs.existsSync(path.join(sessionDir, 'creds.json')), true);
  assert.equal(fs.existsSync(path.join(sessionDir, 'session-6438793568280.35.json')), false);
  assert.equal(fs.existsSync(path.join(sessionDir, 'sender-key-120363@g.us--6438793568280--0.json')), false);
  assert.equal(fs.existsSync(path.join(sessionDir, 'session-555195502709.0.json')), true);
  assert.equal(fs.existsSync(path.join(sessionDir, 'sender-key-120363@g.us--555195502709--45.json')), true);
  assert.equal(fs.existsSync(path.join(target, 'session-6438793568280.35.json')), true);
});
