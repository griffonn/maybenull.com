---
title: "A 65 KB network that builds better houses than my rules do"
description: The computer player in Folly Hill, my browser board game, is a three-layer network with 15,937 numbers. It learned from about 10,000 games against itself in about 20 minutes on four CPU cores. It wins 90% of two-player games against the hand-written bot that taught it, and won all ten against Claude Haiku. It still wastes money on price tags, because I never let it learn those.
date: 2026-12-24
draft: true
building: workshop
---

[Folly Hill](/folly/) is a board game I made for this site: you buy rooms, bolt
them onto an unreasonable house, and score for how well they get along. It needed
someone to play against. There is no server, so that someone has to
fit in the page. This is how it works, how good it is, and what it's still bad at.

## Context

Each turn you buy one of the plans on the market and build it, or rest for 4 coins.
Then you may add a passage. A room can go anywhere its door meets one of yours, turned or flipped, so
the typical turn has 48 legal ways to build or rest, and the worst I saw had 147.
Rooms like or hate their neighbours, score when their doors are all connected, and
interact with secret goals, races and fashions. Most of a house's value is in what it
will become, and that's hard to write down.

I wrote it down anyway. The first computer player is
[140 lines of rules of thumb](https://github.com/griffonn/maybenull.com/blob/main/src/folly/bot.js):
points now, plus a guess for each unfinished door, minus 0.45 points per coin spent.
It plays a decent game. It's also the teacher, the baseline and the backup in
everything below.

## The question

Can a network small enough to download without noticing, trained on a CPU in the
time it takes to have lunch, beat the rules I wrote by hand?

## How it decides

The network doesn't pick moves. It answers one question about a position: **how many more
points will this player make before the game ends?** The rest is bookkeeping:

1. List every legal move this turn.
2. For each one, work out the house you'd have afterwards. No luck is
   involved up to that point, except in which visitors turn up, so this is exact.
3. Score it as points already on show, plus the network's guess for the points to come,
   minus 0.15 for every coin that ends up in a rival's pocket.
4. Play the best one.

```js
const outcomes = moves.map((m) => preview(state, seat, m));
const guess = await network(outcomes.map(features));
const score = outcomes.map((o, i) => shown(o) + guess[i] - 0.15 * o.paid);
play(moves[argmax(score)]);
```

It looks one move ahead, and only at its own house. It doesn't simulate what the others
will do next. Splitting the score this way means the network never has to learn to add
up points, which the rules engine does perfectly. It only learns the part nobody can compute.

## The network

| | |
|---|---|
| input | 116 numbers describing one player's position |
| hidden layers | 96 and 48 units, ReLU |
| output | 1 number: points still to come, divided by 20 |
| parameters | 15,937 |
| file | 65 KB of 32-bit floats, not quantized |
| runtime | [LiteRT.js](https://ai.google.dev/edge/litert/web) on Wasm, on the CPU, in a worker |

There is no picture of the board in the input. The 116 numbers are things a player would
count: rounds left, coins, how many rooms of each mood you have and how many are one door from
settling, how much free space your open doors look onto, how far along each race you are, and
what each of your secret visitors is worth so far. It sees only what a person in its seat would see.
That's the shortcut that keeps the network small, and also its ceiling: it can't
notice a pattern I didn't think to count.

## Training

**Targets.** Play a game to the end. For every position a player chose, the target is what
they finished with minus what they had on show then. It's plain regression on how
things turned out, with no bootstrapping from the network's own later guesses.

**Generations.** Generation 0 watched 3,000 games between copies of the rules of thumb, with a quarter of
the moves played at random so it would also see bad houses. Generations 1 to 3 each came from
2,400 games in which the previous network played itself. A quarter of the time it picked any move that looked within 4
points of the best. Each starts from the previous weights and trains on the last two generations of
network games. Reinforcement learning people call this approximate policy iteration: guess
how good things are, act on the guess, learn from what happened, repeat.

**Data.** 10,200 games and 747,335 positions, with 2, 3 or 4 players, all optional modules on or off at
random, and one game in five the short version. 5% of the games are held out whole, because
two positions from the same game are nearly the same position.

**Optimizer.** Adam on mean squared error, batches of 512, learning rate from 0.0015 down to
0.00002, for 72 seconds of numpy per generation. The version that did best on the held-out games is kept.

**Hardware.** Four cores of a cloud machine, no GPU. The whole run took 21 minutes, most of it playing the games.

## Results

### Against the rules of thumb

Every deal is played twice with the seats swapped, on games none of the networks saw in training.

<div id="folly-wins" style="width:100%;min-height:420px" role="img" aria-label="Share of two-player games won against the rules of thumb. The same search with no network wins 33 percent, generation 0 wins 80, generation 1 wins 86, generation 2 wins 86 and generation 3 wins 90."></div>

*Share of two-player games won against the rules of thumb. Bars are 95% intervals. "No network" is the same search counting only the points on show.*

| player | games | wins | average score |
|---|---|---|---|
| no network, points now | 1,000 | 32.9% ± 2.9 | 62.5 to 67.3 |
| generation 0 | 1,000 | 80.0% ± 2.5 | 73.8 to 63.8 |
| generation 1 | 1,000 | 86.0% ± 2.2 | 75.9 to 63.6 |
| generation 2 | 1,000 | 85.5% ± 2.2 | 75.6 to 64.1 |
| **generation 3** | 2,000 | **89.8% ± 1.3** | 79.0 to 64.2 |

Most of the gain came before any self-play. Generation 0 only ever watched the rules of thumb,
and still beat them four times in five: predicting how their games turn out, then
choosing by that prediction, is already better than following them. Three rounds of self-play added
another ten points. Head to head the gap between generations is smaller: generation 3 beats generation 0 in 63.1% of
1,000 games, generation 1 in 54.5% and generation 2 in 56.9% (each ± 3).

At a bigger table, one network against copies of the rules of thumb wins 76.0% of
three-player games (± 2.6, where an equal player would win 33%) and 70.6% of four-player games
(± 2.8, against 25%).

### Against Claude Haiku

I also sat ten Claude Haiku agents down to one two-player game each. They had the written rules, a text view of the
table and a tool that ranks legal spots by points. The network won all ten, 89 points to 69 on
average. The closest finished 72 to 65, the widest 90 to 47. Ten games is enough to say the network is the
better player here, not by how much. I haven't measured it against people.

### How good are its guesses?

On 600 fresh games (44,871 positions) the typical miss is 6.1 points, and the network explains 88% of the
variation in what's still to come. Much of that is easy: more rounds left, more points left. The fairer
comparison is with someone who only knows the round number.

<div id="folly-error" style="width:100%;min-height:420px" role="img" aria-label="Typical error in points by rounds left. Knowing only the round, the error falls from 9.5 points with nine rounds left to 6.7 in the last round. The network's error falls from 7.9 to 2.5."></div>

*Typical error (root mean square) of the guess of points still to come. Dashed: always guessing the average for that round. Solid: the network.*

| rounds left after this one | guessing the round's average | network |
|---|---|---|
| 8 | 9.4 | 7.8 |
| 6 | 9.6 | 7.2 |
| 4 | 8.8 | 6.4 |
| 2 | 7.8 | 5.1 |
| 0 | 6.7 | 2.5 |

Early on it barely beats the average, which seems right: with nine rounds of tags, cards and
visitors to come, nobody knows. By the last round it's off by 2.5 points.

To see what it looks at, I shuffled one group of inputs at a time between positions and measured how much worse the guesses got.
After the round number, what matters most is the count of rooms by mood and how close they are to settling, then
the secret visitors, then coins. The plans currently for sale hardly matter.

### Did it need to be this big?

No. I trained four sizes from scratch on the same games, the ones generations 1 and 2 played:

| hidden layers | parameters | held-out error (points²) | wins against the rules |
|---|---|---|---|
| none (a weighted sum) | 117 | 38.4 | 84.0% ± 2.3 |
| 16 | 1,889 | **35.8** | **89.1% ± 1.9** |
| 96, 48 | 15,937 | 37.0 | 86.4% ± 2.1 |
| 256, 128 | 62,977 | 38.0 | 85.7% ± 2.2 |

A plain weighted sum of the 116 inputs, 117 numbers in all, already wins 84% of the time. Sixteen hidden
units do as well as anything here, and larger networks start to memorize the games. So
the inputs do most of the work, and the shipped network is about eight times bigger than it has to be. It
does have one advantage over the table: it was trained in stages, each starting from the last. I kept it because 65 KB
is not the problem. The runtime is.

### In the browser

| | |
|---|---|
| download, first game against the computer | about 3 MB, nearly all of it the LiteRT runtime |
| the network's share | 65 KB (55 KB gzipped) |
| start-up | 0.2 s |
| judging 300 positions | 13 ms |
| largest difference from the trainer | 0.00004 points |

Measured in headless Chromium on a cloud machine, not on a phone. The computer waits a moment before
each move anyway, so you can see what it did. If the runtime won't load, the rules of thumb take over.

## Where this breaks

**It doesn't choose its price tags.** Before building, everyone secretly pins three price tags on plans. Tags that rivals
pay go to you, and your own go to the bank. That step is still a hand-written rule, and it shows. In
60 two-player games, 39% of the plans the network built carried its own tag, which cost it 5.4 coins a game. Two of the ten
Haiku players noticed. Choosing tags means guessing what the others want, and this network only looks at
its own house.

**It's only as good as its counting.** The inputs are mine. If I missed something that matters, it can't find it.

**The baseline is mine too.** Winning 90% against a bot I wrote says as much about the bot as about the network.

**The held-out games did two jobs.** They picked the best training epoch and gave the error in the size table,
so those errors are slightly flattering. The win rates and the 600 fresh games don't have that problem.
Each arm was also trained once, so small gaps between sizes could be luck.

**The rules can't move.** If I change what a room is worth, the network goes on playing the old
game until it's retrained. That takes 20 minutes, which is the best argument for keeping it small.

## What I'd do next

Teach it the tags, by scoring each way of pinning them the same way it scores houses. Then try the 16-unit network with
the same staged training. The code is in
[the site's repo](https://github.com/griffonn/maybenull.com): `src/folly/features.js` turns a position into the 116 numbers,
and `scripts/folly/train.sh` does everything else. Or [go and lose to it](/folly/).

<script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
<script src="/js/chart-theme.js"></script>
<script>
(function () {
  function wins(d) {
    var el = document.getElementById('folly-wins'), t = mnChart.theme(), narrow = el.clientWidth < 560;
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
    var el = document.getElementById('folly-error'), t = mnChart.theme(), narrow = el.clientWidth < 560;
    var lay = mnChart.layout(t, {height: 420, title: 'Typical error of the guess', narrow: narrow});
    var x = d.rounds.map(function (r) { return r.left; });
    lay.xaxis = mnChart.axis(t, {autorange: 'reversed', dtick: 1, title: mnChart.axisTitle(t, 'rounds left after this one')});
    lay.yaxis = mnChart.axis(t, {range: [0, 11], title: mnChart.axisTitle(t, 'error, points (lower is better)')});
    Plotly.react(el, [
      {x: x, y: d.rounds.map(function (r) { return r.sd; }), mode: 'lines+markers', name: "guessing the round's average", line: {color: t.ref, width: 2, dash: 'dash'}, marker: {size: 6},
        hovertemplate: '%{y:.1f} points<extra>average</extra>'},
      {x: x, y: d.rounds.map(function (r) { return r.rmse; }), mode: 'lines+markers', name: 'the network', line: {color: t.series[0], width: 2.5}, marker: {size: 7},
        hovertemplate: '%{y:.1f} points<extra>network</extra>'},
    ], lay, mnChart.config);
  }
  fetch('/lab/folly-hill-network/results.json').then(function (r) { return r.json(); }).then(function (d) {
    function draw() { wins(d); error(d); }
    var el = document.getElementById('folly-wins'), was = el.clientWidth < 560;
    draw();
    mnChart.onThemeChange(draw);
    window.addEventListener('resize', function () { var now = el.clientWidth < 560; if (now !== was) { was = now; draw(); } });
  });
})();
</script>
