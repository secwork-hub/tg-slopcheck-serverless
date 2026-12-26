import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeText, cleanText, findMatches } from '../tgcloud/lib/slopcheck.js';

test('clean text scores 0', () => {
  const r = analyzeText('Починили утечку памяти в воркере и убрали лишний ретрай. Тесты зелёные.');
  assert.equal(r.score, 0);
  assert.equal(r.issues.length, 0);
});

test('heavy RU slop scores >= 40', () => {
  const r = analyzeText('В современном мире важно отметить, что инновационный подход и комплексное решение играют важную роль. Таким образом, в заключение стоит подчеркнуть неотъемлемую часть успеха.');
  assert.ok(r.score >= 40, `expected >= 40, got ${r.score}`);
  assert.ok(r.issues.some((i) => i.category === 'ai_slop'));
});

test('heavy EN slop scores >= 50', () => {
  const r = analyzeText('In this ever-evolving landscape, it is worth noting that we must delve into a holistic approach. This game-changer will unlock the full potential and elevate our cutting-edge paradigm shift.');
  assert.ok(r.score >= 50, `expected >= 50, got ${r.score}`);
  assert.ok(r.issues.some((i) => i.category === 'ai_slop'));
});

test('detects invisible unicode', () => {
  const r = analyzeText('Hello\u200Bworld\uFEFF!');
  assert.ok(r.issues.some((i) => i.category === 'invisible_unicode'));
});

test('detects mixed-script homoglyphs', () => {
  const r = analyzeText('Прoверка с латинской o и аpple');
  assert.ok(r.issues.some((i) => i.category === 'homoglyph'));
});

test('detects chat paste leftovers', () => {
  const r = analyzeText('Claim here [oaicite:1] and citeturn0search2');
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
