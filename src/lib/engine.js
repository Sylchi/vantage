import { app, freshRuntime } from './app.svelte.js';
import { getNodeDef } from './nodeDefs.js';

let started = false;
let tickTimer = null;
const due = new Map();
const running = new Set();

function setRuntime(id, patch) {
  const prev = app.runtime[id] || freshRuntime();
  app.runtime = { ...app.runtime, [id]: { ...prev, ...patch } };
}

function appendLog(id, line) {
  const prev = app.runtime[id] || freshRuntime();
  const logs = [...(prev.logs || []), { at: new Date().toISOString(), line: String(line) }].slice(-30);
  app.runtime = { ...app.runtime, [id]: { ...prev, logs } };
}

export function start() {
  if (started) return;
  started = true;
  tickTimer = setInterval(tick, 1000);
}

export function stop() {
  started = false;
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
}

/** Reset runtime state and run every source once so the whole canvas comes alive. */
export function onGraphReload() {
  running.clear();
  due.clear();
  const rt = {};
  for (const n of app.nodes) rt[n.id] = freshRuntime();
  app.runtime = rt;
  runAll();
}

export async function runAll() {
  due.clear();
  const sources = app.nodes.filter((n) => {
    const def = getNodeDef(n.data.kind);
    if (!def || def.noAutoRun) return false;
    // Sources are auto-mode nodes without an incoming edge. Manual nodes only
    // run when their own action is pressed; flow nodes need an input.
    return n.data.mode === 'auto' && !app.edges.some((e) => e.target === n.id);
  });
  await Promise.all(sources.map((n) => runNode(n.id)));
}

async function propagate(node, output, depth, stack) {
  const nextStack = [...stack, node.id];
  const outgoing = app.edges.filter((e) => e.source === node.id);
  for (const edge of outgoing) {
    const target = app.nodes.find((n) => n.id === edge.target);
    if (!target || nextStack.includes(target.id)) continue;
    setRuntime(target.id, { input: output });
    if (target.data.mode === 'flow' && depth < 16) {
      await runNode(target.id, { input: output, depth: depth + 1, stack: nextStack });
    }
  }
}

/**
 * Run one node. Returns its output, or undefined when it failed / was skipped.
 * Flow-mode downstream nodes are run automatically with the emitted value.
 */
export async function runNode(id, { input, depth = 0, stack = [] } = {}) {
  const node = app.nodes.find((n) => n.id === id);
  if (!node) return undefined;
  if (running.has(id)) return undefined;
  const def = getNodeDef(node.data.kind);
  if (!def) return undefined;

  running.add(id);
  const prev = app.runtime[id] || freshRuntime();
  const incoming = input !== undefined ? input : prev.input;
  const t0 = performance.now();
  setRuntime(id, {
    status: 'running',
    error: null,
    ...(input !== undefined ? { input } : {}),
  });

  const ctx = {
    node,
    config: { ...(def.defaults || {}), ...(node.data.config || {}) },
    input: incoming,
    previous: prev.output,
    snapshot: app.world.snapshot,
    snapshotSource: app.world.source,
    fs: app.getFS(),
    token: app.token || '',
    repoFullName: `${app.anchor.owner}/${app.anchor.name}`,
    now: new Date(),
    log: (msg) => appendLog(id, String(msg)),
  };

  let output;
  try {
    output = await def.run(ctx);
  } catch (e) {
    running.delete(id);
    if (app.nodes.some((n) => n.id === id)) {
      const message = e?.message || String(e);
      setRuntime(id, {
        status: 'error',
        error: message,
        lastRun: Date.now(),
        durationMs: Math.round(performance.now() - t0),
      });
      appendLog(id, `error: ${message}`);
    }
    return undefined;
  }

  running.delete(id);
  if (!app.nodes.some((n) => n.id === id)) return undefined;
  setRuntime(id, {
    status: 'ok',
    output,
    error: null,
    lastRun: Date.now(),
    durationMs: Math.round(performance.now() - t0),
  });

  if (depth < 16) {
    try {
      await propagate(node, output, depth, stack);
    } catch (e) {
      appendLog(id, `propagation error: ${e?.message || e}`);
    }
  }
  return output;
}

/** Re-run nodes of given kinds, e.g. world sensors after refreshing the snapshot. */
export async function rerunKinds(kinds) {
  const set = new Set(kinds);
  const targets = app.nodes.filter((n) => set.has(n.data.kind) && !running.has(n.id) && n.data.mode !== 'manual');
  await Promise.all(targets.map((n) => runNode(n.id)));
}

/** Called when an edge is drawn: send the source's latest output through it. */
export function triggerAfterConnect(connection) {
  const source = connection?.source ?? connection?.edge?.source;
  const targetId = connection?.target ?? connection?.edge?.target;
  if (!source || !targetId) return;
  const src = app.runtime[source];
  const target = app.nodes.find((n) => n.id === targetId);
  if (!src || src.output === undefined || !target) return;
  if (src.output === null && target.data.kind !== 'console') return;
  if (target.data.mode === 'flow') {
    runNode(target.id, { input: src.output, stack: [source] });
  } else if (target.data.mode === 'auto') {
    runNode(target.id, { input: src.output, stack: [source], depth: 0 });
  }
}

/** Manual "Run flow" button: re-fire all sources and let the graph settle. */
export async function runFlow() {
  await runAll();
}

/** Run every node once, in dependency-free parallel (used by tests / "Run all"). */
export async function runEverything() {
  const list = app.nodes.filter((n) => !getNodeDef(n.data.kind)?.noAutoRun && n.data.mode !== 'manual');
  await Promise.all(list.map((n) => runNode(n.id)));
}

function tick() {
  if (!app.booted) return;
  const now = Date.now();
  const alive = new Set();
  for (const node of app.nodes) {
    alive.add(node.id);
    if (node.data.mode !== 'auto') continue;
    const def = getNodeDef(node.data.kind);
    if (!def || def.noAutoRun) continue;
    const interval = Math.max(1, Number(node.data.interval) || def.interval || 30) * 1000;
    if (!due.has(node.id)) {
      due.set(node.id, now + 120);
      continue;
    }
    if (now >= due.get(node.id)) {
      due.set(node.id, now + interval);
      if (!running.has(node.id)) runNode(node.id).catch(() => {});
    }
  }
  for (const key of due.keys()) {
    if (!alive.has(key)) due.delete(key);
  }
}

/** Reset a node's run timer when its interval/mode changes. */
export function rescheduleNode(id) {
  due.delete(id);
}
