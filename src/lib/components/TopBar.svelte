<script>
  import { app } from '../app.svelte.js';
  import { runFlow } from '../engine.js';
  import Icon from './Icon.svelte';

  let firing = $state(false);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  const modKey = isMac ? '⌘' : 'Ctrl';

  const tabs = [
    { id: 'graph', label: 'Graph', icon: 'layers' },
    { id: 'world', label: 'World', icon: 'globe' },
    { id: 'files', label: 'Files', icon: 'fileText' },
  ];

  async function fire() {
    if (firing) return;
    firing = true;
    const t0 = performance.now();
    try {
      await runFlow();
    } finally {
      // Keep the spinner visible long enough to read, then settle.
      const elapsed = performance.now() - t0;
      setTimeout(() => (firing = false), Math.max(0, 450 - elapsed));
    }
  }

  function toggleInspector() {
    // Inspector and sidebar are independent dock-zone windows; both can stay
    // open on wide desktops, and the inspector becomes an overlay below 1080px.
    app.inspectorOpen = !app.inspectorOpen;
  }
</script>

<header class="topbar">
  <div class="topbar-left">
    <button class="icon-btn mobile-only" onclick={() => (app.sidebarOpen = !app.sidebarOpen)} aria-label="Toggle sidebar">
      <Icon name="menu" size={17} />
    </button>
    <a class="brand" href="./" onclick={(e) => { e.preventDefault(); app.setView('graph'); }}>
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="28" height="28">
          <rect x="1" y="1" width="30" height="30" rx="9" fill="#0c1822" stroke="rgba(110,231,208,.35)" />
          <path d="M11 16l9-6M11 16l9 6" stroke="#6ee7d0" stroke-width="1.5" opacity=".7" />
          <circle cx="10" cy="16" r="3" fill="#6ee7d0" />
          <circle cx="22" cy="9.5" r="2.3" fill="#8ab4ff" />
          <circle cx="22" cy="22.5" r="2.3" fill="#fbbf24" />
        </svg>
      </span>
      <span class="brand-text">
        <strong>Vantage</strong>
        <span>a browser OS woven from nodes</span>
      </span>
    </a>
  </div>

  <nav class="tabs" aria-label="Views">
    {#each tabs as tab}
      <button class:active={app.view === tab.id} onclick={() => app.setView(tab.id)} aria-current={app.view === tab.id ? 'page' : undefined} title={tab.label}>
        <Icon name={tab.icon} size={15} />
        <span>{tab.label}</span>
      </button>
    {/each}
  </nav>

  <div class="topbar-right">
    <button
      class="repo-chip"
      onclick={() => (app.connectOpen = true)}
      title={app.mode === 'demo'
        ? 'Running on the demo disk — click to connect a GitHub workspace'
        : `${app.authed ? 'Connected to' : 'Reading'} ${app.workspaceRepo}@${app.workspaceBranch}`}
    >
      <span class="repo-dot" data-mode={app.mode} data-auth={app.authed}></span>
      <Icon name={app.mode === 'demo' ? 'hardDrive' : app.authed ? 'github' : 'lock'} size={13} />
      <span class="repo-name">{app.workspaceLabel}</span>
      {#if app.mode !== 'demo'}
        <span class="repo-branch">{app.workspaceBranch}</span>
      {/if}
    </button>

    {#if app.view === 'graph'}
      <button class="icon-btn boxed inspector-toggle" class:active={app.inspectorOpen} onclick={toggleInspector} title={app.inspectorOpen ? 'Hide inspector' : 'Show inspector & pulse'} aria-label="Toggle inspector">
        <Icon name="panelRight" size={16} />
      </button>
      <button class="btn primary run-btn" onclick={fire} disabled={firing} title="Re-fire all sources and let the flows settle">
        <Icon name={firing ? 'loader' : 'play'} size={13} class={firing ? 'spin' : ''} />
        <span>{firing ? 'Running…' : 'Run flow'}</span>
      </button>
    {/if}

    <button class="btn ghost palette-btn" onclick={() => (app.paletteOpen = true)} title={`Command palette (${modKey} K)`}>
      <Icon name="command" size={13} />
      <span class="kbd-label">{modKey} K</span>
    </button>

    {#if app.authed}
      <button class="user-chip" onclick={() => (app.connectOpen = true)} title={`Signed in as @${app.user?.login} — account & workspace`}>
        <span class="user-av">{app.user?.login?.slice(0, 1).toUpperCase() || '?'}</span>
        <span class="user-login">@{app.user?.login}</span>
      </button>
    {:else}
      <button class="btn accent connect-btn" onclick={() => (app.connectOpen = true)} title="Connect a GitHub token to save to a repo">
        <Icon name="github" size={14} />
        <span>Connect</span>
      </button>
    {/if}
  </div>
</header>
