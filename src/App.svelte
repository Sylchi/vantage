<script module>
  import LoomNode from './lib/components/LoomNode.svelte';

  // Stable identity: custom node components for <SvelteFlow nodeTypes>.
  const nodeTypes = { vantage: LoomNode };
</script>

<script>
  import { onMount, untrack } from 'svelte';
  import { SvelteFlow, Background, BackgroundVariant } from '@xyflow/svelte';
  import { app } from './lib/app.svelte.js';
  import { buildDefaultGraph } from './lib/defaultGraph.js';
  import { onGraphReload, start, triggerAfterConnect } from './lib/engine.js';
  import { flowBridge } from './lib/bridge.js';
  import TopBar from './lib/components/TopBar.svelte';
  import FlowBridge from './lib/components/FlowBridge.svelte';
  import Sidebar from './lib/components/Sidebar.svelte';
  import Inspector from './lib/components/Inspector.svelte';
  import WorldView from './lib/components/WorldView.svelte';
  import FilesView from './lib/components/FilesView.svelte';
  import ConnectModal from './lib/components/ConnectModal.svelte';
  import MountsModal from './lib/components/MountsModal.svelte';
  import CommandPalette from './lib/components/CommandPalette.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import Toasts from './lib/components/Toasts.svelte';
  import Icon from './lib/components/Icon.svelte';

  let engineReady = false;

  onMount(() => {
    // The Pulse panel is an overlay on narrow screens; start with the canvas clear.
    if (window.matchMedia?.('(max-width: 1080px)').matches) app.inspectorOpen = false;
    app.boot();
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
    app.sidebarOpen = false;
  }

  function onPaneClick() {
    app.deselect();
    app.sidebarOpen = false;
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
      if (app.sidebarOpen) app.sidebarOpen = false;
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
</script>

<svelte:window onkeydown={onKeydown} />

<div class="app">
  <TopBar />

  <div class="workspace">
    {#if app.view === 'graph'}
      <Sidebar />
    {/if}

    <main class="main" class:main-world={app.view === 'world'} class:main-files={app.view === 'files'}>
      {#if app.view === 'graph'}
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
      {:else if app.view === 'world'}
        <WorldView />
      {:else if app.view === 'files'}
        <FilesView />
      {/if}
    </main>

    {#if app.view === 'graph'}
      <Inspector />
    {/if}
  </div>

  <StatusBar />
</div>

<ConnectModal />
<MountsModal />
<CommandPalette />
<Toasts />
