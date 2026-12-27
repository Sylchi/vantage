// Chat overlay state: persisted settings/geometry, OpenCode connection health,
// the active session and message polling. UI lives in ChatOverlay.svelte.
import { OpenCodeClient, normalizeBaseUrl, mapMessages, isTurnComplete, fetchAllMessages } from './opencode.js';
import { sleep } from './util.js';

const LS_KEY = 'vantage.chat.v2';

const DEFAULT_SETTINGS = {
  endpoint: 'http://127.0.0.1:4096',
  password: '',
  directory: '/home/ken/vantage',
  agent: '',
  model: '',
};

const DEFAULT_GEOMETRY = { x: null, y: null, w: 404, h: 566 };
const DEFAULT_BUBBLE = { x: null, y: null };

// Start collapsed as a chat-head bubble so the floating panel never covers the
// inspector or canvas before the user has chosen where they want it.
function defaultOpen() {
  return false;
}

function loadStored() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') return data;
  } catch {
    /* ignore corrupt storage */
  }
  return {};
}

function asObject(value) {
  return value && typeof value === 'object' ? value : {};
}

const stored = loadStored();
const storedSettings = asObject(stored.settings);
const storedGeometry = asObject(stored.geometry);
const storedBubble = asObject(stored.bubble);

function numOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

class ChatState {
  settings = $state({
    endpoint: typeof storedSettings.endpoint === 'string' ? storedSettings.endpoint : DEFAULT_SETTINGS.endpoint,
    password: typeof storedSettings.password === 'string' ? storedSettings.password : DEFAULT_SETTINGS.password,
    directory: typeof storedSettings.directory === 'string' ? storedSettings.directory : DEFAULT_SETTINGS.directory,
    agent: typeof storedSettings.agent === 'string' ? storedSettings.agent : DEFAULT_SETTINGS.agent,
    model: typeof storedSettings.model === 'string' ? storedSettings.model : DEFAULT_SETTINGS.model,
  });

  geometry = $state({
    x: storedGeometry.x === null || storedGeometry.x === undefined ? null : numOr(storedGeometry.x, null),
    y: storedGeometry.y === null || storedGeometry.y === undefined ? null : numOr(storedGeometry.y, null),
    w: numOr(storedGeometry.w, DEFAULT_GEOMETRY.w),
    h: numOr(storedGeometry.h, DEFAULT_GEOMETRY.h),
  });

  bubble = $state({
    x: storedBubble.x === null || storedBubble.x === undefined ? null : numOr(storedBubble.x, null),
    y: storedBubble.y === null || storedBubble.y === undefined ? null : numOr(storedBubble.y, null),
  });

  // Panel collapsed into the floating chat-head bubble?
  open = $state(typeof stored.open === 'boolean' ? stored.open : defaultOpen());

  // 'idle' | 'checking' | 'online' | 'offline' | 'auth'
  status = $state('idle');
  error = $state('');
  info = $state(null);
  agents = $state.raw([]);
  models = $state.raw([]);
  defaultModel = $state(null);

  sessionId = $state(typeof stored.sessionId === 'string' ? stored.sessionId : '');
  messages = $state.raw([]);
  busy = $state(false);
  sending = $state(false);
  notice = $state('');
  unread = $state(0);
  showSettings = $state(false);
  draft = $state('');

  _booted = false;
  _checking = false;
  _client = null;
  _clientKey = '';
  _pollGen = 0;
  _applied = {
    endpoint: normalizeBaseUrl(this.settings.endpoint),
    password: this.settings.password,
    directory: String(this.settings.directory || '').trim(),
    agent: String(this.settings.agent || '').trim(),
    model: String(this.settings.model || '').trim(),
  };

  // ───────────────────────────── persistence ─────────────────────────────
  persist() {
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          settings: {
            endpoint: this.settings.endpoint,
            password: this.settings.password,
            directory: this.settings.directory,
            agent: this.settings.agent,
            model: this.settings.model,
          },
          geometry: {
            x: this.geometry.x,
            y: this.geometry.y,
            w: this.geometry.w,
            h: this.geometry.h,
          },
          bubble: { x: this.bubble.x, y: this.bubble.y },
          open: this.open,
          sessionId: this.sessionId,
        }),
      );
    } catch {
      /* storage may be unavailable (private mode) */
    }
  }

  // ───────────────────────────── clients & meta ─────────────────────────────
  client() {
    const endpoint = normalizeBaseUrl(this.settings.endpoint);
    const key = `${endpoint}\u0000${this.settings.password}`;
    if (!this._client || this._clientKey !== key) {
      this._clientKey = key;
      this._client = new OpenCodeClient({ baseUrl: endpoint, password: this.settings.password });
    }
    return this._client;
  }

  selectedModel() {
    const val = String(this.settings.model || '').trim();
    if (!val) return null;
    const hit = this.models.find((m) => `${m.providerID}/${m.modelID || m.id}` === val);
    if (hit) return hit;
    const slash = val.indexOf('/');
    if (slash > 0) return { providerID: val.slice(0, slash), modelID: val.slice(slash + 1) };
    return { providerID: 'opencode', modelID: val };
  }

  get modelLabel() {
    const sel = this.selectedModel();
    if (sel) {
      const hit = this.models.find((m) => `${m.providerID}/${m.modelID || m.id}` === this.settings.model);
      const label = hit?.name || sel.modelID || sel.id;
      return label ? String(label) : '';
    }
    if (this.defaultModel?.name) return String(this.defaultModel.name);
    return '';
  }

  async loadMeta() {
    const c = this.client();
    const [agentsRes, modelsRes, defRes] = await Promise.allSettled([c.listAgents(), c.listModels(), c.defaultModel()]);
    if (agentsRes.status === 'fulfilled') {
      const list = agentsRes.value.filter((a) => a && a.id && !a.hidden && a.mode !== 'subagent');
      this.agents = list.length ? list : agentsRes.value.filter((a) => a && a.id && !a.hidden);
    }
    if (modelsRes.status === 'fulfilled') {
      this.models = modelsRes.value.filter((m) => m && (m.modelID || m.id) && m.providerID && (m.type === 'chat' || !m.type));
    }
    if (defRes.status === 'fulfilled') this.defaultModel = defRes.value || null;
  }

  async restoreSession() {
    if (!this.sessionId) return;
    const c = this.client();
    try {
      const raw = await fetchAllMessages(c, this.sessionId, { limit: 200 });
      this.messages = mapMessages(raw);
      this.busy = false;
      let lastUser = -1;
      for (let i = raw.length - 1; i >= 0; i--) {
        if (raw[i]?.type === 'user') {
          lastUser = i;
          break;
        }
      }
      if (lastUser >= 0 && !raw.slice(lastUser + 1).some((m) => m?.type === 'idle')) {
        const last = raw[raw.length - 1];
        const waiting = raw.length === lastUser + 1 || (last && last.type === 'assistant' && !last.time?.completed);
        if (waiting) {
          this.busy = true;
          this.startPolling(raw[lastUser].id || null);
        }
      }
    } catch (e) {
      if (e?.status === 404) {
        this.sessionId = '';
        this.messages = [];
        this.persist();
      }
    }
  }

  async checkHealth({ quiet = false } = {}) {
    if (this._checking) return this.status === 'online';
    if (!String(this.settings.endpoint || '').trim()) {
      this.status = 'offline';
      this.error = 'Set the URL of your OpenCode server in settings.';
      return false;
    }
    this._checking = true;
    if (!quiet) this.status = 'checking';
    this.error = '';
    try {
      const info = await this.client().info();
      this.info = info || null;
      this.status = 'online';
      await Promise.allSettled([this.loadMeta(), this.restoreSession()]);
      return true;
    } catch (e) {
      this.info = null;
      this.status = e?.type === 'auth' ? 'auth' : 'offline';
      this.error = e?.message || 'OpenCode is not reachable.';
      return false;
    } finally {
      this._checking = false;
    }
  }

  boot() {
    if (this._booted) return Promise.resolve(this.status === 'online');
    this._booted = true;
    return this.checkHealth();
  }

  async applySettings() {
    const next = {
      endpoint: normalizeBaseUrl(this.settings.endpoint) || DEFAULT_SETTINGS.endpoint,
      password: String(this.settings.password || ''),
      directory: String(this.settings.directory || '').trim(),
      agent: String(this.settings.agent || '').trim(),
      model: String(this.settings.model || '').trim(),
    };
    const changed = Object.keys(next).some((k) => next[k] !== this._applied[k]);
    this.settings = next;
    this._applied = next;

    if (changed) {
      this._pollGen += 1;
      this.sessionId = '';
      this.messages = [];
      this.busy = false;
      this.sending = false;
      this.notice = '';
      this.unread = 0;
      this.persist();
    }
    const ok = await this.checkHealth();
    if (ok) this.showSettings = false;
    return ok;
  }

  // ───────────────────────────── panel & chat ─────────────────────────────
  openPanel() {
    this.open = true;
    this.unread = 0;
    this.persist();
  }

  collapse() {
    this.open = false;
    this.persist();
  }

  toggle() {
    if (this.open) this.collapse();
    else this.openPanel();
  }

  askAbout(text) {
    this.openPanel();
    this.showSettings = false;
    this.draft = String(text || '');
    if (typeof window !== 'undefined') {
      setTimeout(() => window.dispatchEvent(new CustomEvent('vantage:focus-chat')), 40);
    }
  }

  async createSession(firstText = '') {
    const c = this.client();
    const title = String(firstText || '').replace(/\s+/g, ' ').trim().slice(0, 48) || 'Vantage chat';
    const directory = String(this.settings.directory || '').trim();
    const agent = String(this.settings.agent || '').trim();
    const s = await c.createSession({ title, directory, agent, model: this.selectedModel() });
    if (!s?.id) throw new Error('OpenCode did not return a session.');
    this.sessionId = s.id;
    this.persist();
    return s;
  }

  async send(text) {
    const value = String(text ?? '').trim();
    if (!value || this.sending || this.busy) return false;
    this.notice = '';
    if (this.status !== 'online') {
      const ok = await this.checkHealth();
      if (!ok) {
        this.notice = this.error || 'OpenCode is not reachable.';
        return false;
      }
    }
    this.sending = true;
    const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.messages = [...this.messages, { id: localId, role: 'user', text: value, time: Date.now(), pending: true }];
    let created = false;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!this.sessionId) {
          await this.createSession(value);
          created = true;
        }
        try {
          const queued = await this.client().prompt(this.sessionId, value);
          if (queued?.id) {
            this.messages = this.messages.map((m) => (m.id === localId ? { ...m, id: queued.id, pending: false } : m));
          }
          this.busy = true;
          this.startPolling(queued?.id || null);
          return true;
        } catch (e) {
          if (e?.status === 404 && !created && attempt === 0) {
            this.sessionId = '';
            this.persist();
            continue;
          }
          throw e;
        }
      }
      throw new Error('Could not start an OpenCode session.');
    } catch (e) {
      this.messages = this.messages.filter((m) => m.id !== localId);
      this.notice = e?.message || String(e || 'Something went wrong.');
      if (e?.type === 'auth') {
        this.status = 'auth';
        this.error = e.message;
      }
      return false;
    } finally {
      this.sending = false;
    }
  }

  startPolling(promptId) {
    const gen = ++this._pollGen;
    const c = this.client();
    const sid = this.sessionId;
    (async () => {
      let failures = 0;
      let polls = 0;
      let finished = false;
      while (gen === this._pollGen) {
        await sleep(650);
        if (gen !== this._pollGen) break;
        polls += 1;
        let raw;
        try {
          raw = await fetchAllMessages(c, sid, { limit: 200 });
          failures = 0;
        } catch (e) {
          if (e?.type === 'auth') {
            if (gen === this._pollGen) {
              this.status = 'auth';
              this.error = e.message;
              this.notice = e.message;
              this.busy = false;
            }
            break;
          }
          failures += 1;
          if (failures >= 8) {
            if (gen === this._pollGen) {
              this.notice = e?.message || 'Lost contact with OpenCode while waiting for the reply.';
              this.busy = false;
            }
            break;
          }
          await sleep(Math.min(3000, 600 * failures));
          continue;
        }
        if (gen !== this._pollGen) break;
        this.messages = mapMessages(raw);
        const hasPrompt = promptId
          ? raw.some((m) => m?.type === 'user' && m.id === promptId)
          : raw.some((m) => m?.type === 'user');
        if (hasPrompt && isTurnComplete(raw, promptId)) {
          finished = true;
          break;
        }
        // Safety valve: never poll forever if the server never records the turn.
        if (polls > 240) {
          if (gen === this._pollGen) {
            this.notice = 'OpenCode is still working — open the session on the server or send again once it settles.';
            this.busy = false;
            try {
              const again = await fetchAllMessages(c, sid, { limit: 200 });
              if (gen === this._pollGen) this.messages = mapMessages(again);
            } catch {
              /* ignore */
            }
          }
          break;
        }
      }
      if (gen === this._pollGen && finished) {
        this.busy = false;
        if (!this.open) this.unread = Math.min(99, this.unread + 1);
      }
    })();
  }

  async interrupt() {
    if (!this.sessionId) {
      this.busy = false;
      return;
    }
    const gen = ++this._pollGen;
    try {
      await this.client().interrupt(this.sessionId);
    } catch (e) {
      this.notice = e?.message || 'Could not stop the assistant.';
    }
    this.busy = false;
    try {
      const raw = await fetchAllMessages(this.client(), this.sessionId, { limit: 200 });
      if (gen === this._pollGen) this.messages = mapMessages(raw);
    } catch {
      /* ignore refresh errors */
    }
  }

  newChat() {
    this._pollGen += 1;
    this.busy = false;
    this.sending = false;
    this.sessionId = '';
    this.messages = [];
    this.notice = '';
    this.unread = 0;
    this.draft = '';
    this.persist();
  }

  dismissNotice() {
    this.notice = '';
  }
}

export const chat = new ChatState();
