import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  safeMath,
  generatePassword,
  formatMs,
  normalize,
  shuffle,
  extractHosts,
  linkIsAllowed,
  isStaleMessage,
  isNonChatMessage,
  isOwnerNumber,
  TtlMap,
  LIMITS,
} from '../src/utils.js';
import { commands, findCommand, aliasCollisions } from '../src/commands/index.js';

test('safeMath respeita precedência e parênteses', () => {
  assert.equal(safeMath('2+2*3'), 8);
  assert.equal(safeMath('(2+3)*4'), 20);
  assert.equal(safeMath('100/4/5'), 5);
  assert.equal(safeMath('2^3^2'), 512);
});

test('safeMath lida com sinal negativo, funções e multiplicação implícita', () => {
  assert.equal(safeMath('-3+5'), 2);
  assert.equal(safeMath('2^-2'), 0.25);
  assert.equal(safeMath('sqrt(16)+abs(-3)'), 7);
  assert.equal(safeMath('2(3+4)'), 14);
  assert.equal(safeMath('pi'), Math.PI);
});

test('safeMath rejeita expressões inválidas', () => {
  assert.throws(() => safeMath('1/0'));
  assert.throws(() => safeMath('(2+3'));
  assert.throws(() => safeMath('2++'));
});

test('generatePassword respeita o tamanho e o conjunto de caracteres', () => {
  const password = generatePassword(20);
  assert.equal(password.length, 20);
  assert.match(password, /[A-Za-z]/);
  const allowed = /^[A-Za-z0-9!@#$%&*()\-_=+[\]{}?]+$/;
  assert.match(password, allowed);
});

test('utilitários de texto', () => {
  assert.equal(normalize('Ação'), 'acao');
  assert.equal(formatMs(3661000), '1h 1m 1s');
  assert.equal(shuffle([1, 2, 3]).length, 3);
});

test('mensagens antigas replayadas não voltam a disparar comandos', () => {
  const now = 1_800_000_000_000;
  assert.equal(isStaleMessage({ messageTimestamp: now / 1000 - 300 }, 120000, now), true);
  assert.equal(isStaleMessage({ messageTimestamp: now / 1000 - 10 }, 120000, now), false);
  assert.equal(isStaleMessage({}, 120000, now), false);
  assert.equal(isStaleMessage({ messageTimestamp: { toNumber: () => now / 1000 - 300 } }, 120000, now), true);
});

test('anti-link normaliza domínios com e sem esquema', () => {
  assert.deepEqual(extractHosts('entre em chat.whatsapp.com/abc ou https://www.Exemplo.com:8080/x'), [
    'chat.whatsapp.com',
    'exemplo.com',
  ]);
  assert.equal(linkIsAllowed('https://chat.whatsapp.com/abcd', ['chat.whatsapp.com']), true);
  assert.equal(linkIsAllowed('t.me/grupo', ['chat.whatsapp.com']), false);
  assert.equal(linkIsAllowed('t.me/grupo', ['t.me']), true);
  assert.equal(linkIsAllowed('https://sub.exemplo.com', ['exemplo.com']), true);
});

test('registro de comandos não tem duplicatas e tem ajuda', () => {
  const names = commands.map((command) => command.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(aliasCollisions, []);
  assert.equal(findCommand('conta').name, 'banco');
  assert.ok(findCommand('ajuda'));
  assert.ok(findCommand('piada'));
  assert.ok(findCommand('ppt'));
  assert.ok(commands.every((command) => command.description && command.category));
});

test('status e newsletters não contam como mensagem', () => {
  assert.equal(isNonChatMessage({ key: { remoteJid: 'status@broadcast' } }), true);
  assert.equal(isNonChatMessage({ key: { remoteJid: '120363@newsletter' } }), true);
  assert.equal(isNonChatMessage({ key: { remoteJid: '120363@g.us' } }), false);
});

test('dono do bot aceita número com sufixo de dispositivo', () => {
  assert.equal(isOwnerNumber('555195502709', '555195502709'), true);
  assert.equal(isOwnerNumber('555195502709', '55519550270938'), true);
  assert.equal(isOwnerNumber('555195502709', '5511999999999'), false);
  assert.equal(isOwnerNumber('', '555195502709'), false);
});

test('TtlMap expira entradas e limita tamanho', () => {
  const map = new TtlMap(10, 2);
  map.set('a', 1);
  map.set('b', 2);
  assert.equal(map.get('a'), 1);
  map.set('c', 3);
  assert.equal(map.has('a'), false);
  assert.equal(map.get('c'), 3);
  map.entries.get('b').expiresAt = Date.now() - 1;
  assert.equal(map.get('b'), undefined);
});

test('limites de conteúdo estão definidos', () => {
  assert.ok(LIMITS.autoResponses > 0);
  assert.ok(LIMITS.rule >= 300);
  assert.equal(LIMITS.pollOption, 100);
});

test('arquivos de conteúdo são válidos', () => {
  const base = path.resolve(process.cwd(), 'data');
  const jokes = JSON.parse(fs.readFileSync(path.join(base, 'jokes.json'), 'utf8'));
  const content = JSON.parse(fs.readFileSync(path.join(base, 'content.json'), 'utf8'));
  const quiz = JSON.parse(fs.readFileSync(path.join(base, 'quiz.json'), 'utf8'));
  assert.ok(Object.values(jokes).flat().length > 50);
  assert.ok(content.facts.length > 20);
  assert.ok(content.quotes.length > 20);
  assert.ok(quiz.questions.every((item) => item.options.length >= 2 && item.answer <= item.options.length));
});
