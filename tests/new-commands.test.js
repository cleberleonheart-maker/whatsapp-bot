import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import {
  utilidadesCommands,
  parseChoices,
  countText,
  base64Text,
  parseBase64Input,
  uuidList,
  hashText,
} from '../src/commands/utilidades.js';
import { diversaoCommands, normalizePptSpock, pptSpockWinner } from '../src/commands/diversao.js';
import { novosJogosCommands, nimBotMove, playNimTurn } from '../src/commands/jogosnovos.js';
import { moderationCommands, appendModLog } from '../src/commands/moderation.js';

function command(list, name) {
  return list.find((entry) => entry.name === name);
}

function makeCtx(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brinca-cmds-'));
  const replies = [];
  return {
    jid: 'grupo@g.us',
    sender: 'usuario@s.whatsapp.net',
    isGroup: true,
    isAdmin: true,
    isOwner: false,
    prefix: '!',
    text: '',
    body: '',
    args: [],
    msg: { message: {} },
    sock: {},
    config: { ownerNumber: '555195502709' },
    store: new Store(dir),
    replies,
    reply(text, options) {
      replies.push({ text, options });
      return Promise.resolve({ text, options });
    },
    react() {
      return Promise.resolve();
    },
    ...overrides,
  };
}

test('utilidades processam escolhas, contagem, base64, uuid e hash', async () => {
  assert.deepEqual(parseChoices('café | chá, suco\nágua'), ['café', 'chá', 'suco', 'água']);
  assert.equal(countText('um dois\ntres').words, 3);
  assert.equal(countText('um dois\ntres').lines, 2);
  assert.equal(parseBase64Input('decode b2zDoQ==').decode, true);
  assert.equal(base64Text(base64Text('olá'), true), 'olá');
  assert.equal(uuidList(3, () => 'id').length, 3);
  assert.equal(hashText('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

  const chooseCtx = makeCtx({ text: 'café | chá', args: ['café', '|', 'chá'] });
  await command(utilidadesCommands, 'escolher').run(chooseCtx);
  assert.match(chooseCtx.replies[0].text, /Escolhido: \*/);

  const hashCtx = makeCtx({ text: 'sha512 abc', args: ['sha512', 'abc'] });
  await command(utilidadesCommands, 'hash').run(hashCtx);
  assert.match(hashCtx.replies[0].text, /SHA512/);
  assert.match(hashCtx.replies[0].text, /[a-f0-9]{128}/);
});

test('pptspock aplica as regras e verdadeoucoragem filtra a opção', async () => {
  assert.equal(normalizePptSpock('TESOURAS'), 'tesoura');
  assert.equal(pptSpockWinner('pedra', 'tesoura'), 'win');
  assert.equal(pptSpockWinner('pedra', 'papel'), 'loss');
  assert.equal(pptSpockWinner('spock', 'tesoura'), 'win');
  assert.equal(pptSpockWinner('pedra', 'pedra'), 'draw');

  const ctx = makeCtx({ text: 'desafio', args: ['desafio'] });
  await command(diversaoCommands, 'verdadeoucoragem').run(ctx);
  assert.match(ctx.replies[0].text, /Desafio:/);
});

test('nim força o bot a deixar múltiplo de 4 e encerra quando tira a última pedra', async () => {
  assert.equal(nimBotMove(9), 1);
  assert.equal(nimBotMove(10), 2);
  assert.equal(nimBotMove(11), 3);
  assert.ok([1, 2, 3].includes(nimBotMove(12)));

  const ctx = makeCtx();
  const nimCommand = command(novosJogosCommands, 'nim');
  await nimCommand.run(ctx);
  const key = `${ctx.jid}:${ctx.sender}:nim`;
  assert.equal(ctx.store.getSession(key).stones, 12);

  ctx.store.session(key, { type: 'nim', stones: 4, prefix: '!' });
  await playNimTurn(ctx, ctx.store.getSession(key), key, 1);
  assert.match(ctx.replies.at(-1).text, /Eu ganhei/);
  assert.equal(ctx.store.getSession(key), undefined);

  ctx.store.session(key, { type: 'nim', stones: 2, prefix: '!' });
  await playNimTurn(ctx, ctx.store.getSession(key), key, 2);
  assert.match(ctx.replies.at(-1).text, /Você tirou a última pedra/);
  assert.equal(ctx.store.user(ctx.sender).coins, 30);
});

test('moderação registra histórico, resumo e limpeza de advertências', async () => {
  const group = { warnings: { 'alvo@s.whatsapp.net': 2 }, modLog: [] };
  for (let index = 0; index < 105; index += 1) {
    appendModLog(group, { action: `acao${index}` });
  }
  assert.equal(group.modLog.length, 100);
  assert.equal(group.modLog[0].action, 'acao5');
  assert.equal(group.modLog.at(-1).action, 'acao104');

  const ctx = makeCtx({
    text: 'all confirmar',
    args: ['all', 'confirmar'],
    store: Object.assign(makeCtx().store, { group: () => group }),
  });
  await command(moderationCommands, 'modstatus').run(ctx);
  assert.match(ctx.replies[0].text, /Anti-link:/);

  await command(moderationCommands, 'limparadvertencias').run(ctx);
  assert.deepEqual(group.warnings, {});
  assert.equal(group.modLog.at(-1).action, 'warn clear');
  assert.match(ctx.replies.at(-1).text, /advertência\(s\) removida/);

  const logCtx = makeCtx({
    text: '5',
    args: ['5'],
    store: Object.assign(makeCtx().store, { group: () => group }),
  });
  await command(moderationCommands, 'modlog').run(logCtx);
  assert.match(logCtx.replies[0].text, /Histórico de moderação/);
  assert.match(logCtx.replies[0].text, /warn clear/);
});
