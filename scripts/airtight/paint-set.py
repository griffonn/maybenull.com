"""Paint the modules of set.js that have no picture yet, and cut every painting to the size the game uses.

  python3 scripts/airtight/paint-set.py garden --raw <folder> [--only garden.orchard] [--dry]

The prompts are in art.json. The paintings as they came go to the raw folder; the small ones to
public/airtight/art. To paint one again, delete its raw file. Needs: pip install pillow
"""
import argparse, json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
OUT = HERE / '../../public/airtight/art'
CELL = 96  # pixels per cell
# The shape in cells, the closest aspect the model paints, and how to use the room.
SHAPES = {
    'R2': (2, 1, '16:9', 'Keep the subject away from the top and bottom edges.'),
    'R3': (3, 1, '4:1', 'The first and last eighth of the length are bare floor and will be cut away.'),
    'R6': (3, 2, '3:2', ''),
    'S4': (2, 2, '1:1', ''),
    'C9': (3, 3, '1:1', 'The room is round: the composition is one circle that touches all four edges.'),
    'L3': (2, 2, '1:1', 'The room is a corner, and any quarter of the picture may be cut away: spread the subject evenly over the whole picture, with nothing single in the middle.'),
    'L5': (3, 3, '1:1', 'Only a band a third of the picture wide along two of the four edges will be seen, and it can be any two: repeat the subject all the way around along the four edges. The middle is bare floor.'),
}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('type')
ap.add_argument('--raw', type=Path, required=True)
ap.add_argument('--only')
ap.add_argument('--dry', action='store_true')
a = ap.parse_args()
art = json.loads((HERE / 'art.json').read_text())
shapes = json.loads(subprocess.run(['node', '--input-type=module', '-e', f"import {{ CLASSIC }} from '{(HERE / '../../src/airtight/modules.js').resolve()}'; console.log(JSON.stringify(Object.fromEntries(CLASSIC.map((m) => [m.id, m.shape]))))"], check=True, capture_output=True, text=True).stdout)
a.raw.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)


def one(name):
    w, h, aspect, hint = SHAPES[shapes[name]]
    raw = a.raw / f'{name}.jpg'
    if not raw.exists():
        prompt = f"{art['modules'][name]} {hint} {art['types'][a.type]}\n{art['style']}"
        if a.dry: return f'{name} {aspect}: {prompt}'
        run = subprocess.run([sys.executable, HERE / 'paint.py', name, prompt, '--aspect', aspect, '--out', a.raw], capture_output=True, text=True)
        if run.returncode: return f'{name}: {run.stderr.strip()[-300:]}'
    picture = Image.open(raw).convert('RGB')
    k = min(picture.width / w, picture.height / h) / art['zoom'].get(name, 1)
    x, y = (picture.width - w * k) / 2, (picture.height - h * k) / 2
    path = OUT / f'{name}.webp'
    picture.resize((w * CELL, h * CELL), Image.LANCZOS, (x, y, x + w * k, y + h * k)).save(path, quality=80, method=6)
    return f'{name}: {path.stat().st_size // 1024} kB from {picture.width}x{picture.height}'


names = [n for n in art['modules'] if n.startswith(f'{a.type}.') and a.only in (None, n)]
missing = [n for n, s in shapes.items() if n.startswith(f'{a.type}.') and n not in art['modules']]
if missing: print('No prompt for', ', '.join(missing))
with ThreadPoolExecutor(4) as pool:
    for line in pool.map(one, names): print(line)
