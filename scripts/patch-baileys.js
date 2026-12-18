import { applyBaileysPatches } from '../src/baileys-patch.js';

const result = applyBaileysPatches();

if (result.status === 'missing') {
  console.warn('Patch Baileys ignorado: pacote não encontrado.');
} else if (result.changed) {
  console.log(`Patch Baileys aplicado: ${result.file}`);
} else if (result.status === 'anchor-missing') {
  console.warn('Patch Baileys não aplicado: trecho não encontrado (pacote pode ter mudado).');
} else {
  console.log('Patch Baileys já aplicado.');
}
