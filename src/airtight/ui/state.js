// What the modules of the page share: the table, the view on screen and what the person looking at it is doing.

import { RIVALS } from '../data.js';
import * as E from '../engine.js';
import { randomId } from '../net.js';
import { store } from './dom.js';

export const hash = new URLSearchParams(location.hash.slice(1));
export const invited = hash.get('join');
export const relays = hash.getAll('relay').filter((r) => /^wss?:\/\//.test(r));
export const myId = store.get('airtight-id') ?? randomId();
store.set('airtight-id', myId);
/** seats: { name, kind: 'here' | 'bot' | 'net', client? }. `state` is only on the host. */
export const table = {
  host: !invited, mode: 'random', seats: [], state: null, secret: null, line: null,
  rated: null, // host: the computers' moves in a game that counts, see record.js
  hostId: null, heard: null, ticks: 0, joining: false, inside: false, // guest
};
/** What is on screen: the view, the seat looking at it, who has gone quiet and how the line is doing. */
export const cur = { game: null, viewer: null, away: [], net: { relays: 0, direct: [] } };
export const NO_TAGS = []; // none pinned yet
// tags: the modules you have tagged, in the order of E.tagValues: the highest tag first. peek: { slot, stay }, a module shown on its best spot. held: someone chose
// which station to look at, so it stays. scene: what the next render has to act out.
// spots and spot: where the module being placed could go, and which of those it is on. from: where a tag flies in from.
export const ui = { shown: 0, tags: NO_TAGS, placing: null, peek: null, room: null, curtain: null, info: null, busy: false, held: false, scene: null, flight: null, spots: [], spot: 0, from: null };
/** What the cards give away: 'star' (points and the best buy), 'points' or 'none'. Everyone chooses for their own screen. */
const HINTS = ['star', 'points', 'none'];
export const prefs = { hints: HINTS.find((h) => h === store.get('airtight-hints')) ?? 'star' };
export const here = () => table.seats.flatMap((s, i) => (s.kind === 'here' ? [i] : []));
export const rivalAt = (seat) => (table.seats[seat]?.kind === 'bot' ? RIVALS.find((r) => r.name === table.seats[seat].name) : undefined);
/** Without the gaps at the end, so that nothing pinned is an empty list. */
export const trim = (tags) => tags.slice(0, tags.findLastIndex((x) => x !== null) + 1);
