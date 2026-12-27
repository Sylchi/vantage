<script>
  import { onMount, untrack } from 'svelte';
  import { app } from '../app.svelte.js';
  import { chat } from '../chat.svelte.js';
  import { ctxmenu, editingItems } from '../ctxmenu.js';
  import { copyText, formatBytes } from '../util.js';
  import Icon from './Icon.svelte';

  let roots = $state.raw([]);
  let expanded = $state({});
  let children = $state.raw({});
  let loadingDirs = $state({});
  let dirErrors = $state.raw({});
  let drafts = $state.raw({});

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

  let newFileOpen = $state(false);
  let newFilePath = $state('home/');
  let newFileError = $state('');
  let creating = $state(false);

  let deleteTimer = null;
  let lastNonce = 0;

  const canWrite = $derived(app.canWrite);
  const dirty = $derived(openPath !== null && content !== original);
  const lineCount = $derived(content ? content.split('\n').length : 0);

  $effect(() => {
    const target = app.filesTarget;
    if (!target || target.nonce === lastNonce) return;
    lastNonce = target.nonce;
    untrack(() => {
      if (target.path) revealAndOpen(target.path);
    });
  });

  onMount(async () => {
    await loadRoot();
    if (app.filesTarget?.path) return;
    try {
      await expandDir('home');
      const home = children['home'] || [];
      const preferred = ['home/README.md', 'home/notes.md'].map((p) => home.find((e) => e.path === p)).find(Boolean);
      const pick = preferred || home.find((e) => e.type === 'file');
      if (pick) await openFile(pick.path);
    } catch {
      /* no home dir to preview */
    }
  });

  // ───────────────────────────── tree ─────────────────────────────
  function sortTreeEntries(a, b) {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  }

  async function loadRoot() {
    try {
      roots = await app.getFS().listDir('');
      openError = '';
    } catch (e) {
      roots = [];
      openError = e?.message || String(e);
    }
  }

  async function loadDir(path) {
    loadingDirs = { ...loadingDirs, [path]: true };
    try {
      const entries = await app.getFS().listDir(path);
      children = { ...children, [path]: entries };
      dirErrors = { ...dirErrors, [path]: '' };
    } catch (e) {
      children = { ...children, [path]: [] };
      dirErrors = { ...dirErrors, [path]: e?.message || String(e) };
    } finally {
      loadingDirs = { ...loadingDirs, [path]: false };
    }
  }

  async function expandDir(path) {
    if (!expanded[path]) expanded = { ...expanded, [path]: true };
    if (!children[path] || dirErrors[path]) await loadDir(path);
  }

  async function toggleDir(entry) {
    if (expanded[entry.path]) {
      expanded = { ...expanded, [entry.path]: false };
      return;
    }
    await expandDir(entry.path);
  }

  async function refreshTree() {
    if (refreshingTree) return;
    refreshingTree = true;
    await loadRoot();
    const openDirs = Object.keys(expanded).filter((p) => expanded[p]);
    for (const dir of openDirs) await loadDir(dir);
    if (openPath) await openFile(openPath, { force: true, quiet: true });
    refreshingTree = false;
  }

  async function revealAndOpen(path) {
    if (!roots.length) await loadRoot();
    const segs = path.split('/').filter(Boolean);
    for (let i = 1; i < segs.length; i++) {
      await expandDir(segs.slice(0, i).join('/'));
    }
    await openFile(path);
  }

  // ───────────────────────────── drafts & editor ─────────────────────────────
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

  function onEdit(value) {
    content = value;
    if (openPath) setDraft(openPath, value, original);
  }

  async function openFile(path, { force = false, quiet = false } = {}) {
    if (!force && openPath === path) return;
    loadingFile = true;
    saveMsg = '';
    saveError = '';
    deleteArmed = false;
    try {
      const file = await app.getFS().readFile(path);
      if (openPath && openPath !== path && dirty) setDraft(openPath, content, original);
      openPath = path;
      meta = {
        mountName: file.mountName,
        repo: file.repo,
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
    } catch (e) {
      const msg = e?.message || String(e);
      openError = `Could not open ${path}: ${msg}`;
      if (!quiet) app.toast(openError, 'error', 4200);
    } finally {
      loadingFile = false;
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
      const parent = path.split('/').slice(0, -1).join('/');
      if (children[parent]) {
        children = {
          ...children,
          [parent]: children[parent].map((e) => (e.path === path ? { ...e, size, sha: res.sha || e.sha } : e)),
        };
      }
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

  async function deleteFile() {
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
      openPath = null;
      meta = null;
      original = '';
      content = '';
      saveMsg = '';
      const parent = path.split('/').slice(0, -1).join('/');
      if (parent && expanded[parent]) {
        children = { ...children, [parent]: (children[parent] || []).filter((e) => e.path !== path) };
        await loadDir(parent);
      }
      app.toast(`Deleted ${path}`, 'success', 2400);
    } catch (e) {
      saveError = `Delete failed: ${e?.message || e}`;
      app.toast(saveError, 'error', 4600);
    } finally {
      saving = false;
    }
  }

  // ───────────────────────────── new file ─────────────────────────────
  function startNewFile() {
    newFileOpen = true;
    newFileError = '';
    newFilePath = openPath ? `${openPath.split('/').slice(0, -1).join('/')}/` : 'home/';
    if (!app.mounts.some((m) => newFilePath.startsWith(`${m.name}/`)) && newFilePath !== '') newFilePath = 'home/';
  }

  async function createFile() {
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
    creating = true;
    newFileError = '';
    try {
      const res = await app.getFS().writeFile(path, '', undefined);
      newFileOpen = false;
      app.toast(`Created ${path}`, 'success', 2200);
      // Switch the editor to the new (empty) file right away. Re-reading it
      // from GitHub would leave the old document live while the request is in
      // flight, so fast typing could land in the previous file.
      if (openPath && openPath !== path && dirty) setDraft(openPath, content, original);
      clearDraft(path);
      openPath = path;
      meta = {
        mountName: res.mountName || 'home',
        repo: res.repo || 'demo disk (local)',
        local: !!res.local,
        size: 0,
        sha: res.sha || null,
        htmlUrl: res.htmlUrl || null,
        repoPath: res.repoPath || path,
      };
      original = '';
      content = '';
      saveError = '';
      saveMsg = '';
      openError = '';
      deleteArmed = false;
      // Show the new file in the tree immediately; GitHub's directory listing
      // can lag a moment behind the commit that just created it.
      const parentDir = path.split('/').slice(0, -1).join('/');
      const newEntry = {
        name: path.split('/').pop(),
        path,
        type: 'file',
        size: 0,
        sha: res.sha || null,
        mountName: meta.mountName,
        repo: meta.repo,
        local: !!res.local,
      };
      const others = (children[parentDir] || []).filter((e) => e.path !== path);
      children = { ...children, [parentDir]: [...others, newEntry].sort(sortTreeEntries) };
      // Expand the folders around the new file. The parent already holds the
      // entry we just inserted, and GitHub's directory listing can lag a
      // moment behind the commit, so don't overwrite it with a stale read.
      const segs = path.split('/').slice(0, -1);
      for (let i = 1; i <= segs.length; i++) {
        const dir = segs.slice(0, i).join('/');
        expanded = { ...expanded, [dir]: true };
        if (dir !== parentDir && !children[dir]) await loadDir(dir);
      }
    } catch (e) {
      newFileError = e?.message || String(e);
    } finally {
      creating = false;
    }
  }

  // ───────────────────────────── context menus ─────────────────────────────
  function treeMenu(entry, isDir) {
    const isOpen = !!expanded[entry.path];
    const isMount = app.mounts.some((m) => m.name === entry.path);
    const items = [];
    if (isDir) {
      items.push({
        label: isOpen ? 'Collapse folder' : 'Expand folder',
        icon: isOpen ? 'chevronDown' : 'folderOpen',
        action: () => toggleDir(entry),
      });
    } else {
      items.push({ label: 'Open in editor', icon: 'edit', hint: 'files', action: () => openFile(entry.path) });
    }
    items.push({ sep: true });
    items.push({
      label: `Ask assistant about this ${isDir ? 'folder' : 'file'}`,
      icon: 'sparkles',
      action: () => chat.askAbout(isDir ? `About the workspace folder ${entry.path}/: ` : `About the workspace file ${entry.path}: `),
    });
    items.push({
      label: 'Copy path',
      icon: 'copy',
      action: async () => {
        const ok = await copyText(entry.path);
        app.toast(ok ? `Copied ${entry.path}` : 'Could not copy the path', ok ? 'success' : 'warn', 1700);
      },
    });
    if (isDir) items.push({ label: 'Refresh folder', icon: 'refresh', action: () => loadDir(entry.path) });
    if (isMount) items.push({ label: 'Manage mounts…', icon: 'hardDrive', action: () => (app.mountsOpen = true) });
    return {
      title: entry.name,
      subtitle: isDir ? `${entry.path}/` : `${entry.path}${Number.isFinite(entry.size) ? ` · ${formatBytes(entry.size)}` : ''}`,
      icon: isDir ? (isOpen ? 'folderOpen' : 'folder') : 'fileText',
      items,
    };
  }

  function editorMenu(e) {
    const ta = e.currentTarget;
    const sel = ta && ta.selectionStart !== ta.selectionEnd ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '';
    const items = [
      {
        label: saving ? 'Saving…' : dirty ? 'Save & commit' : 'Saved',
        icon: 'save',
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
</script>

{#snippet tree(entries, depth)}
  {#each entries as entry (entry.path)}
    {@const isDir = entry.type === 'dir'}
    {@const isOpen = !!expanded[entry.path]}
    {@const isRoot = depth === 0}
    <div class="tree-row-wrap">
      <button
        class="tree-row"
        class:active={openPath === entry.path}
        class:dir={isDir}
        class:root={isRoot}
        style={`padding-left:${10 + depth * 14}px`}
        onclick={() => (isDir ? toggleDir(entry) : openFile(entry.path))}
        title={isRoot ? `${entry.repo}@${entry.branch || 'main'} — mounted at /${entry.name}` : entry.path}
        data-ctx-path={isDir ? undefined : entry.path}
        use:ctxmenu={() => treeMenu(entry, isDir)}
      >
        {#if isDir}
          <span class="tree-chev" class:open={isOpen}><Icon name="chevronRight" size={12} /></span>
          <span class="tree-ico dir" style={isRoot ? '--tone:#c4b5fd' : ''}>
            <Icon name={isRoot ? 'hardDrive' : isOpen ? 'folderOpen' : 'folder'} size={14} />
          </span>
        {:else}
          <span class="tree-chev spacer"></span>
          <span class="tree-ico"><Icon name="fileText" size={13} /></span>
        {/if}
        <span class="tree-name">{entry.name}</span>
        {#if isRoot}
          <span class="tree-repo">{entry.repo === '__demo__' || entry.repo === 'demo disk (local)' ? 'demo disk' : entry.repo}</span>
        {:else if !isDir}
          {#if drafts[entry.path]}<span class="draft-dot" title="Unsaved edits"></span>{/if}
          <span class="tree-size">{formatBytes(entry.size)}</span>
        {/if}
        {#if isDir && loadingDirs[entry.path]}<span class="tree-spin"><Icon name="loader" size={11} class="spin" /></span>{/if}
      </button>
      {#if isDir && isOpen}
        {#if dirErrors[entry.path]}
          <div class="tree-msg error" style={`padding-left:${28 + depth * 14}px`} title={dirErrors[entry.path]}>
            <Icon name="alert" size={11} /> {dirErrors[entry.path]}
          </div>
        {:else if children[entry.path]?.length}
          {@render tree(children[entry.path], depth + 1)}
        {:else if !loadingDirs[entry.path]}
          <div class="tree-msg" style={`padding-left:${28 + depth * 14}px`}>(empty folder)</div>
        {/if}
      {/if}
    </div>
  {/each}
{/snippet}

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

  <div class="files-body">
    <aside class="file-tree" aria-label="Workspace files">
      {#if newFileOpen}
        <form class="newfile-form" onsubmit={(e) => { e.preventDefault(); createFile(); }}>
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
      <div class="tree-scroll">
        {#if roots.length}
          {@render tree(roots, 0)}
        {:else}
          <div class="tree-msg" style="padding-left:12px">No mounts available.</div>
        {/if}
      </div>
      <div class="tree-foot">
        <span>{app.mounts.length} mount{app.mounts.length === 1 ? '' : 's'}</span>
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
              onclick={deleteFile}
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

        <textarea
          class="editor-area"
          value={content}
          oninput={(e) => onEdit(e.currentTarget.value)}
          onkeydown={onEditorKey}
          readonly={!canWrite}
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          wrap="off"
          aria-label={`Editing ${openPath}`}
          use:ctxmenu={editorMenu}
        ></textarea>

        <div class="editor-status">
          <span>UTF-8 · LF</span>
          <span>Tab inserts 2 spaces</span>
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
              Choose something in the tree on the left, or create a new file. Saving writes through the GitHub Contents API — every save is a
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
</div>
