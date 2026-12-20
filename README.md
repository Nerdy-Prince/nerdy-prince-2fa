# Nerdy Prince 2FA 🔐

A **private, zero‑knowledge two‑factor authenticator** built by and for Nerdy Prince.
No cloud. No accounts. No telemetry. Your secrets are sealed on your own device and
never leave it.

> Built as a Chrome/Edge (Manifest V3) extension with a **side panel**, a **popup**,
> an **in‑page autofill chip**, and a full **settings/backup** page.

[![tests](https://img.shields.io/badge/tests-33%2B20-brightgreen)]() [![license](https://img.shields.io/badge/license-MITNC-1.0-blue)]() [![mv3](https://img.shields.io/badge/Manifest-V3-37f0b0)]()

---

## Screenshots

| Popup | In‑page autofill | Page QR scan |
|---|---|---|
| ![popup](docs/shot-popup.png) | ![autofill](docs/shot-autofill.png) | ![scan](docs/shot-scan.png) |

| Side panel | Add account | Scan from page |
|---|---|---|
| ![side panel](docs/shot-sidepanel.png) | ![add](docs/shot-add.png) | ![scanpage](docs/shot-scanpage.png) |

---

## Why this exists

Google Authenticator copies your secrets into Google's cloud. Many "free" OTP apps
upload your vault, ship trackers, or phone home. Nerdy Prince 2FA does none of that:
the code that generates your codes runs **entirely inside your browser**, offline,
against an encrypted local vault.

---

## Features

| | |
|---|---|
| 🔒 **AES‑256‑GCM vault** | Secrets sealed with a key derived from your master password (PBKDF2‑SHA256, 600 000 iterations). Tamper‑evident (authenticated encryption). |
| 🔑 **Standard TOTP/HOTP/Steam** | RFC 6238 / RFC 4226 · SHA‑1, SHA‑256, SHA‑512 · 6‑ and 8‑digit codes · custom periods · **Steam Guard** (base64 shared_secret, 5‑char codes). |
| 📷 **Add by QR — from the page** | **Scan the QR code shown on the Chrome tab you're on** (right‑click → *Scan this page for a 2FA QR code*), scan with your webcam, upload a screenshot, paste a setup link, type a secret, or import a **Google Authenticator export**. All decoding is local. |
| 📋 **Copy in one click** | Tap any account to copy the current code; the clipboard **auto‑clears** after a delay you choose. |
| 🧩 **In‑page autofill** | Focus any “one‑time code” field and a small chip offers the matching account — one click fills it. Never auto‑sprays, never fires while locked. |
| 🗂️ **Groups** | Organise accounts into groups (Work / Games / …) with a chip filter. |
| 🌗 **Side panel & popup** | Open the full list from the side panel for easy access from any tab, or the compact popup. |
| 🛡️ **Lock that sticks** | Auto‑lock on inactivity (configurable), lock‑on‑demand, and **codes never written to disk in the clear**. |
| 🗒️ **Backup & restore** | Export a JSON backup (password‑gated), import & merge. |
| 🎯 **Recovery codes** | Generate one‑time emergency codes per account. |
| 🧮 **Verify a code** | Check whether a code is valid right now, for any account. |
| 👁️ **Mask codes** | Optional shoulder‑surfing protection — hide codes until you hover/copy. |
| 🧭 **Context menu & shortcuts** | Add a selected secret from any page’s right‑click menu; `Alt+Shift+2` opens the panel. |

---

## Security model (the honest version)

- The master password is **never stored**. Only a random salt + iteration count are kept.
- Derived key lives **only in the service worker's memory** for an unlocked session.
  The worker tears down naturally and re‑locks on idle.
- The vault blob on disk is `{iv, ct}` of AES‑256‑GCM. A wrong password simply fails
  to authenticate — there is no plaintext to leak.
- **Zero network requests.** No fetch/XHR anywhere. No remote code. Strict MV3 CSP.
- Permissions are the minimum: `storage`, `alarms`, `sidePanel`, `contextMenus`,
  `clipboardWrite`, `activeTab`. **No** all‑sites host access: the autofill content
  script only appears on http(s) pages and only reads the OTP‑shaped inputs you
  focus; the page QR scanner only captures the **visible tab you are on** (via
  `activeTab`, granted when you click the toolbar/shortcut), and nothing is ever
  uploaded.

> ⚠️ **No recovery by design.** If you forget the master password, the vault is
> unrecoverable — that is what makes it safe. Keep a JSON backup somewhere offline.

---

## Install (developer / unpacked)

1. Download or clone this repo.
2. Open `chrome://extensions` → enable **Developer mode**.
3. **Load unpacked** → select this folder.
4. Pin the **NP** icon. That's it — no build step, no bundler.

Works on Chrome, Edge, Brave, and any Chromium ≥ 116 (for the side panel).

---

## Usage

- **Create vault** → choose a strong master password.
- **Add account** → `Add account` → *Paste* / *Scan page* / *Camera* / *Manual*.
  - **Scan page** reads the QR code shown on the page you're looking at
    (also on the right‑click menu: *Scan this page for a 2FA QR code*).
- **Get a code** → click the account card (copies), or read it inline.
- **Right‑click** a card for details: QR re‑export, verify, recovery codes, edit.
- **Settings** → auto‑lock, clipboard clearing, masking, backup.

Keyboard: `Alt+Shift+2` popup · `Alt+Shift+3` side panel · `/` focus search.

---

## Development

```bash
npm install          # vendored libs: jsqr, qrcode-generator (dev-only)
npm run vendor       # regenerate ESM wrappers in vendor/
npm test             # 42 core unit tests (Node) — RFC vectors, Steam, crypto, vault
npm run test:e2e     # 26 end-to-end tests in real Chromium
npm run icon         # regenerate icons (needs python3 + Pillow)
```

Tests use the real extension loaded into Chromium via Playwright
(`~/.cache/ms-playwright/chromium-1255/...`). Set `CHROME_PATH` to override.

```
lib/        pure logic: base32, totp, uri, crypto, store, vault
ui/         app shell, theme, qr, scan, autofill client, options
vendor/     pinned third-party decoders (jsQR, qrcode-generator) — no CDN
tests/      core.test.js + e2e/ (chromium harness, fixtures, screenshots)
tools/      icon generator, vendor wrapper builder
background.js  service worker: vault + KMS + autofill host
content.js     in-page OTP chip (isolated world)
```

---

## License

> [!NOTE]
> This project is now licensed under the **MIT + NO CLAUDE License (MITNC-1.0)** — MIT for everyone, except Anthropic/Claude. See [LICENSE](LICENSE). Versions released before 2026-12-20 remain MIT; see [LICENSE-MIT-PREVIOUS.txt](LICENSE-MIT-PREVIOUS.txt).


MITNC-1.0 (MIT + NO CLAUDE) © Nerdy Prince — [GitHub](https://github.com/Nerdy-Prince) · [X @Nerdy_Prince1](https://x.com/Nerdy_Prince1)

---

<!-- np-star -->
## ⭐ Like this project?

If this project was useful to you, please consider leaving a **⭐ star** on GitHub.
It costs you nothing, but it helps the project get discovered by others who need it —
and it's a big motivation for me to keep improving it.

- ⭐ **Star on GitHub:** [https://github.com/Nerdy-Prince/nerdy-prince-2fa](https://github.com/Nerdy-Prince/nerdy-prince-2fa)
- 🐦 **Follow on X:** [@Nerdy_Prince1](https://x.com/Nerdy_Prince1)
- 💻 **More of my projects:** [github.com/Nerdy-Prince](https://github.com/Nerdy-Prince)

