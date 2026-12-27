<script>
  import { onMount, tick } from 'svelte';
  import { chat } from '../chat.svelte.js';
  import { renderMarkdown } from '../markdown.js';
  import { clamp, copyText } from '../util.js';
  import Icon from './Icon.svelte';

  let panelEl = $state(null);
  let scrollerEl = $state(null);
  let inputEl = $state(null);
  let atBottom = $state(true);
  let dragging = $state(false);
  let viewport = $state({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  let bubbleMoved = false;
  let copyTimer = null;
  let wasOpen = chat.open;

  const siteOrigin =
    typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol) ? window.location.origin : 'https://sylchi.github.io';

  const narrow = $derived(viewport.w <= 680);
  const connecting = $derived(chat.status === 'idle' || chat.status === 'checking');
  const online = $derived(chat.status === 'online');
  const lastMsg = $derived(chat.messages.length ? chat.messages[chat.messages.length - 1] : null);
  const showTyping = $derived(
    chat.busy &&
      (!lastMsg ||
        lastMsg.role === 'user' ||
        (lastMsg.role === 'assistant' && !(lastMsg.parts?.length) && !lastMsg.error)),
  );
  const sendDisabled = $derived(!chat.draft.trim() || chat.sending || chat.busy);
  const modelText = $derived(chat.modelLabel || 'OpenCode');

  const statusText = $derived.by(() => {
    if (connecting) return 'connecting…';
    if (chat.status === 'online') return 'online';
    if (chat.status === 'auth') return 'password rejected';
    return 'offline';
  });

  const statusTitle = $derived.by(() => {
    if (chat.status === 'online' && chat.info) {
      return `OpenCode v${chat.info.version || '?'}${chat.info.hostname ? ` on ${chat.info.hostname}` : ''}`;
    }
    return chat.error || 'OpenCode connection';
  });

  const panelStyle = $derived.by(() => {
    if (narrow) return '';
    const g = chat.geometry;
    const x = g.x ?? Math.max(12, viewport.w - g.w - 20);
    const y = g.y ?? Math.max(64, viewport.h - g.h - 44);
    return `left:${x}px; top:${y}px; width:${g.w}px; height:${g.h}px`;
  });

  const bubbleStyle = $derived.by(() => {
    const b = chat.bubble;
    const x = b.x ?? Math.max(12, viewport.w - 72);
    const y = b.y ?? Math.max(64, viewport.h - 124);
    return `left:${x}px; top:${y}px`;
  });

  const suggestions = [
    'What is in this workspace?',
    'Explain what the graph in .vantage/graph.json does.',
    'Summarize the latest world snapshot.',
  ];

  // ───────────────────────────── layout ─────────────────────────────
  function clampPanel() {
    const minW = 320;
    const minH = 360;
    const maxW = Math.max(minW, viewport.w - 16);
    const maxH = Math.max(minH, viewport.h - 16);
    const g = chat.geometry;
    g.w = clamp(g.w, minW, maxW);
    g.h = clamp(g.h, minH, maxH);
    g.x = clamp(g.x ?? Math.max(8, viewport.w - g.w - 20), 8, Math.max(8, viewport.w - g.w - 8));
    g.y = clamp(g.y ?? Math.max(8, viewport.h - g.h - 44), 8, Math.max(8, viewport.h - g.h - 8));
  }

  function clampBubble() {
    const b = chat.bubble;
    b.x = clamp(b.x ?? Math.max(8, viewport.w - 72), 8, Math.max(8, viewport.w - 64));
    b.y = clamp(b.y ?? Math.max(8, viewport.h - 124), 8, Math.max(8, viewport.h - 64));
  }

  function initLayout() {
    viewport = { w: window.innerWidth, h: window.innerHeight };
    if (!narrow) clampPanel();
    clampBubble();
    chat.persist();
  }

  function onResize() {
    viewport = { w: window.innerWidth, h: window.innerHeight };
    if (window.innerWidth > 680) {
      clampPanel();
      clampBubble();
    }
  }

  // ───────────────────────────── drag & resize ─────────────────────────────
  function startMove(e) {
    if (e.button !== 0 || narrow || !(e.target instanceof Element)) return;
    if (e.target.closest('button, a, input, textarea, select, label')) return;
    e.preventDefault();
    const g = chat.geometry;
    const start = {
      px: e.clientX,
      py: e.clientY,
      gx: g.x ?? Math.max(12, viewport.w - g.w - 20),
      gy: g.y ?? Math.max(64, viewport.h - g.h - 44),
    };
    dragging = true;
    const onMove = (ev) => {
      g.x = clamp(start.gx + ev.clientX - start.px, 8, Math.max(8, window.innerWidth - g.w - 8));
      g.y = clamp(start.gy + ev.clientY - start.py, 8, Math.max(8, window.innerHeight - g.h - 8));
    };
    const onUp = () => {
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      chat.persist();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function startResize(e, dir) {
    if (e.button !== 0 || narrow) return;
    e.preventDefault();
    e.stopPropagation();
    const g = chat.geometry;
    const minW = 320;
    const minH = 360;
    const start = {
      px: e.clientX,
      py: e.clientY,
      gx: g.x ?? Math.max(12, viewport.w - g.w - 20),
      gy: g.y ?? Math.max(64, viewport.h - g.h - 44),
      gw: g.w,
      gh: g.h,
    };
    dragging = true;
    const onMove = (ev) => {
      const dx = ev.clientX - start.px;
      const dy = ev.clientY - start.py;
      let nx = start.gx;
      let ny = start.gy;
      let nw = start.gw;
      let nh = start.gh;
      if (dir.includes('e')) nw = clamp(start.gw + dx, minW, Math.max(minW, window.innerWidth - start.gx - 8));
      if (dir.includes('s')) nh = clamp(start.gh + dy, minH, Math.max(minH, window.innerHeight - start.gy - 8));
      if (dir.includes('w')) {
        const right = start.gx + start.gw;
        nx = clamp(start.gx + dx, 8, Math.max(8, right - minW));
        nw = right - nx;
      }
      if (dir.includes('n')) {
        const bottom = start.gy + start.gh;
        ny = clamp(start.gy + dy, 8, Math.max(8, bottom - minH));
        nh = bottom - ny;
      }
      g.x = nx;
      g.y = ny;
      g.w = nw;
      g.h = nh;
    };
    const onUp = () => {
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      chat.persist();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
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
    setTimeout(focusComposer, 40);
  }

  // ───────────────────────────── scroller & composer ─────────────────────────────
  function onScroll() {
    if (!scrollerEl) return;
    const dist = scrollerEl.scrollHeight - scrollerEl.scrollTop - scrollerEl.clientHeight;
    atBottom = dist < 56;
  }

  function scrollToBottom(smooth = false) {
    if (!scrollerEl) return;
    scrollerEl.scrollTo({ top: scrollerEl.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    atBottom = true;
  }

  async function focusComposer() {
    await tick();
    if (!chat.open || !inputEl) return;
    inputEl.focus({ preventScroll: true });
    const len = inputEl.value.length;
    try {
      inputEl.setSelectionRange(len, len);
    } catch {
      /* some input types disallow selection ranges */
    }
    scrollToBottom();
  }

  async function submit() {
    if (chat.busy || chat.sending) return;
    const text = chat.draft.trim();
    if (!text) return;
    const ok = await chat.send(text);
    if (ok) {
      chat.draft = '';
      atBottom = true;
      await tick();
      scrollToBottom();
      inputEl?.focus({ preventScroll: true });
    }
  }

  async function runSuggestion(text) {
    if (chat.busy || chat.sending) return;
    chat.draft = text;
    await submit();
  }

  function onComposerKey(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  async function onMessagesClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('.md-code-copy') : null;
    if (!btn) return;
    const code = btn.closest('.md-code')?.querySelector('code');
    if (!code) return;
    const ok = await copyText(code.textContent || '');
    btn.textContent = ok ? 'Copied' : 'Failed';
    btn.classList.toggle('copied', ok);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      btn.textContent = 'Copy';
      btn.classList.remove('copied');
    }, 1400);
  }

  onMount(() => {
    initLayout();
    chat.boot();
    window.addEventListener('resize', onResize);
    const onFocusRequest = () => focusComposer();
    window.addEventListener('vantage:focus-chat', onFocusRequest);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('vantage:focus-chat', onFocusRequest);
      clearTimeout(copyTimer);
    };
  });

  // Auto-grow the composer.
  $effect(() => {
    chat.draft;
    if (inputEl) {
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(150, Math.max(36, inputEl.scrollHeight))}px`;
    }
  });

  // Stick the message scroller to the bottom when the panel is open or a reply streams in.
  $effect(() => {
    const isOpen = chat.open;
    chat.messages;
    chat.busy;
    if (!isOpen) {
      wasOpen = false;
      return;
    }
    const justOpened = !wasOpen;
    wasOpen = true;
    const stick = justOpened || atBottom;
    if (!stick) return;
    tick().then(() => {
      if (chat.open && (justOpened || atBottom)) scrollToBottom();
    });
  });
</script>

{#if chat.open}
  <section
    class="chat-panel"
    class:docked={narrow}
    class:dragging
    bind:this={panelEl}
    style={panelStyle}
    aria-label="Vantage assistant"
  >
    <header class="chat-head" onpointerdown={startMove} title="Drag to move">
      <span class="chat-grip" aria-hidden="true"><Icon name="grip" size={14} /></span>
      <span class="chat-avatar" aria-hidden="true"><Icon name="message" size={15} /></span>
      <div class="chat-titles">
        <div class="chat-title">Vantage assistant</div>
        <div class="chat-sub" title={`${chat.settings.agent || 'server default agent'} · ${modelText}`}>
          {chat.settings.agent || 'build'} · {modelText}
        </div>
      </div>
      <button
        type="button"
        class="chat-state"
        data-status={chat.status}
        title={statusTitle}
        onclick={() => {
          if (chat.status !== 'online' && chat.status !== 'checking') chat.checkHealth();
        }}
      >
        <span class="chat-state-dot"></span>{statusText}
      </button>
      <div class="chat-head-actions">
        <button
          type="button"
          class="icon-btn"
          onclick={() => chat.newChat()}
          disabled={chat.busy || chat.sending}
          title="New chat"
          aria-label="New chat"
        >
          <Icon name="plus" size={15} />
        </button>
        <button
          type="button"
          class="icon-btn"
          class:active={chat.showSettings}
          onclick={() => (chat.showSettings = !chat.showSettings)}
          title="Connection settings"
          aria-label="Connection settings"
        >
          <Icon name="sliders" size={14} />
        </button>
        <button
          type="button"
          class="icon-btn"
          onclick={() => chat.collapse()}
          title="Collapse to chat head"
          aria-label="Collapse to chat head"
        >
          <Icon name="minus" size={15} />
        </button>
      </div>
    </header>

    {#if chat.showSettings}
      <form
        class="chat-settings"
        onsubmit={(e) => {
          e.preventDefault();
          chat.applySettings();
        }}
      >
        <div class="chat-settings-head">
          <strong><Icon name="sliders" size={12} /> OpenCode connection</strong>
          <button type="button" class="icon-btn" onclick={() => (chat.showSettings = false)} aria-label="Close settings">
            <Icon name="x" size={13} />
          </button>
        </div>
        <label class="chat-field">
          <span>Server URL</span>
          <input class="mono" type="url" placeholder="http://127.0.0.1:4096" bind:value={chat.settings.endpoint} spellcheck="false" autocomplete="off" />
        </label>
        <label class="chat-field">
          <span>Password</span>
          <input class="mono" type="password" placeholder="server password" bind:value={chat.settings.password} autocomplete="off" />
        </label>
        <label class="chat-field">
          <span>Workspace directory</span>
          <input class="mono" type="text" placeholder="/home/ken/vantage" bind:value={chat.settings.directory} spellcheck="false" autocomplete="off" />
        </label>
        <div class="chat-field-row">
          <label class="chat-field">
            <span>Agent</span>
            <select bind:value={chat.settings.agent}>
              <option value="">server default</option>
              {#each chat.agents as a (a.id)}
                <option value={a.id}>{a.name || a.id}</option>
              {/each}
              {#if chat.settings.agent && !chat.agents.some((a) => a.id === chat.settings.agent)}
                <option value={chat.settings.agent}>{chat.settings.agent}</option>
              {/if}
            </select>
          </label>
          <label class="chat-field">
            <span>Model</span>
            <select bind:value={chat.settings.model}>
              <option value="">server default{chat.defaultModel?.name ? ` · ${chat.defaultModel.name}` : ''}</option>
              {#each chat.models as m, i (`${m.providerID}/${m.modelID || m.id}-${i}`)}
                <option value={`${m.providerID}/${m.modelID || m.id}`}>{m.name || m.modelID || m.id}</option>
              {/each}
              {#if chat.settings.model && !chat.models.some((m) => `${m.providerID}/${m.modelID || m.id}` === chat.settings.model)}
                <option value={chat.settings.model}>{chat.settings.model}</option>
              {/if}
            </select>
          </label>
        </div>
        <p class="chat-settings-hint">
          Run <code>opencode serve --port 4096 --cors {siteOrigin}</code> on your machine. Changing the connection, directory, agent or model starts a fresh chat. The password is kept in this browser's localStorage.
        </p>
        {#if chat.error}
          <div class="chat-settings-err"><Icon name="alert" size={12} /><span>{chat.error}</span></div>
        {/if}
        <div class="chat-settings-actions">
          <button class="btn small ghost" type="button" onclick={() => (chat.showSettings = false)}>Cancel</button>
          <button class="btn small accent" type="submit" disabled={chat.status === 'checking'}>
            {#if chat.status === 'checking'}
              <Icon name="loader" size={12} class="spin" /> Connecting…
            {:else}
              <Icon name="link" size={12} /> Save &amp; connect
            {/if}
          </button>
        </div>
      </form>
    {/if}

    <div class="chat-messages-wrap">
      <div
        class="chat-scroller"
        bind:this={scrollerEl}
        onscroll={onScroll}
        onclick={onMessagesClick}
        role="log"
        aria-live="polite"
        aria-label="Chat messages"
      >
        {#if chat.messages.length === 0}
          <div class="chat-empty">
            <span class="chat-empty-ico" data-status={chat.status}>
              {#if connecting}
                <Icon name="loader" size={22} class="spin" />
              {:else if online}
                <Icon name="sparkles" size={22} />
              {:else}
                <Icon name="message" size={22} />
              {/if}
            </span>
            {#if online}
              <h3>Ask about your workspace</h3>
              <p>
                Connected to OpenCode{chat.info?.version ? ` v${chat.info.version}` : ''}. Prompts run in
                <code>{chat.settings.directory || 'the server default directory'}</code>.
              </p>
              <div class="chat-suggestions">
                {#each suggestions as s}
                  <button type="button" class="chat-suggestion" onclick={() => runSuggestion(s)}>{s}</button>
                {/each}
              </div>
            {:else if connecting}
              <h3>Connecting to OpenCode…</h3>
              <p>Talking to <code>{chat.settings.endpoint}</code></p>
            {:else}
              <h3>{chat.status === 'auth' ? 'OpenCode rejected that password' : "OpenCode isn't connected"}</h3>
              {#if chat.error}
                <p class="chat-empty-err"><Icon name="alert" size={12} /><span>{chat.error}</span></p>
              {/if}
              <p>Start an OpenCode server on your machine with CORS for this site, then point the panel at it:</p>
              <pre class="chat-cmd">opencode serve --port 4096 --cors {siteOrigin}</pre>
              <p class="chat-empty-hint">
                Paste the password the server prints (or set <code>OPENCODE_SERVER_PASSWORD</code>) in settings. Chrome may ask you to allow
                local network access the first time.
              </p>
              <div class="chat-empty-actions">
                <button class="btn small accent" type="button" onclick={() => (chat.showSettings = true)}>
                  <Icon name="sliders" size={12} /> Settings
                </button>
                <button class="btn small ghost" type="button" onclick={() => chat.checkHealth()}>
                  <Icon name="refresh" size={12} /> Retry
                </button>
              </div>
            {/if}
          </div>
        {:else}
          {#each chat.messages as m (m.id)}
            {#if m.role === 'user'}
              <div class="chat-msg user">
                <div class="chat-bubble user">{m.text}</div>
              </div>
            {:else}
              <div class="chat-msg assistant">
                <span class="chat-msg-ico" aria-hidden="true"><Icon name="sparkles" size={12} /></span>
                <div class="chat-bubble assistant">
                  {#each m.parts || [] as p, pi (pi)}
                    {#if p.type === 'text'}
                      <div class="chat-md">{@html renderMarkdown(p.text)}</div>
                    {:else if p.type === 'reasoning'}
                      <details class="chat-reason">
                        <summary><Icon name="sparkles" size={11} /> Reasoning{p.done ? '' : '…'}</summary>
                        <pre>{p.text}</pre>
                      </details>
                    {:else if p.type === 'tool'}
                      <details class="chat-tool" data-tone={p.tone}>
                        <summary>
                          <span class="chat-tool-ico">
                            <Icon
                              name={p.tone === 'running' ? 'loader' : p.tone === 'error' ? 'alert' : 'terminal'}
                              size={12}
                              class={p.tone === 'running' ? 'spin' : ''}
                            />
                          </span>
                          <span class="chat-tool-name">{p.name}</span>
                          <code class="chat-tool-sum">{p.summary}</code>
                          <span class="chat-tool-state" data-tone={p.tone}>{p.status}</span>
                        </summary>
                        {#if p.input && p.input !== '{}' && p.input !== 'null'}
                          <div class="chat-tool-label">Input</div>
                          <pre class="chat-tool-pre">{p.input}</pre>
                        {/if}
                        {#if p.error}
                          <div class="chat-tool-label err">Error</div>
                          <pre class="chat-tool-pre err">{p.error}</pre>
                        {:else if p.output}
                          <div class="chat-tool-label">Output</div>
                          <pre class="chat-tool-pre">{p.output}</pre>
                        {/if}
                      </details>
                    {/if}
                  {/each}
                  {#if m.error}
                    <div class="chat-msg-err"><Icon name="alert" size={12} /><span>{m.error}</span></div>
                  {/if}
                </div>
              </div>
            {/if}
          {/each}
          {#if showTyping}
            <div class="chat-msg assistant">
              <span class="chat-msg-ico" aria-hidden="true"><Icon name="sparkles" size={12} /></span>
              <div class="chat-bubble assistant typing-bubble" aria-label="Assistant is thinking">
                <div class="chat-typing"><span></span><span></span><span></span></div>
              </div>
            </div>
          {/if}
        {/if}
      </div>
      {#if !atBottom && chat.messages.length > 0}
        <button type="button" class="chat-jump" onclick={() => scrollToBottom(true)} title="Scroll to latest" aria-label="Scroll to latest">
          <Icon name="chevronDown" size={15} />
        </button>
      {/if}
    </div>

    {#if chat.notice && chat.messages.length > 0}
      <div class="chat-notice" role="alert">
        <Icon name="alert" size={13} />
        <span>{chat.notice}</span>
        <button type="button" class="icon-btn" onclick={() => chat.dismissNotice()} aria-label="Dismiss message">
          <Icon name="x" size={12} />
        </button>
      </div>
    {/if}

    <div class="chat-composer">
      <div class="chat-input-row">
        <textarea
          bind:this={inputEl}
          class="chat-input"
          rows="1"
          placeholder={online ? 'Ask OpenCode about your workspace…' : 'Start OpenCode, then retry…'}
          bind:value={chat.draft}
          onkeydown={onComposerKey}
          aria-label="Message the assistant"
        ></textarea>
        {#if chat.busy}
          <button type="button" class="chat-send stop" onclick={() => chat.interrupt()} title="Stop the assistant" aria-label="Stop the assistant">
            <Icon name="stop" size={14} />
          </button>
        {:else}
          <button type="button" class="chat-send" onclick={submit} disabled={sendDisabled} title="Send (Enter)" aria-label="Send message">
            <Icon name={chat.sending ? 'loader' : 'send'} size={15} class={chat.sending ? 'spin' : ''} />
          </button>
        {/if}
      </div>
      <div class="chat-foot">
        <span>Enter to send · Shift+Enter newline</span>
        {#if chat.busy}
          <span class="chat-working"><span class="chat-working-dot"></span>assistant is working…</span>
        {/if}
      </div>
    </div>

    {#if !narrow}
      {#each ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as dir (dir)}
        <span class={`chat-resize ${dir}`} role="presentation" onpointerdown={(e) => startResize(e, dir)}></span>
      {/each}
    {/if}
  </section>
{:else}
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
