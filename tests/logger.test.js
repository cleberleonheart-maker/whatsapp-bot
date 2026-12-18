import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNoisySessionLog,
  isBenignSessionLog,
  isSessionFailureLog,
  isCryptoFailureLog,
  onCryptoFailure,
} from '../src/logger.js';

test('logger filtra logs internos de sessão do libsignal', () => {
  assert.equal(isNoisySessionLog('Closing session:', { currentRatchet: {} }), true);
  assert.equal(isNoisySessionLog('Opening session:', {}), true);
  assert.equal(isNoisySessionLog('Session already closed', {}), true);
  assert.equal(isNoisySessionLog('Session already open'), true);
  assert.equal(isNoisySessionLog('Removing old closed session:', { currentRatchet: {} }), true);
  assert.equal(isNoisySessionLog('Closing open session in favor of incoming prekey bundle'), true);
  assert.equal(isNoisySessionLog('Failed to decrypt message with any known session...'), true);
  assert.equal(isNoisySessionLog('Session error:Error: Bad MAC'), true);
  assert.equal(isNoisySessionLog('[INFO] Comando executado'), false);
  assert.equal(isNoisySessionLog('Mensagem normal'), false);
});

test('logger separa ruído benigno de falha criptográfica', () => {
  assert.equal(isBenignSessionLog('Closing session:', {}), true);
  assert.equal(isBenignSessionLog('Session error:PreKeyError: Invalid PreKey ID'), false);
  assert.equal(isSessionFailureLog('Session error:PreKeyError: Invalid PreKey ID'), true);
  assert.equal(isSessionFailureLog('MessageCounterError: Key used already or never filled'), false);
});

test('logger classifica falhas libsignal que indicam sessão dessincronizada', () => {
  assert.equal(isCryptoFailureLog('Decrypted message with closed session.'), true);
  assert.equal(isCryptoFailureLog('MessageCounterError: Key used already or never filled'), true);
  assert.equal(isCryptoFailureLog('Session error:Error: Bad MAC'), true);
  assert.equal(isCryptoFailureLog('PreKeyError: Invalid PreKey ID'), true);
  assert.equal(isCryptoFailureLog('Mensagem normal'), false);
  assert.equal(isNoisySessionLog('Decrypted message with closed session.'), true);
});

test('logger notifica ouvintes de falha criptográfica', () => {
  const recebidas = [];
  const remover = onCryptoFailure((detalhe) => recebidas.push(detalhe));

  console.error('Decrypted message with closed session.');

  remover();
  console.error('Decrypted message with closed session.');

  assert.equal(recebidas.length, 1);
  assert.match(recebidas[0].detail, /Decrypted message with closed session/);
});
