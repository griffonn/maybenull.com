#!/bin/bash
# Renders every empire-mode picture into public/empire/ and the positions into src/set/.
# About 15 minutes on 4 cores. Needs: pip install bpy pillow numpy
#
#   scripts/set/render_all.sh                  everything
#   scripts/set/render_all.sh home             the home page's map (after changing ITEMS)
#   scripts/set/render_all.sh building:tower   one building, day and night
set -euo pipefail
cd "$(dirname "$0")/../.."
PY=${PYTHON:-python3}
# The buildings on the home page's map, left to right.
ITEMS=${ITEMS:-ziggurat,elders,granary,ring,workshop,colossus}
OUT=public/empire
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p $OUT
want=${1:-all}

render() { "$PY" -W ignore scripts/set/render.py "$@" >"$TMP/log" 2>&1 || { cat "$TMP/log"; exit 1; }; }
finish() { "$PY" scripts/set/finish.py "$@"; }

for mode in day night; do
  if [[ $want == all || $want == home ]]; then
    for v in wide narrow; do
      render $v $mode "$TMP/$v.png" --items "$ITEMS"
      render $v $mode "$TMP/gone.png" --items "$ITEMS" --gone
      finish "$TMP/$v.png" $OUT/$v-$mode.webp
      finish "$TMP/gone.png" $OUT/$v-$mode-gone.webp --like "$TMP/$v.png"
      cp "$TMP/$v.json" src/set/$v.json
      echo "$v $mode"
    done
    render ball $mode "$TMP/ball.png"
    finish "$TMP/ball.png" $OUT/ball-$mode.webp
  fi
  if [[ $want == all || $want == strip ]]; then
    render strip $mode "$TMP/strip.png"
    finish "$TMP/strip.png" $OUT/strip-$mode.webp
    echo "strip $mode"
  fi
  for name in ziggurat elders granary ring market colossus workshop gate tower; do
    [[ $want == all || $want == "building:$name" ]] || continue
    render building:$name $mode "$TMP/b.png"
    finish "$TMP/b.png" $OUT/$name-$mode.webp
    finish "$TMP/b.png" $OUT/$name-$mode-icon.webp --icon 112
    echo "$name $mode"
  done
done
if [[ $want == all || $want == icons ]]; then
  for name in wood gold; do
    render icon:$name day "$TMP/i.png"
    finish "$TMP/i.png" $OUT/$name.webp
  done
  echo icons
fi
