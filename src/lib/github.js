const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.data = data;
  }
}

/**
 * Thin fetch wrapper for the GitHub REST API.
 * Throws GitHubError with `.status` and GitHub's own message.
 */
export async function gh(path, { method = 'GET', token, body, headers = {}, raw = false, timeout = 20000 } = {}) {
  const h = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...headers,
  };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';

  const url = path.startsWith('http') ? path : API + path;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store', // GitHub's contents API allows 60s HTTP caching; never reuse stale shas/content
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
      throw new GitHubError('GitHub request timed out', 0);
    }
    throw new GitHubError(`Network error: ${e?.message || e}`, 0);
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    let msg = data?.message || `${res.status} ${res.statusText}`;
    if (res.status === 401) msg = 'GitHub token is invalid or expired';
    if (res.status === 403 && /rate limit/i.test(msg)) msg = 'GitHub API rate limit reached — try again later or connect a token';
    if (res.status === 404) msg = data?.message || 'Not found';
    const err = new GitHubError(msg, res.status, data);
    err.rateRemaining = res.headers.get('x-ratelimit-remaining');
    err.rateReset = res.headers.get('x-ratelimit-reset');
    throw err;
  }
  if (raw) return data;
  return data;
}

export function ghUser(token) {
  return gh('/user', { token });
}

export function ghRepo(token, owner, name) {
  return gh(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { token });
}

export function ghCommits(token, owner, name, branch, perPage = 8) {
  const q = new URLSearchParams({ per_page: String(perPage) });
  if (branch) q.set('sha', branch);
  return gh(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits?${q}`, { token });
}
