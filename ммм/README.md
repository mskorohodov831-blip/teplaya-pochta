# Тёплая почта — генератор открыток с ИИ

Сайт готов к бесплатному хостингу: HTML-страница лежит в `public/`, а запросы к API идут
через собственный маленький сервер (`/api/image`, `/api/greeting`, `/api/config`).
**API-ключ хранится только в переменных окружения хостинга и никогда не попадает в браузер** —
посетителям ничего вводить не нужно, генерация работает «сразу».

```
Браузер (public/index.html) ──► /api/image, /api/greeting ──► OpenAI-совместимый API (ключ на сервере)
```

## Что в проекте

| Файл | Назначение |
|---|---|
| `public/index.html` | сам сайт (дизайн и логика из исходного файла; настройки API и ввод ключа убраны) |
| `src/api-core.js` | обработчики `/api/*`: проверка запроса, лимиты, вызов провайдера, понятные ошибки |
| `dist/worker-single.js` | **один файл** «сайт + API» для вставки в браузерный редактор Cloudflare Workers (без GitHub и без программ) |
| `functions/` | готовый бэкенд для **Cloudflare Pages** (через GitHub) |
| `src/worker.js` + `wrangler.workers.toml` | сборка для **Cloudflare Workers** (через командную строку) |
| `api/[...path].js` | тот же API как Serverless Function для **Vercel** |
| `server/dev-server.mjs` | локальный сервер для проверки (`npm run dev`) |
| `server/mock-upstream.mjs` | фейковый API-провайдер — проверить сайт без денег (`npm run mock`) |
| `.env.example` | список настроек (скопируйте в `.env` для локальной проверки) |

Исходный файл `Тёплая почта — генератор открыток (1).html` не изменялся.
В проект он не нужен — на хостинг его загружать не обязательно.

> Если меняете `src/api-core.js`, выполните `npm run sync-core` — это обновит копию
> `functions/_lib/api-core.js`, которую использует Cloudflare Pages.

## Переменные окружения

| Переменная | Обязательно | Что это |
|---|---|---|
| `API_BASE_URL` | да | Base URL OpenAI-совместимого API, например `https://api.provider.com/v1` |
| `API_KEY` | да | секретный ключ провайдера (**на хостинге — только как Secret / env var**) |
| `IMAGE_MODEL` | да | модель картинок; по умолчанию `openai/gpt-image-2.6-sunburst-eternity` |
| `IMAGE_PROTOCOL` | нет | `images` (по умолчанию, `/images/generations`) или `chat` (`/chat/completions`) |
| `TEXT_MODEL` | нет | текстовая модель для кнопки «Придумать с GPT»; без неё кнопка неактивна |
| `IMAGE_RATE_LIMIT` | нет | сколько картинок с одного IP за 10 минут (по умолчанию 10) |
| `TEXT_RATE_LIMIT` | нет | сколько поздравлений с одного IP за 10 минут (по умолчанию 30) |

Если ваш провайдер возвращает картинку ссылкой (`url`), а не `b64_json`, всё тоже работает —
браузер сам скачает картинку по ссылке (провайдер должен разрешать CORS).

## 1. Проверка на компьютере (бесплатно, без настоящего API)

Нужен [Node.js](https://nodejs.org) 18+. В проекте уже создан `.env` с настройками мок-сервера:

```powershell
npm run mock   # терминал 1: фейковый API на http://127.0.0.1:8790/v1
npm run dev    # терминал 2: сайт на http://localhost:8787
```

Откройте `http://localhost:8787` — «Создать с ИИ» и «Придумать с GPT» должны работать
(вместо картинки мок вернёт градиент).

Чтобы подключить настоящий API локально, замените значения в `.env`:

```
API_BASE_URL=https://api.ваш-провайдер.com/v1
API_KEY=ваш-ключ
IMAGE_MODEL=название-модели-картинок
IMAGE_PROTOCOL=images
TEXT_MODEL=название-текстовой-модели
```

и перезапустите `npm run dev`. Страницу нельзя просто открыть двойным кликом (файлом) —
API работает только через сервер/хостинг.

## 2. Самый простой хостинг без GitHub: один файл в Cloudflare Workers

Подходит, если не хотите разбираться с GitHub. Нужен только аккаунт Cloudflare
(регистрация на [dash.cloudflare.com](https://dash.cloudflare.com), карта не нужна).
Файл `dist/worker-single.js` уже собран — в нём и сайт, и API.

1. Откройте dash.cloudflare.com → **Workers & Pages** → **Create** → **Workers** →
   **Create Worker** (кнопка «Start with Hello World» / «Create Worker»).
2. Введите имя, например `teplaya-pochta-2026`. Имя должно быть уникальным во всём Cloudflare —
   если пишет, что занято, добавьте цифры. Нажмите **Deploy**.
3. Нажмите **Edit code**. В редакторе нажмите Ctrl+A, удалите шаблон и вставьте всё содержимое
   файла `dist/worker-single.js`. (Открыть его: правый клик по файлу → «Открыть с помощью» →
   «Блокнот» → Ctrl+A → Ctrl+C.)
4. Нажмите **Deploy** (справа сверху). Через несколько секунд сайт будет доступен по адресу
   `https://<имя>.<ваш-поддомен>.workers.dev` (ссылку покажет Cloudflare, она же в
   **Settings → Domains & Routes**).
5. Откройте **Settings → Variables and Secrets → Add** и добавьте:
   - `API_KEY` — тип **Secret**;
   - `API_BASE_URL`, `IMAGE_MODEL`, `IMAGE_PROTOCOL`, `TEXT_MODEL` — тип **Text**.
   Сохраните и проверьте сайт.

Если позже поменяете `public/index.html` или `src/api-core.js`, выполните `npm run build:single`
и снова вставьте обновлённый файл в редактор.

## 3. Альтернатива: Cloudflare Pages через GitHub (без установки программ)

Всё делается в браузере. Нужны два бесплатных аккаунта: GitHub и Cloudflare (карта не нужна).

### Шаг 1. Загрузите проект на GitHub

1. Войдите на [github.com](https://github.com) → **+** → **New repository**.
2. Имя: `teplaya-pochta`, тип **Public** (или Private — не важно) → **Create repository**.
3. На странице пустого репозитория нажмите ссылку **uploading an existing file**.
4. Перетащите в окно браузера папки **`public`** и **`functions`** из папки проекта.
   (Можно перетащить и остальные файлы: `package.json`, `README.md`, `src`, `api` и т. д.,
   файл `.env` загружать не нужно.)
5. Внизу нажмите **Commit changes**.

### Шаг 2. Подключите репозиторий к Cloudflare Pages

1. Войдите на [dash.cloudflare.com](https://dash.cloudflare.com) → в меню слева **Workers & Pages** → **Create**
   (кнопка создания приложения).
2. Вкладка **Pages** → **Connect to Git** → выберите **GitHub** → разрешите доступ и выберите
   репозиторий `teplaya-pochta` → **Begin setup**.
3. Настройки сборки:
   - **Project name**: `teplaya-pochta` (даст адрес `https://teplaya-pochta.pages.dev`);
   - **Framework preset**: `None`;
   - **Build command**: оставьте **пустым**;
   - **Build output directory**: `public`.
4. Нажмите **Save and Deploy**. Через полминуты появится ссылка вида
   `https://teplaya-pochta.pages.dev`. Папка `functions` подхватится автоматически — это и есть бэкенд.

### Шаг 3. Добавьте ключ и настройки API

1. В проекте Pages откройте **Settings → Variables and Secrets → Add**.
2. Добавьте (Environment — **Production**, при желании продублируйте для Preview):
   - `API_KEY` — тип **Secret** (значение = ваш ключ провайдера);
   - `API_BASE_URL` — тип **Text** (например `https://api.ваш-провайдер.com/v1`);
   - `IMAGE_MODEL` — тип **Text**;
   - `IMAGE_PROTOCOL` — тип **Text** (`images` или `chat`);
   - `TEXT_MODEL` — тип **Text** (если нужна кнопка «Придумать с GPT»).
3. Нажмите **Save**.
4. Чтобы переменные применились, перейдите в **Deployments → ⋯ у последнего деплоя → Retry deployment**
   (или сделайте любой коммит в GitHub — пересборка запустится сама).
5. Откройте `https://teplaya-pochta.pages.dev` и проверьте «Создать с ИИ».

В дальнейшем любое изменение файлов в GitHub (можно редактировать прямо на сайте, кнопка-карандаш,
или нажать `.` в репозитории и открыть редактор `github.dev`) автоматически пересобирает сайт.

> GitHub Pages для этого проекта не подойдёт: он умеет раздавать только статику, без `/api/*`.
> Поэтому нужен именно Cloudflare Pages (или Vercel).

## 4. Альтернатива: Cloudflare Workers из командной строки

Если на компьютере работает `npx` (npm-реестр доступен):

1. Зарегистрируйтесь на [dash.cloudflare.com](https://dash.cloudflare.com), затем в папке проекта:
   ```powershell
   npx wrangler login
   ```
2. Впишите несекретные настройки в `wrangler.workers.toml` в блок `[vars]`
   (раскомментируйте строки):
   ```toml
   [vars]
   IMAGE_PROTOCOL = "images"
   API_BASE_URL = "https://api.ваш-провайдер.com/v1"
   IMAGE_MODEL = "openai/gpt-image-2.6-sunburst-eternity"
   TEXT_MODEL = "название-текстовой-модели"
   ```
3. Ключ добавьте секретом (в файлы он не попадёт):
   ```powershell
   npx wrangler secret put API_KEY
   ```
4. Разверните сайт:
   ```powershell
   npm run deploy
   ```
   В конце вывода будет ссылка вида `https://teplaya-pochta.ваш-поддомен.workers.dev`.
   Настройки и секреты потом можно менять в панели: **Workers & Pages → teplaya-pochta →
   Settings → Variables and Secrets**, затем Redeploy (или снова `npm run deploy`).

## 5. Альтернатива: Vercel (бесплатный тариф Hobby)

1. Загрузите проект в репозиторий GitHub (как в шаге 1 выше; `.env` не нужен).
2. На [vercel.com](https://vercel.com) → **Add New → Project** → импортируйте репозиторий.
   Framework preset — **Other**, Root Directory — корень проекта.
3. В **Settings → Environment Variables** добавьте:
   `API_BASE_URL`, `API_KEY`, `IMAGE_MODEL`, `IMAGE_PROTOCOL`, `TEXT_MODEL`
   (при необходимости `IMAGE_RATE_LIMIT`, `TEXT_RATE_LIMIT`).
4. Нажмите **Deploy**. Адрес будет `https://<проект>.vercel.app`.
   После изменения переменных сделайте **Redeploy**.

Функция на Vercel ждёт картинку максимум 60 секунд (`maxDuration = 60` в `api/[...path].js`) —
выбирайте модель, которая генерирует быстрее.

## Как это работает и что важно знать

- Фронтенд не спрашивает Base URL / ключ / модели. Он запрашивает `GET /api/config`
  (готовы ли картинки и текст) и отправляет запросы только на свой же домен.
- Сервер проверяет запросы (размер промпта, метод, `Origin`), ограничивает частоту с одного IP
  и возвращает понятные сообщения об ошибках (неверный ключ, нет средств, лимит и т. д.).
- **Сайт публичный, а API платный** — кто угодно с ссылкой сможет жечь ваш баланс.
  Лимит в памяти процесса — базовая защита; для надёжности:
  - поставьте лимит расходов в личном кабинете провайдера;
  - добавьте Rate limiting rule в Cloudflare (есть и на бесплатном тарифе) или Cloudflare Turnstile;
  - при утечке ключа сразу перевыпустите его у провайдера и обновите `API_KEY`.
- Если правите промпты или модели — `src/api-core.js` (текст поздравления, лимиты; после правки
  выполните `npm run sync-core`) и `generationPrompt()` в `public/index.html` (промпт иллюстрации).
- Проверка на мок-сервере: `npm run mock` + `npm run dev`, затем откройте `http://localhost:8787`.
- Для своего домена в Cloudflare Pages: **Custom domains → Set up a custom domain**.
