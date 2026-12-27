// Minimal, dependency-free OpenCode HTTP client (v2 API).
// Docs: run `opencode serve --port 4096 --cors https://sylchi.github.io`
// Auth is HTTP Basic with username "opencode" and the server password.

export class OpenCodeError extends Error {
  constructor(message, { status = 0, type = 'error', cause } = {}) {
    super(message);
    this.name = 'OpenCodeError';
    this.status = status;
    this.type = type;
    if (cause !== undefined) this.cause = cause;
  }
}

export function normalizeBaseUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, '');
}

export function basicAuth(password) {
  const bytes = new TextEncoder().encode(`opencode:${password || ''}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

function extractError(data) {
  if (!data) return '';
  if (typeof data === 'string') return data.slice(0, 300);
  const e = data.error ?? data;
  if (typeof e === 'string') return e.slice(0, 300);
  if (e && typeof e === 'object') {
    if (typeof e.message === 'string' && e.message) return e.message.slice(0, 400);
    if (typeof data.message === 'string' && data.message) return data.message.slice(0, 400);
    if (typeof e.name === 'string') return e.name;
    if (typeof data._tag === 'string') return data._tag;
  }
  return '';
}

function friendlyNetworkError(baseUrl, cause) {
  const where = baseUrl || 'the server';
  if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') {
    return `OpenCode at ${where} did not answer in time.`;
  }
  return `Could not reach OpenCode at ${where}. Is the server running with CORS for this site?`;
}

export class OpenCodeClient {
  constructor({ baseUrl, password = '', fetchImpl = null } = {}) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.password = password || '';
    this._fetch = fetchImpl || ((url, init) => fetch(url, init));
  }

  async request(path, { method = 'GET', body, signal, timeoutMs = 20000 } = {}) {
    if (!this.baseUrl) throw new OpenCodeError('Set the OpenCode server URL first.', { type: 'config' });
    const headers = { Accept: 'application/json' };
    if (this.password) headers.Authorization = basicAuth(this.password);
    const init = { method, headers, cache: 'no-store' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    if (signal) init.signal = signal;
    else if (timeoutMs && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      try {
        init.signal = AbortSignal.timeout(timeoutMs);
      } catch {
        /* older runtimes: no timeout signal */
      }
    }

    let res;
    try {
      res = await this._fetch(this.baseUrl + path, init);
    } catch (e) {
      const type = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'network';
      throw new OpenCodeError(friendlyNetworkError(this.baseUrl, e), { type, cause: e });
    }

    let text = '';
    try {
      text = await res.text();
    } catch {
      text = '';
    }
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      const status = res.status;
      if (status === 401 || status === 403) {
        throw new OpenCodeError('The OpenCode server rejected that password.', { status, type: 'auth' });
      }
      const message = extractError(data) || `OpenCode returned HTTP ${status}.`;
      throw new OpenCodeError(message, { status, type: 'http' });
    }
    return data;
  }

  info() {
    return this.request('/api/info', { timeoutMs: 7000 });
  }

  async defaultModel() {
    const d = await this.request('/api/model/default');
    return d?.data || null;
  }

  async listAgents() {
    const d = await this.request('/api/agent');
    return Array.isArray(d?.data) ? d.data : [];
  }

  async listModels() {
    const d = await this.request('/api/model');
    if (Array.isArray(d?.data)) return d.data;
    if (Array.isArray(d?.data?.models)) return d.data.models;
    return [];
  }

  async createSession({ title = 'Vantage chat', directory = '', agent = '', model = null } = {}) {
    const body = { title };
    if (directory) body.location = { directory };
    if (agent) body.agent = agent;
    const modelId = model && (model.modelID || model.id);
    if (model && model.providerID && modelId) body.model = { id: modelId, providerID: model.providerID };
    const d = await this.request('/api/session', { method: 'POST', body });
    return d?.data || null;
  }

  async updateSession(id, patch) {
    const d = await this.request(`/api/session/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
    return d?.data || null;
  }

  async listSessions({ limit = 30 } = {}) {
    const q = new URLSearchParams({ limit: String(limit), order: 'desc', parentID: 'null' });
    const d = await this.request(`/api/session?${q.toString()}`);
    return Array.isArray(d?.data) ? d.data : [];
  }

  async listMessages(id, { order = 'asc', limit = 200 } = {}) {
    const q = new URLSearchParams({ order, limit: String(limit) });
    const d = await this.request(`/api/session/${encodeURIComponent(id)}/message?${q.toString()}`);
    if (!Array.isArray(d?.data)) return { messages: [], cursor: null };
    return { messages: d.data, cursor: d.cursor || null };
  }

  async prompt(id, text, extra = {}) {
    const d = await this.request(`/api/session/${encodeURIComponent(id)}/prompt`, {
      method: 'POST',
      body: { text, ...extra },
    });
    return d?.data || null;
  }

  async interrupt(id) {
    return this.request(`/api/session/${encodeURIComponent(id)}/interrupt`, { method: 'POST' });
  }
}

// ───────────────────────────── mapping helpers ─────────────────────────────

function compact(value, max = 4000) {
  if (value === undefined || value === null) return '';
  let text;
  if (typeof value === 'string') text = value;
  else {
    try {
      text = JSON.stringify(value, null, 2);
    } catch {
      text = String(value);
    }
  }
  return text.length > max ? `${text.slice(0, max)}\n…` : text;
}

function toolOutput(state) {
  if (!state) return '';
  if (Array.isArray(state.content)) {
    const text = state.content
      .map((c) => (typeof c === 'string' ? c : c?.type === 'text' ? c.text || '' : c?.text || ''))
      .filter(Boolean)
      .join('\n');
    if (text) return text;
  }
  if (typeof state.output === 'string') return state.output;
  if (typeof state.error === 'string') return state.error;
  if (state.error?.message) return String(state.error.message);
  return '';
}

export function toolSummary(name, input) {
  const i = input && typeof input === 'object' ? input : {};
  const raw =
    i.command ??
    i.filePath ??
    i.file_path ??
    i.path ??
    i.pattern ??
    i.url ??
    i.query ??
    i.description ??
    i.title ??
    i.prompt ??
    '';
  const text = typeof raw === 'string' ? raw : compact(raw, 160);
  return text.replace(/\s+/g, ' ').trim().slice(0, 140) || String(name || 'tool');
}

export function toolTone(status) {
  switch (status) {
    case 'completed':
      return 'ok';
    case 'error':
      return 'error';
    case 'running':
    case 'streaming':
      return 'running';
    default:
      return 'idle';
  }
}

function errorText(err) {
  if (!err) return '';
  if (typeof err === 'string') return err.slice(0, 500);
  const name = err.name || err.type || '';
  const msg = err.message || err.data?.message || '';
  if (name && msg) return `${name}: ${msg}`.slice(0, 600);
  return compact(err, 600);
}

/** Convert raw OpenCode session messages into display messages. */
export function mapMessages(raw) {
  const out = [];
  for (const m of Array.isArray(raw) ? raw : []) {
    if (!m || typeof m !== 'object') continue;
    if (m.type === 'user') {
      const text =
        typeof m.text === 'string'
          ? m.text
          : (Array.isArray(m.content) ? m.content : [])
              .filter((c) => c?.type === 'text')
              .map((c) => c.text || '')
              .join('\n');
      out.push({ id: String(m.id || `u-${out.length}`), role: 'user', text, time: m.time?.created || null });
      continue;
    }
    if (m.type !== 'assistant') continue;
    const parts = [];
    for (const p of Array.isArray(m.content) ? m.content : []) {
      if (!p || typeof p !== 'object') continue;
      if (p.type === 'text') {
        if (p.text) parts.push({ type: 'text', text: String(p.text) });
      } else if (p.type === 'reasoning') {
        const text = String(p.text || '');
        if (text) parts.push({ type: 'reasoning', text, done: !!p.time?.completed });
      } else if (p.type === 'tool') {
        const state = p.state && typeof p.state === 'object' ? p.state : {};
        const status = state.status || 'running';
        parts.push({
          type: 'tool',
          id: String(p.id || ''),
          name: String(p.name || 'tool'),
          status,
          tone: toolTone(status),
          summary: toolSummary(p.name, state.input),
          input: compact(state.input, 3000),
          output: compact(toolOutput(state), 9000),
          error: status === 'error' ? compact(state.error || toolOutput(state) || 'Tool failed', 1200) : '',
        });
      }
    }
    const text = parts
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join('\n\n');
    const error = m.error ? errorText(m.error) : '';
    if (!parts.length && !error && !m.time?.completed) continue;
    out.push({
      id: String(m.id || `a-${out.length}`),
      role: 'assistant',
      parts,
      text,
      error,
      completed: !!m.time?.completed,
      finish: m.finish || null,
      model: m.model ? [m.model.providerID, m.model.modelID].filter(Boolean).join('/') : '',
      time: m.time?.created || null,
    });
  }
  return out;
}

/**
 * Has the assistant finished answering the user message `promptId`?
 * OpenCode appends an `idle` message after each turn; wait until it follows
 * the prompt in question so earlier idle messages aren't mistaken for this one.
 */
export function isTurnComplete(raw, promptId) {
  const arr = Array.isArray(raw) ? raw : [];
  let idx = -1;
  if (promptId) {
    idx = arr.findIndex((m) => m && m.id === promptId && m.type === 'user');
    if (idx < 0) return false;
  } else {
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i]?.type === 'user') {
        idx = i;
        break;
      }
    }
  }
  if (idx < 0) return false;
  for (let i = idx + 1; i < arr.length; i++) {
    if (arr[i]?.type === 'idle') return true;
  }
  return false;
}

export function mapSession(s) {
  if (!s || typeof s !== 'object') return null;
  const created = Number(s.time?.created) || 0;
  const updated = Number(s.time?.updated) || created;
  return {
    id: String(s.id || ''),
    title: String(s.title || 'Untitled chat'),
    updated,
    created,
    directory: s.location?.directory || '',
    busy: !!s.time?.busy && !s.time?.idle,
  };
}

export async function fetchAllMessages(client, sessionId, { limit = 200 } = {}) {
  const first = await client.listMessages(sessionId, { order: 'asc', limit });
  if (!first.cursor?.next) return first.messages;
  const all = [...first.messages];
  let cursor = first.cursor.next;
  for (let page = 0; page < 8 && cursor; page++) {
    const q = new URLSearchParams({ limit: String(limit), cursor: String(cursor) });
    const d = await client.request(`/api/session/${encodeURIComponent(sessionId)}/message?${q.toString()}`);
    if (!Array.isArray(d?.data) || !d.data.length) break;
    all.push(...d.data);
    cursor = d.cursor?.next || null;
  }
  return all;
}
