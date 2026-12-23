// The commentary booth: loads the recorded exchanges, decides which one is worth saying
// now, and cuts a line short when something bigger happens. It knows nothing about the mouse.

// How much an event matters. A bigger one interrupts a smaller one (from 3 up).
const RANK = {
  filler: 0, button: 1, left: 1, right: 1, up: 1, down: 1,
  idle1: 2, idle2: 2, fast: 2, click: 2, scrolldown: 2, scrollup: 2, slider: 2, select: 2, corner: 2,
  first: 3, circle: 3, shake: 3, edge: 3, bottom: 3, type: 3, boxon: 3, boxoff: 3, menu: 3, late: 3,
  kickoff: 3, half: 4, hover: 4, miss: 4.5, rage: 4, finger: 4,
  goal: 5, offside: 6, pagegoal: 5, leave: 5, back: 5,
  added: 6, win: 7, draw: 7, lose: 7, tired: 7, bored: 7, proud: 7,
};
// These can wait for a gap. Anything else is old news after two seconds.
const PATIENT = { goal: 10, pagegoal: 10, first: 14, half: 8, late: 8, finger: 8 };
// Seconds before the same thing is worth mentioning again.
const REST = { idle1: 12, idle2: 20, left: 14, right: 14, up: 14, down: 14, fast: 16, click: 9, scrolldown: 20, scrollup: 20, hover: 7, corner: 15, edge: 15, slider: 12, type: 15, button: 25, menu: 8 };
const SOUNDS = ['crowd', 'whistle', 'fulltime', 'gasp', 'roar', 'groan', 'cough'];

export class Booth {
  /** onTurn(who, text) shows a caption; onTurn(null) clears it. */
  constructor(onTurn) {
    this.onTurn = onTurn;
    this.clips = new Map();
    this.bags = {};
    this.last = {};
    this.playing = null;
    this.waiting = null;
    this.quietSince = 0;
  }

  /** Call from a click, so the browser allows sound. Resolves when there's enough to start. */
  async open(onProgress) {
    if (!this.ctx) {
      if (navigator.audioSession) navigator.audioSession.type = 'playback'; // an iPhone's silent switch
      this.ctx = new AudioContext();
      this.out = new DynamicsCompressorNode(this.ctx, { threshold: -10, ratio: 6 });
      this.out.connect(this.ctx.destination);
    }
    this.ctx.resume();
    if (!this.lines) {
      const res = await fetch('/play/lines.json');
      if (!res.ok) throw new Error(`lines: HTTP ${res.status}`);
      this.lines = await res.json();
    }
    const now = [...SOUNDS, ...this.#names('kickoff'), ...this.#names('first')].filter((n) => !this.clips.has(n));
    let done = 0;
    await Promise.all(now.map((n) => this.#load(n).then(() => onProgress(++done / now.length))));
    // The rest arrives while the match is on. A line that isn't here yet just isn't picked.
    const rest = Object.keys(this.lines).flatMap((e) => this.#names(e)).filter((n) => !this.clips.has(n));
    for (let i = 0; i < 6; i++) this.#drain(rest);
  }

  #names(event) {
    return this.lines[event].map((_, i) => `${event}-${i}`);
  }

  async #drain(queue) {
    while (queue.length) await this.#load(queue.shift()).catch(() => {});
  }

  async #load(name) {
    if (this.clips.has(name)) return;
    const res = await fetch(`/play/${name}.mp3`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    this.clips.set(name, await this.ctx.decodeAudioData(await res.arrayBuffer()));
  }

  #start(name, volume, options = {}) {
    const gain = new GainNode(this.ctx, { gain: volume });
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.clips.get(name), ...options });
    source.connect(gain).connect(this.out);
    source.start(0, options.loopStart ?? 0);
    return { gain, source };
  }

  effect(name, volume = 0.5) {
    if (this.clips.has(name)) this.#start(name, volume);
  }

  crowdIn() {
    const { duration } = this.clips.get('crowd');
    this.crowd = this.#start('crowd', 0, { loop: true, loopStart: 0.5, loopEnd: duration - 0.5 });
    this.excite(0.3);
  }

  /** 0 to 1: how loud the crowd is. */
  excite(x) {
    this.crowd?.gain.gain.setTargetAtTime(0.08 + 0.4 * x, this.ctx.currentTime, 0.4);
  }

  crowdOut() {
    this.crowd?.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5);
    this.crowd?.source.stop(this.ctx.currentTime + 3);
    this.crowd = null;
  }

  /** An unheard recording for this event, or null. Each is used once before any comes back. */
  #pick(event) {
    let bag = this.bags[event];
    if (!bag?.length) bag = this.bags[event] = this.lines[event].map((_, i) => i).sort(() => Math.random() - 0.5);
    const at = bag.findIndex((i) => this.clips.has(`${event}-${i}`));
    return at < 0 ? null : bag.splice(at, 1)[0];
  }

  /** Something happened. Say it now, keep it for the next gap, or let it go. True if said now. */
  say(event) {
    const t = this.ctx.currentTime;
    if (t - (this.last[event] ?? -99) < (REST[event] ?? 4)) return false;
    const rank = RANK[event];
    if (this.playing) {
      // Small news lets a line get going first. A goal doesn't.
      const grace = rank >= 5 ? 0 : rank === 4 ? 0.25 : 0.7;
      const cut = rank >= 3 && rank > this.playing.rank && t - this.playing.t0 >= grace;
      if (!cut) {
        if (rank >= 2 && rank >= (this.waiting?.rank ?? 0)) this.waiting = { event, rank, until: t + (PATIENT[event] ?? 2) };
        return false;
      }
    }
    const i = this.#pick(event);
    if (i === null) return false;
    this.hush();
    this.last[event] = t;
    this.waiting = null;
    const line = this.lines[event][i];
    const { gain, source } = this.#start(`${event}-${i}`, 1);
    this.playing = { event, rank, t0: t, line, turn: -1, gain, source };
    this.tick();
    return true;
  }

  /** Say it whatever else is on, and wait until it's over. */
  async insist(event) {
    this.hush();
    this.last[event] = undefined;
    if (!this.say(event)) return;
    const mine = this.playing;
    while (this.playing === mine) await new Promise((r) => setTimeout(r, 50));
  }

  hush() {
    if (!this.playing) return;
    const { gain, source } = this.playing;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
    source.stop(this.ctx.currentTime + 0.2);
    this.playing = null;
    this.waiting = null;
    this.quietSince = this.ctx.currentTime;
  }

  /** Seconds since anyone last spoke. 0 while someone is talking. */
  get quiet() {
    return this.playing ? 0 : this.ctx.currentTime - this.quietSince;
  }

  tick() {
    const t = this.ctx.currentTime;
    if (this.playing) {
      const { line, t0 } = this.playing;
      if (t - t0 >= line.d) {
        this.playing = null;
        this.quietSince = t;
      } else {
        const turn = line.t.findLastIndex(([, , at]) => t - t0 >= at);
        if (turn !== this.playing.turn) {
          this.playing.turn = turn;
          this.onTurn(...line.t[turn]);
        }
      }
    }
    if (!this.playing && this.waiting) {
      const { event, until } = this.waiting;
      this.waiting = null;
      if (t < until) this.say(event);
    }
  }
}
