import { api, db } from 'sdk';
import { sql } from 'sdk/db';
import { checksMeta } from '../schema.js';
import { analyzeText, cleanText, formatReply } from '../lib/slopcheck.js';

const MAX_INLINE_LEN = 2500;

const INLINE_BUTTONS = {
  inline_keyboard: [[
    { text: 'Проверить свой текст', url: 'https://t.me/prfabr_slopcheck_bot?start=inline' },
    { text: 'Канал @prfabr', url: 'https://t.me/prfabr' },
  ]],
};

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

export default async function (inlineQuery, ctx) {
  const qRaw = typeof inlineQuery?.query === 'string' ? inlineQuery.query.trim() : '';
  if (qRaw.length < 3) {
    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      results: [{
        type: 'article',
        id: 'hint',
        title: 'Проверка RU/EN текста на AI-слоп (0–100)',
        description: 'Набери: @prfabr_slopcheck_bot <твой текст>',
        input_message_content: {
          message_text: 'Проверяю RU/EN черновики на AI-слоп, невидимые символы, гомоглифы и хвосты копипасты (0–100). Код и URL игнорируются. Тексты не сохраняются.\n\nПопробовать: @prfabr_slopcheck_bot',
        },
        reply_markup: INLINE_BUTTONS,
      }],
      cache_time: 60,
      is_personal: false,
    });
    return;
  }

  const clipped = qRaw.length > MAX_INLINE_LEN ? qRaw.slice(0, MAX_INLINE_LEN) : qRaw;
  const result = analyzeText(clipped);
  const { cleaned, removedInvisible, removedPaste } = cleanText(clipped);

  try {
    await recordMeta(result.lang, result.score);
  } catch (_err) {
    // Counter failure must not block inline query reply.
  }

  const snippet = clipped.length > 240 ? clipped.slice(0, 237) + '...' : clipped;
  const verdictText = `«${snippet}»\n\n${formatReply(result)}`;

  const results = [{
    type: 'article',
    id: 'score',
    title: `Слоп-балл: ${result.score}/100 (${result.grade})`,
    description: result.summary,
    input_message_content: {
      message_text: verdictText,
    },
    reply_markup: INLINE_BUTTONS,
  }];

  if (removedInvisible > 0 || removedPaste > 0) {
    results.push({
      type: 'article',
      id: 'clean',
      title: 'Очищенный текст (убран мусор вставки)',
      description: `Невидимых символов: ${removedInvisible}, хвостов вставки: ${removedPaste}`,
      input_message_content: {
        message_text: cleaned || '(пусто после очистки)',
      },
    });
  }

  await api.answerInlineQuery({
    inline_query_id: inlineQuery.id,
    results,
    cache_time: 10,
    is_personal: false,
  });
}
