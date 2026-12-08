// Nerdy Prince 2FA — core unit tests (Node). No browser required.
import assert from 'node:assert/strict';
import * as b32 from '../lib/base32.js';
import { hotp, totp, verify } from '../lib/totp.js';
import * as U from '../lib/uri.js';
import * as C from '../lib/crypto.js';
import * as store from '../lib/store.js';
import { steamCode, STEAM_ALPHABET } from '../lib/steam.js';
import { Vault } from '../lib/vault.js';

let passed = 0;
let failed = 0;
const only = process.argv[2];
async function test(name, fn) {
  if (only && !name.includes(only)) return;
  try {
    await fn();
    passed++;
    console.log(`  \u2713 ${name}`);
  } catch (e) {
    failed++;
    console.error(`  \u2717 ${name}\n      ${e.message}`);
  }
}

console.log('\nbase32');
await test('encode/decode round-trip', () => {
  const bytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x11]);
  assert.deepEqual(b32.decode(b32.encode(bytes)), bytes);
});
await test('known vector "hello"', () => {
  assert.equal(b32.encode(new TextEncoder().encode('hello')), 'NBSWY3DP');
});
await test('tolerates spaces, dashes and lower case', () => {
  assert.deepEqual(b32.decode('nb sw-y3 dp'), b32.decode('NBSWY3DP'));
});
await test('rejects invalid characters', () => {
  assert.throws(() => b32.decode('ABC1'));
});
await test('isValid', () => {
  assert.equal(b32.isValid('JBSWY3DPEHPK3PXP'), true);
  assert.equal(b32.isValid('!!'), false);
});

console.log('\nHOTP (RFC 4226 test vectors, SHA-1)');
const enc = new TextEncoder();
const RFC_SHA1 = enc.encode('12345678901234567890');
const RFC_SHA256 = enc.encode('12345678901234567890123456789012');
const RFC_SHA512 = enc.encode('1234567890123456789012345678901234567890123456789012345678901234');
await test('counter 0..9', async () => {
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
  for (let i = 0; i < expected.length; i++) {
    assert.equal(await hotp(RFC_SHA1, i), expected[i], `counter ${i}`);
  }
});

console.log('\nTOTP (RFC 6238 test vectors)');
await test('SHA-1 @ 59 -> 94287082', async () => {
  assert.equal((await totp(null, { timestamp: 59 * 1000, digits: 8, secretBytes: RFC_SHA1 })).code, '94287082');
});
await test('SHA-256 @ 59 -> 46119246', async () => {
  assert.equal((await totp(null, { timestamp: 59 * 1000, digits: 8, algorithm: 'SHA-256', secretBytes: RFC_SHA256 })).code, '46119246');
});
await test('SHA-512 @ 59 -> 90693936', async () => {
  assert.equal((await totp(null, { timestamp: 59 * 1000, digits: 8, algorithm: 'SHA-512', secretBytes: RFC_SHA512 })).code, '90693936');
});
await test('SHA-1 @ 1111111109 -> 07081804', async () => {
  assert.equal((await totp(null, { timestamp: 1111111109 * 1000, digits: 8, secretBytes: RFC_SHA1 })).code, '07081804');
});
await test('6-digit default + remaining window', async () => {
  const r = await totp(null, { timestamp: 59 * 1000, secretBytes: RFC_SHA1 });
  assert.equal(r.code, '287082');
  assert.equal(r.remaining, 1); // 59s -> step ends at 60s
  assert.equal(r.period, 30);
});
await test('verify tolerates ±1 step', async () => {
  const t = 1700000060000;
  const opts = { secretBytes: RFC_SHA1 };
  const r = await totp(null, { timestamp: t, ...opts });
  assert.equal(await verify(null, r.code, { timestamp: t, ...opts }), true);
  assert.equal(await verify(null, r.code, { timestamp: t + 30000, ...opts }), true);
  assert.equal(await verify(null, r.code, { timestamp: t + 120000, ...opts }), false);
  assert.equal(await verify(null, '000000', { timestamp: t, ...opts }), r.code === '000000');
});

console.log('\notpauth parsing');
await test('parses issuer:account label', () => {
  const a = U.parseOtpauth('otpauth://totp/GitHub:nerd%40x.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=60');
  assert.equal(a.issuer, 'GitHub');
  assert.equal(a.account, 'nerd@x.com');
  assert.equal(a.algorithm, 'SHA-256');
  assert.equal(a.digits, 8);
  assert.equal(a.period, 60);
});
await test('defaults are sane', () => {
  const a = U.parseOtpauth('otpauth://totp/acct?secret=JBSWY3DPEHPK3PXP');
  assert.equal(a.digits, 6);
  assert.equal(a.period, 30);
  assert.equal(a.algorithm, 'SHA-1');
});
await test('extracts URIs from a blob of text', () => {
  const uris = U.extractOtpauthURIs('scan this otpauth://totp/A?secret=JBSWY3DPEHPK3PXP thanks & otpauth://totp/B?secret=KRSXG5CTMVRXEZLU');
  assert.equal(uris.length, 2);
});
await test('bare base32 secret is accepted', () => {
  const [a] = U.parseAny('JBSW Y3DP EHPK 3PXP');
  assert.equal(a.secret, 'JBSWY3DPEHPK3PXP');
  assert.equal(a.issuer, '');
});
await test('migration payload decodes', () => {
  // Minimal hand-built MigrationPayload: one TOTP account, SHA1, 6 digits.
  // secret bytes = "Hello!\xde\xad\xbe\xef" (10 bytes) for a deterministic test.
  const secretBytes = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]);
  const enc = new TextEncoder();
  const parts = [];
  // field1 secret (bytes)
  parts.push(0x0a, secretBytes.length, ...secretBytes);
  // field2 name
  const name = enc.encode('me@np.dev');
  parts.push(0x12, name.length, ...name);
  // field3 issuer
  const issuer = enc.encode('NerdyPrince');
  parts.push(0x1a, issuer.length, ...issuer);
  // field4 algorithm = 1 (SHA1)
  parts.push(0x20, 0x01);
  // field5 digits = 1 (six)
  parts.push(0x28, 0x01);
  // field6 type = 2 (totp)
  parts.push(0x30, 0x02);
  const inner = new Uint8Array(parts);
  // field1 of MigrationPayload = otp_parameters (bytes)
  const payload = new Uint8Array([0x0a, inner.length, ...inner]);
  const b64 = Buffer.from(payload).toString('base64').replace(/=+$/, '');
  const accounts = U.parseMigration(b64);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].issuer, 'NerdyPrince');
  assert.equal(accounts[0].account, 'me@np.dev');
  assert.equal(accounts[0].algorithm, 'SHA-1');
  assert.deepEqual(b32.decode(accounts[0].secret), secretBytes);
});

console.log('\ncrypto seal/open');
await test('seal then open round-trip', async () => {
  const salt = C.randomBytes(16);
  const key = await C.deriveKey('correct horse battery staple', salt, { iterations: C.MIN_ITERATIONS });
  const blob = await C.seal(key, { hello: 'world', n: 42 });
  const out = await C.open(key, blob);
  assert.deepEqual(out, { hello: 'world', n: 42 });
});
await test('wrong key fails cleanly', async () => {
  const salt = C.randomBytes(16);
  const k1 = await C.deriveKey('password-one', salt, { iterations: C.MIN_ITERATIONS });
  const k2 = await C.deriveKey('password-two', salt, { iterations: C.MIN_ITERATIONS });
  const blob = await C.seal(k1, { x: 1 });
  await assert.rejects(() => C.open(k2, blob));
});
await test('tampered ciphertext is rejected (GCM auth)', async () => {
  const salt = C.randomBytes(16);
  const key = await C.deriveKey('pw', salt, { iterations: C.MIN_ITERATIONS });
  const blob = await C.seal(key, { x: 1 });
  const bytes = C.fromB64(blob.ct);
  bytes[0] ^= 0xff;
  blob.ct = C.toB64(bytes);
  await assert.rejects(() => C.open(key, blob));
});
await test('IV is fresh per seal', async () => {
  const salt = C.randomBytes(16);
  const key = await C.deriveKey('pw', salt, { iterations: C.MIN_ITERATIONS });
  const a = await C.seal(key, { x: 1 });
  const b = await C.seal(key, { x: 1 });
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
});
await test('password strength guidance', () => {
  assert.equal(C.passwordStrength('').ok, false);
  assert.equal(C.passwordStrength('short').ok, false);
  assert.equal(C.passwordStrength('Tr0ub4dor&3').ok, true);
  assert.equal(C.passwordStrength('Correct-Horse-Battery-Staple-42!').score, 4);
});

console.log('\nSteam Guard');
const STEAM_SECRET = 'cnOgv/KdpLoP6Nbh0GMkXkPXALQ=';
await test('steam code shape + alphabet', async () => {
  const r = await steamCode(STEAM_SECRET, { timestamp: 1700000000000 });
  assert.equal(r.code.length, 5);
  for (const ch of r.code) assert.ok(STEAM_ALPHABET.includes(ch), `bad char ${ch}`);
  assert.equal(r.period, 30);
});
await test('steam code is deterministic & time-stepped', async () => {
  const a = await steamCode(STEAM_SECRET, { timestamp: 1700000000000 });
  const b = await steamCode(STEAM_SECRET, { timestamp: 1700000000000 });
  const c = await steamCode(STEAM_SECRET, { timestamp: 1700000030000 });
  assert.equal(a.code, b.code);
  assert.notEqual(a.code, c.code);
});
await test('coarse byte-swap would change output (sanity)', async () => {
  const a = await steamCode(STEAM_SECRET, { timestamp: 1700000000000 });
  const b = await steamCode('AAAAAAAAAAAAAAAAAAAAAAAAAAA=', { timestamp: 1700000000000 });
  assert.notEqual(a.code, b.code);
});
await test('steam otpauth URI parses to a steam account', () => {
  const [a] = U.parseAny(`otpauth://totp/Steam:nerdprince?secret=${encodeURIComponent(STEAM_SECRET)}&issuer=Steam`);
  assert.equal(a.type, 'steam');
  assert.equal(a.issuer, 'Steam');
  assert.equal(a.secret, STEAM_SECRET);
});

console.log('\nimport diagnostics');
await test('plain web link gives a helpful error', () => {
  assert.throws(() => U.parseAny('https://example.com/x'), /not a 2FA setup link/);
});
await test('a 6-digit code is rejected with a hint', () => {
  assert.throws(() => U.parseAny('123456'), /one-time code/);
});
await test('truncated migration export explains itself', () => {
  assert.throws(() => U.parseAny('otpauth-migration://offline'), /truncated|no data/);
});
await test('base64 secret only accepted via the steam path', () => {
  assert.throws(() => U.parseOtpauth('otpauth://totp/X?secret=MTIzNDU2Nzg5MA=='), /base32/);
});

console.log('\nvault lifecycle');
const mkStore = () => store.createStore(store.memoryBackend());
await test('create + persist + unlock', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  assert.equal(await v.exists(), false);
  await v.create('master-password-1');
  assert.equal(await v.exists(), true);
  await v.add({ issuer: 'GitHub', account: 'me', secret: 'JBSWY3DPEHPK3PXP' });
  v.lock();
  const v2 = new Vault({ store: s });
  await v2.unlock('master-password-1');
  assert.equal(v2.accounts.length, 1);
  assert.equal(v2.find(v2.accounts[0].id).issuer, 'GitHub');
});
await test('wrong password rejected', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('right-password');
  v.lock();
  const v2 = new Vault({ store: s });
  await assert.rejects(() => v2.unlock('wrong-password'), /wrong master password/);
});
await test('code generation matches totp()', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  const [acc] = await v.add({ issuer: 'X', account: 'y', secret: 'JBSWY3DPEHPK3PXP' });
  const t = 1700000000000;
  const direct = await totp('JBSWY3DPEHPK3PXP', { timestamp: t });
  const viaVault = await v.code(acc.id, t);
  assert.equal(viaVault.code, direct.code);
});
await test('verify accepts current & adjacent codes', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  const [acc] = await v.add({ secret: 'JBSWY3DPEHPK3PXP' });
  const nowCode = (await v.code(acc.id)).code;
  assert.equal(await v.verify(acc.id, nowCode), true);
  assert.equal(await v.verify(acc.id, '999999'), nowCode === '999999');
});
await test('hotp counter advances', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  const [acc] = await v.add({ secret: 'JBSWY3DPEHPK3PXP', type: 'hotp', counter: 0 });
  const b32key = b32.decode('JBSWY3DPEHPK3PXP');
  const c0 = await hotp(b32key, 0);
  assert.equal((await v.code(acc.id)).code, c0);
  await v.bumpCounter(acc.id);
  assert.equal(v.find(acc.id).counter, 1);
});
await test('remove + search + groups', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  const [a] = await v.add({ issuer: 'GitHub', account: 'me', secret: 'JBSWY3DPEHPK3PXP', group: 'Work' });
  await v.add({ issuer: 'Steam', account: 'me', secret: 'KRSXG5CTMVRXEZLU', group: 'Games' });
  assert.equal(v.search('github').length, 1);
  assert.deepEqual(v.groups().sort(), ['Games', 'Work']);
  await v.remove(a.id);
  assert.equal(v.accounts.length, 1);
  assert.equal(v.search('github').length, 0);
});
await test('auto-lock clock', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  await v.saveSettings({ autoLockMinutes: 1 });
  v.touch();
  assert.equal(v.shouldAutoLock(Date.now()), false);
  assert.equal(v.shouldAutoLock(Date.now() + 61 * 1000), true);
});
await test('changePassword keeps data and re-locks old pw', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('old-password');
  await v.add({ issuer: 'A', account: 'b', secret: 'JBSWY3DPEHPK3PXP' });
  await v.changePassword('old-password', 'new-password');
  v.lock();
  const v2 = new Vault({ store: s });
  await assert.rejects(() => v2.unlock('old-password'));
  await v2.unlock('new-password');
  assert.equal(v2.accounts.length, 1);
});
await test('backup codes are unique & well-formed', () => {
  const codes = Vault.generateBackupCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  for (const c of codes) assert.match(c, /^[A-Z0-9]{5}-[A-Z0-9]{5}$/);
});
await test('export/import round-trip (merge, dedupe)', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  await v.add({ issuer: 'A', account: 'b', secret: 'JBSWY3DPEHPK3PXP' });
  const dump = v.exportJSON();
  await v.importJSON(dump); // re-import: should dedupe
  assert.equal(v.accounts.length, 1);
  await v.add({ issuer: 'C', account: 'd', secret: 'KRSXG5CTMVRXEZLU' });
  const dump2 = v.exportJSON();
  const s2 = store.createStore(store.memoryBackend());
  const v2 = new Vault({ store: s2 });
  await v2.create('other-password');
  const n = await v2.importJSON(dump2, { merge: false });
  assert.equal(n, 2);
});
await test('uriFor re-exports a valid otpauth URI', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  const [acc] = await v.add({ issuer: 'GitHub', account: 'me@x.com', secret: 'JBSWY3DPEHPK3PXP' });
  const uri = v.uriFor(acc.id);
  const back = U.parseOtpauth(uri);
  assert.equal(back.secret, 'JBSWY3DPEHPK3PXP');
  assert.equal(back.issuer, 'GitHub');
  assert.equal(back.account, 'me@x.com');
});
await test('steam account round-trips through the vault', async () => {
  const s = mkStore();
  const v = new Vault({ store: s });
  await v.create('pw-12345678');
  const [acc] = await v.add({ type: 'steam', issuer: 'Steam', account: 'me', secret: STEAM_SECRET });
  assert.equal(v.find(acc.id).type, 'steam');
  assert.equal(v.find(acc.id).digits, 5);
  const r = await v.code(acc.id, 1700000000000);
  assert.equal(r.code.length, 5);
  assert.equal(await v.verify(acc.id, r.code, 1700000000000), true);
  const uri = v.uriFor(acc.id);
  const back = U.parseOtpauth(uri);
  assert.equal(back.type, 'steam');
  const norm = (x) => x.replace(/=+$/, '').toUpperCase();
  assert.equal(norm(back.secret), norm(STEAM_SECRET));
  assert.ok(uri.includes('steam=1'));
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
