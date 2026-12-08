// Nerdy Prince 2FA — vault cryptography (AES-256-GCM + PBKDF2 / Argon-free WebCrypto).
//
// Design notes (threat model):
//  * The vault is NEVER stored in the clear. It is always AES-256-GCM sealed with a
//    key derived from the master password (PBKDF2-SHA256, high iteration count).
//  * The derived key lives only in memory for the unlocked session. There is no
//    "remember my password" persistence — only an optional memory-only session
//    unlock (chrome.storage.session) that dies when the browser closes.
//  * Every seal uses a fresh 96-bit random IV. AAD binds the ciphertext to the
//    vault header so an attacker cannot swap the KDF parameters.

const subtle = () => {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error('WebCrypto unavailable');
  return c.subtle;
};

export const KDF = {
  PBKDF2_SHA256: 'PBKDF2-SHA256',
  PBKDF2_SHA512: 'PBKDF2-SHA512',
};

// OWASP-recommended floor (2023+) for PBKDF2-HMAC-SHA256.
export const MIN_ITERATIONS = 310000;
export const DEFAULT_ITERATIONS = 600000;

export function randomBytes(n = 32) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

/* ------------------------------ base64 ------------------------------ */

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function utf8(str) {
  return new TextEncoder().encode(str);
}

export function fromUtf8(bytes) {
  return new TextDecoder().decode(bytes);
}

/* ------------------------------ KDF ------------------------------ */

/**
 * Derive an AES-GCM CryptoKey from a password.
 * @param {string} password
 * @param {Uint8Array} salt
 * @param {object} [opts]
 */
export async function deriveKey(password, salt, opts = {}) {
  const iterations = Math.max(MIN_ITERATIONS, opts.iterations || DEFAULT_ITERATIONS);
  const algorithm = opts.algorithm === KDF.PBKDF2_SHA512 || opts.algorithm === 'PBKDF2-SHA512' ? 'SHA-512' : 'SHA-256';
  const base = await subtle().importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: algorithm },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/* ------------------------------ seal / open ------------------------------ */

/**
 * Seal arbitrary JSON-serialisable data.
 * @param {CryptoKey} key
 * @param {any} data
 * @param {string} [aad]
 * @returns {Promise<{v:number,iv:string,ct:string}>}
 */
export async function seal(key, data, aad = 'np2fa-vault') {
  const iv = randomBytes(12);
  const pt = utf8(JSON.stringify(data));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: 128 }, key, pt);
  return { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

/**
 * Open a sealed blob. Throws on tampered data or wrong key.
 */
export async function open(key, blob, aad = 'np2fa-vault') {
  if (!blob || !blob.iv || !blob.ct) throw new Error('malformed vault blob');
  const iv = fromB64(blob.iv);
  const ct = fromB64(blob.ct);
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: 128 }, key, ct);
  return JSON.parse(fromUtf8(new Uint8Array(pt)));
}

/* ------------------------------ password policy ------------------------------ */

/**
 * Score a master password (0..4). This is guidance only; the hard minimum is
 * enforced separately so we never lock the user out with an impossible rule.
 */
export function passwordStrength(pw) {
  const s = String(pw || '');
  if (!s) return { score: 0, label: 'empty', ok: false };
  if (s.length < 8) return { score: 1, label: 'too short', ok: false };
  let classes = 0;
  if (/[a-z]/.test(s)) classes++;
  if (/[A-Z]/.test(s)) classes++;
  if (/[0-9]/.test(s)) classes++;
  if (/[^A-Za-z0-9]/.test(s)) classes++;
  let score = Math.min(4, 1 + classes + (s.length >= 16 ? 1 : 0) + (s.length >= 24 ? 1 : 0));
  score = Math.max(1, Math.min(4, score));
  const labels = ['empty', 'weak', 'fair', 'good', 'strong'];
  return { score, label: labels[score], ok: s.length >= 8 && score >= 2 };
}
