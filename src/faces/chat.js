// Parse the text file of a WhatsApp "Export chat".
//
// iPhone:   [12/03/2024, 14:23:45] Anna: ‎<attached: 00000012-PHOTO-2024-03-12-14-23-45.jpg>
// Android:  12/03/2024, 14:23 - Anna: IMG-20240312-WA0001.jpg (file attached)
//
// Date order, 12/24-hour time and the words around attachments depend on the
// phone's language, so nothing here relies on English: attachments are found
// by looking for the names of files that are actually in the export.

const MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const HEADER = new RegExp(
  '^[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]*\\[?' +
    '(\\d{1,4})([-/.])\\s?(\\d{1,4})\\2\\s?(\\d{1,4})\\.?,?\\s+' + // date: three numbers, one separator
    '(\\D{0,12}?)' + // words before the time on some phones ("오후", "um")
    '(\\d{1,2})[.:](\\d{2})(?:[.:](\\d{2}))?' + // time
    '(?:\\s*([ap]\\.?\\s?m\\.?))?' + // am/pm
    '(?:\\]\\s?|\\s[-–]\\s|:\\s)', // "] " on iPhone, " - " on Android
  'i',
);
const PM = /p\.?\s?m|오후|午後|下午|م/i;
const AM = /a\.?\s?m|오전|午前|上午|ص/i;

/**
 * @param {string} text  the whole .txt file
 * @param {Set<string>} [mediaNames]  names of the files that came with it
 * @param {string} [groupName]  the chat's name, to spot iPhone group events
 * @returns {{messages: Message[], authors: string[], dateOrder: string}}
 *
 * @typedef {{date: Date|null, author: string|null, text: string, files: string[]}} Message
 */
export function parseChat(text, mediaNames = new Set(), groupName = '') {
  const raw = [];
  for (const line of text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/)) {
    const m = HEADER.exec(line);
    if (m) {
      raw.push({ m, body: line.slice(m[0].length) });
    } else if (raw.length) {
      raw[raw.length - 1].body += '\n' + line;
    }
  }

  const messages = raw.map(({ m, body }) => {
    const split = /^([^\n]{1,80}?): ([\s\S]*)$/.exec(body);
    const author = split ? cleanName(split[1]) : null;
    const rest = split ? split[2] : body;
    const files = attachments(rest, mediaNames);
    const text = files.length ? stripAttachments(rest, files) : clean(rest);
    // iPhone writes group events as if sent by the group, with a direction mark first.
    const marked = !!split && !files.length && /^[\u200e\u200f]/.test(rest);
    return { m, author, files, text, marked };
  });

  const dateOrder = guessDateOrder(messages);
  for (const msg of messages) {
    msg.date = toDate(msg.m, dateOrder);
    delete msg.m;
    if (groupName && msg.marked && msg.author === groupName) msg.author = null;
    delete msg.marked;
  }
  const authors = [...new Set(messages.map((x) => x.author).filter(Boolean))];
  return { messages, authors, dateOrder };
}

function clean(s) {
  return s.replace(MARKS, '').trim();
}

function cleanName(s) {
  return clean(s).replace(/^~\s*/, '');
}

function attachments(body, mediaNames) {
  if (!mediaNames.size) return [];
  const found = [];
  for (const token of body.replace(MARKS, '').split(/[\s<>:"|]+/)) {
    if (token && mediaNames.has(token) && !found.includes(token)) found.push(token);
  }
  return found;
}

function stripAttachments(body, files) {
  let s = body.replace(MARKS, '');
  for (const f of files) {
    const e = f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s
      .replace(new RegExp(`<[^<>\\n]*${e}>`), '') // <attached: NAME>
      .replace(new RegExp(`${e}\\s*\\([^()\\n]*\\)`), '') // NAME (file attached)
      .replace(new RegExp(e), '');
  }
  return s.trim();
}

/** Which of the three date fields is the day, the month and the year. */
function guessDateOrder(messages) {
  const triples = messages.map(({ m }) => [m[1], m[3], m[4]]);
  if (!triples.length) return 'DMY';
  if (triples.some((t) => t[0].length === 4 || +t[0] > 31)) return 'YMD';
  if (triples.some((t) => +t[0] > 12)) return 'DMY';
  if (triples.some((t) => +t[1] > 12)) return 'MDY';

  // Files named after their date (PHOTO-2024-03-12-…, IMG-20240312-WA…) settle it.
  let dmy = 0, mdy = 0;
  for (const { m, files } of messages) {
    for (const f of files) {
      const d = dateFromFileName(f);
      if (!d) continue;
      const [p, q] = [+m[1], +m[3]];
      if (p === d.getDate() && q === d.getMonth() + 1) dmy++;
      if (p === d.getMonth() + 1 && q === d.getDate()) mdy++;
    }
  }
  if (dmy !== mdy) return dmy > mdy ? 'DMY' : 'MDY';

  // Messages are in order, and the day changes more often than the month.
  let c0 = 0, c1 = 0;
  for (let i = 1; i < triples.length; i++) {
    if (triples[i][0] !== triples[i - 1][0]) c0++;
    if (triples[i][1] !== triples[i - 1][1]) c1++;
  }
  if (c0 !== c1) return c0 > c1 ? 'DMY' : 'MDY';
  return 'DMY';
}

function toDate(m, order) {
  let day, month, year;
  if (order === 'YMD') [year, month, day] = [m[1], m[3], m[4]];
  else if (order === 'MDY') [month, day, year] = [m[1], m[3], m[4]];
  else [day, month, year] = [m[1], m[3], m[4]];
  let y = +year;
  if (year.length <= 2) y += 2000;
  let h = +m[6];
  const marker = `${m[5] || ''} ${m[9] || ''}`;
  if (PM.test(marker) && h < 12) h += 12;
  else if (AM.test(marker) && h === 12) h = 0;
  const d = new Date(y, +month - 1, +day, h, +m[7], +(m[8] || 0));
  if (Number.isNaN(d.getTime()) || +month < 1 || +month > 12 || +day < 1 || +day > 31) return null;
  return d;
}

/** The date WhatsApp puts in media file names, if any. */
export function dateFromFileName(name) {
  let m = /(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})/.exec(name); // iPhone
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  m = /(?:IMG|VID|PTT|AUD|STK|DOC)-(\d{4})(\d{2})(\d{2})-WA\d+/i.exec(name); // Android
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  return null;
}

/** A readable chat name from the export's file name. */
export function chatName(fileName) {
  let s = fileName.replace(/^.*[\\/]/, '').replace(/\.(zip|txt)$/i, '');
  s = s.replace(/^(WhatsApp[ -]Chat|Chat de WhatsApp|Conversa do WhatsApp|WhatsApp-Chat)\s*(-|with|mit|con|com|avec|met)?\s*/i, '');
  return s.replace(/^_chat$/, '').trim() || fileName;
}
