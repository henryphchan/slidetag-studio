// Runs one slide's drawing code (a template or code Claude wrote) on two OffscreenCanvases and posts the
// pixels back. Lives in a worker so a runaway loop can be killed and the code never sees the API key.
const W = 240, H = 240;
const INK = { black: '#000000', white: '#ffffff', yellow: '#ffff00', red: '#ff0000', blue: '#0000ff', green: '#00ff00' };
const FONTS = {
  display: "'Futura-CondensedExtraBold', 'Futura Condensed ExtraBold', 'Avenir Next Condensed', 'Arial Narrow', sans-serif",
  bold: "'Futura-Bold', 'Futura', 'Avenir Next', 'Helvetica Neue', sans-serif",
  din: "'DINCondensed-Bold', 'DIN Condensed', 'Avenir Next Condensed', 'Arial Narrow', sans-serif",
  serif: "'Didot', 'Bodoni 72', Georgia, serif",
  mono: "Menlo, 'SF Mono', Courier, monospace",
};
const AsyncFunction = (async () => {}).constructor;

// The film rebate the app can add round every slide: sprocket holes + edge print.
function film(ctx, { label, dateLabel, slot, caption }) {
  ctx.save();
  for (const y0 of [0, 220]) {
    ctx.fillStyle = INK.black; ctx.fillRect(0, y0, W, 20);
    ctx.fillStyle = INK.white;
    const hy = y0 === 0 ? 2 : y0 + 13;
    for (let x = 4; x < W; x += 14) ctx.fillRect(x, hy, 7, 5);
  }
  ctx.textBaseline = 'alphabetic'; ctx.fillStyle = INK.yellow; ctx.font = `11px ${FONTS.din}`;
  ctx.textAlign = 'left'; ctx.fillText(label.toUpperCase(), 6, 17);
  ctx.textAlign = 'right'; ctx.fillText(`${dateLabel.toUpperCase()}   ${String(slot).padStart(2, '0')}`, W - 6, 17);
  ctx.textAlign = 'left'; ctx.fillText(`${String(slot).padStart(2, '0')}A`, 6, 231);
  ctx.beginPath(); ctx.moveTo(28, 223); ctx.lineTo(28, 230); ctx.lineTo(33, 226.5); ctx.fill();
  if (caption) { ctx.fillStyle = INK.white; ctx.fillText(caption.toUpperCase().slice(0, 44), 38, 231); }
  ctx.restore();
}

self.onmessage = async ({ data: msg }) => {
  try {
    const artC = new OffscreenCanvas(W, H), inkC = new OffscreenCanvas(W, H);
    const art = artC.getContext('2d', { willReadFrequently: true }), ink = inkC.getContext('2d', { willReadFrequently: true });
    art.fillStyle = '#ffffff'; art.fillRect(0, 0, W, H);
    const top = msg.data.film ? 20 : 0, bottom = msg.data.film ? 220 : 240;
    const fn = new AsyncFunction('art', 'ink', 'W', 'H', 'INK', 'FONTS', 'data', 'AREA', msg.code);
    const ret = (await fn(art, ink, W, H, INK, FONTS, msg.data, { top, bottom, height: bottom - top })) || {};
    const caption = typeof ret.caption === 'string' ? ret.caption : msg.caption || '';
    if (msg.data.film) film(ink, { ...msg.data, caption });
    const a = art.getImageData(0, 0, W, H).data, k = ink.getImageData(0, 0, W, H).data;
    self.postMessage({ ok: true, art: a.buffer, ink: k.buffer, caption, dither: ret.dither || null }, [a.buffer, k.buffer]);
  } catch (e) {
    self.postMessage({ ok: false, error: String(e && e.stack || e) });
  }
};
