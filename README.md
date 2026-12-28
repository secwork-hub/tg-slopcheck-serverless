# tg-slopcheck-serverless

Zero-dependency RU/EN AI-slop checker bot (**Bot + Inline Mode + Mini App**) built for **Telegram Serverless** (`@tgcloud/cli`).

**Live demo:** [`@prfabr_slopcheck_bot`](https://t.me/prfabr_slopcheck_bot)

## Features
- **Pure JS, zero npm runtime dependencies** — runs inside Telegram Serverless V8 isolates.
- **Inline mode (`@prfabr_slopcheck_bot <text>`)** — score any snippet inside any group chat and optionally emit a cleaned copy.
- **Zero-build Mini App Editor** (`public/index.html` + `tgcloud/endpoints/check.js`) — live highlighting of AI-slop phrases, invisible Unicode, mixed-script homoglyphs, and chat paste leftovers (`oaicite`, `citeturn`, `[cite: ...]`), plus category chips, rewrite tips, and one-tap cleanup.
- **Privacy by design** — raw user text is never persisted; only aggregate daily counters (`checks_meta`) are stored.
- **`/stats` command & inline share buttons** — ready to plug into editorial teams.

## What's new in v2.2
- **Publication Presets (`general` | `telegram` | `habr` | `devto`)** — `analyzeText(text, { preset })` and `compareTexts(before, after, { preset })` return additive `preset`, `presetChecks`, and `presetWarnings` with platform checks (Telegram caption/hashtag/emoji limits, Habr UTM/Discord/ALL-CAPS rules, Dev.to headings/bare URLs/AI intro checks).
- **Chat `/compare` command** — send `/compare <before>\n---\n<after>` (or inline `---`) directly in Telegram chat; `parseCompareCommand` and `formatCompareReply` are exported as pure helpers.
- **Safe structural auto-cleanup** — `cleanText(text)` now strips leading conversational AI opener lines (first line only), collapses `3+` consecutive newlines to `2`, and trims trailing spaces strictly outside fenced code blocks, reporting `removedOpeners` and `normalizedSpacing`.
- **Mini App v2.2** — preset selector bar (**Общий / Telegram / Хабр / Dev.to**), channel-readiness pills, and cleanup breakdown toast when clicking **«Очистить»**.
- **Expanded test suite** — 48 tests using `node --test` (zero external dependencies).

## What's new in v2.1
- **Before / After Compare mode** — `compareTexts(beforeText, afterText)` in `tgcloud/lib/slopcheck.js` computes `scoreDelta`, `improved`, `wordDelta`, `resolvedCategories`, `newCategories`, and RU/EN summaries with zero dependencies.
- **Additive `beforeText` API support** — `POST /check` (and `tg.Serverless.call('check', { text: afterText, beforeText })`) returns `comparison` alongside all existing single-text fields.
- **Mini App Compare tab & Shareable Score Badge** — switch between **«Проверка»** and **«До / После»** to see an emerald delta pill (e.g. `72 → 18 (−54)`) and resolved categories, and copy a compact share snippet via **«Скопировать бейдж»** with toast confirmation.
- **Expanded test suite** — 33 tests using `node --test` (zero external dependencies).

## What's new in v2
- **Markdown/HTML-aware preprocessing** — masks fenced code blocks (` ```...``` `, `~~~...~~~`), `<pre>`/`<code>`, inline code, markdown link URLs, raw URLs, and HTML tags with equal-length spacing so technical posts do not trigger false positives and match offsets stay exact.
- **6 RU + EN rule categories** — `ai_cliche`, `bureaucracy`, `filler_intro`, `hype_buzzword`, `repetition_structure`, and `formatting_bloat`.
- **Verdict grades & additive API fields** — `score` (0–100), `grade` (`clean` / `mild` / `sloppy` / `toxic`), `categories`, `categoryCounts`, `excerpts`, `suggestions`, and `stats`, while keeping all v1 fields intact.
- **Actionable rewrite tips** — surfaced compactly in bot replies, inline output, and Mini App cards.
- **Expanded test suite** — 26 tests using `node --test` (zero external dependencies).

## Deploy in 3 steps (`@tgcloud/cli`)
1. Create a bot in `@BotFather`, enable **Serverless**, and enable inline mode with `/setinline`.
2. Push, migrate, and verify webhook:
   ```bash
   npx --yes @tgcloud/cli push
   npx --yes @tgcloud/cli migrate --yes
   npx --yes @tgcloud/cli webhook
   ```
3. *(Optional)* Set `MINI_APP_URL` in `tgcloud/handlers/message.js` to the `Static:` URL printed by `push`, then push once more to attach the Mini App button to `/start` and replies.

## Run tests locally
```bash
node --test test/slopcheck.test.mjs
```

## Русский
Серверлес-бот для Telegram (`@tgcloud/cli`) без единой npm-зависимости: обычный чат, **inline-режим** (`@prfabr_slopcheck_bot <текст>`) и **Mini App редактор** с подсветкой штампов и очисткой мусора вставки в один клик.

В **v2.2** добавлены:
- пресеты публикации (**Общий / Telegram / Хабр / Dev.to**) с аддитивными полями `preset`, `presetChecks` и `presetWarnings` в API и цветными пиллами готовности в Mini App;
- команда чата **`/compare <до>\n---\n<после>`** (плюс чистые хелперы `parseCompareCommand` и `formatCompareReply`);
- безопасная структурная очистка в `cleanText`: удаление AI-вступлений строго на первой строке, сжатие 3+ переносов строк до 2 и обрезка хвостовых пробелов вне fenced code blocks (`removedOpeners`, `normalizedSpacing`);
- расширенный набор из 48 автотестов на `node --test`.

В **v2.1** добавлены:
- режим сравнения **«До / После»** (`compareTexts(beforeText, afterText)`) с расчётом дельты балла, дельты слов, убранных/новых категорий и RU/EN сводок;
- аддитивное поле `beforeText` в endpoint `check` — возвращает `comparison` без поломки существующего контракта одиночной проверки;
- переключатель **«Проверка» / «До / После»** в Mini App с дельта-бейдж-баннером и кнопкой **«Скопировать бейдж»** (с тостом «Скопировано»);
- 33 автотеста на `node --test`.

В **v2** добавлены:
- препроцессинг Markdown/Habr/vc.ru/HTML (код, inline-код и URL игнорируются без сдвига позиций подсветки);
- 6 RU/EN категорий (`ai_cliche`, `bureaucracy`, `filler_intro`, `hype_buzzword`, `repetition_structure`, `formatting_bloat`);
- грейды вердикта (`clean` / `mild` / `sloppy` / `toxic`), фрагменты (`excerpts`) и практичные советы по замене (`suggestions`) — полностью аддитивно к контракту v1;
- 26 автотестов на `node --test`.

Тексты пользователей не сохраняются — хранятся только агрегаты по дням.

- Живое демо: [`@prfabr_slopcheck_bot`](https://t.me/prfabr_slopcheck_bot)
- Канал и разборы: [`@prfabr`](https://t.me/prfabr)
- Портфолио: [`ameobius-ai.gitlab.io`](https://ameobius-ai.gitlab.io)

MIT License

## Related Zero-Dependency Tools

- [mcp-budget](https://github.com/secwork-hub/mcp-budget) — Zero-dependency Rust CLI & GitHub Action auditing MCP, Skills, and Rules token budgets (`--format github`, `--format html`, redacted secret checks).
- [audio-pack-qc](https://github.com/secwork-hub/audio-pack-qc) — Zero-dependency Rust CLI & GitHub Action for offline WAV BS.1770-4 LUFS, true peak & cover release pack QC.
- [anti-slop-kit](https://github.com/secwork-hub/anti-slop-kit) — Controlled-language writing skills & deterministic prose linters.
