# When is a change to Airtight Classic's rooms an improvement?

One number would be easy to game, so there are gates that must pass and five axes that are never added up.
A change is accepted only if **every gate passes, no axis gets worse and at least one gets better**.

## Gates: fairness

| Gate | Measured by | Limit |
|---|---|---|
| Room spread | `calibrate-classic.mjs`: RMS of how much a room is worth over its price, measuring noise taken out | 1 point, or no worse |
| Worst room | the same, the worst room beyond its 95% interval | 2 points, or no worse |
| Types | the same, averaged per type | 0.75 points |
| Dead rooms | the least bought room, as a share of the games it was for sale in | at least 10%, or no worse |
| Seats | wins by order of building in round one, for 2, 3 and 4 players | within 8 points of fair, or no worse |

## Axes: quality

| Axis | What it is | Idea from | Matters from |
|---|---|---|---|
| choice | options within 1.5 points of the best, at the main action of a turn | "interesting decisions" (Sid Meier); uncertainty in Browne and Maire | 0.1 options |
| depth | how often the full player beats one that notices 20% of moves | the skill ladder of Lantz et al. (2017) | 3 points of win rate |
| drama | games whose winner was not ahead after round 5 | Thompson's drama; Browne and Maire's lead change | 3 points |
| variety | the number of rooms the purchases are really spread over (perplexity), as a share of the set | card balance by pick entropy | 3 points |
| combo | how often the full player beats one that may never buy a Flagship | restricted play, Jaffe et al. (2012) | 3 points |

A change counts when it is at least as large as the last column **and** its 95% interval excludes zero. Both sets
play the same seeds, each with a network trained on it by the same steps. Before trusting a result, run the old set
twice with different seeds (`SEED=1`): `compare` of the two must say "same" everywhere.

## What it can't see

The players are a network that looks one turn ahead. It doesn't know whether a rule is easy to understand, whether
a room is funny, or what people enjoy. A set that passes still has to be played by people.

## Results: the redraw with doors and docks (set 2)

2000 deals each, against the set before it. Verdict: **accept**.

| | before | after |
|---|---|---|
| choice | 2.00 | 1.91 (lower: just under what counts, the thing to watch) |
| depth | 0.870 | 0.924 (better) |
| drama | 0.490 | 0.488 |
| variety | 0.982 | 0.993 |
| combo | 0.500 | 0.672 (better; 0.5 before because there was next to nothing to dock) |
| room spread, points | 0.70 | 0.47 |
| worst room beyond noise | 1.65 | 0.92 |
| least bought room | 39% | 58% |

The new set's network also has four inputs about docking (features.js) that the old one had no use for.

A combo only counts if a game can build it: `test-engine.mjs` builds each one from the hub by legal moves.

## Results: castle-like sizes and hatches, with Flagships (set 3)

2000 deals each, against the set the site had before (set 1). Verdict: **reject**, on choice alone. The axis "combo"
changed with this set, from a player that may not dock to one that may not buy a Flagship (set 2's results above
use the old meaning). Set 1 has no Flagships, so its 0.5 there is not a real comparison.

| | set 1 | set 3 |
|---|---|---|
| choice | 2.00 | 1.88 (worse) |
| depth | 0.870 | 0.877 |
| drama | 0.490 | 0.491 |
| variety | 0.982 | 0.993 |
| combo | 0.500 | 0.531 (not comparable, see above) |
| room spread, points | 0.70 | 0.32 |
| worst room beyond noise | 1.65 | 0.68 |
| types, points | 0.38 | 0.18 |
| least bought room | 39% | 59% |
| seats, furthest from fair, percent | 4.1 | 6.6 (passes, limit 8) |
