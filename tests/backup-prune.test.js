import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pruneAuthBackups } from '../src/backup-prune.js';

const DAY = 24 * 60 * 60 * 1000;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brinca-backup-prune-'));
}

function makeBackup(root, name, ageMs, now) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'creds.json'), '{}');
  const stamp = (now - ageMs) / 1000;
  fs.utimesSync(dir, stamp, stamp);
  return dir;
}

test('pruneAuthBackups mantém os mais recentes e remove antigos além do limite', () => {
  const root = tempDir();
  const now = Date.now();
  makeBackup(root, 'novo', 60 * 60 * 1000, now);
  makeBackup(root, 'recente', 2 * DAY, now);
  makeBackup(root, 'antigo', 30 * DAY, now);

  const result = pruneAuthBackups({ root, keep: 1, maxAgeDays: 7, now });

  assert.deepEqual(result.removed, ['antigo']);
  assert.equal(result.total, 3);
  assert.equal(result.kept, 2);
  assert.equal(fs.existsSync(path.join(root, 'novo')), true);
  assert.equal(fs.existsSync(path.join(root, 'recente')), true);
  assert.equal(fs.existsSync(path.join(root, 'antigo')), false);
});

test('pruneAuthBackups remove tudo além do limite quando maxAgeDays=0', () => {
  const root = tempDir();
  const now = Date.now();
  makeBackup(root, 'novo', 60 * 60 * 1000, now);
  makeBackup(root, 'recente', 2 * DAY, now);
  makeBackup(root, 'antigo', 30 * DAY, now);

  const result = pruneAuthBackups({ root, keep: 1, maxAgeDays: 0, now });

  assert.deepEqual(result.removed.sort(), ['antigo', 'recente']);
  assert.equal(fs.existsSync(path.join(root, 'novo')), true);
});

test('pruneAuthBackups em dry-run não altera nada', () => {
  const root = tempDir();
  const now = Date.now();
  makeBackup(root, 'novo', 60 * 60 * 1000, now);
  makeBackup(root, 'antigo', 30 * DAY, now);

  const result = pruneAuthBackups({ root, keep: 1, maxAgeDays: 7, now, dryRun: true });

  assert.deepEqual(result.removed, ['antigo']);
  assert.equal(fs.existsSync(path.join(root, 'antigo')), true);
});

test('pruneAuthBackups ignora diretório inexistente', () => {
  const result = pruneAuthBackups({ root: path.join(tempDir(), 'nope') });

  assert.deepEqual(result, { removed: [], total: 0, kept: 0 });
});
