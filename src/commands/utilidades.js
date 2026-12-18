import crypto from 'node:crypto';
import { safeMath, generatePassword, formatDate, clamp, normalize, truncate, shuffle, LIMITS } from '../utils.js';

async function fetchJson(url, timeout = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'BrincaBot/1.0' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function parseChoices(text = '') {
  return String(text)
    .split(/[\n|,]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 50);
}

export function countText(text = '') {
  const value = String(text ?? '');
  return {
    words: value.trim() ? value.trim().split(/\s+/).length : 0,
    characters: value.length,
    lines: value.split(/\r?\n/).filter((line) => line.trim()).length,
  };
}

export function parseBase64Input(text = '') {
  const raw = String(text ?? '').trim();
  const match = /^(?:decode|decodificar|-d|--decode)\s+([\s\S]+)$/i.exec(raw);
  return match ? { decode: true, value: match[1].trim() } : { decode: false, value: raw };
}

export function base64Text(value, decode = false) {
  const input = String(value ?? '');
  if (!input) throw new Error('Informe o texto.');
  if (input.length > 1000) throw new Error('Limite de 1000 caracteres.');
  return decode ? Buffer.from(input, 'base64').toString('utf8') : Buffer.from(input, 'utf8').toString('base64');
}

export function uuidList(count = 1, generator = crypto.randomUUID) {
  const total = Math.min(10, Math.max(1, Number.parseInt(count, 10) || 1));
  return Array.from({ length: total }, () => generator());
}

export function hashText(text, algorithm = 'sha256') {
  const value = String(algorithm).toLowerCase();
  const algo = ['sha256', 'sha512'].includes(value) ? value : 'sha256';
  return crypto
    .createHash(algo)
    .update(String(text ?? ''), 'utf8')
    .digest('hex');
}

export const BR_STATES = {
  AC: 'Acre',
  AL: 'Alagoas',
  AP: 'Amapá',
  AM: 'Amazonas',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MT: 'Mato Grosso',
  MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais',
  PA: 'Pará',
  PB: 'Paraíba',
  PR: 'Paraná',
  PE: 'Pernambuco',
  PI: 'Piauí',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul',
  RO: 'Rondônia',
  RR: 'Roraima',
  SC: 'Santa Catarina',
  SP: 'São Paulo',
  SE: 'Sergipe',
  TO: 'Tocantins',
};

export function parseCityQuery(text) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  const match = clean.match(/^(.*?)(?:\s*[,/-]\s*|\s+)([A-Za-z]{2})$/);
  const state = match ? match[2].toUpperCase() : '';
  if (state && BR_STATES[state]) return { name: match[1].trim(), state };
  return { name: clean, state: '' };
}

export function pickPlace(results = [], state = '') {
  if (!state) return results[0] || null;
  const stateName = normalize(BR_STATES[state]);
  return (
    results.find(
      (place) =>
        normalize(place.admin1) === stateName ||
        normalize(place.admin1).includes(stateName) ||
        normalize(place.admin1_code) === state.toLowerCase()
    ) || null
  );
}

const TIMEZONES = {
  brasilia: 'America/Sao_Paulo',
  sp: 'America/Sao_Paulo',
  rio: 'America/Sao_Paulo',
  lisboa: 'Europe/Lisbon',
  londres: 'Europe/London',
  novaiorque: 'America/New_York',
  ny: 'America/New_York',
  toquio: 'Asia/Tokyo',
  moscou: 'Europe/Moscow',
  sydney: 'Australia/Sydney',
};

const WEATHER_CODES = {
  0: '☀️ Limpo',
  1: '🌤️ Predominantemente limpo',
  2: '⛅ Parcialmente nuvem',
  3: '☁️ Nublado',
  45: '🌫️ Neblina',
  48: '🌫️ Neblina com geada',
  51: '🌦️ Garoa leve',
  53: '🌦️ Garoa',
  55: '🌧️ Garoa forte',
  61: '🌧️ Chuva leve',
  63: '🌧️ Chuva',
  65: '🌧️ Chuva forte',
  71: '🌨️ Neve leve',
  73: '🌨️ Neve',
  75: '❄️ Neve forte',
  80: '🌦️ Pancadas leves',
  81: '🌧️ Pancadas de chuva',
  82: '⛈️ Pancadas fortes',
  95: '⛈️ Tempestade',
  96: '⛈️ Tempestade com granizo',
  99: '⛈️ Tempestade com granizo forte',
};

export const utilidadesCommands = [
  {
    name: 'calc',
    aliases: ['calcular', 'calculadora'],
    category: 'Utilidades',
    emoji: '🧮',
    description: 'Calcular uma expressão matemática',
    usage: '!calc (2+3)*4',
    run(ctx) {
      const expression = ctx.text;
      if (!expression) return ctx.reply(`Envie uma expressão. Ex: \`${ctx.prefix}calc (2+3)*4\``);
      try {
        const result = safeMath(expression);
        const formatted = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 10 }).format(result);
        return ctx.reply(`🧮 \`${truncate(expression, 100)}\` = *${formatted}*`);
      } catch (error) {
        return ctx.reply(`Não consegui calcular isso. ${error.message}`);
      }
    },
  },
  {
    name: 'senha',
    aliases: ['password', 'gerarsenha'],
    category: 'Utilidades',
    emoji: '🔑',
    description: 'Gerar uma senha aleatória',
    usage: '!senha [tamanho]',
    run(ctx) {
      const length = Number.parseInt(ctx.args[0], 10) || 16;
      const password = generatePassword(length);
      return ctx.reply(`🔐 Senha gerada:\n\`${password}\`\n\nTamanho: ${password.length} caracteres.`);
    },
  },
  {
    name: 'cep',
    aliases: ['endereco', 'buscacep'],
    category: 'Utilidades',
    emoji: '📮',
    description: 'Consultar um CEP na ViaCEP',
    usage: '!cep 01001-000',
    run(ctx) {
      const cep = ctx.args.join('').replace(/\D/g, '');
      if (cep.length !== 8) return ctx.reply('Informe um CEP válido com 8 dígitos.');
      return fetchJson(`https://viacep.com.br/ws/${cep}/json/`)
        .then((data) => {
          if (data.erro) return ctx.reply('CEP não encontrado.');
          return ctx.reply(
            `📍 *Endereço*\n\n${data.logradouro || '—'}, ${data.bairro || '—'}\n` +
              `${data.localidade}/${data.uf} — CEP ${data.cep}\n${data.complemento ? `Complemento: ${data.complemento}` : ''}`
          );
        })
        .catch(() => ctx.reply('Não consegui consultar esse CEP agora.'));
    },
  },
  {
    name: 'clima',
    aliases: ['tempo', 'weather', 'previsao'],
    category: 'Utilidades',
    emoji: '🌤️',
    description: 'Clima atual de uma cidade',
    usage: '!clima São Paulo ou !clima Alvorada RS',
    run(ctx) {
      const where = parseCityQuery(ctx.text);
      if (!where.name) return ctx.reply(`Informe a cidade. Ex: \`${ctx.prefix}clima São Paulo\``);
      return (async () => {
        try {
          const geo = await fetchJson(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(where.name)}&count=10&language=pt&format=json` +
              (where.state ? '&countryCode=BR' : '')
          );
          const place = pickPlace(geo.results, where.state);
          if (!place) return ctx.reply('Cidade não encontrada.');
          const weather = await fetchJson(
            `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
              '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto'
          );
          const current = weather.current;
          const region = [place.admin1, place.country].filter(Boolean).join(', ');
          return ctx.reply(
            `🌤️ *Clima em ${place.name}${region ? `, ${region}` : ''}*\n\n` +
              `${WEATHER_CODES[current.weather_code] || 'Condição desconhecida'}\n` +
              `🌡️ Temperatura: ${current.temperature_2m}°C\n` +
              `💧 Umidade: ${current.relative_humidity_2m}%\n` +
              `💨 Vento: ${current.wind_speed_10m} km/h`
          );
        } catch {
          return ctx.reply('Não consegui consultar o clima agora.');
        }
      })();
    },
  },
  {
    name: 'wiki',
    aliases: ['wikipedia', 'pesquisa'],
    category: 'Utilidades',
    emoji: '📚',
    description: 'Resumo de um artigo da Wikipédia',
    usage: '!wiki Inteligência artificial',
    run(ctx) {
      const term = ctx.text;
      if (!term) return ctx.reply(`Informe o termo. Ex: \`${ctx.prefix}wiki Brasil\``);
      return fetchJson(
        `https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(term.replace(/ /g, '_'))}`
      )
        .then((data) => {
          if (data.type === 'disambiguation')
            return ctx.reply('Esse termo tem vários significados. Seja mais específico.');
          return ctx.reply(
            `*${data.title}*\n\n${truncate(data.extract || 'Sem resumo disponível.', 900)}\n\n${data.content_urls?.desktop?.page || ''}`
          );
        })
        .catch(() => ctx.reply('Artigo não encontrado ou indisponível.'));
    },
  },
  {
    name: 'traduzir',
    aliases: ['traducao', 'translate'],
    category: 'Utilidades',
    description: 'Traduzir texto (pt↔en, etc.)',
    usage: '!traduzir pt=en olá mundo',
    run(ctx) {
      const match = /^([a-z]{2})\s*=\s*([a-z]{2})\s+(.+)$/i.exec(ctx.text);
      if (!match) return ctx.reply(`Use: \`${ctx.prefix}traduzir pt=en olá mundo\``);
      const [, from, to, text] = match;
      return fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${from}|${to}`)
        .then((data) => {
          if (data.responseStatus !== 200) throw new Error('Falha na tradução');
          return ctx.reply(`🌐 *${from.toUpperCase()} → ${to.toUpperCase()}*\n\n${data.responseData.translatedText}`);
        })
        .catch(() => ctx.reply('Não consegui traduzir agora. Verifique os idiomas e tente novamente.'));
    },
  },
  {
    name: 'moeda',
    aliases: ['cambio', 'converter'],
    category: 'Utilidades',
    emoji: '💱',
    description: 'Converter moedas (taxas atuais)',
    usage: '!moeda 100 BRL USD',
    run(ctx) {
      const match = /^([\d.,]+)\s*([a-z]{3})\s+([a-z]{3})$/i.exec(ctx.text);
      if (!match) return ctx.reply(`Use: \`${ctx.prefix}moeda 100 BRL USD\``);
      const amount = Number(match[1].replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(amount)) return ctx.reply('Valor inválido.');
      const from = match[2].toUpperCase();
      const to = match[3].toUpperCase();
      if (from === to) return ctx.reply('As moedas são iguais.');
      return fetchJson(`https://api.frankfurter.app/latest?amount=${amount}&from=${from}&to=${to}`)
        .then((data) => {
          const converted = data.rates?.[to];
          if (!converted) return ctx.reply('Moeda não suportada.');
          return ctx.reply(
            `💱 *${new Intl.NumberFormat('pt-BR').format(amount)} ${from}* = ` +
              `*${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 }).format(converted)} ${to}*\n` +
              `Taxa em ${formatDate(new Date(data.date + 'T12:00:00'), ctx.config.timezone)}`
          );
        })
        .catch(() => ctx.reply('Não consegui consultar a cotação agora.'));
    },
  },
  {
    name: 'horario',
    aliases: ['hora', 'time', 'relogio'],
    category: 'Utilidades',
    emoji: '🕐',
    description: 'Hora atual em diferentes cidades',
    usage: '!horario [cidade]',
    run(ctx) {
      const key = normalize(ctx.text).replace(/[^a-z]/g, '');
      const zone = TIMEZONES[key] || ctx.config.timezone;
      const now = new Date();
      const time = new Intl.DateTimeFormat('pt-BR', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(now);
      const date = new Intl.DateTimeFormat('pt-BR', {
        timeZone: zone,
        weekday: 'long',
        day: '2-digit',
        month: 'long',
      }).format(now);
      return ctx.reply(`🕐 *${key && TIMEZONES[key] ? key : 'Horário local'}*: ${time}\n📅 ${date}`);
    },
  },
  {
    name: 'figurinha',
    aliases: ['sticker', 'webp'],
    category: 'Utilidades',
    emoji: '🏷️',
    description: 'Transformar uma imagem em figurinha',
    usage: '!figurinha (com imagem ou respondendo uma imagem)',
    async run(ctx) {
      const quoted = ctx.msg.message?.extendedTextMessage?.contextInfo;
      const target = quoted?.quotedMessage ? { message: quoted.quotedMessage } : ctx.msg;
      const hasImage = target.message?.imageMessage;
      if (!hasImage) return ctx.reply('Envie uma imagem junto com o comando ou responda a uma imagem.');

      let sharp;
      try {
        sharp = (await import('sharp')).default;
      } catch {
        return ctx.reply('Recurso indisponível: instale o pacote opcional `sharp` para criar figurinhas.');
      }

      try {
        const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
        const buffer = await downloadMediaMessage(target, 'buffer', {}, { logger: ctx.sock.logger });
        const sticker = await sharp(buffer).resize(512, 512, { fit: 'inside' }).webp().toBuffer();
        await ctx.sock.sendMessage(ctx.jid, { sticker }, { quoted: ctx.msg });
        return ctx.react('✨');
      } catch {
        return ctx.reply('Não consegui converter a imagem. Tente outra imagem.');
      }
    },
  },
  {
    name: 'lembrete',
    aliases: ['reminder', 'lembrar'],
    category: 'Utilidades',
    description: 'Criar um lembrete (ex: 10m texto)',
    usage: '!lembrete 10m tomar água',
    run(ctx) {
      const match = /^(\d+)\s*(s|m|h|d)\s+(.+)$/i.exec(ctx.text);
      if (!match) return ctx.reply(`Use: \`${ctx.prefix}lembrete 10m tomar água\``);
      const unit = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[match[2].toLowerCase()];
      const delay = clamp(Number(match[1]) * unit, 10000, 7 * 86400000);
      const text = match[3].slice(0, LIMITS.reminder);
      const reminder = ctx.store.addReminder({
        jid: ctx.jid,
        sender: ctx.sender,
        text,
        dueAt: Date.now() + delay,
        mentions: ctx.msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [],
      });
      return ctx.reply(
        `⏰ Lembrete agendado para daqui a ${Math.round(delay / 60000)} minuto(s). (${reminder.id.slice(-6)})`
      );
    },
  },
  {
    name: 'escolher',
    aliases: ['pick', 'escolha', 'sortearopcao'],
    category: 'Utilidades',
    description: 'Escolher uma ou mais opções',
    usage: '!escolher café | chá | suco',
    run(ctx) {
      const raw = ctx.text.trim();
      const countMatch = /^(\d+)\s+([\s\S]+)$/.exec(raw);
      const parsed = countMatch ? parseChoices(countMatch[2]) : parseChoices(raw);
      if (parsed.length < 2)
        return ctx.reply(`Separe as opções com \`|\`, \`,\` ou linha. Ex: \`${ctx.prefix}escolher café | chá\``);
      const amount = countMatch ? clamp(Number.parseInt(countMatch[1], 10), 1, parsed.length) : 1;
      const picked = shuffle(parsed).slice(0, amount);
      return ctx.reply(`🎯 Escolhido${amount > 1 ? 's' : ''}: ${picked.map((item) => `*${item}*`).join(', ')}`);
    },
  },
  {
    name: 'contar',
    aliases: ['contador', 'wordcount'],
    category: 'Utilidades',
    description: 'Contar palavras, caracteres e linhas',
    usage: '!contar texto',
    run(ctx) {
      const result = countText(ctx.text);
      return ctx.reply(
        `*Contagem*\n\nPalavras: ${result.words}\nCaracteres: ${result.characters}\nLinhas: ${result.lines}`
      );
    },
  },
  {
    name: 'base64',
    aliases: ['b64', 'decodebase64'],
    category: 'Utilidades',
    description: 'Codificar ou decodificar Base64',
    usage: '!base64 texto / !base64 decode Y29kbw==',
    run(ctx) {
      const { decode, value } = parseBase64Input(ctx.text);
      try {
        const result = base64Text(value, decode);
        return ctx.reply(`*Base64 ${decode ? 'decodificado' : 'codificado'}*\n\n\`\`\`${result}\`\`\``);
      } catch (error) {
        return ctx.reply(error.message);
      }
    },
  },
  {
    name: 'uuid',
    aliases: ['guid'],
    category: 'Utilidades',
    description: 'Gerar UUIDs v4',
    usage: '!uuid [1-10]',
    run(ctx) {
      const ids = uuidList(ctx.args[0] || 1);
      return ctx.reply(`*UUID*\n\n${ids.join('\n')}`);
    },
  },
  {
    name: 'hash',
    aliases: ['sha', 'checksum'],
    category: 'Utilidades',
    description: 'Gerar hash SHA-256 ou SHA-512',
    usage: '!hash [sha256|sha512] texto',
    run(ctx) {
      const supported = ['sha256', 'sha512'];
      const candidate = normalize(ctx.args[0]);
      const algo = supported.includes(candidate) ? candidate : 'sha256';
      const text = supported.includes(candidate) ? ctx.text.replace(/^\s*\S+\s*/, '') : ctx.text;
      if (!text.trim()) return ctx.reply(`Use: \`${ctx.prefix}hash sha256 texto\``);
      return ctx.reply(`*${algo.toUpperCase()}*\n\n\`${hashText(text, algo)}\``);
    },
  },
];
