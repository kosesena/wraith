// Wiring only: DOM events -> ui.ts, ui.ts + engine -> draw.ts. No decisions here (design.md "Page boundary").
import { newGame, step, type State } from '../src/engine.js';
import { draw } from './draw.js';
import {
  applyEvents,
  backingSize,
  events,
  loadBest,
  newFx,
  newUi,
  onBlur,
  onKeyDown,
  onKeyUp,
  onPauseClick,
  onPointerDown,
  onPointerRelease,
  onVisibility,
  pauseButton,
  saveBest,
  takeInput,
  tickFx,
  type Backing,
  type StorageLike,
} from './ui.js';

function storage(): StorageLike | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const pauseBtn = document.getElementById('pause') as HTMLButtonElement;

let state: State = newGame(Date.now(), loadBest(storage()));
let ui = newUi();
let fx = newFx();
let backing: Backing = backingSize(0, 0, 1);

// [R14.1-R14.4] Backing size follows CSS size x device pixel ratio; assigning clears the canvas, so only on change.
function fitCanvas(): void {
  const rect = canvas.getBoundingClientRect();
  backing = backingSize(rect.width, rect.height, window.devicePixelRatio);
  if (canvas.width !== backing.width) canvas.width = backing.width;
  if (canvas.height !== backing.height) canvas.height = backing.height;
}
function refit(): void {
  fitCanvas();
  draw(ctx, state, fx, backing);
}
function watchRatio(): void {
  const mq = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);
  mq?.addEventListener?.(
    'change',
    () => {
      refit();
      watchRatio();
    },
    { once: true },
  );
}
fitCanvas();
window.addEventListener('resize', refit);
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(refit).observe(canvas);
watchRatio();

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const r = onPointerDown(ui, e.clientX, rect.left, rect.width, e.pointerId, state.status);
  ui = r.ui;
  if (r.capture) canvas.setPointerCapture?.(e.pointerId);
});
const release = (e: PointerEvent): void => {
  ui = onPointerRelease(ui, e.pointerId);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', release);

window.addEventListener('keydown', (e) => {
  const r = onKeyDown(ui, e.key, e.repeat, state.status);
  ui = r.ui;
  if (r.handled) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  ui = onKeyUp(ui, e.key);
});
window.addEventListener('blur', () => {
  ui = onBlur(ui);
});
pauseBtn.addEventListener('click', () => {
  ui = onPauseClick(ui, state.status);
  pauseBtn.blur();
});
document.addEventListener('visibilitychange', () => {
  ui = onVisibility(ui, document.hidden, state.status);
});

let last = performance.now();
function frame(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  const taken = takeInput(ui);
  ui = taken.ui;
  const prev = state;
  state = step(state, taken.input, dt);
  const e = events(prev, state);
  if (e.saveBest !== null) saveBest(storage(), e.saveBest);
  fx = tickFx(applyEvents(fx, e, state.ghostX), state.status, dt);

  draw(ctx, state, fx, backing);
  const b = pauseButton(state.status);
  pauseBtn.textContent = b.label;
  pauseBtn.style.display = b.hidden ? 'none' : '';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
