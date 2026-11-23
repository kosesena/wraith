// Canvas drawing only: coordinates, colours, shapes. Every text and timer comes from ui.ts.
// Checked by eye, not by mutation (design.md "Page boundary").
import { WORLD } from '../src/engine.js';
import { HIT_FLASH_SECONDS, SPARKLE_SECONDS, hud, levelBannerText, overlay as overlayOf, streakPopupText, } from './ui.js';
const FX = {
    moonRadius: 90,
    starCount: 40,
    lanternGlowRadius: 80,
    lanternGlowPulsePerSecond: 1.0,
    batWingFlapsPerSecond: 4,
    hudFontSize: 20,
};
const SKY = '#2a1148';
const ORANGE = '#ff8c1a';
const CREAM = '#f5ecd0';
const GOLD = '#ffc247';
const stars = Array.from({ length: FX.starCount }, (_, i) => {
    // fixed pseudo-positions, no randomness needed
    const a = Math.sin(i * 12.9898) * 43758.5453;
    const b = Math.sin(i * 78.233) * 12345.6789;
    return { x: (a - Math.floor(a)) * WORLD.width, y: (b - Math.floor(b)) * 420, r: 0.8 + (i % 3) * 0.5 };
});
let ctx;
let time = 0;
function text(s, x, y, size, color, align = 'left') {
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
}
function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, WORLD.height);
    g.addColorStop(0, '#1a0b2e');
    g.addColorStop(0.55, SKY);
    g.addColorStop(1, '#5a2470');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = CREAM;
    for (const s of stars) {
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time * 2 + s.x);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
    // big moon
    const mx = 230;
    const my = 190;
    const halo = ctx.createRadialGradient(mx, my, FX.moonRadius * 0.8, mx, my, FX.moonRadius * 1.7);
    halo.addColorStop(0, 'rgba(245,236,208,0.35)');
    halo.addColorStop(1, 'rgba(245,236,208,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.arc(mx, my, FX.moonRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(200,185,150,0.45)';
    for (const [dx, dy, r] of [[-30, -20, 14], [25, 15, 18], [-10, 40, 9], [35, -40, 8]]) {
        ctx.beginPath();
        ctx.arc(mx + dx, my + dy, r, 0, Math.PI * 2);
        ctx.fill();
    }
    // ground
    ctx.fillStyle = '#12061f';
    ctx.fillRect(0, 600, WORLD.width, 40);
}
function drawGhost(x) {
    const pulse = 0.5 + 0.5 * Math.sin(time * Math.PI * 2 * FX.lanternGlowPulsePerSecond);
    const r = FX.lanternGlowRadius * (0.9 + 0.1 * pulse);
    const lx = x + 22;
    const ly = 585;
    const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, r);
    g.addColorStop(0, 'rgba(255,170,60,0.85)');
    g.addColorStop(1, 'rgba(255,140,26,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - r, ly - r, r * 2, r * 2);
    // body 48 x 48, bottom at 600
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.moveTo(x - 24, 600);
    ctx.lineTo(x - 24, 576);
    ctx.arc(x, 576, 24, Math.PI, 0);
    ctx.lineTo(x + 24, 600);
    for (let i = 0; i < 4; i++) {
        const sx = x + 24 - i * 12;
        ctx.quadraticCurveTo(sx - 3, 592, sx - 6, 600);
        ctx.quadraticCurveTo(sx - 9, 592, sx - 12, 600);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = SKY;
    ctx.beginPath();
    ctx.ellipse(x - 8, 572, 3.5, 5, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 8, 572, 3.5, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, 584, 4, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // lantern
    ctx.strokeStyle = '#3a2410';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 18, 578);
    ctx.lineTo(lx, ly - 10);
    ctx.stroke();
    ctx.fillStyle = ORANGE;
    ctx.fillRect(lx - 7, ly - 8, 14, 18);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(lx - 4, ly - 5, 8, 12);
    ctx.fillStyle = '#3a2410';
    ctx.fillRect(lx - 7, ly - 10, 14, 3);
    ctx.fillRect(lx - 7, ly + 9, 14, 3);
}
function drawSweet(it) {
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate(Math.sin(it.id + time * 2) * 0.3);
    ctx.fillStyle = '#ff6fa8';
    ctx.beginPath(); // wrapper twists
    ctx.moveTo(-16, -8);
    ctx.lineTo(-8, 0);
    ctx.lineTo(-16, 8);
    ctx.closePath();
    ctx.moveTo(16, -8);
    ctx.lineTo(8, 0);
    ctx.lineTo(16, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = ORANGE;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff6fa8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 5, -0.5, 2.6);
    ctx.stroke();
    ctx.restore();
}
function drawBat(it) {
    const flap = Math.sin((time + it.id * 0.13) * Math.PI * 2 * FX.batWingFlapsPerSecond);
    const lift = flap * 7;
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.fillStyle = '#0d0517';
    for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 4, -2);
        ctx.quadraticCurveTo(s * 14, -14 - lift, s * 16, -4 - lift);
        ctx.lineTo(s * 11, 0 - lift * 0.4);
        ctx.lineTo(s * 8, 5);
        ctx.lineTo(s * 4, 3);
        ctx.closePath();
        ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, 2, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-4, -5);
    ctx.lineTo(-3, -11);
    ctx.lineTo(0, -6);
    ctx.moveTo(4, -5);
    ctx.lineTo(3, -11);
    ctx.lineTo(0, -6);
    ctx.fill();
    ctx.fillStyle = '#ff3b3b';
    ctx.fillRect(-3, -2, 2, 2);
    ctx.fillRect(1, -2, 2, 2);
    ctx.restore();
}
function drawPumpkin(it) {
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 12;
    ctx.fillStyle = GOLD;
    for (const dx of [-8, 8, 0]) {
        ctx.beginPath();
        ctx.ellipse(dx, 2, dx === 0 ? 9 : 8, 13, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#3d7a2a';
    ctx.fillRect(-2, -14, 4, 6);
    ctx.fillStyle = '#7a3d00';
    ctx.beginPath();
    ctx.moveTo(-7, -1);
    ctx.lineTo(-3, -1);
    ctx.lineTo(-5, -5);
    ctx.closePath();
    ctx.moveTo(7, -1);
    ctx.lineTo(3, -1);
    ctx.lineTo(5, -5);
    ctx.closePath();
    ctx.moveTo(-6, 7);
    ctx.lineTo(-3, 4);
    ctx.lineTo(0, 7);
    ctx.lineTo(3, 4);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}
function drawHeart(x, y, filled) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-12, -2, -6, -12, 0, -5);
    ctx.bezierCurveTo(6, -12, 12, -2, 0, 6);
    ctx.closePath();
    if (filled) {
        ctx.fillStyle = ORANGE;
        ctx.fill();
    }
    else {
        ctx.strokeStyle = 'rgba(255,140,26,0.4)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }
    ctx.restore();
}
function overlay(title, lines) {
    ctx.fillStyle = 'rgba(20,6,36,0.72)';
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    text(title, WORLD.width / 2, 270, 40, ORANGE, 'center');
    lines.forEach((l, i) => text(l, WORLD.width / 2, 315 + i * 30, FX.hudFontSize, CREAM, 'center'));
}
export function draw(context, state, fx, backing = { scaleX: 1, scaleY: 1 }) {
    ctx = context;
    ctx.setTransform(backing.scaleX, 0, 0, backing.scaleY, 0, 0); // [R14.6] World units fill the backing surface
    time = fx.time;
    drawSky();
    for (const it of state.items) {
        if (it.kind === 'sweet')
            drawSweet(it);
        else if (it.kind === 'bat')
            drawBat(it);
        else
            drawPumpkin(it);
    }
    drawGhost(state.ghostX);
    for (const s of fx.sparkles) {
        const t = s.age / SPARKLE_SECONDS;
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.fillStyle = GOLD;
        ctx.beginPath();
        ctx.arc(s.x + Math.cos(s.angle) * 40 * t, 560 + Math.sin(s.angle) * 40 * t - 10 * t, 3, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (fx.hitFlash > 0) {
        ctx.fillStyle = `rgba(255,60,60,${0.45 * (fx.hitFlash / HIT_FLASH_SECONDS)})`;
        ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    }
    const h = hud(state);
    text(h.score, 12, 28, FX.hudFontSize, ORANGE);
    h.hearts.forEach((filled, i) => drawHeart(20 + i * 26, 50, filled));
    text(h.level, 12, 82, 16, CREAM);
    text(h.streak, 12, 104, 16, h.streakHot ? GOLD : CREAM);
    if (fx.streakPopup > 0) {
        ctx.globalAlpha = Math.min(1, fx.streakPopup);
        text(streakPopupText(state), WORLD.width / 2, 140 - (1 - fx.streakPopup) * 20, 26, GOLD, 'center');
        ctx.globalAlpha = 1;
    }
    if (fx.levelBanner > 0) {
        ctx.globalAlpha = Math.min(1, fx.levelBanner / 0.4);
        text(levelBannerText(state), WORLD.width / 2, 330, 44, ORANGE, 'center');
        ctx.globalAlpha = 1;
    }
    const o = overlayOf(state);
    if (o)
        overlay(o.title, o.lines);
}
