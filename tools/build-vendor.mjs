// Regenerate the ESM wrappers for the vendored third-party libs.
// Run after `npm i` so the vendor/ copies match node_modules.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8');

// qrcode-generator -> vendor/qrcode.esm.js (browser UMD that also sets global)
const qrSrc = read(join(root, 'node_modules/qrcode-generator/qrcode.js'));
writeFileSync(
  join(root, 'vendor/qrcode.esm.js'),
  `// Auto-generated ESM wrapper — see tools/build-vendor.mjs\n${qrSrc}\n` +
    `if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];\n` +
    `export default qrcode;\n`
);

// jsQR -> vendor/jsqr-esm.js (UMD; set global then re-export)
const jsSrc = read(join(root, 'node_modules/jsqr/dist/jsQR.js'));
writeFileSync(
  join(root, 'vendor/jsqr-esm.js'),
  `// Auto-generated ESM wrapper — see tools/build-vendor.mjs\n${jsSrc}\nexport default self.jsQR;\n`
);
// jsQR -> vendor/jsqr.umd.js (classic script for the content script, sets global)
writeFileSync(join(root, 'vendor/jsqr.umd.js'), jsSrc);

console.log('vendor wrappers regenerated');
