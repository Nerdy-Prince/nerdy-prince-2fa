// Simple static server for the E2E fixture pages.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

const PAGES = {
  '/': `<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title></head><body>
    <h1>Test site</h1>
    <form id="login">
      <label>Email <input id="email" type="email" name="email" autocomplete="email"></label>
      <label>Password <input id="password" type="password" name="password"></label>
      <label>Code <input id="otp" name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6-digit code"></label>
      <button type="submit">Sign in</button>
    </form>
    <script>document.getElementById('login').addEventListener('submit',(e)=>e.preventDefault());</script>
  </body></html>`,
  // A page that shows a 2FA QR code as an <img> (data: PNG), like a real setup page.
  '/setup': `<!doctype html><html><head><meta charset="utf-8"><title>Setup</title></head><body>
    <h1>Enable two-factor</h1>
    <p>Scan this code with your authenticator:</p>
    <img id="qr" alt="QR code" />
    <script>
      // The QR image is rendered by the page's own script from a data URL injected
      // by the server via /setup-qr.png so the content script has a real <img>.
      fetch('/setup-qr.png').then(r=>r.json()).then(d=>{ document.getElementById('qr').src=d.dataUrl; });
    </script>
  </body></html>`,
};

const STATE = { qrDataUrl: null };


export function startServer(port = 8804) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200);
      res.end('ok');
      return;
    }
    if (url.pathname === '/setup-qr.png') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ dataUrl: STATE.qrDataUrl || '' }));
      return;
    }
    const page = PAGES[url.pathname] || PAGES['/'];
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port })));
}

/** Set the data URL the /setup page will show as an <img>. */
export function setSetupQR(dataUrl) {
  STATE.qrDataUrl = dataUrl;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().then(({ port }) => console.log('fixture server on', port));
}
