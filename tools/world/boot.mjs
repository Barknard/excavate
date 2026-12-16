// stubs for document/canvas, a fake clock driving requestAnimationFrame (from tools/check.mjs), then the game
export async function boot(search, { fixedDice = null } = {}) {
  const ctx2d = new Proxy({}, { get: (t, k) => k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 10 }) : (typeof k === 'string' && /^[a-z]/.test(k) ? (() => {}) : undefined), set: () => true });
  const mkEl = () => ({ width: 0, height: 0, style: { setProperty() {} }, setAttribute() {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, getContext: () => ctx2d, addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, querySelectorAll: () => [], querySelector: () => ({ dataset: {} }), getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 768, bottom: 768 }), setPointerCapture() {} });
  const canvas = mkEl();
  globalThis.document = { createElement: mkEl, createElementNS: mkEl, getElementById: () => canvas, head: mkEl(), body: mkEl(), addEventListener() {}, hidden: false };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.window = globalThis; Object.defineProperty(globalThis, 'navigator', { value: { vibrate() {} }, configurable: true });
  globalThis.innerWidth = 1024; globalThis.innerHeight = 768; globalThis.devicePixelRatio = 2; globalThis.addEventListener = () => {};
  const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  globalThis.location = { protocol: 'http:', hostname: 'x', search };
  globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
  let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
  if (fixedDice != null) { let seed = fixedDice; Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
  const tb = Date.now();
  await import('./src/main.js');
  const X = globalThis.excavate;
  let t = 0;
  const frame = () => { t += 1000 / 60; globalThis.__t = t; raf(t); };
  const run = (sec) => { for (let i = 0, n = Math.round(sec * 60); i < n; i++) frame(); };
  return { X, frame, run, bootMs: Date.now() - tb };
}
