import './style.css';
import { Cpc, CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH } from './cpc/cpc';
import { KeyboardInput } from './input';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('screen');
const ctx = canvas.getContext('2d', { alpha: false })!;
const monitor = $('monitor');
const overlay = $('overlay');
const overlayText = $('overlay-text');
const led = $('status-led');
const statusText = $('status-text');
const statusSpeed = $('status-speed');

async function loadRom(path: string): Promise<Uint8Array> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function start(): Promise<void> {
  let system: Uint8Array;
  try {
    system = await loadRom('./roms/cpc6128.rom');
  } catch {
    overlayText.textContent = 'ROM not found — run "npm run roms" to download the CPC 6128 firmware.';
    return;
  }

  const cpc = new Cpc({ system });
  const input = new KeyboardInput(cpc.keyboard);
  input.attach(window);
  cpc.onFrame = () => input.tick();

  const image = new ImageData(new Uint8ClampedArray(cpc.frameBuffer.buffer), SCREEN_WIDTH, SCREEN_HEIGHT);
  let paused = false;
  let last = performance.now();
  let emulated = 0;
  let wall = 0;

  const setStatus = () => {
    led.className = `led ${paused ? 'paused' : 'on'}`;
    statusText.textContent = paused ? 'Paused' : 'Running — CPC 6128 · 128K · BASIC 1.1';
  };

  const frame = (now: number) => {
    const elapsed = Math.min(now - last, 100);
    last = now;
    if (!paused) {
      cpc.run(Math.round(elapsed * (CPU_CLOCK / 1000)));
      emulated += elapsed;
    }
    wall += elapsed;
    if (wall >= 1000) {
      statusSpeed.textContent = paused ? '—' : `${Math.round((emulated / wall) * 100)}% · 4 MHz`;
      emulated = wall = 0;
    }
    ctx.putImageData(image, 0, 0);
    requestAnimationFrame(frame);
  };

  const togglePause = () => { paused = !paused; setStatus(); };
  $('btn-pause').addEventListener('click', () => { togglePause(); $('btn-pause').textContent = paused ? 'Resume' : 'Pause'; });
  $('btn-reset').addEventListener('click', () => { cpc.reset(); canvas.focus(); });
  $('btn-fullscreen').addEventListener('click', () => monitor.requestFullscreen?.());
  const crtBtn = $('btn-scanlines');
  crtBtn.addEventListener('click', () => {
    const on = monitor.classList.toggle('no-crt');
    crtBtn.setAttribute('aria-pressed', String(!on));
  });
  window.addEventListener('keydown', (e) => { if (e.code === 'F12') { e.preventDefault(); togglePause(); } });
  window.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text');
    if (text) { e.preventDefault(); input.typeText(text); }
  });

  overlayText.textContent = 'Click to focus the CPC';
  overlay.addEventListener('click', () => { overlay.classList.add('hidden'); canvas.focus(); });
  setTimeout(() => overlay.classList.add('hidden'), 1500);
  setStatus();
  requestAnimationFrame(frame);
}

start();
