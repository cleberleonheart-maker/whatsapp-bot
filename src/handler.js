import { prefixes, config } from './config.js';
import { findCommand } from './commands/index.js';
import { handleGameMessage } from './commands/jogos.js';
import { handleMessage as handleNovosJogos } from './commands/jogosnovos.js';
import { handleMessage as handleRpgMessage } from './commands/rpg.js';
import { appendSignature, jidToNumber, normalize, isOwnerNumber, isNonChatMessage, TtlMap } from './utils.js';
import { participantKey } from './participants.js';
import { log } from './logger.js';
import { recordCommand, recordDuplicateMessage, recordError } from './diagnostics.js';

const cooldowns = new Map();
const duplicateCommands = new TtlMap(Math.max(1000, config.duplicateCommandWindowMs || 1000), 500);

function unwrapMessage(message = {}) {
  return (
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.documentWithCaptionMessage?.message ||
    message
  );
}

function extractText(message = {}) {
  const m = unwrapMessage(message);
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

function buildContext(sock, msg, store, registry) {
  const jid = msg.key?.remoteJid || '';
  const sender = msg.key?.participant || jid;
  const groupMetadata = jid.endsWith('@g.us') ? sock.groupMetadataCache?.get?.(jid) : null;
  const participants = groupMetadata?.participants || [];
  const participantCtx = { groupMembers: participants, msg, sock };
  const senderKey = participantKey(participantCtx, sender);
  const senderRecord = participants.find((member) => member.id === sender || member.lid === sender);
  const senderName = msg.pushName || senderRecord?.notify || senderRecord?.name || '';
  const isAdmin = participants.some(
    (member) => member.admin && participantKey(participantCtx, member.id) === senderKey
  );
  const body = extractText(msg.message);
  const ownNumber = jidToNumber(sock.user?.id);
  const isOwner =
    isOwnerNumber(config.ownerNumber, senderKey) ||
    (Boolean(msg.key?.fromMe) && isOwnerNumber(config.ownerNumber, ownNumber));

  const ctx = {
    sock,
    msg,
    store,
    registry,
    config,
    jid,
    sender,
    body,
    senderNumber: senderKey || jidToNumber(sender),
    senderName,
    senderKey,
    isGroup: jid.endsWith('@g.us'),
    isAdmin,
    isOwner,
    groupMetadata,
    groupMembers: participants,
    groupConfig: jid.endsWith('@g.us') ? store.group(jid) : null,
    prefix: prefixes.find((prefix) => body.startsWith(prefix)) || config.prefix,
  };

  ctx.args = [];
  ctx.text = '';

  ctx.send = (payload, options = {}) => sock.sendMessage(jid, payload, { quoted: msg, ...options });
  ctx.reply = async (text, options = {}) => {
    const { react, ...sendOptions } = options;
    const result = await sock.sendMessage(
      jid,
      { text: appendSignature(text, config.botSignature) },
      { quoted: msg, ...sendOptions }
    );
    if (react) await ctx.react(react);
    return result;
  };
  ctx.react = (emoji) => sock.sendMessage(jid, { react: { text: emoji, key: msg.key } });

  return ctx;
}

export async function handleMessage(sock, msg, store, registry) {
  if (!msg?.message || isNonChatMessage(msg)) return;
  if (/bot|broadcast/i.test(msg.key?.participant || '')) return;

  const ctx = buildContext(sock, msg, store, registry);
  if (!ctx.body.trim()) return;

  try {
    const hasPrefix = prefixes.some((prefix) => ctx.body.trim().startsWith(prefix));
    if (msg.key?.fromMe && !hasPrefix) {
      return handleGameMessage(ctx);
    }
    if (!hasPrefix) {
      store.trackActivity?.(ctx.jid, ctx.sender, ctx.msg.pushName, 'message');
      const handled = handleGameMessage(ctx) || handleNovosJogos(ctx) || handleRpgMessage(ctx);
      if (!handled) store.addXp(ctx.sender);
      return;
    }

    const afterPrefix = ctx.body.trim().slice(ctx.prefix.length);
    const parsed = /^(\S+)\s*([\s\S]*)$/.exec(afterPrefix);
    const name = parsed?.[1] || '';
    ctx.commandName = normalize(name);
    ctx.text = (parsed?.[2] || '').trim();
    ctx.args = ctx.text.split(/\s+/).filter(Boolean);

    const command = findCommand(ctx.commandName);
    if (config.logLevel === 'debug') {
      const ts = Number(ctx.msg.messageTimestamp || 0);
      log.dim(
        `CMD_DEBUG id=${ctx.msg.key?.id || ''} tipo=${ctx.msg.upsertType || ''} ts=${ts} idadeMs=${ts ? Date.now() - ts * 1000 : 0} jid=${ctx.jid} de=${ctx.sender} pn=${ctx.msg.key?.participantPn || ''} fromMe=${Boolean(ctx.msg.key?.fromMe)}`
      );
    }
    if (!command) {
      if (config.logIncomingMessages) log.dim(`Comando desconhecido: ${ctx.commandName}`);
      return;
    }

    if (command.groupOnly && !ctx.isGroup) return ctx.reply('Este comando só funciona em grupos.');
    if (command.adminOnly && !ctx.isAdmin && !ctx.isOwner) {
      return ctx.reply('Apenas administradores podem usar este comando.');
    }
    if (command.ownerOnly && !ctx.isOwner) return ctx.reply('Comando restrito ao dono do bot.');

    if (!ctx.isOwner && !store.allow(`${ctx.jid}:${ctx.sender}`, 1000)) return;

    if (config.duplicateCommandWindowMs > 0 && msg.key?.fromMe) {
      const duplicateKey = `${ctx.sender}|${ctx.jid}|${ctx.commandName}|${ctx.text.toLowerCase()}`;
      const lastSeen = duplicateCommands.get(duplicateKey) || 0;
      if (Date.now() - lastSeen < config.duplicateCommandWindowMs) {
        recordDuplicateMessage();
        log.warn(`Comando duplicado ignorado (reenvio do WhatsApp): ${ctx.commandName} de ${ctx.senderNumber}`);
        return;
      }
      duplicateCommands.set(duplicateKey, Date.now());
    }

    const cooldownKey = `${ctx.sender}:${ctx.jid}:${command.name}`;
    const last = cooldowns.get(cooldownKey) || 0;
    const elapsed = Date.now() - last;
    const cooldownMs = Number(ctx.groupConfig?.cooldown) || config.cooldown || 0;
    if (elapsed < cooldownMs) {
      return ctx.reply(`⏳ Aguarde ${((cooldownMs - elapsed) / 1000).toFixed(1)}s antes de usar este comando.`);
    }
    cooldowns.set(cooldownKey, Date.now());

    store.trackActivity?.(ctx.jid, ctx.sender, ctx.msg.pushName, 'command');
    store.stats.commands += 1;
    recordCommand();
    store.user(ctx.sender).commands += 1;
    log.cmd(
      `${ctx.commandName} de ${ctx.senderNumber}${ctx.senderName ? ` (${ctx.senderName})` : ''}${ctx.isGroup ? ' em grupo' : ''}`
    );
    if (config.autoPresence && typeof sock.sendPresenceUpdate === 'function') {
      sock.sendPresenceUpdate('composing', ctx.jid).catch(() => {});
    }
    try {
      await command.run(ctx);
    } finally {
      if (config.autoPresence && typeof sock.sendPresenceUpdate === 'function') {
        sock.sendPresenceUpdate('paused', ctx.jid).catch(() => {});
      }
    }
  } catch (error) {
    log.error(`Erro ao processar mensagem: ${error.stack || error.message}`);
    recordError(error.message);
    try {
      await ctx.reply('Ops! Ocorreu um erro ao executar o comando. Tente novamente.');
    } catch {}
  }
}
