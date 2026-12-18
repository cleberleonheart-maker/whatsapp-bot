import fs from 'node:fs';
import path from 'node:path';

export function pruneAuthBackups({
  root,
  keep = 20,
  maxAgeDays = 14,
  now = Date.now(),
  dryRun = false,
  fsImpl = fs,
} = {}) {
  if (!root) return { removed: [], total: 0, kept: 0 };
  const limit = Math.max(0, Number.parseInt(keep, 10) || 0);
  const ageLimitMs = Math.max(0, Number(maxAgeDays) || 0) * 24 * 60 * 60 * 1000;

  let entries;
  try {
    entries = fsImpl.readdirSync(root, { withFileTypes: true });
  } catch {
    return { removed: [], total: 0, kept: 0 };
  }

  const dirs = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const file = path.join(root, entry.name);
      let mtime = now;
      try {
        mtime = fsImpl.statSync(file).mtimeMs;
      } catch {}
      return { name: entry.name, file, mtime };
    })
    .sort((a, b) => b.mtime - a.mtime);

  const removed = [];
  for (const [index, entry] of dirs.entries()) {
    if (index < limit) continue;
    const tooOld = ageLimitMs === 0 || now - entry.mtime > ageLimitMs;
    if (!tooOld) continue;
    if (!dryRun) {
      try {
        fsImpl.rmSync(entry.file, { recursive: true, force: true });
      } catch {
        continue;
      }
    }
    removed.push(entry.name);
  }

  return { removed, total: dirs.length, kept: dirs.length - removed.length };
}
