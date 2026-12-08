// Nerdy Prince 2FA — QR rendering using the vendored qrcode-generator.
import qrcode from '../vendor/qrcode.esm.js';

/**
 * Render an otpauth:// URI as a QR code into a container.
 * @param {HTMLElement} container
 * @param {string} text
 * @param {object} [opts] { size, margin, dark, light }
 */
export function renderQR(container, text, opts = {}) {
  const size = opts.size || 220;
  const margin = opts.margin ?? 2;
  const dark = opts.dark || '#0b0f17';
  const light = opts.light || '#e9fff6';
  container.innerHTML = '';

  let qr;
  try {
    qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
  } catch (e) {
    container.textContent = 'Could not render QR code.';
    return null;
  }
  const count = qr.getModuleCount();
  const cell = Math.max(2, Math.floor(size / (count + margin * 2)));
  const canvas = document.createElement('canvas');
  const px = cell * (count + margin * 2);
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = dark;
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
      }
    }
  }
  canvas.className = 'qr-canvas';
  canvas.style.width = size + 'px';
  canvas.style.height = size + 'px';
  container.append(canvas);
  return canvas;
}

/** Download the given otpauth URI as a PNG QR file. */
export function downloadQR(text, filename = 'nerdy-prince-2fa.png') {
  const holder = document.createElement('div');
  const canvas = renderQR(holder, text, { size: 512, margin: 3 });
  if (!canvas) return;
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = filename;
  a.click();
}
