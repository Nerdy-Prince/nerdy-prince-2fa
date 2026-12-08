// Nerdy Prince 2FA — in-page code assistant (isolated world content script).
//
// Behaviour: when the user focuses a one-time-code field, we ask the background
// worker which of their accounts look like they belong to this site, and offer a
// small, dismissible chip to fill the current code. Codes are only fetched on an
// explicit click — never sprayed onto the page automatically.

(() => {
  if (window.__np2faInjected) return;
  window.__np2faInjected = true;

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
      // Keep the chip briefly so a click on it lands before focusout fires.
      setTimeout(() => {
        if (chip && !chip.matches(':hover') && document.activeElement !== activeInput) removeChip();
      }, 250);
    },
    true
  );

  window.addEventListener(
    'scroll',
    () => {
      if (activeInput && chip) positionChip(activeInput);
    },
    true
  );
  window.addEventListener('resize', () => activeInput && chip && positionChip(activeInput), true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') removeChip();
  });
})();
