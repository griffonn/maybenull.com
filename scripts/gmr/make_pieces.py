"""Split the GMR .tflite into pieces that each fit LiteRT.js's 2 GB Wasm heap.

Each piece is a small flatbuffer (graph + tiny inline constants) whose large
constant buffers are "appended" (Buffer.offset/size) right after the graph.
The browser rebuilds each piece by copying byte ranges of the ORIGINAL,
unmodified file (pinned Hugging Face revision) behind the graph.

usage: make_pieces.py ORIGINAL.tflite OUT_DIR SIGNATURE MAX_PIECE_BYTES SOURCE_URL

The site's pieces in public/gmr/ were made with:
  make_pieces.py model.tflite public/gmr inference_with_camera_to_image 150000000 \
    https://huggingface.co/google/gmr-v4/resolve/d035e2875e132e7b82924862c5e05974b041364c/v4_0/tflite/gmr_head/model.tflite

Needs: pip install ai-edge-litert flatbuffers numpy
"""
import hashlib
import json
import math
import mmap
import sys

import flatbuffers
import numpy as np
from ai_edge_litert import schema_py_generated as s

ALIGN = 64
DTYPES = {v: k.lower() for k, v in s.TensorType.__dict__.items() if not k.startswith('_')}


def align(x):
  return (x + ALIGN - 1) // ALIGN * ALIGN


def flatbuffer_size(b):
  m = s.Model.GetRootAs(b, 0)
  start = len(b)
  for i in range(m.BuffersLength()):
    buf = m.Buffers(i)
    if buf.Offset() > 1 and buf.Size() > 0:
      start = min(start, buf.Offset())
  return start


def load(head, signature):
  model = s.ModelT.InitFromPackedBuf(head, 0)
  key = lambda sd: sd.signatureKey.decode() if isinstance(sd.signatureKey, bytes) else sd.signatureKey
  (sig,) = [sd for sd in model.signatureDefs if key(sd) == signature]
  return model, sig


def tensor_info_t(tt, t, name):
  return {'name': name, 'tensor': int(t), 'shape': [int(x) for x in tt.shape],
          'dtype': DTYPES[tt.type]}


def tensor_info(sg, t, name):
  return tensor_info_t(sg.tensors[t], t, name)


def main(src, out_dir, signature, max_chunk, source_url):
  f = open(src, 'rb')
  b = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
  head = bytes(b[:flatbuffer_size(b)])
  model, sig = load(head, signature)
  sg = model.subgraphs[sig.subgraphIndex]
  bufs = model.buffers
  appended = lambda bi: bi and bufs[bi].offset and bufs[bi].offset > 1 and bufs[bi].size > 0

  # Bytes of appended constants each op needs.
  op_bufs = [{int(sg.tensors[t].buffer) for t in op.inputs if t >= 0 and appended(sg.tensors[t].buffer)}
             for op in sg.operators]
  total = sum(bufs[bi].size for bi in set().union(*op_bufs))
  n_chunks = math.ceil(total / max_chunk)
  target = total / n_chunks
  # Contiguous split: cut where the running total passes each multiple of `target`.
  bounds, cur_bytes, done, seen = [0], 0, 0, set()
  for i, ob in enumerate(op_bufs):
    add = sum(bufs[bi].size for bi in ob - seen)
    if done + cur_bytes + add > len(bounds) * target and cur_bytes > 0 and len(bounds) < n_chunks:
      bounds.append(i); done += cur_bytes; cur_bytes, seen = 0, set()
    cur_bytes += add; seen |= ob
  bounds.append(len(sg.operators))

  sig_in = {tm.name.decode(): int(tm.tensorIndex) for tm in sig.inputs}
  sig_out = {tm.name.decode(): int(tm.tensorIndex) for tm in sig.outputs}
  consumers = {}
  for i, op in enumerate(sg.operators):
    for t in op.inputs:
      if t >= 0: consumers.setdefault(int(t), []).append(i)

  sha = hashlib.sha256()
  for i in range(0, len(b), 1 << 26):
    sha.update(b[i:i + (1 << 26)])
  manifest = {'source': {'url': source_url, 'bytes': len(b), 'sha256': sha.hexdigest()},
              'signature': signature, 'align': ALIGN, 'chunks': [],
              'inputs': {k: tensor_info(sg, v, k) for k, v in sig_in.items()},
              'outputs': {k: tensor_info(sg, v, k) for k, v in sig_out.items()}}
  for c in range(len(bounds) - 1):
    a, e = bounds[c], bounds[c + 1]
    model, sig = load(head, signature)
    sg = model.subgraphs[sig.subgraphIndex]
    model.subgraphs = [sg]
    sig.subgraphIndex = 0
    model.signatureDefs = [sig]
    ops = sg.operators[a:e]
    produced = {int(o) for op in ops for o in op.outputs}
    is_const = lambda t: bool(sg.tensors[t].buffer) and (appended(sg.tensors[t].buffer) or model.buffers[sg.tensors[t].buffer].data is not None)
    ins = []
    for op in ops:
      for t in op.inputs:
        t = int(t)
        if t >= 0 and t not in produced and not is_const(t) and t not in ins:
          ins.append(t)
    outs = [t for t in sorted(produced)
            if t in sig_out.values() or any(j >= e for j in consumers.get(t, []))]
    # Keep only the tensors and buffers this piece uses, renumbered. Signature
    # names keep the ORIGINAL tensor ids (in_<t>, out_<t>) so pieces chain up.
    old_tensors = sg.tensors
    used = sorted({int(t) for op in ops for t in list(op.inputs) + list(op.outputs) if t >= 0}
                  | set(ins) | set(outs))
    remap = {old: new for new, old in enumerate(used)}
    sg.tensors = [old_tensors[t] for t in used]
    for op in ops:
      op.inputs = [remap[int(t)] if t >= 0 else -1 for t in op.inputs]
      op.outputs = [remap[int(t)] for t in op.outputs]
      assert op.intermediates is None or len(op.intermediates) == 0
    sg.operators = ops
    sg.inputs = [remap[t] for t in ins]
    sg.outputs = [remap[t] for t in outs]

    def tmap(prefix, ts):
      res = []
      for t in ts:
        x = s.TensorMapT(); x.name = f'{prefix}{t}'; x.tensorIndex = remap[t]; res.append(x)
      return res
    sig.inputs, sig.outputs = tmap('in_', ins), tmap('out_', outs)

    old_buffers = model.buffers
    used_bufs = sorted({t.buffer for t in sg.tensors if t.buffer} | {md.buffer for md in (model.metadata or [])})
    bmap = {old: new for new, old in enumerate(used_bufs, start=1)}
    model.buffers = [s.BufferT()] + [old_buffers[b] for b in used_bufs]
    for t in sg.tensors:
      if t.buffer:
        t.buffer = bmap[t.buffer]
    for md in (model.metadata or []):
      md.buffer = bmap[md.buffer]
    ranges = []  # [src_offset, length, buffer_index]
    for bi, buf in enumerate(model.buffers):
      if buf.offset and buf.offset > 1:
        ranges.append([int(buf.offset), int(buf.size), bi])
    ranges.sort()

    def pack(graph_size):
      pos = align(graph_size)
      for src_off, length, bi in ranges:
        model.buffers[bi].offset = pos
        model.buffers[bi].size = length
        pos = align(pos + length)
      bld = flatbuffers.Builder(1 << 20)
      bld.Finish(model.Pack(bld), file_identifier=b'TFL3')
      return bytes(bld.Output()), pos

    graph, _ = pack(1 << 40)  # placeholder offsets: same field layout, final size
    graph2, total_size = pack(len(graph))
    assert len(graph2) == len(graph), (len(graph2), len(graph))
    # Content hash in the name: browsers may cache old pieces, never mix them up.
    name = f'gmr_part{c}_{hashlib.sha256(graph2).hexdigest()[:8]}.tflite'
    open(f'{out_dir}/{name}', 'wb').write(graph2)
    dst_ranges, pos = [], align(len(graph2))
    for src_off, length, _ in ranges:
      dst_ranges.append([src_off, pos, length]); pos = align(pos + length)
    manifest['chunks'].append({
        'graph': name, 'graphBytes': len(graph2), 'totalBytes': total_size,
        'weightBytes': sum(r[2] for r in dst_ranges), 'ops': [a, e],
        'ranges': dst_ranges,
        'inputs': [tensor_info_t(old_tensors[t], t, f'in_{t}') for t in ins],
        'outputs': [tensor_info_t(old_tensors[t], t, f'out_{t}') for t in outs]})
    print(f'part {c}: ops {a}-{e}, graph {len(graph2)} B, weights {sum(r[2] for r in dst_ranges)/1e6:.1f} MB, '
          f'{len(ranges)} ranges, {len(ins)} in, {len(outs)} out')
  json.dump(manifest, open(f'{out_dir}/manifest.json', 'w'), separators=(',', ':'))


if __name__ == '__main__':
  main(sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5])
