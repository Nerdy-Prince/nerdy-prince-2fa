// Nerdy Prince 2FA — shared UI client.
// Wraps the long-lived port to the service worker with a promise request/response
// helper and event subscription. Every UI page includes this.

export class Client {
  constructor() {
    this.port = chrome.runtime.connect({ name: 'np2fa' });
    this.pending = new Map();
    this.seq = 0;
    this.listeners = new Map();
    this.port.onMessage.addListener((msg) => {
      if (msg && msg.rid != null) {
        const p = this.pending.get(msg.rid);
        if (!p) return;
        this.pending.delete(msg.rid);
        msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
      } else if (msg && msg.event) {
        const ls = this.listeners.get(msg.event) || [];
        for (const fn of ls) fn(msg.payload);
        const any = this.listeners.get('*') || [];
        for (const fn of any) fn(msg);
      }
    });
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
    return this;
  }

  send(type, payload = {}) {
    const rid = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(rid, { resolve, reject });
      // NOTE: the correlation id is `rid`, never `id` — payloads legitimately
      // carry their own `id` (account ids) which must not clobber it.
      this.port.postMessage({ rid, type, ...payload });
    });
  }

  // convenience wrappers
  status() {
    return this.send('status');
  }
  codes(group) {
    return this.send('accounts.codes', { group });
  }
  settings() {
    return this.send('settings.get');
  }
}

/* ------------------------------ tiny DOM helpers ------------------------------ */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) node.append(c instanceof Node ? c : document.createTextNode(c));
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/* ------------------------------ toast ------------------------------ */

let toastHost;
export function toast(message, kind = 'info', ms = 2400) {
  if (!toastHost) {
    toastHost = el('div', { class: 'toast-host' });
    document.body.append(toastHost);
  }
  const t = el('div', { class: `toast toast-${kind}`, text: message });
  toastHost.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 220);
  }, ms);
}

/* ------------------------------ formatting ------------------------------ */

export function formatCode(code, digits = 6) {
  if (!code) return '••••••';
  if (digits === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (digits === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  if (digits === 5) return `${code.slice(0, 2)} ${code.slice(2)}`;
  return code;
}

export function initials(issuer, account) {
  const src = (issuer || account || '?').trim();
  const parts = src.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

const AVATAR_HUES = [200, 265, 320, 160, 35, 12, 190, 285];
export function avatarHue(seed) {
  let h = 0;
  const s = String(seed || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_HUES[h % AVATAR_HUES.length];
}

export function timeAgo(ts) {
  const d = Date.now() - ts;
  const mins = Math.floor(d / 60000);
  if (mins < 1) return 'moments ago';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/** Copy text with a graceful fallback; auto-clears the clipboard if requested. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = el('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function scheduleClipboardClear(seconds, value) {
  if (!seconds || seconds <= 0) return;
  setTimeout(async () => {
    try {
      const cur = await navigator.clipboard.readText();
      if (cur === value) await navigator.clipboard.writeText('');
    } catch {
      /* read may be blocked; nothing more we can safely do */
    }
  }, seconds * 1000);
}
