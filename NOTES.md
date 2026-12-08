# Nerdy Prince 2FA — Engineering Notes (for future me)

Private 2FA authenticator (MV3 extension) + side panel. v1.0.0.

## The golden rule
**Zero network. Zero cloud. The master password is never stored, and the vault is
never written in the clear.** If a change would break any of these, don't merge it.

## Layout
- `lib/` — pure, DOM-free logic (unit-tested in Node):
  - `base32.js`  RFC 4648 base32 (tolerant decoder).
  - `totp.js`    HOTP/TOTP over WebCrypto.
  - `uri.js`     otpauth:// + Google `otpauth-migration://` protobuf parsing.
  - `crypto.js`  PBKDF2 deriveKey + AES-256-GCM seal/open (AAD-bound), b64.
  - `store.js`   storage adapter (chrome.storage.local/session, or memory for tests).
  - `vault.js`   the Vault class: lifecycle, accounts, codes, backup codes, export.
- `background.js` — the ONLY place secrets live at runtime. Long-lived port + one-shot
  messaging router. Holds the derived key in memory; re-locks on idle via alarms.
- `ui/` — app shell shared by popup + side panel (`app.js`), theme, qr, scan, options.
- `content.js` — isolated-world in-page chip (asks the SW for matching candidates).
- `vendor/` — pinned jsQR + qrcode-generator, wrapped as ESM in `*-esm.js`.

## Protocol gotcha (learned the hard way)
The port request/response correlation field is **`rid`**, NOT `id`. Payloads carry
their own `id` (account ids) and previously clobbered the correlation id, which made
`accounts.uri` (and anything with an `id` payload) silently hang. Keep them separate.

## Chrome gotchas
- MV3 side panel needs Chrome ≥ 116.
- Content scripts can't `import` ES modules directly → `content.js` is a classic IIFE.
- No `eval`/remote code (CSP). All decoders are vendored and bundled.
- WebCrypto `subtle` works in the SW, extension pages, and Node ≥ 20 (tests).

## Tests
- `node tests/core.test.js` → 42 unit (RFC 4226/6238 vectors, Steam Guard, crypto, vault).
- `node tests/e2e/run.mjs` → 26 in real Chromium (vault create/unlock/lock, add,
  copy, QR render **+ decode round-trip**, autofill chip fill, **scan QR from a
  page**, Steam import, lock gating, no-leak).
- `node tests/e2e/shots.mjs` → screenshots into `docs/`.

## Page QR scanning (v1.1.0)
- `content.js` (classic script) + `vendor/jsqr.umd.js` (listed first in the manifest)
  provide the in-page scanner: it decodes the page's own `<img>`/`<canvas>` first,
  then the visible tab via `chrome.tabs.captureVisibleTab` (needs `activeTab`).
- Trigger paths: context menu *Scan this page for a 2FA QR code*, the toolbar scan
  button, the popup *Add → Scan page* tab. Content script also answers
  `np2fa:ping` with its own `location.href` (the SW can't read tab URLs without the
  `tabs` permission — we deliberately don't request it).
- Chunking gotcha: MV3 cannot grant `tabs`/`scripting` implicitly; we use only
  `activeTab` and never request all-sites access.

## Browsers
- Browsers: CFT at `~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`.
  Chrome ≥137 ignores `--load-extension`; use CFT/Chromium.

## Packaging & install
- `manifest.json` carries a fixed RSA `key` → stable extension id
  **`bkpblmkodebempghccgllmjjgkgpmjfb`** (verified by launching with the key present).
- `scripts/install.sh link|package|pin|shortcut`:
  - `shortcut` installs a desktop launcher that opens the popup directly in a
    dedicated dev profile (`~/.config/nerdy-prince-2fa-dev`), leaving the user's
    main Chrome/profile untouched.
- `dist/nerdy-prince-2fa-v1.0.0.zip` is the self-contained unpacked-extension bundle
  (verified: every manifest-referenced file is present).

## Release flow
1. Bump `package.json` + `manifest.json` version.
2. Add a `CHANGELOG.md` entry + `docs/RELEASE_NOTES_vX.md`.
3. Commit, tag `vX`, push, `gh release create vX dist/<zip> --notes-file …`.

## Roadmap ideas (not done)
- Argon2id KDF once a wasm/lib is vendored (currently PBKDF2 only).
- Encrypted (re-importable) backup format instead of plaintext JSON.
- Optional WebAuthn/passkey gate to unlock.
- Steam guard (base64 + alphanumeric) special-case.
