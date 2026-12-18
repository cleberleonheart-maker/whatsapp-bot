import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';
import { isPidAlive } from '../src/instance-lock.js';
import { backupAndClearSignalSessions } from '../src/session-recovery.js';

let lock = null;
try {
  lock = JSON.parse(fs.readFileSync(config.instanceLockFile, 'utf8'));
} catch {}

if (lock && isPidAlive(Number(lock.pid))) {
  console.error(`Pare o bot antes de resetar as sessões (PID ${lock.pid} está ativo). Use: npm stop`);
  process.exit(1);
}

const credsPath = path.join(config.sessionDir, 'creds.json');
let creds = {};
try {
  creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
} catch {}

const jids = new Set();
for (const jid of [creds.me?.id, creds.me?.lid, config.ownerNumber && `${config.ownerNumber}@s.whatsapp.net`]) {
  if (jid) jids.add(jid);
}

if (!jids.size) {
  console.error(
    'Nenhuma identidade encontrada em auth_info/creds.json. Rode npm run reset:session para vincular de novo.'
  );
  process.exit(1);
}

const dryRun = process.argv.includes('--dry-run');
if (dryRun) {
  const names = fs.readdirSync(config.sessionDir).filter((name) => /^session-.*\.json$/.test(name));
  console.log(`Identidades: ${[...jids].join(', ')}`);
  console.log(`Sessões Signal encontradas: ${names.length}`);
  console.log('Simulação: nenhum arquivo foi alterado.');
  process.exit(0);
}

const target = backupAndClearSignalSessions({
  sessionDir: config.sessionDir,
  backupRoot: path.join(config.dataDir, 'auth-backups'),
  reason: 'self-sessions',
  jids: [...jids],
});

if (!target) {
  console.log('Nenhuma sessão Signal encontrada para as identidades do dono.');
} else {
  console.log(`Sessões do dono movidas para: ${target}`);
  console.log('Rode npm run pm2:restart para reconectar sem novo pareamento.');
}
