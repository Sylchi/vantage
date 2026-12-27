<script>
  import { app } from '../app.svelte.js';
  import { timeAgo } from '../util.js';
  import Icon from './Icon.svelte';

  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 4000);
    return () => clearInterval(t);
  });

  const rts = $derived(Object.values(app.runtime || {}));
  const running = $derived(rts.filter((r) => r.status === 'running').length);
  const errors = $derived(rts.filter((r) => r.status === 'error').length);
  const healthy = $derived(rts.filter((r) => r.status === 'ok').length);

  const modeLabel = $derived(app.mode === 'demo' ? 'demo disk' : app.authed ? 'connected' : 'read-only');
  const modeTone = $derived(app.mode === 'demo' ? 'amber' : app.authed ? 'good' : 'blue');

  const saveLabel = $derived.by(() => {
    if (app.mode === 'demo') return 'local autosave';
    if (!app.authed) return 'edits stay in this tab';
    switch (app.save.state) {
      case 'saving':
        return 'saving…';
      case 'saved':
        return app.save.at ? `saved ${timeAgo(app.save.at, now)}` : 'saved';
      case 'error':
        return 'save failed';
      default:
        return app.save.state || 'idle';
    }
  });

  const worldLabel = $derived.by(() => {
    const snap = app.world.snapshot;
    if (!snap) return 'no world snapshot';
    const prefix = app.world.source === 'demo' ? 'sample world' : 'world snapshot';
    return `${prefix} · ${timeAgo(snap.collectedAt, now)}`;
  });
</script>

<footer class="statusbar">
  <span class="sb-item sb-mode" data-tone={modeTone} title="Workspace mode">
    <span class="sb-dot"></span>{modeLabel}
  </span>
  <span class="sb-item mono sb-repo" title={app.mode === 'demo' ? 'Demo files live in localStorage' : `${app.workspaceRepo}@${app.workspaceBranch}`}>
    {app.mode === 'demo' ? 'localStorage' : `${app.workspaceRepo}@${app.workspaceBranch}`}
  </span>
  {#if app.user}
    <span class="sb-item">@{app.user.login}</span>
  {/if}
  <span class="sb-sep"></span>
  <span class="sb-item" title={app.save.error || ''}>
    {#if app.mode === 'public' && app.authed && app.save.state === 'saved'}
      <Icon name="gitCommit" size={12} />
    {:else if app.mode === 'public' && !app.authed}
      <Icon name="lock" size={11} />
    {:else}
      <Icon name="save" size={11} />
    {/if}
    {saveLabel}
  </span>
  <span class="sb-item sb-hide-sm"><Icon name="globe" size={11} /> {worldLabel}</span>
  {#if app.offline}
    <span class="sb-item sb-warn"><Icon name="alert" size={11} /> offline — graph keeps running locally</span>
  {/if}

  <span class="sb-spacer"></span>

  <span class="sb-item sb-hide-sm" title="Nodes and wires">
    <Icon name="layers" size={11} /> {app.nodes.length} node{app.nodes.length === 1 ? '' : 's'} · {app.edges.length} wire{app.edges.length === 1 ? '' : 's'}
  </span>
  {#if running > 0}
    <span class="sb-item sb-run"><span class="sb-dot pulse"></span>{running} running</span>
  {/if}
  {#if errors > 0}
    <button class="sb-item sb-err" onclick={() => { app.setView('graph'); if (!app.inspectorOpen) app.inspectorOpen = true; }} title="Some nodes failed — open the graph to inspect">
      <Icon name="alert" size={11} /> {errors} failed
    </button>
  {:else if healthy > 0}
    <span class="sb-item sb-ok"><span class="sb-dot"></span>{healthy} healthy</span>
  {/if}
  <span class="sb-item sb-version">v0.1</span>
</footer>
