// Локальный сервер для разработки: статика из ./public + API из ./src/api-core.js.
// Запуск: npm run dev  (переменные берутся из .env или .dev.vars)
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handleApi } from '../src/api-core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT) || 8787;

// Загружаем переменные окружения из .env (или .dev.vars), не перезаписывая уже заданные.
const envFiles = process.env.ENV_FILE ? [process.env.ENV_FILE] : ['.env', '.dev.vars'];
let loadedEnv = null;
for (const name of envFiles) {
  const file = path.isAbsolute(name) ? name : path.join(root, name);
  if (!existsSync(file)) continue;
  const text = await readFile(file, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
  loadedEnv = path.basename(file);
  break;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        headers.set(key, Array.isArray(value) ? value.join(', ') : String(value));
      }
      const method = (req.method || 'GET').toUpperCase();
      const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
      const response = await handleApi(new Request(url, { method, headers, body }), process.env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'Некорректный адрес');
    }
    if (pathname === '/') pathname = '/index.html';
    const file = path.normalize(path.join(publicDir, pathname));
    if (file !== publicDir && !file.startsWith(publicDir + path.sep)) return send(res, 403, 'Доступ запрещён');

    let info;
    try {
      info = await stat(file);
    } catch {}
    if (!info || !info.isFile()) return send(res, 404, 'Не найдено');

    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch (e) {
    console.error(e);
    send(res, 500, 'Ошибка сервера');
  }
});

server.listen(port, () => {
  const keys = ['API_BASE_URL', 'API_KEY', 'IMAGE_MODEL', 'IMAGE_PROTOCOL', 'TEXT_MODEL'];
  console.log(`\n  Тёплая почта: http://localhost:${port}`);
  console.log(loadedEnv ? `  Переменные загружены из ${loadedEnv}` : '  Файл .env не найден — скопируйте .env.example в .env и заполните его');
  for (const k of keys) {
    const v = process.env[k];
    const shown = k === 'API_KEY' ? (v ? 'задан' : 'не задан') : v || '—';
    console.log(`  ${k.padEnd(15)} ${shown}`);
  }
  console.log('');
});
