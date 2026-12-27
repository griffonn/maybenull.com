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
| combo | how often the full player beats one that may never dock | restricted play, Jaffe et al. (2012) | 3 points |

A change counts when it is at least as large as the last column **and** its 95% interval excludes zero. Both sets
play the same seeds, each with a network trained on it by the same steps. Before trusting a result, run the old set
twice with different seeds (`SEED=1`): `compare` of the two must say "same" everywhere.

## What it can't see

The players are a network that looks one turn ahead. It doesn't know whether a rule is easy to understand, whether
a room is funny, or what people enjoy. A set that passes still has to be played by people.
