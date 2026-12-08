// Nerdy Prince 2FA — otpauth:// URI parsing + Google Authenticator migration payloads.

import * as base32 from './base32.js';
import { normalizeAlgorithm, DEFAULT_PERIOD, DEFAULT_DIGITS } from './totp.js';

/**
 * Parse a single otpauth:// URI.
 * Handles standard TOTP/HOTP *and* Steam Guard (base64 shared_secret).
 * @returns {{type:string,issuer:string,account:string,secret:string,algorithm:string,digits:number,period:number,steam?:boolean}}
 */
export function parseOtpauth(uri) {
  const raw = String(uri || '').trim();
  if (!/^otpauth(-migration)?:\/\//i.test(raw)) throw new Error('not an otpauth:// URI');
  const u = new URL(raw);
  const type = (u.hostname || u.pathname.replace(/^\/+/, '').split('/')[0] || 'totp').toLowerCase();
  const label = decodeURIComponent(u.pathname.replace(/^\/+/, '').split('/')[0] || '');
  const params = u.searchParams;

  let issuer = params.get('issuer') || '';
  let account = label;
  const sep = label.indexOf(':');
  if (sep >= 0) {
    if (!issuer) issuer = label.slice(0, sep).trim();
    account = label.slice(sep + 1).trim();
  }

  const rawSecret = (params.get('secret') || '').replace(/\s+/g, '');
  if (!rawSecret) throw new Error('this setup link has no secret key in it');

  // ---- Steam Guard: base64 shared_secret, 5-char code ----
  const looksSteam =
    params.get('steam') === '1' ||
    params.get('encoder') === 'steam' ||
    (/^steam$/i.test(issuer.trim()) && !base32.isValid(base32.normalize(rawSecret)));
  if (looksSteam) {
    return {
      type: 'steam',
      issuer: issuer || 'Steam',
      account: account || issuer || 'Steam account',
      secret: rawSecret,
      algorithm: 'SHA-1',
      digits: 5,
      period: 30,
      steam: true,
    };
  }

  const secret = base32.normalize(rawSecret);
  if (!base32.isValid(secret)) {
    throw new Error(
      'the secret is not valid base32 — copy the whole link, or use “Scan QR”. (If this is a Steam code, its secret is base64 and needs the Steam setup link.)'
    );
  }

  let digits = parseInt(params.get('digits') || '', 10);
  if (!Number.isFinite(digits) || digits < 6 || digits > 10) digits = DEFAULT_DIGITS;
  let period = parseInt(params.get('period') || '', 10);
  if (!Number.isFinite(period) || period <= 0 || period > 3600) period = DEFAULT_PERIOD;

  return {
    type: type === 'hotp' ? 'hotp' : 'totp',
    issuer: issuer || '',
    account: account || issuer || 'Account',
    secret,
    algorithm: normalizeAlgorithm(params.get('algorithm') || 'SHA1'),
    digits,
    period,
  };
}

/** Pull every otpauth:// URI out of an arbitrary blob of text. */
export function extractOtpauthURIs(text) {
  const out = [];
  const re = /otpauth:\/\/[^\s"'<>\\)]+/gi;
  let m;
  while ((m = re.exec(String(text || '')))) {
    out.push(m[0].replace(/&amp;/g, '&'));
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Google Authenticator "otpauth-migration://offline?data=..." export
 * Protobuf schema (MigrationPayload):
 *   message OtpParameters { bytes secret=1; string name=2; string issuer=3;
 *     enum Algorithm {ALGO_TYPE_UNSPECIFIED=0;SHA1=1;SHA256=2;SHA512=3;MD5=4;} Algorithm algorithm=4;
 *     enum DigitCount {DIGIT_COUNT_UNSPECIFIED=0;SIX=1;EIGHT=2;} DigitCount digits=5;
 *     enum OtpType {OTP_TYPE_UNSPECIFIED=0;HOTP=1;TOTP=2;} OtpType type=6; int64 counter=7; }
 *   message MigrationPayload { repeated OtpParameters otp_parameters=1; int32 version=2; ... }
 * ------------------------------------------------------------------ */

function readVarint(buf, pos) {
  let result = 0;
  let shift = 0;
  let b;
  do {
    if (pos >= buf.length) throw new Error('truncated varint');
    b = buf[pos++];
    result += (b & 0x7f) * 2 ** shift;
    shift += 7;
  } while (b & 0x80);
  return [result, pos];
}

function decodeOtpParameters(buf) {
  let pos = 0;
  const out = { algorithm: 'SHA-1', digits: DEFAULT_DIGITS, period: DEFAULT_PERIOD, type: 'totp', counter: 0 };
  while (pos < buf.length) {
    let key;
    [key, pos] = readVarint(buf, pos);
    const field = key >> 3;
    const wire = key & 7;
    if (wire === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      const chunk = buf.subarray(pos, pos + len);
      pos += len;
      if (field === 1) out.secretBuffer = chunk;
      else if (field === 2) out.account = new TextDecoder().decode(chunk);
      else if (field === 3) out.issuer = new TextDecoder().decode(chunk);
    } else if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      if (field === 4) out.algorithm = { 1: 'SHA-1', 2: 'SHA-256', 3: 'SHA-512', 4: 'MD5' }[v] || 'SHA-1';
      else if (field === 5) out.digits = v === 2 ? 8 : 6;
      else if (field === 6) out.type = v === 1 ? 'hotp' : 'totp';
      else if (field === 7) out.counter = v;
    } else {
      throw new Error('unsupported protobuf wire type');
    }
  }
  return out;
}

/**
 * Decode a Google Authenticator export payload.
 * @param {string} data base64 (base64url) `data` query parameter
 * @returns {Array} accounts
 */
export function parseMigration(data) {
  const b64 = String(data || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);

  const accounts = [];
  let pos = 0;
  while (pos < buf.length) {
    let key;
    [key, pos] = readVarint(buf, pos);
    const field = key >> 3;
    const wire = key & 7;
    if (wire === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      const chunk = buf.subarray(pos, pos + len);
      pos += len;
      if (field === 1) {
        const p = decodeOtpParameters(chunk);
        if (p.secretBuffer && p.secretBuffer.length) {
          accounts.push({
            type: p.type,
            issuer: p.issuer || '',
            account: p.account || p.issuer || 'Account',
            secret: base32.encode(p.secretBuffer),
            algorithm: normalizeAlgorithm(p.algorithm),
            digits: p.digits,
            period: p.period,
            counter: p.counter || 0,
          });
        }
      }
    } else if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
    } else {
      throw new Error('unsupported migration wire type');
    }
  }
  return accounts;
}

/** Parse any of: otpauth URI, migration export, or bare base32 secret. */
export function parseAny(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('nothing to add — paste a setup link, a secret, or scan a QR code');

  if (/^otpauth-migration:\/\//i.test(text)) {
    const m = text.match(/[?&]data=([^&]+)/);
    if (!m) throw new Error('this Google Authenticator export link is truncated (no data). Re-export and copy the whole link.');
    const accounts = parseMigration(decodeURIComponent(m[1]));
    if (accounts.length === 0) {
      throw new Error('the Google Authenticator export decoded to zero accounts — the link was probably cut off. Copy the complete link.');
    }
    return accounts;
  }

  if (/^otpauth:\/\//i.test(text)) return [parseOtpauth(text)];

  const uris = extractOtpauthURIs(text);
  if (uris.length) return uris.map(parseOtpauth);

  const secret = base32.normalize(text);
  if (secret && base32.isValid(secret) && secret.length >= 8) {
    return [{ type: 'totp', issuer: '', account: 'Imported account', secret, algorithm: 'SHA-1', digits: 6, period: 30 }];
  }

  // Specific, actionable messages instead of one vague error.
  if (/^\d{4,9}$/.test(text)) throw new Error('that looks like a one-time code, not a setup key. Paste the secret shown next to the QR code (letters + digits), or scan the QR.');
  if (/^https?:\/\//i.test(text)) throw new Error('that is a normal web link, not a 2FA setup link. Look for a link that starts with otpauth://, or scan the QR code.');
  throw new Error('could not read that as a 2FA setup. Paste the whole otpauth:// link, the base32 secret, or use Scan QR.');
}
