<script>
  import { app } from '../app.svelte.js';
  import { chat } from '../chat.svelte.js';
  import { wm, WIN_DEFS, VIEW_IDS } from '../wm.svelte.js';
  import Icon from './Icon.svelte';

  const ORDER = ['graph', 'world', 'files', 'inspector', 'sidebar', 'chat', 'data'];
  const LABELS = {
    graph: 'Graph',
    world: 'World',
    files: 'Files',
    inspector: 'Inspector',
    sidebar: 'World & nodes',
    chat: 'Assistant',
    data: 'Data',
  };

  function isOpen(id) {
    const w = wm.wins[id];
    if (id === 'chat') return w.open && chat.open;
    return w.open;
  }

  function activate(id) {
    if (VIEW_IDS.includes(id)) {
      app.setView(id);
      return;
    }
    if (id === 'chat') {
      if (wm.wins.chat.open && chat.open && wm.active === 'chat') wm.close('chat');
      else wm.open('chat');
      return;
    }
    const w = wm.wins[id];
    if (w.open && wm.active === id) wm.close(id);
    else wm.open(id);
  }

  function badge(id) {
    if (id === 'chat' && chat.unread > 0 && !chat.open) return chat.unread > 99 ? '99+' : String(chat.unread);
    if (id === 'graph') return String(app.nodes.length);
    if (id === 'chat' && chat.busy) return '…';
    return '';
  }
</script>

<footer class="dockbar" aria-label="Window dock">
  <div class="dock-apps">
    {#each ORDER as id (id)}
      {@const w = wm.wins[id]}
      {@const open = isOpen(id)}
      {@const active = wm.active === id}
      <button
        type="button"
        class="dock-item"
        class:open
        class:active
        class:pinned={w.pinned}
        onclick={() => activate(id)}
        title={`${WIN_DEFS[id].title}${open ? (active && !VIEW_IDS.includes(id) ? ' · click to minimise' : ' · click to focus') : ' · click to open'}`}
        aria-pressed={open}
        data-dock={id}
      >
        <span class="dock-ico"><Icon name={WIN_DEFS[id].icon} size={14} /></span>
        <span class="dock-label">{LABELS[id]}</span>
        {#if badge(id)}<span class="dock-badge">{badge(id)}</span>{/if}
        {#if w.pinned}<span class="dock-pin" aria-hidden="true"><Icon name="pin" size={10} /></span>{/if}
        <span class="dock-dot" aria-hidden="true"></span>
      </button>
    {/each}
  </div>
  <div class="dock-right">
    <button
      type="button"
      class="dock-tool"
      class:is-on={wm.gridSnap}
      onclick={() => { wm.gridSnap = !wm.gridSnap; wm.persist(); }}
      title={wm.gridSnap ? 'Snap to an 8px grid while dragging and resizing (on)' : 'Snap to an 8px grid while dragging and resizing (off)'}
      aria-pressed={wm.gridSnap}
      data-dock-grid
    >
      <Icon name="grid" size={13} />
      <span>Snap 8px</span>
    </button>
    <button type="button" class="dock-tool" onclick={() => wm.resetLayout()} title="Reset every window to the default workspace layout">
      <Icon name="layout" size={13} />
      <span>Reset layout</span>
    </button>
  </div>
</footer>
