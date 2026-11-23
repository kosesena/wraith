// Unit tests for web/ui.ts: every decision the page makes. Expected values are written by hand.
import { describe, expect, it } from 'vitest';
import { newGame, type State } from '../src/engine.js';
import {
  backingSize,
  applyEvents,
  events,
  hud,
  keyDir,
  levelBannerText,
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
  overlay,
  pauseButton,
  saveBest,
  streakPopupText,
  takeInput,
  tickFx,
  type Events,
  type Fx,
  type StorageLike,
  type Ui,
} from '../web/ui.js';

const game = (over: Partial<State> = {}): State => ({ ...newGame(1), ...over });
const ui = (over: Partial<Ui> = {}): Ui => ({ ...newUi(), ...over });
const noEvents: Events = { sparkles: 0, streakPopup: false, hitFlash: false, levelBanner: false, clear: false, saveBest: null };

function store(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const gets: string[] = [];
  const sets: [string, string][] = [];
  const s: StorageLike = {
    getItem: (k) => {
      gets.push(k);
      return data.get(k) ?? null;
    },
    setItem: (k, v) => {
      sets.push([k, v]);
      data.set(k, v);
    },
  };
  return { s, gets, sets };
}
const throwing: StorageLike = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('denied');
  },
};

describe('ui: best score storage', () => {
  it('reads key lantern-night-best and returns its integer [R9.6]', () => {
    const { s, gets } = store({ 'lantern-night-best': '1234' });
    expect(loadBest(s)).toBe(1234);
    expect(gets).toEqual(['lantern-night-best']);
  });
  it('writes the best under key lantern-night-best as text [R9.6]', () => {
    const { s, sets } = store();
    saveBest(s, 20);
    expect(sets).toEqual([['lantern-night-best', '20']]);
  });
  it('stored values that are not a non-negative safe integer give 0 [R9.7]', () => {
    for (const value of ['abc', '', '-5', '1.5', ' 7', '7 ', '1e3', '0x10', '+4', '99999999999999999999', '9007199254740992', 'NaN', 'a7', '7a', '\n7']) {
      expect(loadBest(store({ 'lantern-night-best': value }).s), JSON.stringify(value)).toBe(0);
    }
  });
  it('stored digit strings give their integer [R9.7]', () => {
    for (const [value, n] of [['0', 0], ['7', 7], ['21', 21], ['9007199254740991', 9007199254740991]] as const) {
      expect(loadBest(store({ 'lantern-night-best': value }).s), value).toBe(n);
    }
  });
  it('nothing stored gives 0 [R9.7]', () => {
    expect(loadBest(store().s)).toBe(0);
  });
  it('a missing storage gives 0 and a write to it does nothing [R9.7]', () => {
    expect(loadBest(undefined)).toBe(0);
    expect(() => saveBest(undefined, 5)).not.toThrow();
  });
  it('a storage that throws gives 0 and a failed write does not throw [R9.7]', () => {
    expect(loadBest(throwing)).toBe(0);
    expect(() => saveBest(throwing, 5)).not.toThrow();
  });
});

describe('ui: keyboard', () => {
  it('Left arrow, a and A hold left; Right arrow, d and D hold right; all are handled [R10.4]', () => {
    for (const k of ['ArrowLeft', 'a', 'A']) {
      expect(onKeyDown(newUi(), k, false, 'playing')).toEqual({ ui: ui({ keyLeft: true }), handled: true });
    }
    for (const k of ['ArrowRight', 'd', 'D']) {
      expect(onKeyDown(newUi(), k, false, 'playing')).toEqual({ ui: ui({ keyRight: true }), handled: true });
    }
  });
  it('a held direction key that repeats stays held and handled [R10.4]', () => {
    expect(onKeyDown(newUi(), 'ArrowLeft', true, 'playing')).toEqual({ ui: ui({ keyLeft: true }), handled: true });
  });
  it('keyup releases only its own side, other keys change nothing [R10.4]', () => {
    const both = ui({ keyLeft: true, keyRight: true });
    for (const k of ['ArrowLeft', 'a', 'A']) expect(onKeyUp(both, k)).toEqual(ui({ keyRight: true }));
    for (const k of ['ArrowRight', 'd', 'D']) expect(onKeyUp(both, k)).toEqual(ui({ keyLeft: true }));
    expect(onKeyUp(both, 'x')).toEqual(both);
  });
  it('blur releases both keys and keeps the pointer [R10.4]', () => {
    expect(onBlur(ui({ keyLeft: true, keyRight: true, pointerDir: 1, pointerId: 3 }))).toEqual(ui({ pointerDir: 1, pointerId: 3 }));
  });
  it('key direction: left only -1, right only +1, both or none 0 [R10.4]', () => {
    expect(keyDir(ui({ keyLeft: true }))).toBe(-1);
    expect(keyDir(ui({ keyRight: true }))).toBe(1);
    expect(keyDir(ui({ keyLeft: true, keyRight: true }))).toBe(0);
    expect(keyDir(ui())).toBe(0);
  });
  it('unrelated keys are not handled and change nothing [R10.4]', () => {
    expect(onKeyDown(newUi(), 'x', false, 'playing')).toEqual({ ui: newUi(), handled: false });
    expect(onKeyDown(newUi(), 'x', false, 'over')).toEqual({ ui: newUi(), handled: false });
  });
  it('p, P and Escape request a pause toggle, a repeat does not [R12.5]', () => {
    for (const k of ['p', 'P', 'Escape']) {
      expect(onKeyDown(newUi(), k, false, 'playing')).toEqual({ ui: ui({ wantPause: true }), handled: true });
      expect(onKeyDown(newUi(), k, true, 'playing')).toEqual({ ui: newUi(), handled: false });
    }
  });
  it('Enter and Space request a restart only when the game is over [R9.4]', () => {
    for (const k of ['Enter', ' ']) {
      expect(onKeyDown(newUi(), k, false, 'over')).toEqual({ ui: ui({ wantRestart: true }), handled: true });
      expect(onKeyDown(newUi(), k, false, 'playing')).toEqual({ ui: newUi(), handled: false });
      expect(onKeyDown(newUi(), k, false, 'paused')).toEqual({ ui: newUi(), handled: false });
    }
  });
});

describe('ui: pointer', () => {
  it('a press left of the middle sends -1 and captures the pointer [R10.1]', () => {
    // rect left 10, width 200: middle at 110
    expect(onPointerDown(newUi(), 109, 10, 200, 7, 'playing')).toEqual({ ui: ui({ pointerDir: -1, pointerId: 7 }), capture: true });
    expect(onPointerDown(newUi(), 10, 10, 200, 7, 'playing').ui.pointerDir).toBe(-1);
  });
  it('a press on or right of the middle sends +1 [R10.2]', () => {
    expect(onPointerDown(newUi(), 110, 10, 200, 2, 'paused')).toEqual({ ui: ui({ pointerDir: 1, pointerId: 2 }), capture: true });
    expect(onPointerDown(newUi(), 209, 10, 200, 2, 'playing').ui.pointerDir).toBe(1);
  });
  it('a press on the game-over screen only requests a restart [R9.4]', () => {
    expect(onPointerDown(newUi(), 20, 10, 200, 1, 'over')).toEqual({ ui: ui({ wantRestart: true }), capture: false });
  });
  it('releasing the pressing pointer sends 0, another pointer changes nothing [R10.3]', () => {
    const held = ui({ pointerDir: 1, pointerId: 4 });
    expect(onPointerRelease(held, 4)).toEqual(newUi());
    expect(onPointerRelease(held, 5)).toEqual(held);
  });
});

describe('ui: frame input', () => {
  it('the pointer direction wins over the keys while pressed [R10.1, R10.4]', () => {
    expect(takeInput(ui({ keyRight: true, pointerDir: -1, pointerId: 1 })).input.dir).toBe(-1);
    expect(takeInput(ui({ keyLeft: true, pointerDir: 1, pointerId: 1 })).input.dir).toBe(1);
  });
  it('with no pointer the keys decide the direction [R10.4]', () => {
    expect(takeInput(ui({ keyRight: true })).input.dir).toBe(1);
    expect(takeInput(ui({ keyLeft: true })).input.dir).toBe(-1);
  });
  it('the pause and restart requests are sent once, then cleared [R12.5, R9.4]', () => {
    const r = takeInput(ui({ wantPause: true, wantRestart: true, keyLeft: true }));
    expect(r.input).toEqual({ dir: -1, togglePause: true, restart: true });
    expect(r.ui).toEqual(ui({ keyLeft: true }));
    expect(takeInput(r.ui).input).toEqual({ dir: -1, togglePause: false, restart: false });
  });
});

describe('ui: pause button and visibility', () => {
  it('the pause button requests a toggle unless the game is over [R12.5, R9.4]', () => {
    expect(onPauseClick(newUi(), 'playing')).toEqual(ui({ wantPause: true }));
    expect(onPauseClick(newUi(), 'paused')).toEqual(ui({ wantPause: true }));
    expect(onPauseClick(newUi(), 'over')).toEqual(newUi());
  });
  it('the page turning hidden while playing requests a pause [R8.5]', () => {
    expect(onVisibility(newUi(), true, 'playing')).toEqual(ui({ wantPause: true }));
  });
  it('visible again, hidden while paused or hidden after game over do nothing [R8.5]', () => {
    expect(onVisibility(newUi(), false, 'playing')).toEqual(newUi());
    expect(onVisibility(newUi(), true, 'paused')).toEqual(newUi());
    expect(onVisibility(newUi(), true, 'over')).toEqual(newUi());
  });
  it('the button reads Resume while paused, Pause otherwise, and hides after game over [R12.5, R9.4]', () => {
    expect(pauseButton('playing')).toEqual({ label: 'Pause', hidden: false });
    expect(pauseButton('paused')).toEqual({ label: 'Resume', hidden: false });
    expect(pauseButton('over')).toEqual({ label: 'Pause', hidden: true });
  });
});

describe('ui: texts', () => {
  it('the HUD shows score, level, streak and five heart slots with the lives filled [R12.4]', () => {
    expect(hud(game({ score: 250, streak: 3, lives: 3 }))).toEqual({
      score: 'Score 250',
      level: 'Level 3',
      streak: 'Streak 3',
      streakHot: false,
      hearts: [true, true, true, false, false],
    });
  });
  it('the HUD hearts are all filled at 5 lives and all empty at 0 [R12.4]', () => {
    expect(hud(game({ lives: 5 })).hearts).toEqual([true, true, true, true, true]);
    expect(hud(game({ lives: 0 })).hearts).toEqual([false, false, false, false, false]);
  });
  it('the streak is marked hot from 5 in a row [R12.4]', () => {
    expect(hud(game({ streak: 4 })).streakHot).toBe(false);
    expect(hud(game({ streak: 5 })).streakHot).toBe(true);
  });
  it('the level at score 99 is 1 and at 100 is 2 in the HUD and banner [R12.4]', () => {
    expect(hud(game({ score: 99 })).level).toBe('Level 1');
    expect(levelBannerText(game({ score: 100 }))).toBe('Level 2');
  });
  it('the streak popup names the streak [R12.4]', () => {
    expect(streakPopupText(game({ streak: 10 }))).toBe('10 in a row!');
  });
  it('a paused game shows the Paused message [R12.5]', () => {
    expect(overlay(game({ status: 'paused' }))).toEqual({ title: 'Paused', lines: ['Press P or the button to resume'] });
  });
  it('a finished game shows Game over with the final score and the best [R9.4]', () => {
    expect(overlay(game({ status: 'over', score: 20, best: 500 }))).toEqual({
      title: 'Game over',
      lines: ['Score 20', 'Best 500', '', 'Tap or press Enter to play again'],
    });
  });
  it('a playing game has no overlay [R12.5, R9.4]', () => {
    expect(overlay(game())).toBeNull();
  });
});

describe('ui: events between two states', () => {
  it('the same state gives no events [R9.6]', () => {
    const s = game();
    expect(events(s, s)).toEqual(noEvents);
  });
  it('the game ending asks to store the best once [R9.6]', () => {
    const playing = game({ score: 20, best: 5 });
    const over = game({ status: 'over', score: 20, best: 20, lives: 0 });
    expect(events(playing, over).saveBest).toBe(20);
    expect(events(over, { ...over }).saveBest).toBeNull();
    expect(events(game({ status: 'paused' }), over).saveBest).toBe(20);
  });
  it('a lower final score stores the kept best [R9.6]', () => {
    expect(events(game({ best: 500 }), game({ status: 'over', score: 20, best: 500, lives: 0 })).saveBest).toBe(500);
  });
  it('no store request while playing or on restart [R9.6]', () => {
    expect(events(game(), game({ score: 10 })).saveBest).toBeNull();
    expect(events(game({ status: 'over' }), game()).saveBest).toBeNull();
  });
  it('a catch gives 6 sparkles; a streak of 5 or 10 gives a streak popup, 4, 6 and no catch do not [R12.4]', () => {
    const at = (streak: number) => events(game({ score: 0 }), game({ score: 10, streak }));
    expect(at(5)).toEqual({ ...noEvents, sparkles: 6, streakPopup: true });
    expect(at(10).streakPopup).toBe(true);
    expect(at(4)).toEqual({ ...noEvents, sparkles: 6 });
    expect(at(6).streakPopup).toBe(false);
    expect(events(game(), game({ streak: 5 })).streakPopup).toBe(false);
    expect(at(0).streakPopup).toBe(false);
  });
  it('a lost life flashes, a gained or kept life does not [R12.4]', () => {
    expect(events(game({ lives: 3 }), game({ lives: 2 })).hitFlash).toBe(true);
    expect(events(game({ lives: 3 }), game({ lives: 4 })).hitFlash).toBe(false);
    expect(events(game({ lives: 3 }), game({ lives: 3, ghostX: 100 })).hitFlash).toBe(false);
  });
  it('crossing a multiple of 100 shows the level banner [R12.4]', () => {
    expect(events(game({ score: 90 }), game({ score: 100 })).levelBanner).toBe(true);
    expect(events(game({ score: 100 }), game({ score: 110 })).levelBanner).toBe(false);
  });
  it('a restart after game over clears the effects, a pause does not [R9.5]', () => {
    expect(events(game({ status: 'over' }), game()).clear).toBe(true);
    expect(events(game({ status: 'paused' }), game()).clear).toBe(false);
    expect(events(game({ status: 'over' }), game({ status: 'over', ghostX: 1 })).clear).toBe(false);
  });
});

describe('ui: effect timers', () => {
  const fx = (over: Partial<Fx> = {}): Fx => ({ ...newFx(), ...over });
  it('a catch adds 6 sparkles at the ghost spread round a circle [R12.4]', () => {
    const r = applyEvents(newFx(), { ...noEvents, sparkles: 6 }, 100);
    expect(r.sparkles.map((s) => s.x)).toEqual([100, 100, 100, 100, 100, 100]);
    expect(r.sparkles.map((s) => s.age)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(r.sparkles.map((s) => s.angle)).toEqual([0, Math.PI / 3, (2 * Math.PI) / 3, Math.PI, (4 * Math.PI) / 3, (5 * Math.PI) / 3]);
  });
  it('popup starts at 1, flash at 0.3 s, banner at 1.5 s; no event keeps the old values [R12.4]', () => {
    const old = fx({ streakPopup: 0.2, hitFlash: 0.1, levelBanner: 0.5 });
    expect(applyEvents(old, { ...noEvents, streakPopup: true, hitFlash: true, levelBanner: true }, 0)).toEqual(
      fx({ streakPopup: 1, hitFlash: 0.3, levelBanner: 1.5 }),
    );
    expect(applyEvents(old, noEvents, 0)).toEqual(old);
  });
  it('clear empties sparkles, flash and banner [R12.4]', () => {
    const old = fx({ sparkles: [{ x: 1, age: 0, angle: 0 }], hitFlash: 0.1, levelBanner: 0.5, streakPopup: 0.5, time: 2 });
    expect(applyEvents(old, { ...noEvents, clear: true }, 0)).toEqual(fx({ streakPopup: 0.5, time: 2 }));
  });
  it('timers run down by dt while playing; sparkles end at 0.4 s [R12.4]', () => {
    const old = fx({
      sparkles: [{ x: 1, age: 0, angle: 0 }, { x: 2, age: 0.39, angle: 1 }],
      hitFlash: 0.3,
      levelBanner: 0.01,
      streakPopup: 1,
      time: 1,
    });
    const r = tickFx(old, 'playing', 0.02);
    expect(r.time).toBeCloseTo(1.02, 10);
    expect(r.sparkles).toEqual([{ x: 1, age: 0.02, angle: 0 }]);
    expect(r.hitFlash).toBeCloseTo(0.28, 10);
    expect(r.levelBanner).toBe(0);
    expect(r.streakPopup).toBeCloseTo(0.975, 10); // 1 - 0.02 / 0.8
  });
  it('a sparkle just under 0.4 s stays [R12.4]', () => {
    expect(tickFx(fx({ sparkles: [{ x: 1, age: 0.3, angle: 0 }] }), 'playing', 0.05).sparkles).toHaveLength(1);
  });
  it('a sparkle that reaches exactly 0.4 s is gone, one at 0.39 s stays [R12.4]', () => {
    expect(tickFx(fx({ sparkles: [{ x: 1, age: 0.4, angle: 0 }] }), 'playing', 0).sparkles).toEqual([]);
    expect(tickFx(fx({ sparkles: [{ x: 1, age: 0.39, angle: 0 }] }), 'playing', 0).sparkles).toEqual([{ x: 1, age: 0.39, angle: 0 }]);
  });
  it('timer dt is limited to 0.05 and a negative dt counts as 0 [R12.4]', () => {
    expect(tickFx(fx({ time: 1 }), 'playing', 1).time).toBeCloseTo(1.05, 10);
    expect(tickFx(fx({ time: 1, hitFlash: 0.2 }), 'playing', -1)).toEqual(fx({ time: 1, hitFlash: 0.2 }));
  });
  it('timers stand still while paused or over [R12.4]', () => {
    const old = fx({ hitFlash: 0.3, time: 1 });
    expect(tickFx(old, 'paused', 0.05)).toBe(old);
    expect(tickFx(old, 'over', 0.05)).toBe(old);
  });
});

describe('ui: backing size', () => {
  it('multiplies the CSS size by the ratio and rounds each side [R14.1]', () => {
    expect(backingSize(360, 640, 2)).toEqual({ width: 720, height: 1280, scaleX: 2, scaleY: 2 });
    expect(backingSize(360, 640, 1)).toEqual({ width: 360, height: 640, scaleX: 1, scaleY: 1 });
    expect(backingSize(412.4, 733.2, 1.5)).toEqual({ width: 619, height: 1100, scaleX: 619 / 360, scaleY: 1100 / 640 });
  });
  it('rounds half up and keeps at least 1 pixel [R14.1]', () => {
    expect(backingSize(100.25, 100.75, 2).width).toBe(201);
    expect(backingSize(100.25, 100.75, 2).height).toBe(202);
    expect(backingSize(0.2, 0.2, 1)).toMatchObject({ width: 1, height: 1 });
    expect(backingSize(1, 1, 0.1)).toMatchObject({ width: 1, height: 1 });
  });
  it('a missing, zero, negative, NaN or infinite ratio counts as 1 [R14.5]', () => {
    for (const dpr of [undefined, 0, -1, NaN, Infinity, -Infinity]) {
      expect(backingSize(200, 300, dpr)).toEqual({ width: 200, height: 300, scaleX: 200 / 360, scaleY: 300 / 640 });
    }
  });
  it('a ratio just above 0 is used, not replaced [R14.5]', () => {
    expect(backingSize(1000, 2000, 0.5)).toMatchObject({ width: 500, height: 1000 });
  });
  it('a CSS size that is not usable falls back to the World size [R14.10]', () => {
    for (const bad of [0, -5, NaN, undefined as unknown as number]) {
      expect(backingSize(bad, bad, 2)).toEqual({ width: 720, height: 1280, scaleX: 2, scaleY: 2 });
    }
  });
});
