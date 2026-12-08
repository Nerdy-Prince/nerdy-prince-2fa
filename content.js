// Nerdy Prince 2FA — in-page assistant (isolated world content script).
//   1. Autofill chip: focus any one-time-code field, one click fills the code.
//   2. Page scanner: read the QR code shown anywhere on the current Chrome tab
//      (screenshot of the visible area, plus any <img>/<canvas>), decoded locally.
//
// Loaded as a classic script (MV3 content scripts can't use ES modules), so the
// jsQR UMD build from vendor/ is listed before this file in the manifest.

(() => {
  if (window.__np2faInjected) return;
  window.__np2faInjected = true;

  /* ================================================================== *
   * Part 1 — autofill chip
   * ================================================================== */

  const OTP_HINTS = /(otp|one[-_ ]?time|totp|2fa|two[-_ ]?factor|verify|verification|auth(n|entication)?[-_ ]?code|security[-_ ]?code|passcode|pin)/i;
  const NUMERIC_HINTS = /(code|pin|token)/i;

  let chip = null;
  let activeInput = null;

  function isOtpField(el) {
    if (!el || el.tagName !== 'INPUT') return false;
    if (el.disabled || el.readOnly) return false;
    const type = (el.type || 'text').toLowerCase();
    if (!['text', 'tel', 'number', 'password', ''].includes(type)) return false;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (ac.includes('one-time-code')) return true;
    const name = `${el.name || ''} ${el.id || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('data-testid') || ''}`;
    if (OTP_HINTS.test(name)) return true;
    const max = parseInt(el.getAttribute('maxlength') || '0', 10);
    if ((max === 6 || max === 8) && (el.inputMode === 'numeric' || NUMERIC_HINTS.test(name))) return true;
    return false;
  }

  function removeChip() {
    if (chip) {
      chip.remove();
      chip = null;
    }
    activeInput = null;
  }

  function placeChip(input) {
    removeChip();
    activeInput = input;
    const host = location.hostname.replace(/^www\./, '');
    chrome.runtime.sendMessage({ type: 'page.matchCandidates', host }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      const r = res.result || res;
      if (!r || r.locked || !r.candidates || r.candidates.length === 0) return;
      if (activeInput !== input) return;
      buildChip(input, r.candidates, r.fallback);
    });
  }

  function buildChip(input, candidates, fallback) {
    chip = document.createElement('div');
    chip.className = 'np2fa-chip';
    chip.setAttribute('role', 'dialog');
    const head = document.createElement('div');
    head.className = 'np2fa-chip-head';
    head.innerHTML = '<span class="np2fa-dot"></span><b></b>';
    head.querySelector('b').textContent = fallback ? 'Your 2FA accounts' : 'Nerdy Prince 2FA';
    const close = document.createElement('button');
    close.className = 'np2fa-x';
    close.textContent = '\u00d7';
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      removeChip();
    });
    head.append(close);
    chip.append(head);

    const list = document.createElement('div');
    list.className = 'np2fa-list';
    for (const c of candidates.slice(0, 5)) {
      const row = document.createElement('button');
      row.className = 'np2fa-row';
      row.innerHTML = `<span class="np2fa-meta"><b></b><small></small></span><span class="np2fa-fill">Fill code</span>`;
      row.querySelector('b').textContent = c.issuer || 'Account';
      row.querySelector('small').textContent = c.account || '';
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        fill(input, c.id, row);
      });
      list.append(row);
    }
    chip.append(list);
    document.documentElement.append(chip);
    positionChip(input);
  }

  function positionChip(input) {
    if (!chip) return;
    const r = input.getBoundingClientRect();
    chip.style.position = 'fixed';
    chip.style.zIndex = '2147483600';
    chip.style.top = Math.min(window.innerHeight - 8, r.bottom + 6) + 'px';
    chip.style.left = Math.max(6, Math.min(window.innerWidth - 260, r.left)) + 'px';
  }

  function fill(input, id, row) {
    chrome.runtime.sendMessage({ type: 'page.codeFor', id }, (res) => {
      const r = res && res.result;
      if (!r || !r.code) {
        if (row) row.querySelector('.np2fa-fill').textContent = 'Locked';
        return;
      }
      setNativeValue(input, r.code);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (row) row.querySelector('.np2fa-fill').textContent = 'Filled \u2713';
      setTimeout(removeChip, 500);
    });
  }

  // React/Vue friendly value setter.
  function setNativeValue(el, value) {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
  }

  document.addEventListener(
    'focusin',
    (e) => {
      const t = e.target;
      if (isOtpField(t)) placeChip(t);
      else if (chip && !chip.contains(t)) removeChip();
    },
    true
  );

  document.addEventListener(
    'focusout',
    () => {
      setTimeout(() => {
        if (chip && !chip.matches(':hover') && document.activeElement !== activeInput) removeChip();
      }, 250);
    },
    true
  );

  window.addEventListener('scroll', () => activeInput && chip && positionChip(activeInput), true);
  window.addEventListener('resize', () => activeInput && chip && positionChip(activeInput), true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') removeChip();
  });

  /* ================================================================== *
   * Part 2 — QR scanner for the current Chrome tab
   * ================================================================== */

  const jsQR = window.jsQR || (typeof self !== 'undefined' && self.jsQR);
  let overlay = null;

  function decodeImageData(imgData, w, h) {
    if (!jsQR) return null;
    const r = jsQR(imgData, w, h, { inversionAttempts: 'attemptBoth' });
    return r && r.data ? r.data : null;
  }

  function drawToSquare(source, sw, sh) {
    const side = 720;
    const inner = Math.round(side * 0.84);
    const scale = inner / Math.max(sw, sh);
    const dw = Math.round(sw * scale);
    const dh = Math.round(sh * scale);
    const c = document.createElement('canvas');
    c.width = side;
    c.height = side;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(source, (side - dw) / 2, (side - dh) / 2, dw, dh);
    return ctx.getImageData(0, 0, side, side);
  }

  /** Try to decode QRs already in the DOM (<img>, <canvas>). */
  async function scanDomElements() {
    const nodes = [...document.querySelectorAll('img, canvas')].slice(0, 80);
    for (const node of nodes) {
      const w = node.naturalWidth || node.width;
      const h = node.naturalHeight || node.height;
      if (!w || !h || w < 40 || h < 40) continue;
      try {
        const d = drawToSquare(node, w, h);
        const hit = decodeImageData(d.data, d.width, d.height);
        if (hit) return hit;
      } catch {
        /* tainted canvas or decode failure — skip */
      }
    }
    return null;
  }

  /** Capture a region of the visible tab via the service worker and decode it. */
  async function captureAndDecode(crop) {
    const res = await new Promise((resolve) =>
      chrome.runtime.sendMessage({ type: 'captureTab' }, (r) => resolve(r && (r.result || r)))
    );
    if (!res || !res.dataUrl) throw new Error(res && res.error ? res.error : 'could not read the screen');
    const img = await loadImage(res.dataUrl);
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (crop) {
      sx = Math.max(0, Math.round(crop.x * sw));
      sy = Math.max(0, Math.round(crop.y * sh));
      sw = Math.max(40, Math.round(crop.w * sw));
      sh = Math.max(40, Math.round(crop.h * sh));
    }
    const tmp = document.createElement('canvas');
    tmp.width = sw;
    tmp.height = sh;
    tmp.getContext('2d', { willReadFrequently: true }).drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    const d = drawToSquare(tmp, sw, sh);
    return decodeImageData(d.data, d.width, d.height);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('screenshot failed to load'));
      im.src = src;
    });
  }

  function buildOverlay() {
    const root = document.createElement('div');
    root.className = 'np2fa-scan';
    root.innerHTML = `
      <div class="np2fa-scan-panel">
        <div class="np2fa-scan-head"><span class="np2fa-dot"></span><b>Scan a QR from this page</b>
          <button class="np2fa-x" title="Close">\u00d7</button></div>
        <div class="np2fa-scan-body">Point the QR code at the frame below, or make sure it is visible on the page, then press “Scan again”.</div>
        <div class="np2fa-scan-stage"><div class="np2fa-scan-box"></div></div>
        <div class="np2fa-scan-msg">Looking for a QR code…</div>
        <div class="np2fa-scan-actions">
          <button class="np2fa-btn np2fa-again">Scan again</button>
          <button class="np2fa-btn np2fa-ghost np2fa-cancel">Cancel</button>
        </div>
      </div>`;
    return root;
  }

  async function presentScan() {
    closeScan();
    removeChip();
    overlay = buildOverlay();
    document.documentElement.append(overlay);
    const msg = overlay.querySelector('.np2fa-scan-msg');
    overlay.querySelector('.np2fa-x').addEventListener('click', closeScan);
    overlay.querySelector('.np2fa-cancel').addEventListener('click', closeScan);

    const finish = (text) => {
      msg.textContent = 'Found a code. Add it to your vault?';
      const add = document.createElement('button');
      add.className = 'np2fa-btn np2fa-primary';
      add.textContent = 'Add to vault';
      add.addEventListener('click', () => addDecoded(text));
      overlay.querySelector('.np2fa-again').replaceWith(add);
      overlay.querySelector('.np2fa-cancel').textContent = 'Dismiss';
    };

    const tryDecode = async (crop) => {
      try {
        const hit = await captureAndDecode(crop);
        return hit || null;
      } catch (e) {
        msg.textContent = e.message;
        return null;
      }
    };

    // 1) DOM images first (fast, exact, no screen permission needed)
    const dom = await scanDomElements();
    if (dom) return finish(dom);

    // 2) Then the visible tab screenshot, with a centered crop.
    msg.textContent = 'Reading the page…';
    const hit = await tryDecode({ x: 0.15, y: 0.12, w: 0.7, h: 0.76 });
    if (hit) return finish(hit);

    msg.textContent = 'No QR yet — make it visible on screen, then press “Scan again”.';
    const again = overlay.querySelector('.np2fa-again');
    again.addEventListener('click', async () => {
      msg.textContent = 'Scanning…';
      const d = await scanDomElements();
      if (d) return finish(d);
      const c = (await tryDecode({ x: 0.15, y: 0.12, w: 0.7, h: 0.76 })) || (await tryDecode(null));
      if (c) return finish(c);
      msg.textContent = 'Still no QR code found. Make sure the whole code is visible and try again.';
    });
  }

  function addDecoded(text) {
    closeScan();
    chrome.runtime.sendMessage({ type: 'page.addDecoded', input: text }, (res) => {
      if (chrome.runtime.lastError || (res && res.ok === false)) {
        showScanToast('Could not add: ' + ((res && res.error) || 'unknown'), true);
        return;
      }
      showScanToast('Added to Nerdy Prince 2FA \u2713', false);
    });
  }

  function showScanToast(text, isErr) {
    const t = document.createElement('div');
    t.className = 'np2fa-toast' + (isErr ? ' np2fa-toast-err' : '');
    t.textContent = text;
    document.documentElement.append(t);
    requestAnimationFrame(() => t.classList.add('np2fa-show'));
    setTimeout(() => {
      t.classList.remove('np2fa-show');
      setTimeout(() => t.remove(), 300);
    }, 2600);
  }

  function closeScan() {
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'np2fa:scan-page') {
      presentScan().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg && msg.type === 'np2fa:ping') {
      sendResponse({ ok: true, url: location.href });
      return false;
    }
    return false;
  });
})();
