import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkDiskSpace, cleanupDiskSpace, getDiskStats, startDiskWatchdog } from '../src/disk-watch.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brinca-disk-'));
}

test('getDiskStats converte blocos em bytes e percentual', () => {
  const stats = getDiskStats('/tmp', () => ({ bsize: 4096, blocks: 1000, bavail: 200 }));
  assert.equal(stats.totalBytes, 4096000);
  assert.equal(stats.freeBytes, 819200);
  assert.equal(Math.round(stats.freePercent), 20);
});

test('checkDiskSpace marca disco abaixo do limite', () => {
  const statfs = () => ({ bsize: 1024, blocks: 1000, bavail: 2000 });
  assert.equal(checkDiskSpace({ minFreeMb: 1, statfs }).low, false);
  assert.equal(checkDiskSpace({ minFreeMb: 1, statfs: () => ({ bsize: 1024, blocks: 1000, bavail: 1 }) }).low, true);
});

test('cleanupDiskSpace preserva arquivos ativos e remove apenas excedentes', () => {
  const root = tempDir();
  const backupRoot = path.join(root, 'auth-backups');
  const logFile = path.join(root, 'bot.log');
  fs.writeFileSync(logFile, 'atual');
  fs.writeFileSync(`${logFile}.1`, 'x'.repeat(100));
  const temp = path.join(root, 'users.json.tmp-123');
  fs.writeFileSync(temp, 'y'.repeat(50));
  const old = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(temp, old, old);
  fs.writeFileSync(path.join(root, 'users.json'), 'keep');

  for (const name of ['antigo', 'meio', 'recente']) {
    const dir = path.join(backupRoot, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'creds.json'), '{}');
  }
  const times = [3, 2, 1].map((minutes) => new Date(Date.now() - minutes * 60 * 1000));
  for (const [index, name] of ['antigo', 'meio', 'recente'].entries()) {
    const dir = path.join(backupRoot, name);
    fs.utimesSync(dir, times[index], times[index]);
  }

  const result = cleanupDiskSpace({ dataDir: root, logFile, backupRoots: [backupRoot], keepBackups: 1 });
  const removedNames = result.removed.map((entry) => path.basename(entry.file));

  assert.equal(result.removed.length, 4);
  assert.ok(result.freedBytes > 0);
  assert.ok(removedNames.includes('bot.log.1'));
  assert.ok(removedNames.includes('users.json.tmp-123'));
  assert.ok(removedNames.includes('antigo'));
  assert.equal(fs.existsSync(logFile), true);
  assert.equal(fs.existsSync(path.join(root, 'users.json')), true);
  assert.equal(fs.existsSync(path.join(backupRoot, 'recente', 'creds.json')), true);
  assert.equal(fs.existsSync(path.join(backupRoot, 'antigo')), false);
});

test('startDiskWatchdog dispara onLow apenas na transição', () => {
  let lowCalls = 0;
  const stop = startDiskWatchdog({
    dir: tempDir(),
    intervalMs: 600000,
    minFreeMb: 10,
    check: () => ({ low: true, freeBytes: 1024, totalBytes: 4096, freePercent: 25 }),
    cleanup: () => ({ removed: [], freedBytes: 0 }),
    onLow: () => {
      lowCalls += 1;
    },
  });
  assert.equal(lowCalls, 1);
  stop();
});
