<script>
  import { Grid, WillowDark } from '@svar-ui/svelte-grid';
  import { app } from '../app.svelte.js';
  import { getNodeDef } from '../nodeDefs.js';
  import { duration, timeAgo } from '../util.js';
  import Icon from './Icon.svelte';

  let tab = $state('nodes');

  const tabs = [
    { id: 'nodes', label: 'Nodes', icon: 'layers' },
    { id: 'wires', label: 'Wires', icon: 'link' },
    { id: 'world', label: 'World', icon: 'globe' },
    { id: 'runs', label: 'Runs', icon: 'activity' },
  ];

  function runStatus(id) {
    return app.runtime?.[id]?.status || 'idle';
  }

  function lastRun(id) {
    const t = app.runtime?.[id]?.lastRun;
    return t ? timeAgo(t) : '—';
  }

  const tables = $derived.by(() => {
    const nodes = app.nodes.map((n) => {
      const rt = app.runtime?.[n.id];
      return {
        id: n.id,
        label: n.data?.label || n.data?.kind || n.id,
        kind: n.data?.kind || '',
        mode: n.data?.mode || 'auto',
        interval: n.data?.mode === 'auto' ? `${n.data?.interval ?? '—'}s` : '—',
        status: runStatus(n.id),
        lastRun: lastRun(n.id),
        durationMs: rt?.durationMs ?? null,
        x: Math.round(n.position?.x ?? 0),
        y: Math.round(n.position?.y ?? 0),
      };
    });
    const labelOf = (id) => {
      const n = app.nodes.find((x) => x.id === id);
      return n ? n.data?.label || n.data?.kind || id : id;
    };
    const wires = app.edges.map((e) => ({
      id: e.id,
      from: labelOf(e.source),
      to: labelOf(e.target),
      sourceHandle: e.sourceHandle || 'out',
      targetHandle: e.targetHandle || 'in',
    }));
    const snap = app.world.snapshot || {};
    const world = [];
    const push = (area, metric, value) => world.push({ id: `${area}:${metric}`, area, metric, value: value === undefined || value === null ? '—' : String(value) });
    const w = snap.weather;
    if (w) {
      push('weather', 'place', w.place);
      push('weather', 'temperature', w.tempC !== undefined && w.tempC !== null ? `${w.tempC} °C` : null);
      push('weather', 'feels like', w.feelsLikeC !== undefined && w.feelsLikeC !== null ? `${w.feelsLikeC} °C` : null);
      push('weather', 'humidity', w.humidity !== undefined && w.humidity !== null ? `${w.humidity}%` : null);
      push('weather', 'wind', w.windKph !== undefined && w.windKph !== null ? `${w.windKph} km/h` : null);
      push('weather', 'condition', w.condition);
    }
    if (snap.internet) {
      push('internet', 'ip', snap.internet.ip);
      push('internet', 'city', snap.internet.city);
      push('internet', 'country', snap.internet.country);
      push('internet', 'org', snap.internet.org || snap.internet.asn);
    }
    if (snap.wifi) {
      push('wifi', 'ssid', snap.wifi.current?.ssid);
      push('wifi', 'signal', snap.wifi.current?.signal !== undefined ? `${snap.wifi.current.signal} dBm` : null);
      push('wifi', 'networks seen', snap.wifi.networks?.length);
    }
    if (snap.bluetooth) {
      push('bluetooth', 'powered', snap.bluetooth.powered);
      push('bluetooth', 'devices', snap.bluetooth.devices?.length);
    }
    if (snap.blockchain?.btc) {
      push('blockchain', 'btc usd', snap.blockchain.btc.usd);
      push('blockchain', 'block height', snap.blockchain.btc.height);
    }
    if (snap.lan) push('lan', 'devices', snap.lan.devices?.length);
    push('snapshot', 'collected at', snap.collectedAt);
    push('snapshot', 'source', app.world.source);
    const runs = app.nodes
      .map((n) => {
        const rt = app.runtime?.[n.id];
        if (!rt || (!rt.lastRun && (!rt.logs || !rt.logs.length) && !rt.error)) return null;
        return {
          id: n.id,
          node: n.data?.label || n.data?.kind || n.id,
          kind: n.data?.kind || '',
          status: rt.status || 'idle',
          durationMs: rt.durationMs ?? null,
          lastRun: rt.lastRun || '',
          error: rt.error || '',
        };
      })
      .filter(Boolean);

    return {
      nodes: {
        rows: nodes,
        columns: [
          { id: 'label', header: 'Label', flexgrow: 1, sort: true },
          { id: 'kind', header: 'Kind', width: 120, sort: true },
          { id: 'mode', header: 'Mode', width: 84, sort: true },
          { id: 'interval', header: 'Every', width: 78, sort: true },
          { id: 'status', header: 'Status', width: 92, sort: true },
          { id: 'lastRun', header: 'Last run', width: 110 },
          { id: 'x', header: 'X', width: 64, sort: true },
          { id: 'y', header: 'Y', width: 64, sort: true },
        ],
      },
      wires: {
        rows: wires,
        columns: [
          { id: 'from', header: 'From', flexgrow: 1, sort: true },
          { id: 'to', header: 'To', flexgrow: 1, sort: true },
          { id: 'sourceHandle', header: 'Out port', width: 96 },
          { id: 'targetHandle', header: 'In port', width: 96 },
          { id: 'id', header: 'Wire id', width: 120 },
        ],
      },
      world: {
        rows: world,
        columns: [
          { id: 'area', header: 'Area', width: 120, sort: true },
          { id: 'metric', header: 'Metric', width: 160, sort: true },
          { id: 'value', header: 'Value', flexgrow: 1, sort: true },
        ],
      },
      runs: {
        rows: runs,
        columns: [
          { id: 'node', header: 'Node', flexgrow: 1, sort: true },
          { id: 'status', header: 'Status', width: 92, sort: true },
          { id: 'durationMs', header: 'ms', width: 76, sort: true },
          { id: 'lastRun', header: 'Last run', width: 190 },
          { id: 'error', header: 'Error', flexgrow: 1 },
        ],
      },
    };
  });

  const current = $derived(tables[tab] || tables.nodes);
</script>

<div class="data-view">
  <div class="data-tabs" role="tablist" aria-label="Data tables">
    {#each tabs as t (t.id)}
      <button
        type="button"
        class="data-tab"
        class:active={tab === t.id}
        onclick={() => (tab = t.id)}
        role="tab"
        aria-selected={tab === t.id}
        data-data-tab={t.id}
      >
        <Icon name={t.icon} size={13} />
        <span>{t.label}</span>
        <span class="data-count">{tables[t.id].rows.length}</span>
      </button>
    {/each}
    <span class="data-meta">SVAR DataGrid · {current.rows.length} row{current.rows.length === 1 ? '' : 's'}</span>
  </div>
  <div class="data-grid-wrap" data-data-table={tab}>
    <WillowDark>
      {#key tab}
        <Grid data={current.rows} columns={current.columns} select={false} header={true} />
      {/key}
    </WillowDark>
  </div>
</div>
