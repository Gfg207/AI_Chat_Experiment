const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'models.json'), 'utf8'));
const PORT = Number(process.env.PORT || CONFIG.port || 3000);
const HOST = '127.0.0.1';
const REQUEST_TIMEOUT_MS = 90_000;
const HISTORY_LIMIT = 60;

loadEnv(path.join(ROOT, '.env'));

const transcript = [];
const sseClients = new Set();
let busy = false;

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}

function apiKeyFor(model) {
  return model.apiKeyEnv ? (process.env[model.apiKeyEnv] || '').trim() : '';
}

function systemPromptFor(model) {
  return [
    `Jesteś ${model.name}, jednym z kilku niezależnych asystentów AI w grupowym czacie.`,
    'Użytkownik pisze do was wszystkich jednocześnie i widzi każdą wypowiedź.',
    'Odpowiadaj po polsku, zwięźle (maksymalnie 4 zdania).',
    'Możesz odnosić się do wypowiedzi innych uczestników, zgadzać się z nimi lub kwestionować je.',
    'Nie udawaj użytkownika i nie pisz w cudzych imionach.'
  ].join(' ');
}

function transcriptMessagesFor(model) {
  const messages = [];
  for (const entry of transcript) {
    if (entry.skipped) continue;
    if (entry.author === 'user') {
      messages.push({ role: 'user', content: entry.text });
    } else if (entry.author === model.id) {
      messages.push({ role: 'assistant', content: entry.text });
    } else {
      messages.push({ role: 'user', content: `${entry.name}: ${entry.text}` });
    }
  }
  return messages.slice(-HISTORY_LIMIT);
}

function anthropicMessagesFor(model) {
  const messages = [];
  for (const entry of transcript) {
    if (entry.skipped) continue;
    if (entry.author === 'user' || entry.author === model.id) {
      const role = entry.author === model.id ? 'assistant' : 'user';
      const content = entry.author === 'user' ? entry.text : `${entry.name}: ${entry.text}`;
      const last = messages[messages.length - 1];
      if (last && last.role === role) {
        last.content += `\n\n${content}`;
      } else {
        messages.push({ role, content });
      }
    } else {
      const last = messages[messages.length - 1];
      if (last && last.role === 'user') {
        last.content += `\n\n${entry.name}: ${entry.text}`;
      } else {
        messages.push({ role: 'user', content: `${entry.name}: ${entry.text}` });
      }
    }
  }
  return messages.slice(-HISTORY_LIMIT);
}

function googleContentsFor(model) {
  const contents = [];
  for (const entry of transcript.slice(-HISTORY_LIMIT)) {
    if (entry.skipped) continue;
    if (entry.author === 'user') {
      contents.push({ role: 'user', parts: [{ text: entry.text }] });
    } else if (entry.author === model.id) {
      contents.push({ role: 'model', parts: [{ text: entry.text }] });
    } else {
      contents.push({ role: 'user', parts: [{ text: `${entry.name}: ${entry.text}` }] });
    }
  }
  return contents;
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiCompatible(model, messages) {
  const res = await fetchWithTimeout(`${model.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKeyFor(model) ? { Authorization: `Bearer ${apiKeyFor(model)}` } : {})
    },
    body: JSON.stringify({
      model: model.model,
      messages,
      temperature: model.temperature ?? 0.8,
      max_tokens: model.maxTokens ?? 500
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Pusta odpowiedź od dostawcy');
  return text.trim();
}

async function callAnthropic(model, messages) {
  const res = await fetchWithTimeout(`${model.baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKeyFor(model),
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: model.model,
      system: systemPromptFor(model),
      messages,
      max_tokens: model.maxTokens ?? 500,
      temperature: model.temperature ?? 0.8
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
  const text = data.content?.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  if (!text) throw new Error('Pusta odpowiedź od dostawcy');
  return text.trim();
}

async function callGoogle(model, contents) {
  const res = await fetchWithTimeout(
    `${model.baseUrl}/v1beta/models/${encodeURIComponent(model.model)}:generateContent?key=${encodeURIComponent(apiKeyFor(model))}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPromptFor(model) }] },
        contents,
        generationConfig: {
          temperature: model.temperature ?? 0.8,
          maxOutputTokens: model.maxTokens ?? 500
        }
      })
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('\n');
  if (!text) throw new Error('Pusta odpowiedź od dostawcy');
  return text.trim();
}

async function callModel(model) {
  if (!apiKeyFor(model) && model.apiKeyEnv) {
    throw new Error(`Brak klucza API (${model.apiKeyEnv})`);
  }
  if (model.provider === 'openai') {
    return callOpenAiCompatible(model, [
      { role: 'system', content: systemPromptFor(model) },
      ...transcriptMessagesFor(model)
    ]);
  }
  if (model.provider === 'anthropic') {
    return callAnthropic(model, anthropicMessagesFor(model));
  }
  if (model.provider === 'google') {
    return callGoogle(model, googleContentsFor(model));
  }
  throw new Error(`Nieznany dostawca: ${model.provider}`);
}

function makeEntry(fields) {
  return {
    id: crypto.randomUUID(),
    ts: Date.now(),
    ...fields
  };
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function addEntry(fields) {
  const entry = makeEntry(fields);
  transcript.push(entry);
  broadcast('message', entry);
  return entry;
}

async function runDiscussion(totalRounds) {
  for (let round = 0; round < totalRounds; round++) {
    if (round > 0) {
      addEntry({
        author: 'system',
        name: 'Runda dyskusji',
        text: `Runda ${round} z ${totalRounds - 1}`,
        system: true
      });
    }
    const results = await Promise.allSettled(CONFIG.models.map((model) => callModel(model)));
    results.forEach((result, i) => {
      const model = CONFIG.models[i];
      if (result.status === 'fulfilled') {
        addEntry({ author: model.id, name: model.name, text: result.value, color: model.color });
      } else {
        const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
        addEntry({ author: model.id, name: model.name, text: reason, error: true, color: model.color });
      }
    });
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  const safePath = path.normalize(urlPath).replace(/^([/\\]|\.\.)+/, '');
  const filePath = path.join(ROOT, 'public', safePath || 'index.html');
  if (!filePath.startsWith(path.join(ROOT, 'public'))) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png'
  };
  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });
    res.write(`event: history\ndata: ${JSON.stringify({ messages: transcript, busy })}\n\n`);
    res.write(`event: busy\ndata: ${JSON.stringify({ busy })}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/models') {
    sendJson(res, 200, {
      models: CONFIG.models.map(({ id, name, color, apiKeyEnv }) => ({
        id,
        name,
        color,
        configured: !apiKeyEnv || Boolean(apiKeyFor({ apiKeyEnv }))
      }))
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/chat') {
    if (busy) {
      sendJson(res, 409, { error: 'Rozmowa trwa, poczekaj na jej koniec.' });
      return;
    }
    const body = await readBody(req);
    const text = String(body.message || '').trim();
    if (!text) {
      sendJson(res, 400, { error: 'Wiadomość jest pusta.' });
      return;
    }
    const rounds = Math.min(Math.max(Number(body.rounds ?? 1), 1), 4);
    busy = true;
    broadcast('busy', { busy: true });
    addEntry({ author: 'user', name: 'Ty', text });
    sendJson(res, 200, { ok: true });
    try {
      await runDiscussion(rounds);
    } finally {
      busy = false;
      broadcast('busy', { busy: false });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/reset') {
    if (busy) {
      sendJson(res, 409, { error: 'Nie można wyczyścić czatu w trakcie rozmowy.' });
      return;
    }
    transcript.length = 0;
    broadcast('history', { messages: [] });
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/' || !url.pathname.startsWith('/api/'))) {
    serveStatic(req, res, url.pathname);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`AI Chat Experiment działa na http://${HOST}:${PORT}`);
});
