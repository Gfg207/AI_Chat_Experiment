const messagesEl = document.getElementById('messages');
const form = document.getElementById('chat-form');
const input = document.getElementById('message-input');
const sendButton = document.getElementById('send-button');
const resetButton = document.getElementById('reset-button');
const roundsSelect = document.getElementById('rounds');
const statusEl = document.getElementById('status');
const legendEl = document.getElementById('legend');

let busy = false;
let modelInfo = {};

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderLegend(models) {
  modelInfo = Object.fromEntries(models.map((m) => [m.id, m]));
  legendEl.innerHTML = models
    .map(
      (m) => `<span class="legend-chip ${m.configured ? '' : 'off'}">
        <span class="dot" style="background:${escapeHtml(m.color)}"></span>
        ${escapeHtml(m.name)}${m.configured ? '' : ' (brak klucza)'}
      </span>`
    )
    .join('');
}

function avatarTextFor(color) {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return '#fff';
  const n = parseInt(color.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#111' : '#fff';
}

function addMessage(msg) {
  if (document.getElementById(`msg-${msg.id}`)) return;

  const wrap = document.createElement('div');
  wrap.className = 'msg';
  wrap.id = `msg-${msg.id}`;

  if (msg.author === 'user') {
    wrap.classList.add('user');
    wrap.innerHTML = `
      <div class="meta"><span>${escapeHtml(msg.name)}</span></div>
      <div class="bubble">${escapeHtml(msg.text)}</div>`;
  } else if (msg.system) {
    wrap.classList.add('system');
    wrap.innerHTML = `<div class="bubble">${escapeHtml(msg.text)}</div>`;
  } else {
    if (msg.error) wrap.classList.add('error');
    const color = msg.color || '#6b7280';
    const initial = (msg.name || '?').trim().charAt(0).toUpperCase();
    const tint = /^#[0-9a-fA-F]{6}$/.test(color) ? color + '26' : '';
    const label = msg.error ? 'błąd' : '';
    wrap.innerHTML = `
      <div class="meta">
        <span class="avatar" style="background:${escapeHtml(color)};color:${avatarTextFor(color)}">${escapeHtml(initial)}</span>
        <span style="color:${escapeHtml(color)}">${escapeHtml(msg.name)}</span>
        ${label ? `<span>(${label})</span>` : ''}
      </div>
      <div class="bubble" style="border-left-color:${escapeHtml(color)};${tint ? `background:${tint};` : ''}">${escapeHtml(msg.text)}</div>`;
  }

  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderAll(messages) {
  messagesEl.innerHTML = '';
  messages.forEach(addMessage);
}

function setBusy(value) {
  busy = value;
  sendButton.disabled = busy;
  input.disabled = busy;
  statusEl.textContent = busy ? 'Modele myślą…' : '';
  if (!busy) input.focus();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = '';
  setBusy(true);
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, rounds: Number(roundsSelect.value) })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      statusEl.textContent = data.error || `Błąd serwera (${res.status})`;
      setBusy(false);
    }
  } catch {
    statusEl.textContent = 'Nie udało się połączyć z serwerem.';
    setBusy(false);
  }
});

resetButton.addEventListener('click', async () => {
  if (busy) return;
  await fetch('/api/reset', { method: 'POST' });
});

const source = new EventSource('/api/events');
source.addEventListener('history', (e) => {
  const { messages, busy: serverBusy } = JSON.parse(e.data);
  renderAll(messages);
  setBusy(serverBusy);
});
source.addEventListener('message', (e) => addMessage(JSON.parse(e.data)));
source.addEventListener('busy', (e) => setBusy(JSON.parse(e.data).busy));
source.onerror = () => {
  statusEl.textContent = 'Utracono połączenie z serwerem…';
};

fetch('/api/models')
  .then((res) => res.json())
  .then((data) => renderLegend(data.models));
