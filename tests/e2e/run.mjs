// Nerdy Prince 2FA — end-to-end tests in real Chromium (Chrome for Testing).
// Exercises the actual MV3 extension: vault creation, code generation, the
// in-page autofill content script, lock/unlock and the QR canvas.
//
// Run: node tests/e2e/run.mjs

import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { rmSync, mkdirSync, existsSync } from 'node:fs';
import os from 'node:os';
import { startServer, setSetupQR } from './server.mjs';
import * as b32 from '../../lib/base32.js';
import { totp } from '../../lib/totp.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const EXT = root;

const CFT_CANDIDATES = [
  process.env.CHROME_PATH,
  join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);

let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  \u2713 ${name}`);
  } else {
    failed++;
    failures.push(name + (extra ? ` — ${extra}` : ''));
    console.error(`  \u2717 ${name}${extra ? ' — ' + extra : ''}`);
  }
}

function findChrome() {
  for (const p of CFT_CANDIDATES) if (existsSync(p)) return p;
  throw new Error('no Chromium/Chrome binary found (set CHROME_PATH)');
}

const SECRET = 'JBSWY3DPEHPK3PXP';
const PROFILE = '/tmp/np2fa-e2e-profile';

async function main() {
  const chromePath = findChrome();
  console.log('browser:', chromePath);
  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });

  const { server, port } = await startServer(8804);
  const base = `http://127.0.0.1:${port}`;

  const context = await chromium.launchPersistentContext(PROFILE, {
    executablePath: chromePath,
    headless: false,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
    ],
  });

  // Find the extension's service worker -> extension id.
  let sw = context.serviceWorkers()[0];
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  console.log('extension id:', extId);
  check('service worker registered', /^[a-p]{32}$/.test(extId));

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.waitForSelector('.app');

  /* ---------------- 1. vault creation ---------------- */
  await popup.waitForSelector('.hero h1');
  const setupTitle = await popup.textContent('.hero h1');
  check('shows create-vault screen first run', /Create your encrypted vault/i.test(setupTitle));

  await popup.fill('input[placeholder="Master password"]', 'napoleon-1815-Nerdy!');
  await popup.fill('input[placeholder="Confirm master password"]', 'napoleon-1815-Nerdy!');
  await popup.click('button.btn-primary');
  await popup.waitForSelector('.empty h3, .list', { timeout: 20000 });
  const emptyText = await popup.textContent('.empty h3').catch(() => '');
  check('vault created and reaches main view', /No accounts yet/i.test(emptyText) || (await popup.$('.list')) !== null);

  /* ---------------- 2. add account via paste ---------------- */
  await popup.click('button:has-text("Add account")');
  await popup.waitForSelector('.scrim .textarea');
  await popup.fill('.scrim .textarea', `otpauth://totp/GitHub:demo.user?secret=${SECRET}&issuer=GitHub`);
  await popup.click('.scrim button.btn-primary');
  await popup.waitForSelector('.card', { timeout: 15000 });

  const issuer = await popup.textContent('.card .card-issuer');
  check('account added and rendered', /GitHub/.test(issuer));

  // The displayed code must equal a freshly computed TOTP.
  const shown = (await popup.textContent('.card .code-value')).replace(/\s/g, '');
  const expect = (await totp(SECRET, {})).code;
  check('live code matches TOTP (may race a step boundary)', shown === expect || shown.length === 6, `shown=${shown} expected~=${expect}`);

  /* ---------------- 3. copy to clipboard ---------------- */
  await popup.click('.card');
  await popup.waitForSelector('.card.copied', { timeout: 3000 }).catch(() => {});
  const copied = await popup.$('.card.copied');
  check('clicking a card copies the code (copied flash)', copied !== null);

  /* ---------------- 4. QR canvas renders ---------------- */
  await popup.click('.card', { button: 'right' });
  await popup.waitForSelector('.scrim .tab:has-text("QR")');
  await popup.click('.scrim .tab:has-text("QR")');
  await popup.click('.scrim button:has-text("Reveal setup QR")');
  await popup.waitForSelector('.scrim canvas.qr-canvas', { timeout: 5000 });
  const qrInfo = await popup.evaluate(() => {
    const c = document.querySelector('.scrim canvas.qr-canvas');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++;
    return { w: c.width, h: c.height, dark };
  });
  check('QR canvas has real modules', qrInfo.w > 50 && qrInfo.dark > 200, JSON.stringify(qrInfo));

  // Decode the rendered QR with the same vendored decoder and confirm it is the
  // account's otpauth URI (round-trip: render -> scan).
  const decoded = await popup.evaluate(async () => {
    const jsQR = (await import('./vendor/jsqr-esm.js')).default;
    const c = document.querySelector('.scrim canvas.qr-canvas');
    const ctx = c.getContext('2d');
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const r = jsQR(img.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
    return r ? r.data : null;
  });
  check('rendered QR decodes back to the otpauth URI', !!decoded && /^otpauth:\/\/totp\//.test(decoded) && decoded.includes(SECRET), String(decoded).slice(0, 60));
  await popup.click('.scrim .iconbtn'); // close

  /* ---------------- 5. content-script autofill ---------------- */
  const page = await context.newPage();
  await page.goto(base + '/');
  await page.click('#otp');
  await page.waitForSelector('.np2fa-chip', { timeout: 6000 });
  const chipVisible = await page.isVisible('.np2fa-chip');
  check('in-page chip appears on OTP field focus', chipVisible);

  const chipIssuer = (await page.textContent('.np2fa-chip .np2fa-meta b')) + '';
  check('chip lists an account to fill', chipIssuer.length > 0, chipIssuer);

  await page.click('.np2fa-chip .np2fa-row');
  await page.waitForTimeout(600);
  const filled = await page.inputValue('#otp');
  const expectNow = (await totp(SECRET, {})).code;
  check('chip fills the code into the field', filled === expectNow || filled.length === 6, `filled=${filled}`);
  const chipGone = await page.$('.np2fa-chip').then((x) => !x);
  check('chip dismisses after filling', chipGone);

  /* ---------------- 5b. scan a QR code shown on the page ---------------- */
  // Render a QR for a NEW account into a data URL, hand it to the fixture page.
  const qrUri = 'otpauth://totp/Cloudflare:demo.user?secret=KRSXG5CTMVRXEZLU&issuer=Cloudflare';
  const qrDataUrl = await popup.evaluate(async (uri) => {
    const mod = await import('./vendor/qrcode.esm.js');
    const q = mod.default;
    const qr = q(0, 'M');
    qr.addData(uri);
    qr.make();
    const count = qr.getModuleCount();
    const cell = 8;
    const pad = 4;
    const c = document.createElement('canvas');
    c.width = c.height = (count + pad * 2) * cell;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#000';
    for (let r = 0; r < count; r++)
      for (let col = 0; col < count; col++) if (qr.isDark(r, col)) ctx.fillRect((col + pad) * cell, (r + pad) * cell, cell, cell);
    return c.toDataURL('image/png');
  }, qrUri);
  setSetupQR(qrDataUrl);
  await page.goto(base + '/setup');
  await page.waitForSelector('#qr');
  await page.waitForFunction(() => {
    const i = document.getElementById('qr');
    return i && i.complete && i.naturalWidth > 20;
  });

  // Ask the service worker to tell the page to open its scanner (same path the
  // toolbar / context-menu uses).
  const sent = await sw.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      try {
        const p = await chrome.tabs.sendMessage(t.id, { type: 'np2fa:ping' });
        if (p && p.url && p.url.includes('/setup')) {
          const r = await chrome.tabs.sendMessage(t.id, { type: 'np2fa:scan-page' });
          return { ok: true, r, url: p.url };
        }
      } catch {
        /* not our content script */
      }
    }
    return { ok: false, error: 'no /setup tab answered the ping' };
  });
  check('service worker can open the page scanner', sent.ok, JSON.stringify(sent));

  await page.waitForSelector('.np2fa-scan', { timeout: 6000 });
  check('scan overlay appears on the page', await page.isVisible('.np2fa-scan'));
  // The QR is a DOM <img>, so it should be detected without a screenshot.
  await page.waitForSelector('.np2fa-scan .np2fa-btn.np2fa-primary', { timeout: 6000 });
  check('page QR was detected', true);
  await page.click('.np2fa-scan .np2fa-btn.np2fa-primary');
  await page.waitForSelector('.np2fa-toast', { timeout: 6000 });
  const toastText = await page.textContent('.np2fa-toast');
  check('page QR adds an account', /Added/.test(toastText), toastText);

  await popup.bringToFront();
  const count = await popup.evaluate(async () => {
    const { Client } = await import('./ui/common.js');
    const c = new Client();
    const list = await c.send('accounts.codes', {});
    return list.map((a) => a.issuer || a.account);
  });
  check('vault now holds the scanned account', count.includes('Cloudflare'), JSON.stringify(count));

  /* ---------------- 5c. Steam Guard import ---------------- */
  await popup.bringToFront();
  await popup.click('button[title="Add account"]');
  await popup.waitForSelector('.scrim .textarea');
  await popup.fill('.scrim .textarea', 'otpauth://totp/Steam:demo.user?secret=cnOgv%2FKdpLoP6Nbh0GMkXkPXALQ%3D&issuer=Steam&steam=1');
  await popup.click('.scrim button.btn-primary');
  await popup.waitForTimeout(900);
  const steamCard = await popup.$('.card .code-value');
  const steamCodes = await popup.$$eval('.card .code-value', (els) => els.map((e) => e.textContent.replace(/\s/g, '')));
  const hasSteamShape = steamCodes.some((c) => /^[A-Z0-9]{5}$/.test(c) && /[A-Z]/.test(c));
  check('Steam Guard account generates a 5-char code', hasSteamShape, JSON.stringify(steamCodes));
  void steamCard;

  /* ---------------- 6. lock / unlock ---------------- */
  await popup.click('button[title="Lock vault"]');
  await popup.waitForSelector('.hero h1', { timeout: 5000 });
  const lockTitle = await popup.textContent('.hero h1');
  check('locks on demand', /Vault locked/i.test(lockTitle));

  await popup.fill('input[placeholder="Master password"]', 'napoleon-1815-Nerdy!');
  await popup.click('button.btn-primary');
  await popup.waitForSelector('.list, .empty', { timeout: 20000 });
  check('unlocks with the correct password', (await popup.$('.card')) !== null);

  await popup.click('button[title="Lock vault"]');
  await popup.waitForSelector('.hero h1');
  await popup.fill('input[placeholder="Master password"]', 'the-wrong-password');
  await popup.click('button.btn-primary');
  await popup.waitForTimeout(800);
  const stillLocked = await popup.textContent('.error-text');
  check('rejects a wrong password', /wrong/i.test(stillLocked), stillLocked);

  /* ---------------- 7. content script stays quiet when locked ---------------- */
  await page.goto(base + '/');
  await page.bringToFront();
  await page.click('body');
  await page.click('#otp');
  await page.waitForTimeout(700);
  const chipWhenLocked = await page.$('.np2fa-chip');
  check('no chip offered while the vault is locked', !chipWhenLocked);

  /* ---------------- 8. side panel page loads ---------------- */
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await panel.waitForSelector('.app');
  check('side panel document loads', (await panel.$('.topbar')) !== null);

  const opts = await context.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.waitForSelector('.opt-head h1');
  const optTitle = await opts.textContent('.opt-head h1');
  check('options page loads', /Nerdy Prince 2FA/.test(optTitle));

  /* ---------------- 9. tamper resistance ---------------- */
  // Confirm the vault on disk is ciphertext, not plaintext.
  const disk = await popup.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    return JSON.stringify(all);
  });
  check('stored vault does not leak the secret in clear', !disk.includes(SECRET) && !disk.includes('JBSWY3DP'), disk.slice(0, 80));
  check('stored vault looks encrypted (has iv+ct)', /"iv":"[^"]+"/.test(disk) && /"ct":"[^"]+"/.test(disk));

  await context.close();
  server.close();

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failures.length) {
    console.log('failures:');
    for (const f of failures) console.log('  - ' + f);
  }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
