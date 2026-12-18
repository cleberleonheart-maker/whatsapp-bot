import test from 'node:test';
import assert from 'node:assert/strict';
import { SentMessageCache, normalizeJid, jidUser } from '../src/sent-message-cache.js';

function makeCache(overrides = {}) {
  return new SentMessageCache({ maxEntries: 4, ttlMs: 60 * 1000, maxBytes: 1024 * 1024, ...overrides });
}

test('normalizeJid remove dispositivo e normaliza servidor', () => {
  assert.equal(normalizeJid('6438793568280:35@lid'), '6438793568280@lid');
  assert.equal(normalizeJid('555195502709@s.whatsapp.net'), '555195502709@s.whatsapp.net');
  assert.equal(normalizeJid(''), '');
  assert.equal(jidUser('6438793568280:35@lid'), '6438793568280');
});

test('cache guarda e recupera mensagem enviada', () => {
  const cache = makeCache();
  const message = { conversation: 'oi' };

  assert.equal(cache.set('ABC123', { jid: '78293596422380@lid', message }), true);

  const entry = cache.get('ABC123');
  assert.equal(entry.jid, '78293596422380@lid');
  assert.equal(entry.message, message);
  assert.equal(cache.resolve({ id: 'ABC123', remoteJid: '78293596422380@lid' }), message);
});

test('cache não reenvia mensagem para outro chat', () => {
  const cache = makeCache();
  const message = { conversation: 'oi' };
  cache.set('ABC123', { jid: '78293596422380@lid', message });

  assert.equal(cache.resolve({ id: 'ABC123', remoteJid: '9999999999999@s.whatsapp.net' }), undefined);
  assert.equal(cache.resolve({ id: 'ABC123' }), undefined);
  assert.equal(cache.resolve({ id: 'OUTRO', remoteJid: '78293596422380@lid' }), undefined);
});

test('cache aceita reenvio no chat do próprio dono via LID ou PN', () => {
  const cache = makeCache({ selfJids: ['555195502709:45@s.whatsapp.net', '6438793568280:45@lid'] });
  const message = { conversation: '[ALERTA]' };
  cache.set('SELF1', { jid: '555195502709@s.whatsapp.net', message });

  assert.equal(cache.resolve({ id: 'SELF1', remoteJid: '6438793568280@lid' }), message);
});

test('cache expira mensagens antigas', () => {
  const cache = makeCache();
  cache.set('OLD', { jid: '78293596422380@lid', message: { conversation: 'oi' } });
  cache.entries.get('OLD').expiresAt = Date.now() - 1;

  assert.equal(cache.get('OLD'), undefined);
  assert.equal(cache.resolve({ id: 'OLD', remoteJid: '78293596422380@lid' }), undefined);
});

test('cache descarta entradas antigas ao passar do limite', () => {
  const cache = makeCache({ maxEntries: 2 });
  cache.set('A', { jid: 'a@s.whatsapp.net', message: { conversation: '1' } });
  cache.set('B', { jid: 'b@s.whatsapp.net', message: { conversation: '2' } });
  cache.set('C', { jid: 'c@s.whatsapp.net', message: { conversation: '3' } });

  assert.equal(cache.size, 2);
  assert.equal(cache.get('A'), undefined);
  assert.ok(cache.get('B'));
  assert.ok(cache.get('C'));
});

test('cache recusa mensagem maior que o limite de bytes', () => {
  const cache = makeCache({ maxBytes: 1024 });
  const grande = { conversation: 'x'.repeat(2000) };

  assert.equal(cache.set('GRANDE', { jid: 'a@s.whatsapp.net', message: grande }), false);
  assert.equal(cache.get('GRANDE'), undefined);
});

test('cache resolve o destino original quando o receipt não informa', () => {
  const cache = makeCache();
  cache.set('ABC123', { jid: '78293596422380@lid', message: { conversation: 'oi' } });

  assert.equal(cache.resolveDestination({ remoteJid: '' }, ['ABC123']), '78293596422380@lid');
  assert.equal(cache.resolveDestination({ remoteJid: '9999999999999@s.whatsapp.net' }, ['ABC123']), undefined);
  assert.equal(cache.resolveDestination({}, ['OUTRO']), undefined);
});
