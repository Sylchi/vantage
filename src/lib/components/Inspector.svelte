<script>
  import { app } from '../app.svelte.js';
  import { getNodeDef, GROUP_BY_ID } from '../nodeDefs.js';
  import { runNode, rescheduleNode, runFlow } from '../engine.js';
  import { copyText, pretty, timeAgo } from '../util.js';
  import Icon from './Icon.svelte';

  let copied = $state(false);
  let confirmingDelete = $state(false);
  let deleteTimer = null;
  let copyTimer = null;

  const node = $derived(app.nodes.find((n) => n.id === app.selectedId) || null);
  const def = $derived(node ? getNodeDef(node.data.kind) : null);
  const rt = $derived(node ? app.runtime[node.id] || { status: 'idle', logs: [] } : null);
  const group = $derived(def ? GROUP_BY_ID[def.group] : null);
  const outputText = $derived(rt && rt.output !== undefined ? pretty(rt.output) : '');
  const hasOutput = $derived(rt && rt.output !== undefined);
  const running = $derived(rt?.status === 'running');

  const stats = $derived.by(() => {
    const rts = Object.values(app.runtime || {});
    return {
      nodes: app.nodes.length,
      edges: app.edges.length,
      ok: rts.filter((r) => r.status === 'ok').length,
      running: rts.filter((r) => r.status === 'running').length,
      failed: rts.filter((r) => r.status === 'error').length,
      idle: rts.filter((r) => !r.status || r.status === 'idle').length,
    };
  });

  const modes = [
    { id: 'auto', label: 'Auto', hint: 'Runs on its own timer.' },
    { id: 'flow', label: 'Flow', hint: 'Runs when a value arrives from upstream.' },
    { id: 'manual', label: 'Manual', hint: 'Runs only when you press run.' },
  ];

  $effect(() => {
    // Reset transient UI when a different node is selected or deselected.
    app.selectedId;
    confirmingDelete = false;
    copied = false;
    clearTimeout(deleteTimer);
  });

  function rename(e) {
    if (!node) return;
    app.patchNode(node.id, { label: e.currentTarget.value });
  }

  function renameDone(e) {
    if (!node || !def) return;
    const label = e.currentTarget.value.trim();
    if (!label) {
      e.currentTarget.value = def.title;
      app.patchNode(node.id, { label: def.title });
    }
  }

  function setMode(mode) {
    if (!node) return;
    app.patchNode(node.id, { mode });
    rescheduleNode(node.id);
  }

  function setInterval(e) {
    if (!node) return;
    const n = Math.max(1, Math.round(Number(e.currentTarget.value) || 1));
    app.patchNode(node.id, { interval: n });
    rescheduleNode(node.id);
  }

  function setField(field, rawValue) {
    if (!node) return;
    let value = rawValue;
    if (field.type === 'number') {
      value = rawValue === '' ? '' : Number(rawValue);
      if (value !== '' && !Number.isFinite(value)) return;
    }
    app.updateConfig(node.id, field.key, value);
    rescheduleNode(node.id);
  }

  async function runNow() {
    if (!node) return;
    await runNode(node.id);
  }

  async function copyOutput() {
    const ok = await copyText(outputText);
    if (!ok) {
      app.toast('Clipboard is not available in this browser', 'warn', 2500);
      return;
    }
    copied = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied = false), 1600);
  }

  function editorPathFor(path) {
    const clean = String(path || '')
      .trim()
      .replace(/^\/+/, '');
    if (!clean) return '';
    const first = clean.split('/')[0];
    if (app.mounts.some((m) => m.name === first)) return clean;
    return `home/${clean}`;
  }

  function openInEditor() {
    if (!node) return;
    const target = editorPathFor(node.data.config?.path);
    if (!target) {
      app.toast('Set a file path first', 'warn', 2200);
      return;
    }
    app.openFileInEditor(target);
  }

  function duplicate() {
    if (node) app.duplicateNode(node.id);
  }

  function remove() {
    if (!node) return;
    if (!confirmingDelete) {
      confirmingDelete = true;
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(() => (confirmingDelete = false), 3500);
      return;
    }
    app.deleteNode(node.id);
  }

  function pick(n) {
    app.select(n.id);
  }
</script>

<aside class="inspector" class:open={app.inspectorOpen} aria-label="Inspector">
  {#if node && def}
    <div
      class="insp-head"
      data-ctx-node={node.id}
      data-ctx-path={['readfile', 'write', 'repolist'].includes(node.data.kind) && node.data.config?.path
        ? app.editorPathFor(node.data.config.path)
        : undefined}
    >
      <span class="insp-icon" style={`--tone:${def.tone}`}><Icon name={def.icon} size={17} /></span>
      <div class="insp-titles">
        <input
          class="insp-label"
          value={node.data.label}
          oninput={rename}
          onblur={renameDone}
          onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          aria-label="Node name"
          spellcheck="false"
        />
        <div class="insp-kind">
          <span class="group-dot" style={`background:${group?.tone || def.tone}`}></span>
          {group?.label || def.group} · {def.title}
          <span class="insp-id" title="Node id">{node.id}</span>
        </div>
      </div>
      <button class="icon-btn" onclick={() => app.deselect()} title="Close inspector" aria-label="Close inspector">
        <Icon name="x" size={15} />
      </button>
    </div>

    <div class="insp-scroll">
      <p class="insp-blurb">{def.blurb}.</p>

      {#if rt?.error && rt.status === 'error'}
        <div class="insp-error" role="alert">
          <Icon name="alert" size={14} />
          <span>{rt.error}</span>
        </div>
      {/if}

      <section class="insp-section">
        <h3 class="insp-title">Trigger</h3>
        <div class="segmented" role="group" aria-label="Run mode">
          {#each modes as m}
            <button class:active={node.data.mode === m.id} onclick={() => setMode(m.id)} aria-pressed={node.data.mode === m.id}>
              {m.label}
            </button>
          {/each}
        </div>
        <p class="insp-hint">{modes.find((m) => m.id === node.data.mode)?.hint}</p>
        {#if node.data.mode === 'auto'}
          <label class="field inline">
            <span class="field-label">Every</span>
            <span class="field-inline-row">
              <input
                type="number"
                min="1"
                step="1"
                value={node.data.interval}
                onchange={setInterval}
                aria-label="Interval in seconds"
              />
              <span class="field-suffix">seconds</span>
            </span>
          </label>
        {/if}
        {#if def.noAutoRun && node.data.mode === 'auto'}
          <p class="insp-hint warn">This node only runs when you trigger it, even in Auto.</p>
        {/if}
      </section>

      {#if def.fields.length}
        <section class="insp-section">
          <h3 class="insp-title">Settings</h3>
          {#each def.fields as f (f.key)}
            {@const val = node.data.config?.[f.key] ?? f.default ?? ''}
            {#if f.type === 'toggle'}
              <label class="field toggle">
                <span class="field-text">
                  <span class="field-label">{f.label}</span>
                  {#if f.help}<span class="field-help">{f.help}</span>{/if}
                </span>
                <input type="checkbox" checked={!!val} onchange={(e) => setField(f, e.currentTarget.checked)} />
                <span class="switch" aria-hidden="true"></span>
              </label>
            {:else if f.type === 'select'}
              <label class="field">
                <span class="field-label">{f.label}</span>
                <select value={val} onchange={(e) => setField(f, e.currentTarget.value)}>
                  {#each f.options || [] as opt}
                    <option value={opt}>{f.key === 'type' ? opt : opt}</option>
                  {/each}
                </select>
                {#if f.help}<span class="field-help">{f.help}</span>{/if}
              </label>
            {:else if f.type === 'code'}
              <label class="field">
                <span class="field-label">{f.label}</span>
                <textarea
                  class="code-input"
                  rows="4"
                  spellcheck="false"
                  autocomplete="off"
                  autocapitalize="off"
                  value={val}
                  oninput={(e) => setField(f, e.currentTarget.value)}
                  placeholder="(input) => input"
                ></textarea>
                {#if f.help}<span class="field-help">{f.help}</span>{/if}
              </label>
            {:else if f.type === 'number'}
              <label class="field">
                <span class="field-label">{f.label}</span>
                <input
                  type="number"
                  value={val}
                  min={f.min}
                  max={f.max}
                  step={f.step || 1}
                  onchange={(e) => setField(f, e.currentTarget.value)}
                />
                {#if f.help}<span class="field-help">{f.help}</span>{/if}
              </label>
            {:else}
              <label class="field">
                <span class="field-label">{f.label}</span>
                <input
                  type="text"
                  value={val}
                  placeholder={f.placeholder || ''}
                  spellcheck="false"
                  autocomplete="off"
                  oninput={(e) => setField(f, e.currentTarget.value)}
                />
                {#if f.help}<span class="field-help">{f.help}</span>{/if}
              </label>
            {/if}
          {/each}
          {#if (node.data.kind === 'readfile' || node.data.kind === 'write' || node.data.kind === 'repolist') && node.data.config?.path}
            <button class="btn small ghost wide" onclick={openInEditor}>
              <Icon name="edit" size={13} /> Open in editor
            </button>
          {/if}
        </section>
      {/if}

      <section class="insp-section">
        <div class="insp-title-row">
          <h3 class="insp-title">Output</h3>
          <div class="insp-title-actions">
            <span class="status-pill" data-status={rt?.status || 'idle'}>
              <span class="loom-dot" data-status={rt?.status || 'idle'}></span>
              {rt?.status || 'idle'}
            </span>
            {#if hasOutput}
              <button class="mini-btn" onclick={copyOutput} title="Copy output">
                <Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? 'Copied' : 'Copy'}
              </button>
            {/if}
          </div>
        </div>
        {#if hasOutput}
          <pre class="output-block">{outputText}</pre>
        {:else}
          <p class="insp-empty">Nothing yet — run the node to produce an output.</p>
        {/if}
        {#if rt?.lastRun}
          <p class="insp-hint">
            Last run {timeAgo(rt.lastRun)}{rt.durationMs !== null && rt.durationMs !== undefined ? ` · took ${rt.durationMs} ms` : ''}
          </p>
        {/if}
      </section>

      {#if rt?.logs?.length}
        <section class="insp-section">
          <h3 class="insp-title">Log</h3>
          <div class="log-block">
            {#each rt.logs.slice(-8) as entry}
              <div class="log-line"><span class="log-time">{new Date(entry.at).toLocaleTimeString([], { hour12: false })}</span> {entry.line}</div>
            {/each}
          </div>
        </section>
      {/if}
    </div>

    <div class="insp-foot">
      <button class="btn primary" onclick={runNow} disabled={running}>
        <Icon name={running ? 'loader' : 'play'} size={13} class={running ? 'spin' : ''} />
        {running ? 'Running…' : def.action ? def.action : 'Run node'}
      </button>
      <button class="icon-btn boxed" onclick={duplicate} title="Duplicate node" aria-label="Duplicate node">
        <Icon name="copy" size={14} />
      </button>
      <button
        class="icon-btn boxed danger"
        class:confirming={confirmingDelete}
        onclick={remove}
        title={confirmingDelete ? 'Click again to delete' : 'Delete node'}
        aria-label="Delete node"
      >
        <Icon name="trash" size={14} />
        {#if confirmingDelete}<span class="confirm-text">Delete?</span>{/if}
      </button>
    </div>
  {:else}
    <div class="insp-head">
      <span class="insp-icon" style="--tone:#6ee7d0"><Icon name="activity" size={17} /></span>
      <div class="insp-titles">
        <div class="insp-pulse-title">Pulse</div>
        <div class="insp-kind">What the graph is doing right now</div>
      </div>
      <button class="icon-btn" onclick={() => (app.inspectorOpen = false)} title="Close inspector" aria-label="Close inspector">
        <Icon name="x" size={15} />
      </button>
    </div>

    <div class="insp-scroll">
      <div class="pulse-grid">
        <div class="pulse-stat"><span class="pulse-num">{stats.nodes}</span><span class="pulse-label">nodes</span></div>
        <div class="pulse-stat"><span class="pulse-num">{stats.edges}</span><span class="pulse-label">wires</span></div>
        <div class="pulse-stat good"><span class="pulse-num">{stats.ok}</span><span class="pulse-label">healthy</span></div>
        <div class="pulse-stat" class:bad={stats.failed > 0} class:hot={stats.running > 0}>
          <span class="pulse-num">{stats.failed > 0 ? stats.failed : stats.running > 0 ? stats.running : stats.idle}</span>
          <span class="pulse-label">{stats.failed > 0 ? 'failed' : stats.running > 0 ? 'running' : 'idle'}</span>
        </div>
      </div>

      <button class="btn ghost wide" onclick={async () => { await runFlow(); app.toast('Sources re-fired — flows are settling', 'info', 2200); }}>
        <Icon name="play" size={13} /> Re-fire all sources
      </button>

      <section class="insp-section">
        <h3 class="insp-title">Nodes</h3>
        <div class="pulse-list">
          {#each app.nodes as n (n.id)}
            {@const d = getNodeDef(n.data.kind)}
            {@const r = app.runtime[n.id]}
            <button class="pulse-row" class:active={n.id === app.selectedId} onclick={() => pick(n)}>
              <span class="pulse-dot" data-status={r?.status || 'idle'}></span>
              <span class="pulse-icon" style={`--tone:${d?.tone || '#94a3b8'}`}><Icon name={d?.icon || 'info'} size={12} /></span>
              <span class="pulse-name">{n.data.label}</span>
              <span class="pulse-mode">{n.data.mode}</span>
              <span class="pulse-chev"><Icon name="chevronRight" size={12} /></span>
            </button>
          {/each}
          {#if !app.nodes.length}
            <p class="insp-empty">The canvas is empty. Add a node from the palette.</p>
          {/if}
        </div>
      </section>

      {#if app.mode === 'public' && app.authed}
        <section class="insp-section">
          <h3 class="insp-title">Recent commits</h3>
          {#if app.commits.length}
            <div class="commit-list">
              {#each app.commits.slice(0, 6) as c (c.sha)}
                <a class="commit-row" href={`https://github.com/${app.workspaceRepo}/commit/${c.fullSha}`} target="_blank" rel="noopener noreferrer" title={c.message}>
                  <span class="commit-sha">{c.sha}</span>
                  <span class="commit-msg">{c.message}</span>
                  <span class="commit-time">{timeAgo(c.date)}</span>
                </a>
              {/each}
            </div>
          {:else}
            <p class="insp-empty">No commits yet in {app.workspaceRepo}.</p>
          {/if}
        </section>
      {/if}

      <section class="insp-section">
        <h3 class="insp-title">Toasts from the loom</h3>
        <ul class="tips">
          <li>Drag from a node's right port to another node's left port to wire a flow.</li>
          <li>Select a node to configure it here. Its output updates as it runs.</li>
          <li>Press <kbd>⌘K</kbd> / <kbd>Ctrl K</kbd> for the command palette; <kbd>Backspace</kbd> removes a selected node.</li>
          <li>Every edit autosaves to <code>.vantage/graph.json</code> when a token is connected.</li>
        </ul>
      </section>
    </div>
  {/if}
</aside>
