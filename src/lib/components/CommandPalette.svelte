<script>
  import { app } from '../app.svelte.js';
  import { NODE_LIST } from '../nodeDefs.js';
  import { runFlow, rerunKinds } from '../engine.js';
  import { flowBridge } from '../bridge.js';
  import Icon from './Icon.svelte';

  let query = $state('');
  let index = $state(0);
  let inputEl = $state(null);
  let wasOpen = false;

  const commands = $derived.by(() => {
    const list = [
      { id: 'go-graph', group: 'Go', label: 'Go to Graph', hint: 'the node canvas', icon: 'layers', run: () => app.setView('graph') },
      { id: 'go-world', group: 'Go', label: 'Go to World', hint: 'Wi-Fi, Bluetooth, LAN, internet, Bitcoin', icon: 'globe', run: () => app.setView('world') },
      { id: 'go-files', group: 'Go', label: 'Go to Files', hint: 'browse & edit mounted repos', icon: 'fileText', run: () => app.setView('files') },
      {
        id: 'run-flow',
        group: 'Run',
        label: 'Run flow',
        hint: 're-fire every auto source and let the graph settle',
        icon: 'play',
        run: async () => {
          await runFlow();
          app.toast('Re-fired sources — flows are settling', 'info', 2200);
        },
      },
      {
        id: 'fit-view',
        group: 'Run',
        label: 'Fit graph to screen',
        hint: 'zoom the canvas so every node is visible',
        icon: 'search',
        run: () => {
          app.setView('graph');
          setTimeout(() => flowBridge.fitView?.(), 140);
        },
      },
      { id: 'save-graph', group: 'Run', label: 'Save graph now', hint: 'commit .vantage/graph.json', icon: 'save', run: () => app.saveNow() },
      {
        id: 'refresh-world',
        group: 'Run',
        label: 'Refresh world snapshot',
        hint: 're-read world/snapshot.json and re-run world nodes',
        icon: 'refresh',
        run: async () => {
          const ok = await app.refreshWorld();
          if (ok) rerunKinds(['wifi', 'bluetooth', 'lan']);
        },
      },
      {
        id: 'account',
        group: 'Workspace',
        label: app.authed ? 'Account & workspace…' : 'Connect GitHub…',
        hint: app.authed ? `signed in as @${app.user?.login}` : 'paste a fine-grained token to save to a repo',
        icon: 'github',
        run: () => {
          app.connectError = '';
          app.connectOpen = true;
        },
      },
      { id: 'mounts', group: 'Workspace', label: 'Manage mounts…', hint: 'attach more repos to the filesystem', icon: 'hardDrive', run: () => (app.mountsOpen = true) },
    ];
    if (app.authed) {
      list.push({
        id: 'signout',
        group: 'Workspace',
        label: 'Sign out',
        hint: 'forget the token cookie and go read-only',
        icon: 'logout',
        run: () => app.disconnect(),
      });
    }
    for (let i = 0; i < NODE_LIST.length; i++) {
      const def = NODE_LIST[i];
      list.push({
        id: `add-${def.kind}`,
        group: 'Add node',
        label: `Add ${def.title}`,
        hint: def.blurb,
        icon: def.icon,
        tone: def.tone,
        run: () => app.addNode(def.kind),
      });
    }
    return list;
  });

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    const words = q.split(/\s+/);
    return commands.filter((c) => {
      const hay = `${c.group} ${c.label} ${c.hint} ${c.id}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  });

  $effect(() => {
    if (app.paletteOpen && !wasOpen) {
      wasOpen = true;
      query = '';
      index = 0;
      requestAnimationFrame(() => inputEl?.focus());
    } else if (!app.paletteOpen) {
      wasOpen = false;
    }
  });

  function close() {
    app.paletteOpen = false;
  }

  function setIndex(i) {
    const n = filtered.length;
    if (!n) return;
    index = ((i % n) + n) % n;
    requestAnimationFrame(() => document.getElementById(`pal-item-${index}`)?.scrollIntoView({ block: 'nearest' }));
  }

  function execute(cmd) {
    if (!cmd) return;
    close();
    try {
      const res = cmd.run();
      if (res && typeof res.catch === 'function') {
        res.catch((e) => app.toast(e?.message || String(e), 'error'));
      }
    } catch (e) {
      app.toast(e?.message || String(e), 'error');
    }
  }

  function onInput(e) {
    query = e.currentTarget.value;
    index = 0;
  }

  function onKeydown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex(index + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex(index - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(filtered[index]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  }
</script>

{#if app.paletteOpen}
  <div class="palette-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
    <div class="palette" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="palette-input-row">
        <Icon name="search" size={16} />
        <input
          bind:this={inputEl}
          class="palette-input"
          type="text"
          value={query}
          oninput={onInput}
          onkeydown={onKeydown}
          placeholder="Search commands and nodes…"
          spellcheck="false"
          autocomplete="off"
          aria-label="Search commands"
        />
        <kbd class="palette-esc">esc</kbd>
      </div>
      <div class="palette-list" role="listbox" aria-label="Commands">
        {#if filtered.length === 0}
          <div class="palette-empty">
            <Icon name="search" size={18} />
            <span>No command matches “{query}”.</span>
          </div>
        {/if}
        {#each filtered as cmd, i (cmd.id)}
          {#if i === 0 || filtered[i - 1].group !== cmd.group}
            <div class="palette-group-label">{cmd.group}</div>
          {/if}
          <button
            id={`pal-item-${i}`}
            class="palette-item"
            class:active={i === index}
            role="option"
            aria-selected={i === index}
            onclick={() => execute(cmd)}
            onmouseenter={() => (index = i)}
          >
            <span class="palette-ico" style={cmd.tone ? `--tone:${cmd.tone}` : ''}><Icon name={cmd.icon} size={14} /></span>
            <span class="palette-label">{cmd.label}</span>
            <span class="palette-hint">{cmd.hint}</span>
            {#if i === index}<span class="palette-enter">↵</span>{/if}
          </button>
        {/each}
      </div>
      <div class="palette-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
        <span><kbd>↵</kbd> run</span>
        <span><kbd>esc</kbd> close</span>
        <span class="palette-foot-right">{filtered.length} of {commands.length}</span>
      </div>
    </div>
  </div>
{/if}
