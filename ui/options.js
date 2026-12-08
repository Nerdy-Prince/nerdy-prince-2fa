// Nerdy Prince 2FA — settings & vault management page.
import { Client, el, clear, toast, $ } from './common.js';

const client = new Client();
const root = document.getElementById('root');

let settings = {};
let unlocked = false;
let hasVault = false;
let accountCount = 0;

async function boot() {
  const s = await client.status();
  settings = s.settings || {};
  unlocked = s.unlocked;
  hasVault = s.exists;
  accountCount = s.count;
  render();
  client.on('status', (st) => {
    settings = st.settings || settings;
    unlocked = st.unlocked;
    hasVault = st.exists;
    accountCount = st.count;
    render();
  });
  client.on('settings', (st) => {
    settings = st;
    render();
  });
}

function render() {
  clear(root);
  const wrap = el('div', { class: 'wrap-narrow' });
  wrap.append(
    el('div', { class: 'opt-head' }, [
      el('div', { class: 'brand-mark', text: 'NP' }),
      el('div', {}, [
        el('h1', { text: 'Nerdy Prince 2FA' }),
        el('p', { text: 'Encrypted authenticator · zero-knowledge · offline' }),
      ]),
    ])
  );

  wrap.append(statusBox());
  wrap.append(settingsBox());
  wrap.append(securityBox());
  wrap.append(vaultBox());
  wrap.append(aboutBox());

  root.append(wrap);
}

function statusBox() {
  const b = el('div', { class: 'panel-box' });
  b.append(el('h2', { text: 'Status' }));
  b.append(
    el('div', { class: 'row', style: 'gap:8px;margin:8px 0' }, [
      el('span', { class: `badge ${unlocked ? 'ok' : 'warn'}`, text: unlocked ? 'Unlocked' : 'Locked' }),
      el('span', { class: 'badge', text: `${accountCount} account${accountCount === 1 ? '' : 's'}` }),
    ])
  );
  if (!hasVault) b.append(el('div', { class: 'hint', text: 'No vault yet. Open the popup or side panel to create one.' }));
  else if (!unlocked)
    b.append(
      el('div', {}, [
        el('div', { class: 'hint', text: 'Unlock to manage your vault here.' }),
        (() => {
          const pw = el('input', { class: 'input', type: 'password', placeholder: 'Master password' });
          const btn = el('button', { class: 'btn btn-primary', text: 'Unlock' });
          btn.addEventListener('click', async () => {
            try {
              await client.send('vault.unlock', { password: pw.value });
              toast('Unlocked', 'ok');
            } catch (e) {
              toast(e.message, 'danger');
            }
          });
          pw.addEventListener('keydown', (e) => e.key === 'Enter' && btn.click());
          return el('div', { class: 'row', style: 'margin-top:8px' }, [pw, btn]);
        })(),
      ])
    );
  return b;
}

function switchRow(title, desc, value, onChange) {
  const t = el('button', { class: `toggle ${value ? 'on' : ''}`, 'aria-pressed': String(!!value) });
  t.addEventListener('click', async () => {
    const next = !t.classList.contains('on');
    t.classList.toggle('on', next);
    await onChange(next);
  });
  return el('div', { class: 'switch' }, [el('div', { class: 'switch-label' }, [el('b', { text: title }), el('span', { text: desc })]), t]);
}

function settingsBox() {
  const b = el('div', { class: 'panel-box' });
  b.append(el('h2', { text: 'Comfort & safety' }));

  b.append(
    switchRow('Mask codes by default', 'Hide TOTP codes until you hover or copy — good against shoulder-surfing.', !!settings.codeMasking, async (v) => {
      await client.send('settings.set', { patch: { codeMasking: v } });
      toast('Saved', 'ok', 1200);
    })
  );

  // Auto-lock select
  const sel = el('select', { class: 'select', style: 'max-width:160px' });
  for (const [v, l] of [
    ['1', '1 minute'],
    ['5', '5 minutes'],
    ['15', '15 minutes'],
    ['30', '30 minutes'],
    ['60', '1 hour'],
    ['0', 'Never (until browser closes)'],
  ]) {
    sel.append(el('option', { value: v, text: l, selected: String(settings.autoLockMinutes) === v ? 'selected' : null }));
  }
  sel.addEventListener('change', async () => {
    await client.send('settings.set', { patch: { autoLockMinutes: Number(sel.value) } });
    toast('Auto-lock updated', 'ok', 1200);
  });
  b.append(
    el('div', { class: 'switch' }, [
      el('div', { class: 'switch-label' }, [el('b', { text: 'Auto-lock after inactivity' }), el('span', { text: 'Re-lock the vault when you step away.' })]),
      sel,
    ])
  );

  // clipboard clear
  const clip = el('select', { class: 'select', style: 'max-width:160px' });
  for (const [v, l] of [
    ['0', 'Off'],
    ['15', '15 seconds'],
    ['30', '30 seconds'],
    ['60', '60 seconds'],
  ]) {
    clip.append(el('option', { value: v, text: l, selected: String(settings.clipboardClearSeconds) === v ? 'selected' : null }));
  }
  clip.addEventListener('change', async () => {
    await client.send('settings.set', { patch: { clipboardClearSeconds: Number(clip.value) } });
    toast('Saved', 'ok', 1200);
  });
  b.append(
    el('div', { class: 'switch' }, [
      el('div', { class: 'switch-label' }, [el('b', { text: 'Clear clipboard' }), el('span', { text: 'Wipe a copied code from the clipboard after a delay.' })]),
      clip,
    ])
  );
  return b;
}

function securityBox() {
  const b = el('div', { class: 'panel-box' });
  b.append(el('h2', { text: 'Security' }));
  b.append(el('div', { class: 'hint', text: 'Your vault is sealed with AES-256-GCM. The key is derived from your master password with PBKDF2-SHA256 (600,000 iterations) and never leaves this device. There is no cloud, no sync, no telemetry.' }));

  // Change password
  const oldPw = el('input', { class: 'input', type: 'password', placeholder: 'Current password' });
  const newPw = el('input', { class: 'input', type: 'password', placeholder: 'New password' });
  const btn = el('button', { class: 'btn', text: 'Change master password' });
  btn.addEventListener('click', async () => {
    try {
      await client.send('vault.changePassword', { oldPassword: oldPw.value, newPassword: newPw.value });
      toast('Master password changed', 'ok');
      oldPw.value = newPw.value = '';
    } catch (e) {
      toast(e.message, 'danger');
    }
  });
  b.append(el('div', { class: 'divider' }));
  b.append(el('div', { class: 'field' }, [el('label', { text: 'Change master password' }), oldPw, newPw]), btn);

  b.append(
    el('div', { class: 'divider' }),
    switchRow('Require password for export/import', 'Ask for your master password before exporting the vault to plaintext.', settings.requirePasswordForExport !== false, async (v) => {
      await client.send('settings.set', { patch: { requirePasswordForExport: v } });
    })
  );
  return b;
}

function vaultBox() {
  const b = el('div', { class: 'panel-box' });
  b.append(el('h2', { text: 'Backup & restore' }));
  if (!unlocked) {
    b.append(el('div', { class: 'hint', text: 'Unlock the vault to export or import.' }));
    return b;
  }

  // Export (encrypted or plaintext)
  const expBtn = el('button', { class: 'btn', text: 'Export (JSON backup)' });
  expBtn.addEventListener('click', async () => {
    const pw = settings.requirePasswordForExport ? prompt('Confirm your master password to export:') : '';
    if (settings.requirePasswordForExport && !pw) return;
    try {
      const data = await client.send('accounts.export', { password: pw });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `nerdy-prince-2fa-backup-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      toast('Backup downloaded — keep it safe!', 'ok');
    } catch (e) {
      toast(e.message, 'danger');
    }
  });

  // Import
  const file = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
  const impBtn = el('button', { class: 'btn', text: 'Import JSON backup' });
  impBtn.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    const text = await f.text();
    const pw = settings.requirePasswordForExport ? prompt('Confirm your master password to import:') : '';
    if (settings.requirePasswordForExport && !pw) return;
    try {
      const json = JSON.parse(text);
      const r = await client.send('accounts.import', { json, password: pw, merge: true });
      toast(`Imported ${r.count} accounts`, 'ok');
    } catch (e) {
      toast('Import failed: ' + e.message, 'danger');
    }
  });

  b.append(el('div', { class: 'row wrap', style: 'margin-top:8px' }, [expBtn, impBtn, file]));
  b.append(el('div', { class: 'hint', text: 'The JSON backup contains your secrets in the clear (or as an encrypted blob you can restore). Store it somewhere safe and offline.' }));
  return b;
}

function aboutBox() {
  const b = el('div', { class: 'panel-box' });
  b.append(el('h2', { text: 'About' }));
  b.append(el('div', { class: 'hint', text: 'Nerdy Prince 2FA v1.0.0 — a private authenticator built to keep your second factors off someone else’s server.' }));
  b.append(
    el('div', { class: 'row', style: 'margin-top:10px;gap:14px' }, [
      el('a', { href: 'https://github.com/Nerdy-Prince', target: '_blank', text: 'GitHub · Nerdy-Prince' }),
      el('a', { href: 'https://x.com/Nerdy_Prince1', target: '_blank', text: 'X · @Nerdy_Prince1' }),
    ])
  );
  return b;
}

boot();
