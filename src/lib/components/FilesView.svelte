<script>
  import { onMount, tick, untrack } from 'svelte';
  import { Filemanager, WillowDark as FmWillowDark } from '@svar-ui/svelte-filemanager';
  import { app } from '../app.svelte.js';
  import { chat } from '../chat.svelte.js';
  import { ctxmenu, editingItems } from '../ctxmenu.js';
  import { openContextMenu } from '../context.svelte.js';
  import { highlightSync, langFromPath, prepareLang } from '../highlight.js';
  import { copyText, formatBytes } from '../util.js';
  import Icon from './Icon.svelte';

  // SVAR Filemanager is the workspace file browser; Vantage keeps its own
  // GitHub/demo FS as the source of truth and the Shiki-powered editor on the right.
  let entities = $state.raw([]);
  let fmPanels = $state.raw([]);
  let fmApi = null;
  let catalogError = $state('');
  let loadingCatalog = $state(false);

  let openPath = $state(null);
  let meta = $state(null);
  let original = $state('');
  let content = $state('');
  let loadingFile = $state(false);
  let openError = $state('');
  let saveError = $state('');
  let saveMsg = $state('');
  let saving = $state(false);
  let deleteArmed = $state(false);
  let refreshingTree = $state(false);

  let drafts = $state.raw({});

  // Shiki highlighted editor layer.
  let hlHtml = $state('');
  let hlLang = $state('');
  let hlToken = 0;
  let taEl = $state(null);
  let hlEl = $state(null);

  let newFileOpen = $state(false);
  let newFilePath = $state('home/');
  let newFileError = $state('');
  let creating = $state(false);

  // Rename / delete dialogs raised from the file-manager context menu.
  let renameTarget = $state(null);
  let renameValue = $state('');
  let renameError = $state('');
  let renaming = $state(false);
  let deleteTarget = $state(null);
  let deleting = $state(false);
  let deleteError = $state('');

  let deleteTimer = null;
  let lastNonce = 0;
  let openSeq = 0;

  const canWrite = $derived(app.canWrite);
  const dirty = $derived(openPath !== null && content !== original);
  const lineCount = $derived(content ? content.split('\n').length : 0);
  const editorLang = $derived(openPath ? langFromPath(openPath) : '');
  const plainLang = (l) => ({ javascript: 'JS', typescript: 'TS', jsx: 'JSX', tsx: 'TSX', json: 'JSON', markdown: 'Markdown', svelte: 'Svelte', html: 'HTML', css: 'CSS', bash: 'Shell', python: 'Python', yaml: 'YAML', diff: 'Diff', sql: 'SQL', rust: 'Rust', go: 'Go', toml: 'TOML', xml: 'XML' })[l] || l;

  $effect(() => {
    const target = app.filesTarget;
    if (!target || target.nonce === lastNonce) return;
    lastNonce = target.nonce;
    untrack(() => {
      if (target.path) openFile(target.path, { force: true });
    });
  });

  onMount(async () => {
    await loadCatalog();
    if (app.filesTarget?.path) return;
    const files = entities.filter((e) => e.type === 'file').map((e) => e.id.slice(1));
    const pick =
      ['home/README.md', 'home/notes.md'].find((p) => files.includes(p)) ||
      files.find((p) => p.startsWith('home/')) ||
      files[0];
    if (pick) await openFile(pick);
  });

  // ───────────────────────────── catalog ↔ SVAR data ─────────────────────────────
  // SVAR prefixes DOM ids with ":" (selector scoping). Event ids are plain
  // store ids such as "/home/README.md"; normalise both to a workspace path.
  const cleanId = (id) => String(id || '').replace(/^:+/, '');
  const idToPath = (id) => cleanId(id).replace(/^\/+/, '');
  const pathToId = (path) => `/${String(path || '').replace(/^:+/, '').replace(/^\/+/, '')}`;
  const parentOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
  const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);

  function findEntity(path) {
    const id = pathToId(path);
    return entities.find((e) => e.id === id) || null;
  }

  function setDraft(path, value, orig) {
    if (!path) return;
    if (value === orig) {
      if (drafts[path]) {
        const next = { ...drafts };
        delete next[path];
        drafts = next;
      }
    } else if (drafts[path]?.content !== value) {
      drafts = { ...drafts, [path]: { content: value } };
    }
  }

  function clearDraft(path) {
    if (!drafts[path]) return;
    const next = { ...drafts };
    delete next[path];
    drafts = next;
  }

  async function loadCatalog({ quiet = false, keep = [], keepPanel = false } = {}) {
    if (loadingCatalog) return;
    loadingCatalog = true;
    if (!quiet) catalogError = '';
    try {
      const fs = app.getFS();
      const roots = await fs.listDir('');
      const list = [];
      let count = 0;
      const walk = async (entries, parentId, depth) => {
        for (const entry of entries) {
          const path = entry.path;
          const id = pathToId(path);
          list.push({
            id,
            parent: parentId,
            type: entry.type === 'dir' ? 'folder' : 'file',
            size: Number(entry.size) || 0,
          });
          count++;
          if (entry.type === 'dir' && depth < 7 && count < 4000) {
            try {
              const kids = await fs.listDir(path);
              await walk(kids, id, depth + 1);
            } catch {
              /* unreadable subfolder: keep the folder node */
            }
          }
        }
      };
      await walk(roots, '/', 0);
      // GitHub directory listings can lag a moment behind a commit that just
      // created a file; keep optimistic entries until the listing catches up.
      for (const item of keep) {
        if (item && !list.some((e) => e.id === item.id)) list.push(item);
      }
      if (fmApi && !keepPanel) {
        try {
          const st = fmApi.getState();
          const panel = st?.panels?.[st.activePanel] || st?.panels?.[0];
          if (panel?.path) fmPanels = [{ path: panel.path }];
        } catch {
          /* keep previous panels */
        }
      }
      entities = list;
      catalogError = '';
    } catch (e) {
      const msg = e?.message || String(e);
      catalogError = msg;
      if (!quiet) app.toast(`Could not load the workspace files: ${msg}`, 'error', 4200);
    } finally {
      loadingCatalog = false;
    }
  }

  async function refreshCatalog(opts = {}) {
    await loadCatalog(opts);
  }

  async function refreshTree() {
    if (refreshingTree) return;
    refreshingTree = true;
    await loadCatalog({ keep: [] });
    if (openPath) await openFile(openPath, { force: true, quiet: true });
    refreshingTree = false;
  }

  // ───────────────────────────── editor ─────────────────────────────
  function onEdit(value) {
    content = value;
    if (openPath) setDraft(openPath, value, original);
  }

  async function openFile(path, { force = false, quiet = false } = {}) {
    if (!path) return;
    if (!force && openPath === path) return;
    const seq = ++openSeq;
    loadingFile = true;
    saveMsg = '';
    saveError = '';
    deleteArmed = false;
    try {
      const file = await app.getFS().readFile(path);
      if (seq !== openSeq) return;
      if (openPath && openPath !== path && dirty) setDraft(openPath, content, original);
      openPath = path;
      meta = {
        mountName: file.mountName || path.split('/')[0],
        repo: file.repo || '',
        local: !!file.local,
        size: file.size,
        sha: file.sha,
        htmlUrl: file.htmlUrl,
        repoPath: file.repoPath,
      };
      original = file.content;
      const draft = drafts[path];
      content = draft ? draft.content : file.content;
      if (draft && draft.content === file.content) clearDraft(path);
      openError = '';
      await tick();
      syncScroll();
    } catch (e) {
      if (seq !== openSeq) return;
      const msg = e?.message || String(e);
      openError = `Could not open ${path}: ${msg}`;
      if (!quiet) app.toast(openError, 'error', 4200);
    } finally {
      if (seq === openSeq) loadingFile = false;
    }
  }

  async function saveFile() {
    if (!openPath || saving || !canWrite) {
      if (!canWrite) app.requireWrite('Connect a GitHub token to save files');
      return;
    }
    saving = true;
    saveError = '';
    saveMsg = '';
    try {
      const path = openPath;
      const value = content;
      const res = await app.getFS().writeFile(path, value, undefined);
      const size = new TextEncoder().encode(value).length;
      original = value;
      clearDraft(path);
      meta = {
        ...meta,
        sha: res.sha || meta?.sha,
        htmlUrl: res.htmlUrl || meta?.htmlUrl,
        size,
      };
      entities = entities.map((e) => (e.id === pathToId(path) ? { ...e, size } : e));
      saveMsg = res.local ? 'Saved to the demo disk' : `Committed${res.commit ? ` ${String(res.commit).slice(0, 7)}` : ''} to ${app.workspaceRepo}`;
      app.toast(res.local ? `Saved ${path} to the demo disk` : `Committed ${path} to ${app.workspaceRepo}`, 'success', 2600);
    } catch (e) {
      saveError = e?.message || String(e);
      app.toast(`Save failed: ${saveError}`, 'error', 4800);
    } finally {
      saving = false;
    }
  }

  function onEditorKey(e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveFile();
      return;
    }
    if (e.key === 'Tab' && canWrite && !e.shiftKey) {
      e.preventDefault();
      const ta = e.currentTarget;
      ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
      onEdit(ta.value);
    }
  }

  function syncScroll() {
    if (!taEl || !hlEl) return;
    hlEl.scrollTop = taEl.scrollTop;
    hlEl.scrollLeft = taEl.scrollLeft;
  }

  function resetEditor() {
    openPath = null;
    meta = null;
    original = '';
    content = '';
    saveMsg = '';
    saveError = '';
    openError = '';
  }

  async function deleteOpenFile() {
    if (!openPath || !canWrite) {
      if (!canWrite) app.requireWrite('Connect a GitHub token to delete files');
      return;
    }
    if (!deleteArmed) {
      deleteArmed = true;
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(() => (deleteArmed = false), 3500);
      return;
    }
    clearTimeout(deleteTimer);
    deleteArmed = false;
    const path = openPath;
    saving = true;
    saveError = '';
    try {
      await app.getFS().deleteFile(path, undefined);
      clearDraft(path);
      resetEditor();
      entities = entities.filter((e) => e.id !== pathToId(path));
      app.toast(`Deleted ${path}`, 'success', 2400);
      await refreshCatalog({ quiet: true });
    } catch (e) {
      saveError = `Delete failed: ${e?.message || e}`;
      app.toast(saveError, 'error', 4600);
    } finally {
      saving = false;
    }
  }

  // Shiki layer: highlight synchronously once the grammar is warm, otherwise
  // load it and then highlight the still-current content.
  $effect(() => {
    const text = content;
    const open = openPath;
    const lang = open ? langFromPath(open) : '';
    const token = ++hlToken;
    if (!open || !lang || text.length > 120000) {
      hlHtml = '';
      hlLang = '';
      return;
    }
    const ready = highlightSync(text, lang);
    if (ready) {
      hlHtml = ready;
      hlLang = lang;
      return;
    }
    hlHtml = '';
    hlLang = '';
    prepareLang(lang).then(() => {
      if (token !== hlToken) return;
      const out = highlightSync(text, lang);
      if (out) {
        hlHtml = out;
        hlLang = lang;
      }
    });
  });

  $effect(() => {
    hlHtml;
    tick().then(syncScroll);
  });

  // ───────────────────────────── SVAR Filemanager events ─────────────────────────────
  async function onCreateFile(e = {}) {
    const file = e.file || {};
    const parentId = e.parent || '/';
    const name = file.name;
    if (!name) return;
    const parentDir = parentId === '/' ? 'home' : idToPath(parentId);
    const path = `${parentDir}/${name}`.replace(/^\/+/, '');
    if (file.type === 'folder') {
      app.toast('Git-backed folders appear as soon as they contain a file — create a file inside instead.', 'info', 3600);
      await refreshCatalog({ quiet: true, keepPanel: true });
      return;
    }
    if (!canWrite) {
      app.requireWrite('Connect a GitHub token to create files');
      await refreshCatalog({ quiet: true, keepPanel: true });
      return;
    }
    let value = '';
    if (file.file && typeof file.file.text === 'function') {
      try {
        value = await file.file.text();
      } catch {
        value = '';
      }
    }
    try {
      const res = await app.getFS().writeFile(path, value, `vantage: create ${path}`);
      app.toast(`Created ${path}`, 'success', 2200);
      clearDraft(path);
      const parent = pathToId(parentDir);
      const size = new TextEncoder().encode(value).length;
      await refreshCatalog({
        quiet: true,
        keepPanel: true,
        keep: [{ id: pathToId(path), parent, type: 'file', size, sha: res?.sha }],
      });
      openPath = path;
      meta = {
        mountName: parentDir.split('/')[0] || 'home',
        repo: res?.local ? 'demo disk (local)' : app.workspaceRepo,
        local: !!res?.local,
        size,
        sha: res?.sha || null,
        htmlUrl: res?.htmlUrl || null,
        repoPath: path,
      };
      original = value;
      content = value;
      saveError = '';
      saveMsg = '';
      openError = '';
      deleteArmed = false;
    } catch (err) {
      app.toast(`Create failed: ${err?.message || err}`, 'error', 4400);
      await refreshCatalog({ quiet: true, keepPanel: true });
    }
  }

  async function onCreateFileFromForm() {
    if (creating) return;
    if (!canWrite) {
      app.requireWrite('Connect a GitHub token to create files');
      return;
    }
    let path = newFilePath.trim().replace(/^\/+/, '').replace(/\/+$/, '');
    if (!path) {
      newFileError = 'Give the file a path, like home/ideas.md';
      return;
    }
    const first = path.split('/')[0];
    if (!app.mounts.some((m) => m.name === first)) path = `home/${path}`;
    if (path.endsWith('/')) {
      newFileError = 'That path is a folder — add a file name.';
      return;
    }
    if (findEntity(path)) {
      await openFile(path, { force: true });
      newFileOpen = false;
      return;
    }
    creating = true;
    newFileError = '';
    try {
      const res = await app.getFS().writeFile(path, '', undefined);
      newFileOpen = false;
      app.toast(`Created ${path}`, 'success', 2200);
      clearDraft(path);
      const parentDir = parentOf(path);
      await refreshCatalog({
        quiet: true,
        keepPanel: true,
        keep: [{ id: pathToId(path), parent: pathToId(parentDir), type: 'file', size: 0, sha: res?.sha }],
      });
      openPath = path;
      meta = {
        mountName: path.split('/')[0] || 'home',
        repo: res?.local ? 'demo disk (local)' : app.workspaceRepo,
        local: !!res?.local,
        size: 0,
        sha: res?.sha || null,
        htmlUrl: res?.htmlUrl || null,
        repoPath: path,
      };
      original = '';
      content = '';
      saveError = '';
      saveMsg = '';
      openError = '';
      deleteArmed = false;
    } catch (e) {
      newFileError = e?.message || String(e);
    } finally {
      creating = false;
    }
  }

  async function onRenameFile(e = {}) {
    const oldPath = idToPath(e.id);
    const name = String(e.name || '').trim();
    if (!oldPath || !name) return false;
    const dir = parentOf(oldPath);
    const newPath = [dir, name].filter(Boolean).join('/');
    if (newPath === oldPath) return true;
    if (!canWrite) {
      app.requireWrite('Connect a GitHub token to rename files');
      await refreshCatalog({ quiet: true, keepPanel: true });
      return false;
    }
    const fs = app.getFS();
    const ent = findEntity(oldPath);
    try {
      if (ent?.type === 'folder') {
        const kids = entities.filter((x) => x.type === 'file' && x.id.startsWith(`${pathToId(oldPath)}/`));
        for (const k of kids) {
          const p = idToPath(k.id);
          const dest = newPath + p.slice(oldPath.length);
          const f = await fs.readFile(p);
          await fs.writeFile(dest, f.content, `vantage: rename ${p} → ${dest}`);
          await fs.deleteFile(p, `vantage: remove old ${p}`);
          if (drafts[p]) {
            drafts = { ...drafts, [dest]: drafts[p] };
            clearDraft(p);
          }
          if (openPath === p) openPath = dest;
        }
      } else {
        const f = await fs.readFile(oldPath);
        await fs.writeFile(newPath, f.content, `vantage: rename ${oldPath} → ${newPath}`);
        await fs.deleteFile(oldPath, `vantage: remove old ${oldPath}`);
        if (drafts[oldPath]) {
          drafts = { ...drafts, [newPath]: drafts[oldPath] };
          clearDraft(oldPath);
        }
        if (openPath === oldPath) openPath = newPath;
      }
      app.toast(`Renamed ${oldPath} → ${newPath}`, 'success', 2600);
      await refreshCatalog({ quiet: true, keepPanel: true });
      if (openPath === newPath) await openFile(newPath, { force: true, quiet: true });
      return true;
    } catch (err) {
      app.toast(`Rename failed: ${err?.message || err}`, 'error', 4400);
      await refreshCatalog({ quiet: true, keepPanel: true });
      return false;
    }
  }

  // ───────────────────────────── Vantage rename/delete dialogs ─────────────────────────────
  function askRename(ent) {
    const path = idToPath(ent.id);
    renameTarget = { path, id: ent.id, type: ent.type, name: baseName(path) };
    renameValue = baseName(path);
    renameError = '';
  }

  async function confirmRename() {
    if (!renameTarget || renaming) return;
    const name = renameValue.trim();
    if (!name) {
      renameError = 'Give the file a name.';
      return;
    }
    if (name.includes('/')) {
      renameError = 'Names cannot contain slashes.';
      return;
    }
    renaming = true;
    renameError = '';
    const ok = await onRenameFile({ id: renameTarget.id, name });
    renaming = false;
    if (ok) {
      renameTarget = null;
      renameValue = '';
    } else {
      renameError = 'Could not rename that item.';
    }
  }

  function askDelete(ent) {
    const path = idToPath(ent.id);
    deleteTarget = { path, id: ent.id, type: ent.type, name: baseName(path) };
    deleteError = '';
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    deleting = true;
    deleteError = '';
    try {
      await onDeleteFiles({ ids: [deleteTarget.id] });
      deleteTarget = null;
    } catch (e) {
      deleteError = e?.message || String(e);
    } finally {
      deleting = false;
    }
  }

  async function onDeleteFiles(e = {}) {
    if (!canWrite) {
      app.requireWrite('Connect a GitHub token to delete files');
      await refreshCatalog({ quiet: true, keepPanel: true });
      return;
    }
    const ids = Array.isArray(e.ids) ? e.ids : [];
    if (!ids.length) return;
    const fs = app.getFS();
    const targets = new Set();
    for (const id of ids) {
      const prefix = `${id}/`;
      for (const ent of entities) {
        if (ent.type === 'file' && (ent.id === id || ent.id.startsWith(prefix))) targets.add(idToPath(ent.id));
      }
    }
    if (!targets.size) {
      await refreshCatalog({ quiet: true, keepPanel: true });
      return;
    }
    const removed = [];
    let failed = 0;
    for (const p of targets) {
      try {
        await fs.deleteFile(p, `vantage: delete ${p}`);
        removed.push(p);
        clearDraft(p);
        if (openPath === p) resetEditor();
      } catch (err) {
        failed++;
        app.toast(`Delete failed for ${p}: ${err?.message || err}`, 'error', 4600);
      }
    }
    if (removed.length) app.toast(`Deleted ${removed.length} file${removed.length === 1 ? '' : 's'}`, 'success', 2400);
    if (failed) await refreshCatalog({ quiet: true, keepPanel: true });
    else entities = entities.filter((ent) => !removed.includes(idToPath(ent.id)));
    await refreshCatalog({ quiet: true, keepPanel: true });
  }

  async function onDownloadFile(e = {}) {
    const path = idToPath(e.id);
    if (!path) return;
    try {
      const f = await app.getFS().readFile(path);
      const blob = new Blob([f.content ?? ''], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = baseName(path);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      app.toast(`Download failed: ${err?.message || err}`, 'error', 4200);
    }
  }

  function onSelectFile(e = {}) {
    const id = e?.id;
    if (!id) return;
    const ent = entities.find((x) => x.id === id);
    if (ent && ent.type === 'file') openFile(idToPath(id));
  }

  function onOpenFile(e = {}) {
    const path = idToPath(e.id);
    if (path) openFile(path, { force: true });
  }

  function onFmInit(api) {
    fmApi = api;
  }

  // ───────────────────────────── toolbar & menus ─────────────────────────────
  function startNewFile(dir = null) {
    newFileOpen = true;
    newFileError = '';
    if (dir !== null) newFilePath = dir ? `${dir}/` : '';
    else newFilePath = openPath ? `${parentOf(openPath)}/` : 'home/';
    if (newFilePath && !app.mounts.some((m) => newFilePath.startsWith(`${m.name}/`))) newFilePath = 'home/';
  }

  function editorMenu(e) {
    const ta = e.currentTarget;
    const sel = ta && ta.selectionStart !== ta.selectionEnd ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '';
    const items = [
      {
        label: saving ? 'Saving…' : dirty ? 'Save & commit' : 'Saved',
        icon: 'save',
        hint: dirty ? 'Ctrl S' : '',
        disabled: !dirty || saving || !canWrite,
        action: () => saveFile(),
      },
      { sep: true },
      ...editingItems(ta, { toast: (message, tone, ms) => app.toast(message, tone, ms) }),
    ];
    if (sel) {
      items.push({
        label: 'Ask assistant about selection',
        icon: 'sparkles',
        action: () => chat.askAbout(`About this selection from ${openPath}:\n> ${sel.slice(0, 600).replace(/\n/g, '\n> ')}`),
      });
    }
    items.push({
      label: 'Ask assistant about this file',
      icon: 'sparkles',
      action: () =>
        chat.askAbout(
          sel
            ? `About ${openPath}:\n> ${sel.slice(0, 600).replace(/\n/g, '\n> ')}`
            : `About the workspace file ${openPath}: `,
        ),
    });
    if (meta?.htmlUrl) {
      items.push({ label: 'Open on GitHub', icon: 'github', action: () => window.open(meta.htmlUrl, '_blank', 'noopener') });
    }
    items.push({
      label: 'Copy file path',
      icon: 'copy',
      action: async () => {
        const ok = await copyText(openPath);
        app.toast(ok ? `Copied ${openPath}` : 'Could not copy the path', ok ? 'success' : 'warn', 1700);
      },
    });
    return {
      title: openPath || 'Editor',
      subtitle: openPath ? `${lineCount} lines · ${content.length.toLocaleString()} chars` : 'No file open',
      icon: 'fileText',
      items,
    };
  }

  function mountMenu(m) {
    const repoText = `${m.repo}@${m.branch || 'main'}`;
    const displayRepo = m.repo === '__demo__' ? 'demo disk (local)' : m.repo;
    return {
      title: `/${m.name}`,
      subtitle: `${displayRepo}@${m.branch || 'main'}`,
      icon: 'hardDrive',
      items: [
        { label: 'Manage mounts…', icon: 'layers', action: () => (app.mountsOpen = true) },
        {
          label: 'Copy repo',
          icon: 'copy',
          action: async () => {
            const ok = await copyText(repoText);
            app.toast(ok ? `Copied ${repoText}` : 'Could not copy', ok ? 'success' : 'warn', 1600);
          },
        },
        {
          label: 'Ask assistant about this mount',
          icon: 'sparkles',
          action: () => chat.askAbout(`About the mounted repo ${displayRepo}@${m.branch || 'main'} at /${m.name}: `),
        },
        { sep: true },
        { label: 'Refresh tree', icon: 'refresh', disabled: refreshingTree, action: () => refreshTree() },
      ],
    };
  }

  // Right-click inside the SVAR file manager: suppress SVAR's built-in menu
  // in the capture phase and raise the single Vantage context menu instead.
  function fmContextMenu(node) {
    const onCapture = (event) => {
      if (event.button !== 0 && event.button !== 2) return;
      onFmContextMenu(event);
    };
    node.addEventListener('contextmenu', onCapture, true);
    return {
      destroy: () => node.removeEventListener('contextmenu', onCapture, true),
    };
  }

  function onFmContextMenu(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const el = e.target instanceof Element ? e.target.closest('[data-id]') : null;
    const rawId = el?.getAttribute('data-id') || '';
    const path = rawId.startsWith(':/') ? idToPath(rawId) : '';
    const ent = path ? findEntity(path) : null;
    const isDir = ent ? ent.type === 'folder' : false;
    const dirPath = !path ? '' : isDir ? path : parentOf(path);
    const items = [];

    if (ent && !isDir) {
      items.push({ label: 'Open in editor', icon: 'edit', hint: 'files', action: () => openFile(path, { force: true }) });
    }
    items.push({
      label: ent
        ? `Ask assistant about this ${isDir ? 'folder' : 'file'}`
        : 'Ask assistant about these files',
      icon: 'sparkles',
      action: () =>
        chat.askAbout(
          !ent
            ? 'About the workspace files in Vantage: '
            : isDir
              ? `About the workspace folder ${path}/: `
              : `About the workspace file ${path}: `,
        ),
    });
    if (ent) {
      items.push({
        label: 'Copy path',
        icon: 'copy',
        action: async () => {
          const ok = await copyText(path);
          app.toast(ok ? `Copied ${path}` : 'Could not copy the path', ok ? 'success' : 'warn', 1700);
        },
      });
    }
    items.push({ sep: true });
    items.push({
      label: dirPath ? `New file in ${dirPath}/` : 'New file…',
      icon: 'plus',
      disabled: !canWrite,
      action: () => startNewFile(dirPath),
    });
    if (ent) {
      if (!isDir) {
        items.push({
          label: 'Download',
          icon: 'save',
          action: () => onDownloadFile({ id: pathToId(path) }),
        });
      }
      items.push({
        label: 'Rename…',
        icon: 'edit',
        hint: canWrite ? 'Ctrl R' : '',
        disabled: !canWrite,
        action: () => askRename(ent),
      });
      items.push({
        label: isDir ? 'Delete folder…' : 'Delete file…',
        icon: 'trash',
        danger: true,
        disabled: !canWrite,
        action: () => askDelete(ent),
      });
    }
    if (isDir) {
      items.push({ sep: true });
      items.push({ label: 'Refresh folder', icon: 'refresh', action: () => refreshCatalog({ quiet: true, keepPanel: true }) });
    }
    if (ent && app.mounts.some((m) => m.name === path)) {
      items.push({ label: 'Manage mounts…', icon: 'hardDrive', action: () => (app.mountsOpen = true) });
    }
    if (!ent) {
      items.push({ sep: true });
      items.push({ label: 'Refresh files', icon: 'refresh', disabled: refreshingTree, action: () => refreshTree() });
      items.push({ label: 'Manage mounts…', icon: 'hardDrive', action: () => (app.mountsOpen = true) });
    }

    const spec = {
      title: ent ? baseName(path) || path : 'Workspace files',
      subtitle: ent
        ? isDir
          ? `${path}/ · folder`
          : `${path}${Number.isFinite(ent.size) ? ` · ${formatBytes(ent.size)}` : ''}`
        : `${entities.filter((x) => x.type === 'file').length} files · ${entities.filter((x) => x.type === 'folder').length} folders`,
      icon: ent ? (isDir ? 'folder' : 'fileText') : 'folderOpen',
      items,
    };
    openContextMenu(e, spec);
  }
</script>

<div class="files-view">
  <div class="files-toolbar">
    <div class="files-mounts">
      <span class="files-title"><Icon name="fileText" size={14} /> Files</span>
      {#each app.mounts as m (m.name)}
        <span class="mount-chip mono" title={`${m.repo === '__demo__' ? 'demo disk (local)' : m.repo}@${m.branch}`} use:ctxmenu={() => mountMenu(m)}>
          <strong>/{m.name}</strong> {m.repo === '__demo__' ? 'demo disk' : m.repo}
        </span>
      {/each}
    </div>
    <div class="files-actions">
      <button class="btn small" onclick={startNewFile} disabled={!canWrite} title={canWrite ? 'Create a new file' : 'Connect a token to create files'}>
        <Icon name="plus" size={13} /> New file
      </button>
      <button class="btn small ghost" onclick={refreshTree} disabled={refreshingTree} title="Re-read the tree from the mounts">
        <Icon name="refresh" size={13} class={refreshingTree ? 'spin' : ''} /> Refresh
      </button>
      <button class="btn small ghost" onclick={() => (app.mountsOpen = true)} title="Add or remove mounted repos">
        <Icon name="layers" size={13} /> Mounts
      </button>
    </div>
  </div>

  {#if newFileOpen}
    <form class="newfile-form newfile-bar" onsubmit={(e) => { e.preventDefault(); onCreateFileFromForm(); }}>
      <label class="newfile-label" for="newfile-path">New file path</label>
      <input
        id="newfile-path"
        class="newfile-input mono"
        type="text"
        bind:value={newFilePath}
        placeholder="home/notes/idea.md"
        spellcheck="false"
        autocomplete="off"
        disabled={creating}
      />
      {#if newFileError}<div class="newfile-error"><Icon name="alert" size={11} /> {newFileError}</div>{/if}
      <div class="newfile-actions">
        <button class="btn small primary" type="submit" disabled={creating}>
          <Icon name={creating ? 'loader' : 'plus'} size={12} class={creating ? 'spin' : ''} /> Create
        </button>
        <button class="btn small ghost" type="button" onclick={() => (newFileOpen = false)}>Cancel</button>
        <span class="newfile-hint">starts empty · opens in the editor</span>
      </div>
    </form>
  {/if}

  <div class="files-body">
    <aside class="file-tree fm-pane" aria-label="Workspace files">
      <div class="fm-host" use:fmContextMenu>
        {#if catalogError}
          <div class="banner error compact fm-error"><Icon name="alert" size={13} /><span>{catalogError}</span></div>
        {/if}
        <FmWillowDark>
          <Filemanager
            data={entities}
            panels={fmPanels}
            mode="table"
            preview={false}
            icons="simple"
            init={onFmInit}
            onopenfile={onOpenFile}
            onselectfile={onSelectFile}
            oncreatefile={onCreateFile}
            onrenamefile={onRenameFile}
            ondeletefiles={onDeleteFiles}
            ondownloadfile={onDownloadFile}
          />
        </FmWillowDark>
      </div>
      <div class="tree-foot">
        <span>{entities.filter((e) => e.type === 'file').length} files · {entities.filter((e) => e.type === 'folder').length} folders · SVAR Filemanager</span>
        {#if Object.keys(drafts).length}
          <span class="tree-foot-drafts">{Object.keys(drafts).length} unsaved draft{Object.keys(drafts).length === 1 ? '' : 's'}</span>
        {/if}
      </div>
    </aside>

    <section class="editor-pane" aria-label="Editor">
      {#if openPath && meta}
        <div class="editor-head">
          <div class="editor-path" data-ctx-path={openPath}>
            <Icon name="fileText" size={14} />
            <span class="mono">{openPath}</span>
            {#if dirty}<span class="tag amber">unsaved</span>{/if}
          </div>
          <div class="editor-actions">
            {#if meta.htmlUrl}
              <a class="icon-btn boxed" href={meta.htmlUrl} target="_blank" rel="noopener noreferrer" title="Open this file on GitHub">
                <Icon name="github" size={14} />
              </a>
            {/if}
            <button
              class="icon-btn boxed danger"
              class:confirming={deleteArmed}
              onclick={deleteOpenFile}
              disabled={saving}
              title={deleteArmed ? 'Click again to delete this file' : canWrite ? 'Delete this file' : 'Connect a token to delete files'}
            >
              <Icon name="trash" size={14} />
              {#if deleteArmed}<span class="confirm-text">Delete?</span>{/if}
            </button>
            {#if canWrite}
              <button class="btn primary small" onclick={saveFile} disabled={saving || !dirty}>
                <Icon name={saving ? 'loader' : 'save'} size={13} class={saving ? 'spin' : ''} />
                {saving ? 'Saving…' : dirty ? 'Save & commit' : 'Saved'}
              </button>
            {:else}
              <button class="btn accent small" onclick={() => app.requireWrite('Connect a GitHub token to edit files')}>
                <Icon name="lock" size={13} /> Connect to edit
              </button>
            {/if}
          </div>
        </div>

        <div class="editor-sub">
          <span class="tag">{meta.mountName}</span>
          <span class="mono editor-repo">{meta.repo}{meta.sha ? ` · ${String(meta.sha).slice(0, 7)}` : ''}</span>
          {#if hlLang}<span class="tag hl-tag" title="Shiki syntax highlighting"><Icon name="sparkles" size={10} /> {plainLang(hlLang)}</span>{/if}
          <span class="editor-counts">{content.length.toLocaleString()} chars · {lineCount} lines</span>
          {#if saveMsg}<span class="save-msg"><Icon name="check" size={12} /> {saveMsg}</span>{/if}
        </div>

        {#if !canWrite}
          <div class="banner info compact">
            <Icon name="lock" size={13} />
            <span>Read-only workspace. You can browse and edit in the editor, but saving needs a GitHub token connected to <code>{app.workspaceRepo}</code>.</span>
          </div>
        {/if}
        {#if saveError}
          <div class="banner error compact"><Icon name="alert" size={13} /><span>{saveError}</span></div>
        {/if}

        <div class="editor-surface">
          {#if hlHtml}
            <pre class="editor-hl shiki" aria-hidden="true" bind:this={hlEl}>{@html hlHtml}</pre>
          {/if}
          <textarea
            class="editor-area"
            class:hl={!!hlHtml}
            value={content}
            oninput={(e) => onEdit(e.currentTarget.value)}
            onkeydown={onEditorKey}
            onscroll={syncScroll}
            readonly={!canWrite}
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
            wrap="off"
            aria-label={`Editing ${openPath}`}
            bind:this={taEl}
            use:ctxmenu={editorMenu}
          ></textarea>
        </div>

        <div class="editor-status">
          <span>UTF-8 · LF</span>
          <span>Tab inserts 2 spaces</span>
          <span>Shiki highlighting{hlLang ? ` · ${plainLang(hlLang)}` : editorLang ? ' · loading…' : ''}</span>
          <span><kbd>⌘S</kbd> / <kbd>Ctrl S</kbd> to save &amp; commit</span>
        </div>
      {:else}
        <div class="editor-empty">
          {#if loadingFile}
            <Icon name="loader" size={24} class="spin" />
            <h3>Opening file…</h3>
          {:else}
            <span class="empty-icon"><Icon name="fileText" size={26} /></span>
            <h3>Pick a file to edit</h3>
            <p>
              Choose a file in the SVAR file manager on the left, or create a new file. Saving writes through the GitHub Contents API — every save is a
              commit{app.mode === 'demo' ? ' (demo mode stores files in localStorage)' : ''}.
            </p>
            <div class="editor-empty-actions">
              <button class="btn small primary" onclick={startNewFile} disabled={!canWrite}><Icon name="plus" size={13} /> New file</button>
              <button class="btn small ghost" onclick={refreshTree}><Icon name="refresh" size={13} /> Refresh tree</button>
            </div>
          {/if}
        </div>
      {/if}

      {#if openError}
        <div class="editor-error-toast" role="alert">
          <Icon name="alert" size={13} /><span>{openError}</span>
          <button class="icon-btn" onclick={() => (openError = '')} aria-label="Dismiss error"><Icon name="x" size={13} /></button>
        </div>
      {/if}
    </section>
  </div>

  {#if renameTarget}
    <div class="fm-dialog-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !renaming) renameTarget = null; }}>
      <form
        class="fm-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Rename"
        onsubmit={(e) => {
          e.preventDefault();
          confirmRename();
        }}
      >
        <div class="fm-dialog-head">
          <span class="fm-dialog-ico"><Icon name="edit" size={14} /></span>
          <div>
            <strong>Rename {renameTarget.type === 'folder' ? 'folder' : 'file'}</strong>
            <span class="mono">{renameTarget.path}</span>
          </div>
          <button type="button" class="icon-btn" onclick={() => (renameTarget = null)} disabled={renaming} aria-label="Cancel rename">
            <Icon name="x" size={13} />
          </button>
        </div>
        <label class="newfile-label" for="fm-rename-input">New name</label>
        <input
          id="fm-rename-input"
          class="newfile-input mono"
          type="text"
          bind:value={renameValue}
          spellcheck="false"
          autocomplete="off"
          disabled={renaming}
        />
        {#if renameError}<div class="newfile-error"><Icon name="alert" size={11} /> {renameError}</div>{/if}
        <div class="fm-dialog-actions">
          <button type="button" class="btn small ghost" onclick={() => (renameTarget = null)} disabled={renaming}>Cancel</button>
          <button type="submit" class="btn small primary" disabled={renaming}>
            <Icon name={renaming ? 'loader' : 'check'} size={12} class={renaming ? 'spin' : ''} /> Rename
          </button>
        </div>
      </form>
    </div>
  {/if}

  {#if deleteTarget}
    <div class="fm-dialog-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !deleting) deleteTarget = null; }}>
      <div class="fm-dialog" role="dialog" aria-modal="true" aria-label="Delete">
        <div class="fm-dialog-head">
          <span class="fm-dialog-ico danger"><Icon name="trash" size={14} /></span>
          <div>
            <strong>Delete {deleteTarget.type === 'folder' ? 'folder' : 'file'}?</strong>
            <span class="mono">{deleteTarget.path}</span>
          </div>
          <button type="button" class="icon-btn" onclick={() => (deleteTarget = null)} disabled={deleting} aria-label="Cancel delete">
            <Icon name="x" size={13} />
          </button>
        </div>
        <p class="fm-dialog-note">
          {deleteTarget.type === 'folder'
            ? 'Every file inside this folder will be removed from the workspace repo with a commit.'
            : 'This removes the file from the workspace repo with a commit.'}
        </p>
        {#if deleteError}<div class="newfile-error"><Icon name="alert" size={11} /> {deleteError}</div>{/if}
        <div class="fm-dialog-actions">
          <button type="button" class="btn small ghost" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
          <button type="button" class="btn small danger-solid" onclick={confirmDelete} disabled={deleting}>
            <Icon name={deleting ? 'loader' : 'trash'} size={12} class={deleting ? 'spin' : ''} /> Delete
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
