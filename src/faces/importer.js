// Turn what the user dropped or picked (export .zip files, an unzipped export
// folder, loose photos) into chats and photos. Zip files are read in place:
// only the chat text is decompressed up front; each photo is read when needed.

import { BlobReader, BlobWriter, TextWriter, ZipReader, configure } from '@zip.js/zip.js/lib/zip-native.js';
import { chatName, dateFromFileName, parseChat } from './chat.js';

configure({ useWebWorkers: false });

const IMAGE = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;
const STICKER = /STICKER|^STK-/i;
const VIDEO = /\.(mp4|mov|3gp|mkv|webm|avi)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif' };

const baseName = (p) => p.replace(/^.*[\\/]/, '');
const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

/**
 * A file inside an export.
 * @typedef {{path: string, name: string, size: number, blob: () => Promise<Blob>}} Entry
 */

/** Files from an <input>, or from a drop (folders included), grouped into sources. */
export async function collectFiles(dataTransfer, fileList) {
  const files = [];
  if (dataTransfer?.items?.length && dataTransfer.items[0].webkitGetAsEntry) {
    const roots = [...dataTransfer.items].map((it) => it.webkitGetAsEntry()).filter(Boolean);
    for (const root of roots) await walk(root, '', files);
  } else {
    for (const f of fileList || dataTransfer?.files || []) files.push({ file: f, path: f.webkitRelativePath || f.name });
  }
  return files;
}

async function walk(entry, prefix, out) {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ file, path: prefix + entry.name });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const e of batch) await walk(e, `${prefix}${entry.name}/`, out);
    }
  }
}

/**
 * @param {{file: File, path: string}[]} files
 * @returns {Promise<{label: string, key: string, entries: Entry[]}[]>}
 *   one source per zip, and one per folder of loose files
 */
export async function openSources(files) {
  const sources = [];
  const loose = new Map();
  for (const { file, path } of files) {
    if (/\.zip$/i.test(file.name)) {
      const reader = new ZipReader(new BlobReader(file));
      let zipEntries;
      try {
        zipEntries = await reader.getEntries();
      } catch (e) {
        throw new Error(`${file.name} isn't a zip file this page can read (${e.message})`);
      }
      const entries = zipEntries
        .filter((e) => !e.directory && !/(^|\/)__MACOSX\//.test(e.filename) && !baseName(e.filename).startsWith('._'))
        .map((e) => ({
          path: e.filename,
          name: baseName(e.filename),
          size: e.uncompressedSize,
          blob: () => e.getData(new BlobWriter(mimeOf(e.filename))),
          text: () => e.getData(new TextWriter('utf-8')),
        }));
      sources.push({ label: file.name, key: `${file.name}:${file.size}`, entries });
    } else {
      const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (!loose.has(dir)) loose.set(dir, []);
      loose.get(dir).push({
        path,
        name: file.name,
        size: file.size,
        modified: file.lastModified,
        blob: async () => file,
        text: () => file.text(),
      });
    }
  }
  for (const [dir, entries] of loose) {
    const label = dir ? baseName(dir) : entries.length === 1 ? entries[0].name : 'photos you picked';
    sources.push({ label, key: `${dir}|${entries.length}|${entries.reduce((n, e) => n + e.size, 0)}`, entries });
  }
  return sources;
}

/**
 * Read one source: find the chat text, parse it, and tie each photo to the
 * message that sent it.
 * @returns {Promise<{chat: object|null, photos: object[], skipped: {videos:number, stickers:number}}>}
 */
export async function readSource(source) {
  const images = source.entries.filter((e) => IMAGE.test(e.name) && !STICKER.test(e.name));
  const skipped = {
    videos: source.entries.filter((e) => VIDEO.test(e.name)).length,
    stickers: source.entries.filter((e) => IMAGE.test(e.name) && STICKER.test(e.name)).length,
  };
  const mediaNames = new Set(source.entries.map((e) => e.name));

  // The chat is the .txt that parses into the most messages (people send .txt files too).
  let best = null;
  for (const e of source.entries.filter((x) => /\.txt$/i.test(x.name) && x.size < 200e6)) {
    const parsed = parseChat(await e.text(), mediaNames, chatName(source.label.endsWith('.zip') ? source.label : e.name));
    if (parsed.messages.length && (!best || parsed.messages.length > best.parsed.messages.length)) best = { e, parsed };
  }

  const photos = [];
  const linked = new Set();
  let chat = null;
  if (best) {
    const byName = new Map();
    for (const e of images) if (!byName.has(e.name)) byName.set(e.name, e);
    const name = chatName(source.label.endsWith('.zip') ? source.label : best.e.name);
    chat = { name, label: source.label, messages: best.parsed.messages, authors: best.parsed.authors };
    best.parsed.messages.forEach((m, i) => {
      for (const f of m.files) {
        const entry = byName.get(f);
        if (!entry || linked.has(entry)) continue;
        linked.add(entry);
        photos.push({ entry, msgIndex: i, sender: m.author, date: m.date || dateFromFileName(f), caption: m.text });
      }
    });
  }
  // Photos the chat text doesn't mention, or no chat text at all (photos picked
  // from a gallery, where several can share a name like "image.jpg").
  for (const entry of images) {
    if (linked.has(entry)) continue;
    photos.push({ entry, msgIndex: -1, sender: null, date: dateFromFileName(entry.name), fallbackDate: fileDate(entry), caption: '' });
  }
  return { chat, photos, skipped };
}

// A file's modification time, unless it is just the moment it was picked
// (phones hand over gallery photos as fresh copies).
function fileDate(entry) {
  if (!entry.modified || Date.now() - entry.modified < 10 * 60 * 1000) return null;
  return new Date(entry.modified);
}
