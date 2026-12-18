import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyBaileysCompanionGuard,
  applyBaileysRetryGuard,
  BAILEYS_MESSAGES_RECV,
  patchBaileysSource,
  patchRetryReceiptSource,
} from '../src/baileys-patch.js';

const SOURCE = `switch (node.tag) {
    case 'link_code_companion_reg':
        const linkCodeCompanionReg = getBinaryNodeChild(node, 'link_code_companion_reg');
        const ref = toRequiredBuffer(getBinaryNodeChildBuffer(linkCodeCompanionReg, 'link_code_pairing_ref'));
}`;

const RETRY_SOURCE = `    const sendMessagesAgain = async (key, ids, retryNode) => {
        const msgs = await Promise.all(ids.map(id => getMessage({ ...key, id })));
        const remoteJid = key.remoteJid;
    };`;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brinca-baileys-patch-'));
}

test('patchBaileysSource insere o guard do companion_reg', () => {
  const result = patchBaileysSource(SOURCE);

  assert.equal(result.changed, true);
  assert.equal(result.reason, 'patched');
  assert.match(result.source, /if \(!getBinaryNodeChildBuffer\(linkCodeCompanionReg, 'primary_identity_pub'\)\) \{/);
  assert.match(result.source, /break;\n\s+\}/);
});

test('patchBaileysSource é idempotente', () => {
  const once = patchBaileysSource(SOURCE).source;
  const twice = patchBaileysSource(once);

  assert.equal(twice.changed, false);
  assert.equal(twice.reason, 'already-patched');
});

test('patchBaileysSource avisa quando o trecho não existe', () => {
  const result = patchBaileysSource('conteudo sem ancora');

  assert.equal(result.changed, false);
  assert.equal(result.reason, 'anchor-missing');
});

test('applyBaileysCompanionGuard aplica no arquivo e não repete', () => {
  const root = tempDir();
  const file = path.join(root, BAILEYS_MESSAGES_RECV);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, SOURCE);

  const first = applyBaileysCompanionGuard({ root });
  const second = applyBaileysCompanionGuard({ root });

  assert.equal(first.status, 'patched');
  assert.equal(first.changed, true);
  assert.equal(second.status, 'already-patched');
  assert.match(fs.readFileSync(file, 'utf8'), /primary_identity_pub/);
});

test('applyBaileysCompanionGuard lida com pacote ausente', () => {
  const result = applyBaileysCompanionGuard({ root: tempDir() });

  assert.equal(result.status, 'missing');
  assert.equal(result.changed, false);
});

test('patchRetryReceiptSource evita forçar sessão nova sem mensagem em cache', () => {
  const result = patchRetryReceiptSource(RETRY_SOURCE);

  assert.equal(result.changed, true);
  assert.match(result.source, /if \(!msgs\.some\(Boolean\)\) \{/);
  assert.match(result.source, /return;/);
});

test('patchRetryReceiptSource resolve o destino do cache quando o receipt omite', () => {
  const result = patchRetryReceiptSource(RETRY_SOURCE);

  assert.match(result.source, /const retryDestination = key\.remoteJid/);
  assert.match(result.source, /getRetryDestination\(key, ids\)/);
  assert.match(result.source, /const remoteJid = retryDestination;/);
});

test('patchRetryReceiptSource é idempotente', () => {
  const once = patchRetryReceiptSource(RETRY_SOURCE).source;
  const twice = patchRetryReceiptSource(once);

  assert.equal(twice.changed, false);
  assert.equal(twice.reason, 'already-patched');
});

test('applyBaileysRetryGuard aplica no arquivo e não repete', () => {
  const root = tempDir();
  const file = path.join(root, BAILEYS_MESSAGES_RECV);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, RETRY_SOURCE);

  const first = applyBaileysRetryGuard({ root });
  const second = applyBaileysRetryGuard({ root });

  assert.equal(first.status, 'patched');
  assert.equal(first.changed, true);
  assert.equal(second.status, 'already-patched');
  assert.match(fs.readFileSync(file, 'utf8'), /Retry receipt sem mensagem em cache/);
});
