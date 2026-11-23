// Lantern Night rules. Pure and deterministic: no DOM, no clock, no Math.random.

export const WORLD = { width: 360, height: 640 } as const;
export type Kind = 'sweet' | 'bat' | 'pumpkin';
export type Status = 'playing' | 'paused' | 'over';
export interface Item {
  id: number;
  kind: Kind;
  x: number;
  y: number;
}
export interface State {
  status: Status;
  ghostX: number;
  items: Item[];
  score: number;
  best: number;
  lives: number;
  streak: number;
  spawnTimer: number;
  nextId: number;
  rng: number;
}
export interface Input {
  dir: -1 | 0 | 1;
  togglePause?: boolean;
  restart?: boolean;
}

export const GHOST_SPEED = 240;
export const GHOST_HALF_WIDTH = 24;
export const GHOST_TOP = 552;
export const GHOST_BOTTOM = 600;
export const ITEM_HALF = 16;
export const MAX_LIVES = 5;
export const START_LIVES = 3;
export const SWEET_POINTS = 10;
export const MAX_DT = 0.05;

/** mulberry32: returns a value in [0, 1) and the next generator state. */
export function nextRandom(rng: number): [value: number, rng: number] {
  const a = (rng + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

export function level(score: number): number {
  return 1 + Math.floor(score / 100);
}

export function fallSpeed(lvl: number): number {
  return 120 + 30 * (lvl - 1);
}

export function spawnInterval(lvl: number): number {
  return Math.max(0.4, 1.0 - 0.08 * (lvl - 1));
}

export function streakMultiplier(streak: number): number {
  return Math.min(5, 1 + Math.floor(streak / 5));
}

function fresh(rng: number, best: number): State {
  return {
    status: 'playing',
    ghostX: 180,
    items: [],
    score: 0,
    best,
    lives: START_LIVES,
    streak: 0,
    spawnTimer: spawnInterval(1),
    nextId: 0,
    rng,
  };
}

export function newGame(seed: number, best = 0): State {
  return fresh(seed >>> 0, best);
}

function clampDt(dt: number): number {
  if (!Number.isFinite(dt)) return 0;
  return Math.min(MAX_DT, Math.max(0, dt));
}

function touches(ghostX: number, item: Item): boolean {
  return (
    item.x - ITEM_HALF < ghostX + GHOST_HALF_WIDTH &&
    item.x + ITEM_HALF > ghostX - GHOST_HALF_WIDTH &&
    item.y - ITEM_HALF < GHOST_BOTTOM &&
    item.y + ITEM_HALF > GHOST_TOP
  );
}

export function step(state: State, input: Input, rawDt: number): State {
  const dt = clampDt(rawDt);

  if (state.status === 'over') {
    if (input.restart) return fresh(state.rng, state.best);
    return state;
  }

  if (input.togglePause) {
    return { ...state, items: state.items.slice(), status: state.status === 'playing' ? 'paused' : 'playing' };
  }
  if (state.status === 'paused') return { ...state, items: state.items.slice() };

  const lvl = level(state.score);
  let ghostX = state.ghostX + input.dir * GHOST_SPEED * dt;
  ghostX = Math.min(336, Math.max(24, ghostX));

  const drop = fallSpeed(lvl) * dt;
  let { score, lives, streak, rng, nextId } = state;
  const items: Item[] = [];
  for (const it of state.items) {
    const moved: Item = { ...it, y: it.y + drop };
    if (touches(ghostX, moved)) {
      if (moved.kind === 'sweet') {
        streak += 1;
        score += SWEET_POINTS * streakMultiplier(streak);
      } else if (moved.kind === 'bat') {
        lives -= 1;
      } else {
        lives = Math.min(MAX_LIVES, lives + 1);
      }
    } else if (moved.y + ITEM_HALF >= WORLD.height) {
      if (moved.kind === 'sweet') streak = 0;
    } else {
      items.push(moved);
    }
  }

  let spawnTimer = state.spawnTimer - dt;
  while (spawnTimer <= 0) {
    const [r, rng1] = nextRandom(rng);
    const [r2, rng2] = nextRandom(rng1);
    rng = rng2;
    // r < 0.70 sweet, r < 0.95 bat, else pumpkin, in whole twentieths of r
    const slot = Math.floor(r * 20);
    const kind: Kind = slot < 14 ? 'sweet' : slot < 19 ? 'bat' : 'pumpkin';
    items.push({ id: nextId, kind, x: 16 + r2 * 328, y: -16 });
    nextId += 1;
    spawnTimer += spawnInterval(lvl);
  }

  lives = Math.max(0, lives);
  let status: Status = 'playing';
  let best = state.best;
  if (lives <= 0) {
    status = 'over';
    best = Math.max(best, score);
  }
  return { status, ghostX, items, score, best, lives, streak, spawnTimer, nextId, rng };
}
