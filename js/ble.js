// Web Bluetooth sender (Chrome on Mac/Android/Windows, Bluefy on iPhone). Mirrors the Kodak app's
// slideshow batch: clock sync, play in order, wipe slides, then per slot: clear space, pages, save.
import * as P from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

export class Tag {
  constructor(log = () => {}) { this.log = log; this.device = null; this.write = null; this.replies = []; this.waiters = []; }

  async connect() {
    if (!this.device) {
      this.device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'MS01' }], optionalServices: [P.SERVICE] });
      this.device.addEventListener('gattserverdisconnected', () => this.log('Disconnected'));
    }
    this.log(`Connecting to ${this.device.name}`);
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(P.SERVICE);
    this.write = await svc.getCharacteristic(P.WRITE);
    const notify = await svc.getCharacteristic(P.NOTIFY);
    await notify.startNotifications();
    notify.addEventListener('characteristicvaluechanged', (e) => {
      const r = P.parseReply(new Uint8Array(e.target.value.buffer));
      if (!r) return;
      const w = this.waiters.shift();
      if (w) w(r); else this.replies.push(r);
    });
  }

  disconnect() { try { this.device?.gatt?.disconnect(); } catch { /* already gone */ } }

  nextReply(ms = 10000) {
    if (this.replies.length) return Promise.resolve(this.replies.shift());
    return new Promise((resolve) => {
      const w = (r) => { clearTimeout(t); resolve(r); };
      const t = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); resolve(null); }, ms);
      this.waiters.push(w);
    });
  }

  async raw(bytes, chunk) {
    for (let i = 0; i < bytes.length; i += chunk) {
      await this.write.writeValueWithoutResponse(bytes.subarray(i, i + chunk));
    }
  }

  async ask(label, bytes) {
    this.replies = [];
    await this.raw(bytes, 180);
    const r = await this.nextReply();
    if (r && !r.ok) {
      const hex = (byte) => byte.toString(16).padStart(2, '0');
      const data = Array.from(r.bitmap, hex).join(' ') || 'none';
      this.log(`${label}: status 0x${hex(r.status)} (reply data: ${data})`);
    } else {
      this.log(`${label}: ${r ? 'ok' : 'no reply'}`);
    }
    return r;
  }

  /**
   * Uploads a slot and retries a rejected save within the same connection.
   *
   * @param {number} slot Slideshow slot number, starting at 1.
   * @param {boolean} show Whether this save should also show the slide.
   * @param {Uint8Array} payload Encoded XTEK slide.
   * @param {Uint8Array[]} pages Encoded transfer packets.
   * @param {number} chunk Maximum bytes per Bluetooth write.
   * @param {() => void} onPage Reports a page sent on the first attempt.
   * @returns {Promise<boolean>} Whether the tag confirmed the save.
   */
  async sendSlot(slot, show, payload, pages, chunk, onPage) {
    const clear = P.clearSpace(payload.length);
    const cleared = await this.ask(`Slot ${slot}: clear ${payload.length} bytes (${pages.length} pages)`, clear);
    if (!cleared?.ok) return false;

    const all = pages.map((_, i) => i);
    let todo = all;
    let restarted = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      for (const i of todo) {
        await this.raw(pages[i], chunk);
        await sleep(restarted ? 50 : 20);
        if (attempt === 0) onPage();
      }
      const reply = await this.ask(`Slot ${slot}: save${show ? ' + show' : ''}`, P.saveSlot(slot, show));
      if (reply?.ok) return true;
      if (!reply || attempt === 2) break;

      todo = P.missingPages(reply, pages.length);
      if (todo.length) {
        this.log(`Slot ${slot}: resending pages ${todo.join(', ')}`);
        continue;
      }
      if (restarted) break;

      chunk = Math.min(chunk, 100);
      this.log(`Slot ${slot}: retrying all ${pages.length} pages with ${chunk}-byte writes`);
      const reset = await this.ask(`Slot ${slot}: retry clear ${payload.length} bytes`, clear);
      if (!reset?.ok) break;
      todo = all;
      restarted = true;
    }
    return false;
  }

  /** slots: [{ idx }] in slideshow order (1..12). onProgress(fraction, text). */
  async sendSlideshow(slots, { chunk = 180, onProgress = () => {} } = {}) {
    const payloads = slots.map((s) => P.encode(s.idx));
    const oversized = payloads.findIndex((payload) => payload.length > P.SLOT_BUDGET);
    if (oversized !== -1) {
      throw new Error(`Slot ${oversized + 1} exceeds the transfer size limit. Develop the frame again before sending.`);
    }
    const packets = payloads.map((payload) => P.pages(payload));
    const totalPages = packets.reduce((n, pages) => n + pages.length, 0);

    await this.connect();
    await this.ask('Clock', P.timeSync());
    await this.ask('Play in order', P.playInOrder());
    await this.ask('Wipe slides', P.deleteAllSlides());
    let sentPages = 0, good = 0;
    for (let k = 0; k < payloads.length; k++) {
      const slot = k + 1;
      const saved = await this.sendSlot(slot, slot === payloads.length, payloads[k], packets[k], chunk,
        () => onProgress(++sentPages / totalPages, `Slot ${slot} of ${payloads.length}`));
      if (saved) good++;
      else this.log(`Slot ${slot}: save not confirmed`);
      await sleep(100);
    }
    onProgress(1, `${good} of ${payloads.length} slots saved`);
    this.disconnect();
    return good;
  }
}
