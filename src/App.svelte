<script module>
  import LoomNode from './lib/components/LoomNode.svelte';

  // Stable identity: custom node components for <SvelteFlow nodeTypes>.
  const nodeTypes = { vantage: LoomNode };
</script>

<script>
  import { onMount, untrack } from 'svelte';
  import { SvelteFlow, Background, BackgroundVariant } from '@xyflow/svelte';
  import { app } from './lib/app.svelte.js';
  import { chat } from './lib/chat.svelte.js';
  import { wm, WIN_IDS } from './lib/wm.svelte.js';
  import { ctxMenu, closeContextMenu, openContextMenu } from './lib/context.svelte.js';
  import { editingItems, isTextTarget, selectedText } from './lib/ctxmenu.js';
  import { buildDefaultGraph } from './lib/defaultGraph.js';
  import { onGraphReload, rerunKinds, start, triggerAfterConnect } from './lib/engine.js';
  import { flowBridge } from './lib/bridge.js';
  import TopBar from './lib/components/TopBar.svelte';
  import FlowBridge from './lib/components/FlowBridge.svelte';
  import Sidebar from './lib/components/Sidebar.svelte';
  import Inspector from './lib/components/Inspector.svelte';
  import WorldView from './lib/components/WorldView.svelte';
  import FilesView from './lib/components/FilesView.svelte';
  import DataView from './lib/components/DataView.svelte';
  import ConnectModal from './lib/components/ConnectModal.svelte';
  import MountsModal from './lib/components/MountsModal.svelte';
  import CommandPalette from './lib/components/CommandPalette.svelte';
  import ChatOverlay from './lib/components/ChatOverlay.svelte';
  import ChatPanel from './lib/components/ChatPanel.svelte';
  import ContextMenu from './lib/components/ContextMenu.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import DockBar from './lib/components/DockBar.svelte';
  import Window from './lib/components/Window.svelte';
  import Toasts from './lib/components/Toasts.svelte';
  import Icon from './lib/components/Icon.svelte';

  let engineReady = false;
  let layerEl = $state(null);
  let ro = null;

  // The assistant window mirrors the chat store's open/collapsed state, so the
  // bubble, window chrome, dock button and context-menu actions all agree.
  $effect(() => {
    wm.syncChat(!!chat.open);
  });

  onMount(() => {
    app.boot();

    const measure = () => {
      if (layerEl) wm.setBounds(layerEl.clientWidth, layerEl.clientHeight);
    };
    measure();
    // Layout can settle on the next frame (font metrics, dock bar height).
    let raf = requestAnimationFrame(measure);
    if (typeof ResizeObserver !== 'undefined' && layerEl) {
      ro = new ResizeObserver(measure);
      ro.observe(layerEl);
    }
    window.addEventListener('resize', measure);

    // Context menus raised from inside the SVAR file manager hand their spec
    // over as coordinates + items.
    const onFmMenu = (e) => {
      const d = e.detail || {};
      openContextMenu({ clientX: d.x, clientY: d.y }, d.spec || {});
    };
    window.addEventListener('vantage:open-fm-menu', onFmMenu);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      window.removeEventListener('vantage:open-fm-menu', onFmMenu);
      ro?.disconnect();
    };
  });

  // Whenever a graph is adopted (boot, connect, sign out, starter reload) the
  // engine resets runtime state and runs every auto source once.
  $effect(() => {
    if (!app.booted) return;
    // eslint-disable-next-line no-unused-expressions
    app.graphEpoch;
    untrack(() => {
      onGraphReload();
      if (!engineReady) {
        engineReady = true;
        start();
      }
    });
  });

  // ───────────────────────────── flow handlers ─────────────────────────────
  function onBeforeConnect(connection) {
    if (!connection?.source || !connection?.target) return false;
    if (connection.source === connection.target) {
      app.toast('A node cannot feed itself', 'warn', 2200);
      return false;
    }
    if (app.edges.some((e) => e.source === connection.source && e.target === connection.target)) {
      app.toast('Those nodes are already wired', 'warn', 2200);
      return false;
    }
    // Svelte Flow treats the returned value as the edge to add: pass the
    // connection through, or return false to block it.
    return connection;
  }

  function onConnect(connection) {
    app.scheduleSave();
    triggerAfterConnect(connection);
  }

  function onDelete({ nodes, edges }) {
    app.onFlowDelete({ nodes, edges });
  }

  function onNodeClick({ node }) {
    app.select(node.id);
  }

  function onPaneClick() {
    app.deselect();
  }

  function onNodeDragStop() {
    app.scheduleSave();
  }

  // ───────────────────────────── palette drag & drop ─────────────────────────────
  function onDragOver(e) {
    const types = e.dataTransfer?.types;
    const carries = !types || Array.from(types).includes('application/vantage-kind') || Array.from(types).includes('text/plain');
    if (!carries) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }

  function onDrop(e) {
    const kind = e.dataTransfer?.getData('application/vantage-kind') || '';
    if (!kind) return;
    e.preventDefault();
    const center = flowBridge.screenToFlowPosition ? flowBridge.screenToFlowPosition({ x: e.clientX, y: e.clientY }) : null;
    app.addNode(kind, center ? { x: Math.round(center.x - 136), y: Math.round(center.y - 64) } : undefined);
  }

  // ───────────────────────────── keyboard ─────────────────────────────
  function onKeydown(e) {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      app.paletteOpen = !app.paletteOpen;
      return;
    }
    if (e.key === 'Escape') {
      if (ctxMenu.open) {
        closeContextMenu();
        return;
      }
      if (app.paletteOpen) {
        app.paletteOpen = false;
        return;
      }
      if (app.mountsOpen) {
        app.mountsOpen = false;
        return;
      }
      if (app.connectOpen) {
        if (!app.connecting) app.connectOpen = false;
        return;
      }
      if (typeof window !== 'undefined' && window.innerWidth <= 680 && wm.wins.chat.open && chat.open) {
        chat.collapse();
        return;
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 's' && app.view === 'graph' && !app.paletteOpen && !app.connectOpen && !app.mountsOpen) {
      e.preventDefault();
      app.saveNow();
    }
  }

  function loadStarter() {
    app.applyGraph(buildDefaultGraph());
    app.scheduleSave();
    app.toast('Starter graph loaded', 'success', 2000);
  }

  // ───────────────────────────── global context menu ─────────────────────────────
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  const modKey = isMac ? '⌘ K' : 'Ctrl K';

  function elementSummary(target) {
    if (!(target instanceof Element)) return '';
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      return target.getAttribute('aria-label') || target.placeholder || target.tagName.toLowerCase();
    }
    const el = target.closest(
      'button, a, [role="button"], [role="tab"], [role="menuitem"], label, [data-ctx-path], [data-ctx-node], [data-ctx-card], [data-win]',
    );
    if (el) {
      const raw =
        el.getAttribute('aria-label') ||
        el.getAttribute('data-ctx-path') ||
        el.getAttribute('title') ||
        el.textContent ||
        '';
      const clean = raw.replace(/\s+/g, ' ').trim();
      if (clean) return clean.length > 64 ? `${clean.slice(0, 63)}…` : clean;
    }
    const cls = typeof target.className === 'string' ? target.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
    return cls || target.tagName.toLowerCase();
  }

  function regionLabel(target) {
    const regions = [
      ['.topbar', 'Top bar'],
      ['.statusbar', 'Status bar'],
      ['.dockbar', 'Window dock'],
      ['.win-head', 'Window bar'],
      ['.win-chat', 'Assistant window'],
      ['.win-inspector', 'Inspector window'],
      ['.win-sidebar', 'World & nodes window'],
      ['.data-view', 'Data tables'],
      ['.sidebar', 'Sidebar'],
      ['.inspector', 'Inspector'],
      ['.command-palette', 'Command palette'],
      ['.modal-backdrop', 'Dialog'],
      ['.canvas-wrap', 'Graph canvas'],
      ['.world-view', 'World view'],
      ['.files-view', 'Files view'],
    ];
    for (const [sel, label] of regions) {
      if (target.closest(sel)) return label;
    }
    return '';
  }

  function menuSubtitle(target) {
    if (!(target instanceof Element)) return '';
    const region = regionLabel(target);
    const summary = elementSummary(target);
    const pane = target.closest('.svelte-flow__pane, .react-flow__pane');
    if (pane && region) return region;
    if (region && summary) {
      const first = summary.split(/[.\s]/)[0].toLowerCase();
      if (region.toLowerCase().includes(first) || summary.toLowerCase().includes(region.split(' ')[0].toLowerCase())) return region;
      return `${region} · ${summary}`;
    }
    return summary || region;
  }

  function askAboutTarget(target) {
    if (!(target instanceof Element)) {
      chat.askAbout('');
      return;
    }
    const path = target.closest('[data-ctx-path]')?.getAttribute('data-ctx-path');
    if (path) {
      chat.askAbout(`About the workspace file ${path}: `);
      return;
    }
    const nodeId = target.closest('[data-ctx-node]')?.getAttribute('data-ctx-node');
    const node = nodeId ? app.nodes.find((n) => n.id === nodeId) : null;
    if (node) {
      chat.askAbout(`About the "${node.data?.label || node.data?.kind}" (${node.data?.kind}) node: `);
      return;
    }
    const card = target.closest('[data-ctx-card]')?.getAttribute('data-ctx-card');
    if (card) {
      chat.askAbout(`About the ${card} card in the world snapshot: `);
      return;
    }
    const field = target.closest('textarea, input, [contenteditable="true"], [contenteditable=""]');
    const sel = field ? selectedText(field) : String(window.getSelection?.() || '');
    if (sel && sel.trim()) {
      chat.askAbout(`About this selection:\n> ${sel.trim().slice(0, 600).replace(/\n/g, '\n> ')}`);
      return;
    }
    const summary = elementSummary(target);
    chat.askAbout(summary ? `About "${summary.slice(0, 80)}": ` : '');
  }

  function genericMenuItems(target) {
    const items = [];
    const field = target?.closest?.('textarea, input, [contenteditable="true"], [contenteditable=""]');
    if (field && isTextTarget(field)) {
      items.push(...editingItems(field, { toast: (m, t, ms) => app.toast(m, t, ms) }));
      items.push({ sep: true });
    }
    const path = target?.closest?.('[data-ctx-path]')?.getAttribute('data-ctx-path');
    if (path) {
      items.push({ label: `Open ${path} in editor`, icon: 'edit', hint: 'files', action: () => app.openFileInEditor(path) });
    }
    const nodeId = target?.closest?.('[data-ctx-node]')?.getAttribute('data-ctx-node');
    const node = nodeId ? app.nodes.find((n) => n.id === nodeId) : null;
    if (node) {
      items.push({ label: 'Inspect node in editor', icon: 'edit', hint: 'graph', action: () => app.jumpToNode(node.id) });
    }
    const cardId = target?.closest?.('[data-ctx-card]')?.getAttribute('data-ctx-card');
    if (cardId) {
      items.push({ label: 'Jump to World card', icon: 'mapPin', hint: 'world', action: () => app.focusWorldCard(cardId) });
    }
    if (items.length) items.push({ sep: true });

    items.push(
      {
        label: 'Open Files editor',
        icon: 'fileText',
        hint: app.view === 'files' ? 'current' : '',
        disabled: app.view === 'files' && !path,
        action: () => app.setView('files'),
      },
      {
        label: 'Open World view',
        icon: 'globe',
        hint: app.view === 'world' ? 'current' : '',
        disabled: app.view === 'world' && !cardId,
        action: () => app.setView('world'),
      },
      {
        label: 'Open Graph canvas',
        icon: 'layers',
        hint: app.view === 'graph' ? 'current' : '',
        disabled: app.view === 'graph' && !node,
        action: () => app.setView('graph'),
      },
      { sep: true },
      { label: 'Ask assistant about this', icon: 'sparkles', hint: 'chat', action: () => askAboutTarget(target) },
      {
        label: chat.open ? 'Collapse assistant' : 'Open assistant',
        icon: 'message',
        hint: 'chat',
        action: () => {
          const opening = !chat.open;
          chat.toggle();
          if (opening) setTimeout(() => window.dispatchEvent(new CustomEvent('vantage:focus-chat')), 60);
        },
      },
      { label: 'Data tables window', icon: 'table', hint: 'data', action: () => wm.open('data') },
      { label: 'Command palette…', icon: 'command', hint: modKey, action: () => (app.paletteOpen = true) },
      {
        label: 'Refresh world snapshot',
        icon: 'refresh',
        disabled: !!app.world.loading,
        action: async () => {
          const ok = await app.refreshWorld();
          if (ok) rerunKinds(['wifi', 'bluetooth', 'lan']);
        },
      },
    );
    if (app.view === 'graph') {
      items.push({
        label: 'Save graph now',
        icon: 'save',
        hint: 'graph',
        disabled: !app.canWrite,
        action: () => app.saveNow(),
      });
    }
    items.push(
      { sep: true },
      { label: 'Manage mounts…', icon: 'hardDrive', action: () => (app.mountsOpen = true) },
      {
        label: app.authed ? 'Account & workspace…' : 'Connect workspace…',
        icon: 'github',
        action: () => {
          app.connectError = '';
          app.connectOpen = true;
        },
      },
    );
    return items;
  }

  function onContextMenu(e) {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (ctxMenu.open) closeContextMenu();
    const target = e.target instanceof Element ? e.target : null;
    openContextMenu(e, {
      title: 'Vantage',
      subtitle: target ? menuSubtitle(target) : '',
      icon: 'layers',
      items: genericMenuItems(target),
    });
  }
</script>

{#snippet graphSurface()}
  <div class="canvas-wrap" role="application" aria-label="Vantage flow canvas" ondragover={onDragOver} ondrop={onDrop}>
    <SvelteFlow
      bind:nodes={app.nodes}
      bind:edges={app.edges}
      {nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.18, maxZoom: 1 }}
      minZoom={0.2}
      maxZoom={1.9}
      colorMode="dark"
      nodesConnectable={true}
      onbeforeconnect={onBeforeConnect}
      onconnect={onConnect}
      ondelete={onDelete}
      onnodeclick={onNodeClick}
      onpaneclick={onPaneClick}
      onnodedragstop={onNodeDragStop}
    >
      <Background variant={BackgroundVariant.Dots} gap={24} size={1.3} bgColor="transparent" patternColor="#203244" />
      <FlowBridge />
    </SvelteFlow>

    <div class="canvas-controls" aria-label="Canvas zoom controls">
      <button class="icon-btn boxed" onclick={() => flowBridge.zoomIn?.()} title="Zoom in" aria-label="Zoom in"><Icon name="plus" size={15} /></button>
      <button class="icon-btn boxed" onclick={() => flowBridge.zoomOut?.()} title="Zoom out" aria-label="Zoom out"><Icon name="minus" size={15} /></button>
      <button class="icon-btn boxed" onclick={() => flowBridge.fitView?.()} title="Fit graph to screen" aria-label="Fit graph to screen"><Icon name="search" size={14} /></button>
    </div>

    <div class="canvas-hint">
      <span><kbd>drag</kbd> from a port to wire</span>
      <span class="dot-sep">·</span>
      <span><kbd>click</kbd> a node to inspect</span>
      <span class="dot-sep">·</span>
      <span><kbd>scroll</kbd> to zoom</span>
      <span class="dot-sep">·</span>
      <span><kbd>drag</kbd> a title bar to float a window</span>
    </div>

    {#if !app.booting && app.nodes.length === 0}
      <div class="canvas-empty">
        <span class="empty-icon"><Icon name="layers" size={24} /></span>
        <h3>The canvas is empty</h3>
        <p>Add nodes from the palette on the left, or bring back the starter graph.</p>
        <button class="btn accent" onclick={loadStarter}><Icon name="sparkles" size={14} /> Load starter graph</button>
      </div>
    {/if}

    {#if app.booting}
      <div class="canvas-loading">
        <Icon name="loader" size={22} class="spin" />
        <span>Opening workspace…</span>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet surface(id)}
  {#if id === 'graph'}
    {@render graphSurface()}
  {:else if id === 'world'}
    <WorldView />
  {:else if id === 'files'}
    <FilesView />
  {:else if id === 'inspector'}
    <Inspector />
  {:else if id === 'sidebar'}
    <Sidebar />
  {:else if id === 'chat'}
    <ChatPanel />
  {:else if id === 'data'}
    <DataView />
  {/if}
{/snippet}

<svelte:window onkeydown={onKeydown} oncontextmenu={onContextMenu} />

<div class="app">
  <TopBar />

  <div class="workspace os-shell">
    <div class="win-layer" class:grid-on={wm.gridSnap} class:dragging={!!wm.dragging} bind:this={layerEl}>
      {#each WIN_IDS as id (id)}
        <Window {id}>
          {@render surface(id)}
        </Window>
      {/each}

      {#if wm.dockHint}
        {@const pr = wm.dockPreviewRect(wm.dockHint)}
        <div
          class="dock-preview preview-{wm.dockHint}"
          style={`left:${pr.x}px; top:${pr.y}px; width:${pr.w}px; height:${pr.h}px`}
          aria-hidden="true"
        >
          <span><Icon name={wm.dockHint === 'center' ? 'layers' : 'panelRight'} size={14} /> Drop to dock {wm.dockHint}</span>
        </div>
      {/if}
    </div>
  </div>

  <DockBar />
  <StatusBar />
</div>

<ChatOverlay />
<ContextMenu />
<ConnectModal />
<MountsModal />
<CommandPalette />
<Toasts />
