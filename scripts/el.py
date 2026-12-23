"""Small ElevenLabs client for the pages with made-ahead audio (/room/, /play/). Standard library only.

The API key is read from the EL_API_KEY environment variable when a request is made.
It is only ever sent to api.elevenlabs.io, and never printed or written to a file.
Nothing on the website calls this: the pages play audio files made ahead of time.
"""
import json, os, time, urllib.error, urllib.request, uuid

BASE = 'https://api.elevenlabs.io'
RATE = 24000  # PCM in and out, so no MP3 loss builds up between passes


def call(path, body=None, headers=None, tries=5):
    h = {'xi-api-key': os.environ['EL_API_KEY'], **(headers or {})}
    for i in range(tries):
        try:
            req = urllib.request.Request(BASE + path, data=body, headers=h)
            with urllib.request.urlopen(req, timeout=300) as r:
                return r.read(), dict(r.headers)
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors='replace')[:400]
            if e.code not in (429, 500, 502, 503) or i == tries - 1:
                raise SystemExit(f'{path}: HTTP {e.code} {msg}')
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if i == tries - 1:
                raise SystemExit(f'{path}: {e}')
        time.sleep(3 * 2**i)


def multipart(fields, name, filename, data, mime):
    b = uuid.uuid4().hex
    out = b''
    for k, v in fields.items():
        out += f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    out += (f'--{b}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
            f'Content-Type: {mime}\r\n\r\n').encode() + data + f'\r\n--{b}--\r\n'.encode()
    return out, {'Content-Type': f'multipart/form-data; boundary={b}'}


def wav(pcm, rate=RATE):
    """Wrap 16-bit mono PCM in a WAV header."""
    n = len(pcm)
    return (b'RIFF' + (36 + n).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little')
            + (1).to_bytes(2, 'little') + (1).to_bytes(2, 'little') + rate.to_bytes(4, 'little')
            + (rate * 2).to_bytes(4, 'little') + (2).to_bytes(2, 'little') + (16).to_bytes(2, 'little')
            + b'data' + n.to_bytes(4, 'little') + pcm)


def speak(voice, text, model='eleven_v4', seed=1969):
    body = json.dumps({'text': text, 'model_id': model, 'seed': seed}).encode()
    return call(f'/v1/text-to-speech/{voice}?output_format=pcm_{RATE}', body, {'Content-Type': 'application/json'})[0]


def dialogue(turns, model, seed=1969):
    """Several voices in one take. turns: [(voice, text), ...]"""
    body = json.dumps({'model_id': model, 'seed': seed, 'inputs': [{'voice_id': v, 'text': t} for v, t in turns]}).encode()
    return call(f'/v1/text-to-dialogue?output_format=pcm_{RATE}', body, {'Content-Type': 'application/json'})[0]


def sound(text, seconds):
    """A sound effect, as MP3."""
    body = json.dumps({'text': text, 'duration_seconds': seconds, 'prompt_influence': 0.5}).encode()
    return call('/v1/sound-generation?output_format=mp3_44100_128', body, {'Content-Type': 'application/json'})[0]


def change(voice, pcm, model, seed=1969, **extra):
    """One pass through the voice changer."""
    body, h = multipart({'model_id': model, 'seed': seed, **extra}, 'audio', 'in.wav', wav(pcm), 'audio/wav')
    return call(f'/v1/voice-changer/{voice}?output_format=pcm_{RATE}', body, h)[0]


def listen(pcm, model='scribe_v3', language='en'):
    """Speech to text, with word times."""
    body, h = multipart({'model_id': model, 'language_code': language, 'temperature': 0, 'seed': 1969},
                        'file', 'in.wav', wav(pcm), 'audio/wav')
    return json.loads(call('/v1/speech-to-text', body, h)[0])
