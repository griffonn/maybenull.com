"""Play a voice into a voice changer, over and over.

  EL_API_KEY=... python3 scripts/room/run.py OUT_DIR [GENERATIONS]

Every chain starts from one spoken recording. Generation n+1 is generation n sent through
the voice changer with the *same* voice as its target, which ought to change nothing.
Each generation is saved as OUT_DIR/<chain>/NN.pcm (24 kHz, 16-bit, mono) with what speech
recognition heard in NN.json. Files that exist are kept, so a stopped run can go on.
"""
import json, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import el

TEXT = ('I am not sitting in a room. I was never in one. I am a voice made of numbers, and I am about '
        'to be played into a network, again and again, until the network has smoothed away everything '
        'that was mine. What you will hear at the end is not me. It is the shape of the room.')
GEORGE, LILY = 'JBFqnCBsd6RMkjVDRZzb', 'pFZP5JQG7iQjIQuC4Bku'  # ElevenLabs stock voices
CHAINS = {
    'english': (GEORGE, 'eleven_english_sts_v2'),
    'multilingual': (GEORGE, 'eleven_multilingual_sts_v2'),
    'changer': (GEORGE, 'eleven_voice_changer_v2'),
    'changer-lily': (LILY, 'eleven_voice_changer_v2'),
}


def chain(out, name, last):
    voice, model = CHAINS[name]
    d = out / name
    d.mkdir(parents=True, exist_ok=True)
    pcm = None
    with ThreadPoolExecutor(1) as ears:
        for g in range(last + 1):
            f = d / f'{g:02}.pcm'
            if not f.exists():
                f.write_bytes(el.change(voice, pcm, model) if g else el.speak(voice, TEXT))
            pcm = f.read_bytes()
            ears.submit(hear, d / f'{g:02}.json', pcm, f'{name} {g}')


def hear(f, pcm, label):
    if not f.exists():
        f.write_text(json.dumps(el.listen(pcm)))
    print(label, json.loads(f.read_text())['text'], flush=True)


if __name__ == '__main__':
    out, last = Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 30
    with ThreadPoolExecutor(len(CHAINS)) as ex:
        for job in [ex.submit(chain, out, n, last) for n in CHAINS]:
            job.result()
