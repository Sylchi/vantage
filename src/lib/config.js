// Where the deployed Vantage lives. Edit these two constants if you fork it.
export const APP_REPO = 'Sylchi/vantage';

// The workspace repo holds `.vantage/graph.json`, `.vantage/mounts.json` and
// `world/snapshot.json` and is mounted at `/home`. It can be switched from the
// Connect dialog (stored in the vantage_workspace cookie).
export const WORKSPACE = {
  name: 'home',
  repo: 'Sylchi/vantage-home',
  branch: 'main',
};

// Extra repos mounted by default next to the workspace.
export const DEFAULT_MOUNTS = [
  { name: 'home', repo: WORKSPACE.repo, branch: WORKSPACE.branch },
  { name: 'vantage', repo: APP_REPO, branch: 'main' },
];

export const GRAPH_PATH = '.vantage/graph.json';
export const MOUNTS_PATH = '.vantage/mounts.json';
export const SNAPSHOT_PATH = 'world/snapshot.json';
export const COOKIE_TOKEN = 'vantage_token';
export const COOKIE_WORKSPACE = 'vantage_workspace';
export const COOKIE_BRANCH = 'vantage_branch';
export const SITE_URL = 'https://sylchi.github.io/vantage/';
