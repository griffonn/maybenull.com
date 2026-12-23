"""Make the /dory/ graphs, and optionally the quantized weights they run on.

usage: pack.py CHECKPOINT_DIR OUT_DIR [--weights FILE] [--ctx 4096] [--chunk 16]

CHECKPOINT_DIR holds config.json and the .safetensors files of
nvidia/NVIDIA-Nemotron-Labs-Dory2.0-4B-BF16. OUT_DIR gets three small .tflite
graphs without weights, loops.bin (the loop conditioning) and manifest.json, which says where every tensor is in
NVIDIA's files, how to quantize it and where it goes in the packed file. The
page follows the same recipe (src/dory/quantize.js), so FILE is only needed for
testing, or to host the packed weights somewhere.

Needs: pip install ai-edge-litert flatbuffers numpy torch safetensors
"""
import argparse
import hashlib
import json
import pathlib

import numpy as np
import torch

import graphs
import tfl

BLOCK, ALIGN = 32, 64
CLIPS = (1.0, 0.92, 0.84, 0.76)
REPO = 'nvidia/NVIDIA-Nemotron-Labs-Dory2.0-4B-BF16'


class Checkpoint:
  def __init__(self, folder):
    self.at, self.files = {}, []
    for path in sorted(pathlib.Path(folder).glob('*.safetensors')):
      raw = np.memmap(path, np.uint8, 'r')
      n = int(raw[:8].view('<u8')[0])
      self.files.append({'name': path.name, 'bytes': raw.size})
      for name, t in json.loads(bytes(raw[8:8 + n])).items():
        if name != '__metadata__':
          assert t['dtype'] == 'BF16', (name, t['dtype'])
          a, b = t['data_offsets']
          self.at[name] = (len(self.files) - 1, 8 + n + a, b - a, t['shape'], raw)

  def tensor(self, name):
    _, off, length, shape, raw = self.at[name]
    x = torch.frombuffer(bytearray(raw[off:off + length]), dtype=torch.bfloat16)
    return x.float().view(shape)


def quant4(x):
  """Blocks of 32 inputs share a float16 scale; the clip with the least squared
  error wins. Two values per byte, first one in the low bits."""
  rows, cols = x.shape
  b = x.view(rows, cols // BLOCK, BLOCK)
  top = b.abs().amax(-1, keepdim=True)
  best = err = scale = None
  for r in CLIPS:
    s = (top * r / 7).half().float().clamp(min=2 ** -24)
    q = (b / s).round().clamp(-8, 7)
    e = (q * s - b).square().sum(-1, keepdim=True)
    if best is None:
      best, err, scale = q, e, s
    else:
      better = e < err
      best, err, scale = torch.where(better, q, best), torch.where(better, e, err), torch.where(better, s, scale)
  q = best.view(rows, cols).to(torch.int8).numpy().view(np.uint8) & 15
  return (q[:, 0::2] | (q[:, 1::2] << 4)), scale.squeeze(-1).half().numpy()


def scale8(x):
  return (x.abs().amax(-1) / 127).clamp(min=1e-12).numpy()


def quant8(x):
  return (x / torch.from_numpy(scale8(x))[:, None]).round().clamp(-127, 127).to(torch.int8).numpy()


def bits_for(name):
  small = ('loop_conditioning', 'state_update', 'a_proj', 'b_proj')
  return 8 if any(x in name for x in small) else 4


class Source:
  """Hands the graph writer weights that live outside the graph file."""

  def __init__(self, ckpt):
    self.ckpt, self.mats, self.pos = ckpt, {}, 0

  def vec(self, name):
    return self.ckpt.tensor(name).numpy()

  def mat(self, w, name):
    shape = self.ckpt.at[name][3]
    bits = bits_for(name)
    if name not in self.mats:
      length = shape[0] * shape[1] * bits // 8
      scale = np.zeros((shape[0], shape[1] // BLOCK), np.float16) if bits == 4 else scale8(self.ckpt.tensor(name))
      if bits == 4:
        scale.reshape(-1)[:4] = np.frombuffer(np.int64(len(self.mats) + 1).tobytes(), np.float16)  # tells equal shapes apart
      self.mats[name] = {'name': name, 'bits': bits, 'at': self.pos, 'length': length, 'scale': scale}
      self.pos = (self.pos + length + ALIGN - 1) // ALIGN * ALIGN
    m = self.mats[name]
    return w.weight(name, shape, bits, m['scale'], external=(m['at'], m['length']))


def finish(w, src):
  """Move the block scales behind the flatbuffer (Buffer.offset/size)."""
  moved, pos = [], 0
  for m in src.mats.values():
    if m['bits'] == 4:
      key = (m['scale'].dtype.str, m['scale'].tobytes())
      moved.append((w.buffers[w.shared[key]], m))
  size = 1 << 30
  for _ in range(2):
    pos = (size + ALIGN - 1) // ALIGN * ALIGN
    for buf, m in moved:
      buf.data, buf.offset, buf.size = None, pos, m['scale'].nbytes
      m['scaleAt'] = pos
      pos = (pos + m['scale'].nbytes + ALIGN - 1) // ALIGN * ALIGN
    data = w.finish()
    size = len(data)
  return data, pos


def loop_tables(ckpt, parts):
  """The conditioning vectors for every loop count K = 1..4, as float16. For each
  K: K loops of [seam (5*D), then 3*D + 256 per looped layer], then 3*D + 256 per
  output layer. They depend on nothing else, so the page ships them as a table."""
  vec = ckpt.tensor
  def linear(p, x):
    return vec(p + '.weight') @ x + vec(p + '.bias')
  def wave(v):
    a = 100 * v * torch.exp(-np.log(100) * torch.arange(128) / 128)
    return torch.cat([a.cos(), a.sin()])
  def cond(progress, budget):
    p = 'model.loop_conditioner.mlp.'
    return linear(p + '2', torch.nn.functional.silu(linear(p + '0', torch.cat([wave(progress), wave(budget)]))))
  def layer(i, c):
    p = f'model.layers.{i}.loop_conditioning.'
    return torch.cat([1 + linear(p + 'gamma_head', c), linear(p + 'beta_head', c), 1 + linear(p + 'gate_head', c), linear(p + 'adapter_gate', c)])
  def seam(k, c):
    p, one = 'model.loop_seam.', torch.ones(graphs.D)
    leave = linear(p + 'exit_gate', c)
    if k == 0:  # the first loop takes its input as is, and its exit starts open
      return torch.cat([one, 0 * one, 0 * one, 0 * one, 1 + leave])
    return torch.cat([0 * one, 1 + linear(p + 'entry_gamma', c), linear(p + 'entry_beta', c), linear(p + 'input_mix', c), leave])
  rows = []
  for K in range(1, 5):
    conds = [cond((k + 1) / K, K / 4) for k in range(K)]
    for k, c in enumerate(conds):
      rows += [seam(k, c)] + [layer(i, c) for i in parts['loop_block']]
    rows += [layer(i, conds[-1]) for i in parts['output_block']]
  return torch.cat(rows).half().numpy()


def main():
  ap = argparse.ArgumentParser()
  ap.add_argument('checkpoint'); ap.add_argument('out')
  ap.add_argument('--weights'); ap.add_argument('--revision', default='d6a003a0790b0bf3b9b03a3b3f9e452b4b50d5be')
  ap.add_argument('--ctx', type=int, default=4096); ap.add_argument('--chunk', type=int, default=16)
  a = ap.parse_args()
  cfg = json.load(open(f'{a.checkpoint}/config.json'))
  ckpt, types = Checkpoint(a.checkpoint), cfg['layer_types']
  n_in, n_loop = cfg['n_input_layers'], cfg['n_recurrent_layers']
  parts = {'input_block': range(n_in), 'loop_block': range(n_in, n_in + n_loop), 'output_block': range(n_in + n_loop, len(types))}
  out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
  for old in out.glob('*.tflite'):
    old.unlink()

  pos, blocks, tensors = 0, [], []
  def place(length):
    nonlocal pos
    at = pos
    pos = (pos + length + ALIGN - 1) // ALIGN * ALIGN
    return at
  def entry(name, **kw):
    f, off, _, shape, _ = ckpt.at[name]
    tensors.append({'name': name, 'file': f, 'offset': off, 'shape': shape, **kw})

  for part, layers in parts.items():
    src, w = Source(ckpt), tfl.Writer()
    for steps in (1, a.chunk):
      w.graph(f'steps{steps}')
      getattr(graphs.Net(w, src, types, steps, a.ctx), part)(layers)
    data, total = finish(w, src)
    file = f'{part}_{hashlib.sha256(data).hexdigest()[:8]}.tflite'
    (out / file).write_bytes(data)
    base = place(src.pos)
    first = min(m['scaleAt'] for m in src.mats.values() if m['bits'] == 4)
    side = place(total - first)
    for m in src.mats.values():
      extra = {'scaleAt': side + m['scaleAt'] - first} if m['bits'] == 4 else {}
      entry(m['name'], bits=m['bits'], at=base + m['at'], **extra)
    blocks.append({'name': part, 'graph': file, 'layers': [layers[0], layers[-1] + 1],
                   'weights': [base, src.pos], 'scales': [side, total - first], 'scalesAt': first})
    print(part, f'graph {len(data) / 1e6:.2f} MB, weights {src.pos / 1e6:.0f} MB, scales {(total - first) / 1e6:.0f} MB')

  emb = 'model.embed_tokens.weight'
  rows, cols = ckpt.at[emb][3]
  entry(emb, bits=8, at=place(rows * cols), scaleAt=place(rows * 4))
  loops = loop_tables(ckpt, parts)
  (out / 'loops.bin').write_bytes(loops.tobytes())
  layout = json.dumps([a.revision, tensors]).encode()
  json.dump({'key': hashlib.sha256(layout).hexdigest()[:12], 'repo': REPO, 'revision': a.revision, 'files': ckpt.files, 'downloadBytes': sum(int(np.prod(t['shape'])) * 2 for t in tensors), 'ctx': a.ctx, 'chunk': a.chunk, 'types': types,
             'packedBytes': pos, 'blocks': blocks, 'tensors': tensors},
            open(out / 'manifest.json', 'w'), separators=(',', ':'))
  print(f'packed weights: {pos / 1e9:.2f} GB, {len(tensors)} tensors')

  if a.weights:
    f = np.memmap(a.weights, np.uint8, 'w+', shape=(pos,))
    def put(at, x):
      raw = np.ascontiguousarray(x).reshape(-1).view(np.uint8)
      f[at:at + raw.size] = raw
    for t in tensors:
      x = ckpt.tensor(t['name'])
      if t['bits'] == 8:
        put(t['at'], quant8(x))
        if 'scaleAt' in t:
          put(t['scaleAt'], scale8(x))
      else:
        q, s = quant4(x)
        put(t['at'], q); put(t['scaleAt'], s)
    f.flush()


if __name__ == '__main__':
  main()
