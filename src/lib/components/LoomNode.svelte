<script>
  import { Handle, Position } from '@xyflow/svelte';
  import { app } from '../app.svelte.js';
  import { chat } from '../chat.svelte.js';
  import { ctxmenu } from '../ctxmenu.js';
  import { getNodeDef } from '../nodeDefs.js';
  import { runNode } from '../engine.js';
  import { copyText, timeAgo } from '../util.js';
  import Icon from './Icon.svelte';

  let { id, data, selected = false } = $props();

  const def = $derived(getNodeDef(data?.kind));
  const rt = $derived(app.runtime[id] || { status: 'idle' });
  const isSelected = $derived(app.selectedId === id || selected === true);
  const tone = $derived(def?.tone || '#94a3b8');
  const status = $derived(rt.status || 'idle');
  const busy = $derived(status === 'running');

  const preview = $derived.by(() => {
    if (!def) return { headline: 'Unknown node', sub: data?.kind ? `kind: ${data.kind}` : 'missing type' };
    const config = data?.config || {};
    if (rt.output === undefined) {
      if (status === 'error' && rt.error) return { headline: 'Failed', sub: rt.error };
      return def.preview ? def.preview(undefined, config) : { headline: '—', sub: 'no output yet' };
    }
    try {
      return def.preview ? def.preview(rt.output, config) : { headline: String(rt.output), sub: '' };
    } catch {
      return { headline: 'Output ready', sub: 'open the inspector to inspect it' };
    }
  });

  const modeLabel = $derived.by(() => {
    const mode = data?.mode || def?.mode || 'flow';
    if (mode === 'auto') return `auto · ${data?.interval ?? def?.interval ?? 30}s`;
    return mode;
  });

  const statusLabel = $derived(
    status === 'running' ? 'running' : status === 'ok' ? 'healthy' : status === 'error' ? 'failed' : 'idle',
  );

  const headlineMono = $derived(
    ['clock', 'internet', 'blockchain', 'dns'].includes(data?.kind) || typeof rt.output === 'string',
  );

  async function fire(e) {
    e?.stopPropagation?.();
    await runNode(id);
  }

  function nodeMenu() {
    const label = data?.label || def?.title || 'Node';
    const configPath = data?.config?.path ? app.editorPathFor(data.config.path) : '';
    const items = [
      { label: 'Inspect node in editor', icon: 'edit', hint: 'jump to it', action: () => app.jumpToNode(id) },
      { label: 'Run node now', icon: 'play', disabled: busy, action: () => runNode(id) },
    ];
    if (configPath) {
      items.push({
        label: 'Open path in editor',
        icon: 'fileText',
        hint: configPath,
        action: () => app.openFileInEditor(configPath),
      });
    }
    items.push(
      { sep: true },
      { label: 'Duplicate node', icon: 'copy', action: () => app.duplicateNode(id) },
      {
        label: 'Copy node id',
        icon: 'copy',
        action: async () => {
          const ok = await copyText(id);
          app.toast(ok ? `Copied ${id}` : 'Could not copy the node id', ok ? 'success' : 'warn', 1800);
        },
      },
      {
        label: 'Ask assistant about this node',
        icon: 'sparkles',
        action: () => chat.askAbout(`About the "${label}" (${data?.kind}) node: `),
      },
      { sep: true },
      { label: 'Delete node', icon: 'trash', danger: true, action: () => app.deleteNode(id) },
    );
    return {
      title: label,
      subtitle: `${def?.title || data?.kind || 'node'} · ${id}`,
      icon: def?.icon || 'info',
      items,
    };
  }
</script>

<div
  class="loom-node"
  class:selected={isSelected}
  class:errored={status === 'error'}
  class:running={busy}
  style={`--tone:${tone}`}
  data-ctx-node={id}
  use:ctxmenu={nodeMenu}
>
  <Handle type="target" position={Position.Left} id="in" class="loom-handle" />
  <Handle type="source" position={Position.Right} id="out" class="loom-handle" />

  <header class="loom-head">
    <span class="loom-icon"><Icon name={def?.icon || 'info'} size={15} /></span>
    <div class="loom-titles">
      <div class="loom-title" title={data?.label}>{data?.label || def?.title || 'Node'}</div>
      <div class="loom-kind">{def?.title || data?.kind}</div>
    </div>
    <span class="loom-status" data-status={status} title={statusLabel}>
      <span class="loom-dot"></span>
      <span class="loom-mode">{modeLabel}</span>
    </span>
  </header>

  <div class="loom-preview">
    <div class="loom-headline" class:mono={headlineMono} title={String(preview.headline ?? '')}>{preview.headline}</div>
    {#if preview.sub}
      <div class="loom-sub" title={String(preview.sub)}>{preview.sub}</div>
    {/if}
    {#if preview.items?.length}
      <ul class="loom-items">
        {#each preview.items.slice(0, 3) as item}
          <li title={[item.label, item.value, item.meta].filter(Boolean).join(' · ')}>
            <span class="loom-item-label">{item.label}</span>
            {#if item.pct !== undefined && item.pct !== null}
              <span class="loom-bar">
                <span style={`width:${Math.max(5, Math.min(100, Number(item.pct) || 0))}%`}></span>
              </span>
            {/if}
            {#if item.value !== undefined && item.value !== null && item.value !== ''}
              <span class="loom-item-value">{item.value}</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  {#if status === 'error' && rt.error}
    <div class="loom-error" title={rt.error}>
      <Icon name="alert" size={12} />
      <span>{rt.error}</span>
    </div>
  {/if}

  <footer class="loom-foot">
    <span class="loom-meta">
      {#if status === 'running'}
        working…
      {:else if rt.lastRun}
        ran {timeAgo(rt.lastRun)}{rt.durationMs !== null && rt.durationMs !== undefined ? ` · ${rt.durationMs} ms` : ''}
      {:else}
        not run yet
      {/if}
    </span>
    <div class="loom-actions nodrag nopan">
      {#if def?.action}
        <button class="loom-action" onclick={fire} disabled={busy} title={`Run ${data?.label || def.title}`}>
          {#if busy}<Icon name="loader" size={12} class="spin" />{/if}
          {busy ? 'Working…' : def.action}
        </button>
      {:else}
        <button class="loom-run" onclick={fire} disabled={busy} title="Run this node now" aria-label="Run node">
          <Icon name={busy ? 'loader' : 'play'} size={12} class={busy ? 'spin' : ''} />
        </button>
      {/if}
    </div>
  </footer>
</div>
