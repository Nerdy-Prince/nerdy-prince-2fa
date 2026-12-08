// Nerdy Prince 2FA — QR scanning from the camera, fully offline.
// Uses the vendored jsQR decoder. No frames ever leave the browser.

import jsQR from '../vendor/jsqr-esm.js';

/**
 * Start scanning a <video> element for QR codes.
 * @param {HTMLVideoElement} video
 * @param {(text:string)=>void} onResult
 * @param {object} [opts]
 * @returns {Promise<{stop:()=>void}>}
 */
export async function scanQR(video, onResult, opts = {}) {
  if (!jsQR) throw new Error('QR decoder failed to load');

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: opts.facingMode || 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play().catch(() => {});

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let raf = 0;
  let done = false;
  let lastScan = 0;

  // jsQR expects an upscaled, padded image to be reliable. We letterbox the
  // video into a square and add a quiet zone for a much better hit rate.
  const pad = 0.12;

  const frame = (t) => {
    if (done) return;
    raf = requestAnimationFrame(frame);
    if (t - lastScan < 120) return; // ~8 fps is plenty and keeps the CPU cool
    lastScan = t;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return;

    const side = 640;
    const inner = Math.round(side * (1 - pad * 2));
    const scale = inner / Math.max(vw, vh);
    const dw = Math.round(vw * scale);
    const dh = Math.round(vh * scale);
    canvas.width = side;
    canvas.height = side;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(video, (side - dw) / 2, (side - dh) / 2, dw, dh);
    const img = ctx.getImageData(0, 0, side, side);
    const code = jsQR(img.data, side, side, { inversionAttempts: 'dontInvert' });
    if (code && code.data) {
      done = true;
      cancelAnimationFrame(raf);
      onResult(code.data);
    }
  };
  raf = requestAnimationFrame(frame);

  const stop = () => {
    done = true;
    cancelAnimationFrame(raf);
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };

  return { stop };
}
