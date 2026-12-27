<script>
  import { tick } from 'svelte';
  import { ctxMenu, closeContextMenu } from '../context.svelte.js';
  import Icon from './Icon.svelte';

  let menuEl = $state(null);
  let pos = $state({ x: 0, y: 0, ready: false });
  let active = $state(-1);

  const enabled = $derived(
    ctxMenu.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item && !item.sep && !item.disabled)
      .map(({ index }) => index),
  );

  // Position + measure + viewport clamp whenever the menu opens or its content changes.
  $effect(() => {
    if (!ctxMenu.open) return;
    const x = ctxMenu.x;
    const y = ctxMenu.y;
    ctxMenu.items;
    active = -1;
    pos = { x, y, ready: false };
    tick().then(() => {
      if (!ctxMenu.open || !menuEl) return;
      const rect = menuEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // offsetWidth/Height are unaffected by the open scale animation.
      const w = menuEl.offsetWidth || rect.width;
      const h = menuEl.offsetHeight || rect.height;
      const nx = Math.max(8, Math.min(x, vw - w - 8));
      const ny = Math.max(8, Math.min(y, vh - h - 8));
      pos = { x: nx, y: ny, ready: true };
    });
  });

  // Global dismiss + keyboard navigation while the menu is open.
  $effect(() => {
    if (!ctxMenu.open) return;

    function onPointerDown(event) {
      if (menuEl && event.target instanceof Node && menuEl.contains(event.target)) return;
      closeContextMenu();
    }

    function onKeydown(event) {
      if (!ctxMenu.open) return;
      const key = event.key;
      if (key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        closeContextMenu();
        return;
      }
      if (key === 'Tab') {
        closeContextMenu();
        return;
      }
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
        if (!enabled.length) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const cur = enabled.indexOf(active);
        if (key === 'Home') active = enabled[0];
        else if (key === 'End') active = enabled[enabled.length - 1];
        else if (key === 'ArrowDown') active = cur < 0 ? enabled[0] : enabled[(cur + 1) % enabled.length];
        else active = cur < 0 ? enabled[enabled.length - 1] : enabled[(cur - 1 + enabled.length) % enabled.length];
        return;
      }
      if (key === 'Enter' || key === ' ') {
        if (active < 0 || !enabled.includes(active)) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        runItem(ctxMenu.items[active]);
      }
    }

    function onDismiss() {
      closeContextMenu();
    }

    window.addEventListener('keydown', onKeydown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    return () => {
      window.removeEventListener('keydown', onKeydown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
    };
  });

  function runItem(item) {
    if (!item || item.sep || item.disabled) return;
    closeContextMenu();
    try {
      const result = item.action?.();
      if (result && typeof result.catch === 'function') result.catch((e) => console.error('[context menu]', e));
    } catch (e) {
      console.error('[context menu]', e);
    }
  }
</script>

{#if ctxMenu.open}
  <div
    class="ctx-menu"
    bind:this={menuEl}
    role="menu"
    aria-label={ctxMenu.title || 'Context menu'}
    style={`left:${pos.x}px; top:${pos.y}px; visibility:${pos.ready ? 'visible' : 'hidden'}`}
    oncontextmenu={(e) => {
      e.preventDefault();
      e.stopPropagation();
    }}
  >
    {#if ctxMenu.title || ctxMenu.subtitle}
      <div class="ctx-head">
        {#if ctxMenu.icon}<span class="ctx-head-icon"><Icon name={ctxMenu.icon} size={15} /></span>{/if}
        <div class="ctx-head-text">
          {#if ctxMenu.title}<div class="ctx-title">{ctxMenu.title}</div>{/if}
          {#if ctxMenu.subtitle}<div class="ctx-sub" title={ctxMenu.subtitle}>{ctxMenu.subtitle}</div>{/if}
        </div>
      </div>
      {#if ctxMenu.items.length}<div class="ctx-sep" role="separator"></div>{/if}
    {/if}

    {#each ctxMenu.items as item, i (i)}
      {#if item.sep}
        <div class="ctx-sep" role="separator"></div>
      {:else}
        <button
          type="button"
          class="ctx-item"
          class:active={active === i}
          class:danger={!!item.danger}
          role="menuitem"
          disabled={!!item.disabled}
          onmouseenter={() => {
            if (!item.disabled) active = i;
          }}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => runItem(item)}
          title={item.hint || item.label}
        >
          <span class="ctx-ico"><Icon name={item.icon || 'chevronRight'} size={14} /></span>
          <span class="ctx-label">{item.label}</span>
          {#if item.hint}<span class="ctx-hint">{item.hint}</span>{/if}
        </button>
      {/if}
    {/each}

    {#if !ctxMenu.items.length}
      <div class="ctx-empty">No actions for this element</div>
    {/if}
  </div>
{/if}
