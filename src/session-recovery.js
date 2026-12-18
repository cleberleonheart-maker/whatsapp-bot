import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const SIGNAL_SESSION_FILES = [/^session-.*\.json$/, /^sender-key-.*\.json$/, /^sender-key-memory-.*\.json$/];

function jidUsers(jids = []) {
  const users = new Set();
  for (const jid of jids) {
    const user = String(jid || '')
      .trim()
      .split('@')[0]
      .split(':')[0]
      .replace(/\D/g, '');
    if (user) users.add(user);
  }
  return users;
}

export function sessionFileMatchesJids(name, users) {
  if (!users || users.size === 0) return false;
  const sessionMatch = /^session-(\d+)\.(\d+)\.json$/.exec(name);
  if (sessionMatch) return users.has(sessionMatch[1]);
  const senderKeyMatch = /^sender-key-.+--(\d+)--(\d+)\.json$/.exec(name);
  if (senderKeyMatch) return users.has(senderKeyMatch[1]);
  return false;
}

export function backupAndClearSignalSessions({
  sessionDir = config.sessionDir,
  backupRoot = path.join(config.dataDir, 'auth-backups'),
  reason = 'cripto',
  now = Date.now(),
  jids = [],
} = {}) {
  let names;
  try {
    names = fs.readdirSync(sessionDir);
  } catch {
    return null;
  }
  const users = jidUsers(jids);
  const targets = names.filter((name) => {
    if (!SIGNAL_SESSION_FILES.some((pattern) => pattern.test(name))) return false;
    if (!users.size) return true;
    return sessionFileMatchesJids(name, users);
  });
  if (!targets.length) return null;

  fs.mkdirSync(backupRoot, { recursive: true });
  const target = path.join(backupRoot, `${reason}-${now}`);
  fs.mkdirSync(target, { recursive: true });
  for (const name of targets) {
    const from = path.join(sessionDir, name);
    const to = path.join(target, name);
    try {
      fs.renameSync(from, to);
    } catch {
      fs.copyFileSync(from, to);
      fs.unlinkSync(from);
    }
  }
  return target;
}

export function backupAndClearSession({
  sessionDir = config.sessionDir,
  backupRoot = path.join(config.dataDir, 'auth-backups'),
  reason = 'recuperacao',
  now = Date.now(),
} = {}) {
  if (!fs.existsSync(path.join(sessionDir, 'creds.json'))) return null;
  fs.mkdirSync(backupRoot, { recursive: true });
  const target = path.join(backupRoot, `${reason}-${now}`);
  fs.cpSync(sessionDir, target, { recursive: true });
  fs.rmSync(sessionDir, { recursive: true, force: true });
  return target;
}
