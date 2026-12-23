// The /play/ page: the clock, the score and the match report.
import { Booth } from './booth.js';
import { Referee } from './referee.js';

const $ = (id) => document.getElementById(id);
const NAMES = { G: 'Gareth', B: 'Brian', I: 'Interviewer', C: 'Your cursor' };
const EFFECTS = { goal: 'roar', hover: 'gasp', miss: 'groan', pagegoal: 'groan', offside: 'groan', leave: 'gasp', back: 'roar', half: 'whistle' };

const booth = new Booth((who, text) => {
  $('who').textContent = NAMES[who];
  $('said').textContent = text;
});
let match = null;
let report = '';

function setStatus(text, kind = '') {
  $('status').textContent = text;
  $('status').dataset.kind = kind;
}

function board() {
  $('home').textContent = match.score.visitor;
  $('away').textContent = match.score.page;
  const m = Math.floor(match.referee?.minute ?? 0);
  $('clock').textContent = m >= 90 ? `90+${Math.min(m - 90, 5)}'` : `${m}'`;
}

function props(on) {
  for (const p of document.querySelectorAll('.pitch button, .pitch input')) p.disabled = !on;
}

function call(event) {
  if (!match?.on) return;
  if (event === 'goal') {
    match.score.visitor++;
    match.fever = 1;
  }
  if (event === 'pagegoal') match.score.page++;
  if (event === 'hover') match.fever = Math.max(match.fever, 0.6);
  const said = booth.say(event);
  // Goals always get their roar. Smaller things only when they get a mention.
  if (said || event === 'goal') if (EFFECTS[event]) booth.effect(EFFECTS[event], event === 'goal' ? 0.7 : 0.4);
  board();
}

function tick() {
  const { referee } = match;
  booth.tick();
  if (!match.on) return;
  referee.tick();
  if (!match?.on) return;
  match.fever *= 0.985;
  booth.excite(Math.min(1, Math.max(match.fever, referee.speed / 2.5) * (referee.idle ? 0.15 : 1)));
  board();
  const m = referee.minute;
  if (document.hidden) return;
  if (m >= 45 && !match.half) (match.half = true), call('half');
  if (m >= 80 && !match.late) (match.late = true), call('late');
  if (m >= 90 && !match.added) (match.added = true), booth.insist('added');
  if (m >= 95 && booth.playing?.event !== 'added') return void fullTime();
  if (m >= 87 || match.added) return;
  if (referee.idle === 1 && booth.quiet > 2.5 && !match.coughed) (match.coughed = true), booth.effect('cough', 0.35);
  if (booth.quiet > (referee.idle ? 4 : 1.6)) {
    if (!match.score.visitor && m > 25 && booth.say('button')) return;
    if (referee.idle && (booth.say('idle2') || booth.say('idle1'))) return;
    booth.say('filler');
  }
}

async function kickOff() {
  const mine = (match = { on: false, score: { visitor: 0, page: 0 }, fever: 0.8 });
  $('start').textContent = 'Abandon the match';
  $('start').classList.remove('primary');
  $('report').hidden = true;
  $('bar').value = 0;
  $('bar').hidden = false;
  setStatus('Waking up the commentators', 'busy');
  try {
    await booth.open((x) => ($('bar').value = x));
  } catch (e) {
    if (match === mine) {
      abandon();
      setStatus(`Error: couldn't load the commentary (${e.message}). Check your connection and kick off again.`, 'error');
    }
    return;
  } finally {
    $('bar').hidden = true;
  }
  if (match !== mine) return;
  setStatus('');
  props(true);
  booth.last = {};
  booth.crowdIn();
  booth.effect('whistle', 0.4);
  mine.referee = new Referee(call, $('button'));
  mine.on = true;
  mine.timer = setInterval(tick, 80);
  board();
  call('kickoff');
}

function abandon() {
  if (!match) return;
  match.on = false;
  match.referee?.whistle();
  clearInterval(match.timer);
  match = null;
  booth.hush();
  booth.crowdOut();
  props(false);
  setStatus('');
  $('who').textContent = '';
  $('said').textContent = '';
  $('start').textContent = 'Kick off';
  $('start').classList.add('primary');
}

async function fullTime() {
  const mine = match;
  mine.on = false;
  const stats = mine.referee.whistle();
  props(false);
  const { visitor, page } = mine.score;
  booth.hush();
  booth.effect('fulltime', 0.45);
  booth.excite(visitor > page ? 1 : 0.4);
  write(stats, mine);
  $('clock').textContent = 'FT';
  await new Promise((r) => setTimeout(r, 1800));
  if (match !== mine) return;
  await booth.insist(visitor > page ? 'win' : visitor < page ? 'lose' : 'draw');
  if (match !== mine) return;
  booth.excite(0.1);
  const metres = toMetres(stats.px);
  await booth.insist(visitor ? 'proud' : metres > 8 ? 'tired' : 'bored');
  if (match !== mine) return;
  abandon();
  setStatus('Full time. The match report is below.');
}

// ---------- the match report ----------

const toMetres = (px) => (px / 96) * 0.0254; // a CSS inch is 96 px, whatever the screen says

function write(stats, { score, referee }) {
  const m = toMetres(stats.px);
  const rows = [
    ['distance, scrolling included', `${m.toFixed(1)} m`],
    ['top speed', `${(toMetres(stats.top) * 3.6).toFixed(1)} km/h`],
    ['longest stand-still', `${(stats.still / 1000).toFixed(1)} s`],
    ['clicks on nothing', stats.wild],
    ['button nearly pressed', `${stats.nearly}×`],
    ['spent in other tabs', `${Math.round(stats.away / 1000)} s`],
  ];
  $('stats').replaceChildren(
    ...rows.map(([k, v]) => {
      const tr = document.createElement('tr');
      const th = Object.assign(document.createElement('th'), { textContent: k, scope: 'row' });
      tr.append(th, Object.assign(document.createElement('td'), { textContent: v }));
      return tr;
    }),
  );
  $('final').textContent = `visitor ${score.visitor}, page ${score.page}`;
  const runs = referee.path
    .filter((s) => s.length > 1)
    .map((s) => 'M' + s.map(([x, y]) => `${(x * 640).toFixed(0)} ${(y * 400).toFixed(0)}`).join('L'));
  const crosses = referee.taps.map(([x, y]) => `M${(x * 640 - 6).toFixed(0)} ${(y * 400 - 6).toFixed(0)}l12 12m0 -12l-12 12`);
  $('trail').setAttribute('d', [...runs, ...crosses].join(''));
  report = `play/by-play: visitor ${score.visitor}, page ${score.page}. My cursor ran ${m.toFixed(1)} m and nearly pressed the button ${stats.nearly}×. https://maybenull.com/play/`;
  $('copy').textContent = 'Copy the result';
  $('report').hidden = false;
}

// ---------- controls ----------

$('start').addEventListener('click', () => {
  if (match) {
    abandon();
    setStatus('Match abandoned. Brian is furious.');
  } else kickOff();
});
$('button').addEventListener('click', () => match?.referee?.press());
$('box').addEventListener('change', (e) => call(e.target.checked ? 'boxon' : 'boxoff'));
$('slider').addEventListener('input', () => call('slider'));
$('text').addEventListener('input', () => call('type'));
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(report);
    $('copy').textContent = 'Copied';
  } catch {
    setStatus('Error: the browser refused to copy. The score is in the report.', 'error');
  }
});
props(false);
$('start').disabled = false;
