// The /room/ page. Every pass of a room is the same length, word for word, so all 31 play at
// once, in step, and moving through them only changes how loud each one is.

const $ = (id) => document.getElementById(id);
const el = {
  room: $('room'), move: $('move'), play: $('play'), pass: $('pass'), passOut: $('pass-out'),
  strata: $('strata'), row: $('row'), head: $('head'), heard: $('heard'), left: $('left'),
  bar: $('bar'), status: $('status'), all: $('all'),
};

const FADE = 0.03; // seconds: long enough not to click

let data; // room.json
let ctx;
let master;
let loaded = null; // { room, buffers }
let voices = null; // what is sounding now: { bus, gains, sources, t0, offset }
let at = 0; // seconds into the reading, while stopped
let pass = 0; // can be between two passes
let stopAt = null; // where a found line ends
let request = 0; // the newest play or room change wins

const room = () => data[el.room.value];
const last = () => room().gens.length - 1;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function setStatus(text, kind = '') {
  el.status.textContent = text;
  el.status.dataset.kind = kind;
}

// ---------- sound ----------

async function load(name, mine) {
  if (loaded?.room === name) return true;
  loaded = null;
  const n = data[name].gens.length;
  let done = 0;
  el.bar.value = 0;
  el.bar.hidden = false;
  setStatus('Fetching the passes', 'busy');
  try {
    const buffers = await Promise.all(
      Array.from({ length: n }, async (_, g) => {
        const res = await fetch(`/room/${name}/${String(g).padStart(2, '0')}.mp3`);
        if (!res.ok) throw new Error(`pass ${g}: HTTP ${res.status}`);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        if (mine === request) el.bar.value = ++done / n;
        return buf;
      }),
    );
    if (mine !== request) return false;
    loaded = { room: name, buffers };
    setStatus('');
    return true;
  } catch (e) {
    if (mine === request) setStatus(`Error: couldn't load the recordings (${e.message}). Check your connection and press Play again.`, 'error');
    return false;
  } finally {
    if (mine === request) el.bar.hidden = true;
  }
}

/** How loud pass g is when the slider is at `pass`: an equal-power crossfade between neighbors. */
function level(g) {
  const d = Math.abs(g - pass);
  return d >= 1 ? 0 : Math.cos((d * Math.PI) / 2);
}

function silence() {
  if (!voices) return;
  const { bus, sources } = voices;
  bus.gain.setTargetAtTime(0, ctx.currentTime, FADE / 3);
  for (const s of sources) s.stop(ctx.currentTime + FADE * 2);
  voices = null;
}

function startAt(seconds) {
  silence();
  const bus = new GainNode(ctx, { gain: 0 });
  bus.connect(master);
  const t0 = ctx.currentTime + 0.02;
  const gains = [];
  const sources = loaded.buffers.map((buffer, g) => {
    const gain = new GainNode(ctx, { gain: level(g) });
    const s = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopEnd: room().seconds });
    s.connect(gain).connect(bus);
    s.start(t0, seconds);
    gains.push(gain);
    return s;
  });
  bus.gain.setTargetAtTime(1, t0, FADE / 3);
  voices = { bus, gains, sources, t0, offset: seconds, laps: 0 };
  at = seconds;
}

function pause() {
  request++;
  if (voices) at = now().t;
  silence();
  stopAt = null;
  el.bar.hidden = true;
  if (el.status.dataset.kind === 'busy') setStatus('');
  el.play.textContent = 'Play';
}

/** Seconds into the reading, and how many readings have gone by since the sound started. */
function now() {
  const s = Math.max(0, ctx.currentTime - voices.t0) + voices.offset;
  return { t: s % room().seconds, laps: Math.floor(s / room().seconds) };
}

async function play({ from = at, until = null } = {}) {
  const mine = ++request;
  silence();
  stopAt = until;
  el.play.textContent = 'Stop';
  if (!ctx) {
    // Without this, an iPhone's silent switch mutes the page.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    ctx = new AudioContext({ sampleRate: 24000 });
    master = new GainNode(ctx, { gain: 0.9 });
    master.connect(ctx.destination);
  }
  ctx.resume();
  if (!(await load(el.room.value, mine))) {
    if (mine === request) el.play.textContent = 'Play';
    return;
  }
  startAt(from);
  requestAnimationFrame(tick);
}

function tick() {
  if (!voices) return;
  const { t, laps } = now();
  const wrapped = laps > voices.laps;
  voices.laps = laps;
  at = t;
  if (stopAt !== null) {
    if (t >= stopAt || wrapped) return void (pause(), draw());
  } else if (el.move.value === 'once') {
    if (wrapped) {
      pause();
      at = 0;
      setPass(last());
      return;
    }
    setPass((t / room().seconds) * last());
  } else if (el.move.value === 'each' && wrapped) {
    if (pass >= last()) {
      pause();
      at = 0;
      draw();
      return;
    }
    setPass(Math.min(last(), Math.round(pass) + 1));
  }
  draw();
  requestAnimationFrame(tick);
}

// ---------- the picture and the words ----------

let shown = ''; // which transcript is on the page
let spans = [];

function setPass(p) {
  pass = clamp(p, 0, last());
  if (voices) voices.gains.forEach((g, i) => g.gain.setTargetAtTime(level(i), ctx.currentTime, 0.02));
  draw();
}

function write(target, words) {
  target.replaceChildren();
  return words.map(([text, , , original]) => {
    const s = document.createElement('span');
    s.textContent = text;
    if (!original) s.className = 'new';
    target.append(s, ' ');
    return s;
  });
}

function draw() {
  const g = Math.round(pass);
  const gen = room().gens[g];
  el.pass.value = pass;
  el.pass.setAttribute('aria-valuetext', `pass ${g}`);
  el.passOut.textContent = `pass ${g} of ${last()}`;
  el.row.style.top = `${(pass / (last() + 1)) * 100}%`;
  el.head.style.left = `${(at / room().seconds) * 100}%`;
  const key = `${el.room.value} ${g}`;
  if (key !== shown) {
    shown = key;
    spans = write(el.heard, gen.heard);
    el.left.textContent = `${gen.left} of ${room().words} words left`;
    for (const li of el.all.children) li.classList.toggle('here', Number(li.dataset.pass) === g);
  }
  gen.heard.forEach(([, a, b], i) => spans[i].classList.toggle('now', !!voices && at >= a && at < b));
}

function showRoom() {
  el.strata.style.setProperty('--strata', `url(/room/${el.room.value}/strata.png)`);
  el.row.style.height = `${100 / (last() + 1)}%`;
  el.pass.max = last();
  el.all.replaceChildren(
    ...room().gens.map((gen, g) => {
      const li = document.createElement('li');
      li.dataset.pass = g;
      const b = document.createElement('button');
      b.className = 'link meta';
      b.textContent = `pass ${g}`;
      b.addEventListener('click', () => {
        el.move.value = 'stay';
        setPass(g);
        play({ from: 0, until: room().seconds - 0.05 });
      });
      const p = document.createElement('p');
      write(p, gen.heard);
      li.append(b, p);
      return li;
    }),
  );
  shown = '';
  setPass(pass);
}

// ---------- controls ----------

el.play.addEventListener('click', () => {
  if (el.play.textContent === 'Stop') {
    pause();
    draw();
    return;
  }
  if (el.move.value === 'once') at = 0;
  if (el.move.value === 'each' && pass >= last()) setPass(0);
  play();
});

el.room.addEventListener('change', () => {
  const playing = el.play.textContent === 'Stop';
  pause();
  at = Math.min(at, room().seconds - 0.1);
  showRoom();
  if (playing) play();
});

/** Moving by hand takes over from the automatic movement. */
function byHand() {
  if (el.move.value === 'once') el.move.value = 'stay';
  stopAt = null;
}

el.pass.addEventListener('input', () => {
  byHand();
  setPass(Number(el.pass.value));
});

let seekX = null;
function point(e, first) {
  const r = el.strata.getBoundingClientRect();
  byHand();
  setPass(Math.floor(clamp((e.clientY - r.top) / r.height, 0, 0.999) * (last() + 1)));
  // Left and right moves in time, but only when the pointer does: the sound keeps its own pace.
  if (first || Math.abs(e.clientX - seekX) > 8) {
    seekX = e.clientX;
    at = clamp((e.clientX - r.left) / r.width, 0, 0.995) * room().seconds;
    if (voices) startAt(at);
  }
  draw();
}
el.strata.addEventListener('pointerdown', (e) => {
  el.strata.setPointerCapture(e.pointerId);
  point(e, true);
  if (!voices) play();
});
el.strata.addEventListener('pointermove', (e) => {
  if (el.strata.hasPointerCapture(e.pointerId)) point(e, false);
});

for (const b of document.querySelectorAll('[data-found]')) {
  b.addEventListener('click', () => {
    const { room: name, pass: p, from, until } = JSON.parse(b.dataset.found);
    pause();
    el.move.value = 'stay';
    el.room.value = name;
    pass = p;
    at = from;
    showRoom();
    play({ from, until });
  });
}

try {
  const res = await fetch('/room/room.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  data = await res.json();
  showRoom();
  el.play.disabled = false;
} catch (e) {
  setStatus(`Error: couldn't load the transcripts (${e.message}). Reload the page to try again.`, 'error');
}
