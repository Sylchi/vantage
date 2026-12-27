import { getCookie, setCookie, deleteCookie } from './cookies.js';
import { gh, ghUser, ghRepo, ghCommits } from './github.js';
import { GitHubFS, VirtualFS, readJSON } from './fs.js';
import { demoSnapshot, DEMO_FILES } from './demoWorld.js';
import { buildDefaultGraph } from './defaultGraph.js';
import {
  COOKIE_BRANCH,
  COOKIE_TOKEN,
  COOKIE_WORKSPACE,
  DEFAULT_MOUNTS,
  GRAPH_PATH,
  MOUNTS_PATH,
  SNAPSHOT_PATH,
  WORKSPACE,
} from './config.js';
import { getNodeDef, defaultConfig } from './nodeDefs.js';
import { uid, parseError } from './util.js';
import { flowBridge } from './bridge.js';
import { wm } from './wm.svelte.js';

const LS_DEMO_GRAPH = 'vantage.demo.graph.v2';
const LS_DEMO_MOUNTS = 'vantage.demo.mounts.v2';

function splitRepo(full) {
  const m = String(full || '').trim().match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? { owner: m[1], name: m[2] } : null;
}

function cleanBranch(branch) {
  const b = String(branch || '').trim().replace(/[^a-zA-Z0-9._/-]/g, '');
  return b || 'main';
}

export function freshRuntime() {
  return {
    status: 'idle', // idle | running | ok | error
    output: undefined,
    input: undefined,
    error: null,
    lastRun: null,
    durationMs: null,
    logs: [],
  };
}

export function normalizeMounts(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!m || typeof m !== 'object') continue;
    const name = String(m.name || '').trim().replace(/[^a-zA-Z0-9._-]/g, '');
    const repo = String(m.repo || '').trim();
    if (!name || !repo) continue;
    if (repo !== '__demo__' && !/^[\w.-]+\/[\w.-]+$/.test(repo)) continue;
    if (out.some((x) => x.name === name)) continue;
    const branch = String(m.branch || 'main').trim().replace(/[^a-zA-Z0-9._/-]/g, '') || 'main';
    out.push({ name, repo, branch });
  }
  return out;
}

function normalizeNode(n) {
  const kind = n?.data?.kind;
  const def = getNodeDef(kind);
  if (!def) return null;
  const rawConfig = n.data.config && typeof n.data.config === 'object' ? n.data.config : {};
  const config = { ...defaultConfig(def), ...rawConfig };
  for (const f of def.fields) {
    if (f.type === 'number' && config[f.key] !== '' && config[f.key] !== null && config[f.key] !== undefined) {
      const num = Number(config[f.key]);
      if (Number.isFinite(num)) config[f.key] = num;
    }
  }
  const mode = ['flow', 'auto', 'manual'].includes(n.data.mode) ? n.data.mode : def.mode;
  const interval = Math.max(1, Math.round(Number(n.data.interval ?? def.interval) || def.interval || 30));
  return {
    id: String(n.id),
    type: 'vantage',
    position: { x: Number(n.position?.x) || 0, y: Number(n.position?.y) || 0 },
    data: {
      kind,
      label: String(n.data.label || def.title).slice(0, 80),
      config,
      mode,
      interval,
    },
  };
}

export function normalizeGraph(raw) {
  if (!raw || !Array.isArray(raw.nodes)) return null;
  const nodes = raw.nodes.map(normalizeNode).filter(Boolean);
  const ids = new Set(nodes.map((n) => n.id));
  const seen = new Set();
  const edges = [];
  for (const e of Array.isArray(raw.edges) ? raw.edges : []) {
    if (!e || !ids.has(e.source) || !ids.has(e.target) || e.source === e.target) continue;
    const key = `${e.source}>${e.target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({
      id: String(e.id || uid('e')),
      source: String(e.source),
      target: String(e.target),
      sourceHandle: 'out',
      targetHandle: 'in',
    });
  }
  return { version: 1, name: String(raw.name || 'Home lab'), nodes, edges };
}

function mapGitHubError(e) {
  if (!e) return 'Something went wrong';
  const status = e.status;
  if (status === 401) return 'GitHub rejected the token (401). It may have expired — create a new one.';
  if (status === 403) {
    if (/rate limit/i.test(e.message)) return 'GitHub rate limit reached. Connect a token for 5,000 requests/hour.';
    return `${e.message}. The token needs repository Contents access (read & write).`;
  }
  if (status === 404) return 'Repository not found, or the token does not have access to it.';
  return e.message || String(e);
}

class AppState {
  booted = $state(false);
  booting = $state(true);
  mode = $state('demo'); // 'demo' | 'public'
  authed = $state(false);
  connecting = $state(false);
  connectError = $state('');
  user = $state(null);
  repoInfo = $state(null);
  mounts = $state.raw([{ name: 'home', repo: '__demo__', branch: 'local' }]);
  workspaceRepo = $state(WORKSPACE.repo);
  workspaceBranch = $state(WORKSPACE.branch);
  token = '';

  graphName = $state('Home lab');
  graphEpoch = $state(0);
  nodes = $state.raw([]);
  edges = $state.raw([]);
  runtime = $state({});
  selectedId = $state(null);

  // The shell layout (view, inspector, sidebar) is owned by the window manager;
  // these accessors keep the rest of the app's API unchanged.
  get view() {
    return wm.view;
  }
  set view(next) {
    wm.setView(next);
  }
  world = $state({ snapshot: null, source: 'demo', loading: false, error: null, loadedAt: null });
  worldFocus = $state(null);
  save = $state({ state: 'idle', at: null, error: '', commit: null });
  commits = $state.raw([]);

  paletteOpen = $state(false);
  connectOpen = $state(false);
  mountsOpen = $state(false);
  get sidebarOpen() {
    return wm.wins.sidebar.open;
  }
  set sidebarOpen(open) {
    wm.setOpen('sidebar', !!open);
  }
  get inspectorOpen() {
    return wm.wins.inspector.open;
  }
  set inspectorOpen(open) {
    wm.setOpen('inspector', !!open);
  }
  filesTarget = $state(null);
  toasts = $state([]);
  offline = $state(false);
  bootNote = $state('');

  _saveTimer = null;
  _saving = false;
  _savePending = false;
  _graphDirty = false;
  _readonlyWarned = false;
  _toastSeq = 0;
  _listenersBound = false;

  get isLive() {
    return this.mode === 'public';
  }

  get canWrite() {
    return this.mode === 'demo' || this.authed;
  }

  get workspaceLabel() {
    return this.mode === 'demo' ? 'demo disk' : this.workspaceRepo;
  }

  get anchor() {
    const parts = splitRepo(this.workspaceRepo) || splitRepo(WORKSPACE.repo);
    return { owner: parts.owner, name: parts.name, branch: this.workspaceBranch || WORKSPACE.branch };
  }

  // ───────────────────────────── boot & workspace ─────────────────────────────
  async boot() {
    this.booting = true;
    this.offline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (!this._listenersBound && typeof window !== 'undefined') {
      this._listenersBound = true;
      window.addEventListener('online', () => {
        this.offline = false;
        this.toast('Back online', 'success', 2200);
      });
      window.addEventListener('offline', () => {
        this.offline = true;
        this.toast('Offline — the graph keeps running locally', 'warn', 3000);
      });
    }

    let token = '';
    try {
      token = getCookie(COOKIE_TOKEN) || '';
      const ws = getCookie(COOKIE_WORKSPACE);
      if (splitRepo(ws)) this.workspaceRepo = ws;
      const br = getCookie(COOKIE_BRANCH);
      if (br) this.workspaceBranch = cleanBranch(br);
    } catch {
      token = '';
    }

    let loaded = false;
    try {
      loaded = await this.loadWorkspace({ token, keepGraph: false, silent: true });
    } catch (e) {
      this.bootNote = mapGitHubError(e);
    }
    if (!loaded) {
      this.loadDemo();
      if (token) {
        this.toast('Could not open the workspace repo — running on the demo disk', 'warn', 4500);
      }
    }
    this.booted = true;
    this.booting = false;
  }

  async loadWorkspace({ token = '', keepGraph = false, silent = false, workspace, branch } = {}) {
    const parts = splitRepo(workspace || this.workspaceRepo) || splitRepo(WORKSPACE.repo);
    const wsRepo = `${parts.owner}/${parts.name}`;
    const wsBranch = cleanBranch(branch || this.workspaceBranch);
    let info;
    try {
      info = await ghRepo(token || undefined, parts.owner, parts.name);
    } catch (e) {
      if (!silent) this.toast(mapGitHubError(e), 'error');
      return false;
    }
    if (!info || !info.full_name) return false;

    let effectiveToken = token || '';
    let user = null;
    if (effectiveToken) {
      try {
        user = await ghUser(effectiveToken);
      } catch (e) {
        if (e.status === 401) {
          deleteCookie(COOKIE_TOKEN);
          effectiveToken = '';
          if (!silent) this.toast('GitHub token was rejected — signed out', 'warn');
        } else {
          if (!silent) this.toast(mapGitHubError(e), 'error');
          return false;
        }
      }
    }

    this.token = effectiveToken;
    this.authed = !!user;
    this.user = user ? { login: user.login, name: user.name || user.login, avatar_url: user.avatar_url } : null;
    this.workspaceRepo = wsRepo;
    this.workspaceBranch = wsBranch;
    this.repoInfo = {
      fullName: info.full_name,
      description: info.description || '',
      private: !!info.private,
      htmlUrl: info.html_url,
      defaultBranch: info.default_branch,
      stars: info.stargazers_count ?? 0,
      permissions: info.permissions || null,
    };
    this.mode = 'public';

    const anchorFS = this.anchorFS();
    const [graphData, mountsData, snapshotData] = await Promise.all([
      readJSON(anchorFS, GRAPH_PATH).catch(() => null),
      readJSON(anchorFS, MOUNTS_PATH).catch(() => null),
      readJSON(anchorFS, SNAPSHOT_PATH).catch(() => null),
    ]);

    // Mounts: repo file → defaults, with the anchor forced to the workspace repo.
    // A mounts.json is authoritative for every mount except /home.
    let mounts = mountsData && Array.isArray(mountsData.mounts) ? normalizeMounts(mountsData.mounts) : null;
    if (!mounts) {
      mounts = normalizeMounts(DEFAULT_MOUNTS).filter((m) => m.name !== 'home');
      // Don't mount the same repo twice when the workspace itself is the app repo.
      mounts = mounts.filter((m) => !(m.name === 'vantage' && m.repo === wsRepo));
    }
    mounts = mounts.filter((m) => m.name !== 'home');
    mounts.unshift({ name: 'home', repo: wsRepo, branch: wsBranch });
    // de-dup names
    const seenNames = new Set();
    this.mounts = mounts.filter((m) => (seenNames.has(m.name) ? false : (seenNames.add(m.name), true)));

    const snapshot = snapshotData && typeof snapshotData === 'object' ? snapshotData : null;
    this.world = {
      snapshot,
      source: snapshot ? 'repo' : 'none',
      loading: false,
      error: null,
      loadedAt: Date.now(),
    };

    if (!keepGraph) {
      const normalized = graphData ? normalizeGraph(graphData) : null;
      this.applyGraph(normalized || buildDefaultGraph());
      this._graphDirty = !normalized;
    } else {
      this._graphDirty = true;
    }

    this.save = this.authed
      ? { state: 'saved', at: Date.now(), error: '', commit: null }
      : { state: 'readonly', at: null, error: '', commit: null };
    this._readonlyWarned = !this.authed ? true : false;

    if (this.authed) {
      if (!graphData) await this.flushSave();
      if (!mountsData) await this.applyMounts(this.mounts);
      this.refreshCommits();
    } else {
      this.commits = [];
    }
    return true;
  }

  loadDemo() {
    this.mode = 'demo';
    this.authed = false;
    this.user = null;
    this.token = '';
    this.repoInfo = null;

    let extras = [];
    try {
      const raw = localStorage.getItem(LS_DEMO_MOUNTS);
      if (raw) extras = normalizeMounts(JSON.parse(raw)).filter((m) => m.repo !== '__demo__' && m.name !== 'home');
    } catch {
      extras = [];
    }
    this.mounts = [{ name: 'home', repo: '__demo__', branch: 'local' }, ...extras];

    this.world = {
      snapshot: demoSnapshot(),
      source: 'demo',
      loading: false,
      error: null,
      loadedAt: Date.now(),
    };

    let graph = null;
    try {
      const raw = localStorage.getItem(LS_DEMO_GRAPH);
      if (raw) graph = normalizeGraph(JSON.parse(raw));
    } catch {
      graph = null;
    }
    this.applyGraph(graph || buildDefaultGraph());
    this.commits = [];
    this.save = { state: 'local', at: null, error: '', commit: null };
    this._graphDirty = false;
  }

  anchorFS() {
    return new GitHubFS({
      token: this.token || '',
      owner: this.anchor.owner,
      name: this.anchor.name,
      branch: this.anchor.branch,
    });
  }

  getFS() {
    return new VirtualFS({ mounts: this.mounts, token: this.token, anchorName: 'home' });
  }

  applyGraph(rawGraph) {
    const normalized = normalizeGraph(rawGraph) || buildDefaultGraph();
    this.graphName = normalized.name || 'Home lab';
    this.nodes = normalized.nodes.map((n) => ({ ...n, position: { ...n.position }, data: { ...n.data, config: { ...n.data.config } } }));
    this.edges = normalized.edges.map((e) => ({ ...e }));
    const rt = {};
    for (const n of normalized.nodes) rt[n.id] = freshRuntime();
    // Preserve runtime for same-id nodes if the graph is reloaded in place? No: fresh runs on load.
    this.runtime = rt;
    this.selectedId = null;
    this.inspectorOpen = false;
    this.graphEpoch++;
  }

  serializeGraph() {
    return {
      version: 1,
      name: this.graphName,
      nodes: this.nodes.map((n) => ({
        id: n.id,
        type: 'vantage',
        position: { x: Math.round(n.position?.x ?? 0), y: Math.round(n.position?.y ?? 0) },
        data: {
          kind: n.data.kind,
          label: n.data.label,
          config: { ...n.data.config },
          mode: n.data.mode,
          interval: n.data.interval,
        },
      })),
      edges: this.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: 'out',
        targetHandle: 'in',
      })),
    };
  }

  // ───────────────────────────── auth ─────────────────────────────
  async connect(tokenInput, { workspace, branch } = {}) {
    const token = String(tokenInput || '').trim();
    if (!token) {
      this.connectError = 'Paste a GitHub token first.';
      return false;
    }
    const parts = splitRepo(workspace || this.workspaceRepo) || splitRepo(WORKSPACE.repo);
    const nextRepo = `${parts.owner}/${parts.name}`;
    const nextBranch = cleanBranch(branch || this.workspaceBranch);
    const currentRepo = this.workspaceRepo;
    const currentBranch = this.workspaceBranch;
    const switching = this.mode === 'public' && (nextRepo !== currentRepo || nextBranch !== currentBranch);

    this.connecting = true;
    this.connectError = '';
    try {
      const user = await ghUser(token);
      let info;
      try {
        info = await ghRepo(token, parts.owner, parts.name);
      } catch (e) {
        if (e.status === 404) throw new Error(`${nextRepo} was not found, or this token can't see it. Create the repo first (or fix the name).`);
        if (e.status === 403) throw new Error(`This token can't read ${nextRepo}. Give it Contents: read & write on that repo.`);
        throw e;
      }
      if (info.permissions && info.permissions.push === false) {
        throw new Error(`This token can't write to ${nextRepo}. Give it Contents: read & write on that repo.`);
      }
      setCookie(COOKIE_TOKEN, token, 30);
      setCookie(COOKIE_WORKSPACE, nextRepo, 365);
      setCookie(COOKIE_BRANCH, nextBranch, 365);
      this.token = token;
      this.user = { login: user.login, name: user.name || user.login, avatar_url: user.avatar_url };
      this.authed = true;
      this._readonlyWarned = false;
      this.repoInfo = { ...(this.repoInfo || {}), permissions: info.permissions || null };

      if (this.mode === 'demo' || switching) {
        const ok = await this.loadWorkspace({ token, keepGraph: false, silent: false, workspace: nextRepo, branch: nextBranch });
        if (!ok) {
          this.connecting = false;
          this.connectError = `Signed in, but ${nextRepo}@${nextBranch} could not be opened. Check the repo and branch names.`;
          this.workspaceRepo = currentRepo;
          this.workspaceBranch = currentBranch;
          setCookie(COOKIE_WORKSPACE, currentRepo, 365);
          setCookie(COOKIE_BRANCH, currentBranch, 365);
          return false;
        }
      } else {
        // Keep in-memory edits made while read-only, and commit them now.
        if (this._graphDirty) {
          await this.flushSave();
        } else {
          this.save = { state: 'saved', at: Date.now(), error: '', commit: null };
        }
        this.refreshCommits();
      }
      this.connecting = false;
      this.connectOpen = false;
      this.toast(`Connected as @${user.login} — edits now commit to ${this.workspaceRepo}`, 'success');
      return true;
    } catch (e) {
      this.connecting = false;
      this.connectError = mapGitHubError(e);
      return false;
    }
  }

  async disconnect() {
    deleteCookie(COOKIE_TOKEN);
    this.token = '';
    this.user = null;
    this.authed = false;
    if (this.mode === 'public') {
      const ok = await this.loadWorkspace({ token: '', keepGraph: false, silent: true }).catch(() => false);
      if (ok) {
        this._readonlyWarned = true;
        this.save = { state: 'readonly', at: null, error: '', commit: null };
      }
    } else {
      this.save = { state: 'local', at: Date.now(), error: '', commit: null };
    }
    this.toast('Signed out — workspace is read-only now', 'info');
  }

  requireWrite(message = 'Connect a GitHub token to save changes') {
    if (this.canWrite) return true;
    this.connectError = '';
    this.connectOpen = true;
    this.toast(message, 'info', 3600);
    return false;
  }

  // ───────────────────────────── saving ─────────────────────────────
  scheduleSave() {
    if (!this.booted) return;
    this._graphDirty = true;
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this.flushSave();
    }, 1100);
  }

  async flushSave() {
    if (this.mode === 'demo') {
      try {
        localStorage.setItem(LS_DEMO_GRAPH, JSON.stringify(this.serializeGraph()));
        this.save = { state: 'local', at: Date.now(), error: '', commit: null };
        this._graphDirty = false;
      } catch (e) {
        this.save = { state: 'error', at: Date.now(), error: parseError(e), commit: null };
      }
      return;
    }
    if (!this.authed) {
      this.save = { state: 'readonly', at: null, error: '', commit: null };
      if (!this._readonlyWarned) {
        this._readonlyWarned = true;
        this.toast('Read-only workspace — connect a GitHub token to save edits', 'info', 4800);
      }
      return;
    }
    if (this._saving) {
      this._savePending = true;
      return;
    }
    this._saving = true;
    this.save = { ...this.save, state: 'saving', error: '' };
    try {
      const res = await this.anchorFS().writeFile(GRAPH_PATH, JSON.stringify(this.serializeGraph(), null, 2) + '\n', 'vantage: save graph');
      this._graphDirty = false;
      this.save = { state: 'saved', at: Date.now(), error: '', commit: res.commit || null };
      this.refreshCommits();
    } catch (e) {
      this.save = { state: 'error', at: Date.now(), error: mapGitHubError(e), commit: null };
      this.toast(`Save failed: ${mapGitHubError(e)}`, 'error', 5000);
    } finally {
      this._saving = false;
      if (this._savePending) {
        this._savePending = false;
        this.scheduleSave();
      }
    }
  }

  async saveNow() {
    if (!this.requireWrite('Connect a GitHub token to commit the graph')) return;
    clearTimeout(this._saveTimer);
    this._graphDirty = true;
    await this.flushSave();
    if (this.save.state === 'saved' || this.save.state === 'local') this.toast('Saved', 'success', 1800);
  }

  async refreshCommits() {
    if (!this.authed || this.mode !== 'public') return;
    try {
      const list = await ghCommits(this.token, this.anchor.owner, this.anchor.name, this.anchor.branch, 8);
      this.commits = (Array.isArray(list) ? list : []).map((c) => ({
        sha: String(c.sha || '').slice(0, 7),
        fullSha: c.sha,
        message: String(c.commit?.message || '').split('\n')[0],
        author: c.commit?.author?.name || c.author?.login || 'unknown',
        date: c.commit?.author?.date || null,
      }));
    } catch {
      /* history is a nice-to-have */
    }
  }

  // ───────────────────────────── world ─────────────────────────────
  async refreshWorld() {
    this.world.loading = true;
    try {
      if (this.mode === 'demo') {
        this.world = { snapshot: demoSnapshot(), source: 'demo', loading: false, error: null, loadedAt: Date.now() };
        return true;
      }
      const data = await readJSON(this.anchorFS(), SNAPSHOT_PATH).catch((e) => {
        throw e;
      });
      const snapshot = data && typeof data === 'object' ? data : null;
      this.world = { snapshot, source: snapshot ? 'repo' : 'none', loading: false, error: null, loadedAt: Date.now() };
      if (!snapshot) this.toast(`No ${SNAPSHOT_PATH} in ${this.workspaceRepo} yet — run the collector agent`, 'info', 4200);
      return true;
    } catch (e) {
      this.world = { ...this.world, loading: false, error: mapGitHubError(e) };
      this.toast(`Could not load world snapshot: ${mapGitHubError(e)}`, 'error');
      return false;
    }
  }

  latestOutput(kind) {
    for (const n of this.nodes) {
      if (n.data.kind !== kind) continue;
      const rt = this.runtime[n.id];
      if (rt && rt.output !== undefined && rt.status !== 'error') return rt.output;
    }
    return null;
  }

  // ───────────────────────────── graph editing ─────────────────────────────
  nextPosition() {
    const center = flowBridge.getCenter ? flowBridge.getCenter() : null;
    const stagger = (this.nodes.length % 5) * 22;
    if (center) return { x: Math.round(center.x - 132 + stagger), y: Math.round(center.y - 62 + stagger) };
    return { x: 80 + (this.nodes.length % 4) * 330 + stagger, y: 60 + Math.floor(this.nodes.length / 4) * 190 + stagger };
  }

  addNode(kind, position) {
    const def = getNodeDef(kind);
    if (!def) return null;
    const id = uid('n');
    const node = {
      id,
      type: 'vantage',
      position: position || this.nextPosition(),
      data: {
        kind,
        label: def.title,
        config: defaultConfig(def),
        mode: def.mode,
        interval: def.interval || 30,
      },
    };
    this.nodes = [...this.nodes, node];
    this.runtime = { ...this.runtime, [id]: freshRuntime() };
    this.selectedId = id;
    this.inspectorOpen = true;
    this.view = 'graph';
    this.scheduleSave();
    return id;
  }

  patchNode(id, patch, { save = true } = {}) {
    let changed = false;
    this.nodes = this.nodes.map((n) => {
      if (n.id !== id) return n;
      changed = true;
      return { ...n, data: { ...n.data, ...patch } };
    });
    if (changed && save) this.scheduleSave();
    return changed;
  }

  updateConfig(id, key, value) {
    this.nodes = this.nodes.map((n) => {
      if (n.id !== id) return n;
      return { ...n, data: { ...n.data, config: { ...n.data.config, [key]: value } } };
    });
    this.scheduleSave();
  }

  duplicateNode(id) {
    const src = this.nodes.find((n) => n.id === id);
    if (!src) return null;
    const def = getNodeDef(src.data.kind);
    const newId = uid('n');
    const copy = {
      id: newId,
      type: 'vantage',
      position: { x: (src.position?.x ?? 0) + 36, y: (src.position?.y ?? 0) + 36 },
      data: {
        kind: src.data.kind,
        label: `${src.data.label} copy`,
        config: { ...defaultConfig(def), ...src.data.config },
        mode: src.data.mode,
        interval: src.data.interval,
      },
    };
    this.nodes = [...this.nodes, copy];
    this.runtime = { ...this.runtime, [newId]: freshRuntime() };
    this.selectedId = newId;
    this.inspectorOpen = true;
    this.scheduleSave();
    return newId;
  }

  deleteNode(id) {
    this.nodes = this.nodes.filter((n) => n.id !== id);
    this.edges = this.edges.filter((e) => e.source !== id && e.target !== id);
    const rt = { ...this.runtime };
    delete rt[id];
    this.runtime = rt;
    if (this.selectedId === id) {
      this.selectedId = null;
      this.inspectorOpen = false;
    }
    this.scheduleSave();
  }

  /** Svelte Flow's ondelete callback. */
  onFlowDelete({ nodes, edges }) {
    const nodeIds = new Set((nodes || []).map((n) => n.id));
    const edgeIds = new Set((edges || []).map((e) => e.id));
    if (nodeIds.size) {
      this.nodes = this.nodes.filter((n) => !nodeIds.has(n.id));
      this.edges = this.edges.filter((e) => !edgeIds.has(e.id) && !nodeIds.has(e.source) && !nodeIds.has(e.target));
    } else if (edgeIds.size) {
      this.edges = this.edges.filter((e) => !edgeIds.has(e.id));
    }
    const rt = { ...this.runtime };
    for (const id of nodeIds) delete rt[id];
    this.runtime = rt;
    if (this.selectedId && nodeIds.has(this.selectedId)) {
      this.selectedId = null;
      this.inspectorOpen = false;
    }
    this.scheduleSave();
  }

  select(id) {
    this.selectedId = id;
    if (id) this.inspectorOpen = true;
  }

  deselect() {
    this.selectedId = null;
    this.inspectorOpen = false;
  }

  openFileInEditor(path) {
    this.filesTarget = { path, nonce: Date.now() };
    this.view = 'files';
  }

  /** Resolve a node config path against the mount table, like the inspector does. */
  editorPathFor(path) {
    const clean = String(path || '')
      .trim()
      .replace(/^\/+/, '');
    if (!clean) return '';
    const first = clean.split('/')[0];
    if (this.mounts.some((m) => m.name === first)) return clean;
    return `home/${clean}`;
  }

  /** Jump to a node on the graph and center it in the canvas. */
  jumpToNode(id) {
    if (!id || !this.nodes.some((n) => n.id === id)) return;
    this.view = 'graph';
    this.selectedId = id;
    this.inspectorOpen = true;
    setTimeout(() => {
      try {
        flowBridge.centerOnNode?.(id);
      } catch {
        /* canvas may still be mounting */
      }
    }, 120);
  }

  /** Jump to the World view and ask it to scroll to + flash a specific card. */
  focusWorldCard(id) {
    this.worldFocus = { id, nonce: Date.now() };
    this.setView('world');
  }

  // ───────────────────────────── mounts ─────────────────────────────
  async applyMounts(nextMounts) {
    const clean = normalizeMounts(nextMounts);
    const anchorName = WORKSPACE.name;
    const rest = clean.filter((m) => m.name !== anchorName);
    let next;
    if (this.mode === 'demo') {
      next = [{ name: anchorName, repo: '__demo__', branch: 'local' }, ...rest.filter((m) => m.repo !== '__demo__')];
    } else {
      next = [{ name: anchorName, repo: this.workspaceRepo, branch: this.workspaceBranch }, ...rest.filter((m) => m.repo !== '__demo__')];
    }
    this.mounts = next;
    if (this.mode === 'demo') {
      try {
        localStorage.setItem(LS_DEMO_MOUNTS, JSON.stringify(next.filter((m) => m.repo !== '__demo__')));
      } catch {
        /* ignore */
      }
      return { saved: true, message: 'Mounts updated on the demo disk' };
    }
    if (!this.authed) {
      return { saved: false, message: 'Mounted for this session — connect a token to persist to the repo' };
    }
    try {
      const body = JSON.stringify({ version: 1, mounts: next }, null, 2) + '\n';
      await this.anchorFS().writeFile(MOUNTS_PATH, body, 'vantage: save mounts');
      this.refreshCommits();
      return { saved: true, message: `Mounts saved to ${this.workspaceRepo}` };
    } catch (e) {
      return { saved: false, message: `Could not save mounts: ${mapGitHubError(e)}` };
    }
  }

  // ───────────────────────────── ui ─────────────────────────────
  setView(view) {
    wm.setView(view);
    if (view === 'graph' && this.selectedId && !wm.wins.inspector.open) wm.setOpen('inspector', true);
  }

  toast(message, tone = 'info', ms = 4200) {
    const id = ++this._toastSeq;
    this.toasts = [...this.toasts, { id, message, tone }];
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id);
    }, ms);
  }

  dismissToast(id) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }
}

export const app = new AppState();

// Keep the seeded demo files referenced so bundlers don't tree-shake them from the data module.
export { DEMO_FILES };
