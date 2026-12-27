// Global state for the single right-click context menu rendered by <ContextMenu />.

export const ctxMenu = $state({
  open: false,
  x: 0,
  y: 0,
  title: '',
  subtitle: '',
  icon: '',
  items: [],
});

export function openContextMenu(event, spec = {}) {
  ctxMenu.x = Number(event?.clientX) || 0;
  ctxMenu.y = Number(event?.clientY) || 0;
  ctxMenu.title = spec.title || '';
  ctxMenu.subtitle = spec.subtitle || '';
  ctxMenu.icon = spec.icon || '';
  ctxMenu.items = Array.isArray(spec.items) ? spec.items.filter(Boolean) : [];
  ctxMenu.open = true;
}

export function closeContextMenu() {
  if (ctxMenu.open) ctxMenu.open = false;
}
