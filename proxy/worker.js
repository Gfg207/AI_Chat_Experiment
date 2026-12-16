// Cloudflare Worker: proxy CORS dla AI Chat Experiment.
// Wdróż na https://workers.cloudflare.com (plan darmowy), ustaw TOKEN i wklej
// URL workera w ustawieniach strony (pole „Proxy URL”).

const TOKEN = 'ZMIEN-NA-LOSOWY-CIAG';

const ALLOWED_ORIGINS = [
  'https://integrate.api.nvidia.com',
  'https://api.mistral.ai',
  'https://api.openai.com',
  'https://api.groq.com',
  'https://api.x.ai',
  'https://api.deepseek.com',
  'https://generativelanguage.googleapis.com',
  'https://api.anthropic.com',
  'https://openrouter.ai',
  'https://router.huggingface.co',
  'https://models.github.ai',
  'https://api.cerebras.ai',
  'https://api.cohere.com'
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access',
  'Access-Control-Max-Age': '86400'
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (TOKEN && url.searchParams.get('token') !== TOKEN) {
      return new Response('Forbidden', { status: 403, headers: CORS_HEADERS });
    }
    const target = url.searchParams.get('target');
    let targetUrl;
    try {
      targetUrl = new URL(target || '');
    } catch {
      return new Response('Missing or invalid target', { status: 400, headers: CORS_HEADERS });
    }
    if (!ALLOWED_ORIGINS.includes(targetUrl.origin)) {
      return new Response('Target not allowed', { status: 403, headers: CORS_HEADERS });
    }
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.delete('origin');
    headers.delete('referer');
    headers.delete('cookie');
    const upstream = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: request.body
    });
    const response = new Response(upstream.body, upstream);
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
      response.headers.set(key, value);
    }
    return response;
  }
};
