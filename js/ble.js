// Web Bluetooth sender (Chrome on Mac/Android/Windows, Bluefy on iPhone). Mirrors the Kodak app's
// slideshow batch: clock sync, play in order, wipe slides, then per slot: clear space, pages, save.
import * as P from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (byte) => byte.toString(16).padStart(2, '0');

export const supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

export class Tag {
  constructor(log = () => {}) { this.log = log; this.device = null; this.write = null; this.notify = null; }

  async connect() {
    if (!this.device) {
      this.device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'MS01' }], optionalServices: [P.SERVICE] });
      this.device.addEventListener('gattserverdisconnected', () => this.log('Disconnected'));
    }
    this.log(`Connecting to ${this.device.name}`);
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(P.SERVICE);
    this.write = await svc.getCharacteristic(P.WRITE);
    this.notify = await svc.getCharacteristic(P.NOTIFY);
    await this.notify.startNotifications();
    await sleep(150);
  }

  disconnect() { try { this.device?.gatt?.disconnect(); } catch { /* already gone */ } }

  /**
   * Splits a packet into BLE writes and paces the writes within that packet.
   *
   * @param {Uint8Array} bytes Packet or command bytes.
   * @param {number} chunk Maximum bytes per write.
   * @param {number} gap Milliseconds between writes.
   */
  async raw(bytes, chunk, gap = 0) {
    for (let i = 0; i < bytes.length; i += chunk) {
      if (i && gap) await sleep(gap);
      await this.write.writeValueWithoutResponse(bytes.subarray(i, i + chunk));
    }
  }

  /**
   * Sends a command and accepts only replies that echo its command byte.
   *
   * @param {string} label Command description for the send log.
   * @param {Uint8Array} bytes Encoded XTE command.
   * @returns {Promise<object|null>} The matching reply, or null after timeout or disconnect.
   */
  async ask(label, bytes) {
    const cmd = bytes[6];
    const notify = this.notify;
    let resolveReply;
    const reply = new Promise((resolve) => { resolveReply = resolve; });
    const onReply = ({ target }) => {
      const { buffer, byteOffset, byteLength } = target.value;
      const r = P.parseReply(new Uint8Array(buffer, byteOffset, byteLength));
      if (!r) return;
      if (r.cmd === cmd) resolveReply(r);
      else this.log(`${label}: ignored reply for command 0x${hex(r.cmd)} (expected 0x${hex(cmd)})`);
    };
    const onDisconnect = () => resolveReply(null);
    notify.addEventListener('characteristicvaluechanged', onReply);
    this.device.addEventListener('gattserverdisconnected', onDisconnect);
    const timer = setTimeout(() => resolveReply(null), 10000);
    let r;
    try {
      await this.raw(bytes, 180);
      r = await reply;
    } finally {
      clearTimeout(timer);
      notify.removeEventListener('characteristicvaluechanged', onReply);
      this.device.removeEventListener('gattserverdisconnected', onDisconnect);
    }
    if (r && !r.ok) {
      const data = Array.from(r.bitmap, hex).join(' ') || 'none';
      this.log(`${label}: status 0x${hex(r.status)} (reply data: ${data})`);
    } else {
      this.log(`${label}: ${r ? 'ok' : 'no reply'}`);
    }
    return r;
  }

  /**
   * Uploads a slot and retransmits specific missing pages when requested.
   *
   * @param {number} slot Slideshow slot number, starting at 1.
   * @param {boolean} show Whether this save should also show the slide.
   * @param {Uint8Array} payload Encoded XTEK slide.
   * @param {Uint8Array[]} pages Encoded transfer packets.
   * @param {{chunk:number, writeGap:number, pageGap:number, settle:number}} pacing Transfer timings in milliseconds.
   * @param {(index:number) => void} onPage Reports a page sent on the first attempt.
   * @returns {Promise<boolean>} Whether the tag confirmed the save.
   */
  async sendSlot(slot, show, payload, pages, pacing, onPage) {
    const clear = P.clearSpace(payload.length);
    const cleared = await this.ask(`Slot ${slot}: clear ${payload.length} bytes (${pages.length} pages)`, clear);
    if (!cleared?.ok) return false;

    let todo = pages.map((_, i) => i);
    for (let attempt = 0; attempt < 3; attempt++) {
      for (const i of todo) {
        await this.raw(pages[i], pacing.chunk, pacing.writeGap);
        await sleep(pacing.pageGap);
        if (attempt === 0) onPage(i);
      }
      await sleep(pacing.settle);
      const reply = await this.ask(`Slot ${slot}: save${show ? ' + show' : ''}`, P.saveSlot(slot, show));
      if (reply?.ok) return true;
      if (!reply || attempt === 2) break;

      todo = P.missingPages(reply, pages.length);
      if (!todo.length) break;
      this.log(`Slot ${slot}: resending pages ${todo.join(', ')}`);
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

    let pacing = { chunk, writeGap: 8, pageGap: 30, settle: 75 };
    let recovered = false;
    let sentPages = 0, good = 0;
    try {
      await this.connect();
      for (const [label, command] of [
        ['Clock', P.timeSync()], ['Play in order', P.playInOrder()], ['Wipe slides', P.deleteAllSlides()],
      ]) {
        const reply = await this.ask(label, command);
        if (!reply?.ok) throw new Error(`${label} was not confirmed. See the send log.`);
      }
      for (let k = 0; k < payloads.length; k++) {
        const slot = k + 1;
        let lastPage = -1;
        const onPage = (index) => {
          if (index <= lastPage) return;
          lastPage = index;
          onProgress(++sentPages / totalPages, `Slot ${slot} of ${payloads.length}`);
        };
        const show = slot === payloads.length;
        let saved;
        try {
          saved = await this.sendSlot(slot, show, payloads[k], packets[k], pacing, onPage);
        } catch (error) {
          if (error.name !== 'NetworkError' && error.name !== 'InvalidStateError') throw error;
          this.log(`Slot ${slot}: Bluetooth transfer interrupted: ${error.message}`);
        }
        if (!saved && !recovered) {
          recovered = true;
          pacing = { chunk: Math.min(chunk, 100), writeGap: 18, pageGap: 60, settle: 200 };
          this.log(`Slot ${slot}: reconnecting to retry with ${pacing.chunk}-byte writes, paced ${pacing.writeGap} ms apart`);
          this.disconnect();
          await sleep(500);
          try {
            await this.connect();
            saved = await this.sendSlot(slot, show, payloads[k], packets[k], pacing, onPage);
          } catch (error) {
            this.log(`Slot ${slot}: retry failed: ${error.message}`);
          }
        }
        if (!saved) {
          this.log(`Slot ${slot}: save not confirmed. Stopping transfer (${good} slots confirmed).`);
          break;
        }
        good++;
        await sleep(100);
      }
      onProgress(sentPages / totalPages, `${good} of ${payloads.length} slots saved`);
      return good;
    } finally {
      this.disconnect();
    }
  }
}
