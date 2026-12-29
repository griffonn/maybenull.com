---
title: "A 6 KB network that prices space stations and plays them"
description: "The computer player in Airtight, my browser board game, is a network with 1,217 numbers. It learned from about 10,000 simulated games, most of them against itself. It learned to choose modules, and in a game with no printed prices it also has to set them."
date: 2026-12-24
draft: false
building: workshop
---

[Airtight](/airtight/) is a board game I made for this site: you buy second-hand modules, bolt
them onto a space station, and score for how well they get along. It needed
someone to play against. There is no server, so that someone has to
fit in the page. This is how it works, how good it is, whether it cheats, and what else it turned out to be good for.

*Updated 29 December. The game no longer has printed prices: the players set every price. I rewrote the rules and method below
for that and trained new networks. I haven't measured them for this post yet, so the figures further down are marked as coming
from the previous rules.*

## Context

Each round, everyone secretly pins the tags 1, 2, 3 and so on, one on every module for sale. Then you take turns: buy a
module and build it, paying the others what they pinned on it, or go scavenging for 5 coins. Your own tag costs you nothing.
A module that nobody buys stays for sale and gets a coin from the bank every round. Coins score nothing at the end.
A module can go anywhere one of its hatches meets one of yours, turned or flipped, so
the typical turn has 49 legal moves, and the worst I saw had 142.
Modules like or dislike what touches them, and pay a bonus once all their hatches are connected.
Most of a station's value is in what it will become, and that's hard to write down.
The first round goes clockwise from a random seat. After that, whoever has the fewest points builds first.

I wrote it down anyway. The first computer player is a page of
[rules of thumb](https://github.com/griffonn/maybenull.com/blob/main/src/airtight/bot.js):
points now, plus a guess for each unfinished hatch, with a coin counted as 0.45 points.
It's the teacher, the baseline and the backup in everything below.

An earlier version of the game had more rules and a network of 15,937 numbers. That network was about eight times bigger than
it had to be: with 16 hidden units it played just as well. So this one started small.

## How it decides

The network doesn't pick moves. It answers one question about a position: **how many more
points will this player make before the game ends?** The rest is bookkeeping:

1. List every legal move this turn.
2. For each one, work out the station you'd have afterwards. No luck is involved, so this is exact.
3. Score it as points already on show, plus the network's guess for the points to come,
   minus 0.15 for every coin that ends up in a rival's pocket.
4. Play the best one.

```js
const outcomes = moves.map((m) => preview(state, seat, m));
const guess = await network(outcomes.map(features));
const score = outcomes.map((o, i) => shown(o) + guess[i] - 0.15 * o.paid);
play(moves[argmax(score)]);
```

**Price tags** work the other way round. Nothing in the rules says what a coin is worth, so the computer asks the network:
how many more points would each player make with four more coins? It also asks how much each module would be worth to each
player. Stations and coins are public, so it's allowed to. Then it tries every order of its tags, up to 5,040 of them with
seven modules for sale, plays out who would buy what, and keeps the best.

## The network

| | |
|---|---|
| input | 74 numbers describing one player's position |
| hidden layer | 16 units, ReLU |
| output | 1 number: points still to come, divided by 20 |
| parameters | 1,217 |
| file | 5.9 KB of 32-bit floats, not quantized |
| runtime | [LiteRT.js](https://ai.google.dev/edge/litert/web) on Wasm, on the CPU, in a worker |

There is no picture of the board in the input. The 74 numbers are things a player would
count: rounds left, coins, where you are in the building order, how many modules of each type you have and how many are one hatch from
airtight, how much free space your open hatches look onto, how far along each contract you are.
That's the shortcut that keeps the network small, and also its ceiling: it can't
notice a pattern I didn't think to count.

## Training

**Targets.** Play a game to the end. For every position a player chose, the target is what
they finished with minus what they had on show then. It's plain regression on how things turned out.

**Generations.** Generation 0 watched 3,000 games between copies of the rules of thumb, with a quarter of
the moves played at random so it would also see bad stations. Generations 1 to 3 each came from
2,400 games in which the previous network played itself. A quarter of the time it picked any move that looked within 4
points of the best. Reinforcement learning people call this approximate policy iteration: guess
how good things are, act on the guess, learn from what happened, repeat.

**Cost.** 10,200 games with 2, 3 or 4 players, then 48 seconds of numpy per generation. About 20 minutes on four CPU cores, no GPU,
nearly all of it playing the games.

A GPU wouldn't change much. I timed games of the network against itself: the network takes 5% of the time, and the rest
is the rules, running in JavaScript. A graphics card can't run those unless I rewrite the game for it.

## Results

*Everything in this section was measured with the previous rules: two price tags, printed prices and leftover coins that scored.
It will be replaced.*

### Against the rules of thumb

Every deal is played twice with the seats swapped, on games none of the networks saw in training.

<div id="airtight-wins" style="width:100%;min-height:420px" role="img" aria-label="Share of two-player games won against the rules of thumb. The same search with no network wins 26 percent, generation 0 wins 89, generations 1 and 2 win 94 and generation 3 wins 95."></div>

*Share of two-player games won against the rules of thumb. Bars are 95% intervals. "No network" is the same search counting only the points on show.*

| player | games | wins | average score |
|---|---|---|---|
| no network, points now | 1,000 | 25.9% ± 2.7 | 62.2 to 69.3 |
| generation 0 | 1,000 | 89.4% ± 1.9 | 76.3 to 64.3 |
| generation 1 | 1,000 | 93.7% ± 1.5 | 78.9 to 63.8 |
| generation 2 | 1,000 | 93.8% ± 1.5 | 78.4 to 63.3 |
| **generation 3** | 2,000 | **94.6% ± 1.0** | 78.9 to 63.6 |

Most of the gain came before any self-play. Generation 0 only ever watched the rules of thumb, and still beat them nearly nine
times in ten: predicting how their games turn out, then choosing by that prediction, is already much better than following them.
Self-play added five points more against that opponent. Head to head it shows better: generation 3 beats
generation 0 in 65.6% of 1,000 games (± 2.9).

At a bigger table, one network against copies of the rules of thumb wins 90.6% of three-player games (± 1.8, where an equal player
would win 33%) and 83.9% (± 2.3) of four-player games (against 25%).

### Does it cheat?

It can't see anything you can't. The order of modules to come and the tags others have pinned are removed before the
computer gets the position. A test changes those hidden things and checks that it makes exactly the same move.

It also shouldn't win because of where it sits. So I had it play itself, with nobody exploring, and counted who won:

| players | games | wins, by who builds first in round one | fair |
|---|---|---|---|
| 2 | 4,000 | 52.2, 47.8% (± 1.5) | 50% |
| 3 | 4,000 | 34.4, 32.6, 33.0% (± 1.5) | 33.3% |
| 4 | 4,000 | 27.1, 23.2, 24.0, 25.8% (± 1.4) | 25% |

*The network against copies of itself. A shared win counts as a share. Intervals are 95%.*

This test earned its keep. The first version of the game had nine rounds for everybody, and the turn to go first moved round
the table. With four players the first builder of round one won 32.4% of 2,000 games. That wasn't the network, it was me:
nine rounds don't divide by four, so that player went first three times and the others twice. Eight rounds fixed it. Now the
order follows the score instead. What is left is small: with four players the first builder of round one does about two points
better than fair and the second about two points worse.

### Does it hold back?

If whoever is behind builds first, you could score less on purpose. The network is told where it would stand, and it does
care: on average it rates being behind everyone about 0.7 points better than being ahead of everyone. So it will give up a
little for the earlier turn, but not much.

To see if it should give up more, I played it against a copy that values the last place higher than the network does.

| extra value on being last, in points | wins with 2 players (fair 50%) | wins with 3 (fair 33.3%) |
|---|---|---|
| 1 | 49.3% ± 1.3 | 33.1% ± 1.2 |
| 2 | 45.9% ± 1.3 | 32.7% ± 1.7 |
| 4 | 35.2% ± 1.2 | 25.2% ± 1.6 |

A push of one point changes nothing, and a big one loses. Points you can score now are worth more than the turn you'd get for
skipping them. That tests a blunt habit, though. A person who picks the right moment might still find something.

### How good are its guesses?

On 600 fresh games (40,145 positions) the typical miss is 5.5 points, and the network explains 90% of the
variation in what's still to come. Much of that is easy: more rounds left, more points left. The fairer
comparison is with someone who only knows the round number.

<div id="airtight-error" style="width:100%;min-height:420px" role="img" aria-label="Typical error in points by rounds left. Always guessing the average for the round, the error falls from 8.4 points with seven rounds left to 3.8 in the last round. The network goes from 6.8 to 2.4."></div>

*Typical error (root mean square) of the guess of points still to come. Dashed: always guessing the average for that round. Solid: the network.*

## Who sets the prices

The first version of this post had a section here on how I used the network to price the random modules. That job is gone. A
price is now what the other players pin on a module. What is left for me is the points printed on it, which were fitted to the
old prices. I have since fitted them again, so that every module is worth about the same.

## What the playtesters said

My playtesters aren't people. They're AI agents that play through a text version of the game, think out loud move by move,
and write a report at the end. They're good at finding rules I never wrote down. I wouldn't take their word for what's fun.

The first batch played Folly Hill, the earlier game about houses, on 24 December. Eight of them finished two-player games.

> "Closing a door and being paid straight away feels great." (Gwen)

> "Closing door loops is a lovely puzzle. Scoring and weather let it down." (Hugo)

> "The ending felt like a lottery, because I couldn't see the threat coming." (Edda)

> "I had no inkling it was close, so there was no tension, only relief." (Dov)

I cut the visitors, the hidden goals behind that ending, and the weather with them. What was left became Airtight.

The second batch, from a smaller model, played [Airtight Classic](/airtight/#classic), the version with a fixed set of
modules, on 27 December. That was before the player behind went first.

> "Airtight bonuses are satisfying to set up." (Ben)

> "Cheap modules with airtight payouts were satisfying." (another Ben)

> "Tag costs were not obvious." (the same Ben)

> "Tags were close to pointless." (Ann)

> "The tag phase felt like a mostly blind coin transfer." (another Ann)

These are about the older rules. The complaint that tags were close to pointless is one reason they now do all the pricing.

## Where this breaks

**It's only as good as its counting.** The inputs are mine. If I missed something that matters, it can't find it.

**The baseline is mine too.** Winning against a bot I wrote says as much about the bot as about the network.
I haven't measured this version against people.

**Fair means fair to this network.** The points are balanced for the way it plays. If people find a strategy it never tries, a type could
turn out to be stronger than it looks.

**The held-out games picked the best training epoch**, so I don't quote their error here. The win rates and the 600 fresh games don't have that problem.

The code is in [the site's repo](https://github.com/griffonn/maybenull.com): `src/airtight/features.js` turns a position into the 74 numbers,
`scripts/airtight/train.sh` does the training and `scripts/airtight/calibrate.mjs` measures the modules. Or [go and lose to it](/airtight/).

<script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
<script src="/js/chart-theme.js"></script>
<script>
(function () {
  function wins(d) {
    var el = document.getElementById('airtight-wins'), t = mnChart.theme(), narrow = el.clientWidth < 560;
    var lay = mnChart.layout(t, {height: 420, title: 'Games won against the rules of thumb', narrow: narrow, bottom: 60});
    var names = d.wins.map(function (w) { return w.name.replace('generation ', narrow ? 'gen ' : 'generation ').replace(' (in the game)', ''); });
    lay.showlegend = false;
    lay.xaxis = mnChart.axis(t, {type: 'category'});
    lay.yaxis = mnChart.axis(t, {range: [0, 100], ticksuffix: '%', title: mnChart.axisTitle(t, 'games won (higher is better)')});
    mnChart.refLine(t, lay, 50, 'evenly matched');
    d.wins.forEach(function (w, i) {
      lay.annotations.push({x: names[i], y: w.win + w.pm, yanchor: 'bottom', text: w.win.toFixed(1) + '%', showarrow: false, font: {color: t.fg, size: 12}});
    });
    Plotly.react(el, [{x: names, y: d.wins.map(function (w) { return w.win; }), mode: 'markers', marker: {size: 10, color: t.series[0]},
      error_y: {type: 'data', array: d.wins.map(function (w) { return w.pm; }), color: t.series[0], thickness: 2, width: 6},
      text: d.wins.map(function (w) { return '± ' + w.pm + ', ' + w.games.toLocaleString('en') + ' games'; }),
      hovertemplate: '%{y:.1f}% %{text}<extra>%{x}</extra>'}], lay, mnChart.config);
  }
  function error(d) {
    var el = document.getElementById('airtight-error'), t = mnChart.theme(), narrow = el.clientWidth < 560;
    var lay = mnChart.layout(t, {height: 420, title: 'Typical error of the guess', narrow: narrow});
    var x = d.rounds.map(function (r) { return r.left; });
    lay.xaxis = mnChart.axis(t, {autorange: 'reversed', dtick: 1, title: mnChart.axisTitle(t, 'rounds left after this one')});
    lay.yaxis = mnChart.axis(t, {range: [0, 12], title: mnChart.axisTitle(t, 'error, points (lower is better)')});
    Plotly.react(el, [
      {x: x, y: d.rounds.map(function (r) { return r.sd; }), mode: 'lines+markers', name: "guessing the round's average", line: {color: t.ref, width: 2, dash: 'dash'}, marker: {size: 6},
        hovertemplate: '%{y:.1f} points<extra>average</extra>'},
      {x: x, y: d.rounds.map(function (r) { return r.rmse; }), mode: 'lines+markers', name: 'the network', line: {color: t.series[0], width: 2.5}, marker: {size: 7},
        hovertemplate: '%{y:.1f} points<extra>network</extra>'},
    ], lay, mnChart.config);
  }
  fetch('/lab/airtight-network/results.json').then(function (r) { return r.json(); }).then(function (d) {
    function draw() { wins(d); error(d); }
    var el = document.getElementById('airtight-wins'), was = el.clientWidth < 560;
    draw();
    mnChart.onThemeChange(draw);
    window.addEventListener('resize', function () { var now = el.clientWidth < 560; if (now !== was) { was = now; draw(); } });
  });
})();
</script>
