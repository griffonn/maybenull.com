// The /airtight/ page. The rules are in engine.js and the lobby and the table are in ui/. This puts them together.

import { mind } from './mind.js';
import { play } from './sound.js';
import { $ } from './ui/dom.js';
import { heard } from './ui/effects.js';
import { joinStatus, myName, openTable, ratingMoved, renderLobby, renderNet, setup } from './ui/lobby.js';
import { renderRating } from './ui/rating-view.js';
import { rating } from './ui/record.js';
import { goodbye, hooks } from './ui/session.js';
import { render, show } from './ui/table.js';
import { complain, redraw } from './ui/widgets.js';

redraw.all = render;
rating.onChange = renderRating;
Object.assign(hooks, {
  show, render, complain, heard, myName, joinStatus,
  lobby: renderLobby,
  net: renderNet,
  invited: openTable,
  rated: ratingMoved,
  joined: () => play('yours'),
  /** A guest, back in the lobby. */
  waiting: () => { $('table').hidden = true; $('setup').hidden = false; },
});

mind.onChange = () => {
  const el = $('mind');
  el.hidden = mind.state === 'off';
  el.textContent = { loading: 'The computer is loading its neural network and will play once it has it.', ready: 'The computer plays with its neural network.', failed: "The neural network can't run here, so the computer plays by rules of thumb." }[mind.state] ?? '';
};

addEventListener('beforeunload', goodbye);
setup();
