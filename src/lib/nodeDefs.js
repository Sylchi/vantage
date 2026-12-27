import {
  clamp,
  dnsTypeName,
  duration,
  fmtNumber,
  formatBytes,
  pretty,
  signalPct,
  summarize,
  timeAgo,
  truncate,
  weatherText,
} from './util.js';
import { gh } from './github.js';

export const GROUPS = [
  { id: 'Core', label: 'Core', tone: '#8ab4ff', hint: 'time, logic and output' },
  { id: 'World', label: 'World', tone: '#6ee7d0', hint: 'the room around you' },
  { id: 'Network', label: 'Network', tone: '#7dd3fc', hint: 'links and lookups' },
  { id: 'Chain', label: 'Chain', tone: '#fbbf24', hint: 'Bitcoin and blocks' },
  { id: 'Repo', label: 'Repo', tone: '#c4b5fd', hint: 'GitHub as a filesystem' },
];

export const GROUP_BY_ID = Object.fromEntries(GROUPS.map((g) => [g.id, g]));

function field(key, label, type, value, extra = {}) {
  return { key, label, type, default: value, ...extra };
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

async function fetchJson(url, { timeout = 6000, headers = {}, ...rest } = {}) {
  const res = await fetch(url, {
    ...rest,
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  return res.json();
}

// Public-IP geolocation with fallbacks: ipwho.is is often rate-limited on
// shared IPs, so geojs and ipinfo pick up the slack. Returns a normalised
// ipwho.is-shaped object, or throws when every provider fails.
async function fetchIpInfo({ timeout = 5000, wantLocation = true } = {}) {
  let firstError = null;
  if (wantLocation) {
    try {
      const info = await fetchJson('https://ipwho.is/', { timeout });
      if (info && info.success !== false && info.ip) return info;
    } catch (e) {
      firstError = firstError || e;
    }
    try {
      const g = await fetchJson('https://get.geojs.io/v1/ip/geo.json', { timeout });
      if (g && g.ip) {
        return {
          ip: g.ip,
          success: true,
          city: g.city || null,
          region: g.region || null,
          country: g.country || null,
          country_code: g.country_code || null,
          continent: g.continent_code ? { AS: 'Asia', EU: 'Europe', NA: 'North America', SA: 'South America', AF: 'Africa', OC: 'Oceania', AN: 'Antarctica' }[g.continent_code] || null : null,
          latitude: g.latitude !== undefined && g.latitude !== '' ? Number(g.latitude) : null,
          longitude: g.longitude !== undefined && g.longitude !== '' ? Number(g.longitude) : null,
          timezone: { id: g.timezone || null },
          connection: {
            isp: g.organization_name || null,
            org: g.organization || null,
            asn: g.asn ? Number(g.asn) : null,
            domain: null,
          },
        };
      }
    } catch (e) {
      firstError = firstError || e;
    }
    try {
      const p = await fetchJson('https://ipinfo.io/json', { timeout });
      if (p && p.ip) {
        const [lat, lon] = String(p.loc || '').split(',').map((v) => Number(v));
        const org = p.org || '';
        const m = org.match(/^AS(\d+)\s+(.*)$/);
        return {
          ip: p.ip,
          success: true,
          city: p.city || null,
          region: p.region || null,
          country: p.country || null,
          country_code: p.country || null,
          latitude: Number.isFinite(lat) && p.loc ? lat : null,
          longitude: Number.isFinite(lon) && p.loc ? lon : null,
          timezone: { id: p.timezone || null },
          connection: {
            isp: m ? m[2] : org || null,
            org: org || null,
            asn: m ? Number(m[1]) : null,
            domain: null,
          },
        };
      }
    } catch (e) {
      firstError = firstError || e;
    }
  }
  try {
    const only = await fetchJson('https://api.ipify.org?format=json', { timeout });
    if (only && only.ip) return { ip: only.ip, success: true };
  } catch (e) {
    firstError = firstError || e;
  }
  throw firstError || new Error('Could not look up public IP');
}

function netSignal(dev) {
  if (dev.connected) return 100;
  if (dev.rssi === null || dev.rssi === undefined) return 0;
  return signalPct(dev.rssi);
}

function previewFrom(value, sub = '') {
  return { headline: summarize(value), sub };
}

const nodeDefs = {
  // ───────────────────────────── Core ─────────────────────────────
  clock: {
    kind: 'clock',
    title: 'Clock',
    group: 'Core',
    tone: '#8ab4ff',
    icon: 'clock',
    blurb: 'Local time, ticking once a second',
    mode: 'auto',
    interval: 1,
    fields: [field('hour12', '12-hour clock', 'toggle', false)],
    async run(ctx) {
      const now = ctx.now;
      const hour12 = !!ctx.config.hour12;
      const time = now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12,
      });
      return {
        iso: now.toISOString(),
        epoch: now.getTime(),
        time,
        date: now.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
        weekday: now.toLocaleDateString([], { weekday: 'long' }),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        utcOffsetMin: -now.getTimezoneOffset(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for the first tick' };
      return { headline: out.time, sub: `${out.weekday} · ${out.date}` };
    },
  },

  button: {
    kind: 'button',
    title: 'Pulse',
    group: 'Core',
    tone: '#f0abfc',
    icon: 'zap',
    blurb: 'A manual trigger you press to fire a flow',
    mode: 'manual',
    interval: 0,
    noAutoRun: true,
    action: 'Fire',
    fields: [field('label', 'Pulse name', 'text', 'pulse')],
    async run(ctx) {
      const count = (ctx.previous?.count || 0) + 1;
      return {
        at: ctx.now.toISOString(),
        epoch: ctx.now.getTime(),
        count,
        label: ctx.config.label || 'pulse',
        previous: ctx.input ?? null,
      };
    },
    preview(out) {
      if (!out) return { headline: 'Ready', sub: 'press Fire to emit a pulse' };
      return { headline: `Fired ${out.count}×`, sub: `last at ${new Date(out.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` };
    },
  },

  transform: {
    kind: 'transform',
    title: 'Transform',
    group: 'Core',
    tone: '#8ab4ff',
    icon: 'braces',
    blurb: 'Reshape the incoming value with a JS expression',
    mode: 'flow',
    fields: [
      field('code', 'JavaScript', 'code', '(input) => input', {
        help: 'Expression using input and ctx.helper (now, snapshot, json). Async functions work too.',
      }),
    ],
    async run(ctx) {
      const src = String(ctx.config.code ?? '').trim() || 'input';
      const helper = {
        now: ctx.now.toISOString(),
        snapshot: ctx.snapshot,
        json: (v) => JSON.stringify(v, null, 2),
      };
      let fn;
      let value;
      try {
        // First try the code as an expression (most common: an arrow function).
        const expr = new Function('input', 'ctx', `"use strict"; return (${src});`);
        value = expr.call(null, ctx.input, { helper });
        if (typeof value === 'function') value = await value(ctx.input, { helper });
      } catch (e) {
        if (e instanceof SyntaxError) {
          try {
            fn = new Function('input', 'ctx', `"use strict"; ${src}`);
            value = fn.call(null, ctx.input, { helper });
            if (typeof value === 'function') value = await value(ctx.input, { helper });
          } catch (e2) {
            throw new Error(`Transform failed: ${e2.message}`);
          }
        } else {
          throw new Error(`Transform failed: ${e.message}`);
        }
      }
      if (value === undefined) value = null;
      return value === undefined ? null : value;
    },
    preview(out, config) {
      if (out === undefined) return { headline: '—', sub: 'waiting for input' };
      const firstLine = String(config.code || '').split('\n')[0];
      return previewFrom(out, truncate(firstLine, 46));
    },
    rawOutput: true,
  },

  console: {
    kind: 'console',
    title: 'Console',
    group: 'Core',
    tone: '#94a3b8',
    icon: 'terminal',
    blurb: 'Show whatever arrives and pass it along',
    mode: 'flow',
    fields: [],
    async run(ctx) {
      return ctx.input === undefined ? null : ctx.input;
    },
    preview(out) {
      return previewFrom(out, 'inspect the last value received');
    },
    rawOutput: true,
  },

  // ───────────────────────────── World ─────────────────────────────
  weather: {
    kind: 'weather',
    title: 'Weather & sky',
    group: 'World',
    tone: '#fbbf24',
    icon: 'cloudSun',
    blurb: 'Temperature, wind, sunrise and sunset',
    mode: 'auto',
    interval: 300,
    fields: [
      field('geolocate', 'Use precise location', 'toggle', false, {
        help: 'Off: approximate from public IP. On: browser geolocation (asks permission).',
      }),
    ],
    async run(ctx) {
      let loc = null;
      if (ctx.config.geolocate && typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const pos = await new Promise((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000, maximumAge: 600000 }),
          );
          loc = { lat: pos.coords.latitude, lon: pos.coords.longitude, place: 'Your location', precise: true };
        } catch {
          /* fall back to IP */
        }
      }
      if (!loc) {
        const info = await fetchIpInfo({ timeout: 6000, wantLocation: true });
        if (!info || info.success === false || !Number.isFinite(Number(info.latitude)) || !Number.isFinite(Number(info.longitude))) {
          throw new Error(info?.message || 'Could not resolve location from public IP');
        }
        loc = {
          lat: Number(info.latitude),
          lon: Number(info.longitude),
          place: [info.city, info.country].filter(Boolean).join(', ') || 'Approximate location',
          precise: false,
        };
      }
      const params = new URLSearchParams({
        latitude: String(loc.lat),
        longitude: String(loc.lon),
        current:
          'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
        daily: 'sunrise,sunset,daylight_duration',
        timezone: 'auto',
        forecast_days: '1',
      });
      const data = await fetchJson(`https://api.open-meteo.com/v1/forecast?${params}`, { timeout: 8000 });
      const cur = data.current || {};
      const daily = data.daily || {};
      const offsetSec = data.utc_offset_seconds ?? 0;
      const localToIso = (s) => {
        if (!s) return null;
        const base = s.length === 16 ? `${s}:00Z` : `${s}Z`;
        const t = Date.parse(base);
        return Number.isFinite(t) ? new Date(t - offsetSec * 1000).toISOString() : null;
      };
      const sunrise = localToIso(daily.sunrise?.[0]);
      const sunset = localToIso(daily.sunset?.[0]);
      const code = cur.weather_code ?? cur.weathercode ?? 0;
      return {
        place: loc.place,
        precise: loc.precise,
        lat: loc.lat,
        lon: loc.lon,
        timezone: data.timezone || null,
        utcOffsetSec: offsetSec,
        tempC: cur.temperature_2m ?? null,
        feelsLikeC: cur.apparent_temperature ?? null,
        humidity: cur.relative_humidity_2m ?? null,
        precipitationMm: cur.precipitation ?? null,
        windKph: cur.wind_speed_10m ?? null,
        windDir: cur.wind_direction_10m ?? null,
        isDay: cur.is_day === 1 || cur.is_day === true,
        code,
        condition: weatherText(code),
        sunrise,
        sunset,
        sunriseLocal: daily.sunrise?.[0] ?? null,
        sunsetLocal: daily.sunset?.[0] ?? null,
        dayLengthSec: daily.daylight_duration?.[0] ?? null,
        updatedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for the forecast' };
      const temp = out.tempC === null || out.tempC === undefined ? '—' : `${Math.round(out.tempC)}°C`;
      const items = [];
      if (out.sunriseLocal) items.push({ label: 'Sunrise', value: String(out.sunriseLocal).slice(11, 16) });
      if (out.sunsetLocal) items.push({ label: 'Sunset', value: String(out.sunsetLocal).slice(11, 16) });
      return {
        headline: `${temp} · ${out.condition}`,
        sub: `${out.place}${out.feelsLikeC !== null && out.feelsLikeC !== undefined ? ` · feels ${Math.round(out.feelsLikeC)}°` : ''}`,
        items,
      };
    },
  },

  device: {
    kind: 'device',
    title: 'This device',
    group: 'World',
    tone: '#6ee7d0',
    icon: 'cpu',
    blurb: 'Battery, screen, browser and sensors',
    mode: 'auto',
    interval: 60,
    fields: [],
    async run(ctx) {
      const nav = typeof navigator !== 'undefined' ? navigator : {};
      let battery = null;
      try {
        if (nav.getBattery) {
          const b = await nav.getBattery();
          battery = { levelPct: Math.round(b.level * 100), charging: !!b.charging };
        }
      } catch {
        /* battery API not available */
      }
      const uaData = nav.userAgentData || null;
      const brands = uaData?.brands
        ? uaData.brands.filter((b) => !/not.?a.?brand/i.test(b.brand)).map((b) => `${b.brand} ${b.version}`)
        : [];
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
      const memory = nav.deviceMemory ?? null;
      return {
        platform: uaData?.platform || nav.platform || 'Unknown',
        browser: brands.at(-1) || truncate(nav.userAgent || 'Unknown', 48),
        mobile: uaData?.mobile ?? /Mobi|Android/i.test(nav.userAgent || ''),
        cores: nav.hardwareConcurrency ?? null,
        memoryGb: memory,
        screen: typeof screen !== 'undefined' ? `${screen.width}×${screen.height}` : null,
        pixelRatio: typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : null,
        viewport: typeof innerWidth !== 'undefined' ? `${innerWidth}×${innerHeight}` : null,
        language: nav.language || null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        touch: (nav.maxTouchPoints || 0) > 0,
        online: nav.onLine ?? null,
        cookies: nav.cookieEnabled ?? null,
        battery,
        connection: conn
          ? {
              effectiveType: conn.effectiveType ?? null,
              downlinkMbps: conn.downlink ?? null,
              rttMs: conn.rtt ?? null,
              saveData: !!conn.saveData,
            }
          : null,
        webgpu: typeof nav !== 'undefined' && 'gpu' in nav,
        webBluetooth: typeof nav !== 'undefined' && 'bluetooth' in nav,
        secureContext: typeof isSecureContext !== 'undefined' ? isSecureContext : null,
        userAgent: nav.userAgent || null,
        checkedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for device info' };
      const bits = [];
      if (out.cores) bits.push(`${out.cores} cores`);
      if (out.memoryGb) bits.push(`${out.memoryGb} GB+ RAM`);
      bits.push(`${out.screen} display`);
      const items = [];
      if (out.battery) items.push({ label: 'Battery', value: `${out.battery.levelPct}%${out.battery.charging ? ' ⚡' : ''}`, pct: out.battery.levelPct });
      if (out.connection?.effectiveType) items.push({ label: 'Connection', value: `${out.connection.effectiveType} · ${out.connection.downlinkMbps ?? '—'} Mb/s` });
      return {
        headline: `${out.platform}`,
        sub: bits.join(' · '),
        items,
      };
    },
  },

  // ───────────────────────────── Network ─────────────────────────────
  wifi: {
    kind: 'wifi',
    title: 'Wi-Fi',
    group: 'Network',
    tone: '#6ee7d0',
    icon: 'wifi',
    blurb: 'Nearby networks from your collector snapshot',
    mode: 'auto',
    interval: 30,
    fields: [],
    async run(ctx) {
      const snap = ctx.snapshot?.wifi || null;
      const networks = Array.isArray(snap?.networks) ? [...snap.networks].sort((a, b) => (b.signal ?? -999) - (a.signal ?? -999)) : [];
      const nav = typeof navigator !== 'undefined' ? navigator : {};
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
      return {
        count: networks.length,
        current: snap?.current || null,
        strongest: networks[0] || null,
        networks,
        browser: conn
          ? { effectiveType: conn.effectiveType ?? null, downlinkMbps: conn.downlink ?? null, rttMs: conn.rtt ?? null, saveData: !!conn.saveData }
          : null,
        source: ctx.snapshotSource,
        collectedAt: ctx.snapshot?.collectedAt || null,
        note: networks.length ? null : 'No Wi-Fi scan in the snapshot yet — run the collector agent.',
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for a scan' };
      const items = (out.networks || []).slice(0, 3).map((n) => ({
        label: n.ssid || '(hidden)',
        value: n.signal !== undefined && n.signal !== null ? `${n.signal} dBm` : '',
        pct: n.signalPct ?? signalPct(n.signal),
        meta: [n.band, n.channel ? `ch ${n.channel}` : null, n.security || 'open'].filter(Boolean).join(' · '),
      }));
      return {
        headline: `${out.count} network${out.count === 1 ? '' : 's'}`,
        sub: out.current?.ssid ? `Connected · ${out.current.ssid}` : out.strongest ? `Strongest · ${out.strongest.ssid}` : out.note || 'No networks found',
        items,
      };
    },
    detail: 'wifi',
  },

  bluetooth: {
    kind: 'bluetooth',
    title: 'Bluetooth radar',
    group: 'Network',
    tone: '#7dd3fc',
    icon: 'bluetooth',
    blurb: 'Nearby and paired Bluetooth devices',
    mode: 'auto',
    interval: 30,
    fields: [],
    async run(ctx) {
      const snap = ctx.snapshot?.bluetooth || null;
      const devices = Array.isArray(snap?.devices)
        ? [...snap.devices].sort((a, b) => Number(b.connected) - Number(a.connected) || (b.rssi ?? -999) - (a.rssi ?? -999))
        : [];
      return {
        powered: snap?.powered ?? null,
        count: devices.length,
        connectedCount: devices.filter((d) => d.connected).length,
        pairedCount: devices.filter((d) => d.paired).length,
        devices,
        source: ctx.snapshotSource,
        collectedAt: ctx.snapshot?.collectedAt || null,
        note: devices.length ? null : 'No Bluetooth devices in the snapshot — run the collector agent.',
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for a scan' };
      const items = (out.devices || []).slice(0, 3).map((d) => ({
        label: d.name || d.address,
        value: d.connected ? 'connected' : d.rssi !== null && d.rssi !== undefined ? `${d.rssi} dBm` : 'known',
        pct: netSignal(d),
        meta: [d.address, d.paired ? 'paired' : null].filter(Boolean).join(' · '),
      }));
      return {
        headline: `${out.connectedCount} connected · ${out.count} nearby`,
        sub: out.note || (out.powered === false ? 'Adapter powered off' : 'Paired devices and recent advertisements'),
        items,
      };
    },
    detail: 'bt',
  },

  webbluetooth: {
    kind: 'webbluetooth',
    title: 'Web Bluetooth',
    group: 'Network',
    tone: '#7dd3fc',
    icon: 'radio',
    blurb: 'Pick a live BLE device with the browser chooser',
    mode: 'manual',
    interval: 0,
    noAutoRun: true,
    action: 'Pick device',
    fields: [field('readGatt', 'Read battery / device info', 'toggle', true)],
    async run(ctx) {
      if (typeof navigator === 'undefined' || !navigator.bluetooth) {
        throw new Error('Web Bluetooth is not available here — use Chrome or Edge over HTTPS.');
      }
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [
          'battery_service',
          'device_information',
          'generic_access',
          'heart_rate',
          'environmental_sensing',
        ],
      });
      const out = {
        id: device.id,
        name: device.name || null,
        connected: false,
        batteryPct: null,
        manufacturer: null,
        model: null,
        firmware: null,
        services: [],
        note: null,
        at: ctx.now.toISOString(),
      };
      if (ctx.config.readGatt && device.gatt) {
        try {
          const server = await device.gatt.connect();
          out.connected = true;
          const getService = async (uuid) => {
            try {
              return await server.getPrimaryService(uuid);
            } catch {
              return null;
            }
          };
          const batt = await getService('battery_service');
          if (batt) {
            try {
              const ch = await batt.getCharacteristic('battery_level');
              const val = await ch.readValue();
              out.batteryPct = val.getUint8(0);
              out.services.push('battery_service');
            } catch {
              /* characteristic missing */
            }
          }
          const info = await getService('device_information');
          if (info) {
            out.services.push('device_information');
            const readStr = async (uuid) => {
              try {
                const ch = await info.getCharacteristic(uuid);
                const val = await ch.readValue();
                return new TextDecoder().decode(val);
              } catch {
                return null;
              }
            };
            out.manufacturer = await readStr('manufacturer_name_string');
            out.model = await readStr('model_number_string');
            out.firmware = await readStr('firmware_revision_string');
          }
          const gap = await getService('generic_access');
          if (gap) {
            try {
              const ch = await gap.getCharacteristic('gap.device_name');
              const val = await ch.readValue();
              const name = new TextDecoder().decode(val);
              if (!out.name && name) out.name = name;
              out.services.push('generic_access');
            } catch {
              /* optional */
            }
          }
        } catch (e) {
          out.note = `Selected, but GATT connection failed: ${e.message}`;
        }
      }
      return out;
    },
    preview(out) {
      if (!out || !out.name) {
        if (out) return { headline: 'Selected device', sub: out.note || 'No name advertised' };
        return { headline: 'Pick a device', sub: 'opens the browser Bluetooth chooser' };
      }
      const items = [];
      if (out.batteryPct !== null && out.batteryPct !== undefined) items.push({ label: 'Battery', value: `${out.batteryPct}%`, pct: out.batteryPct });
      if (out.model) items.push({ label: 'Model', value: out.model });
      if (out.firmware) items.push({ label: 'Firmware', value: out.firmware });
      return {
        headline: out.name,
        sub: out.note || (out.connected ? 'GATT connected' : 'Selected in browser'),
        items,
      };
    },
  },

  lan: {
    kind: 'lan',
    title: 'LAN neighbours',
    group: 'Network',
    tone: '#6ee7d0',
    icon: 'lan',
    blurb: 'Hosts seen on local networks',
    mode: 'auto',
    interval: 30,
    fields: [],
    async run(ctx) {
      const snap = ctx.snapshot?.lan || null;
      const devices = Array.isArray(snap?.devices) ? snap.devices : [];
      return {
        count: devices.length,
        gateway: snap?.gateway || null,
        devices,
        source: ctx.snapshotSource,
        collectedAt: ctx.snapshot?.collectedAt || null,
        note: devices.length ? null : 'No LAN scan in the snapshot yet — run the collector agent with --lan-scan.',
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for a scan' };
      const items = (out.devices || []).slice(0, 3).map((d) => ({
        label: d.hostname || d.ip,
        value: d.ip,
        meta: [d.gateway ? 'gateway' : null, d.self ? 'this host' : null, d.iface].filter(Boolean).join(' · '),
      }));
      return {
        headline: `${out.count} host${out.count === 1 ? '' : 's'} on the LAN`,
        sub: out.note || (out.gateway ? `Gateway ${out.gateway}` : 'Local neighbours'),
        items,
      };
    },
    detail: 'lan',
  },

  internet: {
    kind: 'internet',
    title: 'Internet',
    group: 'Network',
    tone: '#8ab4ff',
    icon: 'globe',
    blurb: 'Public IP, location and latency',
    mode: 'auto',
    interval: 45,
    fields: [field('timeoutMs', 'Timeout (ms)', 'number', 5000, { min: 1000, max: 20000, step: 500 })],
    async run(ctx) {
      const timeout = clamp(num(ctx.config.timeoutMs, 5000), 1000, 20000);
      const started = performance.now();
      let latencyMs = null;
      try {
        const t0 = performance.now();
        await fetch('https://www.gstatic.com/generate_204', {
          mode: 'no-cors',
          cache: 'no-store',
          signal: AbortSignal.timeout(timeout),
        });
        latencyMs = Math.round(performance.now() - t0);
      } catch {
        /* latency probe failed */
      }
      let info = null;
      let lookupError = null;
      try {
        info = await fetchIpInfo({ timeout, wantLocation: true });
      } catch (e) {
        lookupError = e.message;
      }
      if (!info || info.success === false || !info.ip) {
        const online = typeof navigator !== 'undefined' ? navigator.onLine : false;
        if (!online && latencyMs === null) throw new Error('Offline — no route to the internet');
        return {
          online: latencyMs !== null,
          publicIp: null,
          latencyMs,
          error: lookupError || info?.message || 'IP lookup failed',
          checkedAt: ctx.now.toISOString(),
        };
      }
      const nav = typeof navigator !== 'undefined' ? navigator : {};
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
      return {
        online: true,
        publicIp: info.ip || null,
        city: info.city || null,
        region: info.region || null,
        country: info.country || null,
        countryCode: info.country_code || null,
        continent: info.continent || null,
        isp: info.connection?.isp || null,
        org: info.connection?.org || null,
        asn: info.connection?.asn || null,
        domain: info.connection?.domain || null,
        lat: info.latitude ?? null,
        lon: info.longitude ?? null,
        timezone: info.timezone?.id || null,
        latencyMs,
        browser: conn ? { effectiveType: conn.effectiveType ?? null, downlinkMbps: conn.downlink ?? null, rttMs: conn.rtt ?? null } : null,
        checkedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'probing the network' };
      if (!out.publicIp) {
        return { headline: out.online ? 'Partially online' : 'Offline', sub: out.error || 'No public IP details' };
      }
      const place = [out.city || out.region, out.countryCode].filter(Boolean).join(', ');
      const items = [];
      if (out.isp) items.push({ label: 'ISP', value: out.isp });
      if (out.asn) items.push({ label: 'ASN', value: `AS${out.asn}` });
      return {
        headline: out.publicIp,
        sub: `${place || 'Unknown place'}${out.latencyMs !== null && out.latencyMs !== undefined ? ` · ${out.latencyMs} ms` : ''}`,
        items,
      };
    },
  },

  dns: {
    kind: 'dns',
    title: 'DNS lookup',
    group: 'Network',
    tone: '#8ab4ff',
    icon: 'server',
    blurb: 'Resolve a name over DNS-over-HTTPS',
    mode: 'auto',
    interval: 120,
    fields: [
      field('name', 'Name', 'text', 'example.com'),
      field('type', 'Record type', 'select', 'A', { options: ['A', 'AAAA', 'TXT', 'MX', 'CNAME', 'NS'] }),
    ],
    async run(ctx) {
      const name = String(ctx.config.name || 'example.com').trim();
      const type = String(ctx.config.type || 'A').trim().toUpperCase();
      const t0 = performance.now();
      const data = await fetchJson(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`,
        { timeout: 6000, headers: { Accept: 'application/dns-json' } },
      );
      const elapsedMs = Math.round(performance.now() - t0);
      const answers = (data.Answer || []).map((a) => ({
        name: a.name,
        type: dnsTypeName(a.type),
        ttl: a.TTL,
        data: a.data,
      }));
      const status = data.Status ?? 0;
      return {
        name,
        type,
        status,
        statusText: status === 0 ? 'NOERROR' : status === 3 ? 'NXDOMAIN' : `RCODE ${status}`,
        answers,
        elapsedMs,
        resolver: 'cloudflare-dns.com',
        checkedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for a lookup' };
      const first = out.answers?.[0]?.data;
      const items = (out.answers || []).slice(0, 3).map((a) => ({ label: a.data, value: `TTL ${a.ttl}s` }));
      return {
        headline: first ? truncate(first, 34) : out.statusText,
        sub: `${out.name} · ${out.type} · ${out.elapsedMs} ms`,
        items,
      };
    },
  },

  // ───────────────────────────── Chain ─────────────────────────────
  blockchain: {
    kind: 'blockchain',
    title: 'Bitcoin',
    group: 'Chain',
    tone: '#fbbf24',
    icon: 'bitcoin',
    blurb: 'Block height, fees, latest blocks and price',
    mode: 'auto',
    interval: 45,
    fields: [],
    async run(ctx) {
      const [tipRes, feesRes, blocksRes, priceRes] = await Promise.allSettled([
        fetch('https://mempool.space/api/blocks/tip/height', { signal: AbortSignal.timeout(7000) }),
        fetchJson('https://mempool.space/api/v1/fees/recommended', { timeout: 7000 }),
        fetchJson('https://mempool.space/api/blocks', { timeout: 7000 }),
        fetchJson('https://mempool.space/api/v1/prices', { timeout: 7000 }),
      ]);
      if (tipRes.status !== 'fulfilled' || !tipRes.value.ok) {
        throw new Error('Bitcoin mempool.space is unreachable');
      }
      const height = Number((await tipRes.value.text()).trim());
      const fees = feesRes.status === 'fulfilled' ? feesRes.value : null;
      const rawBlocks = blocksRes.status === 'fulfilled' && Array.isArray(blocksRes.value) ? blocksRes.value : [];
      const blocks = rawBlocks.slice(0, 4).map((b) => ({
        height: b.height,
        timestamp: b.timestamp,
        txCount: b.tx_count,
        size: b.size,
        weight: b.weight,
        id: b.id,
      }));
      const prices = priceRes.status === 'fulfilled' ? priceRes.value : null;
      return {
        height,
        priceUsd: prices?.USD ?? null,
        priceEur: prices?.EUR ?? null,
        fees: fees
          ? {
              fastestFee: fees.fastestFee,
              halfHourFee: fees.halfHourFee,
              hourFee: fees.hourFee,
              economyFee: fees.economyFee,
              minimumFee: fees.minimumFee,
            }
          : null,
        blocks,
        source: 'mempool.space',
        updatedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for the chain tip' };
      const items = (out.blocks || []).slice(0, 3).map((b) => ({
        label: `#${fmtNumber(b.height)}`,
        value: `${fmtNumber(b.txCount)} tx`,
        meta: timeAgo(b.timestamp * 1000),
      }));
      return {
        headline: `#${fmtNumber(out.height)}`,
        sub: `${out.priceUsd ? `$${fmtNumber(out.priceUsd)}` : 'price —'} · ${out.fees?.fastestFee ?? '—'} sat/vB fast · ${out.fees?.halfHourFee ?? '—'} half-hour`,
        items,
      };
    },
    detail: 'btc',
  },

  // ───────────────────────────── Repo ─────────────────────────────
  readfile: {
    kind: 'readfile',
    title: 'Read file',
    group: 'Repo',
    tone: '#c4b5fd',
    icon: 'fileText',
    blurb: 'Read a file from the repo (or demo disk)',
    mode: 'flow',
    fields: [
      field('path', 'Path', 'text', 'home/notes.md', { placeholder: 'mount/folder/file.txt' }),
      field('parse', 'Parse', 'select', 'auto', { options: ['auto', 'text', 'json'] }),
    ],
    async run(ctx) {
      const path = String(ctx.config.path || '').trim();
      if (!path) throw new Error('Set a file path first');
      const file = await ctx.fs.readFile(path);
      const parse = ctx.config.parse || 'auto';
      if (parse === 'json' || (parse === 'auto' && /\.json$/i.test(path))) {
        try {
          return JSON.parse(file.content);
        } catch {
          throw new Error(`${path} is not valid JSON`);
        }
      }
      return file.content;
    },
    preview(out, config) {
      if (out === undefined) return { headline: '—', sub: `read ${config.path || 'a file'}` };
      if (typeof out === 'string') {
        const first = out.split('\n').find((l) => l.trim()) || '(empty file)';
        return { headline: truncate(first.replace(/^#+\s*/, ''), 44), sub: `${out.length} chars · ${config.path}` };
      }
      return previewFrom(out, `JSON · ${config.path}`);
    },
    rawOutput: true,
  },

  write: {
    kind: 'write',
    title: 'Write file',
    group: 'Repo',
    tone: '#c4b5fd',
    icon: 'save',
    blurb: 'Commit the incoming value to a repo file',
    mode: 'flow',
    fields: [
      field('path', 'Path', 'text', 'home/notes/pulse.json', { placeholder: 'mount/folder/file.json' }),
      field('format', 'Format', 'select', 'auto', { options: ['auto', 'json', 'text'] }),
      field('append', 'Append to existing file', 'toggle', false),
      field('message', 'Commit message', 'text', '', { placeholder: 'vantage: write <path>' }),
    ],
    async run(ctx) {
      const path = String(ctx.config.path || '').trim();
      if (!path) throw new Error('Set a file path first');
      if (ctx.input === undefined) throw new Error('Nothing to write — connect an upstream node first');
      let content;
      const format = ctx.config.format || 'auto';
      if (format === 'text' || (format === 'auto' && typeof ctx.input === 'string')) {
        content = typeof ctx.input === 'string' ? ctx.input : pretty(ctx.input);
      } else {
        content = JSON.stringify(ctx.input, null, 2) + '\n';
      }
      if (ctx.config.append) {
        let prev = '';
        try {
          prev = (await ctx.fs.readFile(path)).content;
        } catch (e) {
          if (e.status !== 404) throw e;
        }
        content = prev ? prev.replace(/\n+$/, '') + '\n' + content : content;
      }
      const res = await ctx.fs.writeFile(path, content, ctx.config.message || `vantage: write ${path}`);
      return {
        path,
        bytes: new TextEncoder().encode(content).length,
        sha: res.sha || null,
        commit: res.commit || null,
        local: !!res.local,
        savedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for a value to write' };
      return {
        headline: out.local ? 'Saved to demo disk' : 'Committed to repo',
        sub: `${out.path} · ${formatBytes(out.bytes)}${out.commit ? ` · ${out.commit.slice(0, 7)}` : ''}`,
      };
    },
  },

  repolist: {
    kind: 'repolist',
    title: 'List folder',
    group: 'Repo',
    tone: '#c4b5fd',
    icon: 'folder',
    blurb: 'List a directory from the repo',
    mode: 'manual',
    interval: 0,
    fields: [field('path', 'Folder', 'text', 'home', { placeholder: 'mount or mount/folder' })],
    async run(ctx) {
      const path = String(ctx.config.path || '').trim();
      const entries = await ctx.fs.listDir(path);
      return {
        path: path || '/',
        count: entries.length,
        entries: entries.map((e) => ({ name: e.name, path: e.path, type: e.type, size: e.size ?? 0 })),
        local: ctx.fs.local,
        at: ctx.now.toISOString(),
      };
    },
    preview(out, config) {
      if (!out) return { headline: '—', sub: `list ${config.path || 'repo root'}` };
      const items = (out.entries || []).slice(0, 3).map((e) => ({
        label: e.name + (e.type === 'dir' ? '/' : ''),
        value: e.type === 'dir' ? 'folder' : formatBytes(e.size),
      }));
      return { headline: `${out.count} item${out.count === 1 ? '' : 's'}`, sub: `/${String(out.path || '').replace(/^\//, '')}`, items };
    },
  },

  github: {
    kind: 'github',
    title: 'GitHub repo',
    group: 'Repo',
    tone: '#c4b5fd',
    icon: 'github',
    blurb: 'Stars, issues and latest commit',
    mode: 'auto',
    interval: 120,
    fields: [field('repo', 'Repository', 'text', '', { placeholder: 'owner/name (blank = connected repo)' })],
    async run(ctx) {
      const raw = String(ctx.config.repo || '').trim() || ctx.repoFullName || 'Sylchi/vantage';
      const [owner, name] = raw.split('/');
      if (!owner || !name) throw new Error('Repository must look like owner/name');
      const enc = `${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
      const info = await gh(`/repos/${enc}`, { token: ctx.token || undefined });
      let latestCommit = null;
      try {
        const commits = await gh(`/repos/${enc}/commits?per_page=1`, { token: ctx.token || undefined });
        const c = Array.isArray(commits) ? commits[0] : null;
        if (c) {
          latestCommit = {
            sha: String(c.sha || '').slice(0, 7),
            message: String(c.commit?.message || '').split('\n')[0],
            author: c.commit?.author?.name || c.author?.login || null,
            date: c.commit?.author?.date || null,
          };
        }
      } catch {
        /* empty repos have no commits */
      }
      return {
        fullName: info.full_name,
        description: info.description,
        private: !!info.private,
        stars: info.stargazers_count ?? 0,
        forks: info.forks_count ?? 0,
        openIssues: info.open_issues_count ?? 0,
        watchers: info.subscribers_count ?? null,
        sizeKb: info.size ?? null,
        language: info.language ?? null,
        defaultBranch: info.default_branch ?? null,
        pushedAt: info.pushed_at ?? null,
        updatedAt: info.updated_at ?? null,
        htmlUrl: info.html_url ?? null,
        latestCommit,
        viewedAt: ctx.now.toISOString(),
      };
    },
    preview(out) {
      if (!out) return { headline: '—', sub: 'waiting for repo metadata' };
      const items = [];
      if (out.latestCommit) items.push({ label: out.latestCommit.message || 'commit', value: timeAgo(out.latestCommit.date) });
      return {
        headline: `${fmtNumber(out.stars)} ★ · ${fmtNumber(out.forks)} forks`,
        sub: `${out.fullName}${out.private ? ' · private' : ''} · ${fmtNumber(out.openIssues)} open issues`,
        items,
      };
    },
  },
};

// Fill in defaults uniformly so every definition has the same shape.
for (const def of Object.values(nodeDefs)) {
  def.fields = def.fields || [];
  def.defaults = Object.fromEntries(def.fields.map((f) => [f.key, f.default]));
  def.mode = def.mode || 'flow';
  def.interval = def.interval ?? 30;
  def.groupMeta = GROUP_BY_ID[def.group];
}

export const NODE_DEFS = nodeDefs;
export const NODE_LIST = Object.values(nodeDefs);

export function getNodeDef(kind) {
  return nodeDefs[kind] || null;
}

export function defaultConfig(def) {
  return { ...(def.defaults || {}) };
}

export function nodeTone(kind) {
  return nodeDefs[kind]?.tone || '#94a3b8';
}

export function nodeTitle(kind) {
  return nodeDefs[kind]?.title || kind;
}

export { duration };
