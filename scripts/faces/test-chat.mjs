// Checks the WhatsApp chat parser on iPhone and Android export lines in a few
// languages and date formats. Run: node scripts/faces/test-chat.mjs
import assert from 'node:assert/strict';
import { parseChat, dateFromFileName, chatName } from '../../src/faces/chat.js';
const iso = (d) => d && `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;

// iPhone, English (UK), 24h, with LRM marks and a caption
let t = `\u200e[02/03/2024, 09:15:01] Family: \u200eMessages and calls are end-to-end encrypted. Only people in this chat can read, listen to, or share them.
[02/03/2024, 09:15:30] Anna Smith: Morning!
Second line
\u200e[13/03/2024, 14:23:45] ~\u202fBob: \u200e<attached: 00000012-PHOTO-2024-03-13-14-23-45.jpg>
[13/03/2024, 14:24:00] \u202a+44 7700 900123\u202c: Nice: very nice
\u200e[14/03/2024, 18:00:00] Anna Smith: Look at this \u200e<attached: 00000013-PHOTO-2024-03-14-18-00-00.jpg>`;
let media = new Set(['00000012-PHOTO-2024-03-13-14-23-45.jpg', '00000013-PHOTO-2024-03-14-18-00-00.jpg']);
let r = parseChat(t, media);
assert.equal(r.messages.length, 5);
assert.equal(r.dateOrder, 'DMY');
assert.equal(r.messages[0].author, 'Family');
assert.equal(r.messages[1].text, 'Morning!\nSecond line');
assert.equal(r.messages[2].author, 'Bob');
assert.deepEqual(r.messages[2].files, ['00000012-PHOTO-2024-03-13-14-23-45.jpg']);
assert.equal(r.messages[2].text, '');
assert.equal(iso(r.messages[2].date), '2024-03-13 14:23');
assert.equal(r.messages[3].author, '+44 7700 900123');
assert.equal(r.messages[3].text, 'Nice: very nice');
assert.equal(r.messages[4].text, 'Look at this');

// Android, US English, 12h with narrow no-break space, ambiguous days (resolved by file names)
t = `3/4/24, 9:05\u202fPM - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them. Tap to learn more.
3/4/24, 9:05\u202fPM - Carol: IMG-20240304-WA0001.jpg (file attached)
Beach day
3/5/24, 12:10\u202fAM - Dave: <Media omitted>
3/5/24, 12:30 PM - Dave: ok`;
media = new Set(['IMG-20240304-WA0001.jpg']);
r = parseChat(t, media);
assert.equal(r.messages.length, 4);
assert.equal(r.messages[0].author, null);
assert.equal(r.dateOrder, 'MDY');
assert.equal(iso(r.messages[1].date), '2024-03-04 21:05');
assert.deepEqual(r.messages[1].files, ['IMG-20240304-WA0001.jpg']);
assert.equal(r.messages[1].text, 'Beach day');
assert.equal(iso(r.messages[2].date), '2024-03-05 00:10');
assert.equal(iso(r.messages[3].date), '2024-03-05 12:30');

// Android, German
t = `12.03.24, 14:23 - Erik: IMG-20240312-WA0007.jpg (Datei angehängt)
12.03.24, 14:24 - Frida: Schön!`;
r = parseChat(t, new Set(['IMG-20240312-WA0007.jpg']));
assert.equal(r.messages.length, 2);
assert.equal(iso(r.messages[0].date), '2024-03-12 14:23');
assert.equal(r.messages[0].text, '');

// Android, Korean (am/pm before the time)
t = `2024. 3. 12. 오후 2:23 - 민수: IMG-20240312-WA0002.jpg (파일 첨부)
2024. 3. 12. 오전 12:05 - 지은: 안녕`;
r = parseChat(t, new Set(['IMG-20240312-WA0002.jpg']));
assert.equal(r.dateOrder, 'YMD');
assert.equal(iso(r.messages[0].date), '2024-03-12 14:23');
assert.equal(iso(r.messages[1].date), '2024-03-12 00:05');
assert.equal(r.messages[0].author, '민수');

// iPhone, Spanish 12h "p. m."
t = `[5/1/24, 3:07:12 p. m.] Lucía: \u200e<adjunto: 00000001-PHOTO-2024-01-05-15-07-12.jpg>`;
r = parseChat(t, new Set(['00000001-PHOTO-2024-01-05-15-07-12.jpg']));
assert.equal(r.dateOrder, 'DMY');
assert.equal(iso(r.messages[0].date), '2024-01-05 15:07');

// ISO dates (some locales)
t = `[2024-01-05, 08:00:00] X: hi`;
assert.equal(iso(parseChat(t).messages[0].date), '2024-01-05 08:00');

assert.equal(iso(dateFromFileName('00000012-PHOTO-2024-03-13-14-23-45.jpg')), '2024-03-13 14:23');
assert.equal(iso(dateFromFileName('IMG-20240312-WA0007.jpg')), '2024-03-12 00:00');
assert.equal(chatName('WhatsApp Chat - Family.zip'), 'Family');
assert.equal(chatName('WhatsApp Chat with Anna Smith.txt'), 'Anna Smith');
assert.equal(chatName('WhatsApp-Chat mit Erik.zip'), 'Erik');
console.log('chat parser: all assertions passed');
