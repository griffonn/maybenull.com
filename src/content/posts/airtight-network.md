---
title: "A 5 KB network that prices space stations and plays them"
description: "The computer player in Airtight, my browser board game, is a network with 1,169 numbers. It learned from about 10,000 games against itself. It wins @g3@% of two-player games against the hand-written bot that taught it, comes out even against itself from every seat, and helped me set the price of every randomly designed module in the game."
date: 2026-12-24
draft: true
building: workshop
---

[Airtight](/airtight/) is a board game I made for this site: you buy second-hand modules, bolt
them onto a space station, and score for how well they get along. It needed
someone to play against. There is no server, so that someone has to
fit in the page. This is how it works, how good it is, whether it cheats, and what else it turned out to be good for.

## Context

Each turn you buy one of the modules on the market and build it, or go scavenging for 5 coins.
A module can go anywhere one of its hatches meets one of yours, turned or flipped, so
the typical turn has 49 legal moves, and the worst I saw had 142.
Modules like or dislike what touches them, and pay a bonus once all their hatches are connected.
Most of a station's value is in what it will become, and that's hard to write down.

I wrote it down anyway. The first computer player is a page of
[rules of thumb](https://github.com/griffonn/maybenull.com/blob/main/src/airtight/bot.js):
points now, plus a guess for each unfinished hatch, minus 0.45 points per coin spent.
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

**Price tags** work the other way round. Before building, everyone secretly pins two price tags on modules, and whoever
buys a tagged one pays the owner of the tag. So the computer asks the same question for every player at the table: how much would
each module be worth to them? Stations and coins are public, so it's allowed to. Then it tries every
way to pin its two tags, plays out who would buy what, and keeps the best. The old version did this with a
hand-written rule, and wasted about 5 coins a game on its own tags.

## The network

| | |
|---|---|
| input | 71 numbers describing one player's position |
| hidden layer | 16 units, ReLU |
| output | 1 number: points still to come, divided by 20 |
| parameters | 1,169 |
| file | @size@ KB of 32-bit floats, not quantized |
| runtime | [LiteRT.js](https://ai.google.dev/edge/litert/web) on Wasm, on the CPU, in a worker |

There is no picture of the board in the input. The 71 numbers are things a player would
count: rounds left, coins, how many modules of each type you have and how many are one hatch from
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

## Results

### Against the rules of thumb

Every deal is played twice with the seats swapped, on games none of the networks saw in training.

<div id="airtight-wins" style="width:100%;min-height:420px" role="img" aria-label="Share of two-player games won against the rules of thumb. @aria@"></div>

*Share of two-player games won against the rules of thumb. Bars are 95% intervals. "No network" is the same search counting only the points on show.*

@table@

@table_words@

### Does it cheat?

It can't see anything you can't. The order of modules to come and the tags others have pinned are removed before the
computer gets the position. A test changes those hidden things and checks that it makes exactly the same move.

It also shouldn't win because of where it sits. So I had it play itself, with nobody exploring, and counted who won:

@mirror@

*The network against copies of itself. A shared win counts as a share. Intervals are 95%.*

@mirror_words@

### How good are its guesses?

On 600 fresh games (@npos@ positions) the typical miss is @rmse@ points, and the network explains @r2@% of the
variation in what's still to come. Much of that is easy: more rounds left, more points left. The fairer
comparison is with someone who only knows the round number.

<div id="airtight-error" style="width:100%;min-height:420px" role="img" aria-label="@aria2@"></div>

*Typical error (root mean square) of the guess of points still to come. Dashed: always guessing the average for that round. Solid: the network.*

## Setting prices with it

Every module in the game is designed at random when it comes up for sale: type, shape, hatches, what it likes. If prices are off, the game
is a lottery: whoever is offered the bargain wins. So I needed to know what each property is worth, and I had something that
answers exactly that question.

I let the network play itself, and along the way offered it random modules for free. For each one I asked how much better the best spot would make the station,
then fitted a straight line through all of them. Out came a price list: a coin is worth about half a point, one point of liking a
neighbour type is worth about 0.6, one point of disliking costs only 0.25, because you can build elsewhere. The printed points make up the difference, so that every module is worth the same after paying for it.

Prices change how the network plays and the network sets the prices, so I went round twice, then trained the final network on the result and
measured again:

@price@

*How much better or worse than average a module is, after its price, in points. 0 is fair.*

@price_words@

## Where this breaks

**It's only as good as its counting.** The inputs are mine. If I missed something that matters, it can't find it.

**The baseline is mine too.** Winning against a bot I wrote says as much about the bot as about the network.
I haven't measured this version against people.

**Fair means fair to this network.** The prices are balanced for the way it plays. If people find a strategy it never tries, a type could
turn out to be a bargain after all.

**The held-out games picked the best training epoch**, so I don't quote their error here. The win rates and the 600 fresh games don't have that problem.

The code is in [the site's repo](https://github.com/griffonn/maybenull.com): `src/airtight/features.js` turns a position into the 71 numbers,
`scripts/airtight/train.sh` does the training and `scripts/airtight/calibrate.mjs` the prices. Or [go and lose to it](/airtight/).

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
