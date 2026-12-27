import { defaultConfig, getNodeDef } from './nodeDefs.js';

function makeNode(id, kind, x, y, overrides = {}) {
  const def = getNodeDef(kind);
  if (!def) throw new Error(`Unknown node kind: ${kind}`);
  return {
    id,
    type: 'vantage',
    position: { x, y },
    data: {
      kind,
      label: overrides.label || def.title,
      config: { ...defaultConfig(def), ...(overrides.config || {}) },
      mode: overrides.mode || def.mode || 'flow',
      interval: overrides.interval ?? def.interval ?? 30,
    },
  };
}

function makeEdge(source, target) {
  return {
    id: `e_${source}_${target}`,
    source,
    target,
    sourceHandle: 'out',
    targetHandle: 'in',
  };
}

/**
 * The starter graph. Deliberately safe: every automatic node is read-only, and
 * the only write in the graph is behind a manual "Pulse" button.
 */
export function buildDefaultGraph() {
  const nodes = [
    // Column 0 — sources
    makeNode('clock', 'clock', 0, 0),
    makeNode('device', 'device', 0, 200),
    makeNode('github', 'github', 0, 400),
    makeNode('blockchain', 'blockchain', 0, 600),

    // Column 1 — more sources and the pulse
    makeNode('weather', 'weather', 336, 0),
    makeNode('wifi', 'wifi', 336, 200),
    makeNode('bluetooth', 'bluetooth', 336, 400),
    makeNode('pulse', 'button', 336, 600),

    // Column 2 — network lookups and transforms
    makeNode('internet', 'internet', 672, 0),
    makeNode('wifi-digest', 'transform', 672, 200, {
      label: 'Wi-Fi digest',
      config: {
        code: "(w) => w.networks.map(n => n.ssid + ' — ' + n.signal + ' dBm' + (n.band ? ' · ' + n.band : ''))",
      },
    }),
    makeNode('lan', 'lan', 672, 400),
    makeNode('read-notes', 'readfile', 672, 600, {
      label: 'Read notes',
      config: { path: 'home/notes.md', parse: 'auto' },
    }),

    // Column 3 — outputs
    makeNode('dns', 'dns', 1008, 0),
    makeNode('wifi-log', 'console', 1008, 200, { label: 'Wi-Fi log' }),
    makeNode('lan-digest', 'transform', 1008, 400, {
      label: 'LAN digest',
      config: { code: "(l) => l.devices.map(d => (d.hostname || 'unknown') + ' · ' + d.ip)" },
    }),
    makeNode('note-stats', 'transform', 1008, 600, {
      label: 'Note stats',
      config: { code: "(t) => ({ chars: t.length, words: t.trim() ? t.trim().split(/\\s+/).length : 0, lines: t.split('\\n').length })" },
    }),

    // Column 4 — the end of the notes flow
    makeNode('notes-log', 'console', 1344, 600, { label: 'Notes log' }),
  ];

  const edges = [
    makeEdge('wifi', 'wifi-digest'),
    makeEdge('wifi-digest', 'wifi-log'),
    makeEdge('lan', 'lan-digest'),
    makeEdge('pulse', 'read-notes'),
    makeEdge('read-notes', 'note-stats'),
    makeEdge('note-stats', 'notes-log'),
  ];

  return { version: 1, name: 'Home lab', nodes, edges };
}
