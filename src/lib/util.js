export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

export function formatBytes(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  const num = Number(n);
  if (num < 1024) return `${num} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = num / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export function duration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function timeAgo(input, nowMs = Date.now()) {
  if (!input) return '—';
  const t = typeof input === 'number' ? input : Date.parse(input);
  if (!Number.isFinite(t)) return '—';
  const diff = nowMs - t;
  const future = diff < 0;
  const s = Math.floor(Math.abs(diff) / 1000);
  let label;
  if (s < 5) label = 'just now';
  else if (s < 60) label = `${s}s`;
  else if (s < 3600) label = `${Math.floor(s / 60)}m`;
  else if (s < 86400) label = `${Math.floor(s / 3600)}h`;
  else label = `${Math.floor(s / 86400)}d`;
  if (label === 'just now') return label;
  return future ? `in ${label}` : `${label} ago`;
}

export function signalPct(dbm) {
  if (dbm === null || dbm === undefined || !Number.isFinite(Number(dbm))) return 0;
  return clamp(Math.round(2 * (Number(dbm) + 100)), 0, 100);
}

export function truncate(str, n = 60) {
  const s = String(str ?? '');
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

export function summarize(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') {
    const oneLine = value.replace(/\s+/g, ' ').trim();
    return truncate(oneLine || '(empty)', 76);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  if (typeof value === 'object') {
    const keys = Object.keys(value);
    if (!keys.length) return '{}';
    return `${keys.length} field${keys.length === 1 ? '' : 's'} · ${keys.slice(0, 3).join(', ')}${keys.length > 3 ? '…' : ''}`;
  }
  return String(value);
}

export function pretty(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function debounce(fn, ms = 300) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function fmtNumber(n, digits = 0) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: digits });
}

export function fmtClock(iso, opts = {}) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...opts });
  } catch {
    return '—';
  }
}

export function weatherText(code) {
  const c = Math.round(Number(code));
  if (!Number.isFinite(c)) return 'Unknown';
  if (c === 0) return 'Clear sky';
  if (c === 1) return 'Mainly clear';
  if (c === 2) return 'Partly cloudy';
  if (c === 3) return 'Overcast';
  if (c === 45 || c === 48) return 'Fog';
  if (c >= 51 && c <= 57) return 'Drizzle';
  if (c >= 61 && c <= 67) return 'Rain';
  if (c >= 71 && c <= 77) return 'Snow';
  if (c >= 80 && c <= 82) return 'Rain showers';
  if (c === 85 || c === 86) return 'Snow showers';
  if (c === 95) return 'Thunderstorm';
  if (c === 96 || c === 99) return 'Thunderstorm with hail';
  return 'Weather';
}

export function weatherGlyph(code, isDay = true) {
  const c = Math.round(Number(code));
  if (c === 0) return isDay ? '☀' : '☾';
  if (c === 1) return isDay ? '🌤' : '☾';
  if (c === 2) return '⛅';
  if (c === 3) return '☁';
  if (c === 45 || c === 48) return '🌫';
  if (c >= 51 && c <= 57) return '🌦';
  if (c >= 61 && c <= 67) return '🌧';
  if (c >= 71 && c <= 77) return '❄';
  if (c >= 80 && c <= 82) return '🌦';
  if (c === 85 || c === 86) return '🌨';
  if (c >= 95) return '⛈';
  return '◌';
}

export function dnsTypeName(n) {
  const map = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 65: 'HTTPS' };
  return map[Number(n)] || String(n);
}

export function parseError(e) {
  if (!e) return 'Unknown error';
  if (typeof e === 'string') return e;
  return e.message || String(e);
}

export function base64UrlToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Compact "3m 12s" style span between two epoch-ms values. */
export function msSpan(ms) {
  const s = Math.max(0, Math.round(Number(ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
