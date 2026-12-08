# Nerdy Prince 2FA v1.1.0 🔐

Two fixes you asked for, plus Steam Guard support.

## ✨ New — scan the QR code from the Chrome page
You no longer need a webcam. **Right‑click anywhere on a page → “Scan this page
for a 2FA QR code”** (or use the new **scan** button in the toolbar / the
*Scan page* tab in **Add account**). It reads the QR shown on the tab you are on
— from the page's own `<img>`/`<canvas>` if present, otherwise from the visible
screen — **decoded entirely inside your browser**. Nothing is uploaded, and it
only ever captures the tab you are actively using.

Also added: **Upload a QR image** (a screenshot of the code) and a webcam
*Camera* tab, so there are four ways to add an account now.

## 🛠️ Fixed — importing no longer fails silently
Every pasted input is now parsed strictly and *explained* if it can't be read:

- a normal web link → “that is a normal web link, not a 2FA setup link…”. 
- a 6‑digit number → “that looks like a one‑time code, not a setup key…”.
- a cut‑off Google Authenticator export → tells you it's truncated.
- invalid base32 → tells you to copy the whole link or scan the QR.

If you tried before and got an error, it was most likely a **truncated
`otpauth://` link** or a **Steam** secret (which is base64, not base32) — both now
work or are clearly explained.

## 🎮 New — Steam Guard
Steam's mobile authenticator uses a base64 shared_secret and 5‑character codes.
Paste Steam's `otpauth://` link (or a `steam=1` link) and it just works; the vault
stores it as a Steam account and shows the right 5‑char code.

## 🔒 Security — unchanged and stronger
- The vault format is **identical** to v1.0.0, so your existing vault (and its
  master password) keeps working after the update.
- Added only `activeTab` — used solely to read the QR from the tab you're on when
  you ask. Still **zero network requests**.
- The fixed extension **id is unchanged** (`bkpblmkodebempghccgllmjjgkgpmjfb`).

## ✅ Verified
- **42** core unit tests (RFC 4226/6238 vectors, Steam Guard, crypto, vault).
- **26** end‑to‑end tests in real Chromium — including scanning a QR from a page,
  filling an autofill chip, and confirming the on‑disk vault never leaks a secret.

---

MIT © [Nerdy Prince](https://github.com/Nerdy-Prince) · [@Nerdy_Prince1](https://x.com/Nerdy_Prince1)
