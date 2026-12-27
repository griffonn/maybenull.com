#!/bin/sh
# Lets the shipped network go on learning under another rule set, from its own games only, into
# <work folder>/mind3.json. About 20 minutes on 4 cores. Needs numpy. Nothing in public/ changes.
#   RULES='{"tags":[3,1]}' scripts/airtight/lab/retrain.sh <work folder>
set -e
cd "$(dirname "$0")/../../.."
W=${1:?a folder for the games and networks}
mkdir -p "$W"
rm -f "$W"/g?.f32.*
export OPENBLAS_NUM_THREADS=4 MODE=random INPUTS=71 RULES="${RULES:-{\}}"
export NODE_OPTIONS="--import $PWD/scripts/airtight/lab/rules.mjs"
node --input-type=module -e "import { weights } from './scripts/airtight/lab/weights.mjs'; process.stdout.write(JSON.stringify(weights()))" > "$W/mind0.json"
for i in 1 2 3; do
  p=$((i - 1))
  SEED=$i node scripts/airtight/selfplay.mjs data "$W/g$i.f32" 2400 "$W/mind$p.json"
  recent=$(ls "$W"/g$i.f32.* "$W"/g$p.f32.* 2>/dev/null || true)
  python3 scripts/airtight/train.py "$W/mind$i.json" $recent --from "$W/mind$p.json"
done
