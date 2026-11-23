# Design: Lantern Night

## Layout

```
src/engine.ts        pure rules, no DOM                    (R1-R9, R11, R13)
test/engine.test.ts  unit and property tests
web/index.html       canvas + script tag                   (R10, R12)
web/style.css        purple/orange theme, full-window canvas
web/ui.ts            every page decision, pure             (R8.5, R9.4, R9.6, R9.7, R10.1-R10.4, R12.4, R12.5, R14.1, R14.5)
web/draw.ts          canvas drawing only                   (R12.1-R12.4, R14.6, R14.7)
web/main.ts          wiring: DOM events, loop, localStorage handle (R12.6, R14.2-R14.4, R14.9)
test/ui.test.ts      unit tests of web/ui.ts
test/page.test.ts    the whole page against fake DOM, canvas and storage
```

`tsconfig.build.json` already compiles `src` and `web`. Imports use the `.js` suffix.

## Page boundary

The page is split so that mutation testing only sees code a test can pin with a hand-written value.

- `web/ui.ts` holds every decision the page makes and nothing else: key and tap mapping to a direction [10.1-10.4], pause, restart and visibility requests [8.5, 9.4, 12.5], the pause button label, the HUD texts and heart slots [12.4], the Paused and Game over overlay texts [9.4, 12.5], the effect events and timers, and reading and writing the best score through an injected `StorageLike` [9.6, 9.7]. It is pure: no `document`, `window`, `localStorage`, canvas, clock or `Math.random`. Every function takes plain values and returns new ones. `test/ui.test.ts` tests it with `[Rx.y]` names and hand-written expected values. Effect timers (sparkles, hit flash, banner fade) meet no requirement, so their tests are named `[infra]`.
- `web/draw.ts` only draws on the canvas: coordinates, sizes, colours, gradients and shapes. It takes its texts from `ui.ts` and makes no decisions of its own beyond "is this timer above 0". **Drawing is checked by eye, not by mutation.** A mutant that moves a moon crater by a pixel or changes a gradient stop is not a bug any useful test would catch, so `draw.ts` is not mutated. `test/page.test.ts` still pins the few drawing facts a requirement names (sky colours, moon radius 90, orange lantern and score, five hearts, three told-apart item looks) [12.1-12.4], and a manual look in a desktop and a phone-size browser covers the rest.
- `web/main.ts` only wires: it reads DOM events into `ui.ts`, calls `step` [12.6], passes `ui.events` to `saveBest` with the real `localStorage`, and hands state and effects to `draw.ts`. It is not mutated; `test/page.test.ts` runs it end to end against fakes.
- `stryker.config.json` mutates `src/**/*.ts` and `web/ui.ts` only.

## Engine API

```ts
export const WORLD = { width: 360, height: 640 } as const;
export type Kind = 'sweet' | 'bat' | 'pumpkin';
export type Status = 'playing' | 'paused' | 'over';
export interface Item { id: number; kind: Kind; x: number; y: number }
export interface State {
  status: Status; ghostX: number; items: Item[];
  score: number; best: number; lives: number; streak: number;
  spawnTimer: number; nextId: number; rng: number;
}
export interface Input { dir: -1 | 0 | 1; togglePause?: boolean; restart?: boolean }

export function nextRandom(rng: number): [value: number, rng: number]; // mulberry32
export function newGame(seed: number, best = 0): State;
export function level(score: number): number;
export function fallSpeed(level: number): number;
export function spawnInterval(level: number): number;
export function streakMultiplier(streak: number): number;
export function step(state: State, input: Input, dt: number): State;
```

Constants: ghost speed 240, ghost half width 24, lantern reach right 29 (centre +22, half width 7), ghost x range 24..331, ghost box y 552..600, item size 32, max lives 5, start lives 3, sweet base points 10, max dt 0.05.

## step order

1. `dt` = clamp to [0, 0.05] (non-finite becomes 0) [11.5].
2. If `over`: return a restart game if `input.restart` (keeps best, continues the rng state), otherwise the same state [9.2, 9.5].
3. If `togglePause`: flip playing/paused [8.1, 8.2]. If now or still paused, return with only the status changed [8.3].
4. Move the Ghost by `dir × 240 × dt` and clamp to 24..331 [1.1-1.4, 13.1, 13.4]. The upper bound is 360 minus the lantern reach (29), not 360 minus the half width (24).
5. Move items down by `fallSpeed(level(score)) × dt`, using the level at the start of the step [2.1, 2.2].
6. Resolve items in array order. Touching the Ghost box: sweet, bat or pumpkin effect, remove [3, 4, 5]. Else if bottom ≥ 640: remove, and a missed sweet resets streak [6.1]. Others stay.
7. Spawn: `spawnTimer -= dt`. While it is ≤ 0 spawn one item and add the interval of the current level [2.3-2.6]. A spawn draws r (kind), then r2 (x = 16 + r2 × 328). Spawned items are not resolved until the next step.
8. If lives ≤ 0: status `over`, best = max(best, score) [9.1, 9.3].

Touch test is AABB overlap with strict inequalities (edges that only meet do not touch). A pumpkin caught at 5 lives is still removed and gives nothing [5.1].

State is copied (`items` is rebuilt, never mutated) [11.3]. The seed is turned to a 32-bit unsigned state in `newGame`. `nextRandom` is mulberry32: `a += 0x6D2B79F5; t = imul(a ^ a>>>15, 1|a); t = t + imul(t ^ t>>>7, 61|t) ^ t; return ((t ^ t>>>14)>>>0) / 4294967296`.

## Web layer

- `index.html`: one `<canvas id="game" width="360" height="640">` and a pause button. The attributes are only the starting Backing size; `main.ts` replaces them at start [14.2].
- `main.ts`: keeps `let state = newGame(Date.now(), loadBest())`. `requestAnimationFrame` loop computes dt in seconds, calls `step(state, input, dt)`, then `draw(state)`. Pointer events set `input.dir` from `clientX` against the canvas rect midpoint [10.1-10.3]. Keydown/keyup set the keys [10.4]. `visibilitychange` sends a toggle if playing [8.5]. When the status turns `over`, it calls `saveBest(state.best)` inside try/catch [9.6, 9.7]. A tap or Enter on the game-over screen sends `restart`.
- `style.css`: body `#1a0b2e`, canvas centred with `max-height: 100vh`, `touch-action: none`, orange `#ff8c1a` accents [10.5, 10.6, 12.2].
- Edges: `draw.ts` places the lantern at x + 22 (half width 7). With the clamp at 331 its right edge is 360 and nothing sticks out [13.2, 13.3]. If the lantern drawing moves, the reach constant in the Engine must change with it. The page test draws the ghost at x = 24 and x = 331 and checks the lantern body and ghost box stay within 0..360 [13.2, 13.3]. The glow may be clipped by the canvas; it is not part of the Lantern.
- Drawing: gradient purple sky, big pale moon, lantern glow on the ghost, sweets as wrapped candies in pink/orange, bats dark with wings, pumpkin golden `#ffc247` [12.1-12.3]. HUD text for score, hearts, streak, level [12.4]. Overlays for Paused and Game over with score and best [8.5, 9.4, 12.5].

## Testing approach

Steering: every test name ends with `[Rx.y]`, expected values written by hand (e.g. streak 5 sweet adds exactly 20), never computed with engine helpers. States are built by spreading `newGame(1)` with literal fields.

- Boundary tests: ghost at 24 and 331 (and 332 clamps to 331) [13.1, 13.4]; item bottom at exactly 640 versus 639.9; touching edges only; lives 5 pumpkin; level at score 90 + 10; spawn interval floor at level 8 (0.44) and 9 (0.4).
- Property tests (fast-check) with independent oracles: same seed and inputs give equal states [11.2]; ghost x always in 24..331 [1.4, 13.1]; lives always 0..5 [5.1]; the input state is deep-equal before and after `step` [11.3]; paused state is unchanged [8.3]; the score never decreases and equals an oracle sum over a scripted catch list [3.2].
- RNG: fixed seed 1 produces a hand-recorded first values list [11.6].
- The page decisions (R8.5, R9.4, R9.6, R9.7, R10.1-R10.4, R12.4, R12.5) are unit tested in `test/ui.test.ts` and mutated with the Engine. The wiring and drawing (`main.ts`, `draw.ts`) are covered end to end by `test/page.test.ts` but not mutated; the look (R12.1-R12.3) and the CSS rules (R10.5, R10.6) are also checked by eye in a browser.

## Sharp drawing (Requirement 14)

The canvas has two sizes. The CSS size is what the player sees and stays governed by `style.css` and 10.6. The Backing size (`canvas.width`, `canvas.height`) is what is drawn, and it is now CSS size × device pixel ratio instead of a fixed 360 by 640. The browser then maps backing pixels to device pixels one to one, so lines and text are sharp.

- `web/ui.ts` gets one pure function, `backingSize(cssWidth, cssHeight, dpr)`, returning `{ width, height }` [14.1, 14.5]. Each side is `max(1, round(css × dpr))`. A `dpr` that is missing, not finite or not above 0 counts as 1. It also returns the draw scale (`width / 360`, `height / 640`) so `draw.ts` holds no arithmetic of its own. It touches no `window`, `document` or canvas. `test/ui.test.ts` pins it with hand-written values (for example 360 × 640 at ratio 2 gives 720 × 1280; 412.4 wide at ratio 1.5 gives 619; ratio 0, NaN, negative and `undefined` give ratio 1).
- `web/main.ts` reads `canvas.getBoundingClientRect()` and `window.devicePixelRatio`, calls `backingSize`, and assigns `canvas.width` and `canvas.height` only when they differ (assigning clears the canvas). It does this once before the first frame [14.2], on `resize` and with a `ResizeObserver` on the canvas [14.3], and on a `matchMedia('(resolution: Ndppx)')` change listener that is re-armed after each change [14.4]. After a size change it redraws the current state at once, so a paused or finished game does not show a blank canvas [14.3, 14.7]. A missing `ResizeObserver` or `matchMedia` is tolerated; `resize` alone is then used.
- `web/draw.ts` sets the context transform to the scale from `backingSize` at the start of each frame (`setTransform(sx, 0, 0, sy, 0, 0)`) and then draws in World units exactly as before, so no coordinate, size or colour changes [14.6]. Text uses World-unit font sizes under the same transform [14.7]. Any `clearRect` or fill of the whole canvas covers the World (0..360, 0..640).
- Input is untouched: pointer positions still use the CSS rect from `getBoundingClientRect()` and its midpoint, never `canvas.width` [14.9, 10.1, 10.2]. `step` receives the same `dt` and input whatever the Backing size, and `engine.ts` is not edited [14.8].
- `style.css` keeps the fit-to-window and ratio rules [10.6, 14.9]. The ratio of CSS size is 360:640, so the two scales are equal apart from rounding to whole pixels.
- Tests: `test/ui.test.ts` for `backingSize` [14.1, 14.5, 14.10]. `test/page.test.ts` with a fake canvas and fake `devicePixelRatio`: backing size set before the first draw at ratio 1, 2 and 1.5 [14.1, 14.2]; resize and ratio change update the size and trigger a redraw [14.3, 14.4]; the fake context records `setTransform` with the expected scale and the existing drawing facts (sky, moon radius 90, lantern, hearts) are still the same in World units [14.6]; paused and over still draw after a size change [14.7]; the same inputs give the same engine state at ratio 1 and 3 [14.8]; a pointer at the same CSS position sends the same direction at ratio 1 and 3 [14.9]. Sharpness itself is checked by eye on a Retina screen, a 4K screen and a browser zoomed to 50% and 300%; this stays outside mutation like the rest of `draw.ts`.
