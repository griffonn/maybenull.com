// The LiteRT.js loader calls importScripts(), which throws in module workers.
// Fall back to a synchronous fetch and a global-scope eval, which is what
// importScripts would have done.
const nativeImportScripts =
  typeof self.importScripts === 'function' ? self.importScripts.bind(self) : null;
self.importScripts = (...urls) => {
  for (const url of urls) {
    if (nativeImportScripts) {
      try {
        nativeImportScripts(url);
        continue;
      } catch (e) {
        if (!(e instanceof TypeError)) throw e;
      }
    }
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.send();
    if (xhr.status !== 200) throw new Error(`Could not load ${url} (HTTP ${xhr.status})`);
    (0, eval)(`${xhr.responseText}\n//# sourceURL=${url}`);
  }
};
