---
title: "A 6 KB network that prices space stations and plays them"
description: "The computer player in Airtight, my browser board game, is a network with 1,217 numbers. It learned from about 10,000 simulated games, most of them against itself. It learned to choose modules, and in a game with no printed prices it also has to set them."
date: 2026-12-24
draft: false
building: workshop
---

Airtight is a board game I made for this site: you buy second-hand modules, bolt
them onto a space station, and score for how well they get along. It needed
someone to play against. There is no server, so that someone has to
fit in the page. This is how it works, how good it is, whether it cheats, and what else it turned out to be good for.

*Updated 30 December. The game no longer has printed prices: the players set every price. I rewrote this post for that, trained
new networks and measured everything again.*

*Updated 2 January. This post is about the first version of Airtight, which is no longer on this site. A new version, with different
rules and computer players, is at [airtight.maybenull.com](https://airtight.maybenull.com/).*

## Context

Each round, everyone secretly pins the tags 1, 2, 3 and so on, one on every module for sale. Then you take turns: buy a
module and build it, paying the others what they pinned on it, or go scavenging for 5 coins. Your own tag costs you nothing.
A module that nobody buys stays for sale and gets a coin from the bank every round. Coins score nothing at the end.
A module can go anywhere one of its hatches meets one of yours, turned or flipped, so
the typical turn has 97 legal moves, and the worst I saw had 443.
Modules like or dislike what touches them, and pay a bonus once all their hatches are connected.
Most of a station's value is in what it will become, and that's hard to write down.
The first round goes clockwise from a random seat. After that, whoever has the fewest points builds first.

I wrote it down anyway. The first computer player is a page of
[rules of thumb](https://github.com/griffonn/maybenull.com/blob/8798058d1002d3a308ad259a63d11f45091b613c/src/airtight/bot.js):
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
| input | 74 numbers describing one player's position (84 in Classic, which has its own network) |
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

**Cost.** 10,200 games with 2, 3 or 4 players, and a short fit in numpy after each generation. About an hour on four CPU cores, no GPU,
nearly all of it playing the games.

A GPU wouldn't change much. I timed games of the network against itself: the network takes 5% of the time, and the rest
is the rules, running in JavaScript. A graphics card can't run those unless I rewrite the game for it.

## Results

### Against the rules of thumb

Every deal is played twice with the seats swapped, on games none of the networks saw in training.

<div id="airtight-wins" style="width:100%;min-height:420px" role="img" aria-label="Share of two-player games won against the rules of thumb. The same search with no network wins 22 percent, generation 0 wins 94, and generations 1, 2 and 3 win 98."></div>

*Share of two-player games won against the rules of thumb. Bars are 95% intervals. "No network" is the same search counting only the points on show.*

| player | games | wins | average score |
|---|---|---|---|
| no network, points now | 1,000 | 22.3% ± 2.6 | 80.0 to 89.7 |
| generation 0 | 1,000 | 93.8% ± 1.5 | 99.1 to 79.9 |
| generation 1 | 1,000 | 98.3% ± 0.8 | 102.9 to 79.7 |
| generation 2 | 1,000 | 98.4% ± 0.8 | 102.8 to 79.2 |
| **generation 3** | 2,000 | **98.0% ± 0.6** | 103.4 to 79.2 |

Most of the gain came before any self-play. Generation 0 only ever watched the rules of thumb, and still beat them more than nine
times in ten: predicting how their games turn out, then choosing by that prediction, is already much better than following them.
Self-play added about four points more against that opponent. Head to head it shows better: generation 3 beats
generation 0 in 60.2% of 1,000 games (± 3.0).

At a bigger table, one network against copies of the rules of thumb wins 69.5% of three-player games (± 2.9, where an equal player
would win 33%) and 78.9% (± 2.5) of four-player games (against 25%).

### The computer players

All five share one network. The easier ones only notice a share of their options each turn. I had each play each of the others
400 times and turned the results into ratings, with the rules of thumb fixed at 1000. The game shows these, rounded.

| computer player | options it sees | rating, Airtight | rating, Classic |
|---|---|---|---|
| Mr. Pemble | 3.4% | 539 (489 to 578) | 672 (634 to 703) |
| Captain Umber | 7.8% | 925 (897 to 953) | 1067 (1050 to 1089) |
| Dame Ivy Sprocket | 14% | 1124 (1096 to 1149) | 1296 (1270 to 1327) |
| Contessa Grout | 29% | 1371 (1341 to 1397) | 1457 (1430 to 1491) |
| Professor Nought | all | 1566 (1529 to 1601) | 1591 (1559 to 1628) |

*95% intervals in brackets.*

### Does it cheat?

It can't see anything you can't. The order of modules to come and the tags others have pinned are removed before the
computer gets the position. A test changes those hidden things and checks that it makes exactly the same move.

It also shouldn't win because of where it sits. So I had it play itself, with nobody exploring, and counted who won:

| players | games | wins, by who builds first in round one | fair |
|---|---|---|---|
| 2 | 4,000 | **59.2**, 40.8% (± 1.5) | 50% |
| 3 | 4,000 | 35.3, 33.5, 31.1% (± 1.5) | 33.3% |
| 4 | 4,000 | **41.5**, 22.9, 18.6, 16.9% (± 1.5) | 25% |

*The network against copies of itself. A shared win counts as a share. Intervals are 95%.*

Classic is the same: over 2,000 games each, the first builder of round one wins 62.3% of two-player games and 40.5% of four-player ones.

**This is a flaw in the current rules.** Whoever builds first in round one has a large advantage with two players and a very large
one with four. The seat is drawn at random, so nobody is favoured over many games, but one game is not fair. It was close to
fair before the players set the prices. I haven't fixed it yet. Where you sit at the table makes no difference (all within the
intervals).

### Does it hold back?

If whoever is behind builds first, you could score less on purpose. The network is told where it would stand, and it does
care: on average it rates being behind everyone about 0.65 points better than being ahead of everyone. To see if it should care
more, I played it against a copy that values the last place higher than the network does.

| extra value on being last, in points | wins with 2 players (fair 50%) | wins with 3 (fair 33.3%) |
|---|---|---|
| 1 | **53.4% ± 2.0** | 33.8% ± 2.2 |
| 2 | **54.8% ± 2.0** | 32.3% ± 2.2 |
| 4 | 48.2% ± 2.0 | 24.7% ± 2.0 |

With two players the network underrates the earlier turn: giving up a point or two to get it wins more often than not. With three
it gains nothing, and a big push loses. The network learned from its own games, where it rarely tried this.

### How good are its guesses?

On 600 fresh games (45,240 positions) the typical miss is 6.4 points, and the network explains 94% of the
variation in what's still to come. Much of that is easy: more rounds left, more points left. The fairer
comparison is with someone who only knows the round number.

<div id="airtight-error" style="width:100%;min-height:420px" role="img" aria-label="Typical error in points by rounds left. Always guessing the average for the round, the error falls from 12.1 points with seven rounds left to 5.1 in the last round. The network goes from 8.0 to 2.8."></div>

*Typical error (root mean square) of the guess of points still to come. Dashed: always guessing the average for that round. Solid: the network.*

## Who sets the prices

The first version of this post had a section here on how I used the network to price the random modules. That job is gone. A
price is now what the other players pin on a module. What is left for me is the points printed on it, which were fitted to the
old prices. I have since fitted them again, so that every module is worth about the same.
In Classic a few reactors are still worth more than average even with 1 point printed, and the Flagships are out of the game while
I work out what to do with them.

## What the playtesters said

My playtesters aren't people. They're AI agents that play through a text version of the game, think out loud move by move,
and write a report at the end. They're good at finding rules I never wrote down. I wouldn't take their word for what's fun.

The first batch played Folly Hill, the earlier game about houses, on 24 December. Eight of them finished two-player games.

> "Closing a door and being paid straight away feels great." (Gwen)

> "Closing door loops is a lovely puzzle. Scoring and weather let it down." (Hugo)

> "The ending felt like a lottery, because I couldn't see the threat coming." (Edda)

> "I had no inkling it was close, so there was no tension, only relief." (Dov)

I cut the visitors, the hidden goals behind that ending, and the weather with them. What was left became Airtight.

The second batch, from a smaller model, played Airtight Classic, the version with a fixed set of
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

**Turn order.** See above: the first builder of round one has too much of an edge.

**The held-out games picked the best training epoch**, so I don't quote their error here. The win rates and the 600 fresh games don't have that problem.

The code is in [an older version of the site's repo](https://github.com/griffonn/maybenull.com/tree/8798058d1002d3a308ad259a63d11f45091b613c): `src/airtight/features.js` turns a position into the 74 numbers,
`scripts/airtight/train.sh` does the training and `scripts/airtight/calibrate.mjs` measures the modules.

## Appendix: how to win at it

I had the final network play 1,000 two-player games of Airtight against itself and compared the winners with the losers. These
are things that go together with winning between two equal players, not proof that they cause it. Where a tip follows from the rules alone, I say so.

| per game | winners | losers |
|---|---|---|
| modules built | 11.6 | 10.8 |
| airtight modules | 9.1 | 8.1 |
| points from likes between neighbours | 26.6 | 22.3 |
| points from contracts | 10.3 | 8.2 |
| coins paid to the rival | 45.3 | 42.2 |
| coins taken from the bank off waiting modules | 8.8 | 8.0 |
| coins left at the end | 18.9 | 24.3 |
| blocked hatches | 1.5 | 1.3 |

**Tags and coins**

- **Spend it.** Coins score nothing. Winners paid the rival more than they got back, and ended with fewer coins.
- **Your 5 usually gets paid.** With two players there are five modules for sale, and the rival buys the one with your 5 on it
  more than five times in nine rounds. Put it where they want to be.
- **Your own tag is free to you.** A module with your 5 on it costs you only what the rival pinned. Winners bought one 1.5 times a game, losers 1.2.
- **You will hardly ever scavenge.** The network did it in about one game in a hundred.

**Building**

- **Stay compact and keep company.** Likes between neighbours are the biggest gap between winners and losers.
- **Don't fear a minus on a card.** It costs the network 0.1 points a game, because it simply puts the module somewhere else.
- **A blocked hatch is fine.** Winners have no fewer than losers. But that module can never become airtight, so block a cheap one.
- **Mind the order.** From the rules: close a garden while there's still empty space around it, and quarters once they're surrounded. Both are paid at that moment, and never again.
- **Close a reactor when you can afford a second module.** From the rules: the extra action is only good this turn.
- **Close an engine before you shop.** From the rules: a tube can come before your action, and the engine's coins arrive at once.

**Contracts**

- **Read them first.** Winners get 2 points more from them. Three of a type in a group is the one that takes a plan: under half of
  players manage it. The others mostly come by themselves.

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
    lay.yaxis = mnChart.axis(t, {range: [0, 108], ticksuffix: '%', title: mnChart.axisTitle(t, 'games won (higher is better)')});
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
    lay.yaxis = mnChart.axis(t, {range: [0, 14], title: mnChart.axisTitle(t, 'error, points (lower is better)')});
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
