// Playing together without a server of our own.
//
// A table has a random secret, and it only travels in the invite link's #fragment,
// which browsers never send anywhere. Players find each other through public Nostr
// relays: open message boards that pass on short-lived notes. Every note is
// compressed and encrypted (AES-GCM) with a key made from the secret, so a relay sees
// noise and a topic it can't read. Then the host opens a direct WebRTC channel to each
// guest. Where that fails (many phone networks), the relays keep carrying the game.

import { schnorr } from '@noble/curves/secp256k1.js';

const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://offchain.pub'];
const KIND = 25117; // ephemeral: relays pass it on and don't keep it
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

const enc = new TextEncoder();
const dec = new TextDecoder();
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const toBase64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function randomId(length = 16) {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return [...crypto.getRandomValues(new Uint8Array(length))].map((b) => letters[b % letters.length]).join('');
}

export class Line {
  /** onMessage(from, body), onChange({ relays, direct }) */
  constructor({ secret, me, relays, onMessage, onChange }) {
    Object.assign(this, { secret, me, onMessage, onChange: onChange ?? (() => {}) });
    this.urls = relays?.length ? relays : RELAYS;
    this.sockets = new Map();
    this.peers = new Map(); // id → { pc, dc }
    this.seen = new Set();
    this.signer = crypto.getRandomValues(new Uint8Array(32));
    this.pubkey = hex(schnorr.getPublicKey(this.signer));
    this.away = 0;
    this.wake = () => {
      if (document.hidden) this.away = Date.now();
      // Phones cut sockets of a sleeping page without telling it.
      else if (Date.now() - this.away > 10_000) for (const ws of this.sockets.values()) ws.close();
    };
    document.addEventListener('visibilitychange', this.wake);
    this.ready = this.open();
  }

  async open() {
    this.topic = hex(await sha(`airtight topic ${this.secret}`));
    this.key = await crypto.subtle.importKey('raw', await sha(`airtight key ${this.secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
    for (const url of this.urls) this.dial(url, 1000);
  }

  dial(url, pause) {
    if (this.closed) return;
    let ws;
    try { ws = new WebSocket(url); } catch { return; }
    this.sockets.set(url, ws);
    ws.onopen = () => {
      pause = 1000;
      ws.send(JSON.stringify(['REQ', 'table', { kinds: [KIND], '#t': [this.topic], limit: 1 }]));
      this.changed();
      this.onOpen?.();
    };
    ws.onmessage = (e) => {
      try {
        const [type, , event] = JSON.parse(e.data);
        if (type === 'EVENT' && event.kind === KIND) this.receive(event.content);
      } catch { /* not for us */ }
    };
    ws.onclose = () => { this.changed(); setTimeout(() => this.dial(url, Math.min(30_000, pause * 2)), pause); };
  }

  changed() {
    this.onChange({
      relays: [...this.sockets.values()].filter((ws) => ws.readyState === WebSocket.OPEN).length,
      direct: [...this.peers].filter(([, p]) => p.dc?.readyState === 'open').map(([id]) => id),
    });
  }

  /** to: a player's id, or '*' for the whole table. */
  async send(to, body) {
    const note = { id: randomId(12), from: this.me, to, body };
    const dc = this.peers.get(to)?.dc;
    if (dc?.readyState === 'open') {
      try { dc.send(JSON.stringify(note)); return; } catch { /* use the relays */ }
    }
    await this.ready;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const packed = await pipe(enc.encode(JSON.stringify(note)), new CompressionStream('gzip'));
    const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, packed));
    const content = toBase64(new Uint8Array([...iv, ...box]));
    const created_at = Math.floor(Date.now() / 1000);
    const tags = [['t', this.topic]];
    const id = await sha(JSON.stringify([0, this.pubkey, created_at, KIND, tags, content]));
    const event = { id: hex(id), pubkey: this.pubkey, created_at, kind: KIND, tags, content, sig: hex(schnorr.sign(id, this.signer)) };
    const text = JSON.stringify(['EVENT', event]);
    for (const ws of this.sockets.values()) if (ws.readyState === WebSocket.OPEN) ws.send(text);
  }

  async receive(content) {
    const bytes = fromBase64(content);
    let note;
    try {
      const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, this.key, bytes.slice(12));
      note = JSON.parse(dec.decode(await pipe(packed, new DecompressionStream('gzip'))));
    } catch { return; } // someone else's noise
    this.take(note);
  }

  take(note) {
    if (this.closed || note.from === this.me || this.seen.has(note.id) || (note.to !== '*' && note.to !== this.me)) return;
    this.seen.add(note.id);
    if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-500));
    if (note.body.t === 'rtc') this.signal(note.from, note.body).catch(() => this.drop(note.from));
    else this.onMessage(note.from, note.body);
  }

  // ---------- the direct channel ----------

  /** The host calls this for each guest. If it doesn't work out, nothing is lost. */
  async connect(id) {
    const old = this.peers.get(id);
    if (old && (old.dc?.readyState === 'open' || Date.now() - old.at < 20_000)) return;
    this.drop(id);
    try {
      const peer = this.peer(id);
      this.channel(id, peer, peer.pc.createDataChannel('airtight'));
      await peer.pc.setLocalDescription();
      await gathered(peer.pc);
      this.send(id, { t: 'rtc', offer: peer.pc.localDescription.sdp });
    } catch { this.drop(id); }
  }

  peer(id) {
    const pc = new RTCPeerConnection({ iceServers: STUN });
    const peer = { pc, dc: null, at: Date.now() };
    this.peers.set(id, peer);
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.drop(id, peer); };
    return peer;
  }

  channel(id, peer, dc) {
    peer.dc = dc;
    dc.onopen = () => this.changed();
    dc.onclose = () => this.drop(id, peer);
    dc.onmessage = (e) => { try { this.take(JSON.parse(e.data)); } catch { /* broken note */ } };
  }

  async signal(from, { offer, answer }) {
    if (offer) {
      this.drop(from);
      const peer = this.peer(from);
      peer.pc.ondatachannel = (e) => this.channel(from, peer, e.channel);
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: offer });
      await peer.pc.setLocalDescription();
      await gathered(peer.pc);
      this.send(from, { t: 'rtc', answer: peer.pc.localDescription.sdp });
    } else if (answer) await this.peers.get(from)?.pc.setRemoteDescription({ type: 'answer', sdp: answer });
  }

  drop(id, only) {
    const peer = this.peers.get(id);
    if (!peer || (only && peer !== only)) return;
    this.peers.delete(id);
    peer.pc.close();
    this.changed();
  }

  close() {
    this.closed = true;
    document.removeEventListener('visibilitychange', this.wake);
    for (const id of [...this.peers.keys()]) this.drop(id);
    for (const ws of this.sockets.values()) { ws.onclose = null; ws.close(); }
  }
}

/** All the ways to reach this browser, or what was found in 2 seconds. */
const gathered = (pc) => new Promise((resolve) => {
  if (pc.iceGatheringState === 'complete') { resolve(); return; }
  const timer = setTimeout(resolve, 2000);
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
});
