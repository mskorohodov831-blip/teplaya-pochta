// Копирует src/api-core.js в functions/_lib/api-core.js
// (Pages Functions собираются из папки functions/, поэтому там нужна своя копия ядра).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'src', 'api-core.js');
const to = path.join(root, 'functions', '_lib', 'api-core.js');
fs.mkdirSync(path.dirname(to), { recursive: true });
fs.copyFileSync(from, to);
console.log('src/api-core.js -> functions/_lib/api-core.js');
