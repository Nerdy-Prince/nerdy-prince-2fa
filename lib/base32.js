// Nerdy Prince 2FA — RFC 4648 base32 (no padding required on decode).
// Used for TOTP shared secrets. Decode is strict enough to reject garbage but
// tolerant of the human formatting Google/Authy show (spaces, dashes, lower case).

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const LOOKUP = (() => {
  const t = new Int16Array(256).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) t[ALPHABET.charCodeAt(i)] = i;
  // tolerate lower case
  for (let i = 0; i < ALPHABET.length; i++) t[ALPHABET.toLowerCase().charCodeAt(i)] = i;
  return t;
})();

/** Normalise a user-entered secret: strip everything that is not base32. */
export function normalize(secret) {
  if (typeof secret !== 'string') return '';
  return secret.replace(/[\s\-_]/g, '').replace(/=+$/g, '').toUpperCase();
}

/**
 * Decode a base32 string to a Uint8Array.
 * @param {string} secret
 * @returns {Uint8Array}
 */
export function decode(secret) {
  const s = normalize(secret);
  if (s.length === 0) throw new Error('empty base32 secret');
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const v = LOOKUP[s.charCodeAt(i)];
    if (v < 0) throw new Error(`invalid base32 character "${s[i]}"`);
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  // Leftover bits must be zero padding.
  if (bits >= 5) throw new Error('invalid base32 length');
  if (bits > 0 && ((value << (8 - bits)) & 0xff) !== 0) {
    throw new Error('non-zero base32 padding bits');
  }
  return new Uint8Array(out);
}

/**
 * Encode a Uint8Array to an unpadded base32 string.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Best-effort check without throwing. */
export function isValid(secret) {
  try {
    const b = decode(secret);
    return b.length > 0;
  } catch {
    return false;
  }
}

/** Format for display in groups of four: "ABCD EFGH IJKL". */
export function pretty(secret) {
  return normalize(secret).replace(/(.{4})/g, '$1 ').trim();
}
