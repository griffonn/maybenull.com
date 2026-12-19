// When a JPEG was taken, from its EXIF data (camera photos have it; WhatsApp
// strips it from the photos it sends).

/**
 * @param {Blob} blob
 * @returns {Promise<number|null>} a local-time timestamp, or null
 */
export async function takenAt(blob) {
  const buf = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer());
  try {
    return parseJpeg(buf);
  } catch {
    return null; // truncated or odd file: no date
  }
}

function parseJpeg(v) {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let p = 2;
  while (p + 4 <= v.byteLength) {
    if (v.getUint8(p) !== 0xff) return null;
    const marker = v.getUint8(p + 1);
    const len = v.getUint16(p + 2);
    if (marker === 0xda || marker === 0xd9) return null; // image data starts: no EXIF before it
    if (marker === 0xe1 && v.getUint32(p + 4) === 0x45786966 /* "Exif" */) return parseTiff(v, p + 10);
    p += 2 + len;
  }
  return null;
}

function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949; // "II": little-endian
  const u16 = (o) => v.getUint16(t + o, le);
  const u32 = (o) => v.getUint32(t + o, le);
  const tags = (ifd) => {
    const out = new Map();
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      out.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 });
    }
    return out;
  };
  const ascii = (tag) => {
    if (!tag || tag.type !== 2) return null;
    const off = tag.count > 4 ? u32(tag.at) : tag.at;
    let s = '';
    for (let i = 0; i < tag.count - 1; i++) s += String.fromCharCode(v.getUint8(t + off + i));
    return s;
  };
  const ifd0 = tags(u32(4));
  const exifPtr = ifd0.get(0x8769);
  const exif = exifPtr ? tags(u32(exifPtr.at)) : new Map();
  // DateTimeOriginal, then DateTimeDigitized, then the file's DateTime
  const s = ascii(exif.get(0x9003)) || ascii(exif.get(0x9004)) || ascii(ifd0.get(0x0132));
  const m = s && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s);
  if (!m || m[1] === '0000') return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}
