// Vercel (Node.js Serverless Function): все запросы /api/* попадают сюда.
// Подходит для бесплатного тарифа Vercel Hobby (нужен Node.js runtime, не Edge,
// чтобы можно было ждать генерацию изображения до 60 секунд).
import { handleApi } from '../src/api-core.js';

export const maxDuration = 60;

export default async function handler(req, res) {
  try {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const url = `${proto}://${host}${req.url}`;

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (['host', 'connection', 'content-length', 'transfer-encoding'].includes(key)) continue;
      headers.set(key, Array.isArray(value) ? value.join(', ') : String(value));
    }

    const method = (req.method || 'GET').toUpperCase();
    let body;
    if (method !== 'GET' && method !== 'HEAD') {
      const chunks = [];
      for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      body = Buffer.concat(chunks);
    }

    const response = await handleApi(new Request(url, { method, headers, body }), process.env);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Внутренняя ошибка сервера генерации.' }));
  }
}
