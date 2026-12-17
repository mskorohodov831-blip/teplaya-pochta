// Фейковый OpenAI-совместимый провайдер для локальной проверки сайта БЕЗ реального API и без трат.
// Запуск: npm run mock  (по умолчанию http://127.0.0.1:8790/v1)
//
// Как пользоваться: в .env укажите
//   API_BASE_URL=http://127.0.0.1:8790/v1
//   API_KEY=test
//   IMAGE_MODEL=mock-image
//   TEXT_MODEL=mock-text
// и запустите npm run dev в другом терминале.
import http from 'node:http';
import zlib from 'node:zlib';

const port = Number(process.env.MOCK_PORT) || 8790;

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// Вертикальный градиент заданного размера.
function gradientPng(width, height, top, bottom) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    const t = y / (height - 1);
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const p = row + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

const sendImage = (res, png) => send(res, 200, { created: Math.floor(Date.now() / 1000), data: [{ b64_json: png.toString('base64') }] });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const auth = req.headers.authorization || '';
  if (req.method === 'POST' && !auth.startsWith('Bearer ')) {
    return send(res, 401, { error: { message: 'Missing API key (mock accepts any non-empty key)' } });
  }

  if (req.method === 'POST' && url.pathname === '/v1/images/generations') {
    const body = await readJson(req);
    if (!body.prompt || !body.model) return send(res, 400, { error: { message: 'prompt and model are required' } });
    await delay(1200);
    return sendImage(res, gradientPng(640, 800, [255, 209, 178], [255, 243, 214]));
  }

  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    const body = await readJson(req);
    if (!body.model) return send(res, 400, { error: { message: 'model is required' } });
    await delay(600);
    const wantsImage = Array.isArray(body.modalities) && body.modalities.includes('image');
    if (wantsImage) {
      const png = gradientPng(640, 800, [176, 214, 240], [255, 236, 200]);
      return send(res, 200, {
        choices: [{ message: { role: 'assistant', images: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + png.toString('base64') } }] } }],
      });
    }
    return send(res, 200, {
      choices: [{ message: { role: 'assistant', content: 'Пусть этот день принесёт тепло и улыбки!' } }],
    });
  }

  send(res, 404, { error: { message: 'Not found (mock supports POST /v1/images/generations and /v1/chat/completions)' } });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`\n  Мок-API запущен: http://127.0.0.1:${port}/v1`);
  console.log('  В .env укажите API_BASE_URL=http://127.0.0.1:8790/v1, API_KEY=test, TEXT_MODEL=mock-text\n');
});
