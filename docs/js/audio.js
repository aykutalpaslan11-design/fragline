// All sounds are synthesized with WebAudio, so the game ships with no audio files.
let ctx = null, master = null, noiseBuf = null;
let volume = 0.6;
const listener = { x: 0, y: 0, z: 0, yaw: 0 };

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ctx = null; }
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
export function setListener(x, y, z, yaw) { listener.x = x; listener.y = y; listener.z = z; listener.yaw = yaw; }

function out(pos, gainMul = 1, range = 18) {
  const g = ctx.createGain();
  if (!pos) { g.gain.value = gainMul; g.connect(master); return g; }
  const dx = pos[0] - listener.x, dy = pos[1] - listener.y, dz = pos[2] - listener.z;
  const d = Math.hypot(dx, dy, dz);
  g.gain.value = gainMul / (1 + (d / range) * (d / range) * 2.2);
  const rx = Math.cos(listener.yaw), rz = -Math.sin(listener.yaw);
  const pan = d > 0.5 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) * 0.85 : 0;
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(master); }
  else g.connect(master);
  // distant sounds get duller
  if (d > 12) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(700, 9000 - d * 120);
    f.connect(g); return f;
  }
  return g;
}
function noise(dest, t, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 1, attack = 0.002, decay = dur, sweep = null } = {}) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  s.connect(f); f.connect(g); g.connect(dest);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(dest, t, dur, { freq = 440, type = 'sine', gain = 0.3, to = null, attack = 0.005 } = {}) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}

const GUN = {
  rifle: { body: 1600, low: 120, dur: 0.22, gain: 1 },
  ak47: { body: 1300, low: 105, dur: 0.26, gain: 1.1 },
  pistol: { body: 2200, low: 160, dur: 0.14, gain: 0.75 },
  deagle: { body: 1200, low: 90, dur: 0.3, gain: 1.15 },
  smg: { body: 2600, low: 170, dur: 0.12, gain: 0.7 },
  sniper: { body: 900, low: 70, dur: 0.55, gain: 1.35 },
};

export function play(name, opts = {}) {
  if (!ctx || volume <= 0) return;
  const t = ctx.currentTime + 0.001;
  const pos = opts.pos || null;
  switch (name) {
    case 'shot': {
      const g = GUN[opts.kind] || GUN.rifle;
      if (opts.silenced) { const o = out(pos, 0.5, 10); noise(o, t, 0.12, { freq: 3200, q: 0.8, gain: 0.5, decay: 0.1 }); noise(o, t, 0.08, { type: 'lowpass', freq: 600, gain: 0.4 }); break; }
      const o = out(pos, g.gain, 30);
      noise(o, t, g.dur, { freq: g.body, q: 0.7, gain: 0.9, decay: g.dur });
      noise(o, t, g.dur * 1.6, { type: 'lowpass', freq: 900, gain: 0.7, decay: g.dur * 1.5, sweep: 200 });
      tone(o, t, 0.12, { freq: g.low * 1.8, to: g.low * 0.6, type: 'triangle', gain: 0.6 });
      if (!pos) noise(out(null, 0.15), t + 0.05, 0.4, { type: 'lowpass', freq: 500, gain: 0.3, attack: 0.02, decay: 0.4 }); // tail
      break;
    }
    case 'step': { const o = out(pos, opts.self ? 0.18 : 0.55, 13); noise(o, t, 0.07, { freq: 300 + Math.random() * 200, q: 1.5, gain: 0.9, decay: 0.06 }); noise(o, t + 0.015, 0.05, { freq: 2200, q: 2, gain: 0.25, decay: 0.04 }); break; }
    case 'jump': { const o = out(pos, 0.3, 10); noise(o, t, 0.08, { freq: 500, q: 1, gain: 0.6 }); break; }
    case 'land': { const o = out(pos, 0.5, 12); noise(o, t, 0.12, { type: 'lowpass', freq: 400, gain: 1 }); break; }
    case 'reload': { const o = out(pos, 0.4, 8); noise(o, t, 0.05, { freq: 3500, q: 4, gain: 0.7 }); noise(o, t + (opts.dur || 2) * 0.45, 0.06, { freq: 2500, q: 5, gain: 0.8 }); noise(o, t + (opts.dur || 2) * 0.85, 0.05, { freq: 4000, q: 5, gain: 0.9 }); break; }
    case 'draw': { const o = out(pos, 0.25, 6); noise(o, t, 0.08, { freq: 4000, q: 3, gain: 0.5 }); break; }
    case 'dry': { const o = out(pos, 0.4, 6); noise(o, t, 0.03, { freq: 5000, q: 6, gain: 0.9 }); break; }
    case 'knife': { const o = out(pos, 0.4, 8); noise(o, t, 0.2, { freq: 1800, q: 1.5, gain: 0.6, attack: 0.05, decay: 0.18, sweep: 600 }); break; }
    case 'knifehit': { const o = out(pos, 0.6, 8); noise(o, t, 0.1, { type: 'lowpass', freq: 800, gain: 1 }); break; }
    case 'knifewall': { const o = out(pos, 0.5, 8); tone(o, t, 0.15, { freq: 2400, to: 1800, type: 'square', gain: 0.08 }); noise(o, t, 0.05, { freq: 5000, q: 3, gain: 0.5 }); break; }
    case 'hit': { const o = out(null, 0.5); noise(o, t, 0.06, { type: 'lowpass', freq: 900, gain: 0.8 }); break; }
    case 'headshot': { const o = out(null, 0.5); tone(o, t, 0.22, { freq: 1900, to: 1400, type: 'triangle', gain: 0.35 }); noise(o, t, 0.05, { freq: 6000, q: 2, gain: 0.5 }); break; }
    case 'hurt': { const o = out(null, 0.5); noise(o, t, 0.12, { type: 'lowpass', freq: 500, gain: 0.9 }); break; }
    case 'impact': { const o = out(pos, 0.25, 10); noise(o, t, 0.05, { freq: 2500 + Math.random() * 2000, q: 2, gain: 0.6 }); break; }
    case 'bounce': { const o = out(pos, 0.4, 10); tone(o, t, 0.06, { freq: 900, to: 600, type: 'square', gain: 0.1 }); break; }
    case 'beep': { const o = out(pos, 0.5, 25); tone(o, t, 0.09, { freq: 2100, type: 'square', gain: 0.12 }); break; }
    case 'plant': { const o = out(pos, 0.35, 8); for (let i = 0; i < 7; i++) tone(o, t + i * 0.32, 0.07, { freq: 1200 + i * 90, type: 'square', gain: 0.08 }); break; }
    case 'explode': {
      const o = out(pos, opts.big ? 2 : 1.3, opts.big ? 60 : 35);
      noise(o, t, opts.big ? 2.2 : 1.1, { type: 'lowpass', freq: 1400, gain: 1, decay: opts.big ? 2 : 1, sweep: 80 });
      tone(o, t, 0.5, { freq: 90, to: 30, type: 'sine', gain: 0.9 });
      break;
    }
    case 'flash': { const o = out(pos, 1, 30); noise(o, t, 0.3, { freq: 3000, q: 0.5, gain: 1, decay: 0.3 }); break; }
    case 'ring': { const o = out(null, Math.min(0.5, opts.strength || 0.5)); tone(o, t, opts.dur || 2, { freq: 3800, type: 'sine', gain: 0.25, attack: 0.05 }); break; }
    case 'smoke': { const o = out(pos, 0.6, 20); noise(o, t, 2.2, { freq: 900, q: 0.4, gain: 0.5, attack: 0.1, decay: 2.1, sweep: 300 }); break; }
    case 'zoom': { const o = out(null, 0.2); noise(o, t, 0.05, { freq: 4000, q: 4, gain: 0.5 }); break; }
    case 'buy': { const o = out(null, 0.25); tone(o, t, 0.08, { freq: 880, type: 'triangle', gain: 0.3 }); tone(o, t + 0.07, 0.1, { freq: 1320, type: 'triangle', gain: 0.25 }); break; }
    case 'click': { const o = out(null, 0.2); tone(o, t, 0.04, { freq: 1200, type: 'triangle', gain: 0.25 }); break; }
    case 'tick': { const o = out(null, 0.18); tone(o, t, 0.03, { freq: 2400 + Math.random() * 300, type: 'square', gain: 0.12 }); break; }
    case 'reveal': {
      const o = out(null, 0.5);
      const notes = opts.rare ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
      notes.forEach((f, i) => tone(o, t + i * 0.09, 0.5, { freq: f, type: 'triangle', gain: 0.25 }));
      break;
    }
    case 'roundwin': { const o = out(null, 0.35); [392, 523, 659, 784].forEach((f, i) => tone(o, t + i * 0.12, 0.45, { freq: f, type: 'sawtooth', gain: 0.08 })); break; }
    case 'roundlose': { const o = out(null, 0.35); [523, 466, 392, 311].forEach((f, i) => tone(o, t + i * 0.14, 0.45, { freq: f, type: 'sawtooth', gain: 0.07 })); break; }
    case 'go': { const o = out(null, 0.3); tone(o, t, 0.25, { freq: 660, type: 'square', gain: 0.08 }); tone(o, t + 0.2, 0.35, { freq: 990, type: 'square', gain: 0.08 }); break; }
    case 'levelup': { const o = out(null, 0.5);[523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(o, t + i * 0.08, 0.6, { freq: f, type: 'triangle', gain: 0.22 })); break; }
    case 'match': { const o = out(null, 0.4); tone(o, t, 0.15, { freq: 880, type: 'square', gain: 0.1 }); tone(o, t + 0.18, 0.15, { freq: 880, type: 'square', gain: 0.1 }); tone(o, t + 0.36, 0.4, { freq: 1320, type: 'square', gain: 0.1 }); break; }
  }
}
export function shotKind(weaponId) {
  return { ak47: 'ak47', m4a1: 'rifle', famas: 'rifle', glock: 'pistol', usp: 'pistol', deagle: 'deagle', mp9: 'smg', awm: 'sniper' }[weaponId] || 'rifle';
}
