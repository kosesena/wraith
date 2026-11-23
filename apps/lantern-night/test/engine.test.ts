import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  fallSpeed,
  level,
  newGame,
  nextRandom,
  spawnInterval,
  step,
  streakMultiplier,
  type Input,
  type Item,
  type Kind,
  type State,
} from '../src/engine.js';

// A quiet game: the spawn timer is far away so tests control every item.
const at = (over: Partial<State> = {}): State => ({ ...newGame(1), spawnTimer: 10, ...over });
const item = (kind: Kind, x: number, y: number, id = 0): Item => ({ id, kind, x, y });
const idle: Input = { dir: 0 };
// An item sitting right on the ghost (ghost at 180, box y 552..600).
const onGhost = (kind: Kind, id = 0): Item => item(kind, 180, 576, id);

describe('engine basics', () => {
  it('a new game starts with the ghost at 180 [R1.6]', () => {
    expect(newGame(1).ghostX).toBe(180);
  });
  it('a new game sets the spawn timer to 1.0 [R2.8]', () => {
    expect(newGame(1).spawnTimer).toBe(1);
  });
  it('a new game has 3 lives [R4.4]', () => {
    expect(newGame(1).lives).toBe(3);
  });
  it('a new game has streak 0, score 0, no items, playing [R6.2]', () => {
    const g = newGame(1);
    expect(g.streak).toBe(0);
    expect(g.score).toBe(0);
    expect(g.items).toEqual([]);
    expect(g.status).toBe('playing');
  });
  it('a new game keeps the given best score [R9.5]', () => {
    expect(newGame(1, 77).best).toBe(77);
    expect(newGame(1).best).toBe(0);
  });
  it('the generator state lives in the game state, seed made unsigned 32-bit [R11.1]', () => {
    expect(newGame(1).rng).toBe(1);
    expect(newGame(-1).rng).toBe(4294967295);
  });
  it('level is 1 + floor(score / 100) [R7.1]', () => {
    expect(level(0)).toBe(1);
    expect(level(99)).toBe(1);
    expect(level(100)).toBe(2);
    expect(level(250)).toBe(3);
    expect(level(900)).toBe(10);
  });
  it('fall speed is 120 + 30 per level above 1 [R2.2]', () => {
    expect(fallSpeed(1)).toBe(120);
    expect(fallSpeed(2)).toBe(150);
    expect(fallSpeed(5)).toBe(240);
  });
  it('spawn interval is 1.0 - 0.08 per level, floored at 0.4 [R2.4]', () => {
    expect(spawnInterval(1)).toBe(1);
    expect(spawnInterval(2)).toBeCloseTo(0.92, 10);
    expect(spawnInterval(8)).toBeCloseTo(0.44, 10);
    expect(spawnInterval(9)).toBeCloseTo(0.4, 10);
    expect(spawnInterval(10)).toBe(0.4);
    expect(spawnInterval(50)).toBe(0.4);
  });
  it('streak multiplier steps at 5 and caps at 5 [R6.3]', () => {
    expect(streakMultiplier(1)).toBe(1);
    expect(streakMultiplier(4)).toBe(1);
    expect(streakMultiplier(5)).toBe(2);
    expect(streakMultiplier(9)).toBe(2);
    expect(streakMultiplier(10)).toBe(3);
    expect(streakMultiplier(15)).toBe(4);
    expect(streakMultiplier(19)).toBe(4);
    expect(streakMultiplier(20)).toBe(5);
    expect(streakMultiplier(100)).toBe(5);
  });
});

describe('random generator', () => {
  it('seed 1 gives the recorded first values and states [R11.6]', () => {
    const [v1, s1] = nextRandom(1);
    const [v2, s2] = nextRandom(s1);
    const [v3, s3] = nextRandom(s2);
    expect(v1).toBeCloseTo(0.6270739405881613, 12);
    expect(s1).toBe(1831565814);
    expect(v2).toBeCloseTo(0.002735721180215478, 12);
    expect(s2).toBe(3663131627);
    expect(v3).toBeCloseTo(0.5274470399599522, 12);
    expect(s3).toBe(1199730144);
  });
  it('seed 0 gives the recorded first value [R11.6]', () => {
    const [v, s] = nextRandom(0);
    expect(v).toBeCloseTo(0.26642920868471265, 12);
    expect(s).toBe(1831565813);
  });
  it('the same state always gives the same answer [R11.6]', () => {
    expect(nextRandom(12345)).toEqual(nextRandom(12345));
  });
});

describe('dt handling', () => {
  const move = (dt: number) => step(at(), { dir: 1 }, dt).ghostX;
  it('dt above 0.05 is treated as 0.05 [R11.5]', () => {
    expect(move(1)).toBeCloseTo(192, 9);
    expect(move(0.05)).toBeCloseTo(192, 9);
  });
  it('dt below 0.05 is used as given [R11.5]', () => {
    expect(move(0.04)).toBeCloseTo(189.6, 9);
  });
  it('negative dt is treated as 0 [R11.5]', () => {
    expect(move(-0.5)).toBe(180);
  });
  it('NaN and infinite dt are treated as 0 [R11.5]', () => {
    expect(move(NaN)).toBe(180);
    expect(move(Infinity)).toBe(180);
    expect(move(-Infinity)).toBe(180);
  });
  it('a huge dt moves items by 0.05 worth only [R11.5]', () => {
    const s = step(at({ items: [item('bat', 50, 100)] }), idle, 100);
    expect(s.items[0]?.y).toBeCloseTo(106, 9);
  });
});

describe('ghost movement', () => {
  it('direction -1 moves left by 240 x dt [R1.1]', () => {
    expect(step(at(), { dir: -1 }, 0.05).ghostX).toBeCloseTo(168, 9);
  });
  it('direction +1 moves right by 240 x dt [R1.2]', () => {
    expect(step(at(), { dir: 1 }, 0.025).ghostX).toBeCloseTo(186, 9);
  });
  it('direction 0 keeps x [R1.3]', () => {
    expect(step(at({ ghostX: 100 }), idle, 0.05).ghostX).toBe(100);
  });
  it('the left edge clamps at 24 [R1.4]', () => {
    expect(step(at({ ghostX: 30 }), { dir: -1 }, 0.05).ghostX).toBe(24);
    expect(step(at({ ghostX: 24 }), { dir: -1 }, 0.05).ghostX).toBe(24);
  });
  it('the right edge clamps at 331 [R1.4, R13.1, R13.4]', () => {
    expect(step(at({ ghostX: 330 }), { dir: 1 }, 0.05).ghostX).toBe(331);
    expect(step(at({ ghostX: 331 }), { dir: 1 }, 0.05).ghostX).toBe(331);
  });
  it('a move landing exactly on 331 is kept and one landing on 332 is clamped to 331 [R13.1, R13.4]', () => {
    expect(step(at({ ghostX: 319 }), { dir: 1 }, 0.05).ghostX).toBe(331);
    expect(step(at({ ghostX: 320 }), { dir: 1 }, 0.05).ghostX).toBe(331);
    expect(step(at({ ghostX: 331 }), { dir: -1 }, 0.05).ghostX).toBe(319);
  });
  it('a move that stays inside the range moves exactly 240 x dt [R13.4]', () => {
    expect(step(at({ ghostX: 300 }), { dir: 1 }, 0.05).ghostX).toBe(312);
    expect(step(at({ ghostX: 300 }), { dir: -1 }, 0.025).ghostX).toBe(294);
  });
  it('a new game puts the ghost at 180 [R13.5]', () => {
    expect(newGame(7).ghostX).toBe(180);
  });
  it('a move that stays inside the range is not clamped [R1.4]', () => {
    expect(step(at({ ghostX: 36 }), { dir: -1 }, 0.05).ghostX).toBeCloseTo(24, 9);
    expect(step(at({ ghostX: 100 }), { dir: 1 }, 0.05).ghostX).toBeCloseTo(112, 9);
  });
  it('the ghost box stays at y 552..600: item edge at 552 or 600 does not touch, just inside does [R1.5]', () => {
    const t = (y: number) => step(at({ items: [item('bat', 180, y)] }), idle, 0).lives;
    expect(t(536)).toBe(3); // item bottom = 552
    expect(t(536.1)).toBe(2);
    expect(t(616)).toBe(3); // item top = 600
    expect(t(615.9)).toBe(2);
  });
});

describe('falling and spawning', () => {
  it('items fall by speed x dt [R2.1]', () => {
    const s = step(at({ items: [item('bat', 50, 100)] }), idle, 0.04);
    expect(s.items[0]?.y).toBeCloseTo(104.8, 9);
  });
  it('items fall at the level 2 speed of 150 [R2.2]', () => {
    const s = step(at({ score: 100, items: [item('bat', 50, 100)] }), idle, 0.04);
    expect(s.items[0]?.y).toBeCloseTo(106, 9);
  });
  it('an item whose bottom is exactly at 640 is removed, at 639.9 it stays [R2.7]', () => {
    const s = step(at({ items: [item('bat', 50, 624), item('bat', 60, 623.9, 1)] }), idle, 0);
    expect(s.items).toEqual([item('bat', 60, 623.9, 1)]);
  });
  it('a touched item is removed [R2.7]', () => {
    const s = step(at({ items: [onGhost('bat'), item('bat', 50, 100, 1)] }), idle, 0);
    expect(s.items).toEqual([item('bat', 50, 100, 1)]);
  });
  it('items only just beside the ghost do not touch, 0.1 inside does [R2.7]', () => {
    const t = (x: number) => step(at({ items: [item('bat', x, 576)] }), idle, 0).lives;
    expect(t(220)).toBe(3); // item left edge 204 = ghost right edge
    expect(t(219.9)).toBe(2);
    expect(t(140)).toBe(3); // item right edge 156 = ghost left edge
    expect(t(140.1)).toBe(2);
  });
  it('a spawn happens when the timer passes 0, and the timer gains the interval [R2.3]', () => {
    const s = step(at({ spawnTimer: 0.01 }), idle, 0.05);
    expect(s.items.length).toBe(1);
    expect(s.spawnTimer).toBeCloseTo(0.96, 9);
  });
  it('no spawn while the timer stays above 0 [R2.3]', () => {
    const s = step(at({ spawnTimer: 0.1 }), idle, 0.05);
    expect(s.items).toEqual([]);
    expect(s.spawnTimer).toBeCloseTo(0.05, 9);
  });
  it('a timer of exactly 0 spawns [R2.3]', () => {
    const s = step(at({ spawnTimer: 0 }), idle, 0);
    expect(s.items.length).toBe(1);
    expect(s.spawnTimer).toBe(1);
  });
  it('a very late timer spawns repeatedly until positive [R2.3]', () => {
    const s = step(at({ spawnTimer: -1 }), idle, 0);
    expect(s.items.length).toBe(2);
    expect(s.items.map((i) => i.id)).toEqual([0, 1]);
    expect(s.nextId).toBe(2);
    expect(s.spawnTimer).toBe(1);
  });
  it('the next interval comes from the level at the start of the step [R7.3]', () => {
    const s = step(at({ score: 100, spawnTimer: 0.01 }), idle, 0.05);
    expect(s.spawnTimer).toBeCloseTo(0.88, 9);
  });
  it('a spawn is at y -16 with x = 16 + 328 r2 from the generator [R2.5]', () => {
    const s = step(at({ spawnTimer: 0 }), idle, 0);
    expect(s.items[0]?.y).toBe(-16);
    expect(s.items[0]?.x).toBeCloseTo(16.89731, 4);
    expect(s.rng).toBe(3663131627);
  });
  it('the second draw of a double spawn uses the next two values [R2.5]', () => {
    const s = step(at({ spawnTimer: -1 }), idle, 0);
    expect(s.items[1]?.x).toBeCloseTo(337.7847, 3);
    expect(s.items[1]?.kind).toBe('sweet');
    expect(s.rng).toBe(3031295957);
  });
  it('a spawned item is not moved or resolved in its own step [R2.1]', () => {
    const s = step(at({ spawnTimer: 0 }), idle, 0.05);
    expect(s.items[0]?.y).toBe(-16);
  });
  it('seed 0 draws a sweet, x about 16.108 [R2.6]', () => {
    const s = step({ ...at({ spawnTimer: 0 }), rng: 0 }, idle, 0);
    expect(s.items[0]?.kind).toBe('sweet');
    expect(s.items[0]?.x).toBeCloseTo(16.108156, 4);
  });
  it('seed 2 draws a bat (r = 0.734), x about 122.599 [R2.6]', () => {
    const s = step({ ...at({ spawnTimer: 0 }), rng: 2 }, idle, 0);
    expect(s.items[0]?.kind).toBe('bat');
    expect(s.items[0]?.x).toBeCloseTo(122.59949, 3);
  });
  it('r = 0.6898 (last sweet slot) is a sweet, r = 0.9236 (last bat slot) is a bat [R2.6]', () => {
    const k = (rng: number) => step({ ...at({ spawnTimer: 0 }), rng }, idle, 0).items[0]?.kind;
    expect(k(5)).toBe('sweet');
    expect(k(4)).toBe('bat');
  });
  it('seed 36 draws a pumpkin (r = 0.956), x about 325.198 [R2.6]', () => {
    const s = step({ ...at({ spawnTimer: 0 }), rng: 36 }, idle, 0);
    expect(s.items[0]?.kind).toBe('pumpkin');
    expect(s.items[0]?.x).toBeCloseTo(325.198, 2);
  });
});

describe('sweets', () => {
  it('catching a sweet adds 1 to the streak and 10 points at streak 1 [R3.1, R3.2]', () => {
    const s = step(at({ items: [onGhost('sweet')] }), idle, 0);
    expect(s.streak).toBe(1);
    expect(s.score).toBe(10);
  });
  it('a sweet keeps the lives and is removed [R3.3]', () => {
    const s = step(at({ lives: 4, items: [onGhost('sweet')] }), idle, 0);
    expect(s.lives).toBe(4);
    expect(s.items).toEqual([]);
  });
  it('the points use the streak after the increase: 4 gives 10, 5 gives 20 [R3.2, R6.3]', () => {
    expect(step(at({ streak: 3, items: [onGhost('sweet')] }), idle, 0).score).toBe(10);
    expect(step(at({ streak: 4, items: [onGhost('sweet')] }), idle, 0).score).toBe(20);
  });
  it('streak 9 gives 20, streak 10 gives 30 [R6.3]', () => {
    expect(step(at({ streak: 8, items: [onGhost('sweet')] }), idle, 0).score).toBe(20);
    expect(step(at({ streak: 9, items: [onGhost('sweet')] }), idle, 0).score).toBe(30);
  });
  it('streak 15 gives 40, streak 20 gives 50, and it stays at 50 [R6.3]', () => {
    expect(step(at({ streak: 14, items: [onGhost('sweet')] }), idle, 0).score).toBe(40);
    expect(step(at({ streak: 19, items: [onGhost('sweet')] }), idle, 0).score).toBe(50);
    expect(step(at({ streak: 24, items: [onGhost('sweet')] }), idle, 0).score).toBe(50);
    expect(step(at({ streak: 99, items: [onGhost('sweet')] }), idle, 0).score).toBe(50);
  });
  it('points are added to the existing score [R3.2]', () => {
    expect(step(at({ score: 33, streak: 4, items: [onGhost('sweet')] }), idle, 0).score).toBe(53);
  });
  it('a sweet reaching the ground sets the streak to 0 [R6.1]', () => {
    const s = step(at({ streak: 7, items: [item('sweet', 50, 624)] }), idle, 0);
    expect(s.streak).toBe(0);
    expect(s.items).toEqual([]);
  });
  it('a missed sweet keeps score and lives [R6.4]', () => {
    const s = step(at({ score: 120, lives: 2, streak: 7, items: [item('sweet', 50, 624)] }), idle, 0);
    expect(s.score).toBe(120);
    expect(s.lives).toBe(2);
  });
  it('a sweet that has not reached the ground keeps the streak [R6.1]', () => {
    const s = step(at({ streak: 7, items: [item('sweet', 50, 623.9)] }), idle, 0);
    expect(s.streak).toBe(7);
  });
  it('a missed sweet then a caught sweet in one step leaves streak 1 [R3.1, R6.1]', () => {
    const s = step(at({ streak: 2, items: [item('sweet', 50, 624, 0), onGhost('sweet', 1)] }), idle, 0);
    expect(s.streak).toBe(1);
    expect(s.score).toBe(10);
  });
});

describe('bats and pumpkins', () => {
  it('a bat touching the ghost costs 1 life and is removed [R4.1]', () => {
    const s = step(at({ items: [onGhost('bat')] }), idle, 0);
    expect(s.lives).toBe(2);
    expect(s.items).toEqual([]);
  });
  it('a bat touch keeps score and streak [R4.2]', () => {
    const s = step(at({ score: 80, streak: 6, items: [onGhost('bat')] }), idle, 0);
    expect(s.score).toBe(80);
    expect(s.streak).toBe(6);
  });
  it('a bat reaching the ground keeps lives, score and streak [R4.3]', () => {
    const s = step(at({ score: 80, streak: 6, lives: 4, items: [item('bat', 50, 624)] }), idle, 0);
    expect(s.items).toEqual([]);
    expect([s.lives, s.score, s.streak]).toEqual([4, 80, 6]);
  });
  it('a pumpkin adds a life [R5.1]', () => {
    expect(step(at({ lives: 3, items: [onGhost('pumpkin')] }), idle, 0).lives).toBe(4);
    expect(step(at({ lives: 1, items: [onGhost('pumpkin')] }), idle, 0).lives).toBe(2);
  });
  it('a pumpkin never raises lives above 5 and is still removed [R5.1]', () => {
    const s5 = step(at({ lives: 5, items: [onGhost('pumpkin')] }), idle, 0);
    expect(s5.lives).toBe(5);
    expect(s5.items).toEqual([]);
    expect(step(at({ lives: 4, items: [onGhost('pumpkin')] }), idle, 0).lives).toBe(5);
  });
  it('a pumpkin touch keeps score and streak and removes it [R5.2]', () => {
    const s = step(at({ score: 80, streak: 6, items: [onGhost('pumpkin')] }), idle, 0);
    expect([s.score, s.streak]).toEqual([80, 6]);
    expect(s.items).toEqual([]);
  });
  it('a pumpkin reaching the ground keeps lives, score and streak [R5.3]', () => {
    const s = step(at({ score: 80, streak: 6, lives: 4, items: [item('pumpkin', 50, 624)] }), idle, 0);
    expect(s.items).toEqual([]);
    expect([s.lives, s.score, s.streak]).toEqual([4, 80, 6]);
  });
});

describe('levels', () => {
  it('crossing a multiple of 100 raises the level by 1 [R7.2]', () => {
    const s = step(at({ score: 90, items: [onGhost('sweet')] }), idle, 0);
    expect(s.score).toBe(100);
    expect(level(s.score)).toBe(2);
    const t = step(at({ score: 80, streak: 4, items: [onGhost('sweet')] }), idle, 0);
    expect(t.score).toBe(100);
    expect(level(t.score)).toBe(2);
  });
  it('the new fall speed applies from the next step on, not in the crossing step [R7.3]', () => {
    const a = step(at({ score: 90, items: [onGhost('sweet'), item('bat', 50, 100, 1)] }), idle, 0.04);
    expect(a.items[0]?.y).toBeCloseTo(104.8, 9);
    const b = step(a, idle, 0.04);
    expect(b.items[0]?.y).toBeCloseTo(104.8 + 6, 9);
  });
  it('the level does not drop when a life is lost or a sweet is missed [R7.4]', () => {
    const s = step(at({ score: 100, items: [onGhost('bat'), item('sweet', 50, 624, 1)] }), idle, 0);
    expect(s.score).toBe(100);
    expect(level(s.score)).toBe(2);
  });
});

describe('pause', () => {
  it('a toggle pauses a playing game and nothing else changes, even movement [R8.1, R8.3]', () => {
    const base = at({ items: [item('bat', 50, 100)] });
    const s = step(base, { dir: 1, togglePause: true }, 0.05);
    expect(s).toEqual({ ...base, status: 'paused' });
    expect(s.items).not.toBe(base.items);
  });
  it('a toggle resumes a paused game without moving it that step [R8.2]', () => {
    const base = at({ status: 'paused', items: [item('bat', 50, 100)] });
    const s = step(base, { dir: 1, togglePause: true }, 0.05);
    expect(s).toEqual({ ...base, status: 'playing' });
    expect(s.items).not.toBe(base.items);
  });
  it('a paused game ignores direction, dt and restart [R8.3]', () => {
    const base = at({ status: 'paused', score: 40, items: [item('bat', 50, 100)], spawnTimer: 0.01 });
    expect(step(base, { dir: 1, restart: true }, 0.05)).toEqual(base);
    expect(step(base, { dir: -1 }, 5)).toEqual(base);
    expect(step(base, { dir: -1 }, 5).items).not.toBe(base.items);
  });
  it('a game that is over ignores a pause toggle [R8.4]', () => {
    const over = at({ status: 'over', lives: 0, score: 10 });
    expect(step(over, { dir: 0, togglePause: true }, 0.05)).toEqual(over);
  });
});

describe('game over', () => {
  it('losing the last life ends the game [R9.1]', () => {
    const s = step(at({ lives: 1, items: [onGhost('bat')] }), idle, 0);
    expect(s.status).toBe('over');
    expect(s.lives).toBe(0);
  });
  it('lives never show below 0 when two bats hit at once [R9.1]', () => {
    const s = step(at({ lives: 1, items: [onGhost('bat', 0), onGhost('bat', 1)] }), idle, 0);
    expect(s.status).toBe('over');
    expect(s.lives).toBe(0);
  });
  it('with 2 lives left the game keeps playing [R9.1]', () => {
    expect(step(at({ lives: 2, items: [onGhost('bat')] }), idle, 0).status).toBe('playing');
  });
  it('a game over leaves the state unchanged, whatever dir, dt or pause [R9.2]', () => {
    const over = at({ status: 'over', lives: 0, score: 30, best: 30, items: [item('bat', 50, 100)] });
    expect(step(over, { dir: 1 }, 0.05)).toEqual(over);
    expect(step(over, { dir: -1, togglePause: true }, 0.05)).toEqual(over);
  });
  it('the best score becomes the score when it is higher [R9.3]', () => {
    const s = step(at({ lives: 1, score: 30, best: 20, items: [onGhost('bat')] }), idle, 0);
    expect(s.best).toBe(30);
  });
  it('the best score stays when it is higher than the score [R9.3]', () => {
    const s = step(at({ lives: 1, score: 30, best: 50, items: [onGhost('bat')] }), idle, 0);
    expect(s.best).toBe(50);
  });
  it('the best score is not touched while playing [R9.3]', () => {
    const s = step(at({ lives: 3, score: 30, best: 20, items: [onGhost('bat')] }), idle, 0);
    expect(s.best).toBe(20);
  });
  it('a sweet caught in the last step counts for the best score [R9.3]', () => {
    const s = step(at({ lives: 1, score: 30, best: 35, items: [onGhost('bat', 0), onGhost('sweet', 1)] }), idle, 0);
    expect(s.score).toBe(40);
    expect(s.best).toBe(40);
  });
  it('restart gives a fresh game keeping the best score [R9.5]', () => {
    const over = at({
      status: 'over',
      lives: 0,
      score: 130,
      best: 130,
      streak: 4,
      ghostX: 90,
      items: [item('bat', 50, 100)],
      rng: 777,
      nextId: 9,
    });
    const s = step(over, { dir: 1, restart: true }, 0.05);
    expect(s.status).toBe('playing');
    expect(s.score).toBe(0);
    expect(s.lives).toBe(3);
    expect(s.streak).toBe(0);
    expect(s.items).toEqual([]);
    expect(s.best).toBe(130);
    expect(s.ghostX).toBe(180);
    expect(s.spawnTimer).toBe(1);
    expect(s.rng).toBe(777);
  });
  it('restart is ignored while playing [R9.5]', () => {
    const base = at({ score: 30, items: [item('bat', 50, 100)] });
    const s = step(base, { dir: 0, restart: true }, 0);
    expect(s.score).toBe(30);
    expect(s.items.length).toBe(1);
  });
});

// ---------------------------------------------------------------- properties

const inputArb = fc.record({
  dir: fc.constantFrom<-1 | 0 | 1>(-1, 0, 1),
  dt: fc.double({ min: 0, max: 0.1, noNaN: true }),
});
const runArb = fc.array(inputArb, { minLength: 1, maxLength: 150 });
const seedArb = fc.integer({ min: 0, max: 0xffffffff });

describe('properties', () => {
  it('same seed and inputs give equal states at every step [R11.2]', () => {
    fc.assert(
      fc.property(seedArb, runArb, (seed, run) => {
        let a = newGame(seed);
        let b = newGame(seed);
        for (const { dir, dt } of run) {
          a = step(a, { dir }, dt);
          b = step(b, { dir }, dt);
          expect(a).toEqual(b);
        }
      }),
    );
  });

  it('different seeds give different item positions [R11.1]', () => {
    let a = newGame(1);
    let b = newGame(2);
    for (let i = 0; i < 60; i++) {
      a = step(a, idle, 0.05);
      b = step(b, idle, 0.05);
    }
    expect(a.items.map((i) => i.x)).not.toEqual(b.items.map((i) => i.x));
  });

  it('the ghost x follows an independent clamp oracle and stays in 24..331 [R1.4, R13.1]', () => {
    fc.assert(
      fc.property(seedArb, runArb, (seed, run) => {
        let s = newGame(seed);
        let x = 180;
        for (const { dir, dt } of run) {
          const wasPlaying = s.status === 'playing';
          s = step(s, { dir }, dt);
          if (wasPlaying) x = Math.max(24, Math.min(331, x + dir * 240 * Math.min(dt, 0.05)));
          expect(s.ghostX).toBeGreaterThanOrEqual(24);
          expect(s.ghostX).toBeLessThanOrEqual(331);
          expect(s.ghostX).toBeCloseTo(x, 9);
        }
      }),
    );
  });

  it('lives stay in 0..5 and status is over exactly when lives are 0 [R5.1, R9.1]', () => {
    fc.assert(
      fc.property(seedArb, runArb, (seed, run) => {
        let s = newGame(seed);
        for (const { dir, dt } of run) {
          s = step(s, { dir }, dt);
          expect(s.lives).toBeGreaterThanOrEqual(0);
          expect(s.lives).toBeLessThanOrEqual(5);
          expect(s.status === 'over').toBe(s.lives === 0);
        }
      }),
    );
  });

  it('score and level never decrease, best never drops [R7.4]', () => {
    fc.assert(
      fc.property(seedArb, runArb, (seed, run) => {
        let s = newGame(seed, 15);
        for (const { dir, dt } of run) {
          const before = s;
          s = step(s, { dir }, dt);
          expect(s.score).toBeGreaterThanOrEqual(before.score);
          expect(Math.floor(s.score / 100)).toBeGreaterThanOrEqual(Math.floor(before.score / 100));
          expect(s.best).toBeGreaterThanOrEqual(before.best);
        }
      }),
    );
  });

  it('step never mutates the state it receives [R11.3]', () => {
    fc.assert(
      fc.property(seedArb, runArb, (seed, run) => {
        let s = newGame(seed);
        for (const { dir, dt } of run) {
          const snapshot = structuredClone(s);
          const next = step(s, { dir }, dt);
          expect(s).toEqual(snapshot);
          expect(next.items).not.toBe(s.items);
          s = next;
        }
      }),
    );
  });

  it('a paused state is unchanged by any dt or direction [R8.3]', () => {
    fc.assert(
      fc.property(
        seedArb,
        runArb,
        fc.constantFrom<-1 | 0 | 1>(-1, 0, 1),
        fc.oneof(fc.double({ noNaN: false }), fc.constant(5)),
        (seed, run, dir, dt) => {
          let s = newGame(seed);
          for (const r of run) s = step(s, { dir: r.dir }, r.dt);
          if (s.status !== 'playing') return;
          const paused = step(s, { dir: 0, togglePause: true }, 0);
          expect(paused).toEqual({ ...s, status: 'paused' });
          expect(step(paused, { dir }, dt)).toEqual(paused);
        },
      ),
    );
  });

  it('catching n sweets in a row scores the sum of a threshold oracle [R3.2, R6.3]', () => {
    const points = (k: number) => (k >= 20 ? 50 : k >= 15 ? 40 : k >= 10 ? 30 : k >= 5 ? 20 : 10);
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 }), (n) => {
        let s = at();
        let expected = 0;
        for (let k = 1; k <= n; k++) {
          s = step({ ...s, items: [onGhost('sweet')] }, idle, 0);
          expected += points(k);
          expect(s.streak).toBe(k);
          expect(s.score).toBe(expected);
        }
      }),
    );
  });

  it('a spawned item kind and x match an independent generator [R2.5, R2.6]', () => {
    const gen = (seed: number) => {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    fc.assert(
      fc.property(seedArb, (seed) => {
        const next = gen(seed);
        const r = next();
        const r2 = next();
        const kind = r < 0.7 ? 'sweet' : r < 0.95 ? 'bat' : 'pumpkin';
        const s = step({ ...at({ spawnTimer: 0 }), rng: seed }, idle, 0);
        expect(s.items[0]?.kind).toBe(kind);
        expect(s.items[0]?.x).toBeCloseTo(16 + r2 * 328, 9);
        expect(s.items[0]?.x).toBeGreaterThanOrEqual(16);
        expect(s.items[0]?.x).toBeLessThan(344);
      }),
      { numRuns: 2000 },
    );
  });

  it('the generator returns [0, 1) and advances by the mulberry constant [R11.6]', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const [v, next] = nextRandom(seed);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
        expect(next).toBe((seed + 0x6d2b79f5) % 4294967296);
      }),
    );
  });

  it('a touch is exactly an open-interval overlap of the two boxes [R2.7, R4.1]', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 24, max: 331, noNaN: true }),
        fc.double({ min: 0, max: 360, noNaN: true }),
        fc.double({ min: 400, max: 630, noNaN: true }),
        (gx, x, y) => {
          const s = step(at({ ghostX: gx, items: [item('bat', x, y)] }), idle, 0);
          const overlapX = Math.min(gx + 24, x + 16) - Math.max(gx - 24, x - 16) > 0;
          const overlapY = Math.min(600, y + 16) - Math.max(552, y - 16) > 0;
          expect(s.lives).toBe(overlapX && overlapY ? 2 : 3);
        },
      ),
    );
  });
});

describe('engine source', () => {
  const src = readFileSync(new URL('../src/engine.ts', import.meta.url), 'utf8');
  it('has no imports, browser API, Math.random or Date [R11.4]', () => {
    const code = src.replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/^\s*import\s/m);
    expect(code).not.toMatch(/Math\.random/);
    expect(code).not.toMatch(/\bDate\b/);
    expect(code).not.toMatch(/\b(document|window|localStorage|navigator|performance|requestAnimationFrame)\b/);
  });
});
