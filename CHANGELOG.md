# Changelog

All notable changes to **Nerdy Prince 2FA** are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/); this project
adheres to [Semantic Versioning](https://semver.org/).

## [1.1.0] — 2026-12-08

### Added
- **Scan the QR code from the current Chrome tab** — right‑click → *Scan this page
  for a 2FA QR code*, the toolbar scan button, or the *Scan page* tab in Add
  account. Reads the page's own `<img>`/`<canvas>` or the visible screen, decoded
  locally (jsQR). Also: **upload a QR image** and a **webcam Camera** tab.
- **Steam Guard** support: base64 `shared_secret`, 5‑character codes
  (`otpauth://…?steam=1` or a Steam setup link).
- Clear, specific errors when a pasted value can't be read (web link, OTP code,
  truncated Google Authenticator export, invalid base32).

### Changed
- `activeTab` permission added for page QR capture (visible tab only, on demand).

### Security
- Vault format unchanged → existing vaults open with the same master password.
- Fixed extension id unchanged; still zero network requests.

## [1.0.0] — 2026-12-08

First public release — a private, zero-knowledge 2FA authenticator.

### Added
- **Encrypted vault**: AES-256-GCM sealed with a PBKDF2-SHA256 (600k iterations)
  key derived from a master password. Nothing secret is ever written in the clear.
- **TOTP/HOTP** per RFC 6238 / RFC 4226 (SHA-1/256/512, 6/8 digits, custom period).
- **Add accounts** by pasting an `otpauth://` link, scanning a QR with the webcam
  (decoded locally via jsQR), typing a secret, or importing a Google Authenticator
  `otpauth-migration://` export.
- **In-page autofill chip**: focus any one-time-code field and one click fills the
  matching account's current code (never while locked, never automatic).
- **Side panel + popup + full options page**, groups, search, and copy-to-clipboard
  with an auto-clearing clipboard.
- **Auto-lock** on inactivity, manual lock, code masking, recovery codes,
  per-account verify tool, and password-gated JSON backup/restore.
- **No network access, no telemetry, no remote code**; strict MV3 CSP; minimal
  permissions.

### Security
- Tamper-evident storage (GCM auth tag) — a corrupted/edited vault fails to open.
- Wrong-password and tamper tests in the suite.
- Length-independent handling; secrets revealed only on explicit request.
