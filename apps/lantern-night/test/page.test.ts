// Page tests: web/main.ts runs against hand-made fakes of the DOM, the canvas, localStorage and the clock.
// Game seed 3 played with an idle ghost ends after 473 frames of 50 ms with score 20 (found with the Engine).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Fn = (e: any) => void;
interface Call {
  fn: string;
  args: any[];
  fill: unknown;
  stroke: unknown;
  alpha: unknown;
}

const SEED_OVER = 3; // idle ghost: over at frame 473 with score 20

function listeners() {
  const map = new Map<string, Fn[]>();
  return {
    add: (type: string, fn: Fn) => map.set(type, [...(map.get(type) ?? []), fn]),
    fire: (type: string, e: any = {}) => (map.get(type) ?? []).forEach((f) => f(e)),
    has: (type: string) => map.has(type),
  };
}

function boot(opts: { best?: string | null; storage?: 'ok' | 'throws' | 'missing'; seed?: number; setThrows?: boolean; dpr?: number | string; cssW?: number; cssH?: number; apis?: boolean } = {}) {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(opts.seed ?? SEED_OVER);

  const calls: Call[] = [];
  const raw: Record<string, unknown> = { globalAlpha: 1 };
  const ctx = new Proxy(raw, {
    get(t, p: string) {
      if (p in t) return t[p];
      return (...args: any[]) => {
        calls.push({ fn: p, args, fill: t.fillStyle, stroke: t.strokeStyle, alpha: t.globalAlpha });
        return p.startsWith('create') ? { addColorStop: (o: number, c: string) => calls.push({ fn: 'stop', args: [o, c], fill: 0, stroke: 0, alpha: 0 }) } : undefined;
      };
    },
    set(t, p: string, v) {
      t[p] = v;
      return true;
    },
  });

  const canvasL = listeners();
  const captured: number[] = [];
  const env = { w: opts.cssW ?? 200, h: opts.cssH ?? 356, dpr: opts.dpr as any };
  const canvas = {
    width: 360,
    height: 640,
    addEventListener: canvasL.add,
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
    getBoundingClientRect: () => ({ left: 10, width: env.w, height: env.h }),
    setPointerCapture: (id: number) => captured.push(id),
  };
  const btnL = listeners();
  let blurred = 0;
  const btn = { addEventListener: btnL.add, textContent: 'Pause', style: { display: '' } as Record<string, string>, blur: () => blurred++ };
  const docL = listeners();
  const doc = {
    hidden: false,
    getElementById: (id: string) => (id === 'game' ? canvas : id === 'pause' ? btn : null),
    addEventListener: docL.add,
  };
  const winL = listeners();

  const store = new Map<string, string>();
  if (opts.best !== undefined && opts.best !== null) store.set('lantern-night-best', opts.best);
  const sets: [string, string][] = [];
  const gets: string[] = [];
  const mode = opts.storage ?? 'ok';
  if (mode !== 'missing') {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => {
        gets.push(k);
        if (mode === 'throws') throw new Error('denied');
        return store.get(k) ?? null;
      },
      setItem: (k: string, v: string) => {
        if (mode === 'throws' || opts.setThrows) throw new Error('denied');
        sets.push([k, v]);
        store.set(k, v);
      },
    });
  } else {
    vi.stubGlobal('localStorage', undefined);
  }

  let now = 0;
  let pending: ((t: number) => void) | null = null;
  vi.stubGlobal('document', doc);
  const mqs: { query: string; fire: () => void }[] = [];
  const roCbs: (() => void)[] = [];
  const win: Record<string, unknown> = {
    addEventListener: winL.add,
    get devicePixelRatio() {
      return env.dpr;
    },
  };
  if (opts.apis !== false) {
    win.matchMedia = (query: string) => ({
      addEventListener: (_t: string, fn: () => void) => mqs.push({ query, fire: fn }),
    });
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { roCbs.push(cb); } observe() {} });
  }
  vi.stubGlobal('window', win);
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
    pending = cb;
    return 1;
  });

  const page = {
    env, canvas, mqs, roCbs, calls, canvasL, btnL, docL, winL, doc, btn, sets, gets, captured, ctx,
    get blurred() { return blurred; },
    /** run one frame of `ms` milliseconds; the draw calls of that frame are returned */
    frame(ms = 50): Call[] {
      calls.length = 0;
      now += ms;
      const cb = pending as ((t: number) => void) | null;
      if (!cb) throw new Error('no frame scheduled');
      pending = null;
      cb(now);
      return [...calls];
    },
    frames(n: number, ms = 50): Call[] {
      let last: Call[] = [];
      for (let i = 0; i < n; i++) last = page.frame(ms);
      return last;
    },
    texts: (cs: Call[]) => cs.filter((c) => c.fn === 'fillText').map((c) => String(c.args[0])),
    /** x of the ghost body: its path starts at moveTo(x - 24, 600) */
    ghostX(cs: Call[]): number {
      const m = cs.filter((c) => c.fn === 'moveTo' && c.args[1] === 600);
      expect(m).toHaveLength(1);
      return (m[0] as Call).args[0] + 24;
    },
    overFrames(): Call[] {
      for (let i = 0; i < 2000; i++) {
        const cs = page.frame();
        if (page.texts(cs).includes('Game over')) return cs;
      }
      throw new Error('game did not end');
    },
  };
  return import('../web/main.js').then(() => page);
}

beforeEach(() => {
  vi.useRealTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const key = (k: string, extra: object = {}) => ({ key: k, repeat: false, preventDefault: vi.fn(), ...extra });

describe('page: pointer input', () => {
  it('a press left of the canvas middle moves the ghost left by 240 x dt until release [R10.1, R10.3]', async () => {
    const p = await boot();
    p.canvasL.fire('pointerdown', { clientX: 109, pointerId: 7 });
    expect(p.captured).toEqual([7]);
    expect(p.ghostX(p.frame())).toBeCloseTo(168, 6); // 180 - 240 * 0.05
    expect(p.ghostX(p.frame())).toBeCloseTo(156, 6);
    p.canvasL.fire('pointerup', { pointerId: 7 });
    expect(p.ghostX(p.frame())).toBeCloseTo(156, 6);
  });
  it('a press on or right of the canvas middle moves the ghost right [R10.2]', async () => {
    const p = await boot();
    p.canvasL.fire('pointerdown', { clientX: 110, pointerId: 1 }); // middle = 10 + 200 / 2
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
    expect(p.ghostX(p.frame())).toBeCloseTo(204, 6);
  });
  it('a press far right moves right, far left moves left [R10.1, R10.2]', async () => {
    const p = await boot();
    p.canvasL.fire('pointerdown', { clientX: 209, pointerId: 1 });
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
    p.canvasL.fire('pointerup', { pointerId: 1 });
    p.canvasL.fire('pointerdown', { clientX: 10, pointerId: 2 });
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
  });
  it('pointercancel and lostpointercapture of the pressing pointer send direction 0 [R10.3]', async () => {
    for (const type of ['pointercancel', 'lostpointercapture', 'pointerup']) {
      const p = await boot();
      p.canvasL.fire('pointerdown', { clientX: 200, pointerId: 4 });
      expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
      p.canvasL.fire(type, { pointerId: 4 });
      expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
    }
  });
  it('releasing a different pointer does not stop the move [R10.3]', async () => {
    const p = await boot();
    p.canvasL.fire('pointerdown', { clientX: 200, pointerId: 4 });
    p.canvasL.fire('pointerup', { pointerId: 5 });
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
    p.canvasL.fire('pointerup', { pointerId: 4 });
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
  });
  it('the pointer wins over the keyboard while it is pressed [R10.1, R10.4]', async () => {
    const p = await boot();
    p.winL.fire('keydown', key('ArrowRight'));
    p.canvasL.fire('pointerdown', { clientX: 20, pointerId: 1 });
    expect(p.ghostX(p.frame())).toBeCloseTo(168, 6);
    p.canvasL.fire('pointerup', { pointerId: 1 });
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
  });
});

describe('page: keyboard input', () => {
  it('Left arrow and A move left, Right arrow and D move right, either case [R10.4]', async () => {
    const cases: [string, number][] = [['ArrowLeft', 168], ['a', 168], ['A', 168], ['ArrowRight', 192], ['d', 192], ['D', 192]];
    for (const [k, expected] of cases) {
      const p = await boot();
      const e = key(k);
      p.winL.fire('keydown', e);
      expect(e.preventDefault).toHaveBeenCalledTimes(1);
      expect(p.ghostX(p.frame())).toBeCloseTo(expected, 6);
      p.winL.fire('keyup', key(k));
      expect(p.ghostX(p.frame())).toBeCloseTo(expected, 6);
    }
  });
  it('both directions held or none send 0 [R10.4]', async () => {
    const p = await boot();
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
    p.winL.fire('keydown', key('ArrowLeft'));
    p.winL.fire('keydown', key('d'));
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
    p.winL.fire('keyup', key('ArrowLeft'));
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
    p.winL.fire('keyup', key('D'));
    p.winL.fire('keydown', key('A'));
    p.winL.fire('keyup', key('a'));
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
  });
  it('keyup of the other direction keys releases only its own side [R10.4]', async () => {
    const p = await boot();
    p.winL.fire('keydown', key('ArrowRight'));
    p.winL.fire('keyup', key('ArrowLeft'));
    p.winL.fire('keyup', key('x'));
    expect(p.ghostX(p.frame())).toBeCloseTo(192, 6);
    p.winL.fire('keyup', key('ArrowRight'));
    p.winL.fire('keydown', key('ArrowLeft'));
    p.winL.fire('keyup', key('ArrowRight'));
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
  });
  it('losing window focus releases the held keys [R10.4]', async () => {
    const p = await boot();
    p.winL.fire('keydown', key('ArrowLeft'));
    p.winL.fire('keydown', key('ArrowRight'));
    p.winL.fire('keyup', key('ArrowRight'));
    expect(p.ghostX(p.frame())).toBeCloseTo(168, 6);
    p.winL.fire('blur');
    expect(p.ghostX(p.frame())).toBeCloseTo(168, 6);
    p.winL.fire('keydown', key('ArrowRight'));
    p.winL.fire('blur');
    expect(p.ghostX(p.frame())).toBeCloseTo(168, 6);
  });
  it('unrelated keys do nothing and are not swallowed [R10.4]', async () => {
    const p = await boot();
    const e = key('x');
    p.winL.fire('keydown', e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
  });
});

describe('page: pause', () => {
  it('P, p and Escape toggle the pause message, a repeat does not [R12.5]', async () => {
    for (const k of ['p', 'P', 'Escape']) {
      const p = await boot();
      expect(p.texts(p.frame())).not.toContain('Paused');
      const e = key(k);
      p.winL.fire('keydown', e);
      expect(e.preventDefault).toHaveBeenCalledTimes(1);
      const cs = p.frame();
      expect(p.texts(cs)).toContain('Paused');
      expect(p.texts(cs)).toContain('Press P or the button to resume');
      expect(p.btn.textContent).toBe('Resume');
      p.winL.fire('keydown', key(k, { repeat: true }));
      expect(p.texts(p.frame())).toContain('Paused');
      p.winL.fire('keydown', key(k));
      const cs2 = p.frame();
      expect(p.texts(cs2)).not.toContain('Paused');
      expect(p.btn.textContent).toBe('Pause');
    }
  });
  it('the Pause button toggles the pause and gives focus back [R12.5]', async () => {
    const p = await boot();
    p.btnL.fire('click');
    expect(p.blurred).toBe(1);
    expect(p.texts(p.frame())).toContain('Paused');
    p.btnL.fire('click');
    expect(p.texts(p.frame())).not.toContain('Paused');
  });
  it('a paused game does not move the ghost [R12.5]', async () => {
    const p = await boot();
    p.winL.fire('keydown', key('p'));
    p.frame();
    p.winL.fire('keydown', key('ArrowRight'));
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
  });
  it('the page losing visibility pauses a playing game [R8.5]', async () => {
    const p = await boot();
    p.frame();
    p.doc.hidden = true;
    p.docL.fire('visibilitychange');
    expect(p.texts(p.frame())).toContain('Paused');
  });
  it('the page becoming visible again, or staying hidden while paused, does not toggle [R8.5]', async () => {
    const p = await boot();
    p.doc.hidden = false;
    p.docL.fire('visibilitychange');
    expect(p.texts(p.frame())).not.toContain('Paused');
    p.winL.fire('keydown', key('p'));
    expect(p.texts(p.frame())).toContain('Paused');
    p.doc.hidden = true;
    p.docL.fire('visibilitychange');
    expect(p.texts(p.frame())).toContain('Paused');
  });
  it('losing visibility after game over does nothing [R8.5]', async () => {
    const p = await boot();
    p.overFrames();
    p.doc.hidden = true;
    p.docL.fire('visibilitychange');
    const t = p.texts(p.frame());
    expect(t).toContain('Game over');
    expect(t).not.toContain('Paused');
  });
});

describe('page: game over screen and best score', () => {
  it('shows Game over with the final score and the best score, hides the pause button [R9.4]', async () => {
    const p = await boot({ best: '500' });
    const cs = p.overFrames();
    expect(p.texts(cs)).toEqual(expect.arrayContaining(['Game over', 'Score 20', 'Best 500', 'Tap or press Enter to play again']));
    expect(p.btn.style.display).toBe('none');
  });
  it('a score above the stored best is shown as the best [R9.4]', async () => {
    const p = await boot({ best: '5' });
    const cs = p.overFrames();
    expect(p.texts(cs)).toEqual(expect.arrayContaining(['Score 20', 'Best 20']));
  });
  it('the final score and best are not shown while playing [R9.4]', async () => {
    const p = await boot({ best: '500' });
    const t = p.texts(p.frame());
    expect(t).toContain('Score 0');
    expect(t).not.toContain('Best 500');
    expect(t).not.toContain('Game over');
    expect(p.btn.style.display).toBe('');
  });
  it('reads the best score from localStorage key lantern-night-best at start and passes it to the Engine [R9.6]', async () => {
    const p = await boot({ best: '1234' });
    expect(p.gets).toEqual(['lantern-night-best']);
    expect(p.texts(p.overFrames())).toContain('Best 1234');
  });
  it('writes the best score once, when the game ends [R9.6]', async () => {
    const p = await boot({ best: '5' });
    p.frames(100);
    expect(p.sets).toEqual([]);
    p.overFrames();
    p.frames(5);
    expect(p.sets).toEqual([['lantern-night-best', '20']]);
  });
  it('writes the kept best when the score is lower [R9.6]', async () => {
    const p = await boot({ best: '500' });
    p.overFrames();
    expect(p.sets).toEqual([['lantern-night-best', '500']]);
  });
  it('a restart after game over starts a new game that keeps the best [R9.6]', async () => {
    const p = await boot({ best: '5' });
    p.overFrames();
    p.canvasL.fire('pointerdown', { clientX: 20, pointerId: 1 });
    const cs = p.frame();
    expect(p.texts(cs)).toContain('Score 0');
    expect(p.texts(cs)).not.toContain('Game over');
    expect(p.btn.style.display).toBe('');
    // the pointerdown on the over screen only restarts: the ghost does not move
    expect(p.ghostX(p.frame())).toBeCloseTo(180, 6);
  });
  it('Enter or Space restart a finished game, but do nothing during play [R9.4]', async () => {
    for (const k of ['Enter', ' ']) {
      const p = await boot();
      const during = key(k);
      p.winL.fire('keydown', during);
      expect(during.preventDefault).not.toHaveBeenCalled();
      p.overFrames();
      const e = key(k);
      p.winL.fire('keydown', e);
      expect(e.preventDefault).toHaveBeenCalledTimes(1);
      expect(p.texts(p.frame())).toContain('Score 0');
    }
  });
  it('the Pause button does nothing after game over [R9.4]', async () => {
    const p = await boot();
    p.overFrames();
    p.btnL.fire('click');
    const t = p.texts(p.frame());
    expect(t).toContain('Game over');
    expect(t).not.toContain('Paused');
  });
});

describe('page: best score storage is defensive', () => {
  const bad = ['abc', '', '-5', '1.5', ' 7', '7 ', '1e3', '0x10', '+4', '99999999999999999999', 'NaN'];
  it('a stored value that is not a non-negative integer gives a best of 0 [R9.7]', async () => {
    for (const value of bad) {
      const p = await boot({ best: value });
      expect(p.texts(p.overFrames()), JSON.stringify(value)).toContain('Best 20');
    }
  });
  it('a stored valid integer is the best, the higher of it and the score [R9.7]', async () => {
    for (const [value, best] of [['0', 20], ['7', 20], ['20', 20], ['21', 21], ['9007199254740991', 9007199254740991]] as const) {
      const p = await boot({ best: value });
      expect(p.texts(p.overFrames()), value).toContain(`Best ${best}`);
    }
  });
  it('nothing stored gives a best of 0 [R9.7]', async () => {
    const p = await boot({ best: null });
    expect(p.texts(p.overFrames())).toContain('Best 20');
  });
  it('a localStorage that throws on read and write keeps the game running [R9.7]', async () => {
    const p = await boot({ storage: 'throws' });
    const t = p.texts(p.overFrames());
    expect(t).toContain('Best 20');
    expect(t).toContain('Score 20');
  });
  it('a missing localStorage keeps the game running [R9.7]', async () => {
    const p = await boot({ storage: 'missing' });
    expect(p.texts(p.overFrames())).toContain('Best 20');
  });
  it('a localStorage that refuses to write keeps the game running and the screen shows the scores [R9.7]', async () => {
    const p = await boot({ best: '5', setThrows: true });
    expect(p.texts(p.overFrames())).toEqual(expect.arrayContaining(['Score 20', 'Best 20']));
  });
});

describe('page: look', () => {
  it('the sky is deep purple and a large moon of radius 90 is drawn [R12.1]', async () => {
    const p = await boot();
    const cs = p.frame();
    const stops = cs.filter((c) => c.fn === 'stop').map((c) => c.args[1]);
    expect(stops.slice(0, 3)).toEqual(['#1a0b2e', '#2a1148', '#5a2470']);
    const moon = cs.filter((c) => c.fn === 'arc' && c.args[2] === 90);
    expect(moon).toHaveLength(1);
    expect(moon[0]?.args.slice(0, 2)).toEqual([230, 190]);
    expect(moon[0]?.fill).toBe('#f5ecd0');
  });
  it('the score text and the lantern are warm orange [R12.2]', async () => {
    const p = await boot();
    const cs = p.frame();
    const score = cs.find((c) => c.fn === 'fillText' && c.args[0] === 'Score 0');
    expect(score?.fill).toBe('#ff8c1a');
    expect(score?.args.slice(1)).toEqual([12, 28]);
    const lantern = cs.filter((c) => c.fn === 'fillRect' && c.fill === '#ff8c1a');
    expect(lantern).toHaveLength(1);
    expect(lantern[0]?.args[2]).toBe(14);
  });
  it('the pause button is warm orange with the deep purple text [R12.2]', () => {
    const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
    const block = /#pause\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/color:\s*#2a1148/);
    expect(block).toMatch(/background:\s*#ff8c1a/);
  });
  it('shows score, five hearts of which the first 3 are filled, level and streak during play [R12.4]', async () => {
    const p = await boot();
    const cs = p.frame();
    expect(p.texts(cs)).toEqual(expect.arrayContaining(['Score 0', 'Level 1', 'Streak 0']));
    const hearts = cs.filter((c) => c.fn === 'translate' && c.args[1] === 50);
    expect(hearts.map((c) => c.args[0])).toEqual([20, 46, 72, 98, 124]);
    const outlined = cs.filter((c) => c.fn === 'stroke' && c.stroke === 'rgba(255,140,26,0.4)');
    expect(outlined).toHaveLength(2);
  });
  it('a sweet, a bat and a golden pumpkin look different in shape and colour [R12.3]', async () => {
    const p = await boot({ seed: 1 }); // seed 1: first pumpkin on screen at frame 60
    const kinds = new Set<string>();
    for (let i = 0; i < 400 && kinds.size < 3; i++) {
      const cs = p.frame();
      if (cs.some((c) => c.fn === 'fillRect' && c.fill === '#ff3b3b')) kinds.add('bat'); // red eyes
      if (cs.some((c) => c.fn === 'ellipse' && c.fill === '#ffc247')) kinds.add('pumpkin'); // gold body
      if (cs.some((c) => c.fn === 'stroke' && c.stroke === '#ff6fa8')) kinds.add('sweet'); // pink wrapper
    }
    expect([...kinds].sort()).toEqual(['bat', 'pumpkin', 'sweet']);
  });
  it('the canvas is touch-action none and keeps the 360 by 640 ratio [R10.5, R10.6]', () => {
    const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
    const stage = /#stage\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(/(^|\n)canvas\s*\{([^}]*)\}/.exec(css)?.[2]).toMatch(/touch-action:\s*none/);
    expect(stage).toMatch(/aspect-ratio:\s*360\s*\/\s*640/);
    expect(stage).toMatch(/max-width:\s*100vw/);
    expect(stage).toMatch(/height:\s*100dvh/);
    expect(html).toMatch(/<canvas id="game" width="360" height="640">/);
  });
  it('the page draws and reads input only: rules come from the Engine, decisions from ui.ts [R12.6]', () => {
    const read = (f: string) => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
    const main = read('main.ts');
    const draw = read('draw.ts');
    const ui = read('ui.ts');
    expect(main).toMatch(/from '\.\.\/src\/engine\.js'/);
    expect(main).toMatch(/state = step\(state, taken\.input, dt\)/);
    expect(main).toMatch(/from '\.\/ui\.js'/);
    expect(main).toMatch(/from '\.\/draw\.js'/);
    for (const src of [main, draw, ui]) {
      expect(src).not.toMatch(/Math\.random|SWEET_POINTS|GHOST_SPEED|fallSpeed|streakMultiplier/);
    }
    expect(draw).not.toMatch(/localStorage|addEventListener|step\(/);
    expect(ui).not.toMatch(/document|window|localStorage|ctx\.|Date|performance/);
  });
});

describe('page: edges', () => {
  const lanternRects = (cs: Call[]) => cs.filter((c) => c.fn === 'fillRect' && ['#ff8c1a', '#ffe9a8', '#3a2410'].includes(String(c.fill)) && c.args[3] !== undefined && c.args[2] <= 16);
  it('with the ghost held at the right edge x = 331 the lantern body and caps end at x = 360 or less [R13.2]', async () => {
    const p = await boot();
    p.winL.fire('keydown', key('ArrowRight'));
    const cs = p.frames(40);
    expect(p.ghostX(cs)).toBe(331);
    const rects = lanternRects(cs);
    expect(rects).toHaveLength(4);
    expect(Math.max(...rects.map((c) => c.args[0] + c.args[2]))).toBe(360);
  });
  it('with the ghost held at the left edge x = 24 the ghost box starts at x = 0 [R13.3]', async () => {
    const p = await boot();
    p.winL.fire('keydown', key('ArrowLeft'));
    const cs = p.frames(40);
    expect(p.ghostX(cs)).toBe(24);
    expect(p.ghostX(cs) - 24).toBe(0);
    const rects = lanternRects(cs);
    expect(Math.min(...rects.map((c) => c.args[0]))).toBe(39);
  });
});

describe('page: sharp drawing', () => {
  const transforms = (cs: Call[]) => cs.filter((c) => c.fn === 'setTransform').map((c) => c.args);
  it('the backing size is the CSS size times the ratio before the first frame at ratio 1, 2 and 1.5 [R14.1, R14.2]', async () => {
    const cases: [number, number, number, number, number][] = [
      [1, 200, 356, 200, 356],
      [2, 200, 356, 400, 712],
      [1.5, 412.4, 733.2, 619, 1100],
    ];
    for (const [dpr, w, h, ew, eh] of cases) {
      const p = await boot({ dpr, cssW: w, cssH: h });
      expect(p.canvas.width).toBe(ew);
      expect(p.canvas.height).toBe(eh);
    }
  });
  it('a missing, zero, negative or NaN ratio is treated as 1 and the page keeps running [R14.5]', async () => {
    for (const dpr of [undefined, 0, -2, NaN, Infinity, 'x']) {
      const p = await boot({ dpr });
      expect(p.canvas.width).toBe(200);
      expect(p.canvas.height).toBe(356);
      expect(p.ghostX(p.frame())).toBe(180);
    }
  });
  it('each frame sets the transform to backing / 360 and backing / 640 before drawing [R14.6]', async () => {
    const p = await boot({ dpr: 2, cssW: 360, cssH: 640 });
    const cs = p.frame();
    expect(transforms(cs)).toEqual([[2, 0, 0, 2, 0, 0]]);
    expect(cs[0]?.fn).toBe('setTransform');
    const p2 = await boot({ dpr: 1.5, cssW: 200, cssH: 356 });
    expect(transforms(p2.frame())).toEqual([[300 / 360, 0, 0, 534 / 640, 0, 0]]);
  });
  it('the drawing in World units is the same at ratio 1 and 3 apart from the transform [R14.6]', async () => {
    const a = await boot({ dpr: 1 });
    const world = (cs: Call[]) => cs.filter((c) => c.fn !== 'setTransform').map((c) => JSON.stringify([c.fn, c.args, typeof c.fill === 'string' ? c.fill : 'gradient', c.alpha]));
    const fa = world(a.frames(3));
    const b = await boot({ dpr: 3 });
    const fb = world(b.frames(3));
    expect(fb).toEqual(fa);
    expect(fa).toContain(JSON.stringify(['arc', [230, 190, 90, 0, Math.PI * 2], '#f5ecd0', 1]));
  });
  it('a window resize recomputes the backing size and redraws at once [R14.3]', async () => {
    const p = await boot({ dpr: 2 });
    p.env.w = 300;
    p.env.h = 534;
    p.calls.length = 0;
    p.winL.fire('resize');
    expect(p.canvas.width).toBe(600);
    expect(p.canvas.height).toBe(1068);
    expect(transforms(p.calls)).toEqual([[600 / 360, 0, 0, 1068 / 640, 0, 0]]);
    expect(p.calls.some((c) => c.fn === 'fillRect')).toBe(true);
  });
  it('a canvas size change seen by the ResizeObserver recomputes the backing size and redraws [R14.3]', async () => {
    const p = await boot({ dpr: 1 });
    expect(p.roCbs).toHaveLength(1);
    p.env.w = 100;
    p.env.h = 178;
    p.calls.length = 0;
    p.roCbs[0]!();
    expect(p.canvas.width).toBe(100);
    expect(p.canvas.height).toBe(178);
    expect(transforms(p.calls)).toHaveLength(1);
  });
  it('a ratio change reported by matchMedia recomputes the size, redraws and listens again for the new ratio [R14.4]', async () => {
    const p = await boot({ dpr: 1 });
    expect(p.mqs.map((m) => m.query)).toEqual(['(resolution: 1dppx)']);
    p.env.dpr = 2;
    p.calls.length = 0;
    p.mqs[0]!.fire();
    expect(p.canvas.width).toBe(400);
    expect(p.canvas.height).toBe(712);
    expect(transforms(p.calls)).toHaveLength(1);
    expect(p.mqs.map((m) => m.query)).toEqual(['(resolution: 1dppx)', '(resolution: 2dppx)']);
  });
  it('without ResizeObserver or matchMedia the page still starts and resize still works [R14.3, R14.4]', async () => {
    const p = await boot({ dpr: 2, apis: false });
    expect(p.canvas.width).toBe(400);
    p.env.w = 100;
    p.winL.fire('resize');
    expect(p.canvas.width).toBe(200);
    expect(p.ghostX(p.frame())).toBe(180);
  });
  it('a paused game still draws its overlay after a resize [R14.7]', async () => {
    const p = await boot({ dpr: 2 });
    p.winL.fire('keydown', key('p'));
    p.frame();
    p.env.w = 100;
    p.calls.length = 0;
    p.winL.fire('resize');
    expect(p.texts(p.calls)).toContain('Paused');
  });
  it('the engine sees the same movement at ratio 1 and 3 [R14.8]', async () => {
    const xs: number[][] = [];
    for (const dpr of [1, 3]) {
      const p = await boot({ dpr });
      p.winL.fire('keydown', key('ArrowRight'));
      xs.push([p.ghostX(p.frame()), p.ghostX(p.frame())]);
    }
    expect(xs[0]).toEqual([192, 204]);
    expect(xs[1]).toEqual([192, 204]);
  });
  it('a pointer at the same CSS position sends the same direction at ratio 1 and 3 [R14.9]', async () => {
    for (const dpr of [1, 3]) {
      const p = await boot({ dpr });
      p.canvasL.fire('pointerdown', { clientX: 109, pointerId: 1 });
      expect(p.ghostX(p.frame())).toBeCloseTo(168, 6);
    }
  });
});
