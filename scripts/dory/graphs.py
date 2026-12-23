"""Dory2.0 4B as LiteRT graphs: an input block, a looped block and an output block.

The math follows NVIDIA's llama.cpp and vLLM branches, linked from the model card.
Each graph comes in two sizes, 1 token (decoding) and a chunk (reading a prompt)."""
import numpy as np

D = 3072
HV, SV, HK, SK, M = 96, 32, 8, 64, 3  # value heads/size, key heads/size, householder steps
KD, VD = HK * SK, HV * SV
CD = M * VD + (M + 1) * KD  # channels through the causal conv
R = HV // HK
EPS = 1e-5


class Net:
  """`src` gives weights: src.vec(name) -> float32 array, src.mat(writer, name) -> tensor."""

  def __init__(self, w, src, types, steps, ctx):
    self.w, self.src, self.types, self.T, self.N = w, src, types, steps, ctx

  def fc(self, x, name):
    return self.w.fc(x, self.src.mat(self.w, name + '.weight'))

  def rms(self, x, weight):
    w = self.w
    return w.mul(w.mul(x, w.rsqrt(w.add(w.mean(w.square(x)), EPS))), weight)

  def softplus(self, x):
    # log(1 + e^x) = -log(sigmoid(-x))
    w = self.w
    return w.mul(w.log(w.sigmoid(w.mul(x, -1.0))), -1.0)

  def split_cond(self, c, sizes):
    out, at = [], 0
    for n in sizes:
      out.append(self.w.slice(c, [0, 0, 0, at], [1, 1, 1, n])); at += n
    return out

  def layer(self, i, x, cond=None):
    w, p, res = self.w, f'model.layers.{i}.', x
    x = self.rms(x, self.src.vec(p + 'norm.weight'))
    if cond is not None:
      scale, shift, gate, adapter = self.split_cond(cond, [D, D, D, 256])
      x = w.add(w.mul(x, scale), shift)
      q = p + 'loop_conditioning.'
      x = w.add(x, self.fc(w.mul(self.fc(x, q + 'down_proj'), adapter), q + 'up_proj'))
    m, kind = p + 'mixer.', self.types[i]
    if kind == 'mlp':
      h = w.relu(self.fc(x, m + 'up_proj'))
      x = self.fc(w.square(h), m + 'down_proj')
    elif kind == 'full_attention':
      x = self.attention(i, m, x)
    else:
      x = self.gdp(i, m, x)
    if cond is not None:
      x = w.mul(x, gate)
    return w.add(res, x)

  def attention(self, i, m, x):
    """Grouped-query attention, no position encoding. The 3 query heads of a key
    head are laid out as extra rows, so keys and values are never repeated. The
    cache is read-only here; the page copies the new keys and values into it."""
    w, T, N = self.w, self.T, self.N
    q = w.transpose(w.reshape(self.fc(x, m + 'q_proj'), [1, T, 24, 128]), [0, 2, 1, 3])
    q = w.mul(w.reshape(q, [1, 8, 3 * T, 128]), 128 ** -0.5)
    k = w.transpose(w.reshape(self.fc(x, m + 'k_proj'), [1, T, 8, 128]), [0, 2, 1, 3])
    v = w.transpose(w.reshape(self.fc(x, m + 'v_proj'), [1, T, 8, 128]), [0, 2, 1, 3])
    kc, vc = w.input(f'k{i}', [1, 8, N, 128]), w.input(f'v{i}', [1, 8, N, 128])
    w.output(f'k{i}', k); w.output(f'v{i}', v)
    a = w.concat([w.matmul(q, kc, adj_y=True), w.matmul(q, k, adj_y=True)], 3)
    a = w.softmax(w.add(a, self.mask))
    old = w.matmul(w.slice(a, [0, 0, 0, 0], [1, 8, 3 * T, N]), vc)
    new = w.matmul(w.slice(a, [0, 0, 0, N], [1, 8, 3 * T, T]), v)
    o = w.reshape(w.add(old, new), [1, 24, T, 128])
    return self.fc(w.reshape(w.transpose(o, [0, 2, 1, 3]), [1, 1, T, D]), m + 'o_proj')

  def gdp(self, i, m, x):
    """Gated DeltaProduct: M delta-rule writes per token into a per-head matrix
    state S, one decay per token, one read. All n = M*T writes of a chunk are
    solved at once: (I + L) W = rhs, with L strictly lower triangular."""
    w, T, src = self.w, self.T, self.src
    n = M * T
    conv0, s0 = w.input(f'c{i}', [1, 1, 3, CD]), w.input(f's{i}', [1, HK, R * SV, SK])
    mix = w.concat([self.fc(x, m + a + '_proj') for a in 'vkq'], 3)
    mix = w.concat([conv0, mix], 2)
    w.output(f'c{i}', w.slice(mix, [0, 0, T, 0], [1, 1, 3, CD]))
    mix = w.silu(w.depthwise(mix, src.vec(m + 'conv1d.weight').reshape(CD, 4).T))
    part = lambda at, size, shape: w.transpose(w.reshape(w.slice(mix, [0, 0, 0, at], [1, 1, T, size]), shape), [0, 2, 1, 3])
    unit = lambda a: w.mul(a, w.rsqrt(w.add(w.sum(w.square(a)), 1e-6)))
    v = part(0, M * VD, [1, n, HV, SV])                     # [1, HV, n, SV]
    k = unit(part(M * VD, M * KD, [1, n, HK, SK]))          # [1, HK, n, SK]
    q = w.mul(unit(part(M * (VD + KD), KD, [1, T, HK, SK])), SK ** -0.5)
    per_head = lambda a, r: w.reshape(w.transpose(w.reshape(a, [HK, r, R, SV]), [0, 2, 1, 3]), [1, HV, r, SV])
    rep = lambda a, r: w.reshape(w.tile(w.reshape(a, [1, HK, 1, r * n]), [1, 1, R, 1]), [1, HV, r, n])

    # decay: total up to each token, per value head
    g = w.add(self.fc(x, m + 'a_proj'), src.vec(m + 'dt_bias'))
    g = w.mul(self.softplus(g), np.exp(src.vec(m + 'A_log')))
    g = w.transpose(g, [0, 3, 1, 2])                        # [1, HV, 1, T]
    tok = np.arange(n) // M
    if T == 1:
      ct, cn = w.reshape(g, [1, HV, 1, 1]), None
    else:
      ct = w.matmul(g, w.const(np.triu(np.ones((T, T)))[None, None]))
      cn = w.matmul(g, w.const((np.arange(T)[:, None] <= tok[None]).astype(np.float32)[None, None]))
    beta = w.sigmoid(self.fc(x, m + 'b_proj'))
    beta = w.transpose(w.reshape(beta, [1, 1, n, HV]), [0, 3, 2, 1])  # [1, HV, n, 1]
    decay = lambda a: w.exp(w.mul(a, -1.0))

    lower = np.tril(np.ones((n, n)), -1)
    # (the GPU delegate rejects an op that reads one tensor twice, so no k @ k)
    kk = rep(w.matmul(k, w.transpose(k, [0, 1, 3, 2])), n)
    if T == 1:
      L = w.mul(w.mul(beta, kk), lower[None, None])
      from0 = decay(ct)
    else:
      col = w.reshape(cn, [1, HV, n, 1])
      # clamp: the masked half would overflow to inf, and inf * 0 is NaN
      e = w.exp(w.minimum(w.sub(cn, col), 0.0))
      L = w.mul(w.mul(w.mul(beta, kk), e), lower[None, None])
      from0 = decay(col)
    ks = per_head(w.matmul(k, s0, adj_y=True), n)
    rhs = w.mul(beta, w.sub(v, w.mul(from0, ks)))
    # Invert I + L by doubling diagonal blocks. Every intermediate is a block of
    # the true inverse, so nothing blows up (a power series in L would).
    X, size = None, 1
    while size < n:
      a = np.arange(n)
      sel = ((a[:, None] // (2 * size) == a[None] // (2 * size)) & (a[:, None] // size % 2 == 1) & (a[None] // size % 2 == 0))
      C = w.mul(L, sel[None, None].astype(np.float32))
      X = w.sub(np.eye(n)[None, None], C) if X is None else w.sub(X, w.matmul(w.matmul(X, C), X))
      size *= 2
    W = w.matmul(X, rhs)                                    # [1, HV, n, SV]

    qk = rep(w.matmul(q, k, adj_y=True), T)
    qs = per_head(w.matmul(q, s0, adj_y=True), T)
    if T == 1:
      out = w.add(w.mul(from0, qs), w.matmul(qk, W))
      s1, Wd = w.mul(self.per_row(from0), s0), W
    else:
      seen = (tok[None] <= np.arange(T)[:, None]).astype(np.float32)
      row = w.reshape(ct, [1, HV, T, 1])
      e = w.mul(w.exp(w.minimum(w.sub(cn, row), 0.0)), seen[None, None])
      out = w.add(w.mul(decay(row), qs), w.matmul(w.mul(qk, e), W))
      last = w.slice(ct, [0, 0, 0, T - 1], [1, HV, 1, 1])
      s1 = w.mul(self.per_row(decay(last)), s0)
      Wd = w.mul(W, w.exp(w.minimum(w.sub(col, last), 0.0)))
    # [1, HV, n, SV] -> [1, HK, R*SV, n]
    Wd = w.reshape(w.transpose(Wd, [0, 1, 3, 2]), [1, HK, R * SV, n])
    w.output(f's{i}', w.add(s1, w.matmul(Wd, k)))

    out = w.reshape(w.transpose(out, [0, 2, 1, 3]), [1, 1, T, VD])
    out = w.mul(out, w.silu(self.fc(x, m + 'z_proj')))
    o = w.reshape(out, [1, T, HK, VD // HK])
    o = w.mul(o, w.rsqrt(w.add(w.mean(w.square(o)), EPS)))
    out = w.mul(w.reshape(o, [1, 1, T, VD]), src.vec(m + 'norm.weight'))
    return self.fc(out, m + 'out_proj')

  def per_row(self, per_value_head):
    """[1, HV, 1, 1] -> [1, HK, R*SV, 1]: one factor for each row of the state."""
    w = self.w
    return w.reshape(w.tile(per_value_head, [1, 1, 1, SV]), [1, HK, R * SV, 1])

  # --- the three graphs
  def input_block(self, layers):
    w = self.w
    x = w.input('x', [1, 1, self.T, D])
    self.mask = w.input('mask', [1, 1, 3 * self.T, self.N + self.T])
    for i in layers:
      x = self.layer(i, x)
    w.output('x', x)

  def loop_block(self, layers):
    """One pass of the shared block. `seam` = [use loop input as is (1 or 0),
    norm scale, shift, input mix, exit gate]; rows of `cond` are the layers."""
    w, src = self.w, self.src
    state, h = w.input('state', [1, 1, self.T, D]), w.input('h', [1, 1, self.T, D])
    self.mask = w.input('mask', [1, 1, 3 * self.T, self.N + self.T])
    seam, cond = w.input('seam', [1, 1, 1, 5 * D]), w.input('cond', [1, 1, len(layers), 3 * D + 256])
    direct, scale, shift, mix, leave = self.split_cond(seam, [D] * 5)
    li = w.add(state, h)
    x = w.add(w.mul(self.rms(li, src.vec('model.loop_seam.entry_norm.weight')), scale), shift)
    x = w.add(w.add(x, w.mul(h, mix)), w.mul(li, direct))
    for n, i in enumerate(layers):
      x = self.layer(i, x, w.slice(cond, [0, 0, n, 0], [1, 1, 1, 3 * D + 256]))
    u = w.sigmoid(w.add(self.fc(li, 'model.state_update.proj'), src.vec('model.state_update.proj.bias')))
    u = w.mul(u, np.log1p(np.exp(src.vec('model.state_update.base_alpha_raw'))))
    w.output('state', w.add(state, w.mul(w.mul(u, leave), w.sub(x, state))))

  def output_block(self, layers):
    w = self.w
    x = w.input('state', [1, 1, self.T, D])
    self.mask = w.input('mask', [1, 1, 3 * self.T, self.N + self.T])
    cond = w.input('cond', [1, 1, len(layers), 3 * D + 256])
    for n, i in enumerate(layers):
      x = self.layer(i, x, w.slice(cond, [0, 0, n, 0], [1, 1, 1, 3 * D + 256]))
    x = w.slice(x, [0, 0, self.T - 1, 0], [1, 1, 1, D])
    w.output('logits', self.fc(self.rms(x, self.src.vec('model.norm_f.weight')), 'lm_head'))
