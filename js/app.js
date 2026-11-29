import { INKS, SLOT_BUDGET, SIZE } from './protocol.js';
import { fit, previewData, toB64, fromB64 } from './render.js';
import { Tag, supported } from './ble.js';
import { TEMPLATES, BLANK } from './templates.js';
import { dayData } from './data.js';
import { MODELS, writeSlide } from './claude.js';
import { cropPhoto } from './photo-crop.js';
import { bindSlotReordering } from './slot-reorder.js';

const COUNT = 12;
const FILM_BORDER = 20;
const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('Could not save: storage is full'); } },
};

const DEFAULTS = { owner: '', label: 'MY CAR KEYS', place: '', lat: null, lon: null, method: 'MoonsightingCommittee', madhab: 'shafi',
  hijriAdjust: 0, film: true, apiKey: '', model: 'claude-opus-5-5', effort: 'medium', style: '', chunk: 180 };
const BADGE_DEFAULTS = { firstName: '', lastName: '', phone: '', email: '', notes: '', fontColor: 'black', backgroundColor: 'yellow' };
const nameBadgeTemplate = TEMPLATES.find((template) => template.id === 'name-badge');
const starterTemplates = TEMPLATES.filter((template) => template !== nameBadgeTemplate);
let settings = { ...DEFAULTS, ...store.get('sts.settings', {}) };
let slots = store.get('sts.slots', null) || Array.from({ length: COUNT }, (_, i) => ({
  code: starterTemplates[i]?.code || BLANK, name: starterTemplates[i]?.name || 'Empty',
}));
let current = 0, day = 'today', facts = null, busy = false;
const photos = new WeakMap(); // Slide object -> ImageBitmap (rebuilt from stored data URLs)
let photoImporting = false;
let renders = 0;

function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}
const save = () => store.set('sts.slots', slots);

function dayDate() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (day === 'tomorrow') d.setDate(d.getDate() + 1);
  else if (/^\d{4}-\d\d-\d\d$/.test(day)) return new Date(day + 'T12:00:00');
  return d;
}

// ---------- rendering ----------
/**
 * Returns the drawing area available inside the selected frame.
 *
 * @param {boolean} film Whether to reserve space for film borders.
 * @returns {{top: number, bottom: number, height: number}} Drawing bounds in pixels.
 */
function frameArea(film) {
  const top = film ? FILM_BORDER : 0;
  return { top, bottom: SIZE - top, height: SIZE - 2 * top };
}

function runCode(code, data, caption) {
  return new Promise((resolve, reject) => {
    const w = new Worker('js/runner-worker.js');
    const timer = setTimeout(() => { w.terminate(); reject(new Error('The slide code took too long (over 10 s).')); }, 10000);
    w.onmessage = ({ data: m }) => { clearTimeout(timer); w.terminate(); m.ok ? resolve(m) : reject(new Error(m.error.split('\n')[0])); };
    w.onerror = (e) => { clearTimeout(timer); w.terminate(); reject(new Error(e.message || 'Slide code crashed')); };
    w.postMessage({ code, data, caption, area: frameArea(data.film) });
  });
}

async function render(i) {
  const s = slots[i];
  // Refresh saved badges that still use the preset. Developed frames are marked Custom.
  if (s.badge && s.name === nameBadgeTemplate.name) s.code = nameBadgeTemplate.code;
  const data = { ...facts, slot: i + 1, total: COUNT, film: settings.film, photo: photos.get(s) || null, badge: s.badge };
  const out = await runCode(s.code, data, s.caption);
  const r = fit(new Uint8ClampedArray(out.art), new Uint8ClampedArray(out.ink), out.dither || {});
  s.idx = toB64(r.idx); s.size = r.size; s.fits = r.fits; s.caption = out.caption; s.error = null;
  save();
  return r;
}

async function renderSafe(i) {
  renders++;
  try { await render(i); }
  catch (e) { slots[i].error = e.message; save(); }
  finally { renders--; }
  drawThumb(i); if (i === current) drawEditor();
}

function paint(canvas, idxB64) {
  const ctx = canvas.getContext('2d');
  if (!idxB64) { ctx.fillStyle = '#15121a'; ctx.fillRect(0, 0, SIZE, SIZE); return; }
  ctx.putImageData(previewData(fromB64(idxB64), ctx.createImageData(SIZE, SIZE)), 0, 0);
}

// ---------- film strip ----------
function buildStrip() {
  const strip = $('#strip'); strip.innerHTML = '';
  slots.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'frame'; b.dataset.i = i;
    b.setAttribute('aria-keyshortcuts', 'Shift+ArrowLeft Shift+ArrowRight');
    b.innerHTML = `<canvas width="${SIZE}" height="${SIZE}"></canvas><span class="frame-grip" aria-hidden="true"></span><span class="no">${String(i + 1).padStart(2, '0')}</span><span class="kb"></span>`;
    b.onclick = () => { current = i; selectFrame(); drawEditor(); };
    strip.appendChild(b);
    drawThumb(i);
  });
  selectFrame();
}
function drawThumb(i) {
  const f = $(`#strip .frame[data-i="${i}"]`); if (!f) return;
  paint(f.querySelector('canvas'), slots[i].idx);
  const kb = f.querySelector('.kb'), s = slots[i];
  f.setAttribute('aria-label', `Slot ${i + 1}, ${s.name || 'Custom'}`);
  kb.textContent = s.error ? '!' : s.size ? `${(s.size / 1000).toFixed(1)}K` : '';
  f.classList.toggle('bad', !!s.error || s.fits === false);
}
function selectFrame() {
  document.querySelectorAll('#strip .frame').forEach((f) => {
    const selected = +f.dataset.i === current;
    f.classList.toggle('on', selected);
    f.setAttribute('aria-pressed', String(selected));
  });
  $(`#strip .frame[data-i="${current}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
}

/** Returns whether the slide order can safely change. */
function canMoveSlide() {
  return !busy && renders === 0 && !photoImporting && !$('#sendBar').disabled;
}

/**
 * Moves a slide and shifts the intervening slides by one position.
 *
 * @param {number} source Zero-based starting slot.
 * @param {number} destination Zero-based target slot.
 */
async function moveSlide(source, destination) {
  if (!canMoveSlide() || !slots[source] || !slots[destination] || source === destination) return;
  const hadFocus = $(`#strip .frame[data-i="${source}"]`) === document.activeElement;
  const draft = $('#code').value;
  const hasDraft = source === current && draft !== slots[source].code;
  setBusy(true, 'Updating slide order…');
  try {
    const [slide] = slots.splice(source, 1);
    slots.splice(destination, 0, slide);
    current = destination;
    save();
    selectFrame();
    if (hadFocus) $(`#strip .frame[data-i="${current}"]`)?.focus({ preventScroll: true });
    drawEditor();

    // A slide's film label and frame code can depend on its slot number.
    const first = Math.min(source, destination), last = Math.max(source, destination);
    for (let i = first; i <= last; i++) drawThumb(i);
    for (let i = first; i <= last; i++) await renderSafe(i);
    if (hasDraft && current === destination) $('#code').value = draft;
    toast(`Slide moved to slot ${destination + 1}`);
  } finally {
    setBusy(false);
  }
}

// ---------- editor ----------
function drawEditor() {
  const s = slots[current];
  paint($('#big'), s.idx);
  $('#slotName').textContent = `Frame ${String(current + 1).padStart(2, '0')} · ${s.name || 'Custom'}`;
  const pct = Math.min(100, ((s.size || 0) / SLOT_BUDGET) * 100);
  $('#meterFill').style.width = `${pct}%`;
  $('#meter').classList.toggle('over', s.fits === false);
  $('#meterText').textContent = s.size ? `${(s.size / 1000).toFixed(1)} of ${(SLOT_BUDGET / 1000).toFixed(1)} KB` : '';
  $('#err').textContent = s.error || '';
  $('#code').value = s.code;
  $('#prompt').placeholder = s.prompt ? `Last: ${s.prompt}` : 'Describe this frame. e.g. "a ray-traced chrome key on a chequerboard at sunset"';
}

/**
 * Edits the selected frame's badge details and develops the badge on submission.
 *
 * @param {{name: string, code: string}} template The badge preset.
 */
function openNameBadge(template) {
  const slot = current;
  const frame = slots[slot];
  const dialog = $('#nameBadge');
  const form = dialog.querySelector('form');
  const fields = form.elements;
  for (const [key, fallback] of Object.entries(BADGE_DEFAULTS)) {
    fields.namedItem(key).value = frame.badge?.[key] ?? fallback;
  }

  const font = fields.namedItem('fontColor');
  const background = fields.namedItem('backgroundColor');
  form.oninput = () => background.setCustomValidity('');
  background.setCustomValidity('');
  form.querySelector('button[type="button"]').onclick = () => dialog.close();
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (font.value === background.value) {
      background.setCustomValidity('Choose a different background colour so the text is visible.');
      background.reportValidity();
      return;
    }
    const badge = Object.fromEntries(Object.keys(BADGE_DEFAULTS).map((key) => [key, fields.namedItem(key).value.trim()]));
    Object.assign(frame, { badge, code: template.code, name: template.name, prompt: null });
    dialog.close();
    await renderSafe(slot);
  };
  dialog.showModal();
}

async function useTemplate(t) {
  if (t.id === 'photo') {
    if (!photoImporting) $('#photoInput').click();
    return;
  }
  if (t.id === 'name-badge') {
    if (!photoImporting) openNameBadge(t);
    return;
  }
  const s = slots[current];
  delete s.badge;
  s.code = t.code; s.name = t.name; s.prompt = null;
  await renderSafe(current);
}

/**
 * Opens the crop editor and saves an approved photo to the selected frame.
 *
 * @param {File} file The selected image file.
 * @returns {Promise<void>}
 */
async function loadPhoto(file) {
  if (photoImporting || busy) return;
  photoImporting = true;
  const slot = current;
  const target = slots[slot];
  const previousCode = target.code;
  let image;
  try {
    image = await createImageBitmap(file);
    if (target.code !== previousCode) return;
    const crop = await cropPhoto($('#photoCrop'), image, SIZE, frameArea(settings.film).height);
    if (!crop) return;
    const photo = crop.toDataURL('image/jpeg', 0.85);
    const bitmap = await createImageBitmap(crop);
    if (target.code !== previousCode) { bitmap.close(); return; }
    const template = TEMPLATES.find((t) => t.id === 'photo');
    photos.get(target)?.close();
    photos.set(target, bitmap);
    delete target.badge;
    Object.assign(target, { photo, name: template.name, code: template.code, prompt: null });
    await renderSafe(slot);
  } catch {
    toast('Could not open the photo. Try a JPEG or PNG.');
  } finally {
    image?.close();
    photoImporting = false;
  }
}

async function askClaude() {
  if (busy) return;
  const prompt = $('#prompt').value.trim();
  if (!prompt) { toast('Describe the frame first'); return; }
  if (!settings.apiKey) { openSettings(); toast('Add your Anthropic API key to use prompts'); return; }
  const s = slots[current], remix = $('#remix').checked && s.code && s.code !== BLANK;
  setBusy(true, 'Claude is designing…');
  let chars = 0;
  try {
    const { code } = await writeSlide({ apiKey: settings.apiKey, model: settings.model, effort: settings.effort, style: settings.style,
      prompt, currentCode: remix ? s.code : null, data: { ...facts, slot: current + 1, total: COUNT, photo: photos.get(s) || null },
      onText: (t) => { chars += t.length; $('#busyText').textContent = `Claude is writing… ${chars} characters`; } });
    s.code = code; s.name = 'Claude'; s.prompt = prompt;
    $('#busyText').textContent = 'Rendering…';
    await renderSafe(current);
    if (!slots[current].error) $('#prompt').value = '';
  } catch (e) { toast(e.message); }
  setBusy(false);
}

function setBusy(on, text = '') {
  busy = on; document.body.classList.toggle('busy', on); $('#busyText').textContent = text;
}

// ---------- day facts ----------
async function loadFacts() {
  facts = await dayData(dayDate(), settings);
  $('#dayLabel').textContent = facts.dateLabel;
}

async function refreshAll() {
  setBusy(true, 'Rendering all frames…');
  try {
    await loadFacts();
    for (let i = 0; i < COUNT; i++) { $('#busyText').textContent = `Rendering frame ${i + 1} of ${COUNT}…`; await renderSafe(i); }
  } finally {
    setBusy(false);
  }
}

// ---------- send ----------
async function send() {
  const sendButton = $('#sendBar');
  if (sendButton.disabled) return;
  if (!supported()) { toast('No Web Bluetooth here. Open this page in Bluefy (iPhone) or Chrome.'); return; }
  const ready = slots.map((s, i) => ({ ...s, i })).filter((s) => s.idx && !s.error && s.fits !== false && s.code !== BLANK);
  if (!ready.length) { toast('Nothing to send yet'); return; }
  if (!confirm(`Send ${ready.length} frame${ready.length > 1 ? 's' : ''} to the tag? This replaces every photo on it.`)) return;
  const log = $('#log'); log.textContent = '';
  const tag = new Tag((line) => { log.textContent += line + '\n'; log.scrollTop = log.scrollHeight; });
  sendButton.disabled = true;
  sendButton.classList.add('sending');
  try {
    const good = await tag.sendSlideshow(ready.map((s) => ({ idx: fromB64(s.idx) })), { chunk: +settings.chunk || 180,
      onProgress: (f, text) => { $('#progressFill').style.width = `${Math.round(f * 100)}%`; $('#sendText').textContent = text; } });
    toast(good === ready.length ? `All ${good} frames are on your keys` : `${good} of ${ready.length} frames saved. See the log.`);
  } catch (e) {
    toast(e.name === 'NotFoundError' ? 'No tag chosen. Press its button and try again.' : `Send failed: ${e.message}`);
  } finally {
    sendButton.disabled = false;
    sendButton.classList.remove('sending');
    $('#sendText').textContent = 'Send to keys';
  }
}

// ---------- settings ----------
function openSettings() {
  const f = $('#settingsForm');
  for (const [k, v] of Object.entries(settings)) {
    const el = f.elements[k]; if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
  }
  $('#settings').showModal();
}
async function saveSettings(e) {
  e.preventDefault();
  const f = $('#settingsForm');
  for (const k of Object.keys(DEFAULTS)) {
    const el = f.elements[k]; if (!el) continue;
    settings[k] = el.type === 'checkbox' ? el.checked : el.value === '' ? DEFAULTS[k] : el.value;
  }
  store.set('sts.settings', settings);
  $('#settings').close();
  await refreshAll();
}
function locate() {
  navigator.geolocation?.getCurrentPosition((p) => {
    const f = $('#settingsForm');
    f.elements.lat.value = p.coords.latitude.toFixed(4); f.elements.lon.value = p.coords.longitude.toFixed(4);
  }, () => toast('Location not available'));
}

// ---------- boot ----------
async function boot() {
  $('#model').innerHTML = MODELS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
  for (const select of $('#nameBadge').querySelectorAll('select')) {
    select.replaceChildren(...INKS.map((ink) => new Option(ink[0].toUpperCase() + ink.slice(1), ink)));
  }
  $('#templates').innerHTML = TEMPLATES.map((t) => `<button type="button" data-t="${t.id}">${t.name}</button>`).join('');
  $('#templates').onclick = (e) => { const t = TEMPLATES.find((x) => x.id === e.target.dataset.t); if (t && !busy) useTemplate(t); };
  $('#ask').onclick = () => !busy && askClaude();
  $('#prompt').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) askClaude(); };
  $('#run').onclick = async () => {
    if (busy) return;
    slots[current].code = $('#code').value;
    slots[current].name = 'Custom';
    await renderSafe(current);
  };
  $('#photoInput').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) loadPhoto(file);
  };
  $('#clear').onclick = async () => {
    if (!canMoveSlide()) return;
    const slide = slots[current];
    Object.assign(slide, { code: BLANK, name: 'Empty', prompt: null, photo: null });
    delete slide.badge;
    photos.get(slide)?.close();
    photos.delete(slide);
    await renderSafe(current);
  };
  $('#gear').onclick = () => !busy && openSettings();
  $('#settingsForm').onsubmit = saveSettings;
  $('#closeSettings').onclick = () => $('#settings').close();
  $('#locate').onclick = locate;
  $('#sendBar').onclick = () => !busy && send();
  $('#day').onchange = async (e) => {
    if (busy) { e.target.value = day; return; }
    day = e.target.value;
    await refreshAll();
  };
  if (!supported()) $('#nobt').hidden = false;
  for (const slide of slots) {
    if (slide.photo) photos.set(slide, await createImageBitmap(await (await fetch(slide.photo)).blob()));
  }
  buildStrip(); drawEditor();
  bindSlotReordering($('#strip'), { canMove: canMoveSlide, move: moveSlide });
  if (!settings.lat) toast('Set your location in Settings for prayer times and weather');
  await refreshAll();
}
boot();
