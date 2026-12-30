// One WebSocket per open project: requests, live edits and events.
import { conn, gone, key, myId } from './state.js';

export class Live {
  constructor(slug) { this.slug = slug; this.wait = new Map(); this.on = {}; this.n = 0; this.delay = 300; this.connect(); }
  connect() {
    const ws = this.ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/live?p=${encodeURIComponent(this.slug)}&as=${myId.value}`, ['foundry', 'key.' + key()]);
    ws.onopen = () => { this.delay = 300; conn.value = 'on'; this.ready?.(); };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'r') { const w = this.wait.get(m.id); this.wait.delete(m.id); if (w) m.x ? w.no(Object.assign(new Error(m.x), { binary: m.binary })) : w.ok(m.r); }
      else if (m.t === 'e') this.on[m.e]?.(m.d); else this.on[m.t]?.(m);
    };
    ws.onclose = e => {
      for (const w of this.wait.values()) w.no(new Error('The connection dropped. Try again in a moment.')); this.wait.clear();
      if (this.closed) return;
      const why = { 4001: 'This project was deleted.', 4003: 'The host changed your access. Ask them for a new link if you need one.', 4004: e.reason, 4005: 'The host stopped letting teammates in for now.' }[e.code]; if (why) { this.closed = true; gone.value = why; return; }
      conn.value = 'off'; this.retry = setTimeout(() => this.connect(), this.delay); this.delay = Math.min(this.delay * 1.7, 6000);
    };
  }
  get up() { return this.ws.readyState === 1; }
  call(m, p) { if (!this.up) return Promise.reject(new Error('Foundry is not running. Double-click OPEN.command to start it.')); return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.ws.send(JSON.stringify({ t: 'q', id, m, p })); }); }
  note(m) { if (this.up) this.ws.send(JSON.stringify(m)); }
  close() { this.closed = true; clearTimeout(this.retry); this.ws.close(); }
}
