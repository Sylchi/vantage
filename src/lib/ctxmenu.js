// Shared helpers for right-click menus: the `ctxmenu` Svelte action, clipboard
// copy/paste, and text-field editing items used by the generic fallback menu.
import { openContextMenu } from './context.svelte.js';
import { copyText } from './util.js';

/**
 * Svelte action:
 *   <button use:ctxmenu={() => ({ title, items })}>…</button>
 * The spec may be a plain object or a function called at right-click time.
 * Returning a falsy value lets the event fall through to the global menu.
 */
export function ctxmenu(node, spec) {
  let current = spec;

  function onContextMenu(event) {
    const resolved = typeof current === 'function' ? current(event) : current;
    if (!resolved) return;
    event.preventDefault();
    event.stopPropagation();
    openContextMenu(event, resolved);
  }

  node.addEventListener('contextmenu', onContextMenu);
  return {
    update(next) {
      current = next;
    },
    destroy() {
      node.removeEventListener('contextmenu', onContextMenu);
    },
  };
}

export function isTextTarget(target) {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLTextAreaElement) return !target.disabled;
  if (target instanceof HTMLInputElement) {
    const type = (target.type || 'text').toLowerCase();
    if (['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color'].includes(type)) return false;
    return !target.disabled;
  }
  return target.isContentEditable;
}

function isReadOnly(target) {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return !!target.readOnly;
  return false;
}

export function selectedText(target) {
  if (!isTextTarget(target)) return '';
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? 0;
    return start === end ? '' : target.value.slice(start, end);
  }
  return String(window.getSelection?.() || '');
}

function notifyInput(target) {
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

function deleteSelection(target) {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    if (start === end) return false;
    target.setRangeText('', start, end, 'end');
    notifyInput(target);
    return true;
  }
  const sel = window.getSelection?.();
  if (sel && sel.rangeCount) {
    sel.deleteFromDocument();
    notifyInput(target);
    return true;
  }
  return false;
}

function insertText(target, text) {
  target.focus?.();
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    target.setRangeText(text, start, end, 'end');
    notifyInput(target);
    return true;
  }
  try {
    return document.execCommand('insertText', false, text);
  } catch {
    return false;
  }
}

export async function copyFromTarget(target, cut = false) {
  const text = selectedText(target);
  if (!text) return false;
  const ok = await copyText(text);
  if (ok && cut) deleteSelection(target);
  return ok;
}

export async function pasteIntoTarget(target) {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) return false;
    return insertText(target, text);
  } catch {
    return false;
  }
}

/** Cut / Copy / Paste / Select all menu items for an input or textarea. */
export function editingItems(target, { toast } = {}) {
  if (!isTextTarget(target)) return [];
  const sel = selectedText(target);
  const readOnly = isReadOnly(target);
  return [
    {
      label: 'Cut',
      icon: 'x',
      disabled: !sel || readOnly,
      action: async () => {
        const ok = await copyFromTarget(target, true);
        if (!ok) toast?.('Nothing to cut', 'warn', 1800);
      },
    },
    {
      label: 'Copy',
      icon: 'copy',
      disabled: !sel,
      action: async () => {
        const ok = await copyFromTarget(target, false);
        if (ok) toast?.('Copied selection', 'success', 1600);
        else toast?.('Nothing selected to copy', 'warn', 1800);
      },
    },
    {
      label: 'Paste',
      icon: 'fileText',
      disabled: readOnly,
      action: async () => {
        const ok = await pasteIntoTarget(target);
        if (!ok) toast?.('Clipboard is empty or access was blocked', 'warn', 2200);
      },
    },
    {
      label: 'Select all',
      icon: 'check',
      action: () => {
        target.focus?.();
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.select();
        else {
          const range = document.createRange();
          range.selectNodeContents(target);
          const sel = window.getSelection?.();
          sel?.removeAllRanges();
          sel?.addRange(range);
        }
      },
    },
  ];
}
