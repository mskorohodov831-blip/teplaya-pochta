// Ядро API генератора «Тёплая почта».
// Работает на Web-стандартах (Request/Response), поэтому один и тот же код
// используется в Cloudflare Workers, Vercel и локальном Node-сервере.
//
// API-ключ хранится ТОЛЬКО в переменных окружения сервера и никогда не попадает в браузер.

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const DEFAULT_IMAGE_MODEL = 'openai/gpt-image-2.6-sunburst-eternity';

const GREETING_SYSTEM_PROMPT =
  'Ты автор красивых открыток. Создай одно короткое и оригинальное поздравление по-русски ' +
  'для печати на открытке. До 90 символов, 1–3 строки. Учитывай имя и настроение, избегай шаблонов. ' +
  'Верни только текст поздравления, без кавычек, пояснений и эмодзи.';

// Ограничения частоты: простое окно в памяти процесса/изолята.
const RATE_WINDOW_MS = 10 * 60 * 1000;
const buckets = new Map();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function readConfig(env) {
  const rawBase = String(env.API_BASE_URL || '').trim().replace(/\/+$/, '');
  let base = '';
  try {
    const u = new URL(rawBase);
    const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if ((u.protocol === 'https:' || (u.protocol === 'http:' && isLocal)) && !u.username && !u.password && !u.search && !u.hash) {
      base = rawBase;
    }
  } catch {}
  return {
    base,
    key: String(env.API_KEY || '').trim(),
    model: String(env.IMAGE_MODEL || DEFAULT_IMAGE_MODEL).trim(),
    protocol: String(env.IMAGE_PROTOCOL || 'images').trim().toLowerCase() === 'chat' ? 'chat' : 'images',
    textModel: String(env.TEXT_MODEL || '').trim(),
  };
}

function limitFrom(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function allowRequest(bucketKey, limit) {
  const now = Date.now();
  let bucket = buckets.get(bucketKey);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    buckets.set(bucketKey, bucket);
  }
  bucket.count++;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (now - v.start > RATE_WINDOW_MS) buckets.delete(k);
  }
  return bucket.count <= limit;
}

function clientIP(request) {
  const direct = request.headers.get('CF-Connecting-IP');
  if (direct) return direct.trim();
  const forwarded = request.headers.get('X-Forwarded-For');
  if (forwarded) return forwarded.split(',')[0].trim();
  const real = request.headers.get('X-Real-IP');
  return real ? real.trim() : 'unknown';
}

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // не браузерный запрос (curl и т.п.)
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

const UPSTREAM_MESSAGES = {
  400: 'Провайдер отклонил запрос: проверьте модель и формат запроса в настройках сервера (IMAGE_MODEL / IMAGE_PROTOCOL).',
  401: 'Провайдер отклонил API-ключ. Проверьте API_KEY в настройках хостинга.',
  402: 'Недостаточно средств на счёте API-провайдера.',
  403: 'Нет доступа к модели. Проверьте права ключа и выбранную модель.',
  404: 'Модель или адрес API не найдены. Проверьте API_BASE_URL и названия моделей в настройках хостинга.',
  429: 'Лимит запросов или недостаточно средств на API. Попробуйте чуть позже.',
};

function brief(text, max = 160) {
  return String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

async function failedUpstream(res, label) {
  let detail = '';
  let isJson = false;
  try {
    const text = await res.text();
    detail = text.slice(0, 500);
    try {
      const parsed = JSON.parse(text);
      isJson = true;
      const m = parsed?.error?.message || parsed?.message || parsed?.detail;
      if (typeof m === 'string') detail = m.slice(0, 500);
    } catch {}
  } catch {}
  console.error(`[${label}] upstream ${res.status}: ${detail}`);
  let message =
    UPSTREAM_MESSAGES[res.status] ||
    (res.status >= 500 ? 'API-провайдер временно недоступен. Попробуйте ещё раз.' : 'Не удалось выполнить запрос к API.');
  if (!isJson && detail.trim()) message += ` (HTTP ${res.status}: ${brief(detail, 120)})`;
  return json({ error: message }, res.status === 429 ? 429 : 502);
}

const UPSTREAM_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Возвращает { res } с ответом провайдера либо { error } с готовым ответом для клиента.
async function callUpstream(cfg, route, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  const target = cfg.base + route;
  const makeInit = () => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer ' + cfg.key,
      'User-Agent': UPSTREAM_UA,
    },
    body: JSON.stringify(payload),
    signal: controller.signal,
    redirect: 'manual',
  });
  try {
    let res = await fetch(target, makeInit());
    // Некоторые прокси отвечают 307/308 на тот же хост — повторяем один раз по новому адресу.
    if (res.status === 307 || res.status === 308) {
      try {
        const next = new URL(res.headers.get('location') || '', target);
        if (next.origin === new URL(target).origin) res = await fetch(next.href, makeInit());
      } catch {}
    }
    if (res.status >= 300 && res.status < 400) {
      console.error(`[upstream] redirect ${res.status} -> ${res.headers.get('location') || ''}`);
      return { error: json({ error: `API-провайдер перенаправил запрос (HTTP ${res.status}). Проверьте API_BASE_URL.` }, 502) };
    }
    return { res };
  } catch (e) {
    if (e?.name === 'AbortError') return { error: json({ error: 'API не ответил вовремя. Попробуйте ещё раз.' }, 504) };
    const cause = e?.cause || {};
    const detail = brief([e?.message, cause.code || cause.errno, cause.message].filter(Boolean).join(' / '), 180);
    console.error('[upstream] fetch failed:', detail, e?.stack || '');
    return {
      error: json(
        {
          error:
            'Нет соединения с API-провайдером. Проверьте API_BASE_URL и доступность сервиса.' +
            (detail ? ` (${detail})` : ''),
        },
        502,
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function handleImage(request, env) {
  const cfg = readConfig(env);
  if (!cfg.base || !cfg.key || !cfg.model) {
    return json({ error: 'Генерация изображений не настроена на сервере: задайте API_BASE_URL, API_KEY и IMAGE_MODEL.' }, 503);
  }
  if (!allowRequest('img:' + clientIP(request), limitFrom(env.IMAGE_RATE_LIMIT, 10))) {
    return json({ error: 'Слишком много запросов. Подождите несколько минут и попробуйте снова.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Некорректный запрос.' }, 400);
  }
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (prompt.length < 10 || prompt.length > 6000) {
    return json({ error: 'Некорректный запрос иллюстрации.' }, 400);
  }

  const isChat = cfg.protocol === 'chat';
  const { res, error } = await callUpstream(
    cfg,
    isChat ? '/chat/completions' : '/images/generations',
    isChat
      ? { model: cfg.model, messages: [{ role: 'user', content: prompt }], modalities: ['image', 'text'] }
      : { model: cfg.model, prompt, n: 1 },
  );
  if (error) return error;
  if (!res.ok) return failedUpstream(res, 'image');

  // Ответ провайдера отдаём как есть (JSON), чтобы не тратить CPU на перекодирование base64.
  const text = await res.text();
  try {
    JSON.parse(text);
  } catch {
    return json({ error: `API вернул ответ не в формате JSON (HTTP ${res.status}: ${brief(text, 120)}).` }, 502);
  }
  return new Response(text, { status: 200, headers: JSON_HEADERS });
}

async function handleGreeting(request, env) {
  const cfg = readConfig(env);
  if (!cfg.base || !cfg.key || !cfg.textModel) {
    return json({ error: 'Текстовая модель не настроена на сервере: задайте API_BASE_URL, API_KEY и TEXT_MODEL.' }, 503);
  }
  if (!allowRequest('txt:' + clientIP(request), limitFrom(env.TEXT_RATE_LIMIT, 30))) {
    return json({ error: 'Слишком много запросов. Подождите несколько минут и попробуйте снова.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Некорректный запрос.' }, 400);
  }
  const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const payload = {
    повод: clean(body?.occasion, 100),
    получатель: clean(body?.recipient, 100),
    настроение: clean(body?.tone, 60),
    пожелания: clean(body?.details, 350),
  };
  if (!payload.повод) return json({ error: 'Не указан повод.' }, 400);

  const { res, error } = await callUpstream(cfg, '/chat/completions', {
    model: cfg.textModel,
    messages: [
      { role: 'system', content: GREETING_SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(payload) },
    ],
  });
  if (error) return error;
  if (!res.ok) return failedUpstream(res, 'greeting');

  let data;
  try {
    data = await res.json();
  } catch {
    return json({ error: 'API вернул ответ не в формате JSON.' }, 502);
  }
  const raw = data?.choices?.[0]?.message?.content;
  let text = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('') : '';
  text = text.replace(/^[\s"'«»]+|[\s"'«»]+$/g, '').replace(/\s*\n\s*/g, '\n').trim().slice(0, 240);
  if (!text) return json({ error: 'В ответе API нет текста. Проверьте текстовую модель.' }, 502);
  return json({ text });
}

export async function handleApi(request, env = {}) {
  const url = new URL(request.url);
  const route = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  try {
    if (route === '/api/config') {
      if (method !== 'GET') return json({ error: 'Метод не поддерживается.' }, 405);
      const cfg = readConfig(env);
      const configured = Boolean(cfg.base && cfg.key);
      return json({
        image: configured && Boolean(cfg.model),
        text: configured && Boolean(cfg.textModel),
        // диагностика: какие части настроек видны Worker'у (значения не раскрываются)
        ready: { baseUrl: Boolean(cfg.base), apiKey: Boolean(cfg.key), imageModel: Boolean(cfg.model), textModel: Boolean(cfg.textModel) },
      });
    }
    if (!sameOrigin(request)) return json({ error: 'Запрос с чужого сайта отклонён.' }, 403);
    if (route === '/api/image') {
      if (method !== 'POST') return json({ error: 'Метод не поддерживается.' }, 405);
      return await handleImage(request, env);
    }
    if (route === '/api/greeting') {
      if (method !== 'POST') return json({ error: 'Метод не поддерживается.' }, 405);
      return await handleGreeting(request, env);
    }
    return json({ error: 'Не найдено.' }, 404);
  } catch (e) {
    console.error('[api] unexpected error:', e?.stack || e);
    return json({ error: 'Внутренняя ошибка сервера генерации.' }, 500);
  }
}
