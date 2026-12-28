import { api, db } from 'sdk';
import { sql } from 'sdk/db';
import { checksMeta } from '../schema.js';
import { analyzeText, compareTexts, formatCompareReply, formatReply, parseCompareCommand } from '../lib/slopcheck.js';

const MAX_LEN = 4000;

const START_TEXT = [
  'Пришли черновик (RU/EN) — проверю на невидимые символы, гомоглифы, хвосты вставки и AI-штампы.',
  'Блоки кода (```...```), inline-код и URL игнорируются автоматически.',
  'Inline в любом чате: @prfabr_slopcheck_bot <текст>',
  'Сравнить правку: /compare <до>\n---\n<после>',
  'Текст никуда не сохраняется. Считаются только дневные счётчики.',
  'Канал и разборы: @prfabr',
].join('\n');

const HELP_TEXT = [
  'Просто вставь текст до 4000 символов или вызови inline в любом чате: @prfabr_slopcheck_bot <текст>.',
  'Шкала: 0 = чисто (clean), 1–24 (mild), 25–54 (sloppy), 55–100 (toxic).',
  'Категории: AI-штампы, канцелярит, вода/вступления, хайп, повторы/структура, перегруз разметкой.',
  'Markdown/код: fenced code, inline code и URL не дают ложных срабатываний.',
  'Сравнение в чате: /compare <текст до>\n---\n<текст после>.',
  'Команды: /start, /help, /compare, /stats.',
  'Канал и разборы: @prfabr',
].join('\n');

const MINI_APP_URL = ''; // Set to your deployed https://app<ID>.tgcloud.ai/ URL after push

const SHARE_MARKUP = {
  inline_keyboard: [
    [
      {
        text: 'Поделиться ботом',
        url: 'https://t.me/share/url?url=https://t.me/prfabr_slopcheck_bot&text=' + encodeURIComponent('Проверяю тексты на AI-слоп за секунду — @prfabr_slopcheck_bot'),
      },
      {
        text: 'Канал @prfabr',
        url: 'https://t.me/prfabr',
      },
    ],
    ...(MINI_APP_URL ? [[{ text: 'Открыть редактор (Mini App)', web_app: { url: MINI_APP_URL } }]] : []),
  ],
};

async function formatStatsReply() {
  const rows = await db.select().from(checksMeta).all();
  let totalChecks = 0;
  let totalDirty = 0;
  let totalScore = 0;
  const byLang = {};
  for (const r of rows) {
    const c = Number(r.checksCount || 0);
    const d = Number(r.dirtyCount || 0);
    const s = Number(r.totalScore || 0);
    totalChecks += c;
    totalDirty += d;
    totalScore += s;
    const lang = r.lang || 'unknown';
    byLang[lang] = (byLang[lang] || 0) + c;
  }
  const avg = totalChecks > 0 ? Math.round(totalScore / totalChecks) : 0;
  const cleanPct = totalChecks > 0 ? Math.round(((totalChecks - totalDirty) / totalChecks) * 100) : 0;
  const langSummary = Object.entries(byLang)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ') || 'нет данных';
  return [
    'Сводка @prfabr_slopcheck_bot (без текстов пользователей):',
    `• Всего проверок: ${totalChecks}`,
    `• Средний слоп-балл: ${avg}/100`,
    `• Чистых текстов (0/100): ${cleanPct}%`,
    `• Языки: ${langSummary}`,
  ].join('\n');
}

async function recordMeta(lang, score) {
  const day = new Date().toISOString().slice(0, 10);
  const dirty = score > 0 ? 1 : 0;
  await db.insert(checksMeta).values({
    day,
    lang,
    checksCount: 1,
    dirtyCount: dirty,
    totalScore: score,
  }).onConflictDoUpdate({
    target: [checksMeta.day, checksMeta.lang],
    set: {
      checksCount: sql`${checksMeta.checksCount} + 1`,
      dirtyCount: sql`${checksMeta.dirtyCount} + ${dirty}`,
      totalScore: sql`${checksMeta.totalScore} + ${score}`,
    },
  }).run();
}

export default async function (message, ctx) {
  const chatId = message?.chat?.id;
  if (!chatId) return;

  const text = typeof message.text === 'string' ? message.text.trim() : '';
  if (!text) {
    await api.sendMessage({
      chat_id: chatId,
      text: 'Нужен обычный текст. Вложения и пустые сообщения не разбираю.',
    });
    return;
  }

  if (text.startsWith('/start')) {
    await api.sendMessage({ chat_id: chatId, text: START_TEXT, reply_markup: SHARE_MARKUP });
    return;
  }

  if (text.startsWith('/help')) {
    await api.sendMessage({ chat_id: chatId, text: HELP_TEXT });
    return;
  }

  if (text.startsWith('/stats')) {
    try {
      const statsReply = await formatStatsReply();
      await api.sendMessage({ chat_id: chatId, text: statsReply, reply_markup: SHARE_MARKUP });
    } catch (_err) {
      await api.sendMessage({ chat_id: chatId, text: 'Сводка временно недоступна.' });
    }
    return;
  }

  if (/^\/compare(?:@[A-Za-z0-9_]+)?(?:\s|$)/i.test(text)) {
    const parsed = parseCompareCommand(text);
    if (!parsed.ok) {
      await api.sendMessage({
        chat_id: chatId,
        text: [
          'Формат команды /compare:',
          '/compare <текст до>',
          '---',
          '<текст после>',
          '',
          'Пример:',
          '/compare В современном мире важно отметить...',
          '---',
          'Сократили задержку API с 420 мс до 95 мс.',
        ].join('\n'),
      });
      return;
    }

    const beforeClipped = parsed.before.length > MAX_LEN ? parsed.before.slice(0, MAX_LEN) : parsed.before;
    const afterClipped = parsed.after.length > MAX_LEN ? parsed.after.slice(0, MAX_LEN) : parsed.after;
    const comparison = compareTexts(beforeClipped, afterClipped);

    try {
      await recordMeta(comparison.after.lang, comparison.after.score);
    } catch (_err) {
      // Counter failure must not block user reply.
    }

    let reply = formatCompareReply(comparison);
    if (parsed.before.length > MAX_LEN || parsed.after.length > MAX_LEN) {
      reply += `\n(Сравнены первые ${MAX_LEN} символов каждого фрагмента.)`;
    }

    await api.sendMessage({ chat_id: chatId, text: reply, reply_markup: SHARE_MARKUP });
    return;
  }

  const clipped = text.length > MAX_LEN ? text.slice(0, MAX_LEN) : text;
  const result = analyzeText(clipped);

  try {
    await recordMeta(result.lang, result.score);
  } catch (_err) {
    // Counter failure must not block user reply.
  }

  let reply = formatReply(result);
  if (text.length > MAX_LEN) {
    reply += `\n(Проверены первые ${MAX_LEN} символов.)`;
  }

  await api.sendMessage({ chat_id: chatId, text: reply, reply_markup: SHARE_MARKUP });
}
