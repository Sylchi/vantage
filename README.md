# Vantage

**A browser OS woven from nodes.** GitHub repositories become mounted filesystems, a Svelte Flow canvas becomes the process table, and Wi-Fi, Bluetooth, LAN, the internet and Bitcoin flow through the same graph you edit.

Live site: **https://sylchi.github.io/vantage/**

- **Static** — a Vite + Svelte 5 bundle, hosted free on GitHub Pages. No server, no database, no build step for users.
- **Multi-repo filesystem** — every mount is a GitHub repo (`owner/name@branch`) joined under one virtual root. `/home` is your workspace repo; add as many extra mounts as you like (`/vantage`, `/notes`, `/design`, …).
- **Graph runtime** — 17 node kinds wired left-to-right. Sources (clock, weather, Wi-Fi, Bluetooth, internet, DNS, blockchain, GitHub repo, …) emit values; transforms reshape them; consoles log them; file nodes read and write through the GitHub Contents API. Every save is a commit.
- **World view** — a live dashboard of the snapshot the collector agent puts in your workspace: weather and a sun arc, Wi-Fi scan with signal bars, Bluetooth devices, LAN neighbours, public IP/latency, Bitcoin height/fees/blocks, host info.
- **Editor** — browse every mount as a tree, edit files (with unsaved drafts), create files, and save with `⌘S` / `Ctrl S`. Saving commits to the repo of the mount the file lives in.
- **Assistant overlay** — a draggable, resizable chat panel (collapses to a floating chat-head bubble with an unread badge) backed by your own local [OpenCode](https://opencode.ai) server. It can read the workspace and run tools through OpenCode; the connection settings live in the panel's **Settings**.
- **Context menu everywhere** — right-click files, folders, mount chips, editor text, graph nodes, palette items, sidebar tiles, World cards, the canvas, top bar, status bar — or just empty background. Each menu has an action to jump to that thing in the right editor (open the file in **Files**, inspect the node in **Graph**, focus the card in **World**) and to ask the assistant about it.
- **Demo disk** — without a token everything runs against an in-browser sample world stored in `localStorage`, so you can explore the whole app before connecting anything.
- **No third-party scripts, no analytics.** The only network calls are to the APIs listed below.

## Quick start

No setup needed to look around: open the site, press **Run flow**, and flip between **Graph**, **World** and **Files**. The demo disk has a sample workspace, synthetic surroundings and a starter graph.

To make it real, connect a GitHub token (see below). Vantage then loads your workspace repo at `/home`, mounts `Sylchi/vantage` at `/vantage` by default, and starts autosaving the graph to `.vantage/graph.json`.

### Connect a workspace in 60 seconds

1. **Create a workspace repo** — e.g. `your-name/vantage-home` (public or private) with at least one commit, so its default branch exists.
2. **Create a fine-grained PAT** at <https://github.com/settings/personal-access-tokens/new>.
   - *Repository access* → **Only select repositories** → your workspace repo + any repos you plan to mount.
   - *Repository permissions* → **Contents: Read and write** (Metadata: Read-only comes automatically).
3. **Paste the token** into **Connect** (top right). Vantage validates it against `/user`, checks it can read the workspace repo, then boots the graph, mounts and world snapshot.
4. **Switch workspace** — sign out and connect with a different `owner/repo` and branch in the same dialog. The choice is remembered in a cookie.

The workspace repo is just a repo:

```
.vantage/graph.json      node graph (positions, config, edges)
.vantage/mounts.json     extra mounts to attach on boot
world/snapshot.json      world snapshot written by agent/collect.mjs
anything/else.md         your files — edit them in the Files view
```

Mounts can also be managed from **Mounts** (sidebar footer or Files toolbar): rename a mount, point it at another repo/branch, add or remove mounts. Saving writes `.vantage/mounts.json` to the workspace repo. Repos mounted from GitHub are read through the Contents API with your token when present, or anonymously for public repos.

## What is in the box

| Area | What it does |
| --- | --- |
| **Graph** | Svelte Flow canvas (`@xyflow/svelte` 2.1) with custom `LoomNode` cards. Drag from a right-hand port to a left-hand port to wire a flow; drag nodes to arrange; drag palette items onto the canvas; `Backspace`/`Delete` removes a selection. Each node card shows its latest output preview, mode, run state and last-run time. |
| **Inspector / Pulse** | Click a node to rename it, switch **Auto / Flow / Manual**, set an auto interval, edit settings, read the formatted output, copy it, and see recent log lines. With nothing selected it becomes **Pulse**: graph health counts, a node list, recent commits, and a re-fire button. |
| **World** | Weather + sun arc, internet, Bitcoin, Wi-Fi scan, Bluetooth devices, LAN table and collector host for the current snapshot. **Refresh snapshot** re-reads `world/snapshot.json`, then re-runs the Wi-Fi, Bluetooth and LAN nodes so the graph and dashboard agree. |
| **Files** | Tree of all mounts, editor with draft tracking, **New file**, delete (two clicks), `⌘S` / `Ctrl S` to save & commit. Read-only mode still lets you browse; editing needs a token. |
| **Run flow** | Re-fires every automatic source once and lets the graph settle along its wires. |
| **Command palette** | `⌘K` / `Ctrl K` for navigation, Run flow, fit graph, refresh world, add any node, manage mounts, account. |
| **Assistant overlay** | Drag the header to move the panel, drag any edge/corner to resize (clamped to the viewport), or collapse it to a floating chat-head bubble. The bubble is draggable too; while collapsed, finished replies increment an unread badge. Header buttons: new chat, settings, collapse. Supports Markdown replies, streaming text, collapsible reasoning and tool calls, stop, and a scroll-to-latest button. Below 680 px it docks as a bottom sheet. |
| **Context menu** | Right-click anything. Text fields get Cut/Copy/Paste/Select all; files, folders, mounts, editor, nodes, World cards, tiles and palette items each get their own jump + assistant + copy actions; generic areas get view jumps, chat, palette, refresh, save, mounts and account. Keyboard: arrows, Home/End, Enter, Esc. |
| **Status bar** | Mode (demo / connected / read-only), repo+branch, autosave state, world snapshot age, node/wire counts, running/failed/healthy counts. |

### Node reference

| Group | Node | Mode | What it does |
| --- | --- | --- | --- |
| **Core** | Clock | auto, 1 s | Local time, ticking every second. |
| | Pulse | manual | Button you press to fire downstream nodes. Writes nothing unless you wire it to a writer. |
| | Transform | flow | Runs a JS expression (`(input) => …` or a statement body) on the incoming value. |
| | Console | flow | Logs whatever arrives; keeps the last values as its output. |
| **World** | Weather & sky | auto, 300 s | Public-IP location (or browser geolocation) + Open-Meteo current weather and sunrise/sunset. |
| | This device | auto, 60 s | Battery, screen, browser language/platform, online state, optional DeviceMotion. |
| | Wi-Fi | auto, 30 s | Reads your snapshot's Wi-Fi scan (from `world/snapshot.json`). |
| | Bluetooth | auto, 30 s | Reads your snapshot's Bluetooth devices. |
| | Web Bluetooth | manual | Direct browser BLE chooser — connect to a nearby device without the collector. Chromium only. |
| **Network** | LAN | auto, 30 s | Reads LAN neighbours from the snapshot. |
| | Internet | auto, 45 s | Latency probe (gstatic 204) + public IP/location/ISP via ipwho.is → geojs → ipinfo → ipify. |
| | DNS | auto, 120 s | Resolves a hostname over Cloudflare DoH (default `example.com`, A record). |
| **Chain** | Bitcoin | auto, 60 s | Height, price, recommended fees and latest blocks from mempool.space. |
| **Repo** | Read file | flow | Reads a file from any mount (`home/notes.md`, `vantage/README.md`) with the workspace token or anonymously. |
| | Write file | manual, 30 s | Writes text (or an incoming value) to a file in a mount — commits through the Contents API. |
| | Repo list | manual, 30 s | Lists files in a folder of a mount. |
| | GitHub repo | auto, 120 s | Repo metadata (stars, forks, issues, pushed_at, default branch). |

`Write file` never runs unless you trigger it (or feed it from Pulse) — automatic nodes are read-only. Flow cycles are guarded by depth limits.

## Assistant overlay (OpenCode)

The chat panel talks directly from your browser to an [OpenCode](https://opencode.ai) server running on your own machine. Nothing goes through a Vantage backend — there isn't one.

1. **Start a server with CORS for this site and a known password:**

   ```bash
   OPENCODE_SERVER_PASSWORD=pick-a-password \
     opencode serve --port 4096 --cors https://sylchi.github.io
   ```

   If you run the site from a local dev server too, add `--cors http://localhost:5173` (or `http://127.0.0.1:4173` for preview). Using `--cors "*"` also works but is broader than needed. Without `OPENCODE_SERVER_PASSWORD`, `opencode serve` generates a password and prints it on startup; copy it from there. Use Basic auth with username `opencode` and that password (the panel does this for you).

2. **Open the chat bubble** (bottom-right) and click **Settings** (sliders icon). Fill in:
   - **Server URL** — default `http://127.0.0.1:4096`
   - **Password** — the server password from step 1
   - **Workspace directory** — default `/home/ken/vantage`; the directory OpenCode sessions run in
   - **Agent** — server default or any primary agent reported by `/api/agent`
   - **Model** — server default or any model reported by `/api/model`

   Hit **Save & connect**. Changing the URL, password, directory, agent or model starts a fresh session.

3. **Local Network Access prompt.** Chrome/Chromium treats a request from an HTTPS page (`https://sylchi.github.io`) to `127.0.0.1` as a private/local network request. The first time, the browser asks for permission — allow it. If you dismissed the prompt, the panel reports the connection error; click **Retry** (a click counts as a user gesture) or reload and allow. In headless/Playwright Chromium you can pre-grant it with `context.grantPermissions(['local-network-access'], { origin: 'https://sylchi.github.io' })`.

4. **Use it.** Type in the composer; **Enter** sends, **Shift+Enter** adds a newline. The panel polls the session for replies and renders Markdown, code blocks with a copy button, collapsible reasoning and tool-call cards (input/output/error). While the assistant is busy a **Stop** button interrupts it. **New chat** (`+`) starts a fresh session.

Settings, panel geometry, bubble position, open/collapsed state and the current session id are saved in `localStorage` (`vantage.chat.v2`). The server password is stored there in plain text — it is your local machine's server password, so use one you don't reuse elsewhere.

**Troubleshooting**
- *Password rejected* — check the server password; the port must match.
- *Couldn't reach OpenCode* — is `opencode serve` still running? Does its `--cors` allow this exact origin (scheme + host + port)? Does the directory passed to sessions exist?
- *Chrome blocks the request* — allow Local Network Access for the site, or run a tiny local CORS proxy with `Access-Control-Allow-Private-Network: true` and point **Server URL** at the proxy.
- Context menus that mention the assistant show **Ask assistant about this**, which opens the panel, pre-fills the composer with context (file path, selected text, node, card, tile) and focuses it.

## World collector (`agent/collect.mjs`)

The browser alone cannot see nearby Wi-Fi networks or Bluetooth devices, so a dependency-free Node 18+ script collects them from a real machine and commits the snapshot to your workspace repo. Vantage reads `world/snapshot.json` from there.

```bash
# try it: prints the snapshot JSON to stdout
node agent/collect.mjs

# write locally and/or commit to the workspace repo (uses GITHUB_TOKEN / GH_TOKEN / `gh auth token`)
node agent/collect.mjs --out snap.json --commit --repo your-name/vantage-home

# keep refreshing every 15 minutes
node agent/collect.mjs --commit --interval 900
```

Every `--commit` adds a commit to the workspace repo (each snapshot is roughly 12 KB), so pick an interval that suits you — 5–15 minutes is typical. When a token is not in `GITHUB_TOKEN`/`GH_TOKEN`, the script falls back to `gh auth token`.

What it reads: `iw dev` + `iw dev <if> link` + `sudo iw dev <if> scan` (Wi-Fi; `sudo -n` is tried automatically because scanning usually needs privileges), `bluetoothctl show/devices/info` plus a timed discovery scan, `ip addr`/`ip route`/`ip neigh` with a bounded ping sweep for LAN neighbours, `gstatic.com/generate_204` for latency, public-IP geolocation with fallbacks, Open-Meteo for weather, and mempool.space for Bitcoin.

Useful flags: `--repo`, `--branch`, `--path` (default `world/snapshot.json`), `--out`, `--interval`, `--token`, `--no-wifi-scan`, `--no-bt-scan`, `--no-lan-scan`, `--bt-seconds`, `--quiet`, `--help`.

Example systemd **user** units (collector every 15 minutes; the service reuses your `gh` login, or add `Environment=GITHUB_TOKEN=github_pat_xxx`):

```ini
# ~/.config/systemd/user/vantage-agent.service
[Unit]
Description=Vantage world collector
After=network-online.target bluetooth.service

[Service]
Type=oneshot
WorkingDirectory=/home/you/vantage
ExecStart=/usr/bin/node /home/you/vantage/agent/collect.mjs --commit --repo your-name/vantage-home --quiet
TimeoutStartSec=120
```

```ini
# ~/.config/systemd/user/vantage-agent.timer
[Unit]
Description=Refresh the Vantage world snapshot

[Timer]
OnBootSec=2min
OnUnitActiveSec=15min
Unit=vantage-agent.service

[Install]
WantedBy=timers.target
```

Then `systemctl --user daemon-reload && systemctl --user enable --now vantage-agent.timer`.

## Run it locally

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # dist/
npm run preview    # http://127.0.0.1:4173
```

Deployment is automatic: every push to `main` runs `.github/workflows/deploy.yml` (build → upload-pages-artifact → deploy-pages). In the repo settings, **Pages → Source** must be **GitHub Actions**. `vite.config.js` uses `base: './'`, so the build also works from any subpath or plain static server.

## Security, privacy and other fine print

- **Token storage.** The token lives in a cookie (`vantage_token`, `Secure`, `SameSite=Lax`, 365 days) so a reload keeps you connected. JavaScript on this origin can read it, and anything injected into the page could exfiltrate it. Use a **fine-grained token limited to the repos you mount** and revoke it when done. There is no OAuth app and no backend: the token is only ever sent to `api.github.com` (and never to the data APIs).
- **Nothing else is sent anywhere by Vantage.** Requests go to `api.github.com` (Contents API), Open-Meteo, mempool.space, Cloudflare DoH, gstatic, and the public-IP providers (ipwho.is, geojs.io, ipinfo.io, ipify.org). Optional browser geolocation is requested only when you turn on *Use precise location* on the Weather node. If you connect the assistant overlay, the prompts you send (and whatever context you attach to them) go to the OpenCode server URL you configured, which may in turn send them to the model provider configured in OpenCode.
- **Public workspace caution.** `world/snapshot.json` contains real SSIDs/BSSIDs, Bluetooth device addresses, LAN neighbour MAC/IPs and public IP. Keep your workspace repo **private** if that matters to you; a public workspace exposes all of it. The demo disk data is synthetic.
- **Demo mode** stores files, graph and mounts in `localStorage` only; clearing site data resets it.
- **Read-only mode.** If the workspace is public and no token is connected, the graph, world and files still load; mounts apply for the session only and saving asks you to connect.
- **Rate limits.** Anonymous GitHub API calls are limited to 60/hour per IP; the app caches reads for the session and falls back gracefully. Public-IP providers can rate-limit shared IPs — the internet and weather nodes try several in turn.

## Project layout

```
index.html
vite.config.js
src/
  main.js                 mounts App
  App.svelte              shell, SvelteFlow canvas, keys, palette drag/drop
  app.css                 full theme
  lib/
    app.svelte.js         reactive app state & actions (connect, save, mounts, toasts)
    engine.js             scheduler, runNode, propagation, triggers
    nodeDefs.js           17 node definitions (fields, run, preview, detail)
    defaultGraph.js       starter graph
    fs.js                 GitHubFS / DemoFS / VirtualFS (multi-mount)
    opencode.js           OpenCode HTTP client, auth, message mapping, turn completion
    chat.svelte.js        assistant overlay state: settings, session, polling, unread
    markdown.js           safe escape-first Markdown renderer (code blocks, tables, …)
    context.svelte.js     shared context-menu state (open/close)
    ctxmenu.js            `use:ctxmenu` action + clipboard/text-editing helpers
    github.js, cookies.js, config.js, util.js, solar.js, bridge.js
    demoWorld.js          synthetic starter files + sample snapshot
    components/           TopBar, Sidebar, LoomNode, FlowBridge, Inspector, WorldView,
                          SunArc, FilesView, ConnectModal, MountsModal,
                          CommandPalette, ChatOverlay, ContextMenu, StatusBar,
                          Toasts, Icon
agent/
  collect.mjs             world collector (zero dependencies)
.github/workflows/deploy.yml
```

Built with Svelte 5, Vite 8 and `@xyflow/svelte` 2.1.0. MIT licensed.
