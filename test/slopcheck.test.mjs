import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  analyzeText,
  cleanText,
  compareTexts,
  findMatches,
  formatReply,
  formatCompareReply,
  parseCompareCommand,
  preprocessText,
  CATEGORY_ORDER,
  PRESET_ORDER,
  VERSION,
} from '../tgcloud/lib/slopcheck.js';

test('clean RU text scores 0 and grade clean', () => {
  const r = analyzeText('Починили утечку памяти в воркере и убрали лишний ретрай. Тесты зелёные.');
  assert.equal(r.version, 2);
  assert.equal(r.score, 0);
  assert.equal(r.grade, 'clean');
  assert.equal(r.issues.length, 0);
  assert.equal(r.excerpts.length, 0);
  assert.equal(r.suggestions.length, 0);
});

test('clean EN technical text scores 0', () => {
  const r = analyzeText('Fixed the memory leak in the worker queue and dropped one retry loop. All 42 tests pass.');
  assert.equal(r.score, 0);
  assert.equal(r.grade, 'clean');
  assert.equal(r.lang, 'en');
});

test('fenced code blocks are stripped and do not trigger false positives', () => {
  const md = [
    'Here is the helper we shipped yesterday:',
    '```js',
    '// delve into a robust game-changer tapestry',
    'const msg = "let\'s dive in and leverage this seamless API";',
    '```',
    'Deploy ran in 14 seconds.',
  ].join('\n');
  const r = analyzeText(md);
  assert.equal(r.score, 0);
  assert.equal(r.stats.strippedCodeBlocks, 1);
  assert.equal(r.excerpts.length, 0);
});

test('inline code is ignored while surrounding prose is still analyzed', () => {
  const md = 'We renamed `delve_robust_fn` yesterday, and it is worth noting the latency dropped.';
  const r = analyzeText(md);
  assert.equal(r.stats.strippedInlineCode, 1);
  assert.equal(r.categoryCounts.ai_cliche, 0);
  assert.equal(r.categoryCounts.bureaucracy, 0);
  assert.equal(r.categoryCounts.filler_intro, 1);
});

test('raw URLs do not trigger slop or homoglyph false positives', () => {
  const txt = 'Docs: https://example.com/delve/leverage/robust?x=Прoверка and www.test.dev/seamless';
  const r = analyzeText(txt);
  assert.equal(r.score, 0);
  assert.ok(r.stats.strippedUrls >= 2);
});

test('markdown links mask URL target but still analyze anchor text', () => {
  const txt = 'Read our [game-changer guide](https://example.com/delve-into-tapestry) today.';
  const r = analyzeText(txt);
  assert.equal(r.categoryCounts.hype_buzzword, 1);
  assert.equal(r.categoryCounts.ai_cliche, 0);
  assert.ok(r.stats.strippedUrls >= 1);
});

test('HTML code/pre blocks are masked while HTML prose tags are stripped', () => {
  const html = '<p>Fixed bug.</p><pre><code>let\'s dive in; delve(); robust();</code></pre><b>Important:</b> tests pass.';
  const r = analyzeText(html);
  assert.equal(r.score, 0);
  assert.ok(r.stats.strippedCodeBlocks >= 1);
});

test('preprocessText preserves exact string length so offsets stay aligned', () => {
  const raw = 'Intro ```js\nconst x = "delve";\n``` end delve here.';
  const prep = preprocessText(raw);
  assert.equal(prep.masked.length, raw.length);
  const spans = findMatches(raw);
  assert.equal(spans.length, 1);
  assert.equal(raw.slice(spans[0].start, spans[0].end), 'delve');
});

test('heavy RU slop scores >= 40 and populates categories', () => {
  const r = analyzeText('В современном мире важно отметить, что инновационный подход и комплексное решение играют важную роль. Таким образом, в заключение стоит подчеркнуть неотъемлемую часть успеха.');
  assert.ok(r.score >= 40, `expected >= 40, got ${r.score}`);
  assert.ok(r.issues.some((i) => i.category === 'ai_slop'));
  assert.ok(r.categoryCounts.ai_cliche > 0);
  assert.ok(r.categoryCounts.bureaucracy > 0);
  assert.ok(r.categoryCounts.filler_intro > 0);
  assert.ok(r.categoryCounts.hype_buzzword > 0);
  assert.ok(r.excerpts.length >= 4);
  assert.ok(r.suggestions.length >= 2);
});

test('heavy EN slop scores >= 50 and populates all 4 phrase categories', () => {
  const r = analyzeText('In this ever-evolving landscape, it is worth noting that we must delve into a holistic approach. This game-changer will unlock the full potential and leverage our cutting-edge paradigm shift.');
  assert.ok(r.score >= 50, `expected >= 50, got ${r.score}`);
  assert.ok(r.issues.some((i) => i.category === 'ai_slop'));
  assert.ok(r.categoryCounts.ai_cliche > 0);
  assert.ok(r.categoryCounts.bureaucracy > 0);
  assert.ok(r.categoryCounts.filler_intro > 0);
  assert.ok(r.categoryCounts.hype_buzzword > 0);
});

test('repetition_structure detects repeated sentence openers', () => {
  const txt = [
    'Система обрабатывает входящие события быстро и надёжно.',
    'Система проверяет формат сообщений перед записью в базу.',
    'Система отправляет отчёт в канал каждый вечер в восемь.',
  ].join('\n');
  const r = analyzeText(txt);
  assert.ok(r.categoryCounts.repetition_structure > 0);
  assert.ok(r.score > 0);
});

test('repetition_structure detects consecutive duplicate words', () => {
  const r = analyzeText('This service is very very fast in production.');
  assert.ok(r.categoryCounts.repetition_structure > 0);
});

test('formatting_bloat detects bold spam and exclamation bloat', () => {
  const txt = '**Шаг один** сделан! **Шаг два** готов! **Шаг три** проверен! **Шаг четыре** залит! **Шаг пять** работает!';
  const r = analyzeText(txt);
  assert.ok(r.categoryCounts.formatting_bloat > 0);
  assert.ok(r.issues.some((i) => i.category === 'formatting_bloat'));
});

test('formatting_bloat detects heavy emoji spam', () => {
  const txt = 'Запуск проекта 🚀🔥✨🎉💡🏆✅ скоро будет готов!';
  const r = analyzeText(txt);
  assert.ok(r.categoryCounts.formatting_bloat > 0);
});

test('detects invisible unicode', () => {
  const r = analyzeText('Hello\u200Bworld\uFEFF!');
  assert.ok(r.issues.some((i) => i.category === 'invisible_unicode'));
  assert.ok(r.suggestions.length > 0);
});

test('detects mixed-script homoglyphs', () => {
  const r = analyzeText('Прoверка с латинской o и аpple');
  assert.ok(r.issues.some((i) => i.category === 'homoglyph'));
});

test('detects chat paste leftovers', () => {
  const r = analyzeText('Claim here [oaicite:1] and citeturn0search2 and [cite: 3]');
  assert.ok(r.issues.some((i) => i.category === 'paste_leftover'));
});

test('cleanText removes invisible chars and paste leftovers', () => {
  const res = cleanText('Hi\u200B there [oaicite:2] citeturn0search1');
  assert.equal(res.cleaned, 'Hi there');
  assert.equal(res.removedInvisible, 1);
  assert.equal(res.removedPaste, 2);
});

test('findMatches returns sorted spans for highlighting', () => {
  const spans = findMatches('In this ever-evolving world\u200B [oaicite:1]');
  assert.ok(spans.length >= 3);
  for (let i = 1; i < spans.length; i++) {
    assert.ok(spans[i].start >= spans[i - 1].start);
  }
});

test('grade thresholds map score ranges to clean/mild/sloppy/toxic', () => {
  assert.equal(analyzeText('Обычная строка без штампов.').grade, 'clean');
  assert.equal(analyzeText('Это позволяет сократить время.').grade, 'mild');
  assert.equal(analyzeText('Важно отметить, что таким образом мы получаем ключевой аспект и комплексное решение.').grade, 'sloppy');
  assert.equal(analyzeText('В современном мире важно отметить, что инновационный подход открывает новые горизонты и играет важную роль. В заключение стоит подчеркнуть неотъемлемую часть успеха.').grade, 'toxic');
});

test('all 6 required categories are always present in result', () => {
  const r = analyzeText('Plain text.');
  for (const key of CATEGORY_ORDER) {
    assert.ok(key in r.categories, `missing category ${key}`);
    assert.ok(key in r.categoryCounts, `missing categoryCounts ${key}`);
  }
});

test('edge cases: empty, whitespace, null, undefined', () => {
  for (const val of ['', '   \n\t  ', null, undefined]) {
    const r = analyzeText(val);
    assert.equal(r.score, 0);
    assert.equal(r.grade, 'clean');
    assert.equal(r.lang, 'unknown');
  }
});

test('edge case: emoji-only text does not crash and returns unknown lang', () => {
  const r = analyzeText('👍🔥');
  assert.equal(r.score, 0);
  assert.equal(r.lang, 'unknown');
});

test('edge case: very long text (12k chars) is analyzed safely and capped at 100', () => {
  const chunk = 'В современном мире важно отметить, что инновационный подход и комплексное решение играют важную роль, открывают новые горизонты и в заключение стоит подчеркнуть неотъемлемую часть успеха. [oaicite:1] \u200BПрoверка. ';
  const longText = chunk.repeat(180);
  const r = analyzeText(longText);
  assert.ok(longText.length > 10000);
  assert.equal(r.score, 100);
  assert.equal(r.grade, 'toxic');
  assert.ok(r.excerpts.length <= 12);
  assert.ok(r.suggestions.length <= 6);
});

test('formatReply includes score, grade, categories, and suggestions', () => {
  const r = analyzeText('В современном мире важно отметить инновационный подход.');
  const reply = formatReply(r);
  assert.match(reply, /Слоп-балл: \d+\/100 \[(mild|sloppy|toxic)\]/);
  assert.match(reply, /Категории:/);
  assert.match(reply, /Что поправить:/);
  assert.match(reply, /@prfabr/);
});

test('endpoint and handler contracts include v2 fields additively', () => {
  const checkSrc = fs.readFileSync(new URL('../tgcloud/endpoints/check.js', import.meta.url), 'utf8');
  for (const field of ['score', 'grade', 'lang', 'summary', 'issues', 'categories', 'categoryCounts', 'excerpts', 'suggestions', 'matches', 'cleaned', 'removedInvisible', 'removedPaste']) {
    assert.ok(checkSrc.includes(field), `check.js missing field ${field}`);
  }
  const msgSrc = fs.readFileSync(new URL('../tgcloud/handlers/message.js', import.meta.url), 'utf8');
  assert.ok(msgSrc.includes('formatReply'));
  assert.ok(msgSrc.includes('/start'));
  assert.ok(msgSrc.includes('/help'));
  assert.ok(msgSrc.includes('/stats'));
  const inlineSrc = fs.readFileSync(new URL('../tgcloud/handlers/inline_query.js', import.meta.url), 'utf8');
  assert.ok(inlineSrc.includes('answerInlineQuery'));
  assert.ok(inlineSrc.includes('result.grade'));
});

test('compareTexts reports improvement with negative scoreDelta and wordDelta', () => {
  const before = 'В современном мире важно отметить, что инновационный подход и комплексное решение играют важную роль.';
  const after = 'Сократили время ответа API с 420 мс до 95 мс.';
  const cmp = compareTexts(before, after);
  assert.ok(cmp.before.score > 0);
  assert.equal(cmp.after.score, 0);
  assert.ok(cmp.scoreDelta < 0, `expected negative scoreDelta, got ${cmp.scoreDelta}`);
  assert.equal(cmp.scoreDelta, cmp.after.score - cmp.before.score);
  assert.equal(cmp.improved, true);
  assert.equal(cmp.wordDelta, cmp.after.stats.wordCount - cmp.before.stats.wordCount);
  assert.ok(cmp.wordDelta < 0);
});

test('compareTexts reports regression with positive scoreDelta and newCategories', () => {
  const before = 'We migrated the worker queue to Postgres and dropped latency by 40%.';
  const after = 'In today’s fast-paced world, let’s dive in and delve into this game-changer paradigm shift.';
  const cmp = compareTexts(before, after);
  assert.equal(cmp.before.score, 0);
  assert.ok(cmp.after.score > 0);
  assert.ok(cmp.scoreDelta > 0);
  assert.equal(cmp.improved, false);
  assert.ok(cmp.newCategories.includes('ai_cliche'));
  assert.ok(cmp.newCategories.includes('filler_intro'));
  assert.ok(cmp.newCategories.includes('hype_buzzword'));
  assert.equal(cmp.resolvedCategories.length, 0);
});

test('compareTexts reports zero delta for identical texts', () => {
  const txt = 'Важно отметить, что это позволяет ускорить сборку.';
  const cmp = compareTexts(txt, txt);
  assert.equal(cmp.scoreDelta, 0);
  assert.equal(cmp.improved, false);
  assert.equal(cmp.wordDelta, 0);
  assert.deepEqual(cmp.resolvedCategories, []);
  assert.deepEqual(cmp.newCategories, []);
});

test('compareTexts populates resolvedCategories only when count drops to zero', () => {
  const before = 'Важно отметить, что инновационный подход и комплексное решение работают.';
  const after = 'Комплексное решение работает стабильно.';
  const cmp = compareTexts(before, after);
  assert.ok(cmp.resolvedCategories.includes('filler_intro'));
  assert.ok(cmp.resolvedCategories.includes('hype_buzzword'));
  assert.ok(!cmp.resolvedCategories.includes('bureaucracy'));
  assert.equal(cmp.improved, true);
});

test('compareTexts formats RU and EN summaries for all three states', () => {
  const dirty = 'В современном мире важно отметить инновационный подход.';
  const clean = 'Выкатили релиз без ошибок.';

  const imp = compareTexts(dirty, clean);
  assert.match(imp.summaryRu, /Стало чище: \d+ → \d+ \(−\d+\)/);
  assert.match(imp.summaryEn, /Improved: \d+ → \d+ \(−\d+\)/);

  const reg = compareTexts(clean, dirty);
  assert.match(reg.summaryRu, /Слоп вырос: \d+ → \d+ \(\+\d+\)/);
  assert.match(reg.summaryEn, /Regressed: \d+ → \d+ \(\+\d+\)/);

  const same = compareTexts(clean, clean);
  assert.match(same.summaryRu, /Без изменений по баллу: 0 → 0 \(0\)/);
  assert.match(same.summaryEn, /No score change: 0 → 0 \(0\)/);
});

test('compareTexts handles empty and nullish inputs safely', () => {
  const cmpEmpty = compareTexts('', '   ');
  assert.equal(cmpEmpty.before.score, 0);
  assert.equal(cmpEmpty.after.score, 0);
  assert.equal(cmpEmpty.scoreDelta, 0);
  assert.equal(cmpEmpty.improved, false);
  assert.equal(cmpEmpty.wordDelta, 0);

  const cmpNull = compareTexts(null, undefined);
  assert.equal(cmpNull.scoreDelta, 0);
  assert.deepEqual(cmpNull.resolvedCategories, []);
  assert.deepEqual(cmpNull.newCategories, []);
});

test('v2.1 contract: check.js and Mini App support beforeText compare and share badge', () => {
  const checkSrc = fs.readFileSync(new URL('../tgcloud/endpoints/check.js', import.meta.url), 'utf8');
  assert.ok(checkSrc.includes('compareTexts'));
  assert.ok(checkSrc.includes('beforeText'));
  assert.ok(checkSrc.includes('comparison'));

  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(htmlSrc.includes('До / После'));
  assert.ok(htmlSrc.includes('До правки'));
  assert.ok(htmlSrc.includes('После правки'));
  assert.ok(htmlSrc.includes('Скопировать бейдж'));
  assert.ok(htmlSrc.includes('@prfabr_slopcheck_bot'));
});

test('v2.2 VERSION is 2.2.0 and PRESET_ORDER contains all 4 presets', () => {
  assert.equal(VERSION, '2.2.0');
  assert.deepEqual(PRESET_ORDER, ['general', 'telegram', 'habr', 'devto']);
});

test('general preset is default and returns empty presetChecks', () => {
  const r1 = analyzeText('Починили баг в очереди.');
  const r2 = analyzeText('Починили баг в очереди.', { preset: 'general' });
  const r3 = analyzeText('Починили баг в очереди.', { preset: 'unknown_preset' });
  for (const r of [r1, r2, r3]) {
    assert.equal(r.preset, 'general');
    assert.deepEqual(r.presetChecks, []);
    assert.equal(r.presetWarnings, 0);
  }
});

test('telegram preset checks caption ceiling (pass / warn / fail)', () => {
  const shortRes = analyzeText('Короткий пост для Telegram.', { preset: 'telegram' });
  assert.equal(shortRes.presetChecks.find((c) => c.id === 'tg_caption_length')?.status, 'pass');

  const midRes = analyzeText('А'.repeat(1200), { preset: 'telegram' });
  const midCheck = midRes.presetChecks.find((c) => c.id === 'tg_caption_length');
  assert.equal(midCheck?.status, 'warn');
  assert.match(midCheck.message, /1024/);

  const longRes = analyzeText('А'.repeat(4200), { preset: 'telegram' });
  assert.equal(longRes.presetChecks.find((c) => c.id === 'tg_caption_length')?.status, 'fail');
});

test('telegram preset warns on excessive hashtags and emoji flood', () => {
  const tags = 'Пост про релиз #dev #js #node #bot #tg #release';
  const rTags = analyzeText(tags, { preset: 'telegram' });
  assert.equal(rTags.presetChecks.find((c) => c.id === 'tg_hashtags')?.status, 'warn');

  const emojis = 'Релиз готов ' + '🚀'.repeat(13);
  const rEmojis = analyzeText(emojis, { preset: 'telegram' });
  assert.equal(rEmojis.presetChecks.find((c) => c.id === 'tg_emoji_flood')?.status, 'warn');
  assert.ok(rEmojis.presetWarnings >= 1);
});

test('habr preset fails on UTM params and Discord invites', () => {
  const utmText = 'Читайте разбор: https://example.com/post?utm_source=habr&utm_medium=cpc';
  const rUtm = analyzeText(utmText, { preset: 'habr' });
  assert.equal(rUtm.presetChecks.find((c) => c.id === 'habr_utm')?.status, 'fail');
  assert.equal(rUtm.presetChecks.find((c) => c.id === 'habr_discord_invite')?.status, 'pass');

  const discordText = 'Заходите в чат: https://discord.gg/abcdef123 и https://discord.com/invite/xyz';
  const rDiscord = analyzeText(discordText, { preset: 'habr' });
  assert.equal(rDiscord.presetChecks.find((c) => c.id === 'habr_discord_invite')?.status, 'fail');
});

test('habr preset warns on 3+ consecutive ALL-CAPS words', () => {
  const caps = 'Мы сделали САМЫЙ БЫСТРЫЙ СЕРВЕР для всех.';
  const rCaps = analyzeText(caps, { preset: 'habr' });
  assert.equal(rCaps.presetChecks.find((c) => c.id === 'habr_caps_run')?.status, 'warn');

  const clean = 'Используем API и SQL для обработки данных.';
  const rClean = analyzeText(clean, { preset: 'habr' });
  assert.equal(rClean.presetChecks.find((c) => c.id === 'habr_caps_run')?.status, 'pass');
});

test('devto preset warns on long posts without headings', () => {
  const noHead = 'We tuned our worker queue and latency dropped significantly. '.repeat(25);
  const rNoHead = analyzeText(noHead, { preset: 'devto' });
  assert.ok(noHead.length >= 1200);
  assert.equal(rNoHead.presetChecks.find((c) => c.id === 'devto_structure')?.status, 'warn');

  const withHead = '## Architecture\n' + noHead;
  const rWithHead = analyzeText(withHead, { preset: 'devto' });
  assert.equal(rWithHead.presetChecks.find((c) => c.id === 'devto_structure')?.status, 'pass');
});

test('devto preset warns on 3+ bare long URLs and AI filler intro', () => {
  const draft = [
    "Sure! Here is a draft for you:",
    'Check https://example.com/documentation/getting-started-guide',
    'Also https://example.com/reference/serverless-api-spec',
    'And https://example.com/tutorials/deploy-zero-deps-bot',
  ].join('\n');
  const r = analyzeText(draft, { preset: 'devto' });
  assert.equal(r.presetChecks.find((c) => c.id === 'devto_bare_urls')?.status, 'warn');
  assert.equal(r.presetChecks.find((c) => c.id === 'devto_ai_intro')?.status, 'warn');
  assert.equal(r.presetWarnings, 2);
});

test('compareTexts propagates preset option to both before and after', () => {
  const before = 'Смотри https://example.com/?utm_source=test';
  const after = 'Смотри https://example.com/';
  const cmp = compareTexts(before, after, { preset: 'habr' });
  assert.equal(cmp.preset, 'habr');
  assert.equal(cmp.before.presetChecks.find((c) => c.id === 'habr_utm')?.status, 'fail');
  assert.equal(cmp.after.presetChecks.find((c) => c.id === 'habr_utm')?.status, 'pass');
});

test('parseCompareCommand handles multiline, inline, and @botname forms', () => {
  const multi = parseCompareCommand('/compare В современном мире\n---\nСократили задержку.');
  assert.equal(multi.ok, true);
  assert.equal(multi.before, 'В современном мире');
  assert.equal(multi.after, 'Сократили задержку.');

  const inline = parseCompareCommand('/compare старый текст --- новый текст');
  assert.equal(inline.ok, true);
  assert.equal(inline.before, 'старый текст');
  assert.equal(inline.after, 'новый текст');

  const withBot = parseCompareCommand('/compare@prfabr_slopcheck_bot draft A\n---\ndraft B');
  assert.equal(withBot.ok, true);
  assert.equal(withBot.before, 'draft A');
  assert.equal(withBot.after, 'draft B');
});

test('parseCompareCommand rejects missing separator or empty side', () => {
  assert.equal(parseCompareCommand('/compare').ok, false);
  assert.equal(parseCompareCommand('/compare only one side').ok, false);
  assert.equal(parseCompareCommand('/compare before\n---\n').ok, false);
  assert.equal(parseCompareCommand('/compare --- after').ok, false);
});

test('formatCompareReply formats score delta, word delta, and categories', () => {
  const before = 'В современном мире важно отметить инновационный подход.';
  const after = 'Снизили время сборки на 35%.';
  const cmp = compareTexts(before, after);
  const reply = formatCompareReply(cmp);
  assert.match(reply, /Сравнение «До \/ После»: \d+ → 0 \(−\d+\)/);
  assert.match(reply, /Слова: \d+ → \d+/);
  assert.match(reply, /Убраны:/);
  assert.match(reply, /@prfabr/);
});

test('cleanText strips leading RU and EN AI opener lines only on first line', () => {
  const ru = cleanText('Конечно! Вот переписанный вариант:\nСократили задержку с 400 до 90 мс.');
  assert.equal(ru.removedOpeners, 1);
  assert.equal(ru.cleaned, 'Сократили задержку с 400 до 90 мс.');

  const en = cleanText("Sure! Here's your cleaned draft:\nLatency dropped from 400ms to 90ms.");
  assert.equal(en.removedOpeners, 1);
  assert.equal(en.cleaned, 'Latency dropped from 400ms to 90ms.');

  const body = cleanText('Первая строка от автора.\nКонечно! Вот пример:\nТекст.');
  assert.equal(body.removedOpeners, 0);
  assert.ok(body.cleaned.includes('Конечно! Вот пример:'));
});

test('cleanText normalizes spacing and collapses 3+ newlines while preserving fenced code blocks', () => {
  const input = [
    'Line one   ',
    '',
    '',
    '',
    '```js',
    'const a = 1;   ',
    '',
    '',
    '',
    'const b = 2;',
    '```',
    '',
    '',
    'Line two  ',
  ].join('\n');
  const res = cleanText(input);
  assert.ok(res.normalizedSpacing > 0);
  assert.ok(res.cleaned.includes('Line one\n\n```js'));
  assert.ok(res.cleaned.includes('const a = 1;   \n\n\n\nconst b = 2;'));
  assert.ok(res.cleaned.endsWith('Line two'));
});

test('v2.2 contract: check.js, message.js, and Mini App wire presets, /compare, and cleanup breakdown', () => {
  const checkSrc = fs.readFileSync(new URL('../tgcloud/endpoints/check.js', import.meta.url), 'utf8');
  for (const field of ['preset', 'presetChecks', 'presetWarnings', 'removedOpeners', 'normalizedSpacing']) {
    assert.ok(checkSrc.includes(field), `check.js missing ${field}`);
  }

  const msgSrc = fs.readFileSync(new URL('../tgcloud/handlers/message.js', import.meta.url), 'utf8');
  assert.ok(msgSrc.includes('/compare'));
  assert.ok(msgSrc.includes('parseCompareCommand'));
  assert.ok(msgSrc.includes('formatCompareReply'));
  assert.ok(msgSrc.includes("const MINI_APP_URL = '';"));

  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(htmlSrc.includes('v2.2'));
  assert.ok(htmlSrc.includes('data-preset="telegram"'));
  assert.ok(htmlSrc.includes('data-preset="habr"'));
  assert.ok(htmlSrc.includes('data-preset="devto"'));
  assert.ok(htmlSrc.includes('Готовность к площадке'));
  assert.ok(htmlSrc.includes('removedOpeners'));
  assert.ok(htmlSrc.includes('normalizedSpacing'));
});
