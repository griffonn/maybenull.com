// Static server: /nm/ and /lrt/ = this repo's node_modules, /web/ and /gpu-check/ = this folder,
// everything else = the directory you start it from (where real/ is). Sends the cross-origin
// isolation headers the threaded Wasm build needs, and supports range requests.
const http = require('http'), fs = require('fs'), path = require('path');
const nm = path.resolve(__dirname, '../../node_modules'), cwd = process.cwd();
const roots = [['/nm/', nm], ['/lrt/', nm + '/@litertjs/core'], ['/web/', __dirname + '/web'], ['/gpu-check/', __dirname + '/gpu-check'], ['/', cwd]];
const types = { '.js': 'text/javascript', '.html': 'text/html', '.wasm': 'application/wasm', '.json': 'application/json' };
http.createServer((q, s) => {
  let u = path.posix.normalize(decodeURIComponent(q.url.split('?')[0]));
  if (u.endsWith('/')) u += 'index.html';
  const [prefix, root] = roots.find(([p]) => u.startsWith(p)), file = path.join(root, u.slice(prefix.length));
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { s.writeHead(404); return s.end(); }
    const h = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store', 'Content-Type': types[path.extname(file)] || 'application/octet-stream' };
    let a = 0, b = st.size - 1, code = 200;
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
    if (m) { a = +m[1]; if (m[2]) b = +m[2]; code = 206; h['Content-Range'] = `bytes ${a}-${b}/${st.size}`; }
    s.writeHead(code, { ...h, 'Content-Length': b - a + 1 });
    fs.createReadStream(file, { start: a, end: b }).pipe(s);
  });
}).listen(+process.env.PORT || 8123, '127.0.0.1', () => console.log('http://localhost:' + (process.env.PORT || 8123)));
