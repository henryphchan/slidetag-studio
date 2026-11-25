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
    this.log(`${label}: ${r ? (r.ok ? 'ok' : `status ${r.status.toString(16)}`) : 'no reply'}`);
    return r;
  }

  /** slots: [{ idx }] in slideshow order (1..12). onProgress(fraction, text). */
  async sendSlideshow(slots, { chunk = 180, onProgress = () => {} } = {}) {
    await this.connect();
    await this.ask('Clock', P.timeSync());
    await this.ask('Play in order', P.playInOrder());
    await this.ask('Wipe slides', P.deleteAllSlides());
    const payloads = slots.map((s) => P.encode(s.idx));
    const totalPages = payloads.reduce((n, p) => n + P.pages(p).length, 0);
    let sentPages = 0, good = 0;
    for (let k = 0; k < payloads.length; k++) {
      const slot = k + 1, last = slot === payloads.length, pgs = P.pages(payloads[k]);
      await this.ask(`Slot ${slot}: clear ${payloads[k].length} bytes`, P.clearSpace(payloads[k].length));
      let todo = pgs.map((_, i) => i), reply = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        for (const i of todo) {
          await this.raw(pgs[i], chunk);
          await sleep(20);
          if (attempt === 0) onProgress(++sentPages / totalPages, `Slot ${slot} of ${payloads.length}`);
        }
        reply = await this.ask(`Slot ${slot}: save${last ? ' + show' : ''}`, P.saveSlot(slot, last));
        todo = P.missingPages(reply, pgs.length);
        if (!todo.length) break;
        this.log(`Slot ${slot}: resending pages ${todo.join(', ')}`);
      }
      if (reply?.ok) good++;
      await sleep(100);
    }
    onProgress(1, `${good} of ${payloads.length} slots saved`);
    this.disconnect();
    return good;
  }
}
