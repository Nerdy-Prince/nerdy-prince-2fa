// Nerdy Prince 2FA — HOTP / TOTP (RFC 4226 / RFC 6238) on top of WebCrypto.
// Works in the extension service worker, extension pages and Node >= 20
// (globalThis.crypto.subtle).

import * as base32 from './base32.js';

export const DEFAULT_PERIOD = 30;
export const DEFAULT_DIGITS = 6;
export const DEFAULT_ALGORITHM = 'SHA-1';

const ALGORITHMS = { 'SHA-1': 'SHA-1', SHA1: 'SHA-1', 'SHA-256': 'SHA-256', SHA256: 'SHA-256', 'SHA-512': 'SHA-512', SHA512: 'SHA-512' };

export function normalizeAlgorithm(a) {
  const key = String(a || '').toUpperCase().replace(/_/g, '-');
  return ALGORITHMS[a] || ALGORITHMS[key] || DEFAULT_ALGORITHM;
}

function subtle() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error('WebCrypto unavailable');
  return c.subtle;
}

/** 8-byte big-endian counter. */
function counterBytes(counter) {
  const buf = new Uint8Array(8);
  let n = Number(counter);
  for (let i = 7; i >= 0; i--) {
    buf[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return buf;
}

/**
 * HOTP (RFC 4226).
 * @returns {Promise<string>} zero-padded code
 */
export async function hotp(secretBytes, counter, { digits = DEFAULT_DIGITS, algorithm = DEFAULT_ALGORITHM } = {}) {
  const key = await subtle().importKey('raw', secretBytes, { name: 'HMAC', hash: normalizeAlgorithm(algorithm) }, false, ['sign']);
  const mac = new Uint8Array(await subtle().sign('HMAC', key, counterBytes(counter)));
  const offset = mac[mac.length - 1] & 0x0f;
  const bin =
    ((mac[offset] & 0x7f) << 24) | ((mac[offset + 1] & 0xff) << 16) | ((mac[offset + 2] & 0xff) << 8) | (mac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(bin % mod).padStart(digits, '0');
}

/**
 * TOTP (RFC 6238).
 * @param {string} secret base32 shared secret
 * @param {object} [opts]
 * @returns {Promise<{code:string, remaining:number, period:number, counter:number, progress:number}>}
 */
export async function totp(secret, opts = {}) {
  const period = opts.period > 0 ? Number(opts.period) : DEFAULT_PERIOD;
  const digits = opts.digits > 0 ? Number(opts.digits) : DEFAULT_DIGITS;
  const algorithm = normalizeAlgorithm(opts.algorithm);
  const now = typeof opts.timestamp === 'number' ? opts.timestamp : Date.now();
  const seconds = Math.floor(now / 1000);
  const counter = Math.floor(seconds / period);
  const bytes = opts.secretBytes || base32.decode(secret);
  const code = await hotp(bytes, counter, { digits, algorithm });
  const elapsed = seconds - counter * period;
  const remaining = period - elapsed;
  return { code, remaining, period, counter, progress: elapsed / period };
}

/** Verify a submitted code, tolerating +/- `window` time steps (clock skew). */
export async function verify(secret, code, opts = {}) {
  const window = opts.window ?? 1;
  const now = typeof opts.timestamp === 'number' ? opts.timestamp : Date.now();
  const period = opts.period > 0 ? Number(opts.period) : DEFAULT_PERIOD;
  const target = String(code).replace(/\D/g, '');
  const bytes = opts.secretBytes || base32.decode(secret);
  for (let drift = -window; drift <= window; drift++) {
    const at = now + drift * period * 1000;
    const r = await totp(secret, { ...opts, timestamp: at, secretBytes: bytes });
    if (constantTimeEqual(r.code, target)) return true;
  }
  return false;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Build an otpauth:// URI for an account. */
export function otpauthURI({ type = 'totp', issuer = '', account = '', secret, algorithm, digits, period }) {
  const label = issuer ? `${issuer}:${account}` : account;
  const p = new URLSearchParams();

  // Steam Guard: the shared_secret is base64 and the code is 5 chars.
  if (type === 'steam') {
    p.set('secret', String(secret).replace(/\s+/g, ''));
    p.set('steam', '1');
    if (issuer) p.set('issuer', issuer);
    return `otpauth://totp/${encodeURIComponent(label)}?${p.toString()}`;
  }

  const algo = normalizeAlgorithm(algorithm);
  p.set('secret', base32.normalize(secret));
  if (issuer) p.set('issuer', issuer);
  if (algo !== 'SHA-1') p.set('algorithm', algo.replace('-', ''));
  if (digits && Number(digits) !== DEFAULT_DIGITS) p.set('digits', String(digits));
  if (period && Number(period) !== DEFAULT_PERIOD) p.set('period', String(period));
  return `otpauth://${type}/${encodeURIComponent(label)}?${p.toString()}`;
}
