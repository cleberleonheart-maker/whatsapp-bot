const DEFAULT_MAX_ENTRIES = 64;
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export function normalizeJid(jid = '') {
  const raw = String(jid || '')
    .trim()
    .toLowerCase();
  if (!raw) return '';
  const [userRaw, serverRaw] = raw.split('@');
  const user = String(userRaw || '').split(':')[0];
  const server = String(serverRaw || '').split(':')[0];
  if (!user) return '';
  return `${user}@${server || 's.whatsapp.net'}`;
}

export function jidUser(jid = '') {
  return normalizeJid(jid).split('@')[0] || '';
}

function estimateBytes(value) {
  try {
    const json = JSON.stringify(value);
    if (!json) return 0;
    return json.length * 2;
  } catch {
    return 0;
  }
}

export class SentMessageCache {
  constructor({
    maxEntries = DEFAULT_MAX_ENTRIES,
    ttlMs = DEFAULT_TTL_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    selfJids = [],
  } = {}) {
    this.maxEntries = Math.max(1, Number(maxEntries) || DEFAULT_MAX_ENTRIES);
    this.ttlMs = Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS);
    this.maxBytes = Math.max(1024, Number(maxBytes) || DEFAULT_MAX_BYTES);
    this.selfUsers = new Set(selfJids.map((jid) => jidUser(jid)).filter(Boolean));
    this.entries = new Map();
    this.bytes = 0;
  }

  setSelfJids(selfJids = []) {
    this.selfUsers = new Set(selfJids.map((jid) => jidUser(jid)).filter(Boolean));
    return this;
  }

  prune(now = Date.now()) {
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) this.remove(id);
    }
  }

  remove(id) {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.bytes = Math.max(0, this.bytes - entry.bytes);
    return true;
  }

  set(id, { jid = '', message = null } = {}) {
    if (!id || !message) return false;
    this.prune();
    if (this.entries.has(id)) this.remove(id);
    const bytes = estimateBytes(message);
    if (bytes > this.maxBytes) return false;
    this.entries.set(id, {
      jid: normalizeJid(jid),
      user: jidUser(jid),
      message,
      bytes,
      expiresAt: Date.now() + this.ttlMs,
    });
    this.bytes += bytes;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value;
      if (!oldest || !this.remove(oldest)) break;
    }
    return true;
  }

  get(id) {
    if (!id) return undefined;
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.remove(id);
      return undefined;
    }
    return entry;
  }

  matchesDestination(entry, remoteJid) {
    const requested = normalizeJid(remoteJid);
    if (!requested || !entry) return false;
    if (requested === entry.jid) return true;
    const requestedUser = requested.split('@')[0];
    if (requestedUser && requestedUser === entry.user) return true;
    if (this.selfUsers.has(requestedUser) && this.selfUsers.has(entry.user)) return true;
    return false;
  }

  resolve(key = {}) {
    const entry = this.get(key.id);
    if (!entry) return undefined;
    if (!this.matchesDestination(entry, key.remoteJid)) return undefined;
    return entry.message;
  }

  resolveDestination(key = {}, ids = []) {
    const list = ids?.length ? ids : key.id ? [key.id] : [];
    for (const id of list) {
      const entry = this.get(id);
      if (!entry) continue;
      if (key.remoteJid && !this.matchesDestination(entry, key.remoteJid)) continue;
      return entry.jid;
    }
    return undefined;
  }

  clear() {
    this.entries.clear();
    this.bytes = 0;
  }

  get size() {
    this.prune();
    return this.entries.size;
  }
}
