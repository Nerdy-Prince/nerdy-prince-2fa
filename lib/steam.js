// Nerdy Prince 2FA — Steam Guard mobile authenticator codes.
// Steam uses a 5-character code from a custom alphabet over HMAC-SHA1 of the
// base64-encoded shared_secret. Reference implementation (widely documented):
//   alphabet = "23456789BCDFGHJKMNPQRTVWXY"; take HMAC-SHA1(step), dynamic
//   offset into the 20-byte digest, then repeatedly divmod by 26.

import { fromB64 } from './crypto.js';

export const STEAM_ALPHABET = '23456789BCDFGHJKMNPQRTVWXY';
export const STEAM_PERIOD = 30;
export const STEAM_DIGITS = 5;

const subtle = () => globalThis.crypto.subtle;

function counterBytes(step) {
  const b = new Uint8Array(8);
  let n = step;
  for (let i = 7; i >= 0; i--) {
    b[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return b;
}

/** Decode a tolerant base64 shared_secret to bytes. */
export function decodeSharedSecret(secret) {
  return fromB64(String(secret).replace(/\s+/g, ''));
}

/**
 * Generate a Steam Guard code.
 * @param {string} secret base64-encoded shared_secret
 */
export async function steamCode(secret, opts = {}) {
  const period = opts.period > 0 ? Number(opts.period) : STEAM_PERIOD;
  const now = typeof opts.timestamp === 'number' ? opts.timestamp : Date.now();
  const seconds = Math.floor(now / 1000);
  const step = Math.floor(seconds / period);
  const keyBytes = opts.secretBytes || decodeSharedSecret(secret);
  const key = await subtle().importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await subtle().sign('HMAC', key, counterBytes(step)));
  const offset = mac[19] & 0x0f;
  let n =
    ((mac[offset] & 0x7f) << 24) | ((mac[offset + 1] & 0xff) << 16) | ((mac[offset + 2] & 0xff) << 8) | (mac[offset + 3] & 0xff);
  let code = '';
  for (let i = 0; i < STEAM_DIGITS; i++) {
    code += STEAM_ALPHABET[n % 26];
    n = Math.floor(n / 26);
  }
  const elapsed = seconds - step * period;
  return { code, remaining: period - elapsed, period, progress: elapsed / period, counter: step };
}

export function formatSteamCode(code) {
  return String(code || '').replace(/(.{2})(.{3})/, '$1 $2');
}
