import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export function backupSessionSnapshot({
  sessionDir = config.sessionDir,
  backupRoot = path.join(config.dataDir, 'auth-backups'),
  minIntervalMs = 24 * 60 * 60 * 1000,
  now = Date.now(),
  stateFile = path.join(config.dataDir, 'session-snapshot.json'),
  fsImpl = fs,
} = {}) {
  if (!fsImpl.existsSync(path.join(sessionDir, 'creds.json'))) return null;

  let lastBackupAt = 0;
  try {
    lastBackupAt = Number(JSON.parse(fsImpl.readFileSync(stateFile, 'utf8')).lastBackupAt || 0);
  } catch {}

  if (lastBackupAt && now - lastBackupAt < minIntervalMs) return null;

  fsImpl.mkdirSync(backupRoot, { recursive: true });
  const target = path.join(backupRoot, `snapshot-${now}`);
  fsImpl.mkdirSync(target, { recursive: true });
  for (const name of fsImpl.readdirSync(sessionDir)) {
    const from = path.join(sessionDir, name);
    const to = path.join(target, name);
    try {
      if (fsImpl.statSync(from).isDirectory()) fsImpl.cpSync(from, to, { recursive: true });
      else fsImpl.copyFileSync(from, to);
    } catch {}
  }
  try {
    fsImpl.mkdirSync(path.dirname(stateFile), { recursive: true });
    fsImpl.writeFileSync(stateFile, `${JSON.stringify({ lastBackupAt: now })}\n`);
  } catch {}
  return target;
}

export function startSessionSnapshotSchedule({
  intervalMs = 60 * 60 * 1000,
  minIntervalMs = 24 * 60 * 60 * 1000,
  onBackup = () => {},
} = {}) {
  const run = () => {
    try {
      const backup = backupSessionSnapshot({ minIntervalMs });
      if (backup) onBackup(backup);
    } catch {}
  };
  run();
  const timer = setInterval(run, Math.max(60000, intervalMs));
  timer.unref?.();
  return () => clearInterval(timer);
}
