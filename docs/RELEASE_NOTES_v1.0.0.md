# Nerdy Prince 2FA v1.0.0 🔐

Your own **private, zero-knowledge two-factor authenticator** — no cloud, no
telemetry, no remote code. Everything runs offline on your machine.

## Download

Grab **`nerdy-prince-2fa-v1.0.0.zip`** below, unzip it, then:

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the unzipped folder.
3. Pin the **NP** icon. Done — no build step.

Works on Chrome, Edge, Brave and any Chromium ≥ 116.

## What's inside

- 🔒 **AES-256-GCM encrypted vault**, key derived from your master password with
  PBKDF2-SHA256 (600,000 iterations). Secrets are never stored in the clear.
- 🔑 **Standard TOTP/HOTP** (RFC 6238 / 4226) — SHA-1/256/512, 6/8 digits, custom
  period. Works with GitHub, Google, Steam, banks, everything.
- 📷 **Add by QR** — paste a link, **scan a QR with your webcam** (decoded locally),
  type a secret, or import a **Google Authenticator** export.
- 📋 **One-click copy** with an **auto-clearing clipboard**.
- 🧩 **In-page autofill chip** — focus any one-time-code field on any site and fill
  the right code in one click. Never auto-fills, never fires while locked.
- 🗂️ **Groups**, search, side panel + popup, verify tool, recovery codes.
- 🛡️ **Auto-lock on inactivity**, manual lock, optional code masking.
- 🗒️ **Password-gated JSON backup & restore**, merge on import.
- **Zero network requests.** Minimal permissions. Strict MV3 CSP.

## Verified

- 33 core unit tests (RFC 4226/6238 vectors, crypto seal/open, vault lifecycle).
- 20 end-to-end tests in real Chromium (create/unlock/lock, add, copy,
  QR render **→ decode round-trip**, autofill fill, locked-gating, no plaintext leak).

## Honest limitations

- **No recovery by design** — forget the master password and the vault is gone.
  Keep a JSON backup offline.
- PBKDF2 (not Argon2id) — a future upgrade.
- The JSON backup is plaintext; the vault on disk is always encrypted.

---

MIT © [Nerdy Prince](https://github.com/Nerdy-Prince) · [@Nerdy_Prince1](https://x.com/Nerdy_Prince1)
