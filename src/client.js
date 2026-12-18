import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  Browsers,
  makeCacheableSignalKeyStore,
  ALL_WA_PATCH_NAMES,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { config, prefixes } from './config.js';
import { store } from './store.js';
import { log, onCryptoFailure } from './logger.js';
import { handleMessage } from './handler.js';
import { commands } from './commands/index.js';
import { imageToSticker } from './commands/midia.js';
import {
  getDiagnostics,
  recordConnect,
  recordCryptoRecovery,
  recordDuplicateMessage,
  recordError,
  recordIgnoredMessage,
  recordMessage,
  recordPairing,
  recordReconnect,
  recordSessionFailure,
  recordStaleMessage,
} from './diagnostics.js';
import {
  sleep,
  jidToNumber,
  normalize,
  matchesBadWord,
  extractHosts,
  linkIsAllowed,
  isStaleMessage,
  isNonChatMessage,
  isOwnerNumber,
  TtlMap,
} from './utils.js';
import { participantKey } from './participants.js';
import { acquireInstanceLock } from './instance-lock.js';
import { pruneSessionWrites } from './session-prune.js';
import { backupAndClearSession, backupAndClearSignalSessions } from './session-recovery.js';
import { SentMessageCache } from './sent-message-cache.js';
import { pruneAuthBackups } from './backup-prune.js';
import { flushLogBuffer } from './log-file.js';
import { startDiskWatchdog } from './disk-watch.js';
import { startSessionSnapshotSchedule } from './session-snapshot.js';

let reconnecting = false;
let reconnectAttempts = 0;
let pendingCredsSave = Promise.resolve();
let qrPending = false;
let pairingAttempts = 0;
let lastPairingAttemptAt = 0;
let shutdownHandler = null;
let sessionErrorSocket = null;
let reminderTimer = null;
let lastSessionId = '';
let diskWatchSock = null;
let stopDiskWatch = null;
let stopSessionSnapshot = null;
let recoveryInProgress = false;
let lastRecoveryAt = 0;
let connectedAt = 0;
let activeSock = null;
let connectionWatchdog = null;

let preKeyTimer = null;
let lastSocketActivity = 0;
let lastWatchdogAction = 0;
const healthAlertLastAt = new Map();
const sessionAlertLastAt = new Map();
const sessionFailureCounts = new TtlMap(config.sessionFailureWindowMs, 1000);
const cryptoFailureTimes = [];
const cryptoFailureJids = new Map();
const sessionRepairLastAt = new Map();
let selfIdentity = { lid: '', pn: '' };
const sentMessageCache = new SentMessageCache({
  maxEntries: config.sentMessageCacheSize,
  ttlMs: config.sentMessageCacheTtlMs,
  maxBytes: config.sentMessageCacheMaxBytes,
});

function jidFromSessionId(sessionId = '') {
  const user = String(sessionId || '')
    .split('.')[0]
    .replace(/\D/g, '');
  return user || '';
}

function setSelfIdentity(creds = {}) {
  const lid = String(creds.lid || '').split(':')[0];
  const pn = String(creds.id || '').split(':')[0];
  selfIdentity = {
    lid: lid ? `${lid}@lid` : '',
    pn: pn ? `${pn}@s.whatsapp.net` : '',
  };
  return selfIdentity;
}

function selfIdentityFor(jid = '') {
  const user = String(jid || '').replace(/\D/g, '');
  if (!user) return '';
  if (selfIdentity.lid && user === selfIdentity.lid.split('@')[0]) return selfIdentity.lid;
  if (selfIdentity.pn && user === selfIdentity.pn.split('@')[0]) return selfIdentity.pn;
  return '';
}

function selfDeviceJids(target = '') {
  const [user, server] = String(target || '').split('@');
  if (!user || !server) return [];
  try {
    return fs
      .readdirSync(config.sessionDir)
      .map((name) => /^session-(\d+)\.(\d+)\.json$/.exec(name))
      .filter((match) => match && match[1] === user)
      .map((match) => `${user}:${match[2]}@${server}`);
  } catch {
    return [];
  }
}

async function syncAppState(sock) {
  if (!sock || typeof sock.resyncAppState !== 'function') return false;
  try {
    await sock.resyncAppState([...ALL_WA_PATCH_NAMES], true);
    log.warn('App state sincronizado (assinatura de conversas/notificações).');
    return true;
  } catch (error) {
    log.warn(`Falha ao sincronizar app state: ${error.message}`);
    return false;
  }
}

async function ensurePreKeys(sock, count = 0) {
  if (!sock) return false;
  try {
    if (count > 0 && typeof sock.uploadPreKeys === 'function') {
      await sock.uploadPreKeys(count);
      log.warn(`Pre-keys enviados ao servidor: ${count}`);
      return true;
    }
    if (typeof sock.uploadPreKeysToServerIfRequired === 'function') {
      await sock.uploadPreKeysToServerIfRequired();
      return true;
    }
  } catch (error) {
    log.warn(`Falha ao enviar pre-keys: ${error.message}`);
  }
  return false;
}

async function repairSelfSession(jid = '', { force = false } = {}) {
  const target = selfIdentityFor(jid);
  if (!target) return false;
  const now = Date.now();
  if (now - (sessionRepairLastAt.get(target) || 0) < config.sessionRepairCooldownMs) return false;
  sessionRepairLastAt.set(target, now);
  const sock = activeSock;
  if (!sock) return false;
  try {
    const deviceJids = selfDeviceJids(target);
    if (config.logLevel === 'debug') {
      log.dim(
        `REPAIR target=${target} devices=${deviceJids.join(',') || 'nenhuma'} force=${force} assertSessions=${typeof sock.assertSessions}`
      );
    }
    let fetched = false;
    if (typeof sock.assertSessions === 'function' && deviceJids.length) {
      if (force) await ensurePreKeys(sock, 30);
      fetched = Boolean(await sock.assertSessions(deviceJids, force));
      log.warn(
        `Sessões Signal dos aparelhos do dono ${force ? 'renovadas' : 'verificadas'}: ${deviceJids.join(', ')}${fetched ? ' (nova sessão criada)' : ''}`
      );
    }
    if (!fetched && !force) {
      log.warn(`Sessões existentes mantidas para ${target} (ratchet preservado).`);
      return false;
    }
    await sock.sendMessage(target, { text: '🔧 Sincronizando a sessão do bot...' });
    log.warn(`Reparo de sessão disparado para ${target} (ratchet ressincronizado).`);
    return true;
  } catch (error) {
    log.warn(`Falha no reparo de sessão para ${target}: ${error.message}`);
    return false;
  }
}

function collectFailingJids(limit = 5) {
  const minCount = Math.max(3, Math.floor(config.sessionFailureThreshold / 2));
  return [...cryptoFailureJids.entries()]
    .filter(([, value]) => value.count >= minCount)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, limit)
    .map(([jid]) => jid);
}

function registerSessionFailure({ error = 'erro de sessão', jid = '', session = '' } = {}) {
  const now = Date.now();
  cryptoFailureTimes.push(now);
  while (cryptoFailureTimes.length && now - cryptoFailureTimes[0] > config.sessionFailureWindowMs) {
    cryptoFailureTimes.shift();
  }
  const key = `${jid}|${session}|${error}`;
  const failures = sessionFailureCounts.get(key) || { count: 0, first: now };
  failures.count += 1;
  sessionFailureCounts.set(key, failures);
  if (jid) {
    const entry = cryptoFailureJids.get(jid) || { count: 0, first: now };
    entry.count += 1;
    cryptoFailureJids.set(jid, entry);
  }
  recordSessionFailure(error);
  const detalhe = String(error);
  if (/PreKeyError|Invalid PreKey|Missing SignedPreKey/i.test(detalhe)) {
    void ensurePreKeys(activeSock, 30);
  }
  const count = cryptoFailureTimes.length;
  const first = cryptoFailureTimes[0] || now;
  const perJidCount = jid ? cryptoFailureJids.get(jid)?.count || 0 : 0;
  const counterQuebrado =
    /MessageCounterError|Over \d+ messages|closed session|Bad MAC|PreKeyError|Invalid PreKey/i.test(detalhe) &&
    !/Failed to decrypt message with any known session|No matching sessions/i.test(detalhe);
  if (perJidCount >= config.sessionRepairFailureThreshold) {
    void repairSelfSession(jid, { force: counterQuebrado });
  }
  const perKeyTrigger =
    failures.count >= config.sessionFailureThreshold && now - failures.first >= config.sessionFailureMinDurationMs;
  const aggregateTrigger = count >= config.sessionFailureThreshold && now - first >= config.sessionFailureMinDurationMs;
  if (!perKeyTrigger && !aggregateTrigger) return false;
  if (connectedAt && now - connectedAt < config.sessionFailureGraceMs) return false;
  void recoverSession('criptografia', { jids: collectFailingJids() });
  return true;
}

onCryptoFailure(({ detail }) => {
  const session = lastSessionId || '';
  registerSessionFailure({
    error: String(detail || 'falha criptográfica').slice(0, 120),
    jid: jidFromSessionId(session),
    session,
  });
});

export async function flushSession() {
  try {
    await pendingCredsSave;
  } catch (error) {
    log.error(`Falha ao salvar sessão no encerramento: ${error.message}`);
  }
}

async function recoverSession(reason, { jids = [] } = {}) {
  if (!config.autoSessionRecovery || recoveryInProgress) return false;
  const now = Date.now();
  if (now - lastRecoveryAt < config.autoRecoveryCooldownMs) return false;

  if (reason === 'criptografia') {
    if (!activeSock) return false;
    recoveryInProgress = true;
    lastRecoveryAt = now;
    try {
      if (!config.destructiveSessionRecovery) {
        const scope = jids.length ? jids.join(', ') : 'sessões Signal';
        const message = `Falhas criptográficas detectadas em ${scope}. Sessões mantidas intactas (recuperação destrutiva desativada).`;
        log.warn(message);
        await sendHealthAlert(
          diskWatchSock || sessionErrorSocket || activeSock,
          message,
          'recuperacao:criptografia'
        ).catch(() => {});
        await flushSession();
        return true;
      }
      const backup = backupAndClearSignalSessions({ reason: 'cripto', jids });
      if (!backup) return false;
      const scope = jids.length ? `sessões de ${jids.join(', ')}` : 'todas as sessões Signal';
      const message = `Recuperação automática (criptografia): ${scope} movidas para ${backup}. Reconectando sem novo pareamento.`;
      log.warn(message);
      recordCryptoRecovery();
      recordError(message);
      for (const jid of jids) cryptoFailureJids.delete(jid);
      cryptoFailureTimes.length = 0;
      await sendHealthAlert(
        diskWatchSock || sessionErrorSocket || activeSock,
        message,
        'recuperacao:criptografia'
      ).catch(() => {});
      await flushSession();
      forceReconnect(activeSock, 'recuperação de sessão (criptografia)');
      return true;
    } catch (error) {
      log.error(`Falha na recuperação automática de sessão: ${error.message}`);
      return false;
    } finally {
      recoveryInProgress = false;
    }
  }

  if (!shutdownHandler) return false;
  recoveryInProgress = true;
  lastRecoveryAt = now;
  try {
    let backup;
    try {
      backup = backupAndClearSession({ reason });
    } catch (error) {
      log.error(`Falha ao backupear sessão para recuperação automática: ${error.message}`);
      return false;
    }
    if (!backup) return false;
    const message = `Recuperação automática (${reason}): sessão salva em ${backup}. Reiniciando para gerar novo pareamento.`;
    log.error(message);
    await sendHealthAlert(diskWatchSock || sessionErrorSocket, message, `recuperacao:${reason}`).catch(() => {});
    await flushLogBuffer();
    await flushSession();
    await shutdownHandler(1);
    return true;
  } finally {
    recoveryInProgress = false;
  }
}

function handleBaileysLog(line) {
  const text = String(line).trim();
  if (!text) return;
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return;
  }
  if (config.logLevel === 'debug') console.log(text);
  const level = Number(record.level) || 0;
  if (level < 40) return;
  const details = [record.msg, record.err?.name, record.err?.message, record.err?.stack, record.stack].join(' ');
  if (
    !/PreKeyError|MessageCounterError|Bad MAC|Failed to decrypt|No matching sessions|Invalid PreKey|Missing SignedPreKey/i.test(
      details
    )
  )
    return;
  const session = record.session || record.err?.session || lastSessionId || '';
  const jid = record.jid || record.remoteJid || record.err?.jid || (session ? session.replace(/\.\d+$/, '') : '');
  const error = record.err?.message || record.err?.name || record.msg || 'erro de sessão';
  const now = Date.now();
  if (now - (sessionAlertLastAt.get(`${jid}|${session}|${error}`) || 0) >= config.alertThrottleMs) {
    sessionAlertLastAt.set(`${jid}|${session}|${error}`, now);
    const message = `Falha criptográfica de sessão (${error}) jid=${jid || 'desconhecido'} session=${session || 'desconhecida'}. Se persistir, rode npm run reset:session.`;
    log.warn(message);
    if (sessionErrorSocket) sendHealthAlert(sessionErrorSocket, message, `${jid}|${session}|${error}`).catch(() => {});
  }
  registerSessionFailure({ error, jid, session });
}

async function sendHealthAlert(sock, text, key = text) {
  if (!config.healthAlerts) return;
  const jid = config.healthAlertJid || (config.ownerNumber ? `${config.ownerNumber}@s.whatsapp.net` : '');
  if (!jid) return;
  const now = Date.now();
  if (now - (healthAlertLastAt.get(key) || 0) < config.alertThrottleMs) return;
  healthAlertLastAt.set(key, now);
  try {
    await sock.sendMessage(jid, { text: `[ALERTA] ${config.botName}: ${text}` });
  } catch {
    healthAlertLastAt.delete(key);
  }
}

async function syncBotName(sock, attempt = 0) {
  try {
    if (typeof sock.updateProfileName === 'function' && config.botName) {
      await sock.updateProfileName(config.botName);
      log.dim(`Nome do perfil: ${config.botName}`);
    }
  } catch (error) {
    const msg = String(error?.message || error);
    if (/app state key not present/i.test(msg) && attempt < 3) {
      log.dim('Nome do perfil adiado: aguardando sincronização do app state.');
      setTimeout(() => syncBotName(sock, attempt + 1).catch(() => {}), 30000).unref?.();
      return;
    }
    log.warn(`Não foi possível atualizar o nome do perfil: ${msg}`);
  }
}

function forceReconnect(sock, reason) {
  if (reconnecting) return;
  reconnecting = true;
  connectedAt = 0;
  log.warn(`Watchdog de conexão: ${reason}. Forçando reconexão...`);
  if (sessionErrorSocket === sock) sessionErrorSocket = null;
  if (diskWatchSock === sock) diskWatchSock = null;
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = null;
  try {
    sock.ev.removeAllListeners();
  } catch {}
  try {
    sock.ws?.socket?.terminate?.();
  } catch {}
  try {
    sock.ws?.close?.();
  } catch {}
  try {
    sock.end?.(new Error(`watchdog: ${reason}`));
  } catch {}
  reconnectAttempts += 1;
  const wait = Math.max(1000, config.reconnectDelay);
  setTimeout(() => {
    reconnecting = false;
    connect().catch((error) => log.error(`Falha ao reconectar (watchdog): ${error.message}`));
  }, wait).unref?.();
}

function runConnectionWatchdog() {
  const sock = activeSock;
  if (!sock) return;
  if (reconnecting || qrPending || recoveryInProgress) return;
  const now = Date.now();
  const idle = now - lastSocketActivity;
  const open = Boolean(sock.ws?.isOpen);
  if (open && idle < config.connectionWatchdogTimeoutMs) return;
  if (now - lastWatchdogAction < config.connectionWatchdogIntervalMs) return;
  lastWatchdogAction = now;
  const reason = open ? `sem atividade há ${Math.round(idle / 1000)}s` : 'socket fechado sem reconexão';
  forceReconnect(sock, reason);
}

function startConnectionWatchdog() {
  if (!config.connectionWatchdog || connectionWatchdog) return;
  connectionWatchdog = setInterval(runConnectionWatchdog, Math.max(15000, config.connectionWatchdogIntervalMs));
  connectionWatchdog.unref?.();
}

export function stopConnectionWatchdog() {
  if (connectionWatchdog) clearInterval(connectionWatchdog);
  connectionWatchdog = null;
}

export async function connect() {
  const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir);
  const originalKeysGet = state.keys.get.bind(state.keys);
  state.keys.get = async (type, ids) => {
    if (type === 'session' && ids?.[0]) lastSessionId = ids[0];
    return originalKeysGet(type, ids);
  };
  pruneSessionWrites(state.keys, config.sessionKeepPerFile);
  let version;
  let isLatest;
  try {
    ({ version, isLatest } = await fetchLatestWaWebVersion({}));
  } catch {
    ({ version, isLatest } = await fetchLatestBaileysVersion());
  }
  const whatsAppVersion = version.join('.');
  log.boot(`Versão do WhatsApp: ${whatsAppVersion} ${isLatest ? '(atual)' : '(desatualizada)'}`);

  sentMessageCache.setSelfJids([state.creds.me?.id, state.creds.me?.lid]);
  setSelfIdentity(state.creds.me || {});

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
    },
    logger: pino({ level: config.baileysLogLevel }, { write: handleBaileysLog }),
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: true,
    defaultQueryTimeoutMs: 60000,
    maxMsgRetryCount: config.maxMsgRetryCount,
    retryRequestDelayMs: config.retryRequestDelayMs,
    getMessage: async (key) => sentMessageCache.resolve(key),
    getRetryDestination: (key, ids) => sentMessageCache.resolveDestination(key, ids),
  });
  sessionErrorSocket = sock;
  diskWatchSock = sock;
  activeSock = sock;
  lastSocketActivity = Date.now();
  try {
    for (const event of ['message', 'ping', 'pong']) {
      sock.ws?.on?.(event, () => {
        if (activeSock === sock) lastSocketActivity = Date.now();
      });
    }
  } catch {}
  startConnectionWatchdog();
  if (!preKeyTimer) {
    preKeyTimer = setInterval(
      () => {
        if (activeSock === sock) void ensurePreKeys(sock);
      },
      Math.max(5 * 60 * 1000, config.preKeyTopUpIntervalMs)
    );
    preKeyTimer.unref?.();
  }

  if (!reminderTimer) {
    reminderTimer = setInterval(() => {
      for (const reminder of store.dueReminders()) {
        sock
          .sendMessage(reminder.jid, { text: `⏰ *Lembrete*: ${reminder.text}` }, { mentions: reminder.mentions || [] })
          .then(() => store.removeReminder(reminder.id))
          .catch((error) => {
            log.warn(`Lembrete ${reminder.id} falhou: ${error.message}`);
            store.removeReminder(reminder.id);
          });
      }
    }, 15000);
    reminderTimer.unref?.();
  }

  const ownMessageIds = new Set();
  const originalSendMessage = sock.sendMessage.bind(sock);
  sock.sendMessage = async (...args) => {
    const result = await originalSendMessage(...args);
    const id = result?.key?.id;
    if (id) {
      ownMessageIds.add(id);
      if (ownMessageIds.size > 500) {
        ownMessageIds.delete(ownMessageIds.values().next().value);
      }
      if (result?.message) {
        sentMessageCache.set(id, { jid: args[0], message: result.message });
      }
    }
    if (config.logLevel === 'debug') {
      log.dim(`ENVIO id=${id || '?'} jid=${args[0] || '?'} payload=${JSON.stringify(args[1] || {}).slice(0, 160)}`);
    }
    return result;
  };

  const hasExistingIdentity = Boolean(
    state.creds.registered || /:\d+@/.test(state.creds.me?.id || '') || state.creds.lid
  );
  const needsPairing = Boolean(config.pairingPhone && !hasExistingIdentity);

  sock.groupMetadataCache = new TtlMap(10 * 60 * 1000, 500);
  sock.lidToJid = new TtlMap(30 * 60 * 1000, 2000);

  sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
    if (lid && jid) sock.lidToJid.set(lid, jid);
  });

  sock.ev.on('creds.update', () => {
    pendingCredsSave = pendingCredsSave
      .catch(() => {})
      .then(saveCreds)
      .catch((error) => {
        log.error(`Falha ao salvar sessão: ${error.message}`);
      });
  });

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr, isNewLogin }) => {
    if (isNewLogin) {
      state.creds.registered = true;
      recordPairing();
      await saveCreds().catch(() => {});
    }
    if (qr) {
      qrPending = true;
      console.log('');
      qrcode.generate(qr, { small: true });
      log.warn('Escaneie o QR Code com o WhatsApp (Aparelhos conectados).');
      if (config.qrPayloadFile) {
        try {
          fs.writeFileSync(config.qrPayloadFile, qr);
        } catch (error) {
          log.error(`Falha ao salvar payload do QR: ${error.message}`);
        }
      }
      if (needsPairing) {
        const now = Date.now();
        const canRequest =
          pairingAttempts < config.pairingMaxAttempts && now - lastPairingAttemptAt >= config.pairingRetryCooldownMs;
        if (canRequest) {
          pairingAttempts += 1;
          lastPairingAttemptAt = now;
          await sleep(3000);
          try {
            const code = await sock.requestPairingCode(config.pairingPhone);
            log.warn(`Código de pareamento (${pairingAttempts}/${config.pairingMaxAttempts}): ${code}`);
          } catch (error) {
            log.error(`Falha ao gerar código de pareamento: ${error.message}`);
          }
        }
      }
    }
    if (connection === 'open') {
      reconnectAttempts = 0;
      connectedAt = Date.now();
      lastSocketActivity = Date.now();
      const device = jidToNumber(sock.user?.id) || 'desconhecido';
      recordConnect({ device, version: whatsAppVersion, registered: Boolean(state.creds.registered) });
      log.ok(`Conectado como ${device}`);
      await ensurePreKeys(sock, config.preKeyUploadOnConnect);
      await syncAppState(sock);
      await syncBotName(sock);
      if (qrPending) {
        qrPending = false;
        await sendHealthAlert(sock, 'Novo QR Code conectado com sucesso.', 'qr-connected');
      }
      return;
    }
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      const restartRequired = statusCode === DisconnectReason.restartRequired;
      log.warn(`Conexão fechada (${statusCode || 'motivo desconhecido'}).`);
      let fatalCode = null;

      if (restartRequired) {
        log.warn('Servidor solicitou reinício da conexão (515). Reconectando imediatamente.');
        reconnectAttempts = 0;
      }

      if (loggedOut) {
        const diagnostics = getDiagnostics();
        const pairedRecently =
          diagnostics.pairingAt > 0 && Date.now() - diagnostics.pairingAt < config.freshPairingGraceMs;
        if (!hasExistingIdentity) {
          log.warn('Sessão ainda não vinculada (401). Aguardando pareamento — um novo QR Code será exibido.');
        } else if (pairedRecently) {
          log.warn('Sessão desvinculada logo após o pareamento. Mantendo a sessão e reconectando.');
          recordError('401 logo após o pareamento');
          await flushSession();
        } else {
          await sendHealthAlert(sock, 'Sessão desvinculada pelo WhatsApp.', 'logged-out');
          await flushSession();
          if (config.clearSessionOnLogout) {
            fs.rmSync(config.sessionDir, { recursive: true, force: true });
            log.warn('Sessão removida (CLEAR_SESSION_ON_LOGOUT=true).');
            fatalCode = 1;
          } else if (config.autoSessionRecovery && shutdownHandler) {
            try {
              const backup = backupAndClearSession({ reason: 'logout' });
              log.warn(
                backup
                  ? `Sessão desvinculada salva em ${backup}. Reiniciando para gerar novo pareamento.`
                  : 'Sessão desvinculada já estava limpa. Reiniciando para gerar novo pareamento.'
              );
            } catch (error) {
              log.error(`Falha ao limpar sessão desvinculada: ${error.message}`);
            }
            fatalCode = 1;
          } else {
            log.warn(
              'Sessão preservada em auth_info/. Se o vínculo foi realmente removido, rode: npm run reset:session'
            );
            fatalCode = 1;
          }
        }
      } else if (config.maxReconnects > 0 && reconnectAttempts >= config.maxReconnects) {
        await sendHealthAlert(sock, `Limite de ${config.maxReconnects} reconexões atingido.`, 'max-reconnects');
        log.error(`Limite de ${config.maxReconnects} reconexões atingido.`);
        fatalCode = 1;
      }

      if (sessionErrorSocket === sock) sessionErrorSocket = null;
      if (diskWatchSock === sock) diskWatchSock = null;
      if (connectedAt) connectedAt = 0;
      if (reminderTimer) clearInterval(reminderTimer);
      reminderTimer = null;
      try {
        sock.ev.removeAllListeners();
      } catch {}
      try {
        sock.end?.();
      } catch {}

      if (fatalCode !== null) {
        await shutdownHandler?.(fatalCode);
        return;
      }
      if (reconnecting) return;
      reconnecting = true;
      reconnectAttempts += 1;
      const base = Math.max(1000, config.reconnectDelay);
      const capped = Math.min(base * 2 ** Math.min(reconnectAttempts - 1, 6), 5 * 60 * 1000);
      const wait = hasExistingIdentity ? capped + Math.floor(Math.random() * Math.min(capped * 0.2, 30000)) : base;
      if (!hasExistingIdentity) reconnectAttempts = 0;
      const limit = config.maxReconnects > 0 ? `/${config.maxReconnects}` : '';
      recordReconnect();
      log.warn(`Reconectando em ${(wait / 1000).toFixed(1)}s (tentativa ${reconnectAttempts}${limit})...`);
      await sleep(wait);
      reconnecting = false;
      connect().catch((error) => log.error(`Falha ao reconectar: ${error.message}`));
    }
  });

  sock.ev.on('groups.update', async (updates) => {
    for (const update of updates) {
      if (!update.id) continue;
      try {
        sock.groupMetadataCache.set(update.id, await sock.groupMetadata(update.id));
      } catch {}
    }
  });

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (!action || !participants?.length) return;
    try {
      sock.groupMetadataCache.set(id, await sock.groupMetadata(id));
    } catch {}
    if (action !== 'add' || !store.group(id).welcome) return;
    const group = store.group(id);
    for (const participant of participants) {
      const text = group.welcomeText.replace(/@user/g, `@${participant.split('@')[0]}`);
      try {
        await sock.sendMessage(id, { text }, { mentions: [participant] });
      } catch {}
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (config.logIncomingMessages) log.dim(`UPSERT type=${type} count=${messages?.length || 0}`);
    if (config.logLevel === 'debug') {
      const ids = (messages || []).map((item) => `${item?.key?.id || '?'}:${item?.messageTimestamp || 0}`).join(',');
      log.dim(`UPSERT_DEBUG type=${type} ids=${ids}`);
    }
    if (type !== 'notify') return;
    for (const msg of messages || []) {
      if (!msg?.message) continue;
      if (isStaleMessage(msg, config.maxMessageAge)) {
        recordStaleMessage();
        if (config.logLevel === 'debug') log.dim(`Mensagem antiga ignorada: ${msg.key?.id || 'sem id'}`);
        continue;
      }
      const messageId = msg.key?.id;
      if (messageId && !store.markMessageProcessed(messageId)) {
        recordDuplicateMessage();
        if (config.logLevel === 'debug') log.dim(`Mensagem duplicada ignorada: ${messageId}`);
        continue;
      }
      if (isNonChatMessage(msg)) {
        recordIgnoredMessage();
        continue;
      }
      msg.upsertType = type;
      let ownerGameAnswer = false;
      if (msg.key?.fromMe) {
        const id = msg.key.id;
        if (ownMessageIds.has(id)) {
          ownMessageIds.delete(id);
          recordIgnoredMessage();
          continue;
        }
        const text = messageText(msg).trim();
        const hasPrefix = prefixes.some((prefix) => text.startsWith(prefix));
        if (!hasPrefix) {
          if (!looksLikeGameAnswer(text)) {
            recordIgnoredMessage();
            continue;
          }
          ownerGameAnswer = true;
        }
      }
      recordMessage();
      if (config.autoRead && typeof sock.readMessages === 'function') {
        sock.readMessages([msg.key]).catch(() => {});
      }
      const jid = msg.key.remoteJid;
      if (config.logIncomingMessages) {
        log.dim(`MSG ${jid} ${msg.key?.participant || ''} :: ${messageText(msg).slice(0, 160)}`);
      }
      if (jid?.endsWith('@g.us') && !sock.groupMetadataCache.has(jid)) {
        sock
          .groupMetadata(jid)
          .then((metadata) => sock.groupMetadataCache.set(jid, metadata))
          .catch(() => {});
      }
      if (jid?.endsWith('@g.us') && !ownerGameAnswer) {
        const blocked = await moderate(sock, msg, jid, store);
        if (blocked) continue;
        handleAutoResponse(sock, msg, jid, store);
        const m = unwrapMessage(msg.message);
        if (m?.imageMessage && store.group(jid).autofigu) {
          autoSticker(sock, msg, jid);
        }
      }
      await handleMessage(sock, msg, store, commands);
    }
  });

  return sock;
}

export function unwrapMessage(message = {}) {
  return (
    message?.ephemeralMessage?.message ||
    message?.viewOnceMessage?.message ||
    message?.viewOnceMessageV2?.message ||
    message?.viewOnceMessageV2Extension?.message ||
    message?.documentWithCaptionMessage?.message ||
    message ||
    {}
  );
}

export function messageText(msg) {
  const m = unwrapMessage(msg.message);
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.audioMessage?.caption ||
    m.documentMessage?.caption ||
    ''
  );
}

export function looksLikeGameAnswer(text) {
  return /^\d+$/.test(text) || /^[a-zà-ÿ]$/i.test(text);
}

export function handleAutoResponse(sock, msg, jid, dataStore = store) {
  const group = dataStore.group(jid);
  if (!group.autoResponseEnabled || !group.autoResponses?.length) return;
  const text = messageText(msg);
  if (!text || /^[!/]/.test(text.trim())) return;
  const needle = normalize(text);
  const match = group.autoResponses.find((entry) => needle.includes(normalize(entry.trigger)));
  if (!match) return;
  sock.sendMessage(jid, { text: match.response }, { quoted: msg }).catch(() => {});
}

async function autoSticker(sock, msg, jid) {
  try {
    const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: sock.logger });
    const sticker = await imageToSticker(buffer);
    await sock.sendMessage(jid, { sticker }, { quoted: msg });
  } catch (error) {
    log.warn(`Autofigu falhou: ${error.message}`);
  }
}

export async function moderate(sock, msg, jid, dataStore = store) {
  const group = dataStore.group(jid);
  const sender = msg.key.participant || jid;
  const members = sock.groupMetadataCache.get(jid)?.participants || [];
  const participantCtx = { groupMembers: members, msg, sock };
  const senderKey = participantKey(participantCtx, sender);
  const ownNumber = jidToNumber(sock.user?.id);
  const isPrivileged =
    members.some((member) => member.admin && participantKey(participantCtx, member.id) === senderKey) ||
    isOwnerNumber(config.ownerNumber, senderKey) ||
    (Boolean(msg.key?.fromMe) && isOwnerNumber(config.ownerNumber, ownNumber));
  if (isPrivileged) return false;

  const text = messageText(msg);
  const isMuted = (group.muted || []).some((jid) => participantKey(participantCtx, jid) === senderKey);
  const isBlacklisted = (group.blacklist || []).some((jid) => participantKey(participantCtx, jid) === senderKey);
  const hasLink = group.antilink && extractHosts(text).length > 0 && !linkIsAllowed(text, group.allowedDomains);
  const hasBadWord = group.filter && matchesBadWord(group, text);
  if (!isMuted && !isBlacklisted && !hasLink && !hasBadWord) return false;

  let reason = 'Você está silenciado neste grupo.';
  if (isBlacklisted) reason = 'Você está na lista negra deste grupo.';
  else if (hasLink) reason = 'Links não são permitidos neste grupo.';
  else if (hasBadWord) reason = 'Linguagem inadequada não é permitida.';

  try {
    await sock.sendMessage(jid, { delete: msg.key });
    await sock.sendMessage(jid, {
      text: `@${sender.split('@')[0]} ${reason}`,
      mentions: [sender],
    });
  } catch {}
  return true;
}

export async function startBot() {
  let releaseLock;
  try {
    releaseLock = acquireInstanceLock();
  } catch (error) {
    log.error(error.message);
    throw error;
  }

  store.startAutoSave();
  log.boot(`${config.botName} iniciando...`);
  log.info(`Prefixo: ${config.prefix} | Comandos: ${commands.length} | Dono: ${config.ownerNumber || '—'}`);
  const hasSession = fs.existsSync(path.join(config.sessionDir, 'creds.json'));
  if (hasSession) log.ok('Sessão encontrada em auth_info/ — conectando sem QR Code.');
  else log.warn('Nenhuma sessão salva. Um QR Code será exibido na primeira conexão.');

  const backups = pruneAuthBackups({
    root: path.join(config.dataDir, 'auth-backups'),
    keep: config.backupKeep,
    maxAgeDays: config.backupMaxAgeDays,
  });
  if (backups.removed.length) {
    log.info(`Backups de sessão removidos: ${backups.removed.length} (${backups.kept} mantidos).`);
  }

  let shuttingDown = false;
  const shutdown = async (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.warn('Encerrando e salvando sessão...');
    stopDiskWatch?.();
    stopDiskWatch = null;
    stopSessionSnapshot?.();
    stopSessionSnapshot = null;
    if (reminderTimer) clearInterval(reminderTimer);
    reminderTimer = null;
    stopConnectionWatchdog();
    activeSock = null;
    await flushSession();
    flushLogBuffer();
    store.stop();
    releaseLock();
    process.exit(code);
  };
  shutdownHandler = shutdown;
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  stopSessionSnapshot = startSessionSnapshotSchedule({
    onBackup: (backup) => log.info(`Snapshot da sessão salvo em ${backup}.`),
  });

  stopDiskWatch = startDiskWatchdog({
    onLow: (stats, cleanup) => {
      const freeMb = (stats.freeBytes / (1024 * 1024)).toFixed(0);
      const cleaned = cleanup.removed.length;
      const freedMb = (cleanup.freedBytes / (1024 * 1024)).toFixed(0);
      const message = `Disco com apenas ${freeMb} MB livres. Limpeza removeu ${cleaned} arquivo(s) e liberou ${freedMb} MB.`;
      log.warn(message);
      if (diskWatchSock) sendHealthAlert(diskWatchSock, message, 'disk-low').catch(() => {});
    },
    onClean: (stats) => {
      const freeMb = (stats.freeBytes / (1024 * 1024)).toFixed(0);
      log.ok(`Disco normal: ${freeMb} MB livres.`);
    },
  });

  try {
    return await connect();
  } catch (error) {
    stopDiskWatch?.();
    stopDiskWatch = null;
    stopSessionSnapshot?.();
    stopSessionSnapshot = null;
    releaseLock();
    throw error;
  }
}
