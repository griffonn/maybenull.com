# What Airtight's prices do (December 2026)

## Where it stands

Two price settings are worth shipping. Neither has been tried on people, and the game itself is unchanged.

| against today (tags 4+2, scavenging 5, income 2), each with its own retrained network | tags 3+1 | tags 2+1, scavenging 4, income 3 |
|---|---|---|
| dead turns (scavenging; today 17.7%) | -3.6 ±0.2 | -12.2 ±0.1 |
| drama (today 38.7) | -0.9 ±0.6 | -2.1 ±0.6 |
| lead changes % (today 30.2) | -0.1 ±0.7 | -1.3 ±0.6 |
| gap between the full and a handicapped network (points of win rate) | +1.3 ±1.8 | -0.4 ±1.9 |
| seat check (6000 games) | passed | passed |

3+1 is the small change; 2+1 with scavenging 4 and income 3 removes far more dead turns for a little drama.

How that was reached:

1. **Grid** (`grid.mjs`): 54 combinations of tags, scavenging pay (4, 5, 6) and income (1, 2, 3), 450 games each, then
   the best few again on fresh deals, 3000 games each. A variant that favoured a seat or shrank the skill gap was
   dropped. Income 1 gave slightly more drama and lead changes in several variants, but more dead turns.
2. **Retrained** (`retrain.sh`, `retrained.mjs`): the shipped network went on learning under each setting, today's too as
   the control, then 6000 games each. A warning from the grid, that income 3 hurts the last builder of four, went away.
3. **Restricted play** (`probes.mjs`, 1500 games a habit): no fixed habit beats free play in any of the three settings.
4. **A stronger player** (`deeper.mjs`, three best moves, four futures each): it beats the plain network in 67 to 69% of
   two-player games in all three settings. Among such players (200 games each) the order holds: dead turns 20.4%,
   15.8% and 6.8%; drama 40.7, 39.8 and 38.8 (±2.4, too few games to tell those apart).

| habit: win rate against a fair share, points | today | 3+1 | 2+1, 4, 3 |
|---|---|---|---|
| always scavenges, or buys only modules costing 1-2 | -36 | -36 | -36 |
| waits for a markdown | -28 | -27 | -28 |
| buys only modules costing 4+ | -24 | -25 | -27 |
| tags at random | -24 | -26 | -27 |
| tags the dearest modules | -28 | -30 | -28 |
| tags the cheapest modules | -16 | -15 | -18 |
| scavenges only when forced | -13 | -14 | -7 |
| never pays a rival's tag | -8 | -13 | -19 |

Where to pin a tag is a real skill, and so is choosing to scavenge (less so with income 3). The crude habits do not
prove that no exploit exists, and the plain network leaves plenty of room above it.

## The first sweep

900 network self-play games per price variant (2, 3 and 4 players, same deals), and 5 games played by 12 Claude Haiku
agents at today's prices. The metric definitions are this lab's own; the method (judge a rule set by measuring play)
follows Browne's work on Ludi and LLM self-play balancing such as RuleSmith (arXiv 2602.06232).

## Findings

1. **The 4 tag earns less than the 2.** It is paid 9.3% of the time (0.37 coins a pin), the 2 tag 23.4% (0.47).
   The 4 mostly works as a fence.
2. **Tags cause most of the scavenging.** 18.5% of turns at today's prices, 6.8% with no tags.
3. **Tags matter to decisions.** In 73% of turns they change which option the network likes best.
4. **Tags don't help or hurt whoever is behind**, as far as this can see: the halfway leader wins about half the time
   in every variant.
5. **Types look balanced** (74 to 77% sold). Cheap modules sell less often overall (41% at 1 coin, 87% at 5 and up),
   but that is mostly shelf life: a 1-coin module is scrapped after one round. In their first round all prices sell 40 to 50%.

## What can be optimised

| metric | lever | moves |
|---|---|---|
| tags paid, turns scavenging, turns priced out by a tag | tag sizes | a lot |
| share of the market affordable, turns with nothing affordable, coins left over | stipend, scavenging pay | a lot |
| modules sold, sales after a markdown | markdown step | a little |
| close choices, winning margin, halfway leader wins | any of these | hardly or not at all |

## Haiku against the network

5 games is too few to compare variants with; read this as a second kind of player, not as evidence about people.

| | Haiku | network |
|---|---|---|
| 4 tag / 2 tag paid | 9% / 17% | 9% / 23% |
| market affordable | 55% | 71% |
| turns with nothing affordable | 16% | 8% |
| coins left at the end | 3.8 | 5.5 |

Haiku spent down faster, gave up 1.4 points a turn by the network's reckoning and matched its choice in 44% of turns.
Several of the 12 said they forgot that your own tag goes to the bank, or could not tell whether their tags had paid.
The second may be the text table's fault (it shows five log lines).

## Limits

- The network learned at today's prices, and weighs a rival's coin at a fixed 0.15 points. Far variants are less sure.
- The text table places modules for the player, so nothing here measures building.
- "Fun" is not measured. Fewer dead turns or more close choices are design aims, not proof of a better game.

## All variants

Mean ± 95% interval over games. "–": no such tag. Under "tags 3+3" the two tags are alike and counted together.

| metric | today | tags 3+1 | tags 5+3 | tags 3+3 | no tags | rest 4 | rest 6 | stipend 1 | stipend 3 | markdown 2 |
|---|---|---|---|---|---|---|---|---|---|---|
| big tag paid by a rival % | 9.3 ±0.4 | 14.4 ±0.6 | 6.7 ±0.4 | 16.3 ±0.3 | – | 8.0 ±0.4 | 10.9 ±0.5 | 7.5 ±0.4 | 12.0 ±0.5 | 12.2 ±0.5 |
| small tag paid by a rival % | 23.4 ±0.6 | 34.8 ±0.7 | 17.3 ±0.5 | – | – | 22.7 ±0.6 | 24.0 ±0.6 | 19.8 ±0.5 | 26.7 ±0.6 | 24.4 ±0.6 |
| tagged module left unsold % | 78.7 ±0.4 | 68.4 ±0.4 | 84.2 ±0.3 | 79.3 ±0.4 | – | 79.8 ±0.4 | 77.7 ±0.4 | 82.2 ±0.4 | 75.1 ±0.4 | 76.2 ±0.4 |
| own tag bought back % | 4.9 ±0.2 | 6.9 ±0.2 | 3.8 ±0.2 | 4.4 ±0.2 | – | 4.9 ±0.2 | 4.9 ±0.2 | 4.2 ±0.2 | 5.6 ±0.2 | 5.5 ±0.2 |
| tag coins per player | 7.3 ±0.2 | 6.8 ±0.2 | 7.5 ±0.2 | 8.5 ±0.2 | 0.0 ±0.0 | 6.7 ±0.2 | 8.0 ±0.2 | 6.1 ±0.2 | 8.8 ±0.2 | 8.5 ±0.2 |
| tag coins gap (most - least) | 5.7 ±0.2 | 4.4 ±0.2 | 6.6 ±0.3 | 6.1 ±0.2 | 0.0 ±0.0 | 5.4 ±0.2 | 5.8 ±0.2 | 5.1 ±0.2 | 6.0 ±0.2 | 5.7 ±0.2 |
| turns a tag priced something out % | 58.2 ±1.1 | 48.3 ±1.1 | 63.9 ±1.2 | 51.8 ±1.0 | 0.0 ±0.0 | 71.1 ±1.1 | 42.5 ±1.1 | 67.5 ±1.1 | 46.1 ±1.1 | 55.3 ±1.1 |
| market affordable % | 70.9 ±0.6 | 74.1 ±0.6 | 68.6 ±0.6 | 73.8 ±0.6 | 77.9 ±0.4 | 61.9 ±0.6 | 80.8 ±0.5 | 61.4 ±0.6 | 79.8 ±0.5 | 73.2 ±0.6 |
| turns with an empty market % | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 | 0.0 ±0.0 |
| turns with nothing affordable % | 8.3 ±0.3 | 8.3 ±0.3 | 8.1 ±0.3 | 7.9 ±0.3 | 4.8 ±0.2 | 12.7 ±0.4 | 4.3 ±0.3 | 15.3 ±0.4 | 3.4 ±0.2 | 6.8 ±0.3 |
| turns scavenging % | 18.5 ±0.3 | 15.3 ±0.3 | 21.5 ±0.4 | 18.6 ±0.4 | 6.8 ±0.3 | 18.5 ±0.3 | 20.2 ±0.4 | 25.6 ±0.4 | 13.1 ±0.3 | 15.7 ±0.4 |
| modules sold % | 75.6 ±0.3 | 78.4 ±0.3 | 73.6 ±0.3 | 76.4 ±0.3 | 87.9 ±0.3 | 74.5 ±0.3 | 76.3 ±0.3 | 71.8 ±0.3 | 78.6 ±0.3 | 71.9 ±0.3 |
| sales after a markdown % | 42.7 ±0.8 | 43.8 ±0.7 | 42.7 ±0.8 | 44.3 ±0.8 | 44.8 ±0.6 | 43.6 ±0.8 | 44.2 ±0.8 | 46.8 ±0.8 | 40.0 ±0.8 | 38.3 ±0.8 |
| coins left per player | 5.5 ±0.2 | 4.6 ±0.1 | 7.0 ±0.2 | 5.9 ±0.2 | 3.2 ±0.1 | 4.5 ±0.1 | 8.0 ±0.2 | 4.6 ±0.1 | 7.6 ±0.2 | 5.7 ±0.2 |
| winning margin | 7.4 ±0.4 | 7.0 ±0.4 | 7.5 ±0.4 | 7.3 ±0.4 | 8.0 ±0.4 | 7.7 ±0.4 | 7.2 ±0.4 | 7.0 ±0.4 | 7.5 ±0.4 | 7.6 ±0.4 |
| halfway leader wins % | 52.8 ±3.3 | 50.2 ±3.3 | 51.7 ±3.3 | 54.1 ±3.3 | 48.4 ±3.3 | 52.4 ±3.3 | 49.5 ±3.3 | 50.9 ±3.3 | 51.2 ±3.3 | 49.6 ±3.3 |
| halfway last wins % | 22.3 ±2.7 | 22.8 ±2.7 | 22.4 ±2.7 | 20.7 ±2.6 | 25.3 ±2.8 | 20.4 ±2.6 | 24.6 ±2.8 | 22.7 ±2.7 | 22.5 ±2.7 | 24.4 ±2.8 |
| gap to second-best choice (pts) | 1.3 ±0.0 | 1.2 ±0.0 | 1.4 ±0.0 | 1.4 ±0.0 | 1.5 ±0.0 | 1.5 ±0.0 | 1.2 ±0.0 | 1.4 ±0.0 | 1.3 ±0.0 | 1.4 ±0.0 |
| turns with 2+ close choices % | 77.3 ±0.6 | 80.0 ±0.5 | 73.7 ±0.6 | 76.1 ±0.6 | 72.5 ±0.6 | 72.6 ±0.6 | 82.0 ±0.5 | 76.1 ±0.6 | 79.2 ±0.5 | 76.2 ±0.6 |
| turns tags change the best choice % | 73.2 ±1.0 | 66.3 ±1.0 | 77.4 ±0.9 | 67.6 ±1.1 | 0.0 ±0.0 | 72.7 ±0.9 | 74.6 ±0.9 | 73.9 ±1.0 | 73.1 ±0.9 | 71.8 ±1.1 |
