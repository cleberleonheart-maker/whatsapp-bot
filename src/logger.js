import chalk from 'chalk';
import { appendLog } from './log-file.js';
import { config } from './config.js';

const BENIGN_SESSION_LOGS = [
  'Closing session:',
  'Opening session:',
  'Session already closed',
  'Session already open',
  'Removing old closed session:',
  'Closing open session in favor of incoming prekey bundle',
];

const SESSION_FAILURE_LOGS = ['Failed to decrypt message with any known session', 'Session error:'];

const CRYPTO_FAILURE_LOGS = [
  ...SESSION_FAILURE_LOGS,
  'Decrypted message with closed session.',
  'MessageCounterError:',
  'Bad MAC',
  'PreKeyError',
  'No matching sessions',
];

let suppressedSessionLogs = 0;
let suppressedSessionFailures = 0;
const lastFailureLogAt = new Map();
const cryptoFailureListeners = new Set();

function matchesPrefixes(args, prefixes) {
  return typeof args[0] === 'string' && prefixes.some((prefix) => args[0].startsWith(prefix));
}

export function isBenignSessionLog(...args) {
  return matchesPrefixes(args, BENIGN_SESSION_LOGS);
}

export function isSessionFailureLog(...args) {
  return matchesPrefixes(args, SESSION_FAILURE_LOGS);
}

export function isCryptoFailureLog(...args) {
  return matchesPrefixes(args, CRYPTO_FAILURE_LOGS);
}

export function isNoisySessionLog(...args) {
  return isBenignSessionLog(...args) || isSessionFailureLog(...args) || isCryptoFailureLog(...args);
}

export function onCryptoFailure(listener) {
  if (typeof listener !== 'function') return () => {};
  cryptoFailureListeners.add(listener);
  return () => cryptoFailureListeners.delete(listener);
}

function notifyCryptoFailure(detail) {
  for (const listener of cryptoFailureListeners) {
    try {
      listener(detail);
    } catch {}
  }
}

for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
  const original = console[method]?.bind(console);
  if (!original) continue;
  console[method] = (...args) => {
    if (isBenignSessionLog(...args) && !config.logSessionErrors) {
      suppressedSessionLogs += 1;
      if (suppressedSessionLogs % 100 === 0) {
        const summary = `Erros internos de sessão suprimidos: ${suppressedSessionLogs}`;
        appendLog(summary);
        original(chalk.gray(`[    ] ${summary}`));
      }
      return;
    }
    if (isCryptoFailureLog(...args)) {
      const detail = typeof args[0] === 'string' ? args[0].slice(0, 140) : 'erro de sessão';
      const key = detail.replace(/\d+/g, '#');
      const now = Date.now();
      notifyCryptoFailure({ detail, at: now });
      if (!config.logSessionErrors) {
        suppressedSessionFailures += 1;
        if (now - (lastFailureLogAt.get(key) || 0) > 5 * 60 * 1000) {
          lastFailureLogAt.set(key, now);
          const summary = `[SESSÃO] ${detail}`;
          appendLog(summary);
          original(chalk.yellow(`[    ] ${summary}`));
        }
        if (suppressedSessionFailures % 100 === 0) {
          const summary = `Falhas criptográficas de sessão suprimidas: ${suppressedSessionFailures}`;
          appendLog(summary);
          original(chalk.gray(`[    ] ${summary}`));
        }
        return;
      }
    }
    appendLog(...args);
    original(...args);
  };
}

const colored = {
  boot: chalk.cyan,
  ok: chalk.green,
  warn: chalk.yellow,
  error: chalk.red,
  info: chalk.blue,
  cmd: chalk.magenta,
  dim: chalk.gray,
};

function stamp() {
  return chalk.gray(new Date().toLocaleTimeString('pt-BR', { hour12: false }));
}

export const log = {
  boot: (...args) => console.log(stamp(), colored.boot('[BOOT]'), ...args),
  ok: (...args) => console.log(stamp(), colored.ok('[ OK ]'), ...args),
  info: (...args) => console.log(stamp(), colored.info('[INFO]'), ...args),
  warn: (...args) => console.log(stamp(), colored.warn('[WARN]'), ...args),
  error: (...args) => console.error(stamp(), colored.error('[ERRO]'), ...args),
  cmd: (...args) => console.log(stamp(), colored.cmd('[CMD ]'), ...args),
  dim: (...args) => console.log(stamp(), colored.dim('[    ]'), ...args),
};
