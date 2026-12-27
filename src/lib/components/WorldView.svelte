<script>
  import { app } from '../app.svelte.js';
  import { chat } from '../chat.svelte.js';
  import { ctxmenu } from '../ctxmenu.js';
  import { SNAPSHOT_PATH, WORKSPACE } from '../config.js';
  import { getNodeDef } from '../nodeDefs.js';
  import { rerunKinds } from '../engine.js';
  import { copyText, duration, fmtNumber, formatBytes, signalPct, timeAgo, weatherGlyph } from '../util.js';
  import Icon from './Icon.svelte';
  import SunArc from './SunArc.svelte';

  let now = $state(Date.now());
  let refreshing = $state(false);
  let focusId = $state(null);
  let focusTimer = null;
  const SNAPSHOT_FILE = `${WORKSPACE.name}/${SNAPSHOT_PATH}`;
  const CARD_KIND = {
    weather: 'weather',
    internet: 'internet',
    btc: 'blockchain',
    wifi: 'wifi',
    bluetooth: 'bluetooth',
    lan: 'lan',
    host: 'device',
  };

  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 15000);
    return () => clearInterval(t);
  });

  // Jump-to-card requests from the context menu (also works when arriving from another view).
  $effect(() => {
    const target = app.worldFocus;
    if (!target) return;
    focusId = target.id;
    clearTimeout(focusTimer);
    const scrollTimer = setTimeout(() => {
      document.getElementById(`world-card-${target.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
    focusTimer = setTimeout(() => (focusId = null), 2400);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(focusTimer);
    };
  });

  const snap = $derived(app.world.snapshot);
  const world = $derived(app.world);
  const weather = $derived(snap?.weather || null);
  const wifi = $derived(snap?.wifi || null);
  const bt = $derived(snap?.bluetooth || null);
  const lan = $derived(snap?.lan || null);
  const net = $derived(snap?.internet || null);
  const btc = $derived(snap?.blockchain?.btc || null);
  const host = $derived(snap?.host || null);

  const sourceLabel = $derived(
    world.source === 'demo'
      ? 'sample snapshot'
      : world.source === 'repo'
        ? 'collector snapshot'
        : 'no snapshot',
  );

  const wifiCurrent = $derived(wifi?.current || null);
  const wifiNetworks = $derived(
    Array.isArray(wifi?.networks) ? [...wifi.networks].sort((a, b) => (b.signal ?? -999) - (a.signal ?? -999)) : [],
  );
  const btDevices = $derived(
    Array.isArray(bt?.devices)
      ? [...bt.devices].sort((a, b) => Number(b.connected) - Number(a.connected) || (b.rssi ?? -999) - (a.rssi ?? -999))
      : [],
  );
  const lanDevices = $derived(Array.isArray(lan?.devices) ? lan.devices : []);

  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  function timeOfDay(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function shortLocal(s) {
    return typeof s === 'string' && s.length >= 16 ? s.slice(11, 16) : '';
  }
  function sigLevel(pct) {
    const p = Number(pct);
    if (!Number.isFinite(p) || p <= 0) return 0;
    return Math.max(1, Math.min(4, Math.ceil(p / 25)));
  }
  function compass(deg) {
    if (deg === null || deg === undefined || !Number.isFinite(Number(deg))) return '';
    return COMPASS[Math.round((Number(deg) % 360) / 45) % 8];
  }
  function glyph() {
    return weatherGlyph(weather?.code ?? 0, weather?.isDay ?? true);
  }

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    const ok = await app.refreshWorld();
    if (ok) rerunKinds(['wifi', 'bluetooth', 'lan']);
    refreshing = false;
  }

  function cardMenu(id, title, icon) {
    const kind = CARD_KIND[id] || id;
    const def = getNodeDef(kind);
    const node = app.nodes.find((n) => n.data?.kind === kind) || null;
    const items = [{ label: 'Jump to this card in World', icon: 'mapPin', hint: 'world', action: () => app.focusWorldCard(id) }];
    if (node) {
      const label = node.data?.label || def?.title || kind;
      items.push({
        label: `Inspect "${label}" node in editor`,
        icon: 'edit',
        hint: 'graph',
        action: () => app.jumpToNode(node.id),
      });
    } else if (def) {
      items.push({
        label: `Add ${def.title} node to graph`,
        icon: 'plus',
        hint: kind,
        action: () => app.addNode(kind),
      });
    }
    items.push(...(app.mode === 'demo'
      ? [{ label: 'Open Files view', icon: 'fileText', hint: 'demo disk', action: () => app.setView('files') }]
      : [{ label: 'Open snapshot in editor', icon: 'fileText', hint: SNAPSHOT_FILE, action: () => app.openFileInEditor(SNAPSHOT_FILE) }]));
    items.push(
      { sep: true },
      {
        label: 'Ask assistant about this card',
        icon: 'sparkles',
        action: () => chat.askAbout(`About the ${title} card in the world snapshot: `),
      },
      {
        label: 'Copy snapshot path',
        icon: 'copy',
        action: async () => {
          const ok = await copyText(SNAPSHOT_FILE);
          app.toast(ok ? `Copied ${SNAPSHOT_FILE}` : 'Could not copy the path', ok ? 'success' : 'warn', 1600);
        },
      },
      { label: 'Refresh snapshot', icon: 'refresh', disabled: refreshing, action: () => refresh() },
    );
    return { title, subtitle: `World card · ${kind}`, icon, items };
  }
</script>

<div class="view-scroll world-view">
  <div class="view-head">
    <div class="view-head-text">
      <h1>World</h1>
      <p>
        What the collector sees around <code>{app.mode === 'demo' ? 'the demo lab' : app.workspaceRepo}</code> — Wi-Fi, Bluetooth, LAN,
        the internet and Bitcoin, all feeding the same graph.
      </p>
    </div>
    <div class="view-actions">
      <span class="chip" title="Where this snapshot came from">
        <span class="chip-dot" data-source={world.source}></span>{sourceLabel}
        {#if snap?.collectedAt}<span class="chip-sep">·</span>{timeAgo(snap.collectedAt, now)}{/if}
      </span>
      <button class="btn ghost" onclick={refresh} disabled={refreshing}>
        <Icon name="refresh" size={14} class={refreshing ? 'spin' : ''} /> Refresh snapshot
      </button>
    </div>
  </div>

  {#if !snap}
    <div class="card empty-card">
      <span class="empty-icon"><Icon name="globe" size={26} /></span>
      <h2>No world snapshot yet</h2>
      {#if app.mode === 'demo'}
        <p>The demo disk ships with a sample snapshot. Connect a GitHub workspace to read a real one.</p>
        <button class="btn accent" onclick={() => (app.connectOpen = true)}><Icon name="github" size={14} /> Connect a workspace</button>
      {:else}
        <p>
          <code>world/snapshot.json</code> is missing from <code>{app.workspaceRepo}</code>. Run the collector agent on the machine whose
          surroundings you want to see:
        </p>
        <pre class="code-snippet">node agent/collect.mjs --commit --repo {app.workspaceRepo}</pre>
        <p class="hint">It writes Wi-Fi, Bluetooth, LAN, internet, weather and Bitcoin data into the workspace repo. Then press Refresh.</p>
      {/if}
    </div>
  {/if}

  {#if snap}
    {#if snap.demo}
      <div class="banner info">
        <Icon name="sparkles" size={14} />
        <span>
          This is Vantage's built-in <strong>sample lab</strong> snapshot — synthetic names and numbers so the world feels alive in demo
          mode. Connect a workspace and run the collector for real surroundings.
        </span>
      </div>
    {/if}
    {#if world.error}
      <div class="banner error"><Icon name="alert" size={14} /><span>{world.error}</span></div>
    {/if}

    <div class="world-grid">
      <!-- ───────────── Weather & sky ───────────── -->
      <section
        class="card weather-card"
        class:ctx-focus={focusId === 'weather'}
        id="world-card-weather"
        style="--tone:#fbbf24"
        data-ctx-card="weather"
        use:ctxmenu={() => cardMenu('weather', 'Weather & sky', 'cloudSun')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="cloudSun" size={15} /></span> Weather & sky</div>
          {#if weather?.place}<span class="card-meta"><Icon name="mapPin" size={12} /> {weather.place}</span>{/if}
        </header>
        {#if weather}
          <div class="weather-hero">
            <div class="weather-now">
              <div class="weather-glyph" aria-hidden="true">{glyph()}</div>
              <div class="weather-temp">
                <span class="temp-big">{weather.tempC !== null && weather.tempC !== undefined ? Math.round(weather.tempC) : '—'}°</span>
                <span class="temp-unit">C</span>
              </div>
              <div class="weather-cond">
                <strong>{weather.condition || '—'}</strong>
                <span>
                  {#if weather.feelsLikeC !== null && weather.feelsLikeC !== undefined}feels {Math.round(weather.feelsLikeC)}°{/if}
                  {#if weather.lowC !== undefined && weather.lowC !== null} · low {Math.round(weather.lowC)}°{/if}
                  {#if weather.highC !== undefined && weather.highC !== null} · high {Math.round(weather.highC)}°{/if}
                </span>
              </div>
            </div>
            <div class="weather-metrics">
              <div class="metric">
                <span class="metric-ico"><Icon name="drop" size={13} /></span>
                <span class="metric-value">{weather.humidity ?? '—'}%</span>
                <span class="metric-label">humidity</span>
              </div>
              <div class="metric">
                <span class="metric-ico"><Icon name="wind" size={13} /></span>
                <span class="metric-value">
                  {weather.windKph !== null && weather.windKph !== undefined ? Math.round(weather.windKph) : '—'} <small>km/h</small>
                </span>
                <span class="metric-label">wind {compass(weather.windDir)}</span>
              </div>
              <div class="metric">
                <span class="metric-ico"><Icon name="drop" size={13} /></span>
                <span class="metric-value">{weather.precipitationMm ?? 0} <small>mm</small></span>
                <span class="metric-label">precip</span>
              </div>
              <div class="metric">
                <span class="metric-ico"><Icon name={weather.isDay ? 'sun' : 'moon'} size={13} /></span>
                <span class="metric-value">{weather.isDay ? 'Day' : 'Night'}</span>
                <span class="metric-label">right now</span>
              </div>
            </div>
            <SunArc
              sunrise={weather.sunrise}
              sunset={weather.sunset}
              riseLabel={shortLocal(weather.sunriseLocal)}
              setLabel={shortLocal(weather.sunsetLocal)}
              dayLengthSec={weather.dayLengthSec}
              isDay={weather.isDay ?? null}
            />
          </div>
          {#if weather.updatedAt}
            <p class="card-foot">Updated {timeAgo(weather.updatedAt, now)} · data from Open-Meteo</p>
          {/if}
        {:else}
          <p class="card-empty">No weather in this snapshot.</p>
        {/if}
      </section>

      <!-- ───────────── Internet ───────────── -->
      <section
        class="card net-card"
        class:ctx-focus={focusId === 'internet'}
        id="world-card-internet"
        style="--tone:#8ab4ff"
        data-ctx-card="internet"
        use:ctxmenu={() => cardMenu('internet', 'Internet', 'globe')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="globe" size={15} /></span> Internet</div>
          {#if net}
            <span class="pill" class:on={net.online} class:off={!net.online}>
              <span class="pill-dot"></span>{net.online ? 'online' : 'offline'}
            </span>
          {/if}
        </header>
        {#if net}
          <div class="ip-block">
            <span class="ip-big mono">{net.publicIp || 'No public IP'}</span>
            <span class="ip-place">
              {[net.city, net.region, net.country].filter(Boolean).join(', ') || net.note || 'Location unavailable'}
            </span>
          </div>
          <div class="mini-stats">
            <div class="mini-stat">
              <span class="mini-label">Latency</span>
              <span class="mini-value">{net.latencyMs !== null && net.latencyMs !== undefined ? `${net.latencyMs} ms` : '—'}</span>
            </div>
            <div class="mini-stat">
              <span class="mini-label">ASN</span>
              <span class="mini-value">{net.asn ? `AS${net.asn}` : '—'}</span>
            </div>
            <div class="mini-stat">
              <span class="mini-label">ISP</span>
              <span class="mini-value" title={net.isp || ''}>{net.isp || net.org || '—'}</span>
            </div>
            <div class="mini-stat">
              <span class="mini-label">Browser link</span>
              <span class="mini-value">
                {#if net.browser?.effectiveType}
                  {net.browser.effectiveType}{net.browser.downlinkMbps !== null && net.browser.downlinkMbps !== undefined ? ` · ${net.browser.downlinkMbps} Mb/s` : ''}
                {:else}—{/if}
              </span>
            </div>
          </div>
          {#if net.error}<p class="card-warn"><Icon name="alert" size={12} /> {net.error}</p>{/if}
          <p class="card-foot">Checked {timeAgo(net.checkedAt, now)}{net.timezone ? ` · ${net.timezone}` : ''}</p>
        {:else}
          <p class="card-empty">No internet details in this snapshot.</p>
        {/if}
      </section>

      <!-- ───────────── Bitcoin ───────────── -->
      <section
        class="card btc-card"
        class:ctx-focus={focusId === 'btc'}
        id="world-card-btc"
        style="--tone:#fbbf24"
        data-ctx-card="btc"
        use:ctxmenu={() => cardMenu('btc', 'Bitcoin', 'bitcoin')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="bitcoin" size={15} /></span> Bitcoin</div>
          {#if btc}<span class="card-meta"><span class="live-dot"></span>mempool.space</span>{/if}
        </header>
        {#if btc}
          <div class="btc-top">
            <div>
              <div class="btc-label">Block height</div>
              <div class="btc-height mono">#{fmtNumber(btc.height)}</div>
            </div>
            <div class="btc-price">
              <div class="btc-label">BTC / USD</div>
              <div class="btc-usd mono">{btc.priceUsd ? `$${fmtNumber(btc.priceUsd)}` : '—'}</div>
            </div>
          </div>
          {#if btc.fees}
            <div class="fee-row">
              <div class="fee">
                <span class="fee-num">{btc.fees.fastestFee ?? '—'}</span>
                <span class="fee-label">fast <small>sat/vB</small></span>
              </div>
              <div class="fee">
                <span class="fee-num">{btc.fees.halfHourFee ?? '—'}</span>
                <span class="fee-label">half hour</span>
              </div>
              <div class="fee dim">
                <span class="fee-num">{btc.fees.hourFee ?? '—'}</span>
                <span class="fee-label">hour</span>
              </div>
              <div class="fee dim">
                <span class="fee-num">{btc.fees.economyFee ?? '—'}</span>
                <span class="fee-label">economy</span>
              </div>
            </div>
          {/if}
          {#if btc.blocks?.length}
            <div class="block-list">
              {#each btc.blocks.slice(0, 4) as b (b.height)}
                <div class="block-row">
                  <span class="block-dot"></span>
                  <a class="block-height mono" href={`https://mempool.space/block/${b.height}`} target="_blank" rel="noopener noreferrer">#{fmtNumber(b.height)}</a>
                  <span class="block-txs">{fmtNumber(b.txCount)} tx</span>
                  <span class="block-size">{formatBytes(b.size)}</span>
                  <span class="block-time">{timeAgo((b.timestamp || 0) * 1000, now)}</span>
                </div>
              {/each}
            </div>
          {/if}
          <p class="card-foot">Updated {timeAgo(btc.updatedAt, now)} · fees in sat/vB</p>
        {:else}
          <p class="card-empty">No Bitcoin data in this snapshot.</p>
        {/if}
      </section>

      <!-- ───────────── Wi-Fi ───────────── -->
      <section
        class="card wifi-card"
        class:ctx-focus={focusId === 'wifi'}
        id="world-card-wifi"
        style="--tone:#6ee7d0"
        data-ctx-card="wifi"
        use:ctxmenu={() => cardMenu('wifi', 'Wi-Fi', 'wifi')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="wifi" size={15} /></span> Wi-Fi</div>
          <span class="card-meta">
            {#if wifiCurrent?.ssid}<strong>{wifiCurrent.ssid}</strong>{:else if wifiNetworks.length}{wifiNetworks.length} nearby{:else}no scan{/if}
          </span>
        </header>

        {#if wifiCurrent}
          <div class="wifi-now">
            <div class="wifi-now-main">
              <div class="wifi-ssid">{wifiCurrent.ssid || '(hidden network)'}</div>
              <div class="wifi-meta mono">
                {[wifiCurrent.bssid, wifiCurrent.band, wifiCurrent.channel ? `ch ${wifiCurrent.channel}` : null, wifiCurrent.security]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <div class="wifi-signal">
              <span class="sig" data-level={sigLevel(wifiCurrent.signalPct ?? signalPct(wifiCurrent.signal))}>
                <i></i><i></i><i></i><i></i>
              </span>
              <span class="wifi-dbm mono">{wifiCurrent.signal ?? '—'} dBm</span>
            </div>
          </div>
        {/if}

        {#if wifiNetworks.length}
          <div class="net-list">
            {#each wifiNetworks.slice(0, 10) as n}
              <div class="net-row" class:current={wifiCurrent?.bssid === n.bssid || (wifiCurrent?.ssid && wifiCurrent.ssid === n.ssid)}>
                <span class="sig" data-level={sigLevel(n.signalPct ?? signalPct(n.signal))} title={`${n.signal ?? '—'} dBm`}>
                  <i></i><i></i><i></i><i></i>
                </span>
                <div class="net-main">
                  <span class="net-name">{n.ssid || '(hidden)'}</span>
                  <span class="net-sub mono">
                    {[n.band, n.channel ? `ch ${n.channel}` : null, n.security, n.hidden ? 'hidden' : null].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <span class="net-dbm mono">{n.signal ?? '—'} dBm</span>
              </div>
            {/each}
          </div>
          {#if wifiNetworks.length > 10}
            <p class="card-foot">+ {wifiNetworks.length - 10} more networks in the snapshot</p>
          {/if}
        {:else if !wifiCurrent}
          <p class="card-empty">
            {wifi?.note || 'No Wi-Fi scan in this snapshot yet. Run the collector agent on a laptop with a Wi-Fi card.'}
          </p>
        {:else}
          <p class="card-foot">No scan results — showing the connected network only.</p>
        {/if}
        <p class="card-foot">Collected {timeAgo(wifi?.collectedAt || snap.collectedAt, now)}{wifi?.interfaces?.length ? ` · interfaces: ${wifi.interfaces.join(', ')}` : ''}</p>
      </section>

      <!-- ───────────── Bluetooth ───────────── -->
      <section
        class="card bt-card"
        class:ctx-focus={focusId === 'bluetooth'}
        id="world-card-bluetooth"
        style="--tone:#7dd3fc"
        data-ctx-card="bluetooth"
        use:ctxmenu={() => cardMenu('bluetooth', 'Bluetooth', 'bluetooth')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="bluetooth" size={15} /></span> Bluetooth</div>
          {#if bt}
            <span class="card-meta">
              {bt.powered === false ? 'adapter off' : `${btDevices.filter((d) => d.connected).length} connected · ${btDevices.length} known`}
            </span>
          {/if}
        </header>
        {#if btDevices.length}
          <div class="bt-list">
            {#each btDevices.slice(0, 12) as d}
              <div class="bt-row" class:connected={d.connected}>
                <span class="bt-ico"><Icon name={d.connected ? 'zap' : 'bluetooth'} size={13} /></span>
                <div class="bt-main">
                  <span class="bt-name">{d.name || 'Unnamed device'}</span>
                  <span class="bt-addr mono">{d.address}</span>
                </div>
                <div class="bt-tags">
                  {#if d.connected}<span class="tag good">connected</span>{/if}
                  {#if d.paired}<span class="tag">paired</span>{/if}
                  {#if d.rssi !== null && d.rssi !== undefined}
                    <span class="bt-rssi mono">{d.rssi} dBm</span>
                  {/if}
                </div>
              </div>
            {/each}
          </div>
          {#if btDevices.length > 12}<p class="card-foot">+ {btDevices.length - 12} more devices in the snapshot</p>{/if}
        {:else}
          <p class="card-empty">{bt?.note || 'No Bluetooth devices in this snapshot. Run the collector with BlueZ available.'}</p>
        {/if}
        <p class="card-foot">Collected {timeAgo(bt?.collectedAt || snap.collectedAt, now)}</p>
      </section>

      <!-- ───────────── LAN ───────────── -->
      <section
        class="card lan-card"
        class:ctx-focus={focusId === 'lan'}
        id="world-card-lan"
        style="--tone:#6ee7d0"
        data-ctx-card="lan"
        use:ctxmenu={() => cardMenu('lan', 'LAN neighbours', 'lan')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="lan" size={15} /></span> LAN neighbours</div>
          <span class="card-meta">
            {lanDevices.length} host{lanDevices.length === 1 ? '' : 's'}{lan?.gateway ? ` · gateway ${lan.gateway}` : ''}
          </span>
        </header>
        {#if lanDevices.length}
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Host</th>
                  <th>Address</th>
                  <th>Hardware</th>
                  <th>Interface</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {#each lanDevices.slice(0, 24) as d}
                  <tr>
                    <td>
                      <span class="host-name">{d.hostname || 'unknown'}</span>
                      {#if d.gateway}<span class="tag amber">gateway</span>{/if}
                      {#if d.self}<span class="tag good">this host</span>{/if}
                      {#if d.note}<span class="tag">{d.note}</span>{/if}
                    </td>
                    <td class="mono">{d.ip}</td>
                    <td>
                      <span class="mono">{d.mac || '—'}</span>
                      {#if d.vendor}<span class="vendor">{d.vendor}</span>{/if}
                    </td>
                    <td class="mono">{d.iface || '—'}</td>
                    <td>
                      <span class="state" data-state={d.state || 'UNKNOWN'}>{d.state || '—'}</span>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if lanDevices.length > 24}<p class="card-foot">+ {lanDevices.length - 24} more hosts in the snapshot</p>{/if}
        {:else}
          <p class="card-empty">{lan?.note || 'No LAN neighbours in this snapshot yet. Run the collector agent with a local network.'}</p>
        {/if}
        <p class="card-foot">
          Collected {timeAgo(lan?.collectedAt || snap.collectedAt, now)}
          {#if lan?.interfaces?.length}
            · {lan.interfaces.map((i) => `${i.iface} ${i.cidr}`).join(' · ')}
          {/if}
        </p>
      </section>

      <!-- ───────────── Host ───────────── -->
      <section
        class="card host-card"
        class:ctx-focus={focusId === 'host'}
        id="world-card-host"
        style="--tone:#94a3b8"
        data-ctx-card="host"
        use:ctxmenu={() => cardMenu('host', 'Collector host', 'cpu')}
      >
        <header class="card-head">
          <div class="card-title"><span class="card-ico"><Icon name="cpu" size={15} /></span> Collector host</div>
          <span class="card-meta">{snap.agent?.version ? `agent ${snap.agent.version}` : ''}</span>
        </header>
        {#if host}
          <dl class="host-grid">
            <div><dt>Hostname</dt><dd>{host.hostname || '—'}</dd></div>
            <div><dt>System</dt><dd>{host.os || '—'}</dd></div>
            <div><dt>Kernel</dt><dd class="mono">{host.kernel || '—'}</dd></div>
            <div><dt>Architecture</dt><dd>{host.arch || '—'}</dd></div>
            <div><dt>Uptime</dt><dd>{host.uptimeSec !== null && host.uptimeSec !== undefined ? duration(host.uptimeSec) : '—'}</dd></div>
            <div><dt>Node</dt><dd class="mono">{host.node || '—'}</dd></div>
          </dl>
          {#if host.addresses?.length}
            <div class="addr-list">
              {#each host.addresses as a}
                <span class="addr-chip mono"><span class="addr-iface">{a.iface}</span>{a.address}{a.prefix ? `/${a.prefix}` : ''}</span>
              {/each}
            </div>
          {/if}
        {:else}
          <p class="card-empty">No host information in this snapshot.</p>
        {/if}
        <p class="card-foot">
          Snapshot {snap.collectedAt ? timeAgo(snap.collectedAt, now) : ''}
          {#if snap.durationMs !== null && snap.durationMs !== undefined} · collected in {(snap.durationMs / 1000).toFixed(1)}s{/if}
          {#if snap.agent?.host} · built by <code>{snap.agent.host}</code>{/if}
        </p>
      </section>
    </div>
  {/if}
</div>
