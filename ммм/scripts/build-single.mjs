// Собирает dist/worker-single.js — ОДИН файл, в котором сайт (HTML) и API вместе.
// Его можно целиком вставить в браузерном редакторе Cloudflare Workers (без GitHub и без wrangler).
// Запуск: npm run build:single
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
let core = fs.readFileSync(path.join(root, 'src', 'api-core.js'), 'utf8');
core = core.replace(/^export\s+/gm, '');

const out = `// Автосгенерированный файл (npm run build:single). Не редактируйте вручную:
// правьте public/index.html и src/api-core.js, затем пересоберите.
// Как использовать: Cloudflare → Workers & Pages → Create → Worker → Deploy →
// Edit code → вставить всё это содержимое → Deploy → добавить переменные API_KEY и др.
${core}
const PAGE_HTML = ${JSON.stringify(html)};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env);
    }
    return new Response(PAGE_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  },
};
`;

const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });
const file = path.join(dist, 'worker-single.js');
fs.writeFileSync(file, out, 'utf8');
console.log('dist/worker-single.js —', (out.length / 1024).toFixed(1), 'КБ');
