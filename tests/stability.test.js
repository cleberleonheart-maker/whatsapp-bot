import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireInstanceLock, releaseInstanceLock, isPidAlive } from '../src/instance-lock.js';
import { appendLogLine, appendLog, flushLogBuffer, rotateLogFile } from '../src/log-file.js';
import { Store } from '../src/store.js';
import { config } from '../src/config.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brinca-stability-'));
}

test('lock de instância bloqueia segunda instância e libera ao finalizar', () => {
  const lockPath = path.join(tempDir(), 'bot.lock');
  const release = acquireInstanceLock(lockPath);

  assert.equal(fs.existsSync(lockPath), true);
  assert.throws(() => acquireInstanceLock(lockPath), /Já existe outra instância rodando/);

  release();
  assert.equal(fs.existsSync(lockPath), false);
  assert.doesNotThrow(() => releaseInstanceLock(lockPath));
});

test('lock de instância remove arquivo órfão', () => {
  const lockPath = path.join(tempDir(), 'bot.lock');
  fs.writeFileSync(lockPath, JSON.stringify({ startedAt: 0 }));

  const release = acquireInstanceLock(lockPath);
  assert.equal(fs.existsSync(lockPath), true);
  release();
  assert.equal(fs.existsSync(lockPath), false);
});

test('isPidAlive valida PID', () => {
  assert.equal(isPidAlive(process.pid), true);
  assert.equal(isPidAlive(-1), false);
  assert.equal(isPidAlive(undefined), false);
});

test('rotação de logs mantém apenas a quantidade configurada', () => {
  const logPath = path.join(tempDir(), 'bot.log');

  fs.writeFileSync(logPath, 'a'.repeat(20));
  rotateLogFile(logPath, 10, 2);
  assert.equal(fs.existsSync(logPath), false);
  assert.equal(fs.readFileSync(`${logPath}.1`, 'utf8'), 'a'.repeat(20));

  fs.writeFileSync(logPath, 'b'.repeat(20));
  rotateLogFile(logPath, 10, 2);
  assert.equal(fs.readFileSync(`${logPath}.2`, 'utf8'), 'a'.repeat(20));
  assert.equal(fs.readFileSync(`${logPath}.1`, 'utf8'), 'b'.repeat(20));

  fs.writeFileSync(logPath, 'c'.repeat(20));
  rotateLogFile(logPath, 10, 2);
  assert.equal(fs.existsSync(`${logPath}.3`), false);
  assert.equal(fs.readFileSync(`${logPath}.2`, 'utf8'), 'b'.repeat(20));
  assert.equal(fs.readFileSync(`${logPath}.1`, 'utf8'), 'c'.repeat(20));
});

test('appendLogLine grava linha sem códigos ANSI', () => {
  const logPath = path.join(tempDir(), 'bot.log');
  appendLogLine(logPath, 'mensagem normal', 100, 2);
  assert.equal(fs.readFileSync(logPath, 'utf8'), 'mensagem normal\n');
});

test('appendLog agrupa linhas e grava no flush', () => {
  const logPath = path.join(tempDir(), 'batched.log');
  const previousPath = config.logFile;
  const previousEnabled = config.logToFile;
  config.logFile = logPath;
  config.logToFile = true;
  appendLog('linha', 'teste');
  flushLogBuffer();
  config.logFile = previousPath;
  config.logToFile = previousEnabled;
  assert.match(fs.readFileSync(logPath, 'utf8'), /linha teste/);
});

test('store mantém dedupe de mensagens entre reinícios', () => {
  const directory = tempDir();
  const store = new Store(directory);
  assert.equal(store.markMessageProcessed('msg-1'), true);
  assert.equal(store.markMessageProcessed('msg-1'), false);
  store.save();
  assert.equal(new Store(directory).markMessageProcessed('msg-1'), false);
  assert.equal(new Store(directory).markMessageProcessed('msg-2'), true);
  assert.equal(store.markMessageProcessed('msg-antiga', Date.now(), 1), true);
  assert.equal(store.markMessageProcessed('msg-antiga', Date.now() + 10), true);
});

test('store persiste lembretes e não reescreve arquivos iguais', () => {
  const directory = tempDir();
  const store = new Store(directory);
  const reminder = store.addReminder({
    jid: '120363@g.us',
    sender: '5551999999999@s.whatsapp.net',
    text: 'tomar água',
    dueAt: Date.now() + 1000,
  });
  store.save();
  const remindersFile = path.join(directory, 'reminders.json');
  assert.equal(JSON.parse(fs.readFileSync(remindersFile, 'utf8')).length, 1);
  const modifiedAt = fs.statSync(remindersFile).mtimeMs;
  store.save();
  assert.equal(fs.statSync(remindersFile).mtimeMs, modifiedAt);

  assert.equal(store.dueReminders(Date.now() + 2000).length, 1);
  store.removeReminder(reminder.id);
  assert.equal(store.dueReminders().length, 0);
  assert.equal(new Store(directory).reminders.length, 1);
});
