import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function removeFile(file, removed, dryRun) {
  const bytes = fileSize(file);
  if (!dryRun) {
    try {
      fs.unlinkSync(file);
    } catch {
      return 0;
    }
  }
  removed.push({ file, bytes });
  return bytes;
}

function removeDirectory(dir, removed, dryRun) {
  const bytes = directorySize(dir);
  if (!dryRun) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      return 0;
    }
  }
  removed.push({ file: dir, bytes });
  return bytes;
}

export function directorySize(dir) {
  let total = 0;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) total += directorySize(target);
    else if (entry.isFile()) total += fileSize(target);
  }
  return total;
}

function sortedBackupDirs(root) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ file: path.join(root, entry.name), mtime: fileMtime(path.join(root, entry.name)) }))
    .sort((a, b) => b.mtime - a.mtime);
}

function fileMtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

export function getDiskStats(dir = config.dataDir, statfs = fs.statfsSync) {
  if (typeof statfs !== 'function') return null;
  try {
    const result = statfs(dir);
    const totalBytes = result.bsize * result.blocks;
    const freeBytes = result.bsize * (result.bavail ?? result.bfree ?? 0);
    return {
      dir,
      totalBytes,
      freeBytes,
      freePercent: totalBytes > 0 ? (freeBytes / totalBytes) * 100 : 0,
    };
  } catch {
    return null;
  }
}

export function checkDiskSpace({
  dir = config.dataDir,
  minFreeMb = config.minFreeDiskMb,
  statfs = fs.statfsSync,
} = {}) {
  const stats = getDiskStats(dir, statfs);
  if (!stats) return null;
  return { ...stats, low: stats.freeBytes < Math.max(1, minFreeMb) * 1024 * 1024 };
}

export function cleanupDiskSpace({
  dataDir = config.dataDir,
  logFile = config.logFile,
  backupRoots = [path.join(config.dataDir, 'auth-backups'), path.resolve(config.dataDir, '../auth-backups')],
  keepBackups = config.diskBackupKeep,
  tmpMaxAgeMs = 5 * 60 * 1000,
  now = Date.now(),
  dryRun = false,
} = {}) {
  const removed = [];
  let freedBytes = 0;
  const logPrefix = `${path.basename(logFile)}.`;

  let names;
  try {
    names = fs.readdirSync(dataDir);
  } catch {
    return { removed, freedBytes };
  }

  for (const name of names) {
    const target = path.join(dataDir, name);
    const rotated = name.startsWith(logPrefix) && /^\d+$/.test(name.slice(logPrefix.length));
    const staleTemp = /\.tmp(?:-|$)/.test(name) && now - fileMtime(target) > tmpMaxAgeMs;
    if (rotated || staleTemp) freedBytes += removeFile(target, removed, dryRun);
  }

  const limit = Math.max(0, Number.parseInt(keepBackups, 10) || 0);
  for (const root of backupRoots) {
    for (const backup of sortedBackupDirs(root).slice(limit)) {
      freedBytes += removeDirectory(backup.file, removed, dryRun);
    }
  }

  return { removed, freedBytes };
}

export function startDiskWatchdog({
  dir = config.dataDir,
  intervalMs = config.diskCheckIntervalMs,
  minFreeMb = config.minFreeDiskMb,
  check = checkDiskSpace,
  cleanup = cleanupDiskSpace,
  onLow = () => {},
  onClean = () => {},
} = {}) {
  let low = false;
  const run = () => {
    const status = check({ dir, minFreeMb });
    if (!status || status.low === low) return;
    low = status.low;
    if (status.low) {
      const result = config.diskCleanup ? cleanup({ dataDir: dir }) : { removed: [], freedBytes: 0 };
      const after = getDiskStats(dir) || status;
      onLow(after, result);
    } else {
      onClean(status);
    }
  };

  run();
  const timer = setInterval(run, Math.max(10000, intervalMs));
  timer.unref?.();
  return () => clearInterval(timer);
}
