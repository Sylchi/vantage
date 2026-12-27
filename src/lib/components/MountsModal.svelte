<script>
  import { untrack } from 'svelte';
  import { app } from '../app.svelte.js';
  import Icon from './Icon.svelte';

  let rows = $state([]);
  let error = $state('');
  let busy = $state(false);
  let addName = $state('');
  let addRepo = $state('');
  let addBranch = $state('main');
  let addError = $state('');
  let wasOpen = false;
  let seq = 0;

  $effect(() => {
    const open = app.mountsOpen;
    if (open && !wasOpen) {
      wasOpen = true;
      untrack(() => {
        rows = app.mounts.map((m) => ({
          key: `m${++seq}`,
          name: m.name,
          repo: m.repo === '__demo__' ? app.workspaceRepo : m.repo,
          branch: m.repo === '__demo__' ? app.workspaceBranch : m.branch || 'main',
          locked: m.name === 'home',
          demo: m.repo === '__demo__',
          note: m.name === 'home' ? `workspace${app.mode === 'demo' ? ' (demo disk — repo shown for reference)' : ''}` : '',
        }));
        addName = '';
        addRepo = '';
        addBranch = 'main';
        addError = '';
        error = '';
      });
    } else if (!open) {
      wasOpen = false;
    }
  });

  function close() {
    if (busy) return;
    app.mountsOpen = false;
  }

  function removeRow(key) {
    rows = rows.filter((r) => r.key !== key);
  }

  function addRow() {
    addError = '';
    const name = addName.trim().replace(/[^a-zA-Z0-9._-]/g, '');
    const repo = addRepo.trim();
    if (!name) {
      addError = 'Give the mount a folder name, like notes.';
      return;
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      addError = 'Repo must look like owner/name.';
      return;
    }
    if (rows.some((r) => r.name === name)) {
      addError = `There is already a mount named /${name}.`;
      return;
    }
    rows = [...rows, { key: `m${++seq}`, name, repo, branch: addBranch.trim() || 'main', locked: false }];
    addName = '';
    addRepo = '';
    addBranch = 'main';
  }

  async function save() {
    error = '';
    const seen = new Set();
    for (const r of rows) {
      if (!seen.has(r.name)) seen.add(r.name);
      else {
        error = `Two mounts share the name /${r.name} — rename one.`;
        return;
      }
      if (!/^[\w.-]+\/[\w.-]+$/.test(r.repo.trim())) {
        error = `/ ${r.name} needs a repo that looks like owner/name.`;
        return;
      }
    }
    busy = true;
    const next = rows.map((r) => ({ name: r.name, repo: r.repo.trim(), branch: (r.branch || 'main').trim() }));
    try {
      const res = await app.applyMounts(next);
      app.toast(res.message, res.saved ? 'success' : 'info', 4200);
      busy = false;
      app.mountsOpen = false;
    } catch (e) {
      error = e?.message || String(e);
      busy = false;
    }
  }
</script>

{#if app.mountsOpen}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
    <div class="modal mounts-modal" role="dialog" aria-modal="true" aria-labelledby="mounts-title">
      <header class="modal-head">
        <span class="modal-ico" style="--tone:#6ee7d0"><Icon name="hardDrive" size={18} /></span>
        <div class="modal-titles">
          <h2 id="mounts-title">Mount repos</h2>
          <p>Every mount is a GitHub repo joined onto one filesystem — <code>/home</code>, <code>/notes</code>, whatever you name it.</p>
        </div>
        <button class="icon-btn" onclick={close} aria-label="Close dialog" title="Close"><Icon name="x" size={16} /></button>
      </header>

      <div class="modal-body">
        <div class="mount-rows">
          {#each rows as row (row.key)}
            <div class="mount-row" class:locked={row.locked}>
              <span class="mount-prefix mono">/</span>
              <input class="mono mount-name" type="text" bind:value={row.name} placeholder="name" disabled={row.locked || busy} aria-label="Mount name" spellcheck="false" />
              <span class="mount-arrow"><Icon name="arrowRight" size={13} /></span>
              <input class="mono mount-repo" type="text" bind:value={row.repo} placeholder="owner/repo" disabled={row.locked || busy} aria-label="GitHub repo" spellcheck="false" />
              <input class="mono mount-branch" type="text" bind:value={row.branch} placeholder="main" disabled={row.locked || busy} aria-label="Branch" spellcheck="false" />
              {#if row.locked}
                <span class="tag blue" title="The workspace repo from Connect">workspace</span>
              {:else}
                <button class="icon-btn boxed danger" onclick={() => removeRow(row.key)} disabled={busy} title="Unmount this repo" aria-label="Unmount">
                  <Icon name="trash" size={13} />
                </button>
              {/if}
            </div>
          {/each}
        </div>

        <div class="mount-add">
          <div class="mount-add-title">Add a mount</div>
          <div class="mount-add-row">
            <input class="mono mount-name" type="text" bind:value={addName} placeholder="folder" aria-label="New mount folder name" spellcheck="false" disabled={busy} />
            <span class="mount-arrow"><Icon name="arrowRight" size={13} /></span>
            <input class="mono mount-repo" type="text" bind:value={addRepo} placeholder="owner/repo" aria-label="New mount repo" spellcheck="false" disabled={busy} />
            <input class="mono mount-branch" type="text" bind:value={addBranch} placeholder="main" aria-label="New mount branch" spellcheck="false" disabled={busy} />
            <button class="btn small" onclick={addRow} disabled={busy}><Icon name="plus" size={13} /> Add</button>
          </div>
          {#if addError}<div class="mount-error"><Icon name="alert" size={12} /> {addError}</div>{/if}
          <p class="modal-note">
            Public repos can be read anonymously; adding a private repo needs the connected token to have access to it. File paths look like
            <code>folder/path/to/file</code> — so a Read file node can pull from any mount.
          </p>
        </div>

        {#if error}
          <div class="banner error compact" role="alert"><Icon name="alert" size={13} /><span>{error}</span></div>
        {/if}

        <div class="modal-actions">
          <button class="btn ghost" onclick={close} disabled={busy}>Cancel</button>
          <button class="btn accent" onclick={save} disabled={busy}>
            <Icon name={busy ? 'loader' : 'save'} size={14} class={busy ? 'spin' : ''} />
            {busy ? 'Saving…' : app.mode === 'public' ? 'Save mounts' : 'Apply mounts'}
          </button>
        </div>
        {#if app.mode === 'public' && !app.authed}
          <p class="modal-note"><Icon name="lock" size={12} /> Read-only session: mounts apply until you reload. Connect a token to save <code>.vantage/mounts.json</code>.</p>
        {/if}
      </div>
    </div>
  </div>
{/if}
