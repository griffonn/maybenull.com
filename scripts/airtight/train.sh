#!/bin/sh
# Trains the network of /airtight/ from nothing, and writes public/airtight/mind.tflite,
# or with MODE=classic the one of Airtight Classic, mind-classic.tflite.
# About 20 minutes on 4 cores. Needs: pip install numpy flatbuffers ai-edge-litert
#   scripts/airtight/train.sh <work folder>
set -e
cd "$(dirname "$0")/../.."
W=${1:?a folder for the games and networks}
PY=${PYTHON:-python3}
mkdir -p "$W"
export OPENBLAS_NUM_THREADS=4 MODE=${MODE:-random}
if [ $MODE = classic ]; then export INPUTS=77; OUT=mind-classic; else export INPUTS=71; OUT=mind; fi
rm -f "$W"/g?.f32.*
# The first network watches the rules of thumb, with a quarter of the moves played at random.
SEED=0 node scripts/airtight/selfplay.mjs data "$W/g0.f32" 3000
$PY scripts/airtight/train.py "$W/mind0.json" "$W"/g0.f32.*
node scripts/airtight/selfplay.mjs duel 400 "$W/mind0.json"
# Then each one plays itself, and the next learns how those games ended.
for i in 1 2 3; do
  p=$((i - 1))
  SEED=$i node scripts/airtight/selfplay.mjs data "$W/g$i.f32" 2400 "$W/mind$p.json"
  recent=$(ls "$W"/g$i.f32.* "$W"/g$p.f32.* | grep -v "g0.f32" || true)
  $PY scripts/airtight/train.py "$W/mind$i.json" $recent --from "$W/mind$p.json"
  node scripts/airtight/selfplay.mjs duel 400 "$W/mind$i.json"
done
$PY scripts/airtight/train.py --export "$W/mind3.json" public/airtight/$OUT.tflite
