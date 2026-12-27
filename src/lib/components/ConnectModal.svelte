<script>
  import { app } from '../app.svelte.js';
  import { WORKSPACE } from '../config.js';
  import Icon from './Icon.svelte';

  let token = $state('');
  let workspace = $state('');
  let branch = $state('');
  let showToken = $state(false);
  let tokenEl = $state(null);
  let wasOpen = false;

  $effect(() => {
    const open = app.connectOpen;
    if (open && !wasOpen) {
      wasOpen = true;
      workspace = app.workspaceRepo;
      branch = app.workspaceBranch;
      token = '';
      showToken = false;
      app.connectError = '';
      requestAnimationFrame(() => {
        if (!app.authed) tokenEl?.focus();
      });
    } else if (!open) {
      wasOpen = false;
    }
  });

  const newRepoName = $derived.by(() => {
    const name = (workspace || WORKSPACE.repo).split('/')[1] || 'vantage-home';
    return name.replace(/[^\w.-]/g, '') || 'vantage-home';
  });

  async function submit(e) {
    e?.preventDefault?.();
    if (app.connecting) return;
    await app.connect(token, { workspace, branch });
  }

  async function signOut() {
    await app.disconnect();
    app.connectOpen = false;
  }

  function close() {
    if (app.connecting) return;
    app.connectOpen = false;
  }
</script>

{#if app.connectOpen}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
    <div class="modal connect-modal" role="dialog" aria-modal="true" aria-labelledby="connect-title">
      <header class="modal-head">
        <span class="modal-ico" style="--tone:#c4b5fd"><Icon name="github" size={18} /></span>
        <div class="modal-titles">
          <h2 id="connect-title">{app.authed ? 'Connected workspace' : 'Connect GitHub'}</h2>
          <p>{app.authed ? 'Your edits commit straight to your workspace repo.' : 'Turn repos into filesystems — mount several, edit files, save as commits.'}</p>
        </div>
        <button class="icon-btn" onclick={close} aria-label="Close dialog" title="Close"><Icon name="x" size={16} /></button>
      </header>

      <div class="modal-body">
        {#if app.authed}
          <div class="account-card">
            <span class="account-av">{app.user?.login?.slice(0, 1).toUpperCase() || '?'}</span>
            <div class="account-text">
              <strong>@{app.user?.login}</strong>
              <span>{app.user?.name || 'GitHub account'}</span>
            </div>
            <span class="pill on"><span class="pill-dot"></span>connected</span>
          </div>

          <div class="account-grid">
            <div><span class="mini-label">Workspace repo</span><span class="mono">{app.workspaceRepo}</span></div>
            <div><span class="mini-label">Branch</span><span class="mono">{app.workspaceBranch}</span></div>
            <div><span class="mini-label">Mounts</span><span>{app.mounts.map((m) => `/${m.name}`).join('  ')}</span></div>
            <div><span class="mini-label">Live mode</span><span>{app.mode === 'public' ? 'graph, world & files' : 'demo disk'}</span></div>
          </div>

          {#if app.connectError}
            <div class="banner error compact" role="alert"><Icon name="alert" size={13} /><span>{app.connectError}</span></div>
          {/if}

          <div class="modal-actions spread">
            <button class="btn ghost danger-text" onclick={signOut}>
              <Icon name="logout" size={14} /> Sign out
            </button>
            <div class="modal-actions">
              <button class="btn ghost" onclick={() => { app.connectOpen = false; app.mountsOpen = true; }}>
                <Icon name="hardDrive" size={14} /> Manage mounts
              </button>
              <button class="btn accent" onclick={close}><Icon name="check" size={14} /> Done</button>
            </div>
          </div>
          <p class="modal-note">
            To switch workspace repo, sign out and connect again. Extra repos are attached with <button class="link-btn" onclick={() => { app.connectOpen = false; app.mountsOpen = true; }}>Mounts</button>.
          </p>
        {:else}
          <form class="connect-form" onsubmit={submit} autocomplete="off">
            <label class="field">
              <span class="field-label">GitHub token</span>
              <div class="token-row">
                <input
                  bind:this={tokenEl}
                  class="mono"
                  type={showToken ? 'text' : 'password'}
                  bind:value={token}
                  placeholder="github_pat_… or ghp_…"
                  spellcheck="false"
                  autocomplete="off"
                  autocapitalize="off"
                  disabled={app.connecting}
                  aria-label="GitHub token"
                />
                <button type="button" class="btn small ghost" onclick={() => (showToken = !showToken)}>
                  {showToken ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            <div class="field-pair">
              <label class="field">
                <span class="field-label">Workspace repo</span>
                <input
                  class="mono"
                  type="text"
                  bind:value={workspace}
                  placeholder="owner/name"
                  spellcheck="false"
                  autocomplete="off"
                  autocapitalize="off"
                  disabled={app.connecting}
                />
                <span class="field-help">Mounts at <code>/home</code>. Its <code>.vantage/</code> folder holds your graph and mounts.</span>
              </label>
              <label class="field narrow">
                <span class="field-label">Branch</span>
                <input
                  class="mono"
                  type="text"
                  bind:value={branch}
                  placeholder="main"
                  spellcheck="false"
                  autocomplete="off"
                  autocapitalize="off"
                  disabled={app.connecting}
                />
              </label>
            </div>

            {#if app.connectError}
              <div class="banner error compact" role="alert"><Icon name="alert" size={13} /><span>{app.connectError}</span></div>
            {/if}

            <div class="modal-actions">
              <button type="button" class="btn ghost" onclick={close}>Not now</button>
              <button type="submit" class="btn accent" disabled={app.connecting || !token.trim()}>
                <Icon name={app.connecting ? 'loader' : 'github'} size={14} class={app.connecting ? 'spin' : ''} />
                {app.connecting ? 'Connecting…' : 'Connect workspace'}
              </button>
            </div>
          </form>

          <div class="setup-steps">
            <h3 class="setup-title">60-second setup</h3>
            <ol>
              <li>
                <span>
                  Have a repo for your workspace (it can be public or private — it is mounted at <code>/home</code>):
                  <a href={`https://github.com/new?name=${encodeURIComponent(newRepoName)}`} target="_blank" rel="noopener noreferrer">create <code>{newRepoName}</code> <Icon name="external" size={11} /></a>.
                  The repo needs at least one commit so its default branch exists.
                </span>
              </li>
              <li>
                <span>
                  Create a <strong>fine-grained token</strong> at
                  <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">github.com/settings/personal-access-tokens/new <Icon name="external" size={11} /></a>.
                  Pick <em>Only select repositories</em> → your workspace repo (plus any repos you plan to mount). Under <em>Permissions → Repository permissions</em>, set <strong>Contents: Read and write</strong> (Metadata: Read-only is added automatically).
                </span>
              </li>
              <li>
                <span>
                  Paste it above and connect. Vantage checks that the token can read <code>{workspace || app.workspaceRepo}</code>, then loads its graph, files and world snapshot.
                </span>
              </li>
            </ol>
            <p class="modal-note">
              <Icon name="lock" size={12} />
              The token is stored in a cookie on this site only and is sent to <code>api.github.com</code> alone. Anyone using this browser profile (or a script injected into the page) could read it, so use a fine-grained token limited to these repos and revoke it when you are done.
            </p>
            <p class="modal-note">
              <Icon name="sparkles" size={12} />
              No token yet? Close this dialog — the <strong>demo disk</strong> lets you explore the graph, world and editor freely with sample data. Edits save to localStorage only.
            </p>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}
