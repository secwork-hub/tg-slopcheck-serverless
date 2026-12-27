import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  analyzeText,
  cleanText,
  compareTexts,
  findMatches,
  formatReply,
  preprocessText,
  CATEGORY_ORDER,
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
