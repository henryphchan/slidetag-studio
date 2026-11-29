// SlideTag wire format, worked out from the Kodak Memory Link app (XT "XTE" protocol) and checked
// byte for byte against the app's own encoder. Pure functions: usable in the browser and in Node.
//
//   command = "XTE" 01 <len> <sum of bytes 6..> <cmd> <params>
//   page    = "XTE" 02 <len16 BE> <sum of bytes 7..> <pages> <index> <up to 1211 bytes>
//   reply   = "XTE" 04 <len> <sum> <cmd> <status: FF = ok> [bitmap of received pages, 1 = got it]

export const SERVICE = '00002760-08c2-11e1-9073-0e8ac72e1001';
export const WRITE = '00002760-08c2-11e1-9073-0e8ac72e0001';
export const NOTIFY = '00002760-08c2-11e1-9073-0e8ac72e0002';
export const SIZE = 240;
export const PAGE = 1211;
// Target at most 15 pages after observed save failures on two 16-page transfers.
export const SLOT_BUDGET = 15 * PAGE;

// Panel ink order used everywhere in the app, and the code the tag expects for each.
export const INKS = ['black', 'white', 'yellow', 'red', 'blue', 'green'];
export const CODES = [0, 1, 2, 3, 5, 6];
// What the inks look like on the panel (the app's calibrated preview palette), for dithering and previews.
export const PANEL = [[35, 25, 40], [210, 218, 220], [230, 220, 20], [170, 60, 40], [70, 80, 160], [60, 130, 80]];

const XTE = [0x58, 0x54, 0x45];
const sum = (bytes, from = 0) => { let s = 0; for (let i = from; i < bytes.length; i++) s += bytes[i]; return s; };
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

export function command(cmd, params = []) {
  const body = [cmd, ...params];
  return Uint8Array.from([...XTE, 0x01, 6 + body.length, sum(body) & 255, ...body]);
}

export const timeSync = (now = Date.now()) => command(0x07, u32(Math.floor(now / 1000)));
export const playInOrder = () => command(0x1c, [0]);
export const deleteAllSlides = (now = Date.now()) => command(0x1b, [3, 5, 0, 0, ...u32(Math.floor(now / 1000)), 0, 0, 0, 0]);
export const clearSpace = (bytes) => command(0x01, u32(bytes));
// mode 3 = slideshow; action 1 = save and display, 2 = save only; interval in days
export const saveSlot = (slot, show, now = Date.now(), interval = 1) =>
  command(0x1b, [3, show ? 1 : 2, slot, interval, ...u32(Math.floor(now / 1000)), 0, 0, 0, 0]);

export function pages(payload) {
  const total = Math.ceil(payload.length / PAGE);
  const out = [];
  for (let i = 0; i < total; i++) {
    const chunk = payload.subarray(i * PAGE, (i + 1) * PAGE);
    const p = new Uint8Array(9 + chunk.length);
    p.set([...XTE, 0x02, (p.length >> 8) & 255, p.length & 255, 0, total, i]);
    p.set(chunk, 9);
    p[6] = sum(p, 7) & 255;
    out.push(p);
  }
  return out;
}

// Run-length pairs (count, value), runs capped at 255: XTBleProtocol.rleHalf.
function rle(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length;) {
    let j = i;
    while (j < bytes.length && bytes[j] === bytes[i] && j - i < 255) j++;
    out.push(j - i, bytes[i]);
    i = j;
  }
  return out;
}

/** idx: Uint8Array of 240*240 ink indices (0..5). Returns the XTEK file the tag stores in a slot. */
export function encode(idx) {
  const n = idx.length / 2;
  const nib = new Uint8Array(n);
  for (let i = 0; i < n; i++) nib[i] = (CODES[idx[2 * i]] << 4) | CODES[idx[2 * i + 1]];
  const half = n >> 1;
  const body = [...rle(nib.subarray(0, half)), ...rle(nib.subarray(half))];
  const head = [0x58, 0x54, 0x45, 0x4b, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0];
  const img = [0, 0, 0, 0, 0, 0, 0, 0, ...u32(SIZE), ...u32(SIZE), 1, ...u32(body.length)];
  const data = new Uint8Array(Math.max(4096, head.length + img.length + body.length));
  data.set(head); data.set(img, head.length); data.set(body, head.length + img.length);
  const total = head.length + img.length + body.length;
  data.set(u32(total), 8);
  data.set(u32(head.length), 13);
  data.set(u32(sum(data.subarray(0, total), 12) >>> 0), 4);
  return data;
}

/** Fast size of encode(idx) without building it. */
export function encodedSize(idx) {
  const n = idx.length / 2, half = n >> 1;
  let runs = 0;
  for (const [a, b] of [[0, half], [half, n]]) {
    let prev = -1, len = 0;
    for (let i = a; i < b; i++) {
      const v = (CODES[idx[2 * i]] << 4) | CODES[idx[2 * i + 1]];
      if (v === prev && len < 255) len++;
      else { if (prev >= 0) runs++; prev = v; len = 1; }
    }
    runs++;
  }
  return Math.max(4096, 38 + 2 * runs);
}

export function parseReply(bytes) {
  if (bytes.length < 8 || bytes[0] !== 0x58 || bytes[1] !== 0x54 || bytes[2] !== 0x45 || bytes[3] !== 0x04) return null;
  return { cmd: bytes[6], ok: bytes[7] === 0xff, status: bytes[7], bitmap: bytes.slice(8) };
}

export function missingPages(reply, count) {
  if (!reply || reply.ok || reply.bitmap.length < Math.ceil(count / 8)) return [];
  const miss = [];
  for (let i = 0; i < count; i++) {
    const byte = reply.bitmap[i >> 3];
    if (!((byte >> (7 - (i & 7))) & 1)) miss.push(i);
  }
  return miss;
}
