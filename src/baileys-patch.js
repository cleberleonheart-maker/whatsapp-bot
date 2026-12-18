import fs from 'node:fs';
import path from 'node:path';

export const BAILEYS_MESSAGES_RECV = path.join(
  'node_modules',
  '@whiskeysockets',
  'baileys',
  'lib',
  'Socket',
  'messages-recv.js'
);

const ANCHOR = /^(\s*)const linkCodeCompanionReg = getBinaryNodeChild\(node, 'link_code_companion_reg'\);$/m;
const GUARD = "if (!getBinaryNodeChildBuffer(linkCodeCompanionReg, 'primary_identity_pub')) {";

const RETRY_ANCHOR = /^(\s*)const msgs = await Promise\.all\(ids\.map\(id => getMessage\(\{ \.\.\.key, id \}\)\)\);$/m;
const RETRY_DEST_MARKER = 'const retryDestination = key.remoteJid';
const RETRY_GUARD = '[RETRY] Retry receipt sem mensagem em cache';
const RETRY_RELAY_LOG = '[RETRY] Mensagem reenviada';

export function patchBaileysSource(source) {
  if (source.includes(GUARD)) return { changed: false, reason: 'already-patched', source };
  const match = source.match(ANCHOR);
  if (!match) return { changed: false, reason: 'anchor-missing', source };
  const indent = match[1];
  const guard = [
    `${indent}if (!getBinaryNodeChildBuffer(linkCodeCompanionReg, 'primary_identity_pub')) {`,
    `${indent}    break;`,
    `${indent}}`,
  ].join('\n');
  const updated = source.replace(ANCHOR, `${match[0]}\n${guard}`);
  return { changed: true, reason: 'patched', source: updated };
}

export function patchRetryReceiptSource(source) {
  let updated = source;
  let changed = false;

  if (!updated.includes(RETRY_DEST_MARKER)) {
    const match = updated.match(RETRY_ANCHOR);
    if (!match) return { changed: false, reason: 'anchor-missing', source };
    const indent = match[1];
    const block = [
      `${indent}${RETRY_DEST_MARKER} || (typeof config.getRetryDestination === 'function' ? config.getRetryDestination(key, ids) : undefined);`,
      `${indent}const msgs = await Promise.all(ids.map(id => getMessage({ ...key, id, remoteJid: retryDestination })));`,
    ].join('\n');
    updated = updated.replace(RETRY_ANCHOR, block);
    changed = true;
  }

  if (!updated.includes('const remoteJid = retryDestination;')) {
    const remoteMatch = updated.match(/^(\s*)const remoteJid = key\.remoteJid;$/m);
    if (remoteMatch) {
      updated = updated.replace(remoteMatch[0], `${remoteMatch[1]}const remoteJid = retryDestination;`);
      changed = true;
    }
  }

  if (!updated.includes(RETRY_GUARD)) {
    const guardAnchor = updated.match(
      /^(\s*)const msgs = await Promise\.all\(ids\.map\(id => getMessage\(\{ \.\.\.key, id, remoteJid: retryDestination \}\)\)\);$/m
    );
    if (!guardAnchor) return { changed: false, reason: 'anchor-missing', source: updated };
    const indent = guardAnchor[1];
    const guard = [
      `${indent}if (!msgs.some(Boolean)) {`,
      `${indent}    console.warn(\`[RETRY] Retry receipt sem mensagem em cache (ids=\${ids.join(',')}, jid=\${key.remoteJid || 'desconhecido'}) - sessao nova nao forcada\`);`,
      `${indent}    return;`,
      `${indent}}`,
    ].join('\n');
    updated = updated.replace(guardAnchor[0], `${guardAnchor[0]}\n${guard}`);
    changed = true;
  }

  if (updated.includes('await relayMessage(key.remoteJid, msg, msgRelayOpts);')) {
    updated = updated.replace(
      'await relayMessage(key.remoteJid, msg, msgRelayOpts);',
      'await relayMessage(remoteJid, msg, msgRelayOpts);'
    );
    changed = true;
  }

  if (!updated.includes(RETRY_RELAY_LOG)) {
    const relayMatch = updated.match(/^(\s*)await relayMessage\(remoteJid, msg, msgRelayOpts\);$/m);
    if (relayMatch) {
      const relayIndent = relayMatch[1];
      const relayLog = `${relayIndent}console.log(\`[RETRY] Mensagem reenviada id=\${ids[i]} jid=\${remoteJid || 'desconhecido'} participante=\${participant}\`);`;
      updated = updated.replace(relayMatch[0], `${relayMatch[0]}\n${relayLog}`);
      changed = true;
    }
  } else if (updated.includes("jid=${key.remoteJid || 'desconhecido'} participante=${participant}")) {
    updated = updated.replace(
      "jid=${key.remoteJid || 'desconhecido'} participante=${participant}",
      "jid=${remoteJid || 'desconhecido'} participante=${participant}"
    );
    changed = true;
  }

  if (!changed) return { changed: false, reason: 'already-patched', source: updated };
  return { changed: true, reason: 'patched', source: updated };
}

export function applyBaileysCompanionGuard({ root = process.cwd(), fsImpl = fs } = {}) {
  const file = path.join(root, BAILEYS_MESSAGES_RECV);
  if (!fsImpl.existsSync(file)) return { status: 'missing', changed: false, file };
  const source = fsImpl.readFileSync(file, 'utf8');
  const result = patchBaileysSource(source);
  if (result.changed) fsImpl.writeFileSync(file, result.source);
  return { status: result.reason, changed: result.changed, file };
}

export function applyBaileysRetryGuard({ root = process.cwd(), fsImpl = fs } = {}) {
  const file = path.join(root, BAILEYS_MESSAGES_RECV);
  if (!fsImpl.existsSync(file)) return { status: 'missing', changed: false, file };
  const source = fsImpl.readFileSync(file, 'utf8');
  const result = patchRetryReceiptSource(source);
  if (result.changed) fsImpl.writeFileSync(file, result.source);
  return { status: result.reason, changed: result.changed, file };
}

export function applyBaileysPatches({ root = process.cwd(), fsImpl = fs } = {}) {
  const companion = applyBaileysCompanionGuard({ root, fsImpl });
  const retry = applyBaileysRetryGuard({ root, fsImpl });
  return {
    file: companion.file,
    changed: companion.changed || retry.changed,
    status: companion.status === 'missing' ? 'missing' : retry.status,
    companion,
    retry,
  };
}
