"""Trains the network of /airtight/ on positions from selfplay.mjs, with numpy.

  python scripts/airtight/train.py mind.json data.f32.* [--from old.json]
  python scripts/airtight/train.py --export mind.json public/airtight/mind.tflite

The network: 71 numbers about a station (77 in Airtight Classic; INPUTS=77), 16 hidden units, and one number out: how many
points (in twenties) that player will still make. --export needs flatbuffers and ai-edge-litert.
"""
import json, os, sys, time
import numpy as np

HIDDEN = tuple(int(n) for n in os.environ.get('HIDDEN', '16').split(',') if n)  # HIDDEN= is a linear model

COLUMNS = 79  # game, target, and FEATURES of src/airtight/features.js
INPUTS = int(os.environ.get('INPUTS', 71))  # how many of them this mode's network gets


def train(out, files, start=None, minutes=float(os.environ.get('MINUTES', 0.8))):
  rows = np.concatenate([np.fromfile(f, np.float32).reshape(-1, COLUMNS)[:, :INPUTS + 2] for f in files])
  # Whole games are held out: positions of one game are too much alike.
  test = rows[:, 0] % 20 == 0
  x, y, tx, ty = rows[~test, 2:], rows[~test, 1], rows[test, 2:], rows[test, 1]
  rng = np.random.default_rng(1)
  sizes = (x.shape[1], *HIDDEN, 1)
  if start:
    p = [np.array(l[k], np.float32) for l in json.load(open(start))['layers'] for k in 'wb']
  else:
    p = [a for n, m in zip(sizes[1:], sizes) for a in (rng.normal(0, np.sqrt(2 / m), (n, m)).astype(np.float32), np.zeros(n, np.float32))]
    p[-2] *= 0.1
  m1, m2, step = [np.zeros_like(a) for a in p], [np.zeros_like(a) for a in p], 0

  def forward(q, a):
    acts = [a]
    for i in range(0, len(q), 2):
      a = a @ q[i].T + q[i + 1]
      if i < len(q) - 2: a = np.maximum(a, 0)
      acts.append(a)
    return acts

  loss = lambda q: float(np.mean((forward(q, tx)[-1][:, 0] - ty) ** 2)) * 400
  print(f'{len(x)} positions, {len(tx)} held out. Guessing the average: {ty.std() ** 2 * 400:.1f}. Before: {loss(p):.1f}')
  best, keep, t0, epoch = 1e9, None, time.time(), 0
  while (part := (time.time() - t0) / (minutes * 60)) < 1:
    order = rng.permutation(len(x))
    for at in range(0, len(x) - 511, 512):
      lr = 1.5e-3 * (1 - min(1, (time.time() - t0) / (minutes * 60))) + 2e-5
      i = order[at:at + 512]
      acts = forward(p, x[i])
      d = (acts[-1] - y[i, None]) * (2 / len(i))
      grads = []
      for k in range(len(p) - 2, -1, -2):
        a = acts[k // 2]
        grads += [d.sum(0), d.T @ a + 1e-5 * p[k]]
        d = (d @ p[k]) * (a > 0)
      step += 1
      for a, g, u, v in zip(p, grads[::-1], m1, m2):
        u += 0.1 * (g - u); v += 0.001 * (g * g - v)
        a -= lr * (u / (1 - 0.9 ** step)) / (np.sqrt(v / (1 - 0.999 ** step)) + 1e-8)
    epoch += 1
    if (now := loss(p)) < best: best, keep = now, [a.copy() for a in p]
  print(f'{epoch} epochs. Mean squared error on held-out games: {best:.1f} (points squared)')
  layers = [{'w': np.round(keep[i], 5).tolist(), 'b': np.round(keep[i + 1], 5).tolist()} for i in range(0, len(keep), 2)]
  json.dump({'layers': layers}, open(out, 'w'))


def export(mind, out, batch=128):
  sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../dory'))
  from tfl import Writer
  layers = json.load(open(mind))['layers']
  w = Writer()
  w.graph('judge')
  a = w.input('positions', [batch, len(layers[0]['w'][0])])
  for i, l in enumerate(layers):
    a = w.add(w.fc(a, w.const(np.array(l['w'], np.float32))), w.const(np.array(l['b'], np.float32)[None]))
    if i < len(layers) - 1: a = w.relu(a)
  w.output('points', a)
  data = w.finish()
  os.makedirs(os.path.dirname(out), exist_ok=True)
  open(out, 'wb').write(data)
  # The file has to give the same answers as the numbers it came from.
  from ai_edge_litert.interpreter import Interpreter
  run = Interpreter(model_content=data)
  run.allocate_tensors()
  x = np.random.default_rng(0).random((batch, len(layers[0]['w'][0])), np.float32)
  run.set_tensor(run.get_input_details()[0]['index'], x)
  run.invoke()
  got, want = run.get_tensor(run.get_output_details()[0]['index']), x
  for i, l in enumerate(layers):
    want = want @ np.array(l['w'], np.float32).T + np.array(l['b'], np.float32)
    if i < len(layers) - 1: want = np.maximum(want, 0)
  print(f'{out}: {len(data)} bytes, largest difference from numpy {np.abs(got - want).max():.1e}')
  assert np.abs(got - want).max() < 1e-4


args = sys.argv[1:]
if args[0] == '--export': export(args[1], args[2])
else:
  start = args[args.index('--from') + 1] if '--from' in args else None
  train(args[0], [a for a in args[1:] if a != '--from' and a != start], start)
