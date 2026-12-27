// Window manager for the Vantage desktop shell. Every surface (graph, world,
// files, inspector, sidebar, assistant, data tables) lives in a window that can
// be docked to the left/center/right zones or detached as a floating window
// with 8px grid snapping, pin-on-top z-ordering and persisted geometry.
import { chat } from './chat.svelte.js';

const LS_KEY = 'vantage.wm.v1';
export const GRID = 8;

export const WIN_IDS = ['sidebar', 'graph', 'world', 'files', 'inspector', 'chat', 'data'];
export const VIEW_IDS = ['graph', 'world', 'files'];
export const ZONES = ['left', 'center', 'right'];

export const WIN_DEFS = {
  sidebar: { title: 'World & nodes', icon: 'globe', home: 'left', dockW: 286, w: 320, h: 620, minW: 240, minH: 200 },
  graph: { title: 'Graph', icon: 'layers', home: 'center', dockW: 560, w: 960, h: 640, minW: 420, minH: 300 },
  world: { title: 'World', icon: 'globe', home: 'center', dockW: 560, w: 960, h: 640, minW: 420, minH: 300 },
  files: { title: 'Files & editor', icon: 'fileText', home: 'center', dockW: 640, w: 1040, h: 660, minW: 520, minH: 340 },
  inspector: { title: 'Inspector', icon: 'panelRight', home: 'right', dockW: 344, w: 380, h: 600, minW: 280, minH: 240 },
  chat: { title: 'Assistant', icon: 'message', home: 'float', dockW: 400, w: 460, h: 620, minW: 320, minH: 360 },
  data: { title: 'Data tables', icon: 'table', home: 'float', dockW: 560, w: 800, h: 520, minW: 420, minH: 280 },
};

export function snapValue(v, on) {
  return on ? Math.round(v / GRID) * GRID : Math.round(v);
}

function loadStored() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') return data;
  } catch {
    /* corrupt or unavailable storage */
  }
  return {};
}

function isNarrowViewport() {
  return typeof window !== 'undefined' && window.innerWidth <= 860;
}

function freshWins() {
  const narrow = isNarrowViewport();
  const wins = {};
  WIN_IDS.forEach((id, i) => {
    const def = WIN_DEFS[id];
    wins[id] = {
      open: id === 'graph' || (!narrow && id === 'sidebar'),
      zone: def.home,
      x: 0,
      y: 0,
      w: def.w,
      h: def.h,
      z: 10 + i,
      pinned: false,
      _pos: false,
    };
  });
  return wins;
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const stored = loadStored();

class WindowManager {
  wins = $state(freshWins());
  gridSnap = $state(typeof stored.gridSnap === 'boolean' ? stored.gridSnap : true);
  view = $state('graph');
  active = $state('graph');
  zTop = 40;
  dragging = $state(null);
  dockHint = $state(null);
  resetTick = $state(0);
  boundsW = $state(1280);
  boundsH = $state(720);

  _saveTimer = null;
  _measured = false;

  constructor() {
    // Merge persisted layout.
    const sw = stored.wins && typeof stored.wins === 'object' ? stored.wins : {};
    for (const id of WIN_IDS) {
      const saved = sw[id];
      if (!saved || typeof saved !== 'object') continue;
      const def = WIN_DEFS[id];
      const w = this.wins[id];
      if (typeof saved.open === 'boolean') w.open = saved.open;
      if (ZONES.includes(saved.zone)) w.zone = saved.zone;
      if (saved.zone === 'float' && WIN_DEFS[id].home === 'float') w.zone = 'float';
      if (['left', 'center', 'right', 'float'].includes(saved.zone)) w.zone = saved.zone;
      if (saved._pos || (saved.zone === 'float' && Number.isFinite(Number(saved.x)) && (Number(saved.x) || Number(saved.y)))) {
        w.x = num(saved.x, def.w - 40);
        w.y = num(saved.y, def.w - 40);
        w.w = num(saved.w, def.w);
        w.h = num(saved.h, def.h);
        w._pos = true;
      }
      w.z = num(saved.z, w.z);
      if (typeof saved.pinned === 'boolean') w.pinned = saved.pinned;
      this.zTop = Math.max(this.zTop, w.z);
    }
    // The assistant window state is owned by the chat store (bubble <-> panel);
    // normalise the initial open state to it until the sync effect runs.
    this.wins.chat.open = !!chat.open;

    // Restore the active center view; if it was closed or missing from an
    // older layout, fall back to another open center view or the graph.
    let view = VIEW_IDS.includes(stored.view) ? stored.view : null;
    if (!view || !this.wins[view].open) {
      const openCenter = VIEW_IDS.filter((id) => this.wins[id].open && this.wins[id].zone === 'center').sort(
        (a, b) => this.wins[b].z - this.wins[a].z,
      )[0];
      view = openCenter || 'graph';
    }
    this.view = view;
    const vw = this.wins[view];
    vw.open = true;
    if (vw.zone !== 'center' && vw.zone !== 'float') vw.zone = 'center';
    this.active = view;
    this.clampAll();
  }

  // ───────────────────────────── geometry helpers ─────────────────────────────
  setBounds(w, h) {
    if (!(w > 0) || !(h > 0)) return;
    const wasMeasured = this._measured;
    this.boundsW = Math.round(w);
    this.boundsH = Math.round(h);
    this._measured = true;
    if (wasMeasured) this.clampAll();
  }

  layerBounds() {
    // Read the reactive bounds first so callers depending on this method
    // recompute when the measured layer size changes after mount.
    const w = this.boundsW;
    const h = this.boundsH;
    if (!this._measured && typeof window !== 'undefined') {
      return { w: window.innerWidth, h: Math.max(320, window.innerHeight - 126) };
    }
    return { w, h };
  }

  dockedWins(zone) {
    return WIN_IDS.filter((id) => this.wins[id].zone === zone && this.wins[id].open);
  }

  dockedRect(id) {
    const w = this.wins[id];
    const b = this.layerBounds();
    const zone = w.zone;
    const leftW = Math.min(this.zoneWidth('left'), Math.max(140, Math.round(b.w * 0.42)));
    const rightW = Math.min(this.zoneWidth('right'), Math.max(140, Math.round(b.w * 0.48)));
    const centerW = Math.max(0, b.w - leftW - rightW);
    if ((zone === 'left' && !leftW) || (zone === 'center' && !centerW) || (zone === 'right' && !rightW)) {
      return { x: 0, y: 0, w: 0, h: 0, hidden: true };
    }
    // Narrow desktops keep the inspector as a right-side overlay instead of
    // squeezing the canvas to nothing.
    if (zone === 'right' && b.w < 1080 && b.w > 680) {
      const ww = Math.min(rightW, Math.max(240, b.w - 16));
      return { x: b.w - ww - 8, y: 44, w: ww, h: Math.max(200, b.h - 52), overlay: true };
    }
    const zoneX = zone === 'left' ? 0 : zone === 'center' ? leftW : b.w - rightW;
    const zoneW = zone === 'left' ? leftW : zone === 'center' ? centerW : rightW;
    const ids = this.dockedWins(zone);
    const idx = Math.max(0, ids.indexOf(id));
    const n = Math.max(1, ids.length);
    const share = Math.floor(b.h / n);
    const y = idx * share;
    return { x: zoneX, y, w: zoneW, h: idx === n - 1 ? b.h - y : share };
  }

  dockPreviewRect(hint) {
    const b = this.layerBounds();
    const leftW = Math.min(this.zoneWidth('left'), Math.max(140, Math.round(b.w * 0.42)));
    const rightW = Math.min(this.zoneWidth('right'), Math.max(140, Math.round(b.w * 0.48)));
    if (hint === 'left') return { x: 0, y: 0, w: Math.max(leftW, 240), h: b.h };
    if (hint === 'right') return { x: b.w - Math.max(rightW, 260), y: 0, w: Math.max(rightW, 260), h: b.h };
    return { x: leftW, y: 0, w: Math.max(0, b.w - leftW - rightW), h: b.h };
  }

  snap(n) {
    return snapValue(n, this.gridSnap);
  }

  defaultFloatRect(id) {
    const def = WIN_DEFS[id];
    const b = this.layerBounds();
    let w = Math.min(def.w, Math.max(def.minW, b.w - 48));
    let h = Math.min(def.h, Math.max(def.minH, b.h - 48));
    w = Math.max(def.minW, this.snap(w));
    h = Math.max(def.minH, this.snap(h));
    let x;
    let y;
    if (id === 'chat') {
      x = b.w - w - 24;
      y = Math.max(12, b.h - h - 16);
    } else if (id === 'inspector') {
      x = b.w - w - 24;
      y = Math.max(16, this.snap((b.h - h) / 2));
    } else if (id === 'data') {
      x = Math.max(16, this.snap((b.w - w) / 2));
      y = Math.max(16, this.snap((b.h - h) / 2));
    } else {
      x = Math.max(16, this.snap((b.w - w) / 2));
      y = Math.max(16, this.snap((b.h - h) / 2));
    }
    x = Math.max(8, Math.min(x, Math.max(8, b.w - w - 8)));
    y = Math.max(8, Math.min(y, Math.max(8, b.h - h - 8)));
    return { x: this.snap(x), y: this.snap(y), w, h };
  }

  clampWin(w, id) {
    const def = WIN_DEFS[id];
    const b = this.layerBounds();
    const maxW = Math.max(260, b.w - 16);
    const maxH = Math.max(220, b.h - 16);
    const minW = Math.min(def.minW, maxW);
    const minH = Math.min(def.minH, maxH);
    w.w = Math.max(minW, Math.min(w.w, maxW));
    w.h = Math.max(minH, Math.min(w.h, maxH));
    w.x = Math.max(8, Math.min(w.x, Math.max(8, b.w - w.w - 8)));
    w.y = Math.max(8, Math.min(w.y, Math.max(8, b.h - 48)));
  }

  clampAll() {
    const b = this.layerBounds();
    for (const id of WIN_IDS) {
      const w = this.wins[id];
      if (w.zone !== 'float') continue;
      if (!w._pos) {
        const r = this.defaultFloatRect(id);
        w.x = r.x;
        w.y = r.y;
        w.w = r.w;
        w.h = r.h;
        w._pos = true;
      } else {
        this.clampWin(w, id);
      }
    }
    void b;
  }

  // ───────────────────────────── z-order & focus ─────────────────────────────
  zIndex(id) {
    const w = this.wins[id];
    return w.pinned ? 500 + w.z : w.z;
  }

  focus(id, { persist = true } = {}) {
    const w = this.wins[id];
    if (!w) return;
    this.active = id;
    w.z = ++this.zTop;
    if (persist) this.persist();
  }

  /** Window that should be considered active when `id` closes. */
  nextActive(except) {
    let best = null;
    let bestZ = -1;
    for (const id of WIN_IDS) {
      const w = this.wins[id];
      if (id === except || !w.open) continue;
      const z = this.zIndex(id);
      if (z > bestZ) {
        bestZ = z;
        best = id;
      }
    }
    this.active = best || (this.wins.graph.open ? 'graph' : null);
  }

  // ───────────────────────────── open / close ─────────────────────────────
  open(id, { focus = true, persist = true } = {}) {
    const w = this.wins[id];
    if (!w) return;
    if (id === 'chat' && !chat.open) chat.openPanel();
    w.open = true;
    if (focus) this.focus(id, { persist: false });
    if (persist) this.persist();
  }

  close(id) {
    const w = this.wins[id];
    if (!w) return;
    if (id === 'chat') {
      w.open = false;
      if (chat.open) chat.collapse();
      if (this.active === id) this.nextActive(id);
      this.persist();
      return;
    }
    w.open = false;
    // Closing the visible center view reveals another one instead of leaving
    // the desktop blank while the top-bar tab still points at the closed view.
    if (this.isCenterView(id) && this.view === id) {
      const fallback = VIEW_IDS.find((v) => v !== id && this.wins[v].open) || 'graph';
      this.setView(fallback);
      return;
    }
    if (this.active === id) this.nextActive(id);
    this.persist();
  }

  toggle(id) {
    const w = this.wins[id];
    if (!w) return;
    if (id === 'chat') {
      if (w.open && chat.open) this.close(id);
      else this.open(id);
      return;
    }
    if (w.open) {
      if (this.active === id) this.close(id);
      else this.focus(id);
    } else this.open(id);
  }

  /** Programmatic open/close used by app state aliases (inspector/sidebar). */
  setOpen(id, open) {
    const w = this.wins[id];
    if (!w) return;
    if (id === 'chat') {
      if (open) this.open(id);
      else this.close(id);
      return;
    }
    if (w.open === !!open) return;
    w.open = !!open;
    if (open) this.focus(id, { persist: false });
    else if (this.active === id) this.nextActive(id);
    this.persist();
  }

  /** Keep the assistant window in sync with chat.open (bubble <-> panel). */
  syncChat(open) {
    const w = this.wins.chat;
    if (!w) return;
    if (!!open === w.open) return;
    w.open = !!open;
    if (open) this.focus('chat', { persist: false });
    else if (this.active === 'chat') this.nextActive('chat');
    this.persist();
  }

  // ───────────────────────────── docking ─────────────────────────────
  isCenterView(id) {
    return VIEW_IDS.includes(id);
  }

  setView(view) {
    if (!VIEW_IDS.includes(view)) return;
    for (const id of VIEW_IDS) {
      if (id === view) continue;
      const w = this.wins[id];
      // Only one view occupies the docked center zone at a time; detached
      // floating views stay where the user parked them.
      if (w.open && w.zone === 'center') w.open = false;
    }
    const w = this.wins[view];
    w.open = true;
    // A center view that was detached stays floating, it is just focused.
    if (!['center', 'float'].includes(w.zone)) w.zone = 'center';
    this.view = view;
    this.focus(view, { persist: false });
    this.persist();
  }

  dockWindow(id, zone, { persist = true } = {}) {
    const w = this.wins[id];
    if (!w || !ZONES.includes(zone)) return;
    w.zone = zone;
    w.open = true;
    if (this.isCenterView(id) && zone === 'center') {
      for (const other of VIEW_IDS) {
        if (other !== id && this.wins[other].zone === 'center') this.wins[other].open = false;
      }
      this.view = id;
    }
    this.focus(id, { persist: false });
    this.dockHint = null;
    if (persist) this.persist();
  }

  floatWindow(id, rect = null, { persist = true } = {}) {
    const w = this.wins[id];
    if (!w) return;
    if (rect) {
      w.x = rect.x;
      w.y = rect.y;
      w.w = rect.w;
      w.h = rect.h;
      w._pos = true;
    } else if (!w._pos) {
      const r = this.defaultFloatRect(id);
      w.x = r.x;
      w.y = r.y;
      w.w = r.w;
      w.h = r.h;
      w._pos = true;
    }
    w.zone = 'float';
    w.open = true;
    this.clampWin(w, id);
    this.focus(id, { persist: false });
    if (persist) this.persist();
  }

  toggleFloat(id) {
    const w = this.wins[id];
    if (!w) return;
    if (w.zone === 'float') {
      this.dockWindow(id, this.isCenterView(id) ? 'center' : WIN_DEFS[id].home === 'float' ? 'right' : WIN_DEFS[id].home);
    } else {
      // Detach at roughly where the window sits in the dock.
      this.floatWindow(id);
    }
  }

  togglePin(id) {
    const w = this.wins[id];
    if (!w) return;
    w.pinned = !w.pinned;
    w.z = ++this.zTop;
    this.persist();
  }

  zoneWidth(zone) {
    let width = 0;
    for (const id of WIN_IDS) {
      const w = this.wins[id];
      if (w.open && w.zone === zone) width = Math.max(width, WIN_DEFS[id].dockW || 0);
    }
    return width;
  }

  zoneWins(zone) {
    return WIN_IDS.filter((id) => this.wins[id].zone === zone).sort((a, b) => this.wins[a].z - this.wins[b].z);
  }

  // ───────────────────────────── layout ─────────────────────────────
  resetLayout() {
    const fresh = freshWins();
    for (const id of WIN_IDS) {
      const w = this.wins[id];
      const f = fresh[id];
      Object.assign(w, {
        open: f.open,
        zone: f.zone,
        x: f.x,
        y: f.y,
        w: f.w,
        h: f.h,
        z: f.z,
        pinned: false,
        _pos: false,
      });
    }
    this.gridSnap = true;
    this.view = 'graph';
    this.active = 'graph';
    this.zTop = 40;
    if (chat.open) chat.collapse();
    this.wins.chat.open = false;
    this.clampAll();
    this.resetTick++;
    this.persist();
  }

  persistNow() {
    clearTimeout(this._saveTimer);
    try {
      const wins = {};
      for (const id of WIN_IDS) {
        const w = this.wins[id];
        wins[id] = {
          open: w.open,
          zone: w.zone,
          x: Math.round(w.x),
          y: Math.round(w.y),
          w: Math.round(w.w),
          h: Math.round(w.h),
          z: w.z,
          pinned: w.pinned,
          _pos: w._pos,
        };
      }
      localStorage.setItem(LS_KEY, JSON.stringify({ wins, gridSnap: this.gridSnap, view: this.view }));
    } catch {
      /* storage may be unavailable */
    }
  }

  persist() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.persistNow(), 160);
  }
}

export const wm = new WindowManager();
