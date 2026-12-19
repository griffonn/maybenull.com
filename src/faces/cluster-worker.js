// Builds the merge tree off the main thread (a few seconds for thousands of faces).
import { buildTree } from './cluster.js';

self.onmessage = ({ data }) => {
  const tree = buildTree(data.emb, data.n, data.dim);
  self.postMessage(tree, [tree.unitOf.buffer, tree.a.buffer, tree.b.buffer, tree.d.buffer]);
};
