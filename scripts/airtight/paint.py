"""Paint the surface textures for Airtight's rooms with Nano Banana 3, under a hard spending cap.

  python3 scripts/airtight/paint.py [boards grass …]    paints those that have no file yet
  python3 scripts/airtight/paint.py --spent

Only flat surfaces come from the image model. Everything that has a shape is modeled in render.py, which uses these.
They go to scripts/airtight/textures. To paint one again, delete its file. Needs: pip install pillow

The API key comes from the environment variable GAI_API_KEY and is never printed. In a cloud session, don't also
save it as a network secret with the header Authorization: Google refuses a request that carries both. Every request is
written to paint-ledger.jsonl before it is sent. Commit that file: it is what keeps the cap honest.
"""
import argparse, base64, fcntl, io, json, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

MODEL = 'gemini-nano-banana-3'
URL = f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent'
CAP = 10.90  # dollars in all: $5.96 for the old paintings, and less than 20 NIS for the textures
EACH = 0.04  # booked per picture; the list price for 1K is a little lower
LEDGER = Path(__file__).with_name('paint-ledger.jsonl')
OUT = Path(__file__).with_name('textures')
STYLE = ('A flat surface texture for a game, photographed from exactly above. It fills the whole square picture, edge to edge, '
         'with the same scale everywhere. Perfectly even, soft light: no shadows from outside the picture, no vignette, no perspective. '
         'Low contrast and calm, because furniture will stand on it. Slightly painterly, not glossy. No objects, no text, no border.')
# Floors cover 4 x 4 cells of the board, so a board or tile has to be big: about 16 of them across the picture.
TEXTURES = {
    'cabin': 'Deck of a lived-in space station cabin: soft padded floor panels in muted slate blue, exactly 7 by 7 square panels with rounded corners and thin dark seams, a small metal fastener where four panels meet, a little worn.',
    'hydro': 'Deck of a hydroponic garden on a space station: pale sage green composite floor panels, exactly 6 by 6, with narrow drain slots between them. Soft green moss has crept out of the slots and over some of the corners, with a few tiny sprouts and damp patches.',
    'moss': 'A thick, soft carpet of moss in several fresh greens, seen close up.',
    'wet': 'Deck of a water plant on a space station: non-slip floor panels in soft teal, exactly 7 by 7 square panels with a fine raised dot pattern, thin darker seams, a small round drain in a few of them, and some thin shiny wet patches.',
    'plates': 'Steel deck plates of an engine room painted a dusty rose pink, exactly 7 by 7 square plates in a straight grid, a rivet in each corner, with scuffs, scratches and a few faint oil stains.',
    'heat': 'Deck of a reactor room on a space station: ceramic heat shield tiles in burnt orange, exactly 10 by 10 square tiles with slightly rounded corners and thin charcoal seams. The tone differs from tile to tile, some are scorched darker, a few carry a small dark line marking.',
    'mat': 'Pale warm grey ribbed rubber flooring in square panels, exactly 8 by 8 panels in a straight grid, thin metal strips between them, slightly worn along the middle.',
    'deck': 'Pale cream and warm grey hexagonal floor tiles, about 14 across, clean and slightly worn, with thin darker joints.',
    'soil': 'Dark brown crumbly garden soil, finely raked.',
    'water': 'Clear shallow turquoise water with soft, light caustic ripples.',
    'embers': 'A bed of glowing orange embers and black charcoal lumps.',
    'leaves': 'A dense clipped box hedge, thousands of small fresh green leaves.',
    'wood': 'Warm honey-brown oak table top, planks side by side, fine grain running left to right.',
    'rug': 'A square oriental rug that fills the picture exactly to its edges: deep red field, cream and navy border, a big simple medallion in the middle, flat and symmetrical.',
    'patchwork': 'A patchwork quilt of 6 by 6 big square patches in cream, mustard, brick red and dusty blue, softly padded, with simple patterns.',
    # The walls of the modules, one material a type. A wall on the board is thin, so everything in them is big and bold.
    # render.py tints them with the colour of the type.
    'wall-quarters': 'Padded wall upholstery of a space station cabin in pale neutral grey: exactly 5 by 5 big plump square cushions, deep seams, a round button where four meet. Strong light and shade on every cushion.',
    'wall-garden': 'A living wall of big broad leaves in pale neutral grey, like a black and white photograph: large overlapping leaves, each about a sixth of the picture wide, with dark gaps between them.',
    'wall-tank': 'Glazed ceramic wall tiles in pale neutral grey: exactly 5 by 5 big round porthole-like glossy tiles with dark grout, each with a bright highlight.',
    'wall-engine': 'Painted steel armour plating in pale neutral grey: exactly 4 by 4 big square plates with deep dark seams and large round rivets along every edge, a few scratches.',
    'wall-reactor': 'Heat shield brickwork in pale neutral grey: exactly 6 rows of big chunky staggered bricks with rounded edges and deep dark mortar joints.',
}


def book(name, usd, note=''):
    """Add a line to the ledger, or refuse if it would pass the cap. Safe with several running at once."""
    with open(LEDGER, 'a+') as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        f.seek(0)
        total = sum(json.loads(line)['usd'] for line in f if line.strip())
        if usd > 0 and total + usd > CAP:
            sys.exit(f'Spending cap reached: ${total:.2f} of ${CAP:.2f}.')
        if usd or note:
            f.write(json.dumps({'name': name, 'usd': usd, 'note': note}) + '\n')
        return total + usd


def ask(name, prompt):
    key = os.environ.get('GAI_API_KEY') or sys.exit('GAI_API_KEY is not set.')
    body = json.dumps({'contents': [{'parts': [{'text': f'{prompt}\n\n{STYLE}'}]}],
                       'generationConfig': {'responseModalities': ['IMAGE'],
                                            'imageConfig': {'aspectRatio': '1:1', 'imageSize': '1K'}}}).encode()
    for attempt in range(3):
        book(name, EACH)
        try:
            request = urllib.request.Request(URL, body, {'Content-Type': 'application/json', 'x-goog-api-key': key})
            reply = json.load(urllib.request.urlopen(request, timeout=140))
        except urllib.error.HTTPError as e:
            text = ' '.join(e.read().decode(errors='replace').split()).replace(key, '[key]')[:300]
            if e.code in (400, 401, 403, 404, 429):
                book(name, -EACH, f'HTTP {e.code}, not painted')
            if e.code in (429, 500, 503) and attempt < 2:
                time.sleep(8 * (attempt + 1))
                continue
            sys.exit(f'HTTP {e.code}: {text}')
        for candidate in reply.get('candidates', []):
            for part in candidate.get('content', {}).get('parts', []):
                if 'inlineData' in part:
                    return base64.b64decode(part['inlineData']['data'])
        sys.exit('The model sent no picture. It may still have been billed, so it stays in the ledger.')


def paint(name):
    path = OUT / f'{name}.jpg'
    if not path.exists():
        Image.open(io.BytesIO(ask(f'texture {name}', TEXTURES[name]))).convert('RGB').resize((768, 768), Image.LANCZOS).save(path, quality=88)
        print(path)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*', choices=[*TEXTURES, []])
    ap.add_argument('--spent', action='store_true')
    a = ap.parse_args()
    if not a.spent:
        OUT.mkdir(exist_ok=True)
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(paint, a.names or TEXTURES))
    print(f'${book("", 0):.2f} of ${CAP:.2f} booked')
