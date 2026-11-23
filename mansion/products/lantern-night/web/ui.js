// Every decision the page makes. Pure: no DOM, no canvas, no clock, no global storage.
// Drawing lives in draw.ts, wiring in main.ts. See design.md "Page boundary".
import { MAX_LIVES, WORLD, level } from '../src/engine.js';
export const STORAGE_KEY = 'lantern-night-best';
export const STREAK_POPUP_MIN = 5;
export const SPARKLE_COUNT = 6;
export const SPARKLE_SECONDS = 0.4;
export const HIT_FLASH_SECONDS = 0.3;
export const LEVEL_BANNER_SECONDS = 1.5;
export const STREAK_POPUP_SECONDS = 0.8;
export const MAX_FX_DT = 0.05;
export function loadBest(storage) {
    try {
        // A missing storage throws here and a null/undefined value becomes "null"/"undefined"; both end as 0.
        const raw = storage.getItem(STORAGE_KEY);
        if (!/^\d+$/.test(String(raw)))
            return 0;
        const n = Number(raw);
        return Number.isSafeInteger(n) ? n : 0;
    }
    catch {
        return 0;
    }
}
export function saveBest(storage, best) {
    try {
        storage.setItem(STORAGE_KEY, String(best)); // a missing storage throws and is ignored below
    }
    catch {
        // storage unavailable: keep playing
    }
}
export function newUi() {
    return { keyLeft: false, keyRight: false, pointerDir: 0, pointerId: null, wantPause: false, wantRestart: false };
}
const LEFT_KEYS = ['ArrowLeft', 'a', 'A'];
const RIGHT_KEYS = ['ArrowRight', 'd', 'D'];
const PAUSE_KEYS = ['p', 'P', 'Escape'];
const RESTART_KEYS = ['Enter', ' '];
/** `handled` tells the wiring to call preventDefault. */
export function onKeyDown(ui, key, repeat, status) {
    if (LEFT_KEYS.includes(key))
        return { ui: { ...ui, keyLeft: true }, handled: true };
    if (RIGHT_KEYS.includes(key))
        return { ui: { ...ui, keyRight: true }, handled: true };
    if (PAUSE_KEYS.includes(key) && !repeat)
        return { ui: { ...ui, wantPause: true }, handled: true };
    if (RESTART_KEYS.includes(key) && status === 'over')
        return { ui: { ...ui, wantRestart: true }, handled: true };
    return { ui, handled: false };
}
export function onKeyUp(ui, key) {
    if (LEFT_KEYS.includes(key))
        return { ...ui, keyLeft: false };
    if (RIGHT_KEYS.includes(key))
        return { ...ui, keyRight: false };
    return ui;
}
export function onBlur(ui) {
    return { ...ui, keyLeft: false, keyRight: false };
}
/** `capture` tells the wiring to capture the pointer. */
export function onPointerDown(ui, clientX, rectLeft, rectWidth, pointerId, status) {
    if (status === 'over')
        return { ui: { ...ui, wantRestart: true }, capture: false };
    const dir = clientX < rectLeft + rectWidth / 2 ? -1 : 1;
    return { ui: { ...ui, pointerDir: dir, pointerId }, capture: true };
}
export function onPointerRelease(ui, pointerId) {
    if (pointerId !== ui.pointerId)
        return ui;
    return { ...ui, pointerDir: 0, pointerId: null };
}
export function onPauseClick(ui, status) {
    return status !== 'over' ? { ...ui, wantPause: true } : ui;
}
export function onVisibility(ui, hidden, status) {
    return hidden && status === 'playing' ? { ...ui, wantPause: true } : ui;
}
export function keyDir(ui) {
    if (ui.keyLeft === ui.keyRight)
        return 0;
    return ui.keyLeft ? -1 : 1;
}
/** The Engine input for one frame; the one-shot requests are cleared in the returned Ui. */
export function takeInput(ui) {
    const input = {
        dir: ui.pointerDir !== 0 ? ui.pointerDir : keyDir(ui),
        togglePause: ui.wantPause,
        restart: ui.wantRestart,
    };
    return { input, ui: { ...ui, wantPause: false, wantRestart: false } };
}
export function hud(s) {
    return {
        score: `Score ${s.score}`,
        level: `Level ${level(s.score)}`,
        streak: `Streak ${s.streak}`,
        streakHot: s.streak >= STREAK_POPUP_MIN,
        hearts: Array.from({ length: MAX_LIVES }, (_, i) => i < s.lives),
    };
}
export function overlay(s) {
    if (s.status === 'paused')
        return { title: 'Paused', lines: ['Press P or the button to resume'] };
    if (s.status === 'over') {
        return { title: 'Game over', lines: [`Score ${s.score}`, `Best ${s.best}`, '', 'Tap or press Enter to play again'] };
    }
    return null;
}
export function pauseButton(status) {
    return { label: status === 'paused' ? 'Resume' : 'Pause', hidden: status === 'over' };
}
export function streakPopupText(s) {
    return `${s.streak} in a row!`;
}
export function levelBannerText(s) {
    return `Level ${level(s.score)}`;
}
export function events(prev, next) {
    const caught = next.score > prev.score;
    return {
        sparkles: caught ? SPARKLE_COUNT : 0,
        streakPopup: caught && next.streak >= STREAK_POPUP_MIN && next.streak % 5 === 0,
        hitFlash: next.lives < prev.lives,
        levelBanner: level(next.score) > level(prev.score),
        clear: prev.status === 'over' && next.status === 'playing',
        saveBest: prev.status !== 'over' && next.status === 'over' ? next.best : null, // [R9.6]
    };
}
export function newFx() {
    return { sparkles: [], hitFlash: 0, levelBanner: 0, streakPopup: 0, time: 0 };
}
export function applyEvents(fx, e, ghostX) {
    const made = Array.from({ length: e.sparkles }, (_, i) => ({
        x: ghostX,
        age: 0,
        angle: (i / e.sparkles) * Math.PI * 2,
    }));
    let next = {
        ...fx,
        sparkles: [...fx.sparkles, ...made],
        streakPopup: e.streakPopup ? 1 : fx.streakPopup,
        hitFlash: e.hitFlash ? HIT_FLASH_SECONDS : fx.hitFlash,
        levelBanner: e.levelBanner ? LEVEL_BANNER_SECONDS : fx.levelBanner,
    };
    if (e.clear)
        next = { ...next, sparkles: [], hitFlash: 0, levelBanner: 0 };
    return next;
}
/** Effects only run while the game is playing. */
export function tickFx(fx, status, rawDt) {
    if (status !== 'playing')
        return fx;
    const d = Math.min(Math.max(rawDt, 0), MAX_FX_DT);
    return {
        time: fx.time + d,
        sparkles: fx.sparkles.map((s) => ({ ...s, age: s.age + d })).filter((s) => s.age < SPARKLE_SECONDS),
        hitFlash: Math.max(0, fx.hitFlash - d),
        levelBanner: Math.max(0, fx.levelBanner - d),
        streakPopup: Math.max(0, fx.streakPopup - d / STREAK_POPUP_SECONDS),
    };
}
/** Backing size = CSS size x device pixel ratio, each side rounded and at least 1. A bad ratio counts as 1. */
export function backingSize(cssWidth, cssHeight, dpr) {
    const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    const side = (css, fallback) => {
        const c = Number.isFinite(css) && css > 0 ? css : fallback; // no layout yet: use the World size
        return Math.max(1, Math.round(c * ratio));
    };
    const width = side(cssWidth, WORLD.width);
    const height = side(cssHeight, WORLD.height);
    return { width, height, scaleX: width / WORLD.width, scaleY: height / WORLD.height };
}
