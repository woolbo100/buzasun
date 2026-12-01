export type AwakeningStatus = 'opening' | 'daylight' | 'static';

const width = 1920;
const height = 640;
const introDuration = 6;

const rays = [
  { x: 42, y: 76, angle: 0.32, length: 1045, spread: 206, strength: 0.70, delay: 0 },
  { x: 257, y: 49, angle: 0.337, length: 1136, spread: 241, strength: 0.89, delay: 0.04 },
  { x: 383, y: 96, angle: 0.304, length: 974, spread: 194, strength: 0.67, delay: 0.18 },
];

const blooms = [
  { x: 394, y: 472, rx: 191, ry: 93, start: 2.84, end: 3.40, strength: 0.64 },
  { x: 666, y: 466, rx: 213, ry: 133, start: 3.06, end: 3.83, strength: 0.81 },
  { x: 844, y: 436, rx: 190, ry: 135, start: 3.30, end: 4.12, strength: 0.79 },
  { x: 1052, y: 355, rx: 231, ry: 188, start: 3.53, end: 4.42, strength: 0.97 },
  { x: 1263, y: 288, rx: 200, ry: 167, start: 3.85, end: 4.66, strength: 0.92 },
  { x: 1468, y: 178, rx: 230, ry: 163, start: 4.15, end: 4.97, strength: 0.87 },
];

const dew = [
  { x: 1017.7, y: 268.3, rx: 4.4, ry: 2.4, at: 5.22, width: 0.105, strength: 0.55 },
  { x: 1070.3, y: 265.4, rx: 4.1, ry: 2.1, at: 5.47, width: 0.11, strength: 0.50 },
  { x: 1084.1, y: 258.4, rx: 3.1, ry: 1.9, at: 5.53, width: 0.09, strength: 0.37 },
  { x: 1183, y: 192.3, rx: 3.7, ry: 2.3, at: 5.68, width: 0.104, strength: 0.49 },
];

function ease(start: number, end: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function createTexture(
  w: number,
  h: number,
  color: [number, number, number],
  alpha: (u: number, v: number) => number,
) {
  const texture = document.createElement('canvas');
  texture.width = w;
  texture.height = h;
  const ctx = texture.getContext('2d');
  if (!ctx) throw Error('Light texture context unavailable');

  const pixels = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const offset = (y * w + x) * 4;
      pixels.data[offset] = color[0];
      pixels.data[offset + 1] = color[1];
      pixels.data[offset + 2] = color[2];
      pixels.data[offset + 3] = Math.round(255 * alpha(x / (w - 1), y / (h - 1)));
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return texture;
}

function makeLighting(ctx: CanvasRenderingContext2D) {
  const rayAlpha = (u: number, v: number) => {
    const distance = Math.abs(v - 0.5) / (0.155 + u * 0.314);
    return ease(0, 0.13, u) * (1 - ease(0.63, 1, u)) * (1 - ease(0.15, 1, distance));
  };
  const spotAlpha = (u: number, v: number) => 1 - ease(0.12, 1, Math.hypot(u * 2 - 1, v * 2 - 1));
  const dewAlpha = (u: number, v: number) => 1 - ease(0, 1, Math.hypot(u * 2 - 1, v * 2 - 1));
  const cut = createTexture(192, 48, [255, 255, 255], rayAlpha);
  const sun = createTexture(192, 48, [255, 211, 166], rayAlpha);
  const clearSpot = createTexture(80, 80, [255, 255, 255], spotAlpha);
  const blush = createTexture(80, 80, [252, 195, 154], spotAlpha);
  const reflection = createTexture(32, 32, [255, 249, 228], dewAlpha);
  const sealReserve = createTexture(
    96,
    96,
    [255, 255, 255],
    (u, v) => 1 - ease(0.64, 1, Math.hypot(u * 2 - 1, v * 2 - 1)),
  );
  const shadow = ctx.createLinearGradient(0, 0, width, 0);
  shadow.addColorStop(0, 'rgba(43, 14, 29, .76)');
  shadow.addColorStop(0.37, 'rgba(48, 17, 33, .73)');
  shadow.addColorStop(0.70, 'rgba(42, 16, 30, .70)');
  shadow.addColorStop(1, 'rgba(41, 16, 30, .62)');

  function spot(texture: HTMLCanvasElement, x: number, y: number, rx: number, ry: number, strength: number) {
    if (strength < 0.002) return;
    ctx.globalAlpha = strength;
    ctx.drawImage(texture, x - rx, y - ry, rx * 2, ry * 2);
  }

  function fan(texture: HTMLCanvasElement, time: number, strength: number, compact: boolean) {
    for (const [index, ray] of rays.entries()) {
      if (compact && index === 0) continue;
      const extent = ease(1 + ray.delay, 3.15 + ray.delay, time);
      if (extent < 0.001 || strength < 0.002) continue;
      const reach = ray.length * (0.12 + extent * 0.88);
      const spread = ray.spread * (0.59 + extent * 0.41);
      ctx.save();
      ctx.translate(ray.x, ray.y);
      ctx.rotate(ray.angle);
      ctx.globalAlpha = ray.strength * strength * Math.min(1, extent * 2.7);
      ctx.drawImage(texture, 0, -spread / 2, reach, spread);
      ctx.restore();
    }
  }

  return (time: number, scaleX: number, scaleY: number, compact: boolean) => {
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    const remaining = 1 - ease(3.56, 5.87, time);
    ctx.globalAlpha = remaining;
    ctx.fillStyle = shadow;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'destination-out';
    // Keep the print at source exposure while its surrounding shadows feather in.
    spot(sealReserve, 1850, 484, 118, 160, 1);
    const windowOpening = ease(1.0, 2.66, time);
    spot(clearSpot, 113, 142, 257, 282, windowOpening * 0.88);
    spot(clearSpot, 351, 130, 255, 267, windowOpening * 0.86);
    fan(cut, time, 0.89, compact);
    for (const bloom of blooms) {
      const exposure = ease(bloom.start, bloom.end, time);
      spot(clearSpot, bloom.x, bloom.y, bloom.rx, bloom.ry, exposure * bloom.strength);
    }

    ctx.globalCompositeOperation = 'source-over';
    const release = 1 - ease(4.82, 6, time);
    fan(sun, time, (0.052 + 0.18 * ease(1.24, 3.37, time)) * release, compact);
    for (const bloom of blooms) {
      const warmth = ease(bloom.start + 0.05, bloom.end, time);
      spot(blush, bloom.x, bloom.y, bloom.rx * 0.77, bloom.ry * 0.66, warmth * release * 0.068);
    }

    if (time >= 5) {
      const limits = ease(5, 5.14, time) * (1 - ease(5.79, 6, time));
      for (const [index, drop] of dew.entries()) {
        if (compact && index === 2) continue;
        const offset = (time - drop.at) / drop.width;
        const peak = Math.exp(-0.5 * offset * offset) * drop.strength * limits;
        spot(reflection, drop.x, drop.y, drop.rx, drop.ry, peak);
      }
    }
    ctx.restore();
  };
}

export function mountAwakening(
  stage: HTMLDivElement,
  canvas: HTMLCanvasElement,
  onStatus: (status: AwakeningStatus, controls: boolean) => void,
) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx || !window.IntersectionObserver || !window.ResizeObserver) {
    stage.dataset.phase = 'static';
    onStatus('static', false);
    return null;
  }

  let render: ReturnType<typeof makeLighting>;
  try {
    render = makeLighting(ctx);
  } catch {
    stage.dataset.phase = 'static';
    onStatus('static', false);
    return null;
  }

  let frame: number | undefined;
  let lastPaint: number | undefined;
  let elapsed = 0;
  let visible = false;
  let compact = false;
  let openingComplete = motion.matches;
  let showSource = false;
  let failed = false;

  function draw() {
    if (!canvas.width || !canvas.height) return;
    render(elapsed, canvas.width / width, canvas.height / height, compact);
  }

  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    lastPaint = undefined;
  }

  function present() {
    const phase = failed || motion.matches ? 'static' : openingComplete ? 'daylight' : 'opening';
    stage.dataset.phase = phase;
    stage.dataset.original = String(showSource);
    onStatus(phase, !failed && !motion.matches);
  }

  function fail() {
    failed = true;
    stop();
    stage.dataset.ambient = 'false';
    stage.dataset.running = 'false';
    present();
  }

  function tick(now: number) {
    frame = undefined;
    try {
      const delta = lastPaint === undefined ? 0 : now - lastPaint;
      if (lastPaint === undefined || delta >= (compact ? 32 : 15)) {
        lastPaint = now;
        elapsed += delta / 1000;
        if (elapsed >= introDuration) {
          openingComplete = true;
          present();
          sync();
          return;
        }
        draw();
      }
      frame = requestAnimationFrame(tick);
    } catch {
      fail();
    }
  }

  function sync() {
    const active = !failed && visible && !document.hidden && !motion.matches && !showSource;
    const needsFrame = active && !openingComplete;
    stage.dataset.ambient = String(active && openingComplete);
    stage.dataset.running = String(needsFrame);
    if (needsFrame && frame === undefined) frame = requestAnimationFrame(tick);
    if (!needsFrame) stop();
  }

  function measure() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    compact = w <= 680;
    const dpr = Math.min(devicePixelRatio || 1, compact ? 1.25 : 1.5, width / Math.max(1, w));
    const targetWidth = Math.round(w * dpr);
    const targetHeight = Math.round(h * dpr);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    if (!openingComplete && !motion.matches && !failed) draw();
  }

  function updatePreference() {
    if (motion.matches) openingComplete = true;
    present();
    sync();
  }

  const viewport = new IntersectionObserver(
    ([entry]) => {
      visible = entry.intersectionRatio >= 0.12;
      sync();
    },
    { threshold: [0, 0.12] },
  );
  const resize = new ResizeObserver(measure);
  viewport.observe(stage);
  resize.observe(stage);
  document.addEventListener('visibilitychange', sync);
  motion.addEventListener('change', updatePreference);
  try {
    measure();
    present();
  } catch {
    fail();
  }

  return {
    setOriginal(next: boolean) {
      showSource = next;
      present();
      sync();
    },
    replay() {
      if (failed || motion.matches) return;
      showSource = false;
      openingComplete = false;
      elapsed = 0;
      stop();
      draw();
      present();
      sync();
    },
    dispose() {
      stop();
      viewport.disconnect();
      resize.disconnect();
      motion.removeEventListener('change', updatePreference);
      document.removeEventListener('visibilitychange', sync);
      stage.dataset.ambient = 'false';
      stage.dataset.running = 'false';
    },
  };
}
