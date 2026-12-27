// Lazy Shiki syntax highlighting for the Vantage editor, markdown code blocks
// and data views. Shiki is split into on-demand chunks: the engine + theme load
// with the first highlighted snippet, and each language only when it is needed.
import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

const THEME = 'github-dark-default';

// Canonical Shiki language ids we support, with aliases and static loaders so
// Vite can split each grammar into its own chunk.
const LANGS = {
  javascript: ['js', 'mjs', 'cjs', 'node'],
  jsx: ['jsx'],
  typescript: ['ts'],
  tsx: ['tsx'],
  json: ['json', 'jsonc'],
  markdown: ['md', 'mdx'],
  svelte: ['svelte'],
  html: ['html', 'htm', 'vue'],
  css: ['css', 'scss', 'less'],
  bash: ['sh', 'shell', 'zsh', 'console'],
  python: ['py'],
  yaml: ['yml'],
  diff: ['diff', 'patch'],
  sql: ['sql'],
  rust: ['rs'],
  go: ['go', 'golang'],
  toml: ['toml'],
  xml: ['xml', 'svg'],
};

const LOADERS = {
  javascript: () => import('shiki/langs/javascript.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  bash: () => import('shiki/langs/bash.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
};

const ALIAS_TO_LANG = {};
for (const [canon, aliases] of Object.entries(LANGS)) {
  ALIAS_TO_LANG[canon] = canon;
  for (const a of aliases) ALIAS_TO_LANG[a] = canon;
}

const EXT_TO_LANG = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  json: 'json',
  jsonc: 'json',
  md: 'markdown',
  mdx: 'markdown',
  svelte: 'svelte',
  html: 'html',
  htm: 'html',
  vue: 'html',
  css: 'css',
  scss: 'css',
  less: 'css',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  py: 'python',
  yml: 'yaml',
  yaml: 'yaml',
  diff: 'diff',
  patch: 'diff',
  sql: 'sql',
  rs: 'rust',
  go: 'go',
  toml: 'toml',
  xml: 'xml',
  svg: 'xml',
};

const loaded = new Set();
const loading = new Map();
let core = null;
let corePromise = null;

/** Normalize a language alias to a supported Shiki id (or '' when unknown). */
export function resolveLang(lang) {
  const key = String(lang || '').trim().toLowerCase();
  if (!key) return '';
  return ALIAS_TO_LANG[key] || '';
}

/** Pick a Shiki language from a file path's extension. */
export function langFromPath(path) {
  const name = String(path || '').split('/').pop() || '';
  const clean = name.toLowerCase();
  if (clean === 'dockerfile') return '';
  const dot = clean.lastIndexOf('.');
  if (dot <= 0) return '';
  return EXT_TO_LANG[clean.slice(dot + 1)] || '';
}

async function ensureCore() {
  if (core) return core;
  if (!corePromise) {
    corePromise = (async () => {
      const [theme, engine] = await Promise.all([
        import('shiki/themes/github-dark-default.mjs'),
        Promise.resolve(createJavaScriptRegexEngine({ forgiving: true })),
      ]);
      core = await createHighlighterCore({
        themes: [theme.default || theme],
        langs: [],
        engine,
      });
      return core;
    })();
  }
  return corePromise;
}

async function ensureLang(lang) {
  const id = resolveLang(lang);
  if (!id) return '';
  await ensureCore();
  if (loaded.has(id)) return id;
  if (!loading.has(id)) {
    loading.set(
      id,
      (async () => {
        const mod = await LOADERS[id]();
        await core.loadLanguage(mod.default || mod);
        // Aliases inside Shiki still need the canonical grammar; keep it simple.
        loaded.add(id);
      })().finally(() => loading.delete(id)),
    );
  }
  await loading.get(id);
  return id;
}

/** Highlight synchronously if the language + engine are already loaded. */
export function highlightSync(code, lang) {
  const id = resolveLang(lang);
  if (!id || !core || !loaded.has(id)) return null;
  const text = String(code ?? '');
  try {
    return core.codeToHtml(text, { lang: id, theme: THEME });
  } catch {
    return null;
  }
}

/** Load what is needed and return highlighted HTML, or null when unsupported. */
export async function highlightCode(code, lang) {
  const id = await ensureLang(lang);
  if (!id) return null;
  return highlightSync(code, id);
}

/** Warm the highlighter for a file's language (used by the editor). */
export async function prepareLang(lang) {
  return ensureLang(lang);
}

export function isLangReady(lang) {
  const id = resolveLang(lang);
  return !!id && !!core && loaded.has(id);
}

/**
 * Upgrade plain markdown code blocks inside `root` to Shiki-highlighted HTML.
 * Safe to call repeatedly: already-decorated blocks are skipped.
 */
export async function decorateCodeBlocks(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const blocks = [...root.querySelectorAll('.md-code:not([data-hl])')];
  for (const block of blocks) {
    const langEl = block.querySelector('.md-lang');
    const lang = resolveLang(langEl?.textContent || '');
    if (!lang) {
      block.dataset.hl = 'plain';
      continue;
    }
    if (block.dataset.hl === 'pending') continue;
    const pre = block.querySelector('pre');
    const code = pre?.querySelector('code');
    if (!pre || !code) {
      block.dataset.hl = 'plain';
      continue;
    }
    block.dataset.hl = 'pending';
    const html = await highlightCode(code.textContent || '', lang).catch(() => null);
    if (html) {
      const tmp = document.createElement('template');
      tmp.innerHTML = html.trim();
      const next = tmp.content.firstElementChild;
      if (next) {
        next.classList.add('md-code-pre');
        pre.replaceWith(next);
        block.dataset.hl = lang;
        continue;
      }
    }
    block.dataset.hl = 'plain';
  }
}
