// Cloudflare Pages Function: все запросы /api/* обрабатываются здесь.
// Файл functions/_lib/api-core.js — копия src/api-core.js (обновляется командой npm run sync-core).
import { handleApi } from '../_lib/api-core.js';

export async function onRequest(context) {
  return handleApi(context.request, context.env);
}
