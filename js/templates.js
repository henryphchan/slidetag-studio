// Starter slides. Each is the body of an async function(art, ink, W, H, INK, FONTS, data, AREA) - the same
// contract Claude writes to - so any of them can be remixed by prompt.

export const TEMPLATES = [
  {
    id: 'title', name: 'Film box', code: `
const t = AREA.top, b = AREA.bottom;
ink.fillStyle = INK.yellow; ink.fillRect(0, t, W, b - t);
ink.fillStyle = INK.red;
for (let i = 0; i < 36; i++) { ink.beginPath(); ink.moveTo(186, b - 24); ink.arc(186, b - 24, 300, (i * 10) * Math.PI / 180, (i * 10 + 5) * Math.PI / 180); ink.fill(); }
ink.fillStyle = INK.yellow; ink.fillRect(0, t, W, 92);
ink.fillStyle = INK.black; ink.fillRect(0, t + 92, W, 6);
ink.textBaseline = 'top'; ink.fillStyle = INK.red; ink.font = '700 13px ' + FONTS.bold; ink.fillText('ULTRACHROME', 12, t + 6);
ink.fillStyle = INK.black; ink.font = '800 50px ' + FONTS.display; ink.fillText((data.owner || 'YOUR').toUpperCase(), 12, t + 18);
ink.fillStyle = INK.red; ink.font = '700 15px ' + FONTS.bold; ink.fillText('CAR KEYS EDITION', 13, t + 72);
ink.fillStyle = INK.black; ink.beginPath(); ink.arc(56, t + 148, 36, 0, 7); ink.fill();
ink.strokeStyle = INK.yellow; ink.lineWidth = 2; ink.beginPath(); ink.arc(56, t + 148, 31, 0, 7); ink.stroke();
ink.textAlign = 'center'; ink.textBaseline = 'middle';
ink.fillStyle = INK.yellow; ink.font = '800 26px ' + FONTS.display; ink.fillText(String(data.total), 56, t + 142);
ink.fillStyle = INK.white; ink.font = '10px ' + FONTS.din; ink.fillText('EXPOSURES', 56, t + 164);
ink.fillStyle = INK.black; ink.fillRect(104, t + 114, 124, 68);
const lines = ['DAYLIGHT COLOUR', 'PROCESS BEFORE', data.dateLabel.toUpperCase(), 'DEVELOPED BY CLAUDE'];
lines.forEach((l, i) => { ink.fillStyle = i === 2 ? INK.yellow : INK.white; ink.font = '12px ' + FONTS.din; ink.fillText(l, 166, t + 126 + i * 15); });
return { caption: 'Colour slides · developed by Claude' };` },
  {
    id: 'prayer', name: 'Prayer board', code: `
const t = AREA.top, p = data.prayer;
ink.fillStyle = INK.blue; ink.fillRect(0, t, W, AREA.height);
ink.fillStyle = INK.black; ink.fillRect(0, t, W, 28);
ink.textBaseline = 'alphabetic'; ink.fillStyle = INK.yellow; ink.font = '700 18px ' + FONTS.bold; ink.fillText('DEPARTURES', 10, t + 22);
ink.textAlign = 'right'; ink.fillStyle = INK.white; ink.font = '10px ' + FONTS.din; ink.fillText(('PRAYER · ' + (data.place || '')).toUpperCase().slice(0, 26), W - 8, t + 20);
if (!p) { ink.textAlign = 'center'; ink.fillText('SET A LOCATION IN SETTINGS', W / 2, t + 100); return { caption: 'Prayer times' }; }
const rows = [['fajr', 'FAJR'], ['sunrise', 'SUNRISE'], ['dhuhr', 'DHUHR'], ['asr', 'ASR'], ['maghrib', 'MAGHRIB'], ['isha', 'ISHA']];
const flaps = (x, y, text, n, col) => {
  for (let i = 0; i < n; i++) {
    const cx = x + i * 10;
    ink.fillStyle = INK.black; ink.fillRect(cx, y, 9, 17);
    ink.fillStyle = INK.blue; ink.fillRect(cx, y + 8, 9, 1); // the flap split, behind the character
    ink.fillStyle = col; ink.font = '14px ' + FONTS.din; ink.textAlign = 'center'; ink.textBaseline = 'middle';
    ink.fillText(text[i] || ' ', cx + 5, y + 9.5);
  }
};
ink.textAlign = 'left'; ink.textBaseline = 'alphabetic'; ink.fillStyle = INK.white; ink.font = '9px ' + FONTS.din;
ink.fillText('TIME', 8, t + 42); ink.fillText('DESTINATION', 62, t + 42); ink.fillText('REMARKS', 158, t + 42);
rows.forEach(([k, name], i) => {
  const y = t + 50 + i * 23, sun = k === 'sunrise';
  flaps(6, y, p[k], 5, INK.yellow); flaps(60, y, name, 7, INK.white);
  flaps(156, y, sun ? '-------' : 'ON TIME', 7, sun ? INK.yellow : INK.green);
});
return { caption: "Today's prayer times" };` },
  {
    id: 'barometer', name: 'Barometer', code: `
const t = AREA.top, w = data.weather;
// mahogany case, dithered from a wood-grain gradient
for (let y = t; y < AREA.bottom; y++) for (let x = 0; x < W; x += 2) {
  const g = Math.sin(x * 0.05 + Math.sin(y * 0.07) * 3 + Math.sin(x * 0.013) * 5) * 0.5 + 0.5;
  art.fillStyle = 'rgb(' + (120 + 60 * g) + ',' + (45 + 25 * g) + ',' + (25 + 10 * g) + ')'; art.fillRect(x, y, 2, 1);
}
const cx = 120, cy = t + 100, R = 92;
ink.fillStyle = INK.yellow; ink.beginPath(); ink.arc(cx, cy, R, 0, 7); ink.fill();
ink.fillStyle = INK.white; ink.beginPath(); ink.arc(cx, cy, R - 8, 0, 7); ink.fill();
ink.strokeStyle = INK.black; ink.lineWidth = 2; ink.beginPath(); ink.arc(cx, cy, R, 0, 7); ink.stroke();
const lo = 960, hi = 1050, ang = (p) => (135 + (p - lo) / (hi - lo) * 270) * Math.PI / 180;
for (let p = lo; p <= hi; p += 2) {
  const a = ang(p), r1 = R - 12, r0 = r1 - (p % 10 ? 4 : 9);
  ink.lineWidth = p % 10 ? 1 : 2; ink.beginPath(); ink.moveTo(cx + r0 * Math.cos(a), cy + r0 * Math.sin(a)); ink.lineTo(cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)); ink.stroke();
}
ink.textAlign = 'center'; ink.textBaseline = 'middle';
[['STORMY', 965, INK.blue], ['RAIN', 985, INK.blue], ['CHANGE', 1005, INK.black], ['FAIR', 1025, INK.red], ['V. DRY', 1043, INK.red]].forEach(([s, p, c]) => {
  const a = ang(p); ink.fillStyle = c; ink.font = '700 9px ' + FONTS.serif; ink.fillText(s, cx + (R - 44) * Math.cos(a), cy + (R - 44) * Math.sin(a));
});
if (w) {
  const a = ang(w.pressure);
  ink.fillStyle = INK.black; ink.beginPath();
  ink.moveTo(cx + (R - 14) * Math.cos(a), cy + (R - 14) * Math.sin(a)); ink.lineTo(cx + 5 * Math.cos(a + 1.57), cy + 5 * Math.sin(a + 1.57));
  ink.lineTo(cx - 22 * Math.cos(a), cy - 22 * Math.sin(a)); ink.lineTo(cx + 5 * Math.cos(a - 1.57), cy + 5 * Math.sin(a - 1.57)); ink.fill();
  ink.fillStyle = INK.white; ink.fillRect(cx - 42, cy + 26, 84, 40);
  ink.fillStyle = INK.black; ink.font = '700 12px ' + FONTS.serif; ink.fillText(Math.round(w.pressure) + ' hPa', cx, cy + 34);
  ink.fillStyle = INK.red; ink.font = '10px ' + FONTS.din; ink.fillText(Math.round(w.max) + '° / ' + Math.round(w.min) + '°  ' + w.summary.toUpperCase(), cx, cy + 49);
  ink.fillStyle = INK.blue; ink.fillText(w.rain > 30 ? 'RAIN ' + w.rain + '%' : 'DRY', cx, cy + 61);
}
ink.fillStyle = INK.yellow; ink.beginPath(); ink.arc(cx, cy, 6, 0, 7); ink.fill();
return { caption: 'Barometer · ' + (data.place || 'today') };` },
  {
    id: 'snakes', name: 'Rotating snakes', code: `
// Kitaoka's peripheral drift illusion: black -> blue -> white -> yellow steps read as motion.
const t = AREA.top, img = ink.createImageData(W, H), d = img.data;
const seq = [[0,0,0,.34],[0,0,255,.16],[255,255,255,.34],[255,255,0,.16]];
const discs = [[58,42,58,1],[182,42,58,-1],[58,158,58,-1],[182,158,58,1],[120,100,36,1]];
for (let y = t; y < AREA.bottom; y++) for (let x = 0; x < W; x++) {
  let c = [255, 0, 0];
  for (const [cx, cy, r, dir] of discs) {
    const dx = x - cx, dy = y - t - cy, rr = Math.hypot(dx, dy);
    if (rr >= r) continue;
    const ring = Math.floor(rr / (r / 3)), segs = r < 50 ? 6 : 8;
    let u = ((dir * Math.atan2(dy, dx) / (2 * Math.PI) * segs + ring * 0.5) % 1 + 1) % 1, acc = 0;
    c = seq[3];
    for (const s of seq) { acc += s[3]; if (u < acc) { c = s; break; } }
    if (rr < r * 0.18) c = [255, 0, 0];
  }
  const i = 4 * (y * W + x); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
}
ink.putImageData(img, 0, 0);
return { caption: 'Rotating snakes · nothing is moving' };` },
  {
    id: 'cafe', name: 'Café wall', code: `
ink.fillStyle = INK.white; ink.fillRect(0, AREA.top, W, AREA.height);
const offs = [0, 7, 14, 7];
for (let row = 0; row < 10; row++) {
  const y = AREA.top + row * 24;
  ink.fillStyle = INK.black;
  for (let i = -1; i < 7; i++) ink.fillRect(i * 48 + offs[row % 4], y, 24, 22);
  ink.fillStyle = INK.red; ink.fillRect(0, y + 22, W, 2);
}
return { caption: 'Café wall · every line is straight' };` },
  {
    id: 'photo', name: 'Photo', code: `
// Cover-crop the chosen photo into the picture area; it is dithered into the six inks afterwards.
const ph = data.photo;
if (!ph) { ink.fillStyle = INK.white; ink.textAlign = 'center'; ink.font = '12px ' + FONTS.din; ink.fillText('CHOOSE A PHOTO', W / 2, H / 2); return {}; }
const s = Math.max(W / ph.width, AREA.height / ph.height);
art.drawImage(ph, (W - ph.width * s) / 2, AREA.top + (AREA.height - ph.height * s) / 2, ph.width * s, ph.height * s);
return { caption: 'Kodachrome moment' };` },
  {
    id: 'headline', name: 'Headline', code: `
const TITLE = 'GOOD\\nMORNING', SUB = data.dateLabel;
const t = AREA.top, b = AREA.bottom;
// sunset gradient behind a sunburst, dithered
const g = art.createLinearGradient(0, t, 0, b); g.addColorStop(0, '#1b2a8a'); g.addColorStop(0.6, '#ff5a3c'); g.addColorStop(1, '#ffd23c');
art.fillStyle = g; art.fillRect(0, t, W, b - t);
ink.fillStyle = INK.yellow;
for (let i = 0; i < 24; i++) { ink.beginPath(); ink.moveTo(120, b); ink.arc(120, b, 260, Math.PI + i * Math.PI / 12, Math.PI + i * Math.PI / 12 + 0.06); ink.fill(); }
ink.fillStyle = INK.black; ink.font = '800 46px ' + FONTS.display; ink.textAlign = 'center'; ink.textBaseline = 'top';
TITLE.split('\\n').forEach((l, i) => ink.fillText(l, 120, t + 22 + i * 46));
ink.fillStyle = INK.white; ink.font = '13px ' + FONTS.din; ink.fillText(SUB.toUpperCase(), 120, t + 126);
return { caption: 'Headline' };` },
  {
    id: 'name-badge', name: 'Name Badge', code: String.raw`
const badge = data.badge;
if (!badge) return { caption: '' };

const left = 14, width = W - left * 2, bottom = AREA.bottom - 10;
const family = 'Arial, sans-serif';
const headingHeight = 19, contactLineHeight = 17, sectionGap = 11, dividerHeight = 8;
const foreground = INK[badge.fontColor] || INK.black;
const background = INK[badge.backgroundColor] || INK.yellow;
let y = AREA.top + 10;
ink.fillStyle = foreground;
ink.textBaseline = 'top';

/**
 * Wraps text to the badge width, splitting words that are wider than a line.
 *
 * @param {string} text The text to wrap using the current font.
 * @returns {string[]} Lines that fit in the badge.
 */
function wrap(text) {
  const lines = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.match(/\S+/g) || []) {
      const next = line ? line + ' ' + word : word;
      if (ink.measureText(next).width <= width) { line = next; continue; }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && ink.measureText(line + char).width > width) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * Draws a section heading and advances the text cursor.
 *
 * @param {string} label The section heading.
 */
function heading(label) {
  ink.font = 'bold 17px ' + family;
  ink.fillText(label, left, y, width);
  y += headingHeight;
}

const names = [badge.firstName, badge.lastName].filter(Boolean);
const contactLines = badge.phone ? [badge.phone] : [];
ink.font = '16px ' + family;
if (badge.email) {
  const [firstLine, ...rest] = wrap(badge.email);
  contactLines.push(firstLine);
  if (rest.length) contactLines.push(rest.join(''));
}

const hasContact = contactLines.length > 0;
const gap = hasContact && badge.notes ? sectionGap : 0;
const hasDivider = names.length > 0 && (hasContact || badge.notes);
const contactHeight = hasContact ? headingHeight + contactLines.length * contactLineHeight : 0;
ink.font = '13px ' + family;
const notesHeight = badge.notes ? headingHeight + wrap(badge.notes).length * 14 : 0;

if (names.length) {
  const available = bottom - y - (hasDivider ? dividerHeight : 0) - contactHeight - gap - notesHeight;
  let size = Math.max(22, Math.min(40, Math.floor(available / names.length) - 2));
  ink.font = 'bold ' + size + 'px ' + family;
  while (size > 22 && names.some((name) => ink.measureText(name).width > width)) {
    size--;
    ink.font = 'bold ' + size + 'px ' + family;
  }
  for (const name of names) {
    ink.fillText(name, left, y, width);
    y += size + 2;
  }
}
if (hasDivider) {
  ink.fillRect(left, y + 1, width, 2);
  y += dividerHeight;
}

if (hasContact) {
  heading('CONTACT');
  ink.font = '16px ' + family;
  for (const line of contactLines) {
    ink.fillText(line, left, y, width);
    y += contactLineHeight;
  }
  y += gap;
}

if (badge.notes) {
  heading('NOTES');
  let size, lines, limit;
  for (size = 15; size >= 12; size--) {
    ink.font = size + 'px ' + family;
    lines = wrap(badge.notes);
    limit = Math.max(0, Math.floor((bottom - y) / (size + 1)));
    if (lines.length <= limit || size === 12) break;
  }
  if (limit && lines.length > limit) {
    const last = Array.from(lines[limit - 1]);
    while (last.length && ink.measureText(last.join('') + '…').width > width) last.pop();
    lines[limit - 1] = last.join('').trimEnd() + '…';
  }
  for (const line of lines.slice(0, limit)) {
    ink.fillText(line, left, y, width);
    y += size + 1;
  }
}

// Threshold text coverage before filling the background so edges use only the two selected inks.
const layer = ink.getImageData(0, AREA.top, W, AREA.height);
for (let i = 3; i < layer.data.length; i += 4) layer.data[i] = layer.data[i] >= 128 ? 255 : 0;
ink.putImageData(layer, 0, AREA.top);
ink.globalCompositeOperation = 'destination-over';
ink.fillStyle = background;
ink.fillRect(0, AREA.top, W, AREA.height);
ink.globalCompositeOperation = 'source-over';
return { caption: '' };` },
];

export const BLANK = `ink.fillStyle = INK.white; ink.textAlign = 'center'; ink.font = '12px ' + FONTS.din;
ink.fillText('EMPTY SLOT', W / 2, H / 2);
return { caption: '' };`;
