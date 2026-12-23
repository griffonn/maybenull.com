"""A very small .tflite writer: just the ops the Dory graphs need.

Weights can be left out of the flatbuffer ("external"): the file then only says
at which offset of the weights file each one sits, and LiteRT.js streams them
straight into GPU buffers, past the Wasm heap.
"""
import flatbuffers
import numpy as np
from ai_edge_litert import schema_py_generated as s

B, T = s.BuiltinOperator, s.TensorType
NP = {np.dtype('float32'): T.FLOAT32, np.dtype('float16'): T.FLOAT16, np.dtype('int32'): T.INT32, np.dtype('int8'): T.INT8}
WEIGHTS_GROUP = 'weights'


class Graph:
  def __init__(self, name):
    self.sg = s.SubGraphT()
    self.sg.name, self.sg.tensors, self.sg.operators = name, [], []
    self.ins, self.outs, self.consts = [], [], {}


class Writer:
  """Collects one or more graphs (signatures) that share constants."""

  def __init__(self):
    self.graphs, self.codes, self.buffers = [], {}, [s.BufferT()]
    self.external, self.shared = [], {}

  def graph(self, name):
    self.g = Graph(name)
    self.graphs.append(self.g)

  # --- tensors
  def _tensor(self, shape, dtype=T.FLOAT32, buffer=0, name=None):
    t = s.TensorT()
    t.shape, t.type, t.buffer = [int(x) for x in shape], dtype, buffer
    t.name = name or f't{len(self.g.sg.tensors)}'
    self.g.sg.tensors.append(t)
    return len(self.g.sg.tensors) - 1

  def shape(self, t):
    return list(self.g.sg.tensors[t].shape)

  def input(self, name, shape):
    t = self._tensor(shape, name=name)
    self.g.ins.append((name, t))
    return t

  def output(self, name, t):
    self.g.outs.append((name, t))

  def _buffer(self, data):
    key = (data.dtype.str, data.tobytes())
    if key not in self.shared:
      b = s.BufferT()
      b.data = np.frombuffer(data.tobytes(), np.uint8)
      self.buffers.append(b)
      self.shared[key] = len(self.buffers) - 1
    return self.shared[key]

  def const(self, a, dtype=np.float32):
    a = np.asarray(a, dtype)
    key = (a.dtype.str, a.shape, a.tobytes())
    if key not in self.g.consts:
      self.g.consts[key] = self._tensor(a.shape, NP[a.dtype], self._buffer(a))
    return self.g.consts[key]

  def weight(self, name, shape, bits, scale, data=None, external=None):
    """A quantized [out, in] matrix. bits=4: `scale` is float16 [out, in/32].
    bits=8: `scale` is float32 [out]. `external` = (offset, length)."""
    t = self._tensor(shape, T.INT4 if bits == 4 else T.INT8, name=name)
    q = s.QuantizationParametersT()
    if bits == 4:
      d = s.BlockwiseQuantizationT()
      d.scales = self._tensor(scale.shape, T.FLOAT16, self._buffer(scale), name + '.scale')
      d.blockSize = shape[1] // scale.shape[1]
      d.zeroPoints = -1
      q.detailsType, q.details = s.QuantizationDetails.BlockwiseQuantization, d
    else:
      q.scale, q.zeroPoint, q.quantizedDimension = np.asarray(scale, np.float32), np.zeros(len(scale), np.int64), 0
    self.g.sg.tensors[t].quantization = q
    if external:
      if external not in self.external:
        self.external.append(external)
      self.g.sg.tensors[t].externalBuffer = self.external.index(external) + 1
    else:
      self.g.sg.tensors[t].buffer = self._buffer(data)
    return t

  # --- ops
  def op(self, code, inputs, out_shape, opt_type=0, options=None, version=1, n_out=1):
    o = s.OperatorT()
    o.opcodeIndex = self.codes.setdefault((code, version), len(self.codes))
    o.inputs = [int(i) for i in inputs]
    shapes = [out_shape] if n_out == 1 else out_shape
    o.outputs = [self._tensor(x) for x in shapes]
    o.builtinOptionsType, o.builtinOptions = opt_type, options
    self.g.sg.operators.append(o)
    return o.outputs[0] if n_out == 1 else o.outputs

  def _bin(self, code, a, b, kind, opts):
    a, b = (x if isinstance(x, (int, np.integer)) else self.const(x) for x in (a, b))
    return self.op(code, [a, b], np.broadcast_shapes(self.shape(a), self.shape(b)), kind, opts)

  def add(self, a, b): return self._bin(B.ADD, a, b, s.BuiltinOptions.AddOptions, s.AddOptionsT())
  def sub(self, a, b): return self._bin(B.SUB, a, b, s.BuiltinOptions.SubOptions, s.SubOptionsT())
  def mul(self, a, b): return self._bin(B.MUL, a, b, s.BuiltinOptions.MulOptions, s.MulOptionsT())
  def minimum(self, a, b): return self._bin(B.MINIMUM, a, b, s.BuiltinOptions.MaximumMinimumOptions, s.MaximumMinimumOptionsT())
  def _un(self, code, a, kind=0, opts=None): return self.op(code, [a], self.shape(a), kind, opts)
  def exp(self, a): return self._un(B.EXP, a, s.BuiltinOptions.ExpOptions, s.ExpOptionsT())
  def log(self, a): return self._un(B.LOG, a)
  def relu(self, a): return self._un(B.RELU, a)
  def sigmoid(self, a): return self._un(B.LOGISTIC, a)
  def rsqrt(self, a): return self._un(B.RSQRT, a)
  def square(self, a): return self._un(B.SQUARE, a, s.BuiltinOptions.SquareOptions, s.SquareOptionsT())
  def silu(self, a): return self.mul(a, self.sigmoid(a))

  def softmax(self, a):
    o = s.SoftmaxOptionsT(); o.beta = 1.0
    return self._un(B.SOFTMAX, a, s.BuiltinOptions.SoftmaxOptions, o)

  def reduce(self, code, a, axis=3):
    o = s.ReducerOptionsT(); o.keepDims = True
    shape = self.shape(a); shape[axis] = 1
    return self.op(code, [a, self.const([axis], np.int32)], shape, s.BuiltinOptions.ReducerOptions, o)

  def mean(self, a): return self.reduce(B.MEAN, a)
  def sum(self, a): return self.reduce(B.SUM, a)

  def reshape(self, a, shape):
    o = s.ReshapeOptionsT(); o.newShape = [int(x) for x in shape]
    return self.op(B.RESHAPE, [a, self.const(shape, np.int32)], shape, s.BuiltinOptions.ReshapeOptions, o)

  def transpose(self, a, perm):
    sh = self.shape(a)
    return self.op(B.TRANSPOSE, [a, self.const(perm, np.int32)], [sh[p] for p in perm], s.BuiltinOptions.TransposeOptions, s.TransposeOptionsT())

  def concat(self, xs, axis):
    o = s.ConcatenationOptionsT(); o.axis = axis
    shape = self.shape(xs[0]); shape[axis] = sum(self.shape(x)[axis] for x in xs)
    return self.op(B.CONCATENATION, xs, shape, s.BuiltinOptions.ConcatenationOptions, o)

  def slice(self, a, begin, size):
    return self.op(B.SLICE, [a, self.const(begin, np.int32), self.const(size, np.int32)], size, s.BuiltinOptions.SliceOptions, s.SliceOptionsT())

  def tile(self, a, reps):
    return self.op(B.TILE, [a, self.const(reps, np.int32)], [x * r for x, r in zip(self.shape(a), reps)], s.BuiltinOptions.TileOptions, s.TileOptionsT())

  def matmul(self, a, b, adj_y=False):
    o = s.BatchMatMulOptionsT(); o.adjX, o.adjY = False, adj_y
    sa, sb = self.shape(a), self.shape(b)
    return self.op(B.BATCH_MATMUL, [a, b], sa[:-1] + [sb[-2] if adj_y else sb[-1]], s.BuiltinOptions.BatchMatMulOptions, o)

  def fc(self, a, w):
    o = s.FullyConnectedOptionsT(); o.keepNumDims = True
    return self.op(B.FULLY_CONNECTED, [a, w, -1], self.shape(a)[:-1] + [self.shape(w)[0]], s.BuiltinOptions.FullyConnectedOptions, o, version=5)

  def depthwise(self, a, kernel):
    """Causal conv along axis 2 of [1, 1, time, channels]; kernel is [k, channels]."""
    o = s.DepthwiseConv2DOptionsT()
    o.padding, o.strideW, o.strideH, o.depthMultiplier = s.Padding.VALID, 1, 1, 1
    k, c = kernel.shape
    shape = self.shape(a); shape[2] -= k - 1
    return self.op(B.DEPTHWISE_CONV_2D, [a, self.const(kernel[None, None]), self.const(np.zeros(c))], shape, s.BuiltinOptions.DepthwiseConv2DOptions, o)

  # --- file
  def finish(self):
    m = s.ModelT()
    m.version, m.description, m.buffers = 3, 'dory', self.buffers
    m.operatorCodes = []
    for (code, version) in self.codes:
      c = s.OperatorCodeT()
      c.builtinCode, c.deprecatedBuiltinCode, c.version = code, min(code, 127), version
      m.operatorCodes.append(c)
    m.subgraphs, m.signatureDefs = [], []
    for i, g in enumerate(self.graphs):
      g.sg.inputs, g.sg.outputs = [t for _, t in g.ins], [t for _, t in g.outs]
      sig = s.SignatureDefT()
      sig.signatureKey, sig.subgraphIndex = g.sg.name, i
      def maps(pairs):
        res = []
        for n, t in pairs:
          x = s.TensorMapT(); x.name, x.tensorIndex = n, t; res.append(x)
        return res
      sig.inputs, sig.outputs = maps(g.ins), maps(g.outs)
      m.subgraphs.append(g.sg); m.signatureDefs.append(sig)
    if self.external:
      grp = s.ExternalBufferGroupT(); grp.name = WEIGHTS_GROUP
      m.externalBufferGroups, m.externalBuffers = [grp], []
      for i, (off, length) in enumerate(self.external):
        e = s.ExternalBufferT()
        e.id, e.group, e.offset, e.length, e.packing = i + 1, 0, off, length, 'unpacked'
        m.externalBuffers.append(e)
    b = flatbuffers.Builder(1 << 20)
    b.Finish(m.Pack(b), file_identifier=b'TFL3')
    return bytes(b.Output())
