import jpeg from 'jpeg-js';
import base64 from 'base64-js';

// Average luminance (0..255) of the pixels inside a fractional box {x,y,w,h}
// of a base64 JPEG. Small images only (we downscale before calling this).
export function brightnessInBox(jpegBase64, box) {
  const bytes = base64.toByteArray(jpegBase64);
  const img = jpeg.decode(bytes, { useTArray: true });
  const { width, height, data } = img; // data = RGBA

  let x0 = Math.floor(box.x * width);
  let y0 = Math.floor(box.y * height);
  let x1 = Math.ceil((box.x + box.w) * width);
  let y1 = Math.ceil((box.y + box.h) * height);
  x0 = Math.max(0, Math.min(width - 1, x0));
  y0 = Math.max(0, Math.min(height - 1, y0));
  x1 = Math.max(x0 + 1, Math.min(width, x1));
  y1 = Math.max(y0 + 1, Math.min(height, y1));

  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      // Rec. 601 luma
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      count++;
    }
  }
  return count ? sum / count : 0;
}

// Rolling baseline + spike detector.
// sensitivity 0..1 -> how big a jump counts as a firework.
export function makeDetector() {
  let baseline = null;
  let lastFire = 0;

  return {
    reset() {
      baseline = null;
      lastFire = 0;
    },
    // returns { fired, brightness, baseline }
    push(brightness, sensitivity, now) {
      if (baseline == null) {
        baseline = brightness;
        return { fired: false, brightness, baseline };
      }

      // jump needed shrinks as sensitivity rises. abs floor keeps dark-sky sane.
      const relJump = 0.55 - sensitivity * 0.45; // 0.55 (low) .. 0.10 (high)
      const absFloor = 18 - sensitivity * 12; // 18 .. 6
      const jump = brightness - baseline;
      const spike =
        jump > absFloor && brightness > baseline * (1 + relJump);

      let fired = false;
      if (spike && now - lastFire > 1200) {
        fired = true;
        lastFire = now;
      }

      // adapt baseline slowly; adapt faster when darker than baseline
      const a = brightness < baseline ? 0.2 : 0.03;
      baseline = baseline * (1 - a) + brightness * a;

      return { fired, brightness, baseline };
    },
  };
}
