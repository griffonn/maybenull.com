"""Record the commentary in lines.txt and write the files the /play/ page plays.

  pip install numpy     (and ffmpeg on the PATH)
  EL_API_KEY=... python3 scripts/play/make.py CACHE_DIR

Recordings are kept in CACHE_DIR by their text, so a change to one line only records that line.
Speech recognition checks every take; a garbled one is recorded again with another seed.
Writes public/play/*.mp3 and public/play/lines.json (captions and when each turn starts).
"""
import hashlib, json, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import el

SITE = HERE.parents[1] / 'public' / 'play'
# ElevenLabs stock voices: Charlie, Daniel, Alice, Callum.
VOICES = {'G': 'IKne3meq5aSn9XLyUdCD', 'B': 'onwK4e9ZLuTAKqWW03F9', 'I': 'Xb7hH8MSUJpSbSDYk0k2', 'C': 'N2lVS1w4EtoT3dr4eOWO'}
SOUNDS = {
    'crowd': ('Steady background murmur of a large football stadium crowd, constant level, no announcer, no music, no whistle', 20),
    'gasp': ('Large football stadium crowd gasps in shock all at once, no announcer', 2.5),
    'roar': ('Huge football stadium crowd erupts in a roar celebrating a goal, no announcer, no music', 7),
    'groan': ('Large football stadium crowd groans in disappointment, a collective ohhh, no announcer', 3),
    'cough': ('One person coughs once in a huge silent stadium, echo', 2.5),
    'whistle': ('One short sharp football referee whistle blast', 1.2),
    'fulltime': ('Football referee blows the final whistle, three blasts, the last one long', 3.5),
}


def words(s):
    return re.findall(r"[a-z0-9']+", s.lower().replace('’', "'"))


def script():
    event, out = None, {}
    for line in (HERE / 'lines.txt').read_text().splitlines():
        if m := re.match(r'\[(\w+)\]', line):
            event = m[1]
            out[event] = []
        elif re.match(r'[GI]:', line):
            parts = re.split(r'\b([GBIC]): ', line)[1:]
            out[event].append([(who, t.strip()) for who, t in zip(parts[::2], parts[1::2])])
    return out


def level(x):
    r = np.sqrt((x[:len(x) // 480 * 480].reshape(-1, 480) ** 2).mean(1))
    return 20 * np.log10(np.sqrt((r[r > 0.2 * r.max()] ** 2).mean()) + 1e-9)


def encode(x, path, rate=el.RATE):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(rate), '-ac', '1', '-i', '-',
                    '-map_metadata', '-1', '-b:a', '48k', path], input=pcm, check=True)


def record(cache, name, turns):
    # v4 whispers for real; v3 has far more distance between talking and screaming.
    model = 'eleven_v4' if re.search(r'whisper|hushed', turns[0][1]) else 'eleven_v3'
    spoken = [(VOICES[w], re.sub(r'\((.*?)\)', r'[\1]', t)) for w, t in turns]
    captions = [' '.join(re.sub(r'\(.*?\)', '', t).split()) for _, t in turns]
    key = hashlib.sha256(json.dumps([model, spoken]).encode()).hexdigest()[:16]
    pcm, heard = cache / f'{key}.pcm', cache / f'{key}.json'
    want = [w for c in captions for w in words(c)]
    if not heard.exists():
        best = None
        for seed in (1969, 1970, 1971):
            p = el.dialogue(spoken, model, seed)
            h = [w for w in el.listen(p)['words'] if w['type'] == 'word']
            score = SequenceMatcher(None, want, [x for w in h for x in words(w['text'])], autojunk=False).ratio()
            if best is None or score > best[0]:
                best = (score, p, h)
            if score > 0.85:
                break
        pcm.write_bytes(best[1])
        heard.write_text(json.dumps({'score': best[0], 'words': best[2]}))
    h = json.loads(heard.read_text())

    x = np.frombuffer(pcm.read_bytes(), '<i2').astype(np.float32) / 32768
    loud = np.flatnonzero(np.abs(x) > 0.012)
    a, b = max(0, loud[0] - 1200), min(len(x), loud[-1] + 3600)
    x = x[a:b]
    # Bring whispers up and screams down, most of the way: a scream should still be louder.
    x = x * 10 ** (0.65 * (-17 - level(x)) / 20)
    x *= min(1, 0.95 / np.abs(x).max())
    encode(x, SITE / f'{name}.mp3')

    # When each turn starts: the time of the heard word lined up with its first word.
    flat = [(tok, w['start']) for w in h['words'] for tok in words(w['text'])]
    blocks = SequenceMatcher(None, want, [t for t, _ in flat], autojunk=False).get_matching_blocks()
    starts, n = [], 0
    for c in captions:
        at = next((flat[j + max(0, n - i)][1] for i, j, k in blocks if k and i + k > n), 0)
        starts.append(round(max(0, at - a / el.RATE), 2))
        n += len(words(c))
    starts[0] = 0
    return {'d': round(len(x) / el.RATE, 2), 't': [[w, c, s] for (w, _), c, s in zip(turns, captions, starts)]}, h['score']


def effect(cache, name, text, seconds):
    key = hashlib.sha256(f'{text}{seconds}'.encode()).hexdigest()[:16]
    f = cache / f'{key}.mp3'
    if not f.exists():
        f.write_bytes(el.sound(text, seconds))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 's16le', '-ac', '1', '-ar', str(el.RATE), '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, '<i2').astype(np.float32) / 32768
    if name == 'crowd':
        # Fade the end into the start, then repeat a bit on both sides: the page loops the middle.
        n, pad = el.RATE * 2, el.RATE // 2
        fade = np.sqrt(np.linspace(0, 1, n))
        x = np.concatenate([x[:n] * fade + x[-n:] * fade[::-1], x[n:-n]])
        x = np.concatenate([x[-pad:], x, x[:pad]])
    x = x * 10 ** ((-20 - level(x)) / 20)
    encode(x * min(1, 0.95 / np.abs(x).max()), SITE / f'{name}.mp3')
    return round(len(x) / el.RATE, 2), round(float(level(x)), 1)


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(SITE, ignore_errors=True)
    SITE.mkdir(parents=True)
    takes = [(e, i, t) for e, all_ in script().items() for i, t in enumerate(all_)]
    with ThreadPoolExecutor(3) as ex:
        fx = {n: ex.submit(effect, cache, n, *s) for n, s in SOUNDS.items()}
        jobs = [(e, i, ex.submit(record, cache, f'{e}-{i}', t)) for e, i, t in takes]
        lines = {}
        for e, i, j in jobs:
            line, score = j.result()
            lines.setdefault(e, []).append(line)
            if score < 0.85 or any(y[2] <= x[2] for x, y in zip(line['t'], line['t'][1:])):
                print(f'check {e}-{i}: heard {score:.2f}', line, flush=True)
    (SITE / 'lines.json').write_text(json.dumps(lines, separators=(',', ':'), ensure_ascii=False))
    print({n: f.result() for n, f in fx.items()})
    print(len(takes), 'takes,', round(sum(l['d'] for v in lines.values() for l in v)), 'seconds, longest', max(l['d'] for v in lines.values() for l in v))
