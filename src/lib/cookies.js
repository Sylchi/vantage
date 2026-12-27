// Tiny cookie helpers. Vantage is a static site, so the GitHub token lives in a
// cookie that only this origin can read (SameSite=Lax, Secure on HTTPS).
// There is no third-party script on the page; see README for the security notes.

export function getCookie(name) {
  if (typeof document === 'undefined') return '';
  const prefix = encodeURIComponent(name) + '=';
  for (const part of document.cookie.split('; ')) {
    if (part.startsWith(prefix)) {
      try {
        return decodeURIComponent(part.slice(prefix.length));
      } catch {
        return part.slice(prefix.length);
      }
    }
  }
  return '';
}

export function setCookie(name, value, days = 30) {
  if (typeof document === 'undefined') return;
  const maxAge = Math.round(days * 86400);
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

export function deleteCookie(name) {
  if (typeof document === 'undefined') return;
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${encodeURIComponent(name)}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

export function allCookies() {
  if (typeof document === 'undefined') return {};
  const out = {};
  for (const part of document.cookie.split('; ')) {
    if (!part) continue;
    const idx = part.indexOf('=');
    const k = idx === -1 ? part : part.slice(0, idx);
    const v = idx === -1 ? '' : part.slice(idx + 1);
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}
