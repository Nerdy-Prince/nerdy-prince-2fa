// Nerdy Prince 2FA — screenshot tool.
// Boots the real extension in Chromium, creates a demo vault, and captures the
// popup (empty, filled), the add-account sheet, the QR reveal, the settings page
// and the in-page autofill chip. Writes PNGs into docs/.
//
// Run: node tests/e2e/shots.mjs

import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { rmSync, mkdirSync, existsSync } from 'node:fs';
import os from 'node:os';
import { startServer } from './server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const docDir = join(root, 'docs');
const EXT = root;
const PROFILE = '/tmp/np2fa-shots';

const chromePath = [
  process.env.CHROME_PATH,
  join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
  '/usr/bin/chromium',
].filter(Boolean).find((p) => existsSync(p));

const DEMO = [
  ['otpauth://totp/GitHub:demo.user?secret=JBSWY3DPEHPK3PXP&issuer=GitHub', 'Work'],
  ['otpauth://totp/Google:demo.user%40example.com?secret=KRSXG5CTMVRXEZLU&issuer=Google', 'Work'],
  ['otpauth://totp/Steam:demo.user?secret=MFRGGZDFMZTWQ2LK&issuer=Steam', 'Games'],
  ['otpauth://totp/Discord:demo%231337?secret=NBSWY3DPEHPK3PXP&issuer=Discord&digits=8', 'Games'],
];

async function main() {
  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  mkdirSync(docDir, { recursive: true });
  const { server, port } = await startServer(8810);

  const ctx = await chromium.launchPersistentContext(PROFILE, {
    executablePath: chromePath,
    headless: false,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--window-size=1200,900'],
  });
  let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;

  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 372, height: 580 });
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.waitForSelector('.hero h1');
  await popup.screenshot({ path: join(docDir, 'shot-setup.png') });

  await popup.fill('input[placeholder="Master password"]', 'Correct-Horse-Battery-9!');
  await popup.fill('input[placeholder="Confirm master password"]', 'Correct-Horse-Battery-9!');
  await popup.click('button.btn-primary');
  await popup.waitForSelector('.empty, .list', { timeout: 20000 });

  for (const [uri, group] of DEMO) {
    await popup.click('button[title="Add account"]');
    await popup.waitForSelector('.scrim .textarea');
    await popup.fill('.scrim .textarea', uri);
    await popup.fill('.scrim input.input', group);
    await popup.click('.scrim button.btn-primary');
    await popup.waitForTimeout(500);
  }
  await popup.waitForSelector('.card');
  await popup.waitForTimeout(600);
  await popup.screenshot({ path: join(docDir, 'shot-popup.png') });

  // Add-account sheet
  await popup.click('button[title="Add account"]');
  await popup.waitForSelector('.scrim .textarea');
  await popup.screenshot({ path: join(docDir, 'shot-add.png') });
  await popup.click('.scrim .tab:has-text("Scan page")');
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: join(docDir, 'shot-scanpage.png') });
  await popup.click('.scrim .iconbtn');

  // QR reveal
  await popup.click('.card', { button: 'right' });
  await popup.waitForSelector('.scrim .tab:has-text("QR")');
  await popup.click('.scrim .tab:has-text("QR")');
  await popup.click('button:has-text("Reveal setup QR")');
  await popup.waitForSelector('.scrim canvas.qr-canvas');
  await popup.waitForTimeout(400);
  await popup.screenshot({ path: join(docDir, 'shot-qr.png') });
  await popup.click('.scrim .iconbtn');

  // Settings
  const opts = await ctx.newPage();
  await opts.setViewportSize({ width: 820, height: 900 });
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.waitForSelector('.opt-head h1');
  await opts.waitForTimeout(500);
  await opts.screenshot({ path: join(docDir, 'shot-settings.png') });

  // In-page chip
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.click('#otp');
  await page.waitForSelector('.np2fa-chip');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(docDir, 'shot-autofill.png') });

  // In-page QR scan overlay (feed a real QR into the fixture setup page)
  const { setSetupQR } = await import('./server.mjs');
  const qrDataUrl = await popup.evaluate(async () => {
    const mod = await import('./vendor/qrcode.esm.js');
    const qr = mod.default(0, 'M');
    qr.addData('otpauth://totp/Cloudflare:demo.user?secret=KRSXG5CTMVRXEZLU&issuer=Cloudflare');
    qr.make();
    const n = qr.getModuleCount();
    const cell = 8;
    const pad = 4;
    const c = document.createElement('canvas');
    c.width = c.height = (n + pad * 2) * cell;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect((col + pad) * cell, (r + pad) * cell, cell, cell);
    return c.toDataURL('image/png');
  });
  setSetupQR(qrDataUrl);
  await page.goto(`http://127.0.0.1:${port}/setup`);
  await page.waitForFunction(() => {
    const i = document.getElementById('qr');
    return i && i.complete && i.naturalWidth > 20;
  });
  await page.evaluate(() => window.postMessage({ __np2faShot: true }, '*'));
  await page.bringToFront();
  // Trigger the scanner via a chrome message from the extension context.
  await sw.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      try {
        const p = await chrome.tabs.sendMessage(t.id, { type: 'np2fa:ping' });
        if (p && p.url && p.url.includes('/setup')) return chrome.tabs.sendMessage(t.id, { type: 'np2fa:scan-page' });
      } catch {}
    }
  });
  await page.waitForSelector('.np2fa-scan', { timeout: 8000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(docDir, 'shot-scan.png') });

  // Side panel
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 360, height: 720 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await panel.waitForSelector('.app');
  await panel.waitForTimeout(700);
  await panel.screenshot({ path: join(docDir, 'shot-sidepanel.png') });

  await ctx.close();
  server.close();
  console.log('screenshots written to', docDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
