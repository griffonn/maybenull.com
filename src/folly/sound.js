// Every sound is made here, with oscillators and noise: nothing to download.

let ctx;
let out;
let on = true;
try { on = localStorage.getItem('folly-sound') !== 'off'; } catch {}

export const soundOn = () => on;
export function setSound(yes) {
  on = yes;
  try { localStorage.setItem('folly-sound', yes ? 'on' : 'off'); } catch {}
}

function ready() {
  if (!on) return false;
  if (!ctx) {
    if (!navigator.userActivation?.hasBeenActive) return false;
    ctx = new AudioContext();
    out = new GainNode(ctx, { gain: 0.22 });
    out.connect(new DynamicsCompressorNode(ctx)).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return true;
}
function note(freq, at, length, { type = 'triangle', gain = 0.5, slide = 1 } = {}) {
  const t = ctx.currentTime + at;
  const osc = new OscillatorNode(ctx, { type, frequency: freq });
  const env = new GainNode(ctx, { gain: 0 });
  osc.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(env).connect(out);
  osc.start(t);
  osc.stop(t + length + 0.05);
}
function hiss(at, length, { freq = 800, gain = 0.6, q = 1 } = {}) {
  const t = ctx.currentTime + at;
  const buffer = new AudioBuffer({ length: Math.ceil(ctx.sampleRate * length), sampleRate: ctx.sampleRate });
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const src = new AudioBufferSourceNode(ctx, { buffer });
  src.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: freq, Q: q })).connect(new GainNode(ctx, { gain })).connect(out);
  src.start(t);
}
const tune = (freqs, step, opts, length = 0.25) => freqs.forEach((f, i) => note(f, i * step, length, opts));

const SOUNDS = {
  tick: () => note(900, 0, 0.05, { type: 'square', gain: 0.12 }),
  turn: () => hiss(0, 0.07, { freq: 1800, gain: 0.5 }),
  build: () => { hiss(0, 0.16, { freq: 220, gain: 1.6 }); note(120, 0, 0.16, { gain: 0.9, slide: 0.5 }); hiss(0.17, 0.06, { freq: 1500 }); hiss(0.29, 0.06, { freq: 1700 }); },
  coin: () => { note(1320, 0, 0.09, { type: 'square', gain: 0.1 }); note(1760, 0.07, 0.25, { type: 'square', gain: 0.1 }); },
  no: () => tune([180, 140], 0.11, { type: 'sawtooth', gain: 0.18 }, 0.14),
  yours: () => tune([523, 784], 0.12, { gain: 0.4 }),
  quiet: () => tune([392, 494, 587], 0.22, { type: 'sine', gain: 0.35 }, 0.7),
  loud: () => { tune([262, 262, 392, 523], 0.09, { type: 'sawtooth', gain: 0.25 }, 0.16); hiss(0.36, 0.5, { freq: 6000, gain: 0.8 }); },
  damp: () => tune([300, 420, 360, 560], 0.11, { type: 'sine', gain: 0.5, slide: 1.8 }, 0.12),
  hot: () => { hiss(0, 0.7, { freq: 2600, gain: 0.7, q: 3 }); tune([330, 415, 494], 0.14, { gain: 0.3 }); },
  green: () => tune([1568, 1760, 1568, 2093], 0.1, { type: 'sine', gain: 0.18, slide: 1.12 }, 0.09),
  odd: () => tune([440, 622, 466, 659, 494], 0.12, { type: 'sine', gain: 0.35, slide: 0.94 }, 0.3),
  passage: () => note(240, 0, 0.4, { type: 'sawtooth', gain: 0.08, slide: 1.7 }),
  prize: () => tune([523, 659, 784, 1047], 0.1, { type: 'square', gain: 0.13 }, 0.22),
  win: () => { [[392, 0], [392, 0.15], [392, 0.3], [523, 0.45], [494, 0.75], [523, 0.9], [659, 1.05]].forEach(([f, t]) => { note(f, t, 0.35, { type: 'square', gain: 0.12 }); note(f / 2, t, 0.35, { gain: 0.35 }); }); hiss(1.05, 1.2, { freq: 5000, gain: 0.7 }); },
};
SOUNDS.hall = SOUNDS.prize;

export function play(name) {
  if (ready()) SOUNDS[name]?.();
}
