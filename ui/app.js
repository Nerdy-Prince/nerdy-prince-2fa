// Nerdy Prince 2FA — main application controller shared by the popup and side panel.
import { Client, el, clear, toast, formatCode, initials, avatarHue, copyText, scheduleClipboardClear, $ } from './common.js';
import { renderQR, downloadQR } from './qr.js';
import { scanQR } from './scan.js';

const ICONS = {
  search:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  unlock:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 7-2.6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  settings:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H1a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 2.6 7a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 7 2.6h.1A1.6 1.6 0 0 0 8.6 1V1a2 2 0 1 1 4 0v.1A1.6 1.6 0 0 0 15 2.6a1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.6z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>',
  close:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  shield:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20v.01"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8 2 2-2 2 2 2-2 2-2-2-2 2"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeoff:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.4 5.3A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 4M6 6.5A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 3-.5"/></svg>',
};

export class App {
  constructor(root, opts = {}) {
    this.root = root;
    this.client = new Client();
    this.mode = opts.mode || 'popup'; // 'popup' | 'sidepanel'
    this.view = 'loading';
    this.accounts = [];
    this.settings = {};
    this.query = '';
    this.group = '';
    this.readonlyGroups = false;
    this.selected = null;
    this.ticker = null;
    this.maskAll = false;
    this.bound = false;
    this.boot();
  }

  async boot() {
    this.client.on('locked', () => {
      this.accounts = [];
      this.view = 'unlock';
      this.render();
    });
    this.client.on('status', (s) => {
      // Another surface (popup/side panel) unlocked or locked the vault.
      if (s.unlocked && (this.view === 'unlock' || this.view === 'setup')) this.enterMain();
      if (!s.unlocked && this.view === 'main') {
        this.view = 'unlock';
        this.render();
      }
    });
    this.client.on('settings', (s) => {
      this.settings = s;
    });
    this.client.on('accounts', () => {
      if (this.view === 'main') this.refreshAccounts();
    });

    try {
      const s = await this.client.status();
      this.settings = s.settings || {};
      if (!s.exists) this.view = 'setup';
      else if (!s.unlocked) this.view = 'unlock';
      else {
        this.view = 'main';
        await this.refreshAccounts();
      }
    } catch (e) {
      this.view = 'setup';
    }
    this.render();
  }

  async enterMain() {
    this.view = 'main';
    await this.refreshAccounts();
    this.render();
    this.startTicker();
  }

  async refreshAccounts() {
    try {
      this.accounts = await this.client.send('accounts.codes', { group: this.group || undefined, query: this.query });
    } catch (e) {
      this.accounts = [];
    }
  }

  startTicker() {
    if (this.ticker) return;
    this.ticker = setInterval(async () => {
      if (this.view !== 'main') return;
      try {
        this.accounts = await this.client.send('accounts.codes', { group: this.group || undefined });
        this.updateCodes();
      } catch {
        /* ignore transient */
      }
    }, 1000);
  }

  /** One-tap: open the in-page scanner on the active tab, or a fallback grab. */
  async scanPageQuick() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id == null) throw new Error('no active tab');
      await chrome.tabs.sendMessage(tab.id, { type: 'np2fa:scan-page' });
      toast('Scanner opened on the page', 'ok');
      window.close?.();
    } catch (e) {
      this.openAddScanPage();
    }
  }

  openAddScanPage() {
    const m = this.modal('Scan a QR on this page', this.scanPagePane(() => m.close()));
  }

  /* ------------------------------ rendering ------------------------------ */
  render() {
    const root = this.root;
    clear(root);
    const app = el('div', { class: 'app' });
    app.append(this.topbar());

    if (this.view === 'loading') {
      app.append(el('div', { class: 'content' }, el('div', { class: 'empty', text: 'Loading…' })));
    } else if (this.view === 'setup') {
      app.append(this.setupView());
    } else if (this.view === 'unlock') {
      app.append(this.unlockView());
    } else {
      app.append(this.mainView());
    }
    root.append(app);
    if (!this.bound) {
      this.bindGlobal();
      this.bound = true;
    }
  }

  topbar() {
    const bar = el('div', { class: 'topbar' });
    bar.append(
      el('div', { class: 'brand' }, [
        el('div', { class: 'brand-mark', text: 'NP' }),
        el('div', { class: 'brand-text' }, [el('b', { text: 'Nerdy Prince' }), el('span', { text: '2FA Authenticator' })]),
      ])
    );
    bar.append(el('div', { class: 'spacer' }));
    if (this.view === 'main') {
      bar.append(
        el('button', { class: 'iconbtn', title: 'Add account', onclick: () => this.openAdd(), html: ICONS.plus }),
        el('button', { class: 'iconbtn', title: 'Scan a QR on the current page', onclick: () => this.scanPageQuick(), html: ICONS.qr }),
        el('button', {
          class: 'iconbtn',
          title: this.maskAll ? 'Reveal codes' : 'Hide codes',
          onclick: () => {
            this.maskAll = !this.maskAll;
            this.render();
          },
          html: this.maskAll ? ICONS.eyeoff : ICONS.eye,
        }),
        el('button', { class: 'iconbtn', title: 'Lock vault', onclick: () => this.lock(), html: ICONS.lock })
      );
      if (this.mode === 'sidepanel' || this.mode === 'popup') {
        bar.append(el('button', { class: 'iconbtn', title: 'Settings', onclick: () => chrome.runtime.openOptionsPage(), html: ICONS.settings }));
      }
    }
    return bar;
  }

  /* ---------------- setup ---------------- */

  setupView() {
    const wrap = el('div', { class: 'content' });
    wrap.append(
      el('div', { class: 'hero' }, [
        el('div', { class: 'lock-badge', html: ICONS.shield }),
        el('h1', { text: 'Create your encrypted vault' }),
        el('p', { text: 'Your secrets are sealed with AES-256-GCM using a key derived from your master password. Nothing leaves this device.' }),
      ])
    );

    const pw = el('input', { class: 'input', type: 'password', placeholder: 'Master password', autocomplete: 'new-password' });
    const pw2 = el('input', { class: 'input', type: 'password', placeholder: 'Confirm master password', autocomplete: 'new-password' });
    const meter = el('div', { class: 'meter' }, el('i', { style: 'width:0%' }));
    const strength = el('div', { class: 'hint' });
    const err = el('div', { class: 'error-text' });
    const btn = el('button', { class: 'btn btn-primary btn-block', text: 'Create vault' });

    const score = () => {
      const v = pw.value;
      let s = 0;
      if (v.length >= 8) s++;
      if (v.length >= 12) s++;
      if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
      if (/\d/.test(v)) s++;
      if (/[^A-Za-z0-9]/.test(v)) s++;
      s = Math.min(4, s);
      const colors = ['#ff5c74', '#ff5c74', '#ffcf5c', '#4fd1ff', '#37f0b0'];
      const labels = ['too short', 'weak', 'fair', 'good', 'strong'];
      meter.firstChild.style.width = (s / 4) * 100 + '%';
      meter.firstChild.style.background = colors[s];
      strength.textContent = v ? `Strength: ${labels[s]}` : '';
    };
    pw.addEventListener('input', score);
    pw2.addEventListener('input', () => {
      err.textContent = pw2.value && pw2.value !== pw.value ? 'Passwords do not match' : '';
    });

    const submit = async () => {
      err.textContent = '';
      if (pw.value.length < 8) return (err.textContent = 'Use at least 8 characters.');
      if (pw.value !== pw2.value) return (err.textContent = 'Passwords do not match.');
      btn.disabled = true;
      btn.textContent = 'Deriving key…';
      try {
        await this.client.send('vault.create', { password: pw.value });
        toast('Vault created — keep your password safe!', 'ok');
        await this.enterMain();
      } catch (e) {
        err.textContent = e.message;
        btn.disabled = false;
        btn.textContent = 'Create vault';
      }
    };
    btn.addEventListener('click', submit);
    pw2.addEventListener('keydown', (e) => e.key === 'Enter' && submit());

    const form = el('div', {}, [
      el('div', { class: 'field' }, [el('label', { text: 'Master password' }), pw, meter, strength]),
      el('div', { class: 'field' }, [el('label', { text: 'Confirm' }), pw2]),
      err,
      btn,
      el('div', { class: 'hint', text: 'There is no recovery if you forget this password — that is what makes it safe. Store a copy somewhere offline.' }),
    ]);
    wrap.append(form);
    return wrap;
  }

  /* ---------------- unlock ---------------- */

  unlockView() {
    const wrap = el('div', { class: 'content' });
    wrap.append(
      el('div', { class: 'hero' }, [
        el('div', { class: 'lock-badge', html: ICONS.lock }),
        el('h1', { text: 'Vault locked' }),
        el('p', { text: 'Enter your master password to decrypt your codes on this device.' }),
      ])
    );
    const pw = el('input', { class: 'input', type: 'password', placeholder: 'Master password', autocomplete: 'current-password' });
    const err = el('div', { class: 'error-text' });
    const btn = el('button', { class: 'btn btn-primary btn-block', text: 'Unlock' });
    const submit = async () => {
      err.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Decrypting…';
      try {
        await this.client.send('vault.unlock', { password: pw.value });
        pw.value = '';
        await this.enterMain();
      } catch (e) {
        err.textContent = e.message.includes('wrong') ? 'Wrong password. Try again.' : e.message;
        btn.disabled = false;
        btn.textContent = 'Unlock';
        pw.select();
      }
    };
    btn.addEventListener('click', submit);
    pw.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    setTimeout(() => pw.focus(), 50);
    wrap.append(el('div', {}, [el('div', { class: 'field' }, [el('label', { text: 'Master password' }), pw]), err, btn]));
    return wrap;
  }

  /* ---------------- main ---------------- */

  mainView() {
    const wrap = el('div', { class: 'content' });
    const groups = [...new Set(this.accounts.map((a) => a.group || 'Default'))];
    if (this.accounts.length === 0) {
      wrap.append(this.emptyState());
      return wrap;
    }

    // group chips
    if (groups.length > 1) {
      const strip = el('div', { class: 'chiplist' });
      const mk = (label, val) =>
        el('button', {
          class: `group-chip ${this.group === val ? 'active' : ''}`,
          text: label,
          onclick: async () => {
            this.group = val;
            await this.refreshAccounts();
            this.render();
          },
        });
      strip.append(mk('All', ''));
      for (const g of groups) strip.append(mk(g, g));
      wrap.append(strip);
    }

    const list = el('div', { class: 'list' });
    for (const a of this.accounts) list.append(this.card(a));
    wrap.append(list);
    wrap.append(
      el('div', { class: 'brandfoot' }, [
        el('span', { text: 'Nerdy Prince' }),
        el('span', { text: '·' }),
        el('a', { href: 'https://github.com/Nerdy-Prince', target: '_blank', text: 'GitHub' }),
        el('span', { text: '·' }),
        el('a', { href: 'https://x.com/Nerdy_Prince1', target: '_blank', text: '@Nerdy_Prince1' }),
      ])
    );
    return wrap;
  }

  emptyState() {
    const box = el('div', { class: 'empty' });
    box.append(el('div', { html: ICONS.qr.replace('<svg', '<svg style="width:34px;height:34px"') }));
    box.append(el('h3', { text: 'No accounts yet' }));
    box.append(el('p', { text: 'Add your first 2FA account by scanning a QR code, pasting a setup link, or typing a secret.' }));
    box.append(el('button', { class: 'btn btn-primary', text: 'Add account', onclick: () => this.openAdd() }));
    return box;
  }

  card(a) {
    const c = el('div', { class: 'card', 'data-id': a.id });
    const hue = avatarHue(a.issuer || a.account);
    const av = el('div', { class: 'avatar', text: initials(a.issuer, a.account) });
    av.style.background = `linear-gradient(145deg, hsl(${hue} 70% 62%), hsl(${(hue + 40) % 360} 70% 52%))`;
    const meta = el('div', { class: 'card-meta' }, [
      el('div', { class: 'card-issuer', text: a.issuer || 'Account' }),
      el('div', { class: 'card-account', text: a.account || '' }),
    ]);
    const digits = a.digits || 6;
    const masked = this.maskAll || this.settings.codeMasking;
    const codeText = a.error ? 'error' : masked ? '•'.repeat(digits) : formatCode(a.code, digits);
    const codeEl = el('div', { class: `code-value ${masked ? 'masked' : ''}`, text: codeText });
    codeEl.dataset.raw = a.code || '';
    const ring = el('div', { class: 'ring', 'data-ring': '' });
    const codeBox = el('div', { class: 'card-code' }, [codeEl, ring]);
    const overlay = el('div', { class: 'copy-hint', text: 'Copied' });
    c.append(av, meta, codeBox, overlay);
    this.applyRing(ring, codeEl, a);

    c.addEventListener('click', async () => {
      if (a.error) return;
      const raw = a.code;
      if (!raw) return;
      const ok = await copyText(raw);
      if (ok) {
        c.classList.add('copied');
        setTimeout(() => c.classList.remove('copied'), 650);
        toast(`Code for ${a.issuer || a.account} copied`, 'ok', 1500);
        scheduleClipboardClear(this.settings.clipboardClearSeconds, raw);
        if (a.type === 'hotp') this.client.send('accounts.bumpCounter', { id: a.id }).then(() => this.refreshAccounts());
      }
    });
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.openDetail(a.id);
    });
    c.addEventListener('dblclick', () => this.openDetail(a.id));
    return c;
  }

  applyRing(ring, codeEl, a) {
    if (a.type === 'hotp' || a.remaining == null) {
      ring.style.background = 'conic-gradient(var(--accent-2) 1turn, var(--line) 0)';
      ring.classList.remove('warn', 'danger');
      return;
    }
    const p = a.remaining / a.period;
    ring.style.setProperty('--p', p.toFixed(3));
    const cls = a.remaining <= 5 ? 'danger' : a.remaining <= 10 ? 'warn' : '';
    ring.classList.toggle('warn', cls === 'warn');
    ring.classList.toggle('danger', cls === 'danger');
    codeEl.classList.toggle('warn', cls === 'warn');
    codeEl.classList.toggle('danger', cls === 'danger');
  }

  /** Cheap in-place update on each tick without rebuilding the DOM. */
  updateCodes() {
    for (const a of this.accounts) {
      const c = this.root.querySelector(`.card[data-id="${a.id}"]`);
      if (!c) continue;
      const codeEl = c.querySelector('.code-value');
      const ring = c.querySelector('.ring');
      const digits = a.digits || 6;
      const masked = this.maskAll || this.settings.codeMasking;
      const next = a.error ? 'error' : masked ? '•'.repeat(digits) : formatCode(a.code, digits);
      if (masked && codeEl.classList.contains('masked')) {
        // no change
      } else if (codeEl.textContent !== next) {
        codeEl.textContent = next;
        codeEl.dataset.raw = a.code || '';
      }
      this.applyRing(ring, codeEl, a);
    }
  }

  /* ---------------- modals ---------------- */

  modal(title, bodyNode, footNode) {
    const scrim = el('div', { class: 'scrim' });
    const modal = el('div', { class: 'modal' });
    const head = el('div', { class: 'modal-head' }, [
      el('h2', { text: title }),
      el('button', { class: 'iconbtn', html: ICONS.close, onclick: () => scrim.remove() }),
    ]);
    const body = el('div', { class: 'modal-body' }, bodyNode);
    modal.append(head, body);
    if (footNode) modal.append(el('div', { class: 'modal-foot' }, footNode));
    scrim.append(modal);
    scrim.addEventListener('click', (e) => {
      if (e.target === scrim) scrim.remove();
    });
    document.body.append(scrim);
    return { scrim, modal };
  }

  bindGlobal() {
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          const open = document.querySelector('.scrim');
          if (open) open.remove();
        }
        if (e.key === '/' && this.view === 'main' && !/input|textarea/i.test(document.activeElement.tagName)) {
          e.preventDefault();
          const s = document.querySelector('.search input');
          s && s.focus();
        }
      },
      true
    );
  }

  /* ---------------- add flow ---------------- */

  openAdd() {
    const tabs = el('div', { class: 'tabs' });
    const pane = el('div');
    let active = 'paste';
    const setTab = (key) => {
      active = key;
      [...tabs.children].forEach((c) => c.classList.toggle('active', c.dataset.k === key));
      clear(pane);
      if (key === 'paste') pane.append(this.pastePane());
      else if (key === 'page') pane.append(this.scanPagePane(() => m.close()));
      else if (key === 'scan') pane.append(this.scanPane(() => m.close()));
      else pane.append(this.manualPane(() => m.close()));
    };
    for (const [k, label] of [
      ['paste', 'Paste'],
      ['page', 'Scan page'],
      ['scan', 'Camera'],
      ['manual', 'Manual'],
    ]) {
      tabs.append(el('button', { class: 'tab', 'data-k': k, text: label, onclick: () => setTab(k) }));
    }
    const m = this.modal('Add account', el('div', {}, [tabs, pane]));
    setTab('paste');
  }

  /** Scan the QR code that is visible in the current Chrome tab (not the webcam). */
  scanPagePane(onDone) {
    const box = el('div');
    const start = el('button', { class: 'btn btn-primary btn-block', text: 'Scan the QR on this page' });
    const status = el('div', { class: 'hint' });
    const grab = el('button', { class: 'btn btn-block', text: 'Grab QR visible in this Chrome window', style: 'display:none' });
    const file = el('input', { type: 'file', accept: 'image/*', style: 'display:none' });

    start.addEventListener('click', async () => {
      status.textContent = '';
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || tab.id == null) throw new Error('no active tab');
        // Open our popup work in the page: ask the content script to show its overlay.
        await chrome.tabs.sendMessage(tab.id, { type: 'np2fa:scan-page' });
        status.textContent = 'A scanner opened on the page — point it at the QR and choose “Add to vault”. You can close this panel.';
        toast('Scanner opened on the page', 'ok');
      } catch (e) {
        // No content script (chrome:// / PDF / restricted page): offer a manual grab.
        status.textContent = 'This page cannot host the scanner (it may be a browser settings page or a PDF). Use “Grab QR” below: show the QR on screen, then click it.';
        grab.style.display = '';
      }
    });

    grab.addEventListener('click', async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        const text = await this.decodeImageFromDataUrl(dataUrl);
        if (!text) return (status.textContent = 'No QR code found in the visible area. Make sure the whole code is on screen and try again.');
        await this.client.send('accounts.add', { input: text, group: 'Default' });
        toast('Added to your vault', 'ok');
        onDone();
        document.querySelector('.scrim')?.remove();
        await this.refreshAccounts();
        this.render();
      } catch (e) {
        status.textContent = e.message;
      }
    });

    const fileBtn = el('button', { class: 'btn btn-block', text: 'Upload a QR image' });
    fileBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      try {
        const text = await this.decodeImageFromDataUrl(url);
        if (!text) throw new Error('No QR code found in that image.');
        await this.client.send('accounts.add', { input: text, group: 'Default' });
        toast('Added to your vault', 'ok');
        onDone();
        document.querySelector('.scrim')?.remove();
        await this.refreshAccounts();
        this.render();
      } catch (e) {
        status.textContent = e.message;
      } finally {
        URL.revokeObjectURL(url);
      }
    });

    box.append(
      el('div', { class: 'hint', style: 'margin-bottom:10px' }, [
        el('span', { text: 'Reads the QR code shown on the page you are looking at — decoded locally in your browser, nothing is uploaded.' }),
      ]),
      start,
      status,
      el('div', { class: 'divider' }),
      grab,
      fileBtn,
      file
    );
    return box;
  }

  /** Decode a QR from an image URL using the offscreen-free decoder. */
  async decodeImageFromDataUrl(dataUrl) {
    const jsQR = (await import('../vendor/jsqr-esm.js')).default;
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('image failed to load'));
      im.src = dataUrl;
    });
    const side = 720;
    const inner = Math.round(side * 0.84);
    const scale = inner / Math.max(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = side;
    c.height = side;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(img, (side - img.naturalWidth * scale) / 2, (side - img.naturalHeight * scale) / 2, img.naturalWidth * scale, img.naturalHeight * scale);
    const d = ctx.getImageData(0, 0, side, side);
    const r = jsQR(d.data, side, side, { inversionAttempts: 'attemptBoth' });
    return r && r.data ? r.data : null;
  }

  pastePane() {
    const ta = el('textarea', { class: 'textarea', placeholder: 'otpauth://totp/… \u2014 or a base32 secret \u2014 or a Google Authenticator export' });
    const group = el('input', { class: 'input', placeholder: 'Group (optional)', value: 'Default' });
    const err = el('div', { class: 'error-text' });
    const btn = el('button', { class: 'btn btn-primary btn-block', text: 'Add to vault' });
    btn.addEventListener('click', async () => {
      err.textContent = '';
      if (!ta.value.trim()) return;
      btn.disabled = true;
      try {
        const created = await this.client.send('accounts.add', { input: ta.value, group: group.value || 'Default' });
        toast(`Added ${created.length} account${created.length > 1 ? 's' : ''}`, 'ok');
        document.querySelector('.scrim')?.remove();
        await this.refreshAccounts();
        this.render();
      } catch (e) {
        err.textContent = e.message;
        btn.disabled = false;
      }
    });
    return el('div', {}, [
      el('div', { class: 'field' }, [el('label', { text: 'Setup link or secret' }), ta]),
      el('div', { class: 'field' }, [el('label', { text: 'Group' }), group]),
      err,
      btn,
      el('div', { class: 'hint', text: 'Tip: click a QR code on the setup page and paste it here, or use the Scan tab. Google Authenticator exports (otpauth-migration://…) work too.' }),
    ]);
  }

  manualPane(onDone) {
    const issuer = el('input', { class: 'input', placeholder: 'GitHub' });
    const account = el('input', { class: 'input', placeholder: 'you@example.com' });
    const secret = el('input', { class: 'input mono', placeholder: 'JBSW Y3DP EHPK 3PXP' });
    const algo = el('select', { class: 'select' }, [
      el('option', { value: 'SHA-1', text: 'SHA-1 (default)' }),
      el('option', { value: 'SHA-256', text: 'SHA-256' }),
      el('option', { value: 'SHA-512', text: 'SHA-512' }),
    ]);
    const digits = el('select', { class: 'select' }, [
      el('option', { value: '6', text: '6 digits' }),
      el('option', { value: '8', text: '8 digits' }),
    ]);
    const period = el('input', { class: 'input', type: 'number', value: '30', min: '5' });
    const group = el('input', { class: 'input', value: 'Default' });
    const err = el('div', { class: 'error-text' });
    const btn = el('button', { class: 'btn btn-primary btn-block', text: 'Add account' });
    btn.addEventListener('click', async () => {
      err.textContent = '';
      try {
        await this.client.send('accounts.addManual', {
          account: {
            issuer: issuer.value,
            account: account.value,
            secret: secret.value,
            algorithm: algo.value,
            digits: Number(digits.value),
            period: Number(period.value) || 30,
            group: group.value || 'Default',
          },
        });
        toast('Account added', 'ok');
        onDone();
        document.querySelector('.scrim')?.remove();
        await this.refreshAccounts();
        this.render();
      } catch (e) {
        err.textContent = e.message.includes('base32') ? 'That secret is not valid base32.' : e.message;
      }
    });
    return el('div', {}, [
      el('div', { class: 'field' }, [el('label', { text: 'Service / issuer' }), issuer]),
      el('div', { class: 'field' }, [el('label', { text: 'Account name' }), account]),
      el('div', { class: 'field' }, [el('label', { text: 'Secret key (base32)' }), secret]),
      el('div', { class: 'row' }, [
        el('div', { class: 'field', style: 'flex:1' }, [el('label', { text: 'Algorithm' }), algo]),
        el('div', { class: 'field', style: 'width:120px' }, [el('label', { text: 'Digits' }), digits]),
        el('div', { class: 'field', style: 'width:100px' }, [el('label', { text: 'Period' }), period]),
      ]),
      el('div', { class: 'field' }, [el('label', { text: 'Group' }), group]),
      err,
      btn,
    ]);
  }

  scanPane(onDone) {
    const holder = el('div');
    const frame = el('div', { class: 'scan-frame' });
    const video = el('video', { playsinline: true, muted: true });
    frame.append(video, el('div', { class: 'scan-reticle' }));
    const hint = el('div', { class: 'scan-hint', text: 'Point the camera at a QR code…' });
    const err = el('div', { class: 'error-text' });
    const stop = el('button', { class: 'btn btn-block', text: 'Stop camera' });
    holder.append(frame, hint, err, el('div', { class: 'hint', text: 'If the camera is unavailable, use Paste instead. Captured frames never leave your device.' }), stop);

    let scanner;
    scanQR(video, async (text) => {
      try {
        const created = await this.client.send('accounts.add', { input: text });
        toast(`Added ${created.length} account${created.length > 1 ? 's' : ''}`, 'ok');
        scanner?.stop();
        onDone();
        document.querySelector('.scrim')?.remove();
        await this.refreshAccounts();
        this.render();
      } catch (e) {
        err.textContent = e.message;
      }
    })
      .then((s) => {
        scanner = s;
        stop.addEventListener('click', () => s.stop());
      })
      .catch((e) => {
        err.textContent = 'Camera unavailable: ' + e.message;
      });
    return holder;
  }

  /* ---------------- detail ---------------- */

  async openDetail(id) {
    let account;
    try {
      const list = await this.client.send('accounts.codes', {});
      account = list.find((x) => x.id === id);
    } catch {}
    if (!account) return;
    const tabs = el('div', { class: 'tabs' });
    const pane = el('div');
    const setTab = (k) => {
      [...tabs.children].forEach((c) => c.classList.toggle('active', c.dataset.k === k));
      clear(pane);
      if (k === 'code') pane.append(this.detailCode(account));
      else if (k === 'qr') pane.append(this.detailQR(account));
      else if (k === 'tools') pane.append(this.detailTools(account));
      else pane.append(this.detailEdit(account));
    };
    for (const [k, label] of [
      ['code', 'Code'],
      ['qr', 'QR'],
      ['tools', 'Tools'],
      ['edit', 'Edit'],
    ]) {
      tabs.append(el('button', { class: 'tab', 'data-k': k, text: label, onclick: () => setTab(k) }));
    }
    this.modal(account.issuer || account.account || 'Account', el('div', {}, [tabs, pane]));
    setTab('code');
  }

  detailCode(a) {
    const masked = this.maskAll || this.settings.codeMasking;
    const codeEl = el('div', { class: 'reveal-code', text: masked ? '•'.repeat(a.digits || 6) : formatCode(a.code, a.digits || 6) });
    const bar = el('div', { class: 'reveal-ring-wrap' }, el('i'));
    const sub = el('div', { class: 'hint', text: a.account || '' });
    const copyBtn = el('button', { class: 'btn btn-primary', text: 'Copy code' });
    copyBtn.addEventListener('click', async () => {
      const fresh = await this.client.send('page.codeFor', { id: a.id }).catch(() => null);
      const val = fresh ? fresh.code : a.code;
      if (await copyText(val)) {
        toast('Copied', 'ok');
        scheduleClipboardClear(this.settings.clipboardClearSeconds, val);
        if (a.type === 'hotp') this.client.send('accounts.bumpCounter', { id: a.id }).then(() => this.refreshAccounts());
      }
    });
    let remaining = a.remaining;
    const period = a.period || 30;
    const tick = () => {
      const f = this.client;
      this.client
        .send('page.codeFor', { id: a.id })
        .then((r) => {
          codeEl.textContent = masked ? '•'.repeat(a.digits || 6) : formatCode(r.code, a.digits || 6);
          if (r.remaining != null) bar.firstChild.style.width = (r.remaining / r.period) * 100 + '%';
        })
        .catch(() => {});
    };
    if (!masked && a.type !== 'hotp') {
      bar.firstChild.style.width = ((remaining || period) / period) * 100 + '%';
      const iv = setInterval(tick, 1000);
      const mo = new MutationObserver(() => {
        if (!document.body.contains(codeEl)) {
          clearInterval(iv);
          mo.disconnect();
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    } else {
      bar.firstChild.style.width = '100%';
    }
    const box = el('div', { class: 'reveal-card' }, [codeEl, bar, sub, copyBtn]);
    return box;
  }

  detailQR(a) {
    return this.uriBox(a, { showDownload: true });
  }

  buildURIBody(uri) {
    const holder = el('div', { class: 'reveal-card' });
    renderQR(holder, uri, { size: 220, margin: 2 });
    holder.append(el('div', { class: 'hint', text: 'Scan with your phone or another authenticator.' }));
    return holder;
  }

  uriBox(a, opts = {}) {
    const box = el('div');
    const holder = el('div', { class: 'reveal-card' });
    holder.append(el('div', { class: 'hint', text: 'Reveal this account’s setup link to move it to another device.' }));
    const revealBtn = el('button', { class: 'btn btn-block', text: 'Reveal setup QR' });
    const warn = el('div', { class: 'hint', text: 'Anyone who scans this can generate your codes. Keep it private.' });
    box.append(holder, revealBtn, warn);
    revealBtn.addEventListener('click', async () => {
      try {
        const { uri } = await this.client.send('accounts.uri', { id: a.id });
        clear(holder);
        renderQR(holder, uri, { size: 220, margin: 2 });
        const row = el('div', { class: 'row' }, [
          el('button', {
            class: 'btn btn-sm',
            text: 'Copy link',
            onclick: async () => (await copyText(uri)) && toast('Link copied', 'ok'),
          }),
        ]);
        if (opts.showDownload) {
          row.append(
            el('button', { class: 'btn btn-sm', text: 'Save PNG', onclick: () => downloadQR(uri, `${(a.issuer || 'account').replace(/\W+/g, '-')}-2fa.png`) })
          );
        }
        holder.append(row);
        revealBtn.remove();
      } catch (e) {
        toast(e.message, 'danger');
      }
    });
    return box;
  }

  detailTools(a) {
    const box = el('div');

    // Verify a code
    const codeInput = el('input', { class: 'input mono', placeholder: '123 456', maxlength: '9' });
    const verifyOut = el('div', { class: 'hint' });
    const verifyBtn = el('button', { class: 'btn btn-sm', text: 'Check' });
    verifyBtn.addEventListener('click', async () => {
      const r = await this.client.send('accounts.verify', { id: a.id, code: codeInput.value });
      verifyOut.textContent = r.valid ? '✓ This code is valid right now.' : '✗ Not a valid code for this account.';
      verifyOut.className = r.valid ? 'ok-text' : 'error-text';
    });
    box.append(
      el('div', { class: 'panel-box' }, [
        el('h2', { text: 'Verify a code' }),
        el('div', { class: 'row' }, [codeInput, verifyBtn]),
        verifyOut,
      ])
    );

    // Backup / recovery codes
    const bcOut = el('div');
    const genBtn = el('button', { class: 'btn btn-sm', text: 'Generate recovery codes' });
    genBtn.addEventListener('click', async () => {
      const { codes } = await this.client.send('accounts.genBackupCodes', { id: a.id, n: 8 });
      clear(bcOut);
      for (const c of codes) {
        bcOut.append(
          el('div', { class: 'row', style: 'justify-content:space-between;align-items:center;padding:4px 0' }, [
            el('code', { text: c, style: 'font-family:var(--mono)' }),
            el('button', {
              class: 'btn btn-ghost btn-sm',
              text: 'copy',
              onclick: async () => (await copyText(c)) && toast('Copied', 'ok', 1200),
            }),
          ])
        );
      }
      bcOut.append(el('div', { class: 'hint', text: 'Store these offline. They are one-time emergency access codes.' }));
      await this.refreshAccounts();
    });
    box.append(el('div', { class: 'panel-box' }, [el('h2', { text: 'Recovery codes' }), genBtn, bcOut]));

    // Danger zone
    const delBtn = el('button', { class: 'btn btn-danger btn-block', text: 'Delete this account' });
    delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete ${a.issuer || a.account}? This cannot be undone.`)) return;
      await this.client.send('accounts.remove', { id: a.id });
      toast('Account deleted', 'info');
      document.querySelector('.scrim')?.remove();
      await this.refreshAccounts();
      this.render();
    });
    box.append(el('div', { class: 'panel-box' }, [el('h2', { text: 'Danger zone' }), delBtn]));
    return box;
  }

  detailEdit(a) {
    const issuer = el('input', { class: 'input', value: a.issuer || '' });
    const account = el('input', { class: 'input', value: a.account || '' });
    const group = el('input', { class: 'input', value: a.group || 'Default' });
    const notes = el('textarea', { class: 'textarea', style: 'min-height:60px', placeholder: 'Notes' });
    const save = el('button', { class: 'btn btn-primary btn-block', text: 'Save changes' });
    save.addEventListener('click', async () => {
      await this.client.send('accounts.update', { id: a.id, patch: { issuer: issuer.value, account: account.value, group: group.value || 'Default', notes: notes.value } });
      toast('Saved', 'ok');
      document.querySelector('.scrim')?.remove();
      await this.refreshAccounts();
      this.render();
    });
    return el('div', {}, [
      el('div', { class: 'field' }, [el('label', { text: 'Service / issuer' }), issuer]),
      el('div', { class: 'field' }, [el('label', { text: 'Account name' }), account]),
      el('div', { class: 'field' }, [el('label', { text: 'Group' }), group]),
      el('div', { class: 'field' }, [el('label', { text: 'Notes' }), notes]),
      save,
    ]);
  }

  async lock() {
    await this.client.send('vault.lock');
    this.accounts = [];
    this.view = 'unlock';
    this.render();
  }
}

