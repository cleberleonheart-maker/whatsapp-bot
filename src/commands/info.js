import os from 'node:os';
import { formatMs, formatDate } from '../utils.js';
import { getDiagnostics, relativeTime } from '../diagnostics.js';

const BOX_TOP = '┏╾═╼❋╾═╼⟡╾═╼❋╾═╼┓';
const BOX_HEADER = '┣┄┄┅┄┅┄┅┄┅┄┅┄┄┫';
const BOX_DIVIDER = '┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫';
const BOX_BOTTOM = '┗╾═╼❋╾═╼⟡╾═╼❋╾═╼┛';

const CATEGORY_META = [
  { name: 'Informação', icon: 'ℹ️' },
  { name: 'Diversão', icon: '🎭' },
  { name: 'Jogos', icon: '🎮' },
  { name: 'Economia', icon: '💰' },
  { name: 'Eventos', icon: '🎉' },
  { name: 'RPG', icon: '⚔️' },
  { name: 'Atividade', icon: '📊' },
  { name: 'Mídia', icon: '🎬' },
  { name: 'Utilidades', icon: '🧰' },
  { name: 'Social', icon: '🤝' },
  { name: 'Administração', icon: '🛡️' },
];

function commandEmoji(command) {
  if (command.emoji) return command.emoji;
  const meta = categoryMeta(command.category);
  return meta.icon || '•';
}

function normalizeCategory(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function boldCaps(value = '') {
  return String(value)
    .toUpperCase()
    .split('')
    .map((char) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(0x1d400 + code - 65);
      if (code >= 48 && code <= 57) return String.fromCodePoint(0x1d7ec + code - 48);
      return char;
    })
    .join('');
}

function short(value = '', max = 72) {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function categoryMeta(name) {
  return CATEGORY_META.find((entry) => entry.name === name) || { name, icon: '•' };
}

function sortCategories(commands) {
  const present = [...new Set(commands.map((command) => command.category))];
  const known = CATEGORY_META.filter((entry) => present.includes(entry.name)).map((entry) => entry.name);
  const extra = present
    .filter((name) => !CATEGORY_META.some((entry) => entry.name === name))
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return [...known, ...extra];
}

function sortCommands(list) {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function renderMenu(ctx, title, sections) {
  const now = new Date();
  const timezone = ctx.config.timezone || 'America/Sao_Paulo';
  const date = now.toLocaleDateString('pt-BR', { timeZone: timezone });
  const time = now.toLocaleTimeString('pt-BR', { timeZone: timezone });

  const lines = [
    BOX_TOP,
    BOX_HEADER,
    `┃ ⟡ ${boldCaps(title)} ⟡ `,
    `┃ 𖦹 ${date} `,
    `┃ 𖦹 ${time} `,
    `┃ 𖦹 Prefixo: ${ctx.prefix || '!'} `,
    BOX_HEADER,
  ];

  for (const section of sections) {
    lines.push(`┃ ❖ ${boldCaps(section.title)} ❖ `);
    lines.push(BOX_DIVIDER);
    for (const item of section.items || []) {
      lines.push(`┃ ⌁ ${short(item.command, 48)}`);
      if (item.description) lines.push(`┃   ↳ ${short(item.description)}`);
      lines.push('┃');
    }
    lines.push(BOX_DIVIDER);
  }

  lines.push(BOX_BOTTOM);
  return lines.join('\n');
}

async function sendMenu(ctx, text) {
  return ctx.reply(text);
}

function overviewMenu(ctx, commands, categories) {
  const items = categories.map((name) => {
    const meta = categoryMeta(name);
    const count = commands.filter((command) => command.category === name).length;
    return {
      command: `${ctx.prefix}ajuda ${name}`,
      description: `${meta.icon} ${name} (${count} comandos)`,
    };
  });
  const sistema = [
    { command: `${ctx.prefix}ping`, description: 'Testar se o bot está online' },
    { command: `${ctx.prefix}status`, description: 'Estatísticas do bot' },
    { command: `${ctx.prefix}ajuda tudo`, description: 'Lista completa de comandos' },
  ];
  const perfil = [];
  if (ctx.sender && ctx.store?.user) {
    try {
      const user = ctx.store.user(ctx.sender);
      const nivel = user.level || 1;
      const xp = user.xp || 0;
      const moedas = user.coins ?? user.moedas ?? 0;
      perfil.push(
        { command: `${ctx.prefix}nivel`, description: `Nível ${nivel} • ${xp} XP` },
        { command: `${ctx.prefix}carteira`, description: `💰 ${moedas} moedas` }
      );
    } catch {}
  }
  return renderMenu(ctx, ctx.config.botName, [
    { title: '👤 Seu Perfil', items: perfil.length ? perfil : [{ command: '—', description: 'Perfil não disponível' }] },
    { title: 'Menu Principal', items },
    { title: 'Sistema', items: sistema },
  ]);
}

function compactMenu(ctx, commands, categories) {
  const linhas = [
    `⟡ *${boldCaps(ctx.config.botName)}* ⟡`,
    `📋 Prefixo: ${ctx.prefix || '!'} | ${commands.length} comandos`,
    '',
  ];
  if (ctx.sender && ctx.store?.user) {
    try {
      const user = ctx.store.user(ctx.sender);
      const nivel = user.level || 1;
      const xp = user.xp || 0;
      const moedas = user.coins ?? user.moedas ?? 0;
      linhas.push(`👤 Nível ${nivel} • ${xp} XP • 💰 ${moedas} moedas`);
      linhas.push('');
    } catch {}
  }
  for (const name of categories) {
    const meta = categoryMeta(name);
    const list = commands.filter((command) => command.category === name);
    linhas.push(`${meta.icon} *${name}* (${list.length})`);
    for (const command of list.slice(0, 6)) {
      linhas.push(`  • ${commandEmoji(command)} *${ctx.prefix}${command.name}* — ${command.description || ''}`);
    }
    if (list.length > 6) {
      linhas.push(`  …e mais ${list.length - 6} comando(s). Use ${ctx.prefix}ajuda ${name}`);
    }
    linhas.push('');
  }
  linhas.push(`💡 Digite ${ctx.prefix}ajuda <categoria> ou ${ctx.prefix}ajuda tudo`);
  return linhas.join('\n');
}

function categoryMenu(ctx, commands, name, requestedPage = 1) {
  const meta = categoryMeta(name);
  const list = sortCommands(commands.filter((command) => command.category === name));
  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(list.length / perPage));
  const page = Math.min(Math.max(1, Number(requestedPage) || 1), totalPages);
  const items = list.slice((page - 1) * perPage, page * perPage).map((command) => ({
    command: `${ctx.prefix}${command.name}`,
    description: command.description,
  }));
  const navigation = [{ command: `${ctx.prefix}ajuda`, description: 'Voltar ao menu principal' }];
  if (page > 1)
    navigation.push({
      command: `${ctx.prefix}ajuda ${normalizeCategory(name)} ${page - 1}`,
      description: 'Página anterior',
    });
  if (page < totalPages)
    navigation.push({
      command: `${ctx.prefix}ajuda ${normalizeCategory(name)} ${page + 1}`,
      description: 'Próxima página',
    });
  navigation.push({ command: `${ctx.prefix}ajuda tudo`, description: 'Lista completa por páginas' });
  return renderMenu(ctx, `Menu ${name} (${page}/${totalPages})`, [
    { title: `${meta.icon} ${name}`, items },
    { title: 'Navegação', items: navigation },
  ]);
}

function fullMenu(ctx, commands, categories, requestedPage = 1) {
  const totalPages = Math.max(1, categories.length);
  const page = Math.min(Math.max(1, Number(requestedPage) || 1), totalPages);
  const name = categories[page - 1];
  const meta = categoryMeta(name);
  const items = sortCommands(commands.filter((command) => command.category === name)).map((command) => ({
    command: `${ctx.prefix}${command.name}`,
    description: command.description,
  }));
  const navigation = [{ command: `${ctx.prefix}ajuda`, description: 'Voltar ao menu principal' }];
  if (page > 1) navigation.push({ command: `${ctx.prefix}ajuda tudo ${page - 1}`, description: 'Categoria anterior' });
  if (page < totalPages)
    navigation.push({ command: `${ctx.prefix}ajuda tudo ${page + 1}`, description: 'Próxima categoria' });
  return renderMenu(ctx, `Todos os Comandos (${page}/${totalPages})`, [
    { title: `${meta.icon} ${name}`, items },
    { title: 'Navegação', items: navigation },
  ]);
}

function searchMenu(ctx, commands, term) {
  const needle = normalizeCategory(term);
  const found = commands
    .filter((command) => {
      const haystack = normalizeCategory(
        `${command.name} ${(command.aliases || []).join(' ')} ${command.description || ''}`
      );
      return haystack.includes(needle);
    })
    .slice(0, 20);
  if (!found.length) return null;
  return renderMenu(ctx, `Busca: ${term.slice(0, 40)}`, [
    {
      title: `${found.length} resultado(s)`,
      items: found.map((command) => ({
        command: `${ctx.prefix}${command.name}`,
        description: command.description,
      })),
    },
  ]);
}

export const infoCommands = [
  {
    name: 'ajuda',
    aliases: ['help', 'menu', 'comandos', 'start'],
    category: 'Informação',
    description: 'Mostrar todos os comandos',
    usage: '!ajuda [categoria]',
    async run(ctx) {
      const commands = ctx.registry || [];
      const categories = sortCategories(commands);
      const raw = String(ctx.text || '').trim();
      const [first = '', second = ''] = raw.split(/\s+/);

      const rapido = /^(rapido|compacto|menu|quick)$/i.test(raw);
      if (!raw) return sendMenu(ctx, overviewMenu(ctx, commands, categories));

      if (rapido) return sendMenu(ctx, compactMenu(ctx, commands, categories));

      if (/^\d+$/.test(raw)) {
        const index = Number(raw) - 1;
        if (!categories[index]) {
          return ctx.reply(`Categoria inválida. Use um número de 1 a ${categories.length}.`);
        }
        return sendMenu(ctx, categoryMenu(ctx, commands, categories[index]));
      }

      const search = /^(buscar|procurar|find|search)\s+(.+)$/i.exec(raw);
      if (search) {
        return sendMenu(ctx, searchMenu(ctx, commands, search[2]) || `Nenhum comando encontrado para "${search[2]}".`);
      }

      const normalized = normalizeCategory(first);
      if (['tudo', 'todos', 'completo', 'full', 'all'].includes(normalized)) {
        return sendMenu(ctx, fullMenu(ctx, commands, categories, second));
      }

      const target = categories.find((name) => normalizeCategory(name) === normalized);
      if (!target) {
        return ctx.reply(`Categoria não encontrada. Use: ${ctx.prefix}ajuda\n\nCategorias: ${categories.join(', ')}`);
      }
      return sendMenu(ctx, categoryMenu(ctx, commands, target, second));
    },
  },
  {
    name: 'infogrupo',
    aliases: ['grupoinfo', 'groupinfo', 'infodogrupo'],
    category: 'Informação',
    description: 'Mostrar informações do grupo',
    usage: '!infogrupo',
    groupOnly: true,
    async run(ctx) {
      let metadata = ctx.groupMetadata;
      if (!metadata && typeof ctx.sock.groupMetadata === 'function') {
        try {
          metadata = await ctx.sock.groupMetadata(ctx.jid);
        } catch {}
      }
      if (!metadata) return ctx.reply('Não consegui carregar as informações do grupo.');
      const participants = metadata.participants || [];
      const adminJids = participants
        .filter((member) => member.admin)
        .map((member) => member.id)
        .slice(0, 12);
      const label = (jid) => `@${String(jid).split('@')[0]}`;
      const created = metadata.creation ? formatDate(new Date(metadata.creation * 1000), ctx.config.timezone) : '—';
      return ctx.reply(
        `ℹ️ *Informações do grupo*\n\n` +
          `📌 Nome: ${metadata.subject || '—'}\n` +
          `📝 Descrição: ${metadata.desc || '—'}\n` +
          `👥 Participantes: ${participants.length}\n` +
          `🛡️ Admins: ${adminJids.length ? adminJids.map(label).join(', ') : '—'}\n` +
          `👑 Dono: ${metadata.owner ? label(metadata.owner) : '—'}\n` +
          `📅 Criado: ${created}`,
        { mentions: [...new Set([...adminJids, metadata.owner].filter(Boolean))] }
      );
    },
  },
  {
    name: 'ping',
    aliases: ['pong', 'latencia'],
    category: 'Informação',
    description: 'Verificar se o bot está online',
    usage: '!ping',
    run(ctx) {
      return ctx.reply('🏓 Pong!', { react: '🏓' });
    },
  },
  {
    name: 'status',
    aliases: ['botinfo', 'info', 'sobre'],
    category: 'Informação',
    description: 'Estatísticas do bot',
    usage: '!status',
    run(ctx) {
      const { store } = ctx;
      const diagnostics = getDiagnostics();
      const uptime = Date.now() - (store.stats.startedAt || Date.now());
      const ranked = store.ranking(1)[0];
      const memory = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const lastMessage = relativeTime(diagnostics.lastMessageAt);
      return ctx.reply(
        `*${ctx.config.botName} — Status*\n\n` +
          `🤖 Versão: ${ctx.config.version || '1.0.0'}\n` +
          `⚡ Uptime: ${formatMs(uptime)}\n` +
          `💬 Mensagens: ${store.stats.messages}\n` +
          `⌨️ Comandos: ${store.stats.commands}\n` +
          `👥 Usuários: ${Object.keys(store.users).length}\n` +
          `🏆 Líder: ${ranked ? `@${ranked[0].split('@')[0]} (${ranked[1].xp} XP)` : '—'}\n` +
          `💻 Node: ${process.version} (${os.platform()}/${os.arch()})\n` +
          `🧠 Memória: ${memory} MB\n` +
          `📨 Última mensagem: ${lastMessage}\n` +
          `📅 Hoje: ${formatDate(new Date(), ctx.config.timezone)}`
      );
    },
  },
  {
    name: 'diagnostico',
    aliases: ['diag', 'saude', 'health', 'debug'],
    category: 'Informação',
    description: 'Diagnóstico técnico do bot (conexão, sessão e mensagens)',
    usage: '!diagnostico',
    ownerOnly: true,
    async run(ctx) {
      const diagnostics = getDiagnostics();
      const memory = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const lines = [
        `🩺 *Diagnóstico do ${ctx.config.botName}*`,
        '',
        `*Conexão*`,
        `• Device: ${diagnostics.device || '—'}`,
        `• WhatsApp: ${diagnostics.whatsAppVersion || '—'}`,
        `• Sessão registrada: ${diagnostics.registered ? 'sim' : 'não'}`,
        `• Conexões: ${diagnostics.connects} | Reconexões: ${diagnostics.reconnects}`,
        `• Última conexão: ${relativeTime(diagnostics.lastConnectAt)}`,
        '',
        `*Mensagens*`,
        `• Recebidas: ${diagnostics.messagesReceived}`,
        `• Antigas (ignoradas): ${diagnostics.messagesStale}`,
        `• Duplicadas: ${diagnostics.messagesDuplicate}`,
        `• Não chat/eco: ${diagnostics.messagesIgnored}`,
        `• Última mensagem: ${relativeTime(diagnostics.lastMessageAt)}`,
        '',
        `*Comandos*`,
        `• Executados (nesta execução): ${diagnostics.commandsExecuted}`,
        `• Último comando: ${relativeTime(diagnostics.lastCommandAt)}`,
        '',
        `*Sessão cripto*`,
        `• Falhas: ${diagnostics.sessionFailures}`,
        `• Recuperações: ${diagnostics.cryptoRecoveries}`,
        `• Último erro: ${diagnostics.lastError ? `${diagnostics.lastError} (${relativeTime(diagnostics.lastErrorAt)})` : '—'}`,
        '',
        `*Processo*`,
        `• PID: ${process.pid}`,
        `• Memória: ${memory} MB`,
        `• Node: ${process.version}`,
        `• Uptime: ${formatMs(Date.now() - diagnostics.startedAt)}`,
      ];
      return ctx.reply(lines.join('\n'));
    },
  },
];
