// Nerdy Prince 2FA — the vault: the single source of truth for accounts.
// Pure logic, no DOM. Runs in the service worker, the options page and tests.

import * as b32 from './base32.js';
import * as U from './uri.js';
import * as C from './crypto.js';
import { totp, otpauthURI, verify as verifyCode } from './totp.js';
import { steamCode } from './steam.js';
import { createStore } from './store.js';

export const VAULT_KEY = 'np2fa.vault';
export const SETTINGS_KEY = 'np2fa.settings';
export const SESSION_KEY = 'np2fa.session';
const HEADER_AAD = 'np2fa-vault-v1';

export const DEFAULT_SETTINGS = {
  autoLockMinutes: 5, // 0 = never (only when browser closes)
  codeMasking: false, // true = hide codes until hover, for shoulder-surfing
  hideCodesByDefault: false,
  clipboardClearSeconds: 30,
  maxClipboardCopies: 0, // 0 = unlimited; N = warn after N copies per code
  lockOnFocusLoss: false,
  faviconFetch: false, // privacy: off by default
  requirePasswordForExport: true,
};

function now() {
  return Date.now();
}

/** Represents a decrypted account inside the vault. */
function normalizeAccount(a) {
  const type = a.type === 'hotp' ? 'hotp' : a.type === 'steam' ? 'steam' : 'totp';
  return {
    id: a.id,
    issuer: a.issuer || '',
    account: a.account || '',
    secret: type === 'steam' ? String(a.secret || '').replace(/\s+/g, '') : b32.normalize(a.secret),
    algorithm: a.algorithm || 'SHA-1',
    digits: a.digits || (type === 'steam' ? 5 : 6),
    period: a.period || 30,
    type,
    counter: a.counter || 0,
    group: a.group || 'Default',
    notes: a.notes || '',
    // Optional recovery/backup codes attached to this account.
    backupCodes: Array.isArray(a.backupCodes) ? a.backupCodes : [],
    createdAt: a.createdAt || now(),
    updatedAt: a.updatedAt || now(),
  };
}

let idCounter = 0;
export function newId() {
  const r = C.randomBytes(9);
  return Array.from(r, (x) => x.toString(16).padStart(2, '0')).join('') + (idCounter++).toString(36);
}

export class Vault {
  /**
   * @param {object} [opts]
   * @param {object} [opts.store] inject a store (tests)
   */
  constructor(opts = {}) {
    this.store = opts.store || createStore();
    this.key = null; // CryptoKey when unlocked
    this.accounts = [];
    this.settings = { ...DEFAULT_SETTINGS };
    this.lastActivity = now();
    this.clipCounts = new Map();
  }

  get isUnlocked() {
    return this.key !== null;
  }

  get isEmpty() {
    return this.accounts.length === 0;
  }

  /* --------------------------- lifecycle --------------------------- */

  /** Does an encrypted vault exist on disk? */
  async exists() {
    const blob = await this.store.read(VAULT_KEY);
    return !!(blob && blob.ct);
  }

  async loadSettings() {
    const s = await this.store.read(SETTINGS_KEY);
    this.settings = { ...DEFAULT_SETTINGS, ...(s || {}) };
    return this.settings;
  }

  async saveSettings(patch = {}) {
    this.settings = { ...this.settings, ...patch };
    await this.store.write(SETTINGS_KEY, this.settings);
    return this.settings;
  }

  /**
   * Create a brand-new vault. Overwrites any existing one.
   * @param {string} password
   */
  async create(password) {
    if (!password || password.length < 8) throw new Error('master password must be at least 8 characters');
    const salt = C.randomBytes(16);
    const iterations = C.DEFAULT_ITERATIONS;
    const key = await C.deriveKey(password, salt, { iterations });
    this.key = key;
    this.accounts = [];
    await this.store.write('np2fa.header', { v: 1, salt: C.toB64(salt), iterations, kdf: C.KDF.PBKDF2_SHA256, createdAt: now() });
    await this._persist();
    this.touch();
    return true;
  }

  /** Unlock an existing vault. */
  async unlock(password) {
    const header = await this.store.read('np2fa.header');
    const blob = await this.store.read(VAULT_KEY);
    if (!header || !blob) throw new Error('no vault on this device');
    const salt = C.fromB64(header.salt);
    const key = await C.deriveKey(password, salt, { iterations: header.iterations, algorithm: header.kdf });
    let data;
    try {
      data = await C.open(key, blob, HEADER_AAD);
    } catch {
      throw new Error('wrong master password');
    }
    this.key = key;
    this.accounts = (data.accounts || []).map(normalizeAccount);
    this.touch();
    return true;
  }

  /** Verify a password without keeping the vault unlocked. */
  async checkPassword(password) {
    const header = await this.store.read('np2fa.header');
    const blob = await this.store.read(VAULT_KEY);
    if (!header || !blob) return false;
    try {
      const key = await C.deriveKey(password, C.fromB64(header.salt), { iterations: header.iterations, algorithm: header.kdf });
      await C.open(key, blob, HEADER_AAD);
      return true;
    } catch {
      return false;
    }
  }

  lock() {
    this.key = null;
    this.accounts = [];
    this.clipCounts.clear();
  }

  touch() {
    this.lastActivity = now();
  }

  /** Auto-lock decision based on the last activity timestamp. */
  shouldAutoLock(at = now()) {
    const m = this.settings.autoLockMinutes;
    if (!this.isUnlocked || !m || m <= 0) return false;
    return at - this.lastActivity >= m * 60 * 1000;
  }

  async changePassword(oldPassword, newPassword) {
    if (!this.isUnlocked) throw new Error('locked');
    const ok = await this.checkPassword(oldPassword);
    if (!ok) throw new Error('current password is incorrect');
    if (!newPassword || newPassword.length < 8) throw new Error('new password must be at least 8 characters');
    const salt = C.randomBytes(16);
    const iterations = C.DEFAULT_ITERATIONS;
    this.key = await C.deriveKey(newPassword, salt, { iterations });
    await this.store.write('np2fa.header', { v: 1, salt: C.toB64(salt), iterations, kdf: C.KDF.PBKDF2_SHA256, createdAt: now() });
    await this._persist();
  }

  /* --------------------------- accounts --------------------------- */

  /** Add one or many parsed accounts. Returns the created records. */
  async add(records) {
    if (!this.isUnlocked) throw new Error('locked');
    const list = Array.isArray(records) ? records : [records];
    const created = [];
    for (const r of list) {
      const a = normalizeAccount({ ...r, id: r.id || newId() });
      this.accounts.push(a);
      created.push(a);
    }
    await this._persist();
    this.touch();
    return created;
  }

  async remove(id) {
    if (!this.isUnlocked) throw new Error('locked');
    const before = this.accounts.length;
    this.accounts = this.accounts.filter((a) => a.id !== id);
    if (this.accounts.length !== before) await this._persist();
    this.touch();
  }

  async update(id, patch) {
    if (!this.isUnlocked) throw new Error('locked');
    const a = this.accounts.find((x) => x.id === id);
    if (!a) throw new Error('account not found');
    Object.assign(a, patch, { updatedAt: now() });
    if (patch.secret) a.secret = a.type === 'steam' ? String(patch.secret).replace(/\s+/g, '') : b32.normalize(patch.secret);
    await this._persist();
    this.touch();
    return a;
  }

  /** Advance an HOTP counter after a code is used. */
  async bumpCounter(id) {
    const a = this.accounts.find((x) => x.id === id);
    if (a && a.type === 'hotp') {
      a.counter = (a.counter || 0) + 1;
      await this._persist();
    }
  }

  find(id) {
    return this.accounts.find((a) => a.id === id) || null;
  }

  search(query) {
    const q = String(query || '').toLowerCase().trim();
    if (!q) return [...this.accounts];
    return this.accounts.filter((a) => `${a.issuer} ${a.account} ${a.group}`.toLowerCase().includes(q));
  }

  groups() {
    const set = new Set(this.accounts.map((a) => a.group || 'Default'));
    return [...set];
  }

  /* --------------------------- codes --------------------------- */

  /** Generate the current code for an account (or all accounts). */
  async code(id, at) {
    const a = this.find(id);
    if (!a) throw new Error('account not found');
    if (a.type === 'steam') {
      return steamCode(a.secret, { timestamp: at, period: a.period });
    }
    const bytes = b32.decode(a.secret);
    if (a.type === 'hotp') {
      const { hotp } = await import('./totp.js');
      const code = await hotp(bytes, a.counter || 0, { digits: a.digits, algorithm: a.algorithm });
      return { code, remaining: null, period: null, progress: 0, counter: a.counter || 0 };
    }
    return totp(a.secret, { digits: a.digits, period: a.period, algorithm: a.algorithm, timestamp: at, secretBytes: bytes });
  }

  async allCodes(at) {
    const out = [];
    for (const a of this.accounts) {
      try {
        out.push({ id: a.id, ...(await this.code(a.id, at)) });
      } catch (e) {
        out.push({ id: a.id, error: String(e.message || e) });
      }
    }
    return out;
  }

  /** Compare a typed code against an account (used by the "verify" tool). */
  async verify(id, code, at) {
    const a = this.find(id);
    if (!a) return false;
    const nowMs = typeof at === 'number' ? at : Date.now();
    if (a.type === 'steam') {
      const target = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      for (let drift = -1; drift <= 1; drift++) {
        const r = await steamCode(a.secret, { timestamp: nowMs + drift * 30000, period: a.period });
        if (r.code === target) return true;
      }
      return false;
    }
    if (a.type === 'hotp') {
      const { hotp } = await import('./totp.js');
      const expect = await hotp(b32.decode(a.secret), a.counter || 0, { digits: a.digits, algorithm: a.algorithm });
      return expect === String(code).replace(/\D/g, '');
    }
    return verifyCode(a.secret, code, { digits: a.digits, period: a.period, algorithm: a.algorithm, timestamp: nowMs });
  }

  /* --------------------------- backup codes --------------------------- */

  /** Generate human-friendly one-time recovery codes for an account. */
  static generateBackupCodes(n = 8, groups = 2, groupLen = 5) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no confusable chars
    const codes = [];
    for (let i = 0; i < n; i++) {
      const bytes = C.randomBytes(groups * groupLen);
      let s = '';
      for (let g = 0; g < groups; g++) {
        for (let k = 0; k < groupLen; k++) s += alphabet[bytes[g * groupLen + k] % alphabet.length];
        if (g < groups - 1) s += '-';
      }
      codes.push(s);
    }
    return codes;
  }

  /* --------------------------- import / export --------------------------- */

  /** Build an otpauth URI for an account (for re-export / QR). */
  uriFor(id) {
    const a = this.find(id);
    if (!a) throw new Error('account not found');
    return otpauthURI({ ...a, type: a.type });
  }

  /** Parse anything the user pastes. */
  static parseImport(text) {
    return U.parseAny(text);
  }

  /** Decrypted JSON export of the vault (caller must warn the user). */
  exportJSON() {
    if (!this.isUnlocked) throw new Error('locked');
    return {
      app: 'Nerdy Prince 2FA',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: this.settings,
      accounts: this.accounts.map((a) => ({ ...a })),
    };
  }

  /** Re-encrypt the whole vault from an imported JSON object. */
  async importJSON(obj, { merge = true } = {}) {
    if (!this.isUnlocked) throw new Error('locked');
    const incoming = (obj.accounts || []).map(normalizeAccount);
    if (merge) {
      const seen = new Set(this.accounts.map((a) => `${a.issuer}|${a.account}|${a.secret}`));
      for (const a of incoming) {
        if (!seen.has(`${a.issuer}|${a.account}|${a.secret}`)) {
          a.id = a.id && !this.find(a.id) ? a.id : newId();
          this.accounts.push(a);
        }
      }
    } else {
      this.accounts = incoming;
    }
    await this._persist();
    this.touch();
    return this.accounts.length;
  }

  /* --------------------------- private --------------------------- */

  async _persist() {
    if (!this.key) throw new Error('locked');
    const blob = await C.seal(this.key, { accounts: this.accounts, savedAt: now() }, HEADER_AAD);
    await this.store.write(VAULT_KEY, blob);
  }
}

export { b32, U, C };
