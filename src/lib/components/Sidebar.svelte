<script>
  import { app } from '../app.svelte.js';
  import { GROUPS, NODE_LIST } from '../nodeDefs.js';
  import { rerunKinds } from '../engine.js';
  import { fmtNumber, timeAgo } from '../util.js';
  import Icon from './Icon.svelte';

  let collapsed = $state({});
  let refreshing = $state(false);

  const snap = $derived(app.world.snapshot);
  const tiles = $derived.by(() => {
    const w = snap?.weather;
    const wifi = snap?.wifi;
    const bt = snap?.bluetooth;
    const net = snap?.internet;
    const btc = snap?.blockchain?.btc;
    return [
      {
        view: 'world',
        icon: 'cloudSun',
        tone: '#fbbf24',
        label: 'Weather',
        value: w && w.tempC !== null && w.tempC !== undefined ? `${Math.round(w.tempC)}°` : '—',
        sub: w?.condition || 'no forecast',
      },
      {
        view: 'world',
        icon: 'wifi',
        tone: '#6ee7d0',
        label: 'Wi-Fi',
        value: wifi?.current?.ssid || (wifi?.networks?.length ? `${wifi.networks.length} seen` : '—'),
        sub: wifi?.networks?.length ? `${wifi.networks.length} nearby` : 'no scan yet',
      },
      {
        view: 'world',
        icon: 'bluetooth',
        tone: '#7dd3fc',
        label: 'Bluetooth',
        value: bt?.devices?.length ? `${bt.devices.filter((d) => d.connected).length} on · ${bt.devices.length}` : '—',
        sub: bt?.devices?.length ? 'connected · known' : 'no scan yet',
      },
      {
        view: 'world',
        icon: 'globe',
        tone: '#8ab4ff',
        label: 'Internet',
        value: net?.publicIp || (net?.online ? 'online' : '—'),
        sub: net?.latencyMs !== null && net?.latencyMs !== undefined ? `${net.latencyMs} ms · ${net.city || net.isp || 'live'}` : net?.isp || 'not probed',
      },
      {
        view: 'world',
        icon: 'bitcoin',
        tone: '#fbbf24',
        label: 'Bitcoin',
        value: btc?.height ? `#${fmtNumber(btc.height)}` : '—',
        sub: btc?.priceUsd ? `$${fmtNumber(btc.priceUsd)}` : 'live chain',
      },
      {
        view: 'world',
        icon: 'cpu',
        tone: '#94a3b8',
        label: 'Snapshot',
        value: snap ? timeAgo(snap.collectedAt) : 'none',
        sub: app.world.source === 'demo' ? 'sample data' : app.world.source === 'repo' ? 'from collector' : 'run the agent',
      },
    ];
  });

  const grouped = GROUPS.map((g) => ({ ...g, items: NODE_LIST.filter((d) => d.group === g.id) }));

  function add(kind) {
    app.addNode(kind);
    app.sidebarOpen = false;
  }

  function onDragStart(e, kind) {
    e.dataTransfer.setData('application/vantage-kind', kind);
    e.dataTransfer.setData('text/plain', kind);
    e.dataTransfer.effectAllowed = 'copy';
  }

  async function refreshWorld() {
    if (refreshing) return;
    refreshing = true;
    const ok = await app.refreshWorld();
    if (ok) rerunKinds(['wifi', 'bluetooth', 'lan']);
    refreshing = false;
  }
</script>

<aside class="sidebar" class:open={app.sidebarOpen} aria-label="World and node palette">
  <div class="sidebar-scroll">
    <section class="side-section">
      <div class="side-heading">
        <span>World</span>
        <button class="mini-btn" onclick={refreshWorld} disabled={refreshing} title="Refresh the world snapshot from the repo">
          <Icon name="refresh" size={12} class={refreshing ? 'spin' : ''} /> Refresh
        </button>
      </div>
      <div class="tile-grid">
        {#each tiles as tile}
          <button class="tile" onclick={() => app.setView(tile.view)} title={tile.sub} style={`--tone:${tile.tone}`}>
            <span class="tile-icon"><Icon name={tile.icon} size={14} /></span>
            <span class="tile-label">{tile.label}</span>
            <span class="tile-value">{tile.value}</span>
            <span class="tile-sub">{tile.sub}</span>
          </button>
        {/each}
      </div>
      {#if app.world.source === 'demo'}
        <div class="side-note">
          <Icon name="info" size={12} />
          <span>Sample world data. The live snapshot comes from <code>{app.workspaceRepo}</code>.</span>
        </div>
      {/if}
    </section>

    <section class="side-section palette-section">
      <div class="side-heading">
        <span>Nodes</span>
        <span class="side-hint">click to add · drag to place</span>
      </div>
      {#each grouped as group}
        <div class="palette-group">
          <button
            class="palette-group-head"
            onclick={() => (collapsed = { ...collapsed, [group.id]: !collapsed[group.id] })}
            aria-expanded={!collapsed[group.id]}
          >
            <span class="group-dot" style={`background:${group.tone}`}></span>
            <span class="group-name">{group.label}</span>
            <span class="group-hint">{group.hint}</span>
            <span class="group-count">{group.items.length}</span>
            <span class="group-chev" class:closed={collapsed[group.id]}><Icon name="chevronDown" size={12} /></span>
          </button>
          {#if !collapsed[group.id]}
            <div class="palette-items">
              {#each group.items as def (def.kind)}
                <button
                  class="palette-item"
                  draggable="true"
                  ondragstart={(e) => onDragStart(e, def.kind)}
                  onclick={() => add(def.kind)}
                  title={`${def.blurb} — click to add, or drag onto the canvas`}
                >
                  <span class="palette-icon" style={`--tone:${def.tone}`}><Icon name={def.icon} size={14} /></span>
                  <span class="palette-text">
                    <span class="palette-name">{def.title}</span>
                    <span class="palette-blurb">{def.blurb}</span>
                  </span>
                  <span class="palette-plus"><Icon name="plus" size={12} /></span>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </section>
  </div>

  <div class="sidebar-foot">
    <button class="foot-btn" onclick={() => (app.mountsOpen = true)}>
      <Icon name="hardDrive" size={13} />
      <span>Mounts</span>
      <span class="foot-count">{app.mounts.length}</span>
    </button>
    <button class="foot-btn" onclick={() => app.openFileInEditor(null)}>
      <Icon name="fileText" size={13} />
      <span>Editor</span>
    </button>
  </div>
</aside>
