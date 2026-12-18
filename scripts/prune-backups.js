import path from 'node:path';
import { config } from '../src/config.js';
import { pruneAuthBackups } from '../src/backup-prune.js';

const args = process.argv.slice(2);
const keepArg = args.find((arg) => arg.startsWith('--keep='));
const ageArg = args.find((arg) => arg.startsWith('--max-age-days='));
const keep = Number(keepArg?.split('=')[1]) || config.backupKeep;
const maxAgeDays = Number(ageArg?.split('=')[1]) || config.backupMaxAgeDays;
const dryRun = args.includes('--dry-run');
const root = path.join(config.dataDir, 'auth-backups');

const result = pruneAuthBackups({ root, keep, maxAgeDays, dryRun });

if (dryRun) console.log('Simulação: nenhum backup foi alterado.');
console.log(`Backups encontrados: ${result.total}`);
console.log(`Removidos: ${result.removed.length} | Mantidos: ${result.kept}`);
for (const name of result.removed) console.log(`- ${name}`);
