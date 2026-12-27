import { gh, GitHubError } from './github.js';
import { DEMO_FILES } from './demoWorld.js';

export class FSError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'FSError';
    this.status = status;
  }
}

export function normalizePath(path = '') {
  const parts = String(path)
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..');
  return parts.join('/');
}

function encodePath(path) {
  return path
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

export function toBase64(str) {
  const bytes = new TextEncoder().encode(String(str));
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function fromBase64(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (!clean) return '';
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function sortEntries(a, b) {
  if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/** GitHub Contents API backed filesystem. One commit per write. */
export class GitHubFS {
  constructor({ token, owner, name, branch = 'main' }) {
    this.token = token;
    this.owner = owner;
    this.name = name;
    this.branch = branch || 'main';
    this.local = false;
    this.label = `${owner}/${name}@${this.branch}`;
  }

  repoPath(suffix = '') {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.name)}${suffix}`;
  }

  async listDir(path = '') {
    const p = normalizePath(path);
    const url = this.repoPath(`/contents${p ? '/' + encodePath(p) : ''}?ref=${encodeURIComponent(this.branch)}`);
    try {
      const data = await gh(url, { token: this.token });
      if (!Array.isArray(data)) {
        return [{ name: data.name, path: data.path, type: 'file', size: data.size, sha: data.sha }];
      }
      return data
        .map((e) => ({
          name: e.name,
          path: e.path,
          type: e.type === 'dir' ? 'dir' : 'file',
          size: e.size,
          sha: e.sha,
        }))
        .sort(sortEntries);
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404 && !p) return [];
      if (e instanceof GitHubError && e.status === 404) throw new FSError(`No such directory: ${p}`, 404);
      throw e;
    }
  }

  async readFile(path) {
    const p = normalizePath(path);
    if (!p) throw new FSError('A file path is required', 400);
    try {
      const data = await gh(this.repoPath(`/contents/${encodePath(p)}?ref=${encodeURIComponent(this.branch)}`), {
        token: this.token,
      });
      if (Array.isArray(data)) throw new FSError(`${p} is a directory`, 400);
      let content = '';
      if (data.content) {
        content = data.encoding === 'base64' ? fromBase64(data.content) : data.content;
      } else if (data.size > 0) {
        // Files above 1 MB come back without inline content; fetch the raw blob.
        const raw = await gh(this.repoPath(`/git/blobs/${data.sha}`), { token: this.token });
        content = raw.encoding === 'base64' ? fromBase64(raw.content) : raw.content || '';
      }
      return {
        path: p,
        name: data.name,
        sha: data.sha,
        size: data.size,
        content,
        htmlUrl: data.html_url,
      };
    } catch (e) {
      if (e instanceof FSError) throw e;
      if (e instanceof GitHubError && e.status === 404) throw new FSError(`No such file: ${p}`, 404);
      throw e;
    }
  }

  async writeFile(path, content, message) {
    const p = normalizePath(path);
    if (!p) throw new FSError('A file path is required', 400);
    let sha;
    try {
      const cur = await gh(this.repoPath(`/contents/${encodePath(p)}?ref=${encodeURIComponent(this.branch)}`), {
        token: this.token,
      });
      if (cur && !Array.isArray(cur) && cur.sha) sha = cur.sha;
    } catch (e) {
      if (!(e instanceof GitHubError && e.status === 404)) throw e;
    }
    const body = {
      message: message || `vantage: update ${p}`,
      content: toBase64(content),
      branch: this.branch,
    };
    if (sha) body.sha = sha;
    let res;
    try {
      res = await gh(this.repoPath(`/contents/${encodePath(p)}`), { method: 'PUT', token: this.token, body });
    } catch (e) {
      // A concurrent save can change the blob sha; refresh once and retry.
      if (e instanceof GitHubError && (e.status === 409 || e.status === 422)) {
        const cur = await gh(this.repoPath(`/contents/${encodePath(p)}?ref=${encodeURIComponent(this.branch)}`), {
          token: this.token,
        });
        if (cur?.sha) body.sha = cur.sha;
        else delete body.sha;
        res = await gh(this.repoPath(`/contents/${encodePath(p)}`), { method: 'PUT', token: this.token, body });
      } else {
        throw e;
      }
    }
    return {
      path: p,
      sha: res?.content?.sha || null,
      commit: res?.commit?.sha || null,
      htmlUrl: res?.content?.html_url || null,
      local: false,
    };
  }

  async deleteFile(path, message) {
    const p = normalizePath(path);
    let sha;
    try {
      const cur = await gh(this.repoPath(`/contents/${encodePath(p)}?ref=${encodeURIComponent(this.branch)}`), {
        token: this.token,
      });
      sha = cur?.sha;
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return { path: p, deleted: false, local: false };
      throw e;
    }
    if (!sha) return { path: p, deleted: false, local: false };
    let res;
    try {
      res = await gh(this.repoPath(`/contents/${encodePath(p)}`), {
        method: 'DELETE',
        token: this.token,
        body: { message: message || `vantage: delete ${p}`, sha, branch: this.branch },
      });
    } catch (e) {
      // The file changed since we read the sha (another save, or a brief
      // listing lag): re-read once and retry the delete.
      if (e instanceof GitHubError && (e.status === 409 || e.status === 422)) {
        const cur = await gh(this.repoPath(`/contents/${encodePath(p)}?ref=${encodeURIComponent(this.branch)}`), {
          token: this.token,
        });
        if (!cur?.sha) return { path: p, deleted: false, local: false };
        res = await gh(this.repoPath(`/contents/${encodePath(p)}`), {
          method: 'DELETE',
          token: this.token,
          body: { message: message || `vantage: delete ${p}`, sha: cur.sha, branch: this.branch },
        });
      } else {
        throw e;
      }
    }
    return { path: p, deleted: true, commit: res?.commit?.sha || null, local: false };
  }
}

const DEMO_FS_KEY = 'vantage.demo.fs.v1';

function seedDemoFiles() {
  return { ...DEMO_FILES };
}

/** localStorage-backed filesystem for demo mode. */
export class DemoFS {
  constructor() {
    this.local = true;
    this.label = 'demo';
  }

  load() {
    try {
      const raw = localStorage.getItem(DEMO_FS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      /* fall through to seed */
    }
    return seedDemoFiles();
  }

  save(map) {
    try {
      localStorage.setItem(DEMO_FS_KEY, JSON.stringify(map));
    } catch {
      /* storage may be unavailable (private mode); keep going in memory */
    }
  }

  reset() {
    this.save(seedDemoFiles());
  }

  listDir(path = '') {
    const p = normalizePath(path);
    const map = this.load();
    const prefix = p ? p + '/' : '';
    const dirs = new Map();
    const files = [];
    for (const [full, content] of Object.entries(map)) {
      if (!full.startsWith(prefix)) continue;
      const rest = full.slice(prefix.length);
      if (!rest) continue;
      const slash = rest.indexOf('/');
      if (slash === -1) {
        files.push({
          name: rest,
          path: full,
          type: 'file',
          size: new TextEncoder().encode(content).length,
          sha: null,
        });
      } else {
        const dir = rest.slice(0, slash);
        if (!dirs.has(dir)) dirs.set(dir, { name: dir, path: (prefix + dir).replace(/\/$/, ''), type: 'dir', size: 0, sha: null });
      }
    }
    return [...dirs.values(), ...files].sort(sortEntries);
  }

  async readFile(path) {
    const p = normalizePath(path);
    const map = this.load();
    if (Object.prototype.hasOwnProperty.call(map, p)) {
      return {
        path: p,
        name: p.split('/').pop(),
        sha: null,
        size: new TextEncoder().encode(map[p]).length,
        content: map[p],
        htmlUrl: null,
      };
    }
    if (Object.keys(map).some((k) => k.startsWith(p + '/'))) throw new FSError(`${p} is a directory`, 400);
    throw new FSError(`No such file: ${p}`, 404);
  }

  async writeFile(path, content, message) {
    const p = normalizePath(path);
    if (!p) throw new FSError('A file path is required', 400);
    const map = this.load();
    map[p] = String(content);
    this.save(map);
    return { path: p, sha: null, commit: null, htmlUrl: null, local: true, message: message || '' };
  }

  async deleteFile(path) {
    const p = normalizePath(path);
    const map = this.load();
    if (!Object.prototype.hasOwnProperty.call(map, p)) return { path: p, deleted: false, local: true };
    delete map[p];
    this.save(map);
    return { path: p, deleted: true, commit: null, local: true };
  }
}

/** Read + parse a JSON file. Returns null when the file does not exist. */
export async function readJSON(fs, path) {
  try {
    const file = await fs.readFile(path);
    try {
      return JSON.parse(file.content);
    } catch {
      throw new FSError(`${path} contains invalid JSON`, 422);
    }
  } catch (e) {
    if (e instanceof FSError && e.status === 404) return null;
    if (e instanceof GitHubError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Virtual filesystem across mounted GitHub repositories.
 *
 * mounts: [{ name: 'home', repo: 'owner/name', branch: 'main' }, ...]
 * A mount whose repo is '__demo__' is backed by the localStorage DemoFS.
 * Paths are "mount/folder/file"; a path whose first segment is not a known
 * mount is resolved against the anchor mount (home) for convenience.
 */
export class VirtualFS {
  constructor({ mounts = [], token = '', anchorName = 'home' } = {}) {
    this.mounts = mounts;
    this.token = token || '';
    this.anchorName = anchorName;
    this.local = false;
    this.label = 'virtual';
    this.demoFS = new DemoFS();
  }

  get tokenPresent() {
    return !!this.token;
  }

  mountList() {
    return this.mounts.map((m) => ({
      name: m.name,
      repo: m.repo === '__demo__' ? 'demo disk (local)' : m.repo,
      branch: m.branch || 'main',
      demo: m.repo === '__demo__',
    }));
  }

  resolve(path = '') {
    const clean = normalizePath(path);
    const segs = clean.split('/').filter(Boolean);
    if (!segs.length) return { mount: null, mountName: null, subPath: '', fullPath: '' };
    let mount = this.mounts.find((m) => m.name === segs[0]);
    let subSegs = segs.slice(1);
    if (!mount) {
      mount = this.mounts.find((m) => m.name === this.anchorName);
      if (!mount) throw new FSError(`Unknown mount "${segs[0]}". Available: ${this.mounts.map((m) => m.name).join(', ')}`, 404);
      subSegs = segs;
    }
    const subPath = subSegs.join('/');
    return { mount, mountName: mount.name, subPath, fullPath: [mount.name, subPath].filter(Boolean).join('/') };
  }

  backend(mount) {
    if (!mount) throw new FSError('No mount selected', 400);
    if (mount.repo === '__demo__') return this.demoFS;
    const [owner, name] = String(mount.repo).split('/');
    if (!owner || !name) throw new FSError(`Invalid mount repo "${mount.repo}"`, 400);
    return new GitHubFS({ token: this.token, owner, name, branch: mount.branch || 'main' });
  }

  async listDir(path = '') {
    const clean = normalizePath(path);
    if (!clean) {
      return this.mounts
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => ({
          name: m.name,
          path: m.name,
          type: 'dir',
          size: 0,
          sha: null,
          mount: true,
          mountName: m.name,
          repo: m.repo === '__demo__' ? 'demo disk (local)' : m.repo,
          branch: m.branch || 'main',
          local: m.repo === '__demo__',
        }));
    }
    const { mount, mountName, subPath, fullPath } = this.resolve(clean);
    const backend = this.backend(mount);
    let entries;
    let base;
    if (mount.repo === '__demo__') {
      entries = await backend.listDir(fullPath);
      base = fullPath;
    } else {
      entries = await backend.listDir(subPath);
      base = subPath;
    }
    return entries.map((e) => {
      if (mount.repo === '__demo__') {
        return { ...e, mountName, repo: 'demo disk (local)', local: true };
      }
      const rel = e.path || (base ? `${base}/${e.name}` : e.name);
      return {
        ...e,
        path: [mountName, rel].filter(Boolean).join('/'),
        mountName,
        repo: mount.repo,
        local: false,
      };
    });
  }

  async readFile(path) {
    const { mount, mountName, subPath, fullPath } = this.resolve(path);
    if (!mount) throw new FSError('A file path is required', 400);
    const backend = this.backend(mount);
    if (mount.repo === '__demo__') {
      const file = await backend.readFile(fullPath);
      return { ...file, path: fullPath, mountName, repo: 'demo disk (local)', repoPath: subPath, local: true };
    }
    const file = await backend.readFile(subPath);
    return { ...file, path: fullPath, mountName, repo: mount.repo, repoPath: subPath, local: false };
  }

  async writeFile(path, content, message) {
    const { mount, mountName, subPath, fullPath } = this.resolve(path);
    if (!mount) throw new FSError('A file path is required', 400);
    const backend = this.backend(mount);
    if (mount.repo === '__demo__') {
      const res = await backend.writeFile(fullPath, content, message);
      return { ...res, path: fullPath, mountName, repo: 'demo disk (local)', repoPath: subPath };
    }
    if (!this.token) throw new FSError('Read-only workspace — connect a GitHub token to write files', 401);
    const res = await backend.writeFile(subPath, content, message);
    return { ...res, path: fullPath, mountName, repo: mount.repo, repoPath: subPath };
  }

  async deleteFile(path, message) {
    const { mount, mountName, subPath, fullPath } = this.resolve(path);
    if (!mount) throw new FSError('A file path is required', 400);
    const backend = this.backend(mount);
    if (mount.repo === '__demo__') {
      const res = await backend.deleteFile(fullPath);
      return { ...res, path: fullPath, mountName, repo: 'demo disk (local)', repoPath: subPath };
    }
    if (!this.token) throw new FSError('Read-only workspace — connect a GitHub token to delete files', 401);
    const res = await backend.deleteFile(subPath, message);
    return { ...res, path: fullPath, mountName, repo: mount.repo, repoPath: subPath };
  }
}
