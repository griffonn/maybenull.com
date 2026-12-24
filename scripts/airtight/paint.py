"""Paint one picture for Airtight with Nano Banana 3, under a hard spending cap.

  python3 scripts/airtight/paint.py garden-1 "what is in the picture" [--aspect 3:2] [--out folder]
  python3 scripts/airtight/paint.py --spent

The API key comes from the environment variable GAI_API_KEY and is never printed. In a cloud session, don't also
save it as a network secret with the header Authorization: Google refuses a request that carries both. Every request is
written to paint-ledger.jsonl before it is sent. Commit that file: it is what keeps the cap honest.
"""
import argparse, base64, fcntl, json, os, sys, time, urllib.error, urllib.request
from pathlib import Path

MODEL = 'gemini-nano-banana-3'
URL = f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent'
CAP = 7.00   # dollars in all, below the budget of 30 NIS
EACH = 0.04  # booked per picture; the list price for 1K is a little lower
LEDGER = Path(__file__).with_name('paint-ledger.jsonl')
ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '1:4', '4:1']
STYLE = ('Original artwork for a board game about building a second-hand space station. '
         'Seen from directly above, no perspective. A few big, clear shapes, readable when tiny. '
         'No people, no text, no numbers, no logos, no border.')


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


def paint(name, prompt, aspect='1:1'):
    key = os.environ.get('GAI_API_KEY') or sys.exit('GAI_API_KEY is not set.')
    body = json.dumps({'contents': [{'parts': [{'text': f'{prompt}\n\n{STYLE}'}]}],
                       'generationConfig': {'responseModalities': ['IMAGE'],
                                            'imageConfig': {'aspectRatio': aspect, 'imageSize': '1K'}}}).encode()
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
                    kind = part['inlineData']['mimeType'].split('/')[1].replace('jpeg', 'jpg')
                    return base64.b64decode(part['inlineData']['data']), kind
        sys.exit('The model sent no picture. It may still have been billed, so it stays in the ledger.')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('name', nargs='?')
    ap.add_argument('prompt', nargs='?')
    ap.add_argument('--aspect', default='1:1', choices=ASPECTS)
    ap.add_argument('--out', type=Path, default=Path('.'))
    ap.add_argument('--spent', action='store_true')
    a = ap.parse_args()
    if not a.spent:
        if not (a.name and a.prompt):
            ap.error('a name and a prompt are needed')
        a.out.mkdir(parents=True, exist_ok=True)
        picture, kind = paint(a.name, a.prompt, a.aspect)
        path = a.out / f'{a.name}.{kind}'
        path.write_bytes(picture)
        print(path)
    print(f'${book("", 0):.2f} of ${CAP:.2f} booked')
