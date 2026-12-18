const state = {
  startedAt: Date.now(),
  connects: 0,
  reconnects: 0,
  messagesReceived: 0,
  messagesStale: 0,
  messagesDuplicate: 0,
  messagesIgnored: 0,
  commandsExecuted: 0,
  sessionFailures: 0,
  cryptoRecoveries: 0,
  lastMessageAt: 0,
  lastCommandAt: 0,
  lastConnectAt: 0,
  lastError: '',
  lastErrorAt: 0,
  device: '',
  whatsAppVersion: '',
  registered: false,
  pairingAt: 0,
};

export function getDiagnostics() {
  return { ...state };
}

export function resetDiagnostics() {
  Object.assign(state, {
    connects: 0,
    reconnects: 0,
    messagesReceived: 0,
    messagesStale: 0,
    messagesDuplicate: 0,
    messagesIgnored: 0,
    commandsExecuted: 0,
    sessionFailures: 0,
    cryptoRecoveries: 0,
    lastMessageAt: 0,
    lastCommandAt: 0,
    lastConnectAt: 0,
    lastError: '',
    lastErrorAt: 0,
    device: '',
    whatsAppVersion: '',
    registered: false,
    pairingAt: 0,
  });
  state.startedAt = Date.now();
}

export function recordConnect({ device = '', version = '', registered = false } = {}) {
  state.connects += 1;
  state.lastConnectAt = Date.now();
  if (device) state.device = device;
  if (version) state.whatsAppVersion = version;
  state.registered = Boolean(registered);
}

export function recordReconnect() {
  state.reconnects += 1;
}

export function recordPairing() {
  state.pairingAt = Date.now();
  state.registered = true;
}

export function recordMessage() {
  state.messagesReceived += 1;
  state.lastMessageAt = Date.now();
}

export function recordStaleMessage() {
  state.messagesStale += 1;
}

export function recordDuplicateMessage() {
  state.messagesDuplicate += 1;
}

export function recordIgnoredMessage() {
  state.messagesIgnored += 1;
}

export function recordCommand() {
  state.commandsExecuted += 1;
  state.lastCommandAt = Date.now();
}

export function recordSessionFailure(detail = '') {
  state.sessionFailures += 1;
  state.lastError = detail ? String(detail).slice(0, 200) : 'falha de sessão';
  state.lastErrorAt = Date.now();
}

export function recordCryptoRecovery() {
  state.cryptoRecoveries += 1;
}

export function recordError(detail = '') {
  state.lastError = detail ? String(detail).slice(0, 200) : 'erro desconhecido';
  state.lastErrorAt = Date.now();
}

export function relativeTime(timestamp, now = Date.now()) {
  if (!timestamp) return 'nunca';
  const diff = Math.max(0, now - timestamp);
  if (diff < 60 * 1000) return `${Math.floor(diff / 1000)}s atrás`;
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}min atrás`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)}h atrás`;
  return `${Math.floor(diff / 86400000)}d atrás`;
}
