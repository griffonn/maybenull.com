"""Turn the output of run.py into the files the /room/ page plays.

  pip install numpy pillow     (and ffmpeg on the PATH)
  python3 scripts/room/build.py OUT_DIR

Writes public/room/<chain>/NN.mp3, strata.png (one small spectrogram per generation,
stacked, in the alpha channel) and public/room/room.json (words, times, measurements).
"""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from PIL import Image

RATE, BANDS, COLS, FFT = 24000, 14, 640, 1024
SITE = Path(__file__).resolve().parents[2] / 'public' / 'room'
CHAINS = ['english', 'changer', 'multilingual', 'changer-lily']


def norm(w):
    return re.sub(r"[^a-z']", '', w.lower())


def kept(said, heard):
    """Which of the words heard are left over from what was said, in order. 1 or 0 for each."""
    out = [0] * len(heard)
    for _, b, n in SequenceMatcher(None, said, heard, autojunk=False).get_matching_blocks():
        out[b:b + n] = [1] * n
    return out


def polite(w):
    """Speech recognition swears when it can't make out a word."""
    return re.sub(r'\b(fuck|shit)', lambda m: m[0][0] + '\u00b7' * 3, w, flags=re.I)


def mel_bank(n):
    m = np.linspace(2595 * np.log10(1 + 80 / 700), 2595 * np.log10(1 + 8000 / 700), n + 2)
    hz = 700 * (10 ** (m / 2595) - 1)
    f = np.fft.rfftfreq(FFT, 1 / RATE)
    return np.array([np.clip(np.minimum((f - a) / (b - a), (c - f) / (c - b)), 0, None) for a, b, c in zip(hz, hz[1:], hz[2:])])


def power(x, cols):
    at = np.linspace(0, len(x) - FFT, cols).astype(int)
    return np.abs(np.fft.rfft(x[at[:, None] + np.arange(FFT)] * np.hanning(FFT), axis=1)) ** 2


def db(p):
    return 10 * np.log10(p + 1e-9)


def load(f):
    return np.frombuffer(f.read_bytes(), '<i2').astype(np.float32) / 32768


def average_shape(x):
    """Average spectrum in 40 mel bands, in dB, with the overall level taken out."""
    s = db(power(x, 1500) @ mel_bank(40).T.astype(np.float32))
    s = s[s.mean(1) > np.percentile(s.mean(1), 40)].mean(0)
    return s - s.mean()


def mp3(job):
    src, dst = job
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', src,
                    '-map_metadata', '-1', '-b:a', '48k', dst], check=True)


if __name__ == '__main__':
    src = Path(sys.argv[1])
    room, shapes, jobs = {}, {}, []
    for c in CHAINS:
        files = sorted((src / c).glob('*.pcm'))
        said, gens, rows = None, [], []
        for g, f in enumerate(files):
            x = load(f)
            words = [w for w in json.loads(f.with_suffix('.json').read_text())['words'] if w['type'] != 'spacing']
            spoken = [norm(w['text']) for w in words if w['type'] == 'word']
            said = said or spoken
            flags = kept(said, spoken)
            it = iter(flags)
            # Each word: text, start, end, 1 if it is left over from the original.
            gens.append({'left': sum(flags), 'heard': [
                [polite(w['text']), round(w['start'], 2), round(w['end'], 2), next(it) if w['type'] == 'word' else 0]
                for w in words]})
            s = db(power(x, COLS) @ mel_bank(BANDS).T).T[::-1]
            top = np.percentile(s, 99.5)
            rows.append(np.vstack([np.clip((s - top + 45) / 45, 0, 1) ** 1.3, np.zeros((2, COLS))]))
            shapes[c, g] = average_shape(x)
            jobs.append((f, SITE / c / f'{g:02}.mp3'))
        a = (np.vstack(rows) * 255).astype(np.uint8)
        (SITE / c).mkdir(parents=True, exist_ok=True)
        Image.merge('LA', (Image.new('L', a.shape[::-1]), Image.fromarray(a))).save(SITE / c / 'strata.png', optimize=True)
        room[c] = {'seconds': round(len(load(files[0])) / RATE, 3), 'words': len(said), 'gens': gens}
        print(c, 'words left:', [g['left'] for g in gens], 'of', len(said))
        print('   change per pass, dB:', [round(float(np.sqrt(np.mean((shapes[c, g] - shapes[c, g - 1]) ** 2))), 1) for g in range(1, len(gens))])
    with ThreadPoolExecutor() as ex:
        list(ex.map(mp3, jobs))
    (SITE / 'room.json').write_text(json.dumps(room, separators=(',', ':'), ensure_ascii=False))
    last = min(len(room[c]['gens']) for c in CHAINS) - 1
    for g in (0, 5, 10, 15, 20, 25, last):
        d = lambda a, b: round(float(np.sqrt(np.mean((shapes[a, g] - shapes[b, g]) ** 2))), 1)
        print('gen', g, 'George vs Lily, same model:', d('changer', 'changer-lily'), 'dB; same voice, other model:', d('changer', 'english'), d('changer', 'multilingual'))
