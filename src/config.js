import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const packageVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function resolveVersion() {
  try {
    const revisions = execFileSync('git', ['rev-list', '--count', 'HEAD'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return revisions ? `1.0.${revisions}` : packageVersion;
  } catch {
    return packageVersion;
  }
}

function int(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|sim|yes|on)$/i.test(String(value));
}

export const config = {
  version: resolveVersion(),
  prefix: process.env.PREFIX || '!',
  altPrefixes: (process.env.ALT_PREFIXES || '/')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean),
  ownerNumber: (process.env.OWNER_NUMBER || '').replace(/\D/g, ''),
  sessionDir: path.resolve(process.cwd(), process.env.SESSION_DIR || './auth_info'),
  dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || './data/runtime'),
  logLevel: process.env.LOG_LEVEL || 'info',
  baileysLogLevel: process.env.BAILEYS_LOG_LEVEL || (process.env.LOG_LEVEL === 'debug' ? 'debug' : 'error'),
  timezone: process.env.TZ || 'America/Sao_Paulo',
  botName: process.env.BOT_NAME || 'Fênix',
  botDescription: process.env.BOT_DESCRIPTION || 'Fênix — bot de WhatsApp com piadas, jogos e utilidades',
  botLogo: path.resolve(process.cwd(), process.env.BOT_LOGO || './assets/fenix-logo.png'),
  botSignature:
    process.env.BOT_SIGNATURE !== undefined ? process.env.BOT_SIGNATURE : '— 🔥 *Fênix* — piadas, jogos e utilidades',
  rateLimit: int(process.env.RATE_LIMIT, 12),
  cooldown: int(process.env.COOLDOWN_MS, 2500),
  autoRead: bool(process.env.AUTO_READ, true),
  autoPresence: bool(process.env.AUTO_PRESENCE, true),
  welcomeEnabled: bool(process.env.WELCOME_ENABLED, true),
  antilinkDefault: bool(process.env.ANTILINK_DEFAULT, false),
  filterDefault: bool(process.env.FILTER_DEFAULT, false),
  xpPerMessage: int(process.env.XP_PER_MESSAGE, 3),
  reconnectDelay: int(process.env.RECONNECT_DELAY_MS, 5000),
  maxReconnects: int(process.env.MAX_RECONNECTS, 0),
  connectionWatchdog: bool(process.env.CONNECTION_WATCHDOG, true),
  connectionWatchdogIntervalMs: int(process.env.CONNECTION_WATCHDOG_INTERVAL_MS, 60 * 1000),
  connectionWatchdogTimeoutMs: int(process.env.CONNECTION_WATCHDOG_TIMEOUT_MS, 180 * 1000),
  maxMessageAge: int(process.env.MAX_MESSAGE_AGE_MS, 120000),
  ocrApiKey: process.env.OCR_API_KEY || 'helloworld',
  clearSessionOnLogout: bool(process.env.CLEAR_SESSION_ON_LOGOUT, false),
  pairingPhone: process.env.PAIRING_PHONE || '',
  pairingRetryCooldownMs: int(process.env.PAIRING_RETRY_COOLDOWN_MS, 60 * 1000),
  pairingMaxAttempts: int(process.env.PAIRING_MAX_ATTEMPTS, 3),
  freshPairingGraceMs: int(process.env.FRESH_PAIRING_GRACE_MS, 10 * 60 * 1000),
  qrPayloadFile: process.env.QR_PAYLOAD_FILE || '',
  ytdlpBin: process.env.YTDLP_BIN || '',
  videoLimitSeconds: int(process.env.VIDEO_LIMIT_SECONDS, 600),
  instanceLockFile: path.resolve(process.cwd(), process.env.INSTANCE_LOCK_FILE || './data/runtime/bot.lock'),
  logToFile: bool(process.env.LOG_TO_FILE, true),
  logFile: path.resolve(process.cwd(), process.env.LOG_FILE || './data/runtime/bot.log'),
  logMaxBytes: int(process.env.LOG_MAX_BYTES, 5 * 1024 * 1024),
  logMaxFiles: int(process.env.LOG_MAX_FILES, 5),
  healthAlerts: bool(process.env.HEALTH_ALERTS, true),
  healthAlertJid: process.env.HEALTH_ALERT_JID || '',
  alertThrottleMs: int(process.env.ALERT_THROTTLE_MS, 10 * 60 * 1000),
  minFreeDiskMb: int(process.env.MIN_FREE_DISK_MB, 300),
  diskCheckIntervalMs: int(process.env.DISK_CHECK_INTERVAL_MS, 5 * 60 * 1000),
  diskCleanup: bool(process.env.DISK_CLEANUP, true),
  diskBackupKeep: int(process.env.DISK_BACKUP_KEEP, 3),
  backupKeep: int(process.env.BACKUP_KEEP, 50),
  backupMaxAgeDays: int(process.env.BACKUP_MAX_AGE_DAYS, 0),
  autoSessionRecovery: bool(process.env.AUTO_SESSION_RECOVERY, true),
  sessionFailureThreshold: int(process.env.SESSION_FAILURE_THRESHOLD, 20),
  sessionFailureWindowMs: int(process.env.SESSION_FAILURE_WINDOW_MS, 10 * 60 * 1000),
  sessionFailureGraceMs: int(process.env.SESSION_FAILURE_GRACE_MS, 5 * 60 * 1000),
  sessionFailureMinDurationMs: int(process.env.SESSION_FAILURE_MIN_DURATION_MS, 2 * 60 * 1000),
  autoRecoveryCooldownMs: int(process.env.AUTO_RECOVERY_COOLDOWN_MS, 10 * 60 * 1000),
  maxMsgRetryCount: int(process.env.MAX_MSG_RETRY_COUNT, 3),
  retryRequestDelayMs: int(process.env.RETRY_REQUEST_DELAY_MS, 1000),
  sentMessageCacheSize: int(process.env.SENT_MESSAGE_CACHE_SIZE, 64),
  sentMessageCacheTtlMs: int(process.env.SENT_MESSAGE_CACHE_TTL_MS, 10 * 60 * 1000),
  sentMessageCacheMaxBytes: int(process.env.SENT_MESSAGE_CACHE_MAX_BYTES, 2 * 1024 * 1024),
  duplicateCommandWindowMs: int(process.env.DUPLICATE_COMMAND_WINDOW_MS, 60 * 1000),
  sessionRepairCooldownMs: int(process.env.SESSION_REPAIR_COOLDOWN_MS, 5 * 60 * 1000),
  destructiveSessionRecovery: bool(process.env.DESTRUCTIVE_SESSION_RECOVERY, false),
  sessionKeepPerFile: int(process.env.SESSION_KEEP_PER_FILE, 4),
  sessionRepairFailureThreshold: int(process.env.SESSION_REPAIR_FAILURE_THRESHOLD, 3),
  preKeyTopUpIntervalMs: int(process.env.PREKEY_TOPUP_INTERVAL_MS, 15 * 60 * 1000),
  preKeyUploadOnConnect: int(process.env.PREKEY_UPLOAD_ON_CONNECT, 0),
  logSessionErrors: bool(process.env.LOG_SESSION_ERRORS, false),
  logIncomingMessages: bool(process.env.LOG_INCOMING_MESSAGES, false),
};

export const prefixes = [config.prefix, ...config.altPrefixes];
