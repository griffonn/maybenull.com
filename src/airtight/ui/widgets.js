// Bits that several parts of the table draw or ask about.

import * as E from '../engine.js';
import { TUBE_COST } from '../modules.js';
import { play } from '../sound.js';
import { esc } from './dom.js';
import { cur, here, table, ui } from './state.js';

/** table.js puts the drawing of the whole table here. */
export const redraw = { all() {} };
export function complain(text) { ui.info = { text, kind: 'error' }; play('no'); redraw.all(); }
export const chip = (seat, part = '.badge') => document.querySelector(`.player[data-seat="${seat}"] ${part}`);
export const mustI = () => ui.curtain === null && !ui.busy && cur.viewer !== null && E.mustAct(cur.game, cur.viewer);
/** Host: a seat the game is waiting for, whose player has gone quiet. undefined if there is none. */
export const absent = () => (table.line && table.host ? cur.away.find((i) => E.mustAct(cur.game, i)) : undefined);
export const canTube = () => {
  const p = cur.game.players[cur.viewer];
  return p.free > 0 || (!cur.game.did.tube && p.coins >= TUBE_COST);
};
/** Whose something is: a colour and a letter, the same everywhere on the table. */
export const seatStyle = (i) => `--seat: var(--seat-${i + 1})`;
const letter = (i) => esc(cur.game.players[i].name.trim().split(/\s+/).at(-1)[0]?.toUpperCase() ?? '?');
export const badge = (i) => `<span class="badge" style="${seatStyle(i)}" aria-hidden="true">${letter(i)}</span>`;
/** A price tag of one player. Without a player it is just the number. */
export const pinHtml = (n, i, said = '') => `<span class="pin" data-by="${i}" data-n="${n}" style="${seatStyle(i)}"${said ? ` title="${said}"` : ''}><b>${n}</b><i>${letter(i)}</i></span>`;
export const isMe = (i) => i === cur.viewer && here().length < 2;
