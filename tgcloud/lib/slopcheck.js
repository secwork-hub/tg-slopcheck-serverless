// Deterministic pure-JS RU/EN slop analyzer (v2.2). Zero dependencies, zero FS, zero raw-text storage.

export const VERSION = '2.2.0';

const INVISIBLE_RE = /[\u200B-\u200D\u2060-\u206F\uFEFF\u00AD\u2800\u3164]/g;
const URL_RE = /https?:\/\/\S+|www\.\S+/gi;
const WORD_RE = /[\p{L}\p{M}]+/gu;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const LATIN_RE = /[A-Za-z]/;
const EMOJI_RE = /[\p{Extended_Pictographic}]/gu;

const FENCED_CODE_RE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
const HTML_CODE_BLOCK_RE = /<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const MD_LINK_URL_RE = /\]\((?:https?:\/\/|www\.|mailto:|#)[^)\s]*(?:\s+"[^"]*")?\)/gi;
const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>/g;
const BOLD_SPAN_RE = /\*\*[^*\n]{2,80}\*\*|__[^_\n]{2,80}__/g;

const CATEGORY_ORDER = [
  'ai_cliche',
  'bureaucracy',
  'filler_intro',
  'hype_buzzword',
  'repetition_structure',
  'formatting_bloat',
];

const CATEGORY_META = {
  ai_cliche: {
    label: 'AI-штампы',
    labelEn: 'AI clichés',
    tip: 'Убери шаблонные метафоры и конструкции вроде «не X, а Y» — пиши конкретным фактом.',
  },
  bureaucracy: {
    label: 'Канцелярит',
    labelEn: 'Bureaucracy',
    tip: 'Замени канцеляризмы («позволяет», «является», «leverage», «utilize») на прямые глаголы.',
  },
  filler_intro: {
    label: 'Вода и вступления',
    labelEn: 'Filler intros',
    tip: 'Вырежи разогревающие вводные («важно отметить», «давайте разберёмся», «let’s dive in») и начинай с сути.',
  },
  hype_buzzword: {
    label: 'Хайп и баззворды',
    labelEn: 'Hype buzzwords',
    tip: 'Замени оценки («уникальный», «инновационный», «game-changer», «cutting-edge») на цифры и примеры.',
  },
  repetition_structure: {
    label: 'Повторы и структура',
    labelEn: 'Repetition & structure',
    tip: 'Разнообразь начала предложений и убери повторяющиеся обороты/тире.',
  },
  formatting_bloat: {
    label: 'Перегруз разметкой',
    labelEn: 'Formatting bloat',
    tip: 'Уменьши количество жирного выделения, эмодзи и восклицательных знаков.',
  },
};


const PRESET_ORDER = ['general', 'telegram', 'habr', 'devto'];

const PRESET_META = {
  general: { label: 'Общий', labelEn: 'General' },
  telegram: { label: 'Telegram', labelEn: 'Telegram' },
  habr: { label: 'Хабр', labelEn: 'Habr' },
  devto: { label: 'Dev.to', labelEn: 'Dev.to' },
};

const AI_OPENER_LINE_RE = /^(?:(?:конечно|разумеется|без\s+проблем|sure|certainly|of\s+course)[!,.\s]+(?:вот|here(?:'|’)?s|here\s+is)[^\n]*:)\s*(?:\r?\n|$)/iu;
const AI_INTRO_CHECK_RE = /^(?:(?:конечно|разумеется|без\s+проблем|sure|certainly|of\s+course)[!,.\s]+(?:вот|here(?:'|’)?s|here\s+is)|в\s+современном\s+мире|давайте\s+разбер[её]мся|в\s+этой\s+статье\s+(?:мы\s+)?рассмотрим|let(?:'|’)?s\s+dive\s+in|in\s+today(?:'|’)?s\s+fast[- ]paced\s+world)/iu;

function normalizePreset(preset) {
  if (typeof preset !== 'string') return 'general';
  const norm = preset.trim().toLowerCase();
  return PRESET_ORDER.includes(norm) ? norm : 'general';
}

function stripCodeAndLinks(raw) {
  let out = raw.replace(FENCED_CODE_RE, blankOut);
  out = out.replace(HTML_CODE_BLOCK_RE, blankOut);
  out = out.replace(INLINE_CODE_RE, blankOut);
  out = out.replace(MD_LINK_URL_RE, blankOut);
  return out;
}

function hasAllCapsRun(maskedText) {
  const tokens = maskedText.match(/[\p{L}\p{M}]+/gu) || [];
  let streak = 0;
  for (const tok of tokens) {
    const isAllCaps = tok.length >= 2 && tok === tok.toUpperCase() && tok !== tok.toLowerCase();
    if (isAllCaps) {
      streak += 1;
      if (streak >= 3) return true;
    } else {
      streak = 0;
    }
  }
  return false;
}

function runPresetChecks(raw, masked, preset) {
  const normalized = normalizePreset(preset);
  if (normalized === 'general') {
    return { preset: 'general', presetChecks: [], presetWarnings: 0 };
  }

  const checks = [];
  const noCode = raw.replace(FENCED_CODE_RE, blankOut).replace(HTML_CODE_BLOCK_RE, blankOut).replace(INLINE_CODE_RE, blankOut);
  const noCodeOrLinks = stripCodeAndLinks(raw);

  if (normalized === 'telegram') {
    if (raw.length <= 1024) {
      checks.push({
        id: 'tg_caption_length',
        status: 'pass',
        message: `Длина ${raw.length} симв. — укладывается в подпись к фото (≤ 1024).`,
      });
    } else if (raw.length <= 4096) {
      checks.push({
        id: 'tg_caption_length',
        status: 'warn',
        message: `Длина ${raw.length} симв. exceeds 1024-char photo caption limit, needs text post or cover URL.`,
      });
    } else {
      checks.push({
        id: 'tg_caption_length',
        status: 'fail',
        message: `Длина ${raw.length} симв. превышает лимит сообщения Telegram (4096 симв.).`,
      });
    }

    const hashtags = masked.match(/(?:^|\s)#[\p{L}\p{N}_]+/gu) || [];
    if (hashtags.length > 5) {
      checks.push({
        id: 'tg_hashtags',
        status: 'warn',
        message: `Слишком много хештегов (${hashtags.length} > 5). Оставь 2–5 профильных.`,
      });
    } else {
      checks.push({
        id: 'tg_hashtags',
        status: 'pass',
        message: `Хештегов в норме (${hashtags.length}/5).`,
      });
    }

    const emojiCount = countMatches(EMOJI_RE, noCodeOrLinks.replace(URL_RE, blankOut));
    if (emojiCount > 12) {
      checks.push({
        id: 'tg_emoji_flood',
        status: 'warn',
        message: `Перебор с эмодзи (${emojiCount} > 12) — пост выглядит как спам.`,
      });
    } else {
      checks.push({
        id: 'tg_emoji_flood',
        status: 'pass',
        message: `Эмодзи в норме (${emojiCount}/12).`,
      });
    }
  } else if (normalized === 'habr') {
    const hasUtm = /[?&]utm_/i.test(raw);
    checks.push(
      hasUtm
        ? { id: 'habr_utm', status: 'fail', message: 'Найдены UTM-метки (?utm_ / &utm_) — удали перед публикацией на Хабре.' }
        : { id: 'habr_utm', status: 'pass', message: 'UTM-меток нет.' }
    );

    const hasDiscordInvite = /discord\.(?:gg|com\/invite)\//i.test(raw);
    checks.push(
      hasDiscordInvite
        ? { id: 'habr_discord_invite', status: 'fail', message: 'Найдена invite-ссылка Discord (discord.gg / discord.com/invite).' }
        : { id: 'habr_discord_invite', status: 'pass', message: 'Invite-ссылок Discord нет.' }
    );

    const hasCaps = hasAllCapsRun(masked);
    checks.push(
      hasCaps
        ? { id: 'habr_caps_run', status: 'warn', message: 'Найдена кликбейт-цепочка КАПСОМ (≥ 3 слов подряд).' }
        : { id: 'habr_caps_run', status: 'pass', message: 'Кликбейт-КАПС не найден.' }
    );
  } else if (normalized === 'devto') {
    const hasHeading = /^#{1,6}\s+\S/m.test(noCode);
    if (raw.length >= 1200 && !hasHeading) {
      checks.push({
        id: 'devto_structure',
        status: 'warn',
        message: `Длинный пост (${raw.length} симв.) без подзаголовков # / ##.`,
      });
    } else {
      checks.push({
        id: 'devto_structure',
        status: 'pass',
        message: 'Структура заголовков в норме.',
      });
    }

    const mdRemoved = noCode.replace(/\[[^\]]*\]\((?:https?:\/\/|www\.)[^)]+\)/gi, blankOut);
    const bareUrls = (mdRemoved.match(/https?:\/\/\S+/gi) || []).filter((u) => u.length >= 24);
    if (bareUrls.length >= 3) {
      checks.push({
        id: 'devto_bare_urls',
        status: 'warn',
        message: `Найдено ${bareUrls.length} голых длинных URL — оберни в Markdown-ссылки [текст](url).`,
      });
    } else {
      checks.push({
        id: 'devto_bare_urls',
        status: 'pass',
        message: `Голых длинных URL: ${bareUrls.length}.`,
      });
    }

    const hasAiIntro = AI_INTRO_CHECK_RE.test(raw.trimStart());
    checks.push(
      hasAiIntro
        ? { id: 'devto_ai_intro', status: 'warn', message: 'AI-вступление в начале черновика — начинай сразу с проблемы или результата.' }
        : { id: 'devto_ai_intro', status: 'pass', message: 'AI-вступления в начале нет.' }
    );
  }

  const presetWarnings = checks.filter((c) => c.status === 'warn' || c.status === 'fail').length;
  return { preset: normalized, presetChecks: checks, presetWarnings };
}

const PASTE_LEFTOVER_PATTERNS = [
  { id: 'paste_oaicite', label: 'oaicite', re: /\[?\boaicite(?::\d+)?\]?/gi },
  { id: 'paste_citeturn', label: 'citeturn', re: /\bciteturn\d+[a-z0-9]*/gi },
  { id: 'paste_antml_cite', label: '<antml:cite>', re: /<\/?antml:cite\b[^>]*>/gi },
  { id: 'paste_cite_bracket', label: '[cite: ...]', re: /\[cite:\s*[^\]]+\]/gi },
];

// Use Unicode letter lookarounds instead of \b so Cyrillic word boundaries work reliably.
const RU_SLOP_PATTERNS = [
  // filler_intro
  { id: 'ru_vazhno', category: 'filler_intro', label: 'важно отметить', re: /(?<![\p{L}\p{M}])важно\s+отметить(?![\p{L}\p{M}])/giu, weight: 10, tip: 'Убери «важно отметить» — сразу сформулируй тезис.' },
  { id: 'ru_stoit', category: 'filler_intro', label: 'стоит подчеркнуть', re: /(?<![\p{L}\p{M}])стоит\s+подчеркнуть(?![\p{L}\p{M}])/giu, weight: 10, tip: 'Вырежи «стоит подчеркнуть» и оставь только сам факт.' },
  { id: 'ru_davayte', category: 'filler_intro', label: 'давайте разберёмся', re: /(?<![\p{L}\p{M}])давайте\s+разбер[её]мся(?![\p{L}\p{M}])/giu, weight: 10, tip: 'Вместо «давайте разберёмся» сразу дай ответ или шаг 1.' },
  { id: 'ru_itog', category: 'filler_intro', label: 'подводя итог', re: /(?<![\p{L}\p{M}])подводя\s+итог(?![\p{L}\p{M}])/giu, weight: 9, tip: 'Убери «подводя итог» — сформулируй вывод напрямую.' },
  { id: 'ru_v_zakl', category: 'filler_intro', label: 'в заключение', re: /(?<![\p{L}\p{M}])в\s+заключени[еи](?![\p{L}\p{M}])/giu, weight: 9, tip: 'Закончи конкретным выводом или CTA без «в заключение».' },
  { id: 'ru_v_etoy_state', category: 'filler_intro', label: 'в этой статье мы рассмотрим', re: /(?<![\p{L}\p{M}])в\s+этой\s+статье\s+(?:мы\s+)?рассмотрим(?![\p{L}\p{M}])/giu, weight: 9, tip: 'Сразу скажи, какую проблему решает статья.' },

  // ai_cliche
  { id: 'ru_sovr_mir', category: 'ai_cliche', label: 'в современном мире', re: /(?<![\p{L}\p{M}])в\s+современном\s+мире(?![\p{L}\p{M}])/giu, weight: 12, tip: 'Удали штамп «в современном мире» — он не несёт смысла.' },
  { id: 'ru_epoha', category: 'ai_cliche', label: 'в эпоху цифровизации', re: /(?<![\p{L}\p{M}])в\s+эпоху\s+цифровизаци[ию](?![\p{L}\p{M}])/giu, weight: 12, tip: 'Замени «в эпоху цифровизации» на конкретный контекст.' },
  { id: 'ru_ne_x_a_y', category: 'ai_cliche', label: 'не X, а Y', re: /(?<![\p{L}\p{M}])не\s+(?:просто\s+[\p{L}\p{M}]{2,}(?:\s+[\p{L}\p{M}]{2,}){0,2}|[\p{L}\p{M}]{2,}),\s*а\s+[\p{L}\p{M}]{2,}(?![\p{L}\p{M}])/giu, weight: 9, tip: 'Перепиши конструкцию «не X, а Y» в прямое утверждение.' },
  { id: 'ru_neotem', category: 'ai_cliche', label: 'неотъемлемая часть', re: /(?<![\p{L}\p{M}])неотъемлем(?:ая|ой|ую|ое|ый|ые)\s+част(?:ь|ью|и)(?![\p{L}\p{M}])/giu, weight: 10, tip: 'Скажи, что именно сломается без этого, вместо «неотъемлемая часть».' },
  { id: 'ru_gorizont', category: 'ai_cliche', label: 'открывает новые горизонты', re: /(?<![\p{L}\p{M}])открыва(?:ет|ют)\s+нов(?:ые|ых)\s+горизонт(?:ы|ов)(?![\p{L}\p{M}])/giu, weight: 12, tip: 'Назови конкретную возможность вместо «открывает новые горизонты».' },
  { id: 'ru_igraet_rol', category: 'ai_cliche', label: 'играет важную роль', re: /(?<![\p{L}\p{M}])игра(?:ет|ют)\s+(?:важн|ключев|значительн|решающ)(?:ую|ой)\s+роль(?![\p{L}\p{M}])/giu, weight: 10, tip: 'Покажи эффект действием или цифрой вместо «играет важную роль».' },
  { id: 'ru_dynam', category: 'ai_cliche', label: 'динамично развивающийся', re: /(?<![\p{L}\p{M}])динамично\s+развивающ(?:ийся|егося|емуся|аяся|ееся|иеся)(?![\p{L}\p{M}])/giu, weight: 11, tip: 'Замени «динамично развивающийся» на темп роста или метрику.' },

  // bureaucracy
  { id: 'ru_segodnya', category: 'bureaucracy', label: 'на сегодняшний день', re: /(?<![\p{L}\p{M}])на\s+сегодняшний\s+день(?![\p{L}\p{M}])/giu, weight: 8, tip: 'Замени «на сегодняшний день» на «сейчас» или дату.' },
  { id: 'ru_sleduet', category: 'bureaucracy', label: 'следует отметить', re: /(?<![\p{L}\p{M}])следует\s+отметить(?![\p{L}\p{M}])/giu, weight: 10, tip: 'Убери «следует отметить» — оставь само наблюдение.' },
  { id: 'ru_klyuch', category: 'bureaucracy', label: 'ключевой аспект', re: /(?<![\p{L}\p{M}])ключев(?:ой|ая|ое|ые|ых|ым|ыми|ому|ую|ого)\s+(?:аспект(?:ы|а|ом|у|е|ов|ам|ами|ах)?|фактор(?:ы|а|ом|у|е|ов|ам|ами|ах)?|рол(?:ь|и|ью|ей|ям|ями|ях)|преимуществ(?:о|а|ом|у|е|ам|ами|ах)?)(?![\p{L}\p{M}])/giu, weight: 8, tip: 'Замени «ключевой аспект» на конкретное свойство или причину.' },
  { id: 'ru_pozvolyaet', category: 'bureaucracy', label: 'позволяет', re: /(?<![\p{L}\p{M}])позволя(?:ет|ют)(?![\p{L}\p{M}])/giu, weight: 5, tip: 'Замени «позволяет сделать X» на прямой глагол («делает X»).' },
  { id: 'ru_kompleks', category: 'bureaucracy', label: 'комплексное решение', re: /(?<![\p{L}\p{M}])комплексн(?:ое|ого|ому|ом|ые)\s+решени[ея](?![\p{L}\p{M}])/giu, weight: 8, tip: 'Перечисли, что входит в решение, вместо «комплексное решение».' },
  { id: 'ru_takim_obr', category: 'bureaucracy', label: 'таким образом', re: /(?<![\p{L}\p{M}])таким\s+образом(?![\p{L}\p{M}])/giu, weight: 6, tip: 'Сократи «таким образом» до «поэтому» или убери совсем.' },
  { id: 'ru_max_eff', category: 'bureaucracy', label: 'максимально эффективно', re: /(?<![\p{L}\p{M}])максимально\s+эффективн(?:о|ый|ая|ое|ые)(?![\p{L}\p{M}])/giu, weight: 8, tip: 'Укажи измеримый эффект вместо «максимально эффективно».' },
  { id: 'ru_osush', category: 'bureaucracy', label: 'осуществлять', re: /(?<![\p{L}\p{M}])осуществля(?:ть|ет|ют|ем|ется)(?![\p{L}\p{M}])/giu, weight: 7, tip: 'Замени «осуществлять X» на простой глагол.' },
  { id: 'ru_v_ramkah', category: 'bureaucracy', label: 'в рамках', re: /(?<![\p{L}\p{M}])в\s+рамках(?![\p{L}\p{M}])/giu, weight: 5, tip: 'Часто «в рамках» заменяется на «в» или «для».' },

  // hype_buzzword
  { id: 'ru_bezuslovno', category: 'hype_buzzword', label: 'безусловно', re: /(?<![\p{L}\p{M}])безусловно(?![\p{L}\p{M}])/giu, weight: 7, tip: 'Убери «безусловно» — если тезис сильный, усиление ему не нужно.' },
  { id: 'ru_innov', category: 'hype_buzzword', label: 'инновационный подход', re: /(?<![\p{L}\p{M}])инновационн(?:ый|ого|ому|ом|ая|ую|ое|ые)\s+(?:подход|решени[ея]|продукт)(?![\p{L}\p{M}])/giu, weight: 9, tip: 'Покажи, что именно нового, вместо «инновационный подход».' },
  { id: 'ru_unikal', category: 'hype_buzzword', label: 'уникальная возможность', re: /(?<![\p{L}\p{M}])уникальн(?:ая|ую|ой|ое|ые)\s+возможност(?:ь|и|ей)(?![\p{L}\p{M}])/giu, weight: 9, tip: 'Опиши условие или ограничение вместо «уникальная возможность».' },
  { id: 'ru_revol', category: 'hype_buzzword', label: 'революционный', re: /(?<![\p{L}\p{M}])революционн(?:ый|ая|ое|ые|ого|ому|ом|ую|ых)(?![\p{L}\p{M}])/giu, weight: 9, tip: 'Убери «революционный» — сравни с предыдущим подходом в цифрах.' },
];

const EN_SLOP_PATTERNS = [
  // ai_cliche
  { id: 'en_delve', category: 'ai_cliche', label: 'delve', re: /\bdelv(?:e|es|ed|ing)\b/gi, weight: 12, tip: 'Replace "delve into" with "check", "read", or "look at".' },
  { id: 'en_tapestry', category: 'ai_cliche', label: 'tapestry', re: /\btapestry\b/gi, weight: 12, tip: 'Drop "tapestry" — name the actual parts.' },
  { id: 'en_testament', category: 'ai_cliche', label: 'testament to', re: /\btestament\s+to\b/gi, weight: 10, tip: 'Replace "testament to" with "shows" or "proves".' },
  { id: 'en_embark', category: 'ai_cliche', label: 'embark on a journey', re: /\bembark(?:s|ed|ing)?\s+on\s+a\s+journey\b/gi, weight: 12, tip: 'Replace "embark on a journey" with "start".' },
  { id: 'en_crucial_role', category: 'ai_cliche', label: 'crucial role', re: /\bcrucial\s+role\b/gi, weight: 8, tip: 'Explain what actually depends on it instead of "crucial role".' },
  { id: 'en_ever_evolving', category: 'ai_cliche', label: 'ever-evolving', re: /\bever[- ]evolving\b/gi, weight: 10, tip: 'Cut "ever-evolving" or specify what changed.' },
  { id: 'en_navigate', category: 'ai_cliche', label: 'navigate complexities', re: /\bnavigat(?:e|es|ed|ing)\s+the\s+complexit(?:y|ies)\b/gi, weight: 11, tip: 'State the specific trade-off instead of "navigate the complexities".' },
  { id: 'en_at_its_core', category: 'ai_cliche', label: 'at its core', re: /\bat\s+its\s+core\b/gi, weight: 8, tip: 'Drop "at its core" and state the core point directly.' },

  // filler_intro
  { id: 'en_worth_noting', category: 'filler_intro', label: "it's worth noting", re: /\bit(?:\s+is|(?:'|’)?s)\s+worth\s+noting\b/gi, weight: 10, tip: 'Cut "it’s worth noting" — start straight with the fact.' },
  { id: 'en_dive_in', category: 'filler_intro', label: "let's dive in", re: /\blet(?:'|’)?s\s+dive\s+in\b/gi, weight: 10, tip: 'Skip "let’s dive in" and begin with step one.' },
  { id: 'en_in_conclusion', category: 'filler_intro', label: 'in conclusion', re: /\bin\s+conclusion\b/gi, weight: 9, tip: 'Remove "in conclusion" and close with the takeaway.' },
  { id: 'en_fast_paced', category: 'filler_intro', label: "in today's fast-paced world", re: /\bin\s+today(?:'|’)?s\s+fast[- ]paced\s+world\b/gi, weight: 12, tip: 'Delete "in today’s fast-paced world" completely.' },
  { id: 'en_needless', category: 'filler_intro', label: 'needless to say', re: /\bneedless\s+to\s+say\b/gi, weight: 8, tip: 'If it is needless to say, cut the phrase.' },

  // bureaucracy
  { id: 'en_leverage', category: 'bureaucracy', label: 'leverage', re: /\bleverag(?:e|es|ed|ing)\b/gi, weight: 8, tip: 'Replace "leverage" with "use".' },
  { id: 'en_robust', category: 'bureaucracy', label: 'robust', re: /\brobust\b/gi, weight: 6, tip: 'Replace "robust" with the actual property (retries, tests, limits).' },
  { id: 'en_utilize', category: 'bureaucracy', label: 'utilize', re: /\butiliz(?:e|es|ed|ing)\b/gi, weight: 6, tip: 'Replace "utilize" with "use".' },
  { id: 'en_facilitate', category: 'bureaucracy', label: 'facilitate', re: /\bfacilitat(?:e|es|ed|ing)\b/gi, weight: 6, tip: 'Replace "facilitate" with "help", "run", or "speed up".' },
  { id: 'en_in_order_to', category: 'bureaucracy', label: 'in order to', re: /\bin\s+order\s+to\b/gi, weight: 5, tip: 'Shorten "in order to" to "to".' },

  // hype_buzzword
  { id: 'en_seamless', category: 'hype_buzzword', label: 'seamless', re: /\bseamless(?:ly)?\b/gi, weight: 8, tip: 'Show how friction was removed instead of calling it "seamless".' },
  { id: 'en_game_changer', category: 'hype_buzzword', label: 'game-changer', re: /\bgame[- ]changer\b/gi, weight: 10, tip: 'Replace "game-changer" with the measured delta.' },
  { id: 'en_unlock', category: 'hype_buzzword', label: 'unlock potential', re: /\bunlock(?:s|ed|ing)?\s+(?:the\s+)?(?:full\s+)?potential\b/gi, weight: 10, tip: 'Name the concrete outcome instead of "unlock potential".' },
  { id: 'en_cutting_edge', category: 'hype_buzzword', label: 'cutting-edge', re: /\bcutting[- ]edge\b/gi, weight: 8, tip: 'Name the tech/version instead of "cutting-edge".' },
  { id: 'en_paradigm_shift', category: 'hype_buzzword', label: 'paradigm shift', re: /\bparadigm\s+shift\b/gi, weight: 10, tip: 'Replace "paradigm shift" with what specifically moved.' },
  { id: 'en_foster', category: 'hype_buzzword', label: 'foster innovation', re: /\bfoster(?:s|ed|ing)?\s+innovation\b/gi, weight: 10, tip: 'Describe the actual process instead of "foster innovation".' },
  { id: 'en_holistic', category: 'hype_buzzword', label: 'holistic approach', re: /\bholistic\s+approach\b/gi, weight: 9, tip: 'List the parts covered instead of "holistic approach".' },
  { id: 'en_unleash', category: 'hype_buzzword', label: 'unleash', re: /\bunleash(?:es|ed|ing)?\b/gi, weight: 8, tip: 'Replace "unleash" with a plain verb.' },
  { id: 'en_elevate', category: 'hype_buzzword', label: 'elevate', re: /\belevat(?:e|es|ed|ing)\b/gi, weight: 7, tip: 'Replace "elevate" with "improve" or a number.' },
];

const ALL_PROSE_PATTERNS = [...RU_SLOP_PATTERNS, ...EN_SLOP_PATTERNS];

function blankOut(match) {
  return match.replace(/[^\n]/g, ' ');
}

export function preprocessText(input) {
  const raw = typeof input === 'string' ? input : '';
  let strippedCodeBlocks = 0;
  let strippedInlineCode = 0;
  let strippedUrls = 0;

  let masked = raw.replace(FENCED_CODE_RE, (m) => {
    strippedCodeBlocks += 1;
    return blankOut(m);
  });

  masked = masked.replace(HTML_CODE_BLOCK_RE, (m) => {
    strippedCodeBlocks += 1;
    return blankOut(m);
  });

  masked = masked.replace(INLINE_CODE_RE, (m) => {
    strippedInlineCode += 1;
    return blankOut(m);
  });

  // Preserve anchor text inside [text](https://...), mask only the URL target.
  masked = masked.replace(MD_LINK_URL_RE, (m) => {
    strippedUrls += 1;
    return blankOut(m);
  });

  masked = masked.replace(URL_RE, (m) => {
    strippedUrls += 1;
    return blankOut(m);
  });

  masked = masked.replace(HTML_TAG_RE, (m) => blankOut(m));

  const words = masked.match(WORD_RE) || [];
  return {
    raw,
    masked,
    wordCount: words.length,
    strippedCodeBlocks,
    strippedInlineCode,
    strippedUrls,
  };
}

function detectLang(text) {
  const cyr = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const lat = (text.match(/[A-Za-z]/g) || []).length;
  if (cyr > 0 && lat > 0) return cyr >= lat ? 'ru' : 'en';
  if (cyr > 0) return 'ru';
  if (lat > 0) return 'en';
  return 'unknown';
}

function countMatches(re, text) {
  const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  const m = text.match(rx);
  return m ? m.length : 0;
}

function findHomoglyphWords(maskedText) {
  const words = maskedText.match(WORD_RE) || [];
  const hits = [];
  for (const w of words) {
    if (CYRILLIC_RE.test(w) && LATIN_RE.test(w)) hits.push(w);
  }
  return hits;
}

function computeGrade(score) {
  if (score === 0) return 'clean';
  if (score < 25) return 'mild';
  if (score < 55) return 'sloppy';
  return 'toxic';
}

function analyzeRepetition(maskedText) {
  const hits = [];
  let score = 0;

  const sentences = maskedText
    .split(/(?:[.!?]+\s+|\n+)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (sentences.length >= 3) {
    const starterCounts = new Map();
    for (const s of sentences) {
      const m = s.match(/^[\p{L}\p{M}]{2,}/u);
      if (!m) continue;
      const w = m[0].toLowerCase();
      starterCounts.set(w, (starterCounts.get(w) || 0) + 1);
    }
    for (const [word, cnt] of starterCounts.entries()) {
      if (cnt >= 3) {
        hits.push(`повтор начала «${word}»×${cnt}`);
        score += Math.min(14, 6 + (cnt - 3) * 3);
      }
    }
  }

  const emDashCount = (maskedText.match(/—/g) || []).length;
  const wordCount = (maskedText.match(WORD_RE) || []).length;
  if (emDashCount >= 4 && (wordCount === 0 || emDashCount / Math.max(1, wordCount) >= 0.04)) {
    hits.push(`тире×${emDashCount}`);
    score += Math.min(10, 4 + emDashCount);
  }

  const dupWordRe = /(?<![\p{L}\p{M}])([\p{L}\p{M}]{3,})\s+\1(?![\p{L}\p{M}])/giu;
  const dupCount = countMatches(dupWordRe, maskedText);
  if (dupCount > 0) {
    hits.push(`дубль слова×${dupCount}`);
    score += Math.min(10, dupCount * 4);
  }

  return { count: hits.length, score: Math.min(24, score), hits };
}

function analyzeFormattingBloat(raw, masked, wordCount) {
  let fmtText = raw.replace(FENCED_CODE_RE, blankOut);
  fmtText = fmtText.replace(HTML_CODE_BLOCK_RE, blankOut);
  fmtText = fmtText.replace(INLINE_CODE_RE, blankOut);
  fmtText = fmtText.replace(MD_LINK_URL_RE, blankOut);
  fmtText = fmtText.replace(URL_RE, blankOut);

  const hits = [];
  let score = 0;

  const boldCount = countMatches(BOLD_SPAN_RE, fmtText);
  if (boldCount >= 5 && (wordCount < 160 || boldCount / Math.max(1, wordCount) >= 0.06)) {
    hits.push(`жирный×${boldCount}`);
    score += Math.min(12, 4 + boldCount);
  }

  const exclCount = (masked.match(/!/g) || []).length;
  if (exclCount >= 4 && (wordCount < 120 || exclCount / Math.max(1, wordCount) >= 0.06)) {
    hits.push(`восклицания×${exclCount}`);
    score += Math.min(10, 3 + exclCount);
  }

  const emojiCount = countMatches(EMOJI_RE, fmtText);
  if (emojiCount >= 6 && (wordCount < 100 || emojiCount / Math.max(1, wordCount) >= 0.1)) {
    hits.push(`эмодзи×${emojiCount}`);
    score += Math.min(12, 4 + Math.floor(emojiCount / 2));
  }

  const boldBulletCount = countMatches(/^\s*(?:[-*•]|\d+\.)\s+\*\*[^*\n]{2,40}\*\*[:—-]?/gm, fmtText);
  if (boldBulletCount >= 4) {
    hits.push(`списки с жирным×${boldBulletCount}`);
    score += Math.min(10, 3 + boldBulletCount);
  }

  return { count: hits.length, score: Math.min(24, score), hits };
}

function initCategories() {
  const categories = {};
  for (const key of CATEGORY_ORDER) {
    categories[key] = {
      count: 0,
      score: 0,
      label: CATEGORY_META[key].label,
      hits: [],
    };
  }
  return categories;
}

export function analyzeText(input, options = {}) {
  const preset = normalizePreset(options?.preset);
  const prep = preprocessText(input);
  const { raw, masked, wordCount } = prep;
  const lang = detectLang(masked.trim() ? masked : raw);
  const issues = [];
  const categories = initCategories();
  const excerpts = [];
  const suggestions = [];
  const suggestionSet = new Set();

  const addSuggestion = (tip) => {
    if (!tip || suggestionSet.has(tip) || suggestions.length >= 6) return;
    suggestionSet.add(tip);
    suggestions.push(tip);
  };

  let rawScore = 0;

  const invisibleCount = countMatches(INVISIBLE_RE, raw);
  if (invisibleCount > 0) {
    rawScore += Math.min(35, 15 + invisibleCount * 5);
    issues.push({
      category: 'invisible_unicode',
      count: invisibleCount,
      detail: `невидимые символы (${invisibleCount})`,
    });
    addSuggestion('Нажми «Очистить мусор», чтобы удалить невидимые символы.');
  }

  const homoglyphs = findHomoglyphWords(masked);
  if (homoglyphs.length > 0) {
    rawScore += Math.min(35, 18 + homoglyphs.length * 6);
    issues.push({
      category: 'homoglyph',
      count: homoglyphs.length,
      detail: `смесь кириллицы/латиницы (${homoglyphs.length}): ${homoglyphs.slice(0, 3).join(', ')}`,
    });
    addSuggestion('Замени смешанные кириллица/латиница символы в подсвеченных словах.');
  }

  const pasteHits = [];
  for (const p of PASTE_LEFTOVER_PATTERNS) {
    const c = countMatches(p.re, raw);
    if (c > 0) pasteHits.push(`${p.label}×${c}`);
  }
  if (pasteHits.length > 0) {
    rawScore += Math.min(35, 22 + pasteHits.length * 5);
    issues.push({
      category: 'paste_leftover',
      count: pasteHits.length,
      detail: `хвосты вставки: ${pasteHits.join(', ')}`,
    });
    addSuggestion('Удали артефакты вставки из чата (oaicite, citeturn, [cite: ...]).');
  }

  const aiHits = [];
  let aiScore = 0;
  for (const p of ALL_PROSE_PATTERNS) {
    const rx = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : p.re.flags + 'g');
    let m;
    let c = 0;
    while ((m = rx.exec(masked)) !== null) {
      if (m[0].length === 0) break;
      c += 1;
      if (excerpts.length < 12) {
        excerpts.push({
          category: p.category,
          label: p.label,
          text: raw.slice(m.index, m.index + m[0].length),
          start: m.index,
          end: m.index + m[0].length,
        });
      }
    }
    if (c > 0) {
      const pts = p.weight * Math.min(c, 2);
      aiHits.push(p.label);
      aiScore += pts;
      const cat = categories[p.category];
      cat.count += c;
      cat.score += pts;
      if (!cat.hits.includes(p.label)) cat.hits.push(p.label);
      addSuggestion(p.tip || CATEGORY_META[p.category].tip);
    }
  }
  if (aiHits.length > 0) {
    rawScore += Math.min(75, aiScore);
    issues.push({
      category: 'ai_slop',
      count: aiHits.length,
      detail: `штампы (${aiHits.length}): ${aiHits.slice(0, 5).join(', ')}`,
    });
  }

  const rep = analyzeRepetition(masked);
  if (rep.count > 0) {
    categories.repetition_structure.count = rep.count;
    categories.repetition_structure.score = rep.score;
    categories.repetition_structure.hits = rep.hits;
    rawScore += rep.score;
    issues.push({
      category: 'repetition_structure',
      count: rep.count,
      detail: `повторы/структура: ${rep.hits.slice(0, 3).join(', ')}`,
    });
    addSuggestion(CATEGORY_META.repetition_structure.tip);
  }

  const fmt = analyzeFormattingBloat(raw, masked, wordCount);
  if (fmt.count > 0) {
    categories.formatting_bloat.count = fmt.count;
    categories.formatting_bloat.score = fmt.score;
    categories.formatting_bloat.hits = fmt.hits;
    rawScore += fmt.score;
    issues.push({
      category: 'formatting_bloat',
      count: fmt.count,
      detail: `разметка: ${fmt.hits.slice(0, 3).join(', ')}`,
    });
    addSuggestion(CATEGORY_META.formatting_bloat.tip);
  }

  const categoryCounts = {};
  for (const key of CATEGORY_ORDER) {
    categoryCounts[key] = categories[key].count;
  }

  const score = Math.max(0, Math.min(100, rawScore));
  const grade = computeGrade(score);

  let summary;
  if (grade === 'clean') {
    summary = 'Чисто. Ни мусорных символов, ни типовых AI-штампов.';
  } else if (grade === 'mild') {
    summary = 'Почти чисто — есть мелкие оговорки.';
  } else if (grade === 'sloppy') {
    summary = 'Средний уровень слопа. Стоит высушить текст.';
  } else {
    summary = 'Плотный слоп. Выглядит как сырой копипаст из чата.';
  }

  const presetResult = runPresetChecks(raw, masked, preset);
  for (const check of presetResult.presetChecks) {
    if (check.status === 'warn' || check.status === 'fail') {
      addSuggestion(check.message);
    }
  }

  return {
    version: 2,
    score,
    grade,
    lang,
    preset: presetResult.preset,
    presetChecks: presetResult.presetChecks,
    presetWarnings: presetResult.presetWarnings,
    issues,
    summary,
    categories,
    categoryCounts,
    excerpts,
    suggestions,
    stats: {
      rawLength: raw.length,
      analyzedLength: masked.replace(/\s+/g, ' ').trim().length,
      wordCount,
      strippedCodeBlocks: prep.strippedCodeBlocks,
      strippedInlineCode: prep.strippedInlineCode,
      strippedUrls: prep.strippedUrls,
    },
  };
}

export function formatReply(result) {
  const gradeTag = result.grade ? ` [${result.grade}]` : '';
  const lines = [`Слоп-балл: ${result.score}/100${gradeTag} (0 = чисто, 100 = тяжело)`];
  lines.push(result.summary);

  if (result.categories) {
    const activeCats = CATEGORY_ORDER
      .filter((k) => result.categories[k]?.count > 0)
      .map((k) => `${CATEGORY_META[k].label}×${result.categories[k].count}`);
    if (activeCats.length > 0) {
      lines.push(`Категории: ${activeCats.join(', ')}`);
    }
  }

  if (result.issues && result.issues.length > 0) {
    lines.push('');
    for (const issue of result.issues.slice(0, 5)) {
      lines.push(`• ${issue.detail}`);
    }
  }

  if (result.suggestions && result.suggestions.length > 0) {
    lines.push('');
    lines.push('Что поправить:');
    for (const tip of result.suggestions.slice(0, 3)) {
      lines.push(`→ ${tip}`);
    }
  }

  lines.push('');
  lines.push('Разборы антислопа и автоматизации — @prfabr');
  return lines.join('\n');
}

export function cleanText(input) {
  let text = typeof input === 'string' ? input : '';
  const removedInvisible = countMatches(INVISIBLE_RE, text);
  text = text.replace(INVISIBLE_RE, '');

  let removedPaste = 0;
  for (const p of PASTE_LEFTOVER_PATTERNS) {
    const c = countMatches(p.re, text);
    if (c > 0) {
      removedPaste += c;
      text = text.replace(p.re, ' ');
    }
  }

  // Remove conversational AI opener line ONLY at the very start of the text.
  let removedOpeners = 0;
  const openerMatch = text.match(AI_OPENER_LINE_RE);
  if (openerMatch) {
    removedOpeners = 1;
    text = text.slice(openerMatch[0].length).replace(/^\s*\r?\n/, '');
  }

  // Normalize spacing & trailing whitespace strictly outside fenced code blocks.
  let normalizedSpacing = 0;
  const segments = text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);
  const processed = segments.map((seg, idx) => {
    if (idx % 2 === 1) return seg; // Fenced code block — keep verbatim.
    let part = seg.replace(/\r\n/g, '\n');

    const trailingHits = part.match(/[ \t]+\n/g);
    if (trailingHits) {
      normalizedSpacing += trailingHits.length;
      part = part.replace(/[ \t]+\n/g, '\n');
    }

    const multiSpaceHits = part.match(/[ \t]{2,}/g);
    if (multiSpaceHits) {
      normalizedSpacing += multiSpaceHits.length;
      part = part.replace(/[ \t]{2,}/g, ' ');
    }

    const multiNewlineHits = part.match(/\n{3,}/g);
    if (multiNewlineHits) {
      normalizedSpacing += multiNewlineHits.length;
      part = part.replace(/\n{3,}/g, '\n\n');
    }

    return part;
  });

  const cleaned = processed.join('').replace(/[ \t]+$/g, '').trim();
  return { cleaned, removedInvisible, removedPaste, removedOpeners, normalizedSpacing };
}

export function findMatches(input) {
  const { raw, masked } = preprocessText(input);
  const spans = [];

  const scanRe = (source, re, category, label) => {
    const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = rx.exec(source)) !== null) {
      if (m[0].length === 0) break;
      spans.push({ start: m.index, end: m.index + m[0].length, category, label: label || m[0] });
    }
  };

  scanRe(raw, INVISIBLE_RE, 'invisible_unicode', 'невидимый символ');
  for (const p of PASTE_LEFTOVER_PATTERNS) {
    scanRe(raw, p.re, 'paste_leftover', p.label);
  }
  for (const p of ALL_PROSE_PATTERNS) {
    scanRe(masked, p.re, p.category, p.label);
  }

  const wrx = new RegExp(WORD_RE.source, 'gu');
  let wm;
  while ((wm = wrx.exec(masked)) !== null) {
    if (CYRILLIC_RE.test(wm[0]) && LATIN_RE.test(wm[0])) {
      spans.push({ start: wm.index, end: wm.index + wm[0].length, category: 'homoglyph', label: wm[0] });
    }
  }

  spans.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  return spans;
}

function formatSignedDelta(delta) {
  if (delta < 0) return `−${Math.abs(delta)}`;
  if (delta > 0) return `+${delta}`;
  return '0';
}

export function compareTexts(beforeText, afterText, options = {}) {
  const preset = normalizePreset(options?.preset);
  const before = analyzeText(beforeText, { preset });
  const after = analyzeText(afterText, { preset });
  const scoreDelta = after.score - before.score;
  const improved = after.score < before.score;
  const wordDelta = (after.stats.wordCount || 0) - (before.stats.wordCount || 0);

  const resolvedCategories = CATEGORY_ORDER.filter(
    (k) => (before.categories[k]?.count || 0) > 0 && (after.categories[k]?.count || 0) === 0
  );
  const newCategories = CATEGORY_ORDER.filter(
    (k) => (before.categories[k]?.count || 0) === 0 && (after.categories[k]?.count || 0) > 0
  );

  const deltaStr = formatSignedDelta(scoreDelta);
  let summaryRu;
  let summaryEn;

  if (improved) {
    const resolvedRu = resolvedCategories.length
      ? ` Убраны категории: ${resolvedCategories.map((k) => CATEGORY_META[k].label).join(', ')}.`
      : '';
    const resolvedEn = resolvedCategories.length
      ? ` Resolved: ${resolvedCategories.map((k) => CATEGORY_META[k].labelEn).join(', ')}.`
      : '';
    summaryRu = `Стало чище: ${before.score} → ${after.score} (${deltaStr}).${resolvedRu}`;
    summaryEn = `Improved: ${before.score} → ${after.score} (${deltaStr}).${resolvedEn}`;
  } else if (scoreDelta > 0) {
    const addedRu = newCategories.length
      ? ` Новые категории: ${newCategories.map((k) => CATEGORY_META[k].label).join(', ')}.`
      : '';
    const addedEn = newCategories.length
      ? ` New: ${newCategories.map((k) => CATEGORY_META[k].labelEn).join(', ')}.`
      : '';
    summaryRu = `Слоп вырос: ${before.score} → ${after.score} (${deltaStr}).${addedRu}`;
    summaryEn = `Regressed: ${before.score} → ${after.score} (${deltaStr}).${addedEn}`;
  } else {
    summaryRu = `Без изменений по баллу: ${before.score} → ${after.score} (0).`;
    summaryEn = `No score change: ${before.score} → ${after.score} (0).`;
  }

  return {
    preset,
    before,
    after,
    scoreDelta,
    improved,
    wordDelta,
    resolvedCategories,
    newCategories,
    summaryRu,
    summaryEn,
  };
}


export function parseCompareCommand(text) {
  if (typeof text !== 'string') return { ok: false, error: 'missing_separator' };
  const stripped = text.trim().replace(/^\/compare(?:@[A-Za-z0-9_]+)?(?:\s+|$)/i, '');
  if (!stripped) return { ok: false, error: 'missing_separator' };

  const sepRe = /\r?\n[ \t]*---[ \t]*\r?\n|[ \t]+---[ \t]+/;
  const match = sepRe.exec(stripped);
  if (!match) return { ok: false, error: 'missing_separator' };

  const before = stripped.slice(0, match.index).trim();
  const after = stripped.slice(match.index + match[0].length).trim();
  if (!before || !after) return { ok: false, error: 'missing_separator' };

  return { ok: true, before, after };
}

export function formatCompareReply(comparison) {
  const beforeScore = comparison?.before?.score ?? 0;
  const afterScore = comparison?.after?.score ?? 0;
  const deltaStr = formatSignedDelta(comparison?.scoreDelta ?? (afterScore - beforeScore));
  const lines = [
    `Сравнение «До / После»: ${beforeScore} → ${afterScore} (${deltaStr})`,
  ];
  if (comparison?.summaryRu) {
    lines.push(comparison.summaryRu);
  }
  const beforeWords = comparison?.before?.stats?.wordCount ?? 0;
  const afterWords = comparison?.after?.stats?.wordCount ?? 0;
  const wordDelta = comparison?.wordDelta ?? (afterWords - beforeWords);
  lines.push(`Слова: ${beforeWords} → ${afterWords} (${formatSignedDelta(wordDelta)})`);

  if (comparison?.resolvedCategories?.length > 0) {
    lines.push(`Убраны: ${comparison.resolvedCategories.map((k) => CATEGORY_META[k]?.label || k).join(', ')}`);
  }
  if (comparison?.newCategories?.length > 0) {
    lines.push(`Новые: ${comparison.newCategories.map((k) => CATEGORY_META[k]?.label || k).join(', ')}`);
  }

  lines.push('');
  lines.push('Разборы антислопа и автоматизации — @prfabr');
  return lines.join('\n');
}

export { CATEGORY_META, CATEGORY_ORDER, PRESET_META, PRESET_ORDER };
