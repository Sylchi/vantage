<script>
  import { onDestroy } from 'svelte';
  import { app } from '../app.svelte.js';
  import { chat } from '../chat.svelte.js';
  import { wm, WIN_DEFS, GRID } from '../wm.svelte.js';
  import Icon from './Icon.svelte';

  let { id, children } = $props();

  const def = WIN_DEFS[id];
  const win = $derived(wm.wins[id]);
  const floating = $derived(win.zone === 'float');
  const zStyle = $derived(wm.zIndex(id));

  let mounted = $state(false);
  let winEl = $state(null);
  let drag = null;
  let resize = null;

  $effect(() => {
    if (win.open) mounted = true;
  });

  const subtitle = $derived.by(() => {
    switch (id) {
      case 'graph':
        return `${app.nodes.length} nodes · ${app.edges.length} wires`;
      case 'world':
        return app.world.snapshot ? (app.world.source === 'demo' ? 'sample snapshot' : 'world snapshot') : 'no snapshot yet';
      case 'files':
        return `${app.mounts.length} mount${app.mounts.length === 1 ? '' : 's'}`;
      case 'inspector': {
        const n = app.nodes.find((x) => x.id === app.selectedId);
        return n ? n.data?.label || n.data?.kind : 'no selection';
      }
      case 'sidebar':
        return 'world & palette';
      case 'chat':
        return chat.status === 'online' ? 'online' : chat.status === 'auth' ? 'password rejected' : chat.status === 'checking' ? 'connecting…' : 'offline';
      case 'data':
        return 'SVAR grid';
      default:
        return '';
    }
  });

  const rect = $derived(floating ? { x: win.x, y: win.y, w: win.w, h: win.h } : wm.dockedRect(id));
  const style = $derived(`left:${rect.x}px; top:${rect.y}px; width:${rect.w}px; height:${rect.h}px; z-index:${zStyle}`);
  const cls = $derived(
    [
      'win',
      `win-${id}`,
      floating ? 'float' : 'docked',
      `zone-${win.zone}`,
      win.pinned && 'pinned',
      !floating && rect.overlay && 'overlay',
      wm.active === id && 'active-win',
      !win.open && 'closed',
    ]
      .filter(Boolean)
      .join(' '),
  );

  const pinTitle = $derived(win.pinned ? 'Unpin from top' : 'Pin to top (stay above other windows)');
  const floatTitle = $derived(floating ? 'Dock window (or double-click the title bar)' : 'Detach as a floating window (or drag the title bar)');
  const closeTitle = $derived(id === 'chat' ? 'Collapse to chat bubble' : 'Close window (restore it from the dock)');

  function layerRect() {
    const b = wm.layerBounds();
    const el = document.querySelector('.win-layer');
    const r = el?.getBoundingClientRect();
    return { left: r?.left ?? 0, top: r?.top ?? 0, w: b.w, h: b.h };
  }

  // ───────────────────────────── drag & drop docking ─────────────────────────────
  function onHeadPointerDown(e) {
    if (e.button !== 0 || e.target instanceof Element && e.target.closest('button, a, input, select, textarea')) return;
    const w = wm.wins[id];
    const lr = layerRect();
    const r = winEl?.getBoundingClientRect();
    if (!r) return;
    e.preventDefault();
    wm.focus(id, { persist: false });
    drag = {
      px: e.clientX,
      py: e.clientY,
      left: lr.left,
      top: lr.top,
      moved: false,
      zone: w.zone,
      rect: { x: r.left - lr.left, y: r.top - lr.top, w: r.width, h: r.height },
      ox: 0,
      oy: 0,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
  }

  function onDragMove(e) {
    const d = drag;
    if (!d) return;
    const dx = e.clientX - d.px;
    const dy = e.clientY - d.py;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      d.moved = true;
      wm.dragging = id;
      const w = wm.wins[id];
      if (d.zone !== 'float') {
        // Detach from the dock at the pointer: center views use their default
        // floating size; side panels keep their docked width/height.
        const b = wm.layerBounds();
        const isCenter = d.zone === 'center';
        let fw = isCenter ? Math.min(Math.max(def.w, def.minW), b.w - 32) : Math.max(def.minW, d.rect.w);
        let fh = isCenter ? Math.min(Math.max(def.h, def.minH), b.h - 32) : Math.min(Math.max(def.h, 480), b.h - 32);
        fw = Math.max(def.minW, wm.snap(Math.min(fw, b.w - 16)));
        fh = Math.max(def.minH, wm.snap(Math.min(fh, b.h - 16)));
        const nx = e.clientX - d.left - fw / 2;
        const ny = e.clientY - d.top - 16;
        wm.floatWindow(id, { x: nx, y: ny, w: fw, h: fh }, { persist: false });
      }
      d.ox = w.x - (e.clientX - d.left);
      d.oy = w.y - (e.clientY - d.top);
    }
    const w = wm.wins[id];
    const b = wm.layerBounds();
    let nx = wm.snap(e.clientX - d.left + d.ox);
    let ny = wm.snap(e.clientY - d.top + d.oy);
    // Keep part of the title bar reachable even when snapped past an edge.
    nx = Math.max(-w.w + 160, Math.min(nx, b.w - 140));
    ny = Math.max(0, Math.min(ny, b.h - 36));
    // Magnet the snapped edge to the viewport edge when within one grid step.
    if (wm.gridSnap) {
      if (Math.abs(nx - 8) <= GRID) nx = 8;
      if (Math.abs(ny - 8) <= GRID) ny = 8;
      if (Math.abs(nx + w.w - (b.w - 8)) <= GRID) nx = b.w - w.w - 8;
    }
    w.x = nx;
    w.y = ny;

    // Docking hints from the pointer position inside the desktop layer.
    const rx = e.clientX - d.left;
    const ry = e.clientY - d.top;
    let hint = null;
    if (rx < 0 || ry < 0 || rx > b.w || ry > b.h) hint = null;
    else if (ry <= 30) hint = 'center';
    else if (rx <= 30) hint = 'left';
    else if (rx >= b.w - 30) hint = 'right';
    wm.dockHint = hint;
  }

  function onDragEnd(e) {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    const d = drag;
    drag = null;
    wm.dragging = null;
    if (!d) return;
    if (d.moved) {
      const hint = wm.dockHint;
      wm.dockHint = null;
      if (hint && e.type !== 'pointercancel') {
        wm.dockWindow(id, hint);
      } else {
        const w = wm.wins[id];
        if (w.zone === 'float') {
          w.x = wm.snap(Math.max(8, w.x));
          w.y = wm.snap(Math.max(0, w.y));
          wm.clampWin(w, id);
        }
        wm.persist();
      }
    }
  }

  // ───────────────────────────── resize handles ─────────────────────────────
  function onResizeDown(e, dir) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const w = wm.wins[id];
    wm.focus(id, { persist: false });
    resize = { dir, px: e.clientX, py: e.clientY, x: w.x, y: w.y, w: w.w, h: w.h };
    wm.dragging = id;
    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', onResizeEnd);
    window.addEventListener('pointercancel', onResizeEnd);
  }

  function onResizeMove(e) {
    const r = resize;
    if (!r) return;
    const w = wm.wins[id];
    const b = wm.layerBounds();
    const dx = e.clientX - r.px;
    const dy = e.clientY - r.py;
    const maxW = Math.max(def.minW, b.w - 8);
    const maxH = Math.max(def.minH, b.h - 8);
    let nx = r.x;
    let ny = r.y;
    let nw = r.w;
    let nh = r.h;
    if (r.dir.includes('e')) {
      nw = Math.min(maxW, r.x + r.w, Math.max(def.minW, wm.snap(r.w + dx)));
    }
    if (r.dir.includes('s')) {
      nh = Math.min(maxH, r.y + r.h, Math.max(def.minH, wm.snap(r.h + dy)));
    }
    if (r.dir.includes('w')) {
      const right = r.x + r.w;
      nx = Math.max(8, Math.min(right - def.minW, wm.snap(r.x + dx)));
      nw = right - nx;
    }
    if (r.dir.includes('n')) {
      const bottom = r.y + r.h;
      ny = Math.max(0, Math.min(bottom - def.minH, wm.snap(r.y + dy)));
      nh = bottom - ny;
    }
    nw = Math.max(def.minW, Math.min(nw, b.w - 8 - nx));
    nh = Math.max(def.minH, Math.min(nh, b.h - 8 - ny));
    nx = Math.max(8, nx);
    ny = Math.max(0, ny);
    w.x = nx;
    w.y = ny;
    w.w = nw;
    w.h = nh;
  }

  function onResizeEnd() {
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointerup', onResizeEnd);
    window.removeEventListener('pointercancel', onResizeEnd);
    resize = null;
    wm.dragging = null;
    const w = wm.wins[id];
    w.x = wm.snap(w.x);
    w.y = wm.snap(w.y);
    w.w = wm.snap(w.w);
    w.h = wm.snap(w.h);
    wm.clampWin(w, id);
    wm.persist();
  }

  function onDblClick(e) {
    if (e.target instanceof Element && e.target.closest('button')) return;
    wm.toggleFloat(id);
  }

  function onClose() {
    wm.close(id);
  }

  onDestroy(() => {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointerup', onResizeEnd);
    window.removeEventListener('pointercancel', onResizeEnd);
    if (wm.dragging === id) wm.dragging = null;
  });
</script>

<section
  class={cls}
  data-win={id}
  data-zone={win.zone}
  style={style}
  bind:this={winEl}
  aria-label={`${def.title} window`}
  aria-hidden={!win.open}
  onpointerdown={(e) => {
    if (id === 'chat' && e.target instanceof Element && e.target.closest('.chat-head')) onHeadPointerDown(e);
  }}
  ondblclick={(e) => {
    if (id === 'chat' && e.target instanceof Element && e.target.closest('.chat-head')) onDblClick(e);
  }}
>
  <header
    class="win-head"
    onpointerdown={onHeadPointerDown}
    ondblclick={onDblClick}
    title="Drag to move · drop on an edge to dock · double-click to dock or float"
  >
    <span class="win-ico" aria-hidden="true"><Icon name={def.icon} size={14} /></span>
    <span class="win-title">{def.title}</span>
    {#if subtitle}<span class="win-sub">{subtitle}</span>{/if}
    {#if id === 'chat' && wm.wins.chat.open && !chat.open}
      <span class="win-sub">collapsed</span>
    {/if}
    <div class="win-actions">
      <button
        type="button"
        class="win-btn"
        class:is-on={win.pinned}
        onclick={() => wm.togglePin(id)}
        title={pinTitle}
        aria-label={pinTitle}
        aria-pressed={win.pinned}
      >
        <Icon name="pin" size={13} />
      </button>
      <button
        type="button"
        class="win-btn"
        onclick={() => wm.toggleFloat(id)}
        title={floatTitle}
        aria-label={floatTitle}
      >
        <Icon name={floating ? 'dock' : 'float'} size={13} />
      </button>
      <button type="button" class="win-btn win-close" onclick={onClose} title={closeTitle} aria-label={closeTitle}>
        <Icon name="x" size={13} />
      </button>
    </div>
  </header>

  {#if mounted && (win.open || id !== 'chat')}
    <div class="win-body">
      {@render children()}
    </div>
  {/if}

  {#if floating && win.open}
    {#each ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as dir (dir)}
      <span class="win-resize {dir}" role="presentation" onpointerdown={(e) => onResizeDown(e, dir)}></span>
    {/each}
  {/if}
</section>
