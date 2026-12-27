# The pricing lab

Measures what Airtight's prices do, without changing the game. `RULES='{"tags":[3,1],"rest":6,"stipend":3,"dust":2,"start":10}'`
rewrites those constants of `engine.js` as it loads.

```sh
node scripts/airtight/lab/grid.mjs screen screen.json      # 54 combinations of tags, income and scavenging pay (~1.5 h)
node scripts/airtight/lab/grid.mjs confirm screen.json confirm.json   # the best few again, on fresh deals
node scripts/airtight/lab/test.mjs                         # the lab's own checks
RULES='{"tags":[3,1]}' scripts/airtight/lab/retrain.sh work/tags31   # the network learns under other prices (~20 min)
node scripts/airtight/lab/retrained.mjs work              # each retrained network under its own prices (work/today is the control)
node scripts/airtight/lab/probes.mjs work probes.json     # fixed habits against free play (~1.5 h for three settings)
TOP=3 TRIES=4 node scripts/airtight/lab/deeper.mjs work deeper.json 400 200   # a look-ahead player (~2.5 h)
node scripts/airtight/lab/sim.mjs 900                 # the network against itself, ten price variants, same deals
node scripts/airtight/lab/seat.mjs new g.json "Ann,Ben,net:Professor"   # a table for small models (or people)
node scripts/airtight/lab/seat.mjs next g.json 0      # seat 0 waits for its turn and gets a numbered menu
node scripts/airtight/lab/seat.mjs play g.json 0 2 "why"
node scripts/airtight/lab/report.mjs g*.json          # the same figures for those games
```

To playtest with language models, start one agent per seat, each given `brief.md` and its `next` / `play` commands, all at
once. They wait for each other.

- [FINDINGS.md](FINDINGS.md): what it has shown.
- `ludi.mjs`: drama, lead changes, killer moves and seat fairness, after Browne's Ludi. `play.mjs` deals the games.
- `record.mjs` notes what happens to money, `metrics.mjs` turns it into figures (95% intervals, one sample per game).
- `choice.mjs` asks the network how close each turn's choices were and whether the tags changed the best one.
- The network learned at today's prices. The further a variant is from them, the less its play can be trusted.
