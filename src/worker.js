// Cloudflare Worker: раздаёт статику из ./public и обрабатывает /api/*.
import { handleApi } from './api-core.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
