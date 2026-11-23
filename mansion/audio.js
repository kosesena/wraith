// The drone, the music box and the door creak are synthesised in the browser. On top of them the garden
// plays sound effects made with ElevenLabs (scripts/sfx.py): howling wind, distant whispers, a breath close
// by and a window ghost's shriek. Everything goes through the one master gain, so Sound off silences all.
let ctx = null, master = null, reverb = null, started = false, muted = true;   // silent until the viewer turns sound on

function impulse(seconds = 3.5, decay = 2.6) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function noiseBuffer(seconds = 4) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 4; }  // brownish
  return buf;
}

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);
  reverb = ctx.createConvolver();
  reverb.buffer = impulse();
  const wet = ctx.createGain(); wet.gain.value = 0.55;
  reverb.connect(wet).connect(master);
  return true;
}

function lfo(freq, depth, target) {
  const o = ctx.createOscillator(); o.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = depth;
  o.connect(g).connect(target);
  o.start();
}

// A minor / phrygian notes for the music box (Hz)
const NOTES = [220, 233.08, 261.63, 293.66, 329.63, 349.23, 392, 440, 466.16, 523.25];

function musicBox() {
  const t = ctx.currentTime;
  const phrase = Math.random() < 0.5 ? [0, 2, 4, 1] : [7, 5, 4, 2, 1];
  phrase.forEach((n, i) => {
    const f = NOTES[n] * (Math.random() < 0.3 ? 2 : 1);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.01;
    const g = ctx.createGain();
    const at = t + i * 0.62;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.045, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, at + 2.2);
    o.connect(g); o2.connect(g);
    g.connect(reverb); g.connect(master);
    o.start(at); o2.start(at); o.stop(at + 2.3); o2.stop(at + 2.3);
  });
  setTimeout(musicBox, 7000 + Math.random() * 7000);
}

function ambience() {
  // drone: detuned low saws through a slowly breathing low-pass
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 6;
  const dg = ctx.createGain(); dg.gain.value = 0.0;
  dg.gain.linearRampToValueAtTime(0.06, ctx.currentTime + 4);
  [55, 55.35, 82.4, 110.2].forEach((f, i) => {
    const o = ctx.createOscillator(); o.type = i < 2 ? 'sawtooth' : 'triangle'; o.frequency.value = f;
    o.connect(lp); o.start();
  });
  lfo(0.05, 120, lp.frequency);
  lp.connect(dg); dg.connect(master); dg.connect(reverb);

  // wind: brown noise through a sweeping band-pass
  const n = ctx.createBufferSource(); n.buffer = noiseBuffer(); n.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 1.2;
  const wg = ctx.createGain(); wg.gain.value = 0.0;
  wg.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 5);
  lfo(0.08, 300, bp.frequency);
  lfo(0.11, 0.025, wg.gain);
  n.connect(bp).connect(wg); wg.connect(master); wg.connect(reverb);
  n.start();

  setTimeout(musicBox, 3000);
}

const sfx = {};   // name -> decoded AudioBuffer
function loadSfx(name) {
  if (sfx[name] !== undefined) return;
  sfx[name] = null;
  fetch(`./assets/sfx/${name}.mp3`).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a)).then((b) => { sfx[name] = b; }).catch(() => {});
}
// play a loaded effect once; pan -1..1 places it left or right of the listener
export function playSfx(name, { gain = 0.5, pan = 0, wet = 0.3 } = {}) {
  if (!ctx || !sfx[name]) return;
  const src = ctx.createBufferSource(); src.buffer = sfx[name];
  const g = ctx.createGain(); g.gain.value = gain;
  const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(g).connect(p); p.connect(master);
  if (wet) { const w = ctx.createGain(); w.gain.value = wet; p.connect(w).connect(reverb); }
  src.start();
}
function gardenSfx() {
  ['wind', 'whispers', 'breath', 'shriek'].forEach(loadSfx);
  // the recorded wind loops under the synthesised one
  const loopWind = () => {
    if (!sfx.wind) { setTimeout(loopWind, 500); return; }
    const src = ctx.createBufferSource(); src.buffer = sfx.wind; src.loop = true;
    const g = ctx.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(0.32, ctx.currentTime + 6);
    src.connect(g).connect(master); src.start();
  };
  loopWind();
  // now and then, whispers from somewhere in the dark, never twice from the same side
  let side = 1;
  const whisper = () => { side = -side; playSfx('whispers', { gain: 0.22, pan: side * (0.4 + Math.random() * 0.5), wet: 0.6 }); setTimeout(whisper, 26000 + Math.random() * 30000); };
  setTimeout(whisper, 14000);
}

export function startAudio() {
  if (!ensure()) return;
  if (ctx.state === 'suspended') ctx.resume();
  if (!started) { started = true; ambience(); gardenSfx(); }
}

export function setMuted(v) {
  muted = v;
  if (master) master.gain.setTargetAtTime(v ? 0 : 0.9, ctx.currentTime, 0.1);
}
export const isMuted = () => muted;

// stick-slip creak of an old hinge, ~1.6 s
export function creak() {
  if (!ensure()) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(70, t);
  o.frequency.linearRampToValueAtTime(115, t + 0.5);
  o.frequency.linearRampToValueAtTime(85, t + 1.0);
  o.frequency.linearRampToValueAtTime(140, t + 1.5);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 9;
  const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 2300; bp2.Q.value = 12;
  // amplitude chatter: the hinge grabs and releases
  const chatter = ctx.createGain(); chatter.gain.value = 0;
  const sq = ctx.createOscillator(); sq.type = 'square';
  sq.frequency.setValueAtTime(22, t); sq.frequency.linearRampToValueAtTime(38, t + 0.8); sq.frequency.linearRampToValueAtTime(17, t + 1.6);
  const sqg = ctx.createGain(); sqg.gain.value = 0.5;
  sq.connect(sqg).connect(chatter.gain);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(0.5, t + 0.08);
  env.gain.setValueAtTime(0.5, t + 1.3);
  env.gain.linearRampToValueAtTime(0, t + 1.7);
  o.connect(bp); o.connect(bp2);
  bp.connect(chatter); bp2.connect(chatter);
  chatter.connect(env); env.connect(master); env.connect(reverb);
  o.start(t); sq.start(t); o.stop(t + 1.8); sq.stop(t + 1.8);
  // the door settles against the wall
  const th = ctx.createOscillator(); th.type = 'sine';
  th.frequency.setValueAtTime(90, t + 1.65); th.frequency.exponentialRampToValueAtTime(40, t + 2.1);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0, t + 1.64); tg.gain.linearRampToValueAtTime(0.35, t + 1.67); tg.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
  th.connect(tg); tg.connect(master); tg.connect(reverb);
  th.start(t + 1.6); th.stop(t + 2.3);
}

// one stair tread giving under a foot: a short, pitched groan of old wood, ~0.4 s
export function stepCreak(k = 0) {
  if (!ctx || !started) return;
  const t = ctx.currentTime, f0 = 90 + (k % 5) * 14;
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * 1.45, t + 0.18); o.frequency.linearRampToValueAtTime(f0 * 1.1, t + 0.38);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + (k % 3) * 220; bp.Q.value = 8;
  const chatter = ctx.createGain(); chatter.gain.value = 0;
  const sq = ctx.createOscillator(); sq.type = 'square'; sq.frequency.value = 28 + (k % 4) * 5;
  const sqg = ctx.createGain(); sqg.gain.value = 0.5; sq.connect(sqg).connect(chatter.gain);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(0.32, t + 0.04); env.gain.linearRampToValueAtTime(0, t + 0.42);
  o.connect(bp).connect(chatter).connect(env); env.connect(master); env.connect(reverb);
  o.start(t); sq.start(t); o.stop(t + 0.45); sq.stop(t + 0.45);
}

// distant rolling thunder: low-passed noise with a slow, uneven decay
export function thunder() {
  if (!ctx || !started) return;
  const t = ctx.currentTime;
  const n = ctx.createBufferSource(); n.buffer = noiseBuffer(5);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(120, t + 3.5);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.9, t + 0.08);
  g.gain.linearRampToValueAtTime(0.35, t + 0.6);
  g.gain.linearRampToValueAtTime(0.6, t + 1.0);
  g.gain.exponentialRampToValueAtTime(0.001, t + 4.5);
  n.connect(lp).connect(g); g.connect(master); g.connect(reverb);
  n.start(t); n.stop(t + 5);
}

// a witch's cackle: a falling run of "ha"s with a nasal, wobbling voice (formant filters over a buzz)
export function cackle() {
  if (!ctx || !started) return;
  const t0 = ctx.currentTime;
  const out = ctx.createGain(); out.gain.value = 0.55;
  out.connect(master); out.connect(reverb);
  const formants = [[820, 6], [1250, 8], [2700, 10]];
  const syl = 8;
  for (let i = 0; i < syl; i++) {
    const t = t0 + i * 0.16 + (i > 4 ? (i - 4) * 0.02 : 0);
    const f0 = 620 - i * 28 + (i % 2) * 40;
    const src = ctx.createOscillator(); src.type = 'sawtooth';
    src.frequency.setValueAtTime(f0 * 1.15, t);
    src.frequency.exponentialRampToValueAtTime(f0 * 0.82, t + 0.13);
    const vib = ctx.createOscillator(); vib.frequency.value = 28;
    const vg = ctx.createGain(); vg.gain.value = 18;
    vib.connect(vg).connect(src.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.01, t + 0.14);
    formants.forEach(([f, q], j) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain(); g.gain.value = [1, 0.7, 0.35][j];
      src.connect(bp).connect(g).connect(env);
    });
    // breathy "h" at the start of each syllable
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(0.2);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.25, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(hp).connect(ng).connect(out);
    env.connect(out);
    src.start(t); vib.start(t); n.start(t);
    src.stop(t + 0.16); vib.stop(t + 0.16); n.stop(t + 0.06);
  }
}
