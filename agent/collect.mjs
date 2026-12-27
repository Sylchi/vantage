#!/usr/bin/env node
// Vantage world collector — writes a snapshot of what is around this machine.
//
//   node agent/collect.mjs                 one snapshot, print a summary
//   node agent/collect.mjs --out snap.json save locally
//   node agent/collect.mjs --commit        also commit to the data repo
//   node agent/collect.mjs --commit --interval 180   keep running every 3 min
//
// Reads: Wi-Fi scan (iw), Bluetooth (bluetoothctl), LAN neighbours (ip + ping),
// internet (ipwho.is), weather (open-meteo), Bitcoin (mempool.space).
// Needs: node 18+, iproute2/iputils; iw + bluez for local radios (sudo -n is
// tried automatically for `iw scan` since scanning usually needs privileges).
// Token: GITHUB_TOKEN / GH_TOKEN, or falls back to `gh auth token`.
// No npm dependencies.

import { execFile } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const VERSION = '0.1.0';

// ────────────────────────────── CLI ──────────────────────────────
const argv = process.argv.slice(2);
const opts = {
  commit: false,
  repo: process.env.VANTAGE_REPO || 'Sylchi/vantage-home',
  branch: process.env.VANTAGE_BRANCH || 'main',
  path: 'world/snapshot.json',
  out: null,
  interval: 0,
  wifiScan: true,
  btScan: true,
  lanScan: true,
  btScanSeconds: 6,
  token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '',
  quiet: false,
};

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  const next = () => argv[++i];
  switch (arg) {
    case '--commit': opts.commit = true; break;
    case '--repo': opts.repo = next(); break;
    case '--branch': opts.branch = next(); break;
    case '--path': opts.path = next(); break;
    case '--out': opts.out = next(); break;
    case '--interval': opts.interval = Number(next()) || 0; opts.commit = opts.commit || false; break;
    case '--token': opts.token = next(); break;
    case '--bt-seconds': opts.btScanSeconds = Number(next()) || 6; break;
    case '--no-wifi-scan': opts.wifiScan = false; break;
    case '--no-bt-scan': opts.btScan = false; break;
    case '--no-lan-scan': opts.lanScan = false; break;
    case '--quiet': opts.quiet = true; break;
    case '--help':
    case '-h':
      console.log(`vantage collector ${VERSION}

Options:
  --commit                 Commit the snapshot to GitHub (needs token)
  --repo owner/name        Data repo (default ${opts.repo})
  --branch name            Branch (default ${opts.branch})
  --path file              Snapshot path in repo (default ${opts.path})
  --out file               Also write the snapshot locally
  --interval seconds       Loop forever, collecting every N seconds
  --token token            GitHub token (or GITHUB_TOKEN / GH_TOKEN / gh auth token)
  --no-wifi-scan           Skip iw scan (still reads the connected SSID)
  --no-bt-scan             Skip the Bluetooth discovery scan
  --no-lan-scan            Skip the ping sweep
  --bt-seconds N           Bluetooth scan duration (default 6)
  --quiet                  Less logging
`);
      process.exit(0);
      break;
    default:
      if (arg.startsWith('--')) {
        console.error(`Unknown option: ${arg} (try --help)`);
        process.exit(2);
      }
  }
}

const log = (...args) => {
  if (!opts.quiet) console.error('[vantage-agent]', ...args);
};

// ────────────────────────────── helpers ──────────────────────────────
function run(cmd, args, { timeout = 6000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err?.code ?? 0,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
      });
    });
  });
}

async function runSudo(cmd, args, opts_) {
  let res = await run(cmd, args, opts_);
  if (!res.ok && /operation not permitted|permission denied|not permitted/i.test(res.stderr)) {
    res = await run('sudo', ['-n', cmd, ...args], opts_);
  }
  return res;
}

async function fetchJson(url, timeout = 8000, headers = {}) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': `vantage-agent/${VERSION}`, ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchText(url, timeout = 8000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': `vantage-agent/${VERSION}` },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function signalPct(dbm) {
  if (dbm === null || dbm === undefined || !Number.isFinite(Number(dbm))) return 0;
  return clamp(Math.round(2 * (Number(dbm) + 100)), 0, 100);
}

function weatherText(code) {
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

function channelForFreq(freq) {
  const f = Number(freq);
  if (!Number.isFinite(f)) return null;
  if (f === 2484) return 14;
  if (f >= 2412 && f <= 2484) return Math.round((f - 2407) / 5);
  if (f >= 5180 && f <= 5885) return Math.round((f - 5000) / 5);
  if (f >= 5955 && f <= 7115) return Math.round((f - 5950) / 5);
  return null;
}

function bandForFreq(freq) {
  const f = Number(freq);
  if (!Number.isFinite(f)) return null;
  if (f < 3000) return '2.4 GHz';
  if (f < 5925) return '5 GHz';
  return '6 GHz';
}

// ────────────────────────────── host ──────────────────────────────
async function collectHost() {
  let osName = `${os.type()} ${os.release()}`;
  try {
    const rel = fs.readFileSync('/etc/os-release', 'utf8');
    const m = rel.match(/^PRETTY_NAME="?(.*?)"?$/m);
    if (m) osName = m[1];
  } catch {
    /* not linux */
  }
  const addresses = [];
  for (const [iface, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) {
        addresses.push({ iface, address: a.address, prefix: a.cidr ? Number(a.cidr.split('/')[1]) : null, mac: a.mac });
      }
    }
  }
  return {
    hostname: os.hostname(),
    os: osName,
    kernel: os.release(),
    arch: os.arch(),
    uptimeSec: Math.round(os.uptime()),
    node: process.version,
    addresses,
  };
}

// ────────────────────────────── Wi-Fi ──────────────────────────────
function parseIwDev(text) {
  const ifaces = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*Interface\s+(\S+)/);
    if (m) ifaces.push(m[1]);
  }
  return ifaces;
}

function parseIwScan(text, iface) {
  const networks = [];
  let cur = null;
  let inBss = false;
  const push = () => {
    if (!cur) return;
    const freq = cur.freq ?? null;
    const signal = cur.signal ?? null;
    let security = 'Open';
    if (cur.hasRSN && cur.hasSAE && cur.hasPSK) security = 'WPA2/WPA3';
    else if (cur.hasRSN && cur.hasSAE) security = 'WPA3';
    else if (cur.hasRSN) security = 'WPA2';
    else if (cur.hasWPA) security = 'WPA';
    else if (cur.hasOWE) security = 'OWE';
    const rawSsid = cur.ssid ?? '';
    const hidden = rawSsid === '' || rawSsid.startsWith('\\x00') || rawSsid.includes('\\x00');
    const ssid = hidden ? '' : rawSsid;
    networks.push({
      ssid,
      bssid: cur.bssid,
      signal,
      signalPct: signalPct(signal),
      freq,
      band: bandForFreq(freq),
      channel: channelForFreq(freq),
      security,
      hidden,
      iface,
    });
  };

  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    const bss = line.match(/^BSS\s+([0-9a-fA-F:]{17})/);
    if (bss) {
      push();
      inBss = true;
      cur = { bssid: bss[1].toLowerCase(), freq: null, signal: null, ssid: '', hasRSN: false, hasWPA: false, hasSAE: false, hasPSK: false, hasOWE: false };
      continue;
    }
    if (!inBss || !cur) continue;
    if (/^\s*SSID:\s*/.test(line)) {
      cur.ssid = line.replace(/^\s*SSID:\s*/, '').trim();
      continue;
    }
    const freq = line.match(/^\s*freq:\s*(\d+)/);
    if (freq) { cur.freq = Number(freq[1]); continue; }
    const sig = line.match(/^\s*signal:\s*(-?\d+(?:\.\d+)?)\s*dBm/);
    if (sig) { cur.signal = Math.round(Number(sig[1])); continue; }
    if (/^\s*RSN:\s*$/.test(line)) { cur.hasRSN = true; continue; }
    if (/^\s*WPA:\s*$/.test(line)) { cur.hasWPA = true; continue; }
    if (/Authentication suites:.*\bSAE\b/.test(line)) cur.hasSAE = true;
    if (/Authentication suites:.*\bPSK\b/.test(line)) cur.hasPSK = true;
    if (/Authentication suites:.*\bOWE\b/.test(line)) cur.hasOWE = true;
  }
  push();

  // Keep the strongest BSS per SSID so a mesh / dual-band SSID doesn't flood the list.
  const bySsid = new Map();
  for (const n of networks.sort((a, b) => (b.signal ?? -999) - (a.signal ?? -999))) {
    const key = n.hidden ? `hidden:${n.bssid}` : n.ssid;
    if (!bySsid.has(key)) bySsid.set(key, { ...n, aps: 1 });
    else bySsid.get(key).aps += 1;
  }
  return [...bySsid.values()].sort((a, b) => (b.signal ?? -999) - (a.signal ?? -999)).slice(0, 40);
}

function parseIwLink(text) {
  const connected = /Connected to\s+([0-9a-fA-F:]{17})/.exec(text);
  if (!connected) return null;
  const ssid = /SSID:\s*(.+)/.exec(text)?.[1]?.trim() || '';
  const freq = Number(/freq:\s*(\d+)/.exec(text)?.[1]) || null;
  const signal = Number(/signal:\s*(-?\d+)/.exec(text)?.[1]);
  const bitrate = Number(/tx bitrate:\s*([\d.]+)/.exec(text)?.[1]) || null;
  return {
    ssid,
    bssid: connected[1].toLowerCase(),
    freq,
    band: bandForFreq(freq),
    channel: channelForFreq(freq),
    signal: Number.isFinite(signal) ? signal : null,
    signalPct: signalPct(signal),
    txBitrateMbps: bitrate,
  };
}

async function collectWifi() {
  const dev = await run('iw', ['dev'], { timeout: 4000 });
  if (!dev.ok) return { interfaces: [], current: null, networks: [], note: 'iw not available' };
  const ifaces = parseIwDev(dev.stdout).filter((i) => !/^p2p/.test(i));
  const currentByIface = {};
  let current = null;
  for (const iface of ifaces) {
    const link = await run('iw', ['dev', iface, 'link'], { timeout: 4000 });
    const parsed = link.ok ? parseIwLink(link.stdout) : null;
    currentByIface[iface] = parsed;
    if (parsed && !current) current = { ...parsed, iface };
  }
  let networks = [];
  if (opts.wifiScan && ifaces.length) {
    const iface = current?.iface || ifaces[0];
    const scan = await runSudo('iw', ['dev', iface, 'scan'], { timeout: 15000 });
    if (scan.ok) {
      networks = parseIwScan(scan.stdout, iface);
    } else if (opts.wifiScan) {
      log(`Wi-Fi scan unavailable on ${iface}: ${(scan.stderr || 'no output').trim().split('\n')[0]}`);
    }
  }
  if (current && current.ssid) {
    const hit = networks.find((n) => n.ssid === current.ssid);
    if (hit) current.security = hit.security;
  }
  return {
    interfaces: ifaces,
    current,
    networks,
    scanning: opts.wifiScan,
    collectedAt: new Date().toISOString(),
  };
}

// ────────────────────────────── Bluetooth ──────────────────────────────
async function collectBluetooth() {
  const show = await run('bluetoothctl', ['show'], { timeout: 5000 });
  if (!show.ok) return { powered: null, devices: [], note: 'bluetoothctl not available' };
  const powered = /Powered:\s*yes/i.test(show.stdout);
  const alias = /Alias:\s*(.+)/.exec(show.stdout)?.[1]?.trim() || null;
  const controller = /Controller\s+([0-9A-F:]{17})/i.exec(show.stdout)?.[1] || null;
  if (opts.btScan && powered) {
    await run('bluetoothctl', ['--timeout', String(opts.btScanSeconds), 'scan', 'on'], {
      timeout: (opts.btScanSeconds + 4) * 1000,
    });
  }
  const list = await run('bluetoothctl', ['devices'], { timeout: 5000 });
  const known = [];
  for (const line of list.stdout.split('\n')) {
    const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.*)$/i);
    if (m) known.push({ address: m[1].toLowerCase(), name: m[2].trim() });
  }
  const devices = [];
  for (const d of known.slice(0, 48)) {
    const info = await run('bluetoothctl', ['info', d.address], { timeout: 4000 });
    if (!info.ok) continue;
    const field = (name) => {
      const m = new RegExp(`^\\s*${name}:\\s*(.*)$`, 'm').exec(info.stdout);
      return m ? m[1].trim() : null;
    };
    const rssiRaw = field('RSSI');
    const rssi = rssiRaw !== null ? Number(rssiRaw.replace(/[^\d-]/g, '')) : null;
    const device = {
      address: d.address.toUpperCase(),
      name: field('Name') || field('Alias') || d.name || null,
      alias: field('Alias'),
      connected: field('Connected') === 'yes',
      paired: field('Paired') === 'yes',
      bonded: field('Bonded') === 'yes',
      trusted: field('Trusted') === 'yes',
      rssi: Number.isFinite(rssi) ? rssi : null,
      icon: field('Icon'),
      class: field('Class'),
    };
    if (!device.name && !device.paired && device.rssi === null) continue;
    devices.push(device);
  }
  devices.sort(
    (a, b) => Number(b.connected) - Number(a.connected) || Number(b.paired) - Number(a.paired) || (b.rssi ?? -999) - (a.rssi ?? -999),
  );
  return {
    powered,
    alias,
    controller,
    scanning: opts.btScan,
    devices: devices.slice(0, 40),
    collectedAt: new Date().toISOString(),
  };
}

// ────────────────────────────── LAN ──────────────────────────────
const OUI_VENDORS = {
  'dc:a6:32': 'Raspberry Pi',
  'b8:27:eb': 'Raspberry Pi',
  'e4:5f:01': 'Raspberry Pi',
  'd8:e3:5e': 'LG Electronics',
  '3c:52:82': 'HP',
  '00:11:32': 'Synology',
  '24:0a:c4': 'Espressif',
  'f0:9f:c2': 'Ubiquiti',
  '50:c7:bf': 'TP-Link',
  'a4:2b:8c': 'Netgear',
};

function ipToInt(ip) {
  return ip.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
}

function intToIp(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

function parseJsonOutput(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function collectLan() {
  const addrRes = await run('ip', ['-j', 'addr', 'show'], { timeout: 4000 });
  const routeRes = await run('ip', ['-j', 'route', 'show', 'default'], { timeout: 4000 });
  const links = parseJsonOutput(addrRes.stdout) || [];
  const routes = parseJsonOutput(routeRes.stdout) || [];
  const defaultRoute = routes.find((r) => r.dst === 'default') || routes[0] || null;
  const gateway = defaultRoute?.gateway || null;
  const ownIps = new Set();
  const subnets = [];
  for (const link of links) {
    const name = link.ifname;
    if (!name || name === 'lo' || /^(docker|br-|veth|virbr|tailscale)/.test(name)) continue;
    if (link.operstate === 'DOWN') continue;
    for (const info of link.addr_info || []) {
      if (info.family !== 'inet') continue;
      ownIps.add(info.local);
      const prefix = info.prefixlen;
      if (prefix >= 24 && prefix <= 30) {
        const base = ipToInt(info.local) & (prefix === 24 ? 0xffffff00 : 0xffffffff << (32 - prefix));
        subnets.push({ iface: name, base: base >>> 0, prefix, local: info.local, bridge: false });
      }
    }
  }

  const targets = [];
  for (const s of subnets) {
    if (/^bnep/.test(s.iface)) {
      // Don't flood a Bluetooth PAN with 254 pings; just probe the peer address.
      const size = 2 ** (32 - s.prefix);
      for (let i = 1; i < Math.min(size - 1, 4); i++) {
        const ip = intToIp((s.base + i) >>> 0);
        if (ip !== s.local) targets.push(ip);
      }
      continue;
    }
    const size = 2 ** (32 - s.prefix);
    const limit = Math.min(size - 2, 254);
    for (let i = 1; i <= limit; i++) {
      const ip = intToIp((s.base + i) >>> 0);
      if (!ownIps.has(ip)) targets.push(ip);
    }
  }

  if (opts.lanScan) {
    log(`ping sweep: ${targets.length} addresses across ${subnets.length} subnet(s)`);
    let idx = 0;
    const workers = Array.from({ length: Math.min(64, targets.length) }, async () => {
      while (idx < targets.length) {
        const ip = targets[idx++];
        await run('ping', ['-n', '-q', '-c', '1', '-W', '1', ip], { timeout: 1800 });
      }
    });
    await Promise.all(workers);
  }

  const neigh = await run('ip', ['-4', 'neigh', 'show'], { timeout: 4000 });
  const ifaceNames = new Set(subnets.map((s) => s.iface));
  const seen = new Map();
  for (const line of neigh.stdout.split('\n')) {
    const m = line.match(/^(\d+\.\d+\.\d+\.\d+)\s+dev\s+(\S+)\s+(?:lladdr\s+([0-9a-f:]{17})\s+)?(\S+)/i);
    if (!m) continue;
    const [, ip, iface, mac, state] = m;
    if (!ifaceNames.has(iface)) continue;
    if (/^(FAILED|INCOMPLETE)$/i.test(state)) continue;
    if (!mac) continue;
    const existing = seen.get(ip);
    // Prefer reachable entries if an IP appears on multiple interfaces.
    if (existing && existing.state === 'REACHABLE' && state !== 'REACHABLE') continue;
    seen.set(ip, { ip, iface, mac: mac.toLowerCase(), state: state.toUpperCase() });
  }

  const devices = [];
  for (const [ip, n] of seen) {
    let hostname = null;
    if (ownIps.has(ip)) hostname = os.hostname();
    else {
      try {
        const rev = await Promise.race([
          import('node:dns/promises').then((dns) => dns.reverse(ip)),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 700)),
        ]);
        if (Array.isArray(rev) && rev[0]) hostname = rev[0].replace(/\.$/, '');
      } catch {
        /* no PTR */
      }
    }
    const prefix = n.mac.slice(0, 8);
    const subnet = subnets.find((s) => s.iface === n.iface);
    devices.push({
      ip,
      mac: n.mac,
      hostname,
      vendor: OUI_VENDORS[prefix] || null,
      state: n.state,
      iface: n.iface,
      self: ownIps.has(ip),
      gateway: gateway === ip,
      note: subnet && /^bnep/.test(subnet.iface) ? 'Bluetooth PAN' : null,
      lastSeen: new Date().toISOString(),
    });
  }
  devices.sort((a, b) => {
    if (a.gateway !== b.gateway) return a.gateway ? -1 : 1;
    if (a.self !== b.self) return a.self ? -1 : 1;
    return ipToInt(a.ip) - ipToInt(b.ip);
  });

  return {
    gateway,
    interfaces: subnets.map((s) => ({ iface: s.iface, cidr: `${intToIp(s.base)}/${s.prefix}`, local: s.local, bridge: false })),
    scanned: opts.lanScan,
    devices: devices.slice(0, 80),
    collectedAt: new Date().toISOString(),
  };
}

// ────────────────────────────── Internet ──────────────────────────────
async function collectInternet() {
  const out = {
    online: false,
    publicIp: null,
    city: null,
    region: null,
    country: null,
    countryCode: null,
    isp: null,
    org: null,
    asn: null,
    domain: null,
    lat: null,
    lon: null,
    timezone: null,
    latencyMs: null,
    checkedAt: new Date().toISOString(),
  };
  try {
    const t0 = performance.now();
    await fetchText('https://www.gstatic.com/generate_204', 5000);
    out.latencyMs = Math.round(performance.now() - t0);
    out.online = true;
  } catch {
    /* offline or blocked */
  }
  // Public-IP geolocation with fallbacks (ipwho.is rate-limits shared IPs).
  const providers = [
    async () => {
      const info = await fetchJson('https://ipwho.is/', 6000);
      if (!info || info.success === false || !info.ip) throw new Error('ipwho.is: no data');
      return {
        ip: info.ip,
        city: info.city ?? null,
        region: info.region ?? null,
        country: info.country ?? null,
        countryCode: info.country_code ?? null,
        isp: info.connection?.isp ?? null,
        org: info.connection?.org ?? null,
        asn: info.connection?.asn ?? null,
        domain: info.connection?.domain ?? null,
        lat: info.latitude ?? null,
        lon: info.longitude ?? null,
        timezone: info.timezone?.id ?? null,
      };
    },
    async () => {
      const g = await fetchJson('https://get.geojs.io/v1/ip/geo.json', 6000);
      if (!g || !g.ip) throw new Error('geojs: no data');
      const lat = g.latitude !== undefined && g.latitude !== '' ? Number(g.latitude) : null;
      const lon = g.longitude !== undefined && g.longitude !== '' ? Number(g.longitude) : null;
      return {
        ip: g.ip,
        city: g.city ?? null,
        region: g.region ?? null,
        country: g.country ?? null,
        countryCode: g.country_code ?? null,
        isp: g.organization_name ?? null,
        org: g.organization ?? null,
        asn: g.asn ? Number(g.asn) : null,
        domain: null,
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
        timezone: g.timezone ?? null,
      };
    },
    async () => {
      const p = await fetchJson('https://ipinfo.io/json', 6000);
      if (!p || !p.ip) throw new Error('ipinfo: no data');
      const [lat, lon] = String(p.loc || '').split(',').map((v) => Number(v));
      const org = p.org || '';
      const m = org.match(/^AS(\d+)\s+(.*)$/);
      return {
        ip: p.ip,
        city: p.city ?? null,
        region: p.region ?? null,
        country: p.country ?? null,
        countryCode: p.country ?? null,
        isp: m ? m[2] : org || null,
        org: org || null,
        asn: m ? Number(m[1]) : null,
        domain: null,
        lat: Number.isFinite(lat) && p.loc ? lat : null,
        lon: Number.isFinite(lon) && p.loc ? lon : null,
        timezone: p.timezone ?? null,
      };
    },
    async () => {
      const only = await fetchJson('https://api.ipify.org?format=json', 6000);
      if (!only || !only.ip) throw new Error('ipify: no data');
      return { ip: only.ip, city: null, region: null, country: null, countryCode: null, isp: null, org: null, asn: null, domain: null, lat: null, lon: null, timezone: null };
    },
  ];
  const errors = [];
  for (const provider of providers) {
    try {
      const info = await provider();
      out.online = true;
      out.publicIp = info.ip;
      out.city = info.city;
      out.region = info.region;
      out.country = info.country;
      out.countryCode = info.countryCode;
      out.isp = info.isp;
      out.org = info.org;
      out.asn = info.asn;
      out.domain = info.domain;
      out.lat = info.lat;
      out.lon = info.lon;
      out.timezone = info.timezone;
      return out;
    } catch (e) {
      errors.push(e.message);
    }
  }
  out.note = `IP lookup failed: ${errors.join('; ')}`;
  return out;
}

// ────────────────────────────── Weather ──────────────────────────────
async function collectWeather(lat, lon, place) {
  if (lat === null || lon === null || lat === undefined || lon === undefined) return null;
  try {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      current:
        'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
      daily: 'sunrise,sunset,daylight_duration',
      timezone: 'auto',
      forecast_days: '1',
    });
    const data = await fetchJson(`https://api.open-meteo.com/v1/forecast?${params}`, 8000);
    const cur = data.current || {};
    const daily = data.daily || {};
    const offsetSec = data.utc_offset_seconds ?? 0;
    const localToIso = (s) => {
      if (!s) return null;
      const base = s.length === 16 ? `${s}:00Z` : `${s}Z`;
      const t = Date.parse(base);
      return Number.isFinite(t) ? new Date(t - offsetSec * 1000).toISOString() : null;
    };
    const code = cur.weather_code ?? 0;
    return {
      place: place || 'Approximate location',
      lat,
      lon,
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
      sunrise: localToIso(daily.sunrise?.[0]),
      sunset: localToIso(daily.sunset?.[0]),
      sunriseLocal: daily.sunrise?.[0] ?? null,
      sunsetLocal: daily.sunset?.[0] ?? null,
      dayLengthSec: daily.daylight_duration?.[0] ?? null,
    };
  } catch (e) {
    log(`weather failed: ${e.message}`);
    return null;
  }
}

// ────────────────────────────── Bitcoin ──────────────────────────────
async function collectBlockchain() {
  const [tip, fees, blocks, prices] = await Promise.allSettled([
    fetchText('https://mempool.space/api/blocks/tip/height', 7000),
    fetchJson('https://mempool.space/api/v1/fees/recommended', 7000),
    fetchJson('https://mempool.space/api/blocks', 7000),
    fetchJson('https://mempool.space/api/v1/prices', 7000),
  ]);
  if (tip.status !== 'fulfilled') return null;
  const height = Number(String(tip.value).trim());
  const f = fees.status === 'fulfilled' ? fees.value : null;
  const rawBlocks = blocks.status === 'fulfilled' && Array.isArray(blocks.value) ? blocks.value : [];
  const p = prices.status === 'fulfilled' ? prices.value : null;
  return {
    btc: {
      height,
      priceUsd: p?.USD ?? null,
      priceEur: p?.EUR ?? null,
      fees: f
        ? {
            fastestFee: f.fastestFee,
            halfHourFee: f.halfHourFee,
            hourFee: f.hourFee,
            economyFee: f.economyFee,
            minimumFee: f.minimumFee,
          }
        : null,
      blocks: rawBlocks.slice(0, 4).map((b) => ({
        height: b.height,
        timestamp: b.timestamp,
        txCount: b.tx_count,
        size: b.size,
        weight: b.weight,
        id: b.id,
      })),
      updatedAt: new Date().toISOString(),
    },
  };
}

// ────────────────────────────── assemble ──────────────────────────────
async function collect() {
  const startedAt = Date.now();
  const [host, wifi, bluetooth, lan, internet, blockchain] = await Promise.all([
    collectHost().catch((e) => ({ hostname: os.hostname(), error: e.message })),
    collectWifi().catch((e) => ({ interfaces: [], current: null, networks: [], note: e.message })),
    collectBluetooth().catch((e) => ({ powered: null, devices: [], note: e.message })),
    collectLan().catch((e) => ({ gateway: null, devices: [], note: e.message })),
    collectInternet().catch((e) => ({ online: false, note: e.message, checkedAt: new Date().toISOString() })),
    collectBlockchain().catch(() => null),
  ]);
  const weather = await collectWeather(internet.lat, internet.lon, [internet.city, internet.country].filter(Boolean).join(', '));
  const snapshot = {
    version: 1,
    collectedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    host,
    wifi,
    bluetooth,
    lan,
    internet,
    blockchain,
    weather,
    agent: {
      version: VERSION,
      host: os.hostname(),
      platform: `${os.platform()} ${os.release()}`,
      scan: { wifi: opts.wifiScan, bluetooth: opts.btScan, lan: opts.lanScan },
    },
  };
  return snapshot;
}

function summary(s) {
  const wifi = s.wifi?.current?.ssid || `${s.wifi?.networks?.length ?? 0} networks`;
  const bt = `${s.bluetooth?.devices?.filter((d) => d.connected).length ?? 0}/${s.bluetooth?.devices?.length ?? 0} bt`;
  const lan = `${s.lan?.devices?.length ?? 0} lan hosts`;
  const net = s.internet?.publicIp || (s.internet?.online ? 'online' : 'offline');
  const btc = s.blockchain?.btc?.height ? `btc #${s.blockchain.btc.height}` : 'btc —';
  return `${wifi} · ${bt} · ${lan} · ${net} · ${btc}`;
}

// ────────────────────────────── GitHub commit ──────────────────────────────
async function resolveToken() {
  if (opts.token) return opts.token;
  const gh = await run('gh', ['auth', 'token'], { timeout: 5000 });
  if (gh.ok && gh.stdout.trim()) return gh.stdout.trim();
  return '';
}

async function commitSnapshot(snapshot, json) {
  const token = await resolveToken();
  if (!token) throw new Error('No GitHub token: set GITHUB_TOKEN or run `gh auth login`');
  const [owner, name] = opts.repo.split('/');
  if (!owner || !name) throw new Error(`Invalid --repo ${opts.repo} (want owner/name)`);
  const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${opts.path.split('/').map(encodeURIComponent).join('/')}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': `vantage-agent/${VERSION}`,
  };
  const getSha = async () => {
    const r = await fetch(`${api}?ref=${encodeURIComponent(opts.branch)}`, { headers });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub read failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
    const d = await r.json();
    return d.sha || null;
  };
  const body = {
    message: `vantage-agent: world snapshot ${snapshot.collectedAt.slice(0, 19).replace('T', ' ')}Z`,
    content: Buffer.from(json, 'utf8').toString('base64'),
    branch: opts.branch,
  };
  const sha = await getSha();
  if (sha) body.sha = sha;
  let res = await fetch(api, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) {
    const fresh = await getSha();
    if (fresh) body.sha = fresh;
    else delete body.sha;
    res = await fetch(api, { method: 'PUT', headers, body: JSON.stringify(body) });
  }
  if (!res.ok) throw new Error(`GitHub write failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return { commit: data.commit?.sha, content: data.content?.sha };
}

// ────────────────────────────── main ──────────────────────────────
async function once() {
  const snapshot = await collect();
  const json = JSON.stringify(snapshot, null, 2) + '\n';
  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, json);
    log(`wrote ${opts.out} (${json.length} bytes)`);
  }
  if (opts.commit) {
    try {
      const res = await commitSnapshot(snapshot, json);
      log(`committed ${opts.repo}@${opts.branch}:${opts.path} — ${res.commit?.slice(0, 7)} (${summary(snapshot)})`);
    } catch (e) {
      log(`commit failed: ${e.message}`);
      process.exitCode = 1;
    }
  }
  if (!opts.commit && !opts.out) {
    process.stdout.write(json);
  }
  if (opts.commit || opts.out) log(summary(snapshot));
  return snapshot;
}

if (opts.interval > 0) {
  let stopping = false;
  let timer = null;
  const stop = () => {
    stopping = true;
    if (timer) clearTimeout(timer);
    log('stopping');
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const loop = async () => {
    if (stopping) return;
    try {
      await once();
    } catch (e) {
      log(`collect failed: ${e.message}`);
    }
    if (!stopping) {
      timer = setTimeout(loop, opts.interval * 1000);
    }
  };
  loop();
} else {
  once().then(() => {
    // Let stdout flush before exiting.
    setTimeout(() => process.exit(process.exitCode || 0), 10);
  }).catch((e) => {
    console.error('[vantage-agent] fatal:', e);
    process.exit(1);
  });
}
