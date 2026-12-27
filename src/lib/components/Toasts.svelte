<script>
  import { app } from '../app.svelte.js';
  import Icon from './Icon.svelte';

  function iconFor(tone) {
    if (tone === 'error') return 'alert';
    if (tone === 'success') return 'check';
    if (tone === 'warn') return 'alert';
    return 'info';
  }
</script>

<div class="toasts" aria-live="polite" aria-atomic="false">
  {#each app.toasts as t (t.id)}
    <button class="toast" data-tone={t.tone || 'info'} onclick={() => app.dismissToast(t.id)} title="Dismiss">
      <span class="toast-ico"><Icon name={iconFor(t.tone)} size={14} /></span>
      <span class="toast-msg">{t.message}</span>
    </button>
  {/each}
</div>
