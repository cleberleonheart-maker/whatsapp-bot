import { diversaoCommands } from './diversao.js';
import { jogosCommands } from './jogos.js';
import { utilidadesCommands } from './utilidades.js';
import { infoCommands } from './info.js';
import { socialCommands } from './social.js';
import { adminCommands } from './admin.js';
import { moderationCommands } from './moderation.js';
import { activityCommands } from './atividade.js';
import { economiaCommands } from './economia.js';
import { rpgCommands } from './rpg.js';
import { novosJogosCommands } from './jogosnovos.js';
import { midiaCommands } from './midia.js';
import { playCommands } from './play.js';
import { bancoCommands } from './banco.js';
import { eventoCommands } from './eventos.js';
import { normalize } from '../utils.js';

export const commands = [
  ...infoCommands,
  ...diversaoCommands,
  ...jogosCommands,
  ...novosJogosCommands,
  ...rpgCommands,
  ...economiaCommands,
  ...bancoCommands,
  ...eventoCommands,
  ...utilidadesCommands,
  ...socialCommands,
  ...midiaCommands,
  ...playCommands,
  ...activityCommands,
  ...adminCommands,
  ...moderationCommands,
];

const index = new Map();
export const aliasCollisions = [];
for (const command of commands) {
  for (const name of [command.name, ...(command.aliases || [])]) {
    const key = normalize(name);
    const existing = index.get(key);
    if (existing && existing !== command) {
      aliasCollisions.push({ alias: key, commands: [existing.name, command.name] });
    } else {
      index.set(key, command);
    }
  }
}
if (aliasCollisions.length) {
  console.warn(
    `[ALIASES] Conflitos: ${aliasCollisions.map((c) => `${c.alias} (${c.commands.join(' x ')})`).join(', ')}`
  );
}

export function findCommand(name) {
  return index.get(normalize(name)) || null;
}
