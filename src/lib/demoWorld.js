// Synthetic "sample lab" snapshot used only in demo mode (no repo connected).
// Everything here is fake; real snapshots come from agent/collect.mjs.

export const DEMO_FILES = {
  'home/README.md': `# Vantage workspace (demo)

This sample workspace lives in your browser's localStorage. Connect a GitHub
repository (or open the public workspace) and the same paths are backed by
real git repos — every save becomes a commit.

Mounts:
- \`/home\`  — workspace: graph, notes, world snapshot
- \`/vantage\` — optional extra repo

The node graph lives in \`home/.vantage/graph.json\`.
`,
  'home/notes.md': `# Notes

- The graph is the desktop.
- Every node is a small process with an input, an output and a heartbeat.
- Wi-Fi, Bluetooth, LAN, the internet and Bitcoin all land in the same canvas.
- Connect a button to a file to turn a click into a commit.

Everything in this demo lives in localStorage. Connect a repo to make it real.
`,
  'home/scratchpad.txt': `Vantage scratchpad\n------------------\nNodes: sources -> transforms -> sinks.\nEdges: data flows left to right.\n`,
  'home/flows/README.md': `# Flows

Flows are stored with the graph in \`.vantage/graph.json\`.

Modes:
- flow  — runs when an upstream node emits a value
- auto  — runs on its own timer (seconds)
- manual — runs only when you press Run

The default graph has live flows:
1. Wi-Fi -> Wi-Fi digest -> Wi-Fi log
2. LAN -> LAN digest
3. Pulse -> Read notes -> Note stats -> Notes log
`,
  'home/notes/.keep': '',
  'vantage/README.md': `# Vantage

The browser OS that mounts GitHub repos as filesystems and runs your world as a node graph.
`,
};

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const blockTime = (minsAgo) => Math.floor((Date.now() - minsAgo * 60_000) / 1000);

function demoBlocks() {
  return [
    { height: 981756, timestamp: blockTime(2), txCount: 3412, size: 1394148, id: '0000000000000000000080474a8188aae6d039b2916ac49230f5081909eeb891' },
    { height: 981755, timestamp: blockTime(12), txCount: 2980, size: 1240102, id: '00000000000000000000b1c0d4a2f2e2b4f0a6e1b7c3d9e5f1a2b3c4d5e6f7' },
    { height: 981754, timestamp: blockTime(21), txCount: 3721, size: 1450220, id: '00000000000000000000e7a1b2c3d4e5f60718293a4b5c6d7e8f9012345678' },
    { height: 981753, timestamp: blockTime(34), txCount: 2560, size: 1180800, id: '00000000000000000000c9d8e7f6a5b4c3d2e1f00112233445566778899aabbcc' },
  ];
}

export function demoSnapshot() {
  const collected = ago(47_000);
  const now = new Date();
  const at = (h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
  const sunrise = at(6, 25);
  const sunset = at(17, 48);
  const localIso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;
  return {
    version: 1,
    demo: true,
    collectedAt: collected,
    host: {
      hostname: 'vantage-demo',
      os: 'Arch Linux',
      kernel: '6.18.66-1-lts',
      arch: 'x86_64',
      uptimeSec: 148920,
      node: 'v24.0.0',
      addresses: [
        { iface: 'wlan0', address: '192.168.1.42', prefix: 24 },
        { iface: 'bnep0', address: '10.55.0.2', prefix: 24 },
      ],
    },
    weather: {
      place: 'Chon Buri, Thailand',
      lat: 13.3611,
      lon: 100.9847,
      tempC: 31.4,
      feelsLikeC: 37.2,
      lowC: 26.1,
      highC: 32.8,
      condition: 'Partly cloudy',
      code: 2,
      humidity: 71,
      windKph: 14.5,
      windDir: 205,
      precipitationMm: 0.4,
      isDay: now >= sunrise && now < sunset,
      sunrise: sunrise.toISOString(),
      sunset: sunset.toISOString(),
      sunriseLocal: localIso(sunrise),
      sunsetLocal: localIso(sunset),
      dayLengthSec: Math.round((sunset - sunrise) / 1000),
      updatedAt: collected,
      demo: true,
    },
    wifi: {
      current: {
        ssid: 'Saffron-5G',
        bssid: 'A4:2B:8C:11:4F:20',
        signal: -47,
        signalPct: 100,
        freq: 5180,
        band: '5 GHz',
        channel: 36,
        security: 'WPA2/WPA3',
      },
      networks: [
        { ssid: 'Saffron-5G', bssid: 'A4:2B:8C:11:4F:20', signal: -47, signalPct: 100, freq: 5180, band: '5 GHz', channel: 36, security: 'WPA2/WPA3', hidden: false },
        { ssid: 'Saffron-2.4G', bssid: 'A4:2B:8C:11:4F:21', signal: -58, signalPct: 84, freq: 2412, band: '2.4 GHz', channel: 1, security: 'WPA2', hidden: false },
        { ssid: 'AIS-4G-Home', bssid: 'F0:9F:C2:33:7A:10', signal: -71, signalPct: 58, freq: 2437, band: '2.4 GHz', channel: 6, security: 'WPA2', hidden: false },
        { ssid: 'CafeNimman-Guest', bssid: '6C:5A:B0:91:2D:44', signal: -79, signalPct: 42, freq: 5180, band: '5 GHz', channel: 36, security: 'Open', hidden: false },
        { ssid: 'TP-Link_4F2A', bssid: '50:C7:BF:4F:2A:08', signal: -83, signalPct: 34, freq: 2462, band: '2.4 GHz', channel: 11, security: 'WPA2', hidden: false },
        { ssid: 'AndroidAP_7712', bssid: '22:9A:BC:11:77:12', signal: -88, signalPct: 24, freq: 2412, band: '2.4 GHz', channel: 1, security: 'WPA2', hidden: false },
      ],
    },
    bluetooth: {
      powered: true,
      devices: [
        { name: 'pi', address: 'DC:A6:32:35:61:A7', connected: true, paired: true, trusted: true, bonded: true, rssi: -52, icon: 'computer' },
        { name: 'esp32c3-miner', address: '10:20:BA:AB:6C:3A', connected: false, paired: true, trusted: true, bonded: true, rssi: -61, icon: 'computer' },
        { name: 'Pixel Buds Pro', address: '54:2B:8D:13:AA:07', connected: false, paired: false, trusted: false, bonded: false, rssi: -70, icon: 'audio-card' },
        { name: 'Mi Band 8', address: 'C8:0F:10:6E:22:91', connected: false, paired: false, trusted: false, bonded: false, rssi: -78, icon: 'phone' },
        { name: 'LG OLED TV', address: 'D8:E3:5E:06:79:3B', connected: false, paired: false, trusted: false, bonded: false, rssi: -86, icon: 'video-display' },
      ],
    },
    lan: {
      gateway: '192.168.1.1',
      devices: [
        { ip: '192.168.1.1', hostname: 'gateway', mac: '24:0A:C4:9D:10:01', vendor: 'Espressif', state: 'REACHABLE', iface: 'wlan0', gateway: true, self: false, lastSeen: collected },
        { ip: '192.168.1.42', hostname: 'vantage-demo', mac: '68:34:21:ED:A9:0E', vendor: null, state: 'REACHABLE', iface: 'wlan0', gateway: false, self: true, lastSeen: collected },
        { ip: '10.55.0.1', hostname: 'pi', mac: 'DC:A6:32:35:61:A7', vendor: 'Raspberry Pi', state: 'REACHABLE', iface: 'bnep0', gateway: false, self: false, note: 'Bluetooth PAN', lastSeen: collected },
        { ip: '192.168.1.10', hostname: 'nas', mac: '00:11:32:8A:2C:90', vendor: 'Synology', state: 'REACHABLE', iface: 'wlan0', gateway: false, self: false, lastSeen: collected },
        { ip: '192.168.1.23', hostname: 'livingroom-tv', mac: 'D8:E3:5E:06:79:3B', vendor: 'LG Electronics', state: 'STALE', iface: 'wlan0', gateway: false, self: false, lastSeen: ago(240_000) },
        { ip: '192.168.1.57', hostname: 'printer', mac: '3C:52:82:1B:8F:04', vendor: 'HP', state: 'STALE', iface: 'wlan0', gateway: false, self: false, lastSeen: ago(600_000) },
        { ip: '192.168.1.88', hostname: 'ken-phone', mac: 'BC:7E:8B:2A:44:91', vendor: 'Xiaomi', state: 'REACHABLE', iface: 'wlan0', gateway: false, self: false, lastSeen: collected },
        { ip: '192.168.1.112', hostname: null, mac: 'DC:A6:32:11:AB:CD', vendor: 'Raspberry Pi', state: 'STALE', iface: 'wlan0', gateway: false, self: false, lastSeen: ago(900_000) },
      ],
    },
    internet: {
      online: true,
      publicIp: '203.0.113.42',
      city: 'Chon Buri',
      region: 'Chon Buri',
      country: 'Thailand',
      countryCode: 'TH',
      isp: 'Example Fiber',
      org: 'Example Fiber Co.',
      asn: 64500,
      lat: 13.3611,
      lon: 100.9847,
      timezone: 'Asia/Bangkok',
      latencyMs: 23,
      checkedAt: collected,
    },
    blockchain: {
      btc: {
        height: 981756,
        priceUsd: 49260,
        fees: { fastestFee: 2, halfHourFee: 1, hourFee: 1, economyFee: 1, minimumFee: 1 },
        blocks: demoBlocks(),
        updatedAt: collected,
      },
    },
    agent: {
      version: 'demo',
      note: 'Synthetic sample data for the public demo',
    },
  };
}
