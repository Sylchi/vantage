<script>
  import { onMount } from 'svelte';
  import { chat } from '../chat.svelte.js';
  import { clamp } from '../util.js';
  import Icon from './Icon.svelte';

  let bubbleMoved = false;
  let viewport = $state({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  const bubbleStyle = $derived.by(() => {
    const b = chat.bubble;
    const x = b.x ?? Math.max(12, viewport.w - 72);
    const y = b.y ?? Math.max(64, viewport.h - 124);
    return `left:${x}px; top:${y}px`;
  });

  function clampBubble() {
    const b = chat.bubble;
    b.x = clamp(b.x ?? Math.max(8, viewport.w - 72), 8, Math.max(8, viewport.w - 64));
    b.y = clamp(b.y ?? Math.max(8, viewport.h - 124), 8, Math.max(8, viewport.h - 64));
  }

  function onResize() {
    viewport = { w: window.innerWidth, h: window.innerHeight };
    clampBubble();
    chat.persist();
  }

  function startBubbleDrag(e) {
    if (e.button !== 0) return;
    const b = chat.bubble;
    const start = {
      px: e.clientX,
      py: e.clientY,
      bx: b.x ?? Math.max(12, window.innerWidth - 72),
      by: b.y ?? Math.max(64, window.innerHeight - 124),
    };
    let moved = false;
    const onMove = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start.px, ev.clientY - start.py) < 5) return;
      moved = true;
      b.x = clamp(start.bx + ev.clientX - start.px, 8, Math.max(8, window.innerWidth - 64));
      b.y = clamp(start.by + ev.clientY - start.py, 8, Math.max(8, window.innerHeight - 64));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (moved) {
        chat.persist();
        bubbleMoved = true;
        setTimeout(() => (bubbleMoved = false), 0);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function onBubbleClick() {
    if (bubbleMoved) return;
    chat.openPanel();
    setTimeout(() => window.dispatchEvent(new CustomEvent('vantage:focus-chat')), 80);
  }

  onMount(() => {
    viewport = { w: window.innerWidth, h: window.innerHeight };
    clampBubble();
    chat.persist();
    chat.boot();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });
</script>

{#if !chat.open}
  <button
    type="button"
    class="chat-bubble-btn"
    class:busy={chat.busy}
    style={bubbleStyle}
    onpointerdown={startBubbleDrag}
    onclick={onBubbleClick}
    title="Open Vantage assistant"
    aria-label={chat.unread ? `Open Vantage assistant, ${chat.unread} unread` : 'Open Vantage assistant'}
  >
    <span class="chat-bubble-face" aria-hidden="true"><Icon name="message" size={22} /></span>
    {#if chat.unread > 0}<span class="chat-unread">{chat.unread > 99 ? '99+' : chat.unread}</span>{/if}
    <span class="chat-bubble-status" data-status={chat.status}></span>
  </button>
{/if}
