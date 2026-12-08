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
};

export function startServer(port = 8804) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200);
      res.end('ok');
      return;
    }
    const page = PAGES[url.pathname] || PAGES['/'];
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().then(({ port }) => console.log('fixture server on', port));
}
