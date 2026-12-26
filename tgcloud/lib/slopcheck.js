// Deterministic pure-JS RU/EN slop analyzer. Zero dependencies, zero FS, zero raw-text storage.

const INVISIBLE_RE = /[\u200B-\u200D\u2060-\u206F\uFEFF\u00AD\u2800\u3164]/g;
const URL_RE = /https?:\/\/\S+|www\.\S+/gi;
const WORD_RE = /[\p{L}\p{M}]+/gu;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const LATIN_RE = /[A-Za-z]/;

const PASTE_LEFTOVER_PATTERNS = [
  { id: 'paste_oaicite', label: 'oaicite', re: /\[?\boaicite(?::\d+)?\]?/gi },
  { id: 'paste_citeturn', label: 'citeturn', re: /\bciteturn\d+[a-z0-9]*/gi },
  { id: 'paste_antml_cite', label: '<antml:cite>', re: /<\/?antml:cite\b[^>]*>/gi },
  { id: 'paste_cite_bracket', label: '[cite: ...]', re: /\[cite:\s*[^\]]+\]/gi },
];

// Use Unicode letter lookarounds instead of \b so Cyrillic word boundaries work reliably.
const RU_SLOP_PATTERNS = [
  { id: 'ru_vazhno', label: 'важно отметить', re: /(?<![\p{L}\p{M}])важно\s+отметить(?![\p{L}\p{M}])/giu, weight: 10 },
  { id: 'ru_stoit', label: 'стоит подчеркнуть', re: /(?<![\p{L}\p{M}])стоит\s+подчеркнуть(?![\p{L}\p{M}])/giu, weight: 10 },
  { id: 'ru_sovr_mir', label: 'в современном мире', re: /(?<![\p{L}\p{M}])в\s+современном\s+мире(?![\p{L}\p{M}])/giu, weight: 12 },
  { id: 'ru_segodnya', label: 'на сегодняшний день', re: /(?<![\p{L}\p{M}])на\s+сегодняшний\s+день(?![\p{L}\p{M}])/giu, weight: 8 },
  { id: 'ru_bezuslovno', label: 'безусловно', re: /(?<![\p{L}\p{M}])безусловно(?![\p{L}\p{M}])/giu, weight: 7 },
  { id: 'ru_davayte', label: 'давайте разберёмся', re: /(?<![\p{L}\p{M}])давайте\s+разбер[её]мся(?![\p{L}\p{M}])/giu, weight: 10 },
  { id: 'ru_itog', label: 'подводя итог', re: /(?<![\p{L}\p{M}])подводя\s+итог(?![\p{L}\p{M}])/giu, weight: 9 },
  { id: 'ru_ne_x_a_y', label: 'не X, а Y', re: /(?<![\p{L}\p{M}])не\s+(?:просто\s+[\p{L}\p{M}]{2,}(?:\s+[\p{L}\p{M}]{2,}){0,2}|[\p{L}\p{M}]{2,}),\s*а\s+[\p{L}\p{M}]{2,}(?![\p{L}\p{M}])/giu, weight: 9 },
  { id: 'ru_klyuch', label: 'ключевой аспект', re: /(?<![\p{L}\p{M}])ключев(?:ой|ая|ое|ые|ых|ым|ыми|ому|ую|ого)\s+(?:аспект(?:ы|а|ом|у|е|ов|ам|ами|ах)?|фактор(?:ы|а|ом|у|е|ов|ам|ами|ах)?|рол(?:ь|и|ью|ей|ям|ями|ях)|преимуществ(?:о|а|ом|у|е|ам|ами|ах)?)(?![\p{L}\p{M}])/giu, weight: 8 },
  { id: 'ru_pozvolyaet', label: 'позволяет', re: /(?<![\p{L}\p{M}])позволя(?:ет|ют)(?![\p{L}\p{M}])/giu, weight: 5 },
  { id: 'ru_sleduet', label: 'следует отметить', re: /(?<![\p{L}\p{M}])следует\s+отметить(?![\p{L}\p{M}])/giu, weight: 10 },
  { id: 'ru_v_zakl', label: 'в заключение', re: /(?<![\p{L}\p{M}])в\s+заключени[еи](?![\p{L}\p{M}])/giu, weight: 9 },
  { id: 'ru_neotem', label: 'неотъемлемая часть', re: /(?<![\p{L}\p{M}])неотъемлем(?:ая|ой|ую|ое|ый|ые)\s+част(?:ь|ью|и)(?![\p{L}\p{M}])/giu, weight: 10 },
  { id: 'ru_gorizont', label: 'открывает новые горизонты', re: /(?<![\p{L}\p{M}])открыва(?:ет|ют)\s+нов(?:ые|ых)\s+горизонт(?:ы|ов)(?![\p{L}\p{M}])/giu, weight: 12 },
  { id: 'ru_innov', label: 'инновационный подход', re: /(?<![\p{L}\p{M}])инновационн(?:ый|ого|ому|ом|ая|ую|ое|ые)\s+(?:подход|решени[ея]|продукт)(?![\p{L}\p{M}])/giu, weight: 9 },
  { id: 'ru_kompleks', label: 'комплексное решение', re: /(?<![\p{L}\p{M}])комплексн(?:ое|ого|ому|ом|ые)\s+решени[ея](?![\p{L}\p{M}])/giu, weight: 8 },
  { id: 'ru_takim_obr', label: 'таким образом', re: /(?<![\p{L}\p{M}])таким\s+образом(?![\p{L}\p{M}])/giu, weight: 6 },
  { id: 'ru_igraet_rol', label: 'играет важную роль', re: /(?<![\p{L}\p{M}])игра(?:ет|ют)\s+(?:важн|ключев|значительн|решающ)(?:ую|ой)\s+роль(?![\p{L}\p{M}])/giu, weight: 10 },
  { id: 'ru_dynam', label: 'динамично развивающийся', re: /(?<![\p{L}\p{M}])динамично\s+развивающ(?:ийся|егося|емуся|аяся|ееся|иеся)(?![\p{L}\p{M}])/giu, weight: 11 },
  { id: 'ru_epoha', label: 'в эпоху цифровизации', re: /(?<![\p{L}\p{M}])в\s+эпоху\s+цифровизаци[ию](?![\p{L}\p{M}])/giu, weight: 12 },
  { id: 'ru_unikal', label: 'уникальная возможность', re: /(?<![\p{L}\p{M}])уникальн(?:ая|ую|ой|ое|ые)\s+возможност(?:ь|и|ей)(?![\p{L}\p{M}])/giu, weight: 9 },
  { id: 'ru_max_eff', label: 'максимально эффективно', re: /(?<![\p{L}\p{M}])максимально\s+эффективн(?:о|ый|ая|ое|ые)(?![\p{L}\p{M}])/giu, weight: 8 },
];

const EN_SLOP_PATTERNS = [
  { id: 'en_delve', label: 'delve', re: /\bdelv(?:e|es|ed|ing)\b/gi, weight: 12 },
  { id: 'en_tapestry', label: 'tapestry', re: /\btapestry\b/gi, weight: 12 },
  { id: 'en_leverage', label: 'leverage', re: /\bleverag(?:e|es|ed|ing)\b/gi, weight: 8 },
  { id: 'en_robust', label: 'robust', re: /\brobust\b/gi, weight: 6 },
  { id: 'en_seamless', label: 'seamless', re: /\bseamless(?:ly)?\b/gi, weight: 8 },
  { id: 'en_worth_noting', label: "it's worth noting", re: /\bit(?:\s+is|(?:'|’)?s)\s+worth\s+noting\b/gi, weight: 10 },
  { id: 'en_dive_in', label: "let's dive in", re: /\blet(?:'|’)?s\s+dive\s+in\b/gi, weight: 10 },
  { id: 'en_game_changer', label: 'game-changer', re: /\bgame[- ]changer\b/gi, weight: 10 },
  { id: 'en_unlock', label: 'unlock potential', re: /\bunlock(?:s|ed|ing)?\s+(?:the\s+)?(?:full\s+)?potential\b/gi, weight: 10 },
  { id: 'en_in_conclusion', label: 'in conclusion', re: /\bin\s+conclusion\b/gi, weight: 9 },
  { id: 'en_testament', label: 'testament to', re: /\btestament\s+to\b/gi, weight: 10 },
  { id: 'en_embark', label: 'embark on a journey', re: /\bembark(?:s|ed|ing)?\s+on\s+a\s+journey\b/gi, weight: 12 },
  { id: 'en_crucial_role', label: 'crucial role', re: /\bcrucial\s+role\b/gi, weight: 8 },
  { id: 'en_ever_evolving', label: 'ever-evolving', re: /\bever[- ]evolving\b/gi, weight: 10 },
  { id: 'en_cutting_edge', label: 'cutting-edge', re: /\bcutting[- ]edge\b/gi, weight: 8 },
  { id: 'en_paradigm_shift', label: 'paradigm shift', re: /\bparadigm\s+shift\b/gi, weight: 10 },
  { id: 'en_foster', label: 'foster innovation', re: /\bfoster(?:s|ed|ing)?\s+innovation\b/gi, weight: 10 },
  { id: 'en_navigate', label: 'navigate complexities', re: /\bnavigat(?:e|es|ed|ing)\s+the\s+complexit(?:y|ies)\b/gi, weight: 11 },
  { id: 'en_at_its_core', label: 'at its core', re: /\bat\s+its\s+core\b/gi, weight: 8 },
  { id: 'en_holistic', label: 'holistic approach', re: /\bholistic\s+approach\b/gi, weight: 9 },
  { id: 'en_unleash', label: 'unleash', re: /\bunleash(?:es|ed|ing)?\b/gi, weight: 8 },
  { id: 'en_elevate', label: 'elevate', re: /\belevat(?:e|es|ed|ing)\b/gi, weight: 7 },
];

function detectLang(text) {
  const cyr = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const lat = (text.match(/[A-Za-z]/g) || []).length;
  if (cyr > 0 && lat > 0) {
    return cyr >= lat ? 'ru' : 'en';
  }
  if (cyr > 0) return 'ru';
  if (lat > 0) return 'en';
  return 'unknown';
}

function countMatches(re, text) {
  re.lastIndex = 0;
  const m = text.match(re);
  return m ? m.length : 0;
}

function findHomoglyphWords(text) {
  const withoutUrls = text.replace(URL_RE, ' ');
  const words = withoutUrls.match(WORD_RE) || [];
  const hits = [];
  for (const w of words) {
    if (CYRILLIC_RE.test(w) && LATIN_RE.test(w)) {
      hits.push(w);
    }
  }
  return hits;
}

/**
 * Analyze RU/EN text for paste artifacts, spoofing, and AI-isms.
 * Score scale: 0 = clean, 100 = heavy slop.
 */
export function analyzeText(input) {
  const text = typeof input === 'string' ? input : '';
  const lang = detectLang(text);
  const issues = [];
  let rawScore = 0;

  // 1. Invisible Unicode & spoofed spaces
  const invisibleCount = countMatches(INVISIBLE_RE, text);
  if (invisibleCount > 0) {
    rawScore += Math.min(35, 15 + invisibleCount * 5);
    issues.push({
      category: 'invisible_unicode',
      count: invisibleCount,
      detail: `невидимые символы (${invisibleCount})`,
    });
  }

  // 2. Mixed-script Latin/Cyrillic homoglyphs inside words (excluding URLs)
  const homoglyphs = findHomoglyphWords(text);
  if (homoglyphs.length > 0) {
    rawScore += Math.min(35, 18 + homoglyphs.length * 6);
    issues.push({
      category: 'homoglyph',
      count: homoglyphs.length,
      detail: `смесь кириллицы/латиницы (${homoglyphs.length}): ${homoglyphs.slice(0, 3).join(', ')}`,
    });
  }

  // 3. Chat paste leftovers
  const pasteHits = [];
  for (const p of PASTE_LEFTOVER_PATTERNS) {
    const c = countMatches(p.re, text);
    if (c > 0) pasteHits.push(`${p.label}×${c}`);
  }
  if (pasteHits.length > 0) {
    rawScore += Math.min(35, 22 + pasteHits.length * 5);
    issues.push({
      category: 'paste_leftover',
      count: pasteHits.length,
      detail: `хвосты вставки: ${pasteHits.join(', ')}`,
    });
  }

  // 4. RU & EN AI-ism / filler patterns
  const aiHits = [];
  let aiScore = 0;
  for (const p of [...RU_SLOP_PATTERNS, ...EN_SLOP_PATTERNS]) {
    const c = countMatches(p.re, text);
    if (c > 0) {
      aiHits.push(p.label);
      aiScore += p.weight * Math.min(c, 2);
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

  const score = Math.max(0, Math.min(100, rawScore));
  let summary;
  if (score === 0) {
    summary = 'Чисто. Ни мусорных символов, ни типовых AI-штампов.';
  } else if (score < 25) {
    summary = 'Почти чисто — есть мелкие оговорки.';
  } else if (score < 55) {
    summary = 'Средний уровень слопа. Стоит высушить текст.';
  } else {
    summary = 'Плотный слоп. Выглядит как сырой копипаст из чата.';
  }

  return { score, lang, issues, summary };
}

export function formatReply(result) {
  const lines = [`Слоп-балл: ${result.score}/100 (0 = чисто, 100 = тяжело)`];
  lines.push(result.summary);
  if (result.issues.length > 0) {
    lines.push('');
    for (const issue of result.issues.slice(0, 5)) {
      lines.push(`• ${issue.detail}`);
    }
  }
  lines.push('');
  lines.push('Разборы антислопа и автоматизации — @prfabr');
  return lines.join('\n');
}

/**
 * Strip invisible Unicode and chat paste leftovers, returning cleaned text and counts.
 */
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
  const cleaned = text.replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n').trim();
  return { cleaned, removedInvisible, removedPaste };
}

/**
 * Find exact character spans of invisible chars, homoglyphs, paste leftovers, and AI-slop phrases.
 */
export function findMatches(input) {
  const text = typeof input === 'string' ? input : '';
  const spans = [];

  const scanRe = (re, category, label) => {
    const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = rx.exec(text)) !== null) {
      if (m[0].length === 0) break;
      spans.push({ start: m.index, end: m.index + m[0].length, category, label: label || m[0] });
    }
  };

  scanRe(INVISIBLE_RE, 'invisible_unicode', 'невидимый символ');
  for (const p of PASTE_LEFTOVER_PATTERNS) {
    scanRe(p.re, 'paste_leftover', p.label);
  }
  for (const p of [...RU_SLOP_PATTERNS, ...EN_SLOP_PATTERNS]) {
    scanRe(p.re, 'ai_slop', p.label);
  }

  // Mixed-script homoglyphs (outside URLs)
  const urlRanges = [];
  const urx = new RegExp(URL_RE.source, 'gi');
  let um;
  while ((um = urx.exec(text)) !== null) {
    urlRanges.push([um.index, um.index + um[0].length]);
  }
  const wrx = new RegExp(WORD_RE.source, 'gu');
  let wm;
  while ((wm = wrx.exec(text)) !== null) {
    const s = wm.index;
    const e = s + wm[0].length;
    if (urlRanges.some(([us, ue]) => s >= us && e <= ue)) continue;
    if (CYRILLIC_RE.test(wm[0]) && LATIN_RE.test(wm[0])) {
      spans.push({ start: s, end: e, category: 'homoglyph', label: wm[0] });
    }
  }

  spans.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  return spans;
}
