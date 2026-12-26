# tg-slopcheck-serverless

Zero-dependency RU/EN AI-slop checker bot (**Bot + Inline Mode + Mini App**) built for **Telegram Serverless** (`@tgcloud/cli`).

**Live demo:** [`@prfabr_slopcheck_bot`](https://t.me/prfabr_slopcheck_bot)

## Features
- **Pure JS, zero npm runtime dependencies** — runs inside Telegram Serverless V8 isolates.
- **Inline mode (`@prfabr_slopcheck_bot <text>`)** — score any snippet inside any group chat and optionally emit a cleaned copy.
- **Zero-build Mini App Editor** (`public/index.html` + `tgcloud/endpoints/check.js`) — live highlighting of AI-slop phrases, invisible Unicode, mixed-script homoglyphs, and chat paste leftovers (`oaicite`, `citeturn`, `[cite: ...]`), plus one-tap cleanup.
- **Privacy by design** — raw user text is never persisted; only aggregate daily counters (`checks_meta`) are stored.
- **`/stats` command & inline share buttons** — ready to plug into editorial teams.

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

---

## Русский
Серверлес-бот для Telegram (`@tgcloud/cli`) без единой npm-зависимости: обычный чат, **inline-режим** (`@prfabr_slopcheck_bot <текст>`) и **Mini App редактор** с подсветкой штампов и очисткой мусора вставки в один клик. Тексты пользователей не сохраняются — хранятся только агрегаты по дням.

- Живое демо: [`@prfabr_slopcheck_bot`](https://t.me/prfabr_slopcheck_bot)
- Канал и разборы: [`@prfabr`](https://t.me/prfabr)
- Портфолио: [`ameobius-ai.gitlab.io`](https://ameobius-ai.gitlab.io)

MIT License
