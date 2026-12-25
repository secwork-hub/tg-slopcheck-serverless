# tg-slopcheck-serverless

Zero-dependency RU/EN AI-slop checker bot built for **Telegram Serverless** (`@tgcloud/cli`).

**Live demo:** [`@prfabr_slopcheck_bot`](https://t.me/prfabr_slopcheck_bot)

## Features
- **Pure JS, zero npm runtime dependencies** — runs directly inside Telegram Serverless V8 isolates.
- **Bilingual RU/EN scoring (`0–100`)** — catches AI-isms, boilerplate intros, filler phrases, invisible Unicode, mixed-script Cyrillic/Latin homoglyphs, and chat paste leftovers (`oaicite`, `citeturn`, `[cite: ...]`).
- **Privacy by design** — raw user text is never persisted; only aggregate daily counters (`checks_meta`) are stored.
- **`/stats` command & inline share buttons** — ready to plug into editorial chats.

## Deploy in 3 steps (`@tgcloud/cli`)
1. Create a bot in `@BotFather`, enable **Serverless**, and grab your `@tgcloud/cli` token.
2. Push and migrate:
   ```bash
   npx --yes @tgcloud/cli push
   npx --yes @tgcloud/cli migrate --yes
   npx --yes @tgcloud/cli webhook
   ```
3. Set bot commands (`start`, `help`, `stats`) in `@BotFather` and send a test draft.

## Run tests locally
```bash
node --test test/slopcheck.test.mjs
```

---

## Русский
Минималистичный серверлес-бот для Telegram (`@tgcloud/cli`) без единой npm-зависимости. Проверяет русские и английские черновики на AI-слоп (`0–100`), невидимые символы, гомоглифы и хвосты копипасты (`oaicite`, `citeturn`). Тексты пользователей не сохраняются — хранятся только агрегаты по дням.

- Живое демо: [`@prfabr_slopcheck_bot`](https://t.me/prfabr_slopcheck_bot)
- Канал и разборы: [`@prfabr`](https://t.me/prfabr)
- Портфолио: [`ameobius-ai.gitlab.io`](https://ameobius-ai.gitlab.io)

MIT License
