// Live co-editing. One Yjs document per open file; the file on disk stays the source
// of truth, so terminals, Git and the AI all see the same project.
import * as Y from 'yjs';
import { secret } from './store.js';

const b64 = u => Buffer.from(u).toString('base64');
const SAVE_MS = 250, IDLE_MS = 30000;

/** Replace only the part that changed, so cursors elsewhere stay put. */
export function applyText(ytext, next, origin) {
  const cur = ytext.toString();
  if (cur === next) return false;
  let a = 0; const max = Math.min(cur.length, next.length);
  while (a < max && cur[a] === next[a]) a++;
  let b = 0; while (b < max - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
  const low = c => c >= 0xdc00 && c <= 0xdfff;
  if (a && (low(cur.charCodeAt(a)) || low(next.charCodeAt(a)))) a--;
  if (b && (low(cur.charCodeAt(cur.length - b)) || low(next.charCodeAt(next.length - b)))) b--;
  ytext.doc.transact(() => {
    if (cur.length - a - b > 0) ytext.delete(a, cur.length - a - b);
    if (next.length - a - b > 0) ytext.insert(a, next.slice(a, next.length - b));
  }, origin);
  return true;
}

class Room {
  constructor(rooms, path) {
    this.rooms = rooms; this.path = path; this.clients = new Map(); this.epoch = secret(6);
    const raw = rooms.files.readText(path);
    this.crlf = raw.includes('\r\n');
    this.doc = new Y.Doc(); this.text = this.doc.getText('t');
    this.text.insert(0, raw.replace(/\r\n?/g, '\n'));
    this.disk = raw;
    this.doc.on('update', (u, origin) => {
      for (const c of this.clients.keys()) if (c !== origin) c.send({ t: 'u', path: this.path, u: b64(u) });
      if (origin !== 'disk') { this.dirty = true; clearTimeout(this.timer); this.timer = setTimeout(() => this.save(), SAVE_MS); }
      rooms.onChange?.(this);
    });
  }
  value() { return this.text.toString(); }
  save() {
    clearTimeout(this.timer);
    if (!this.dirty || this.gone) return;
    this.dirty = false;
    const out = this.crlf ? this.value().replace(/\n/g, '\r\n') : this.value();
    if (out === this.disk) return;
    try { this.rooms.files.write(this.path, out); this.disk = out; this.rooms.onSave?.(this.path); }
    catch (e) { this.dirty = true; for (const c of this.clients.keys()) c.event('saveError', { path: this.path, message: e.message }); }
  }
  fromDisk() {
    let raw; try { raw = this.rooms.files.readText(this.path); } catch { return; }
    if (raw === this.disk) return;
    this.disk = raw; this.crlf = raw.includes('\r\n');
    if (this.dirty) return this.save(); // someone is typing right now: their version wins
    applyText(this.text, raw.replace(/\r\n?/g, '\n'), 'disk');
  }
}

export class Rooms {
  constructor(files) { this.files = files; this.map = new Map(); }
  get(path) { return this.map.get(path); }
  open(client, path) {
    let r = this.map.get(path);
    if (!r) { r = new Room(this, path); this.map.set(path, r); this.onOpen?.(r); }
    clearTimeout(r.idle);
    if (!r.clients.has(client)) r.clients.set(client, new Map());
    const cursors = [];
    for (const [c, m] of r.clients) if (c !== client) cursors.push(...m.values());
    return { epoch: r.epoch, state: b64(Y.encodeStateAsUpdate(r.doc)), cursors };
  }
  update(client, path, u) {
    const r = this.map.get(path);
    if (!r?.clients.has(client)) return;
    Y.applyUpdate(r.doc, Buffer.from(u, 'base64'), client);
  }
  cursor(client, path, id, u) {
    const r = this.map.get(path), mine = r?.clients.get(client);
    if (!mine || !Number.isInteger(id) || (mine.size > 8 && !mine.has(id))) return;
    mine.set(id, u);
    for (const c of r.clients.keys()) if (c !== client) c.send({ t: 'a', path, u });
  }
  leave(client, path) {
    const r = this.map.get(path), mine = r?.clients.get(client);
    if (!mine) return;
    r.clients.delete(client);
    for (const c of r.clients.keys()) c.send({ t: 'gone', path, ids: [...mine.keys()] });
    if (!r.clients.size) { r.save(); r.idle = setTimeout(() => this.drop(path), IDLE_MS); r.idle.unref?.(); }
  }
  leaveAll(client) { for (const p of [...this.map.keys()]) this.leave(client, p); }
  drop(path) {
    const r = this.map.get(path); if (!r) return;
    r.save(); r.gone = true; clearTimeout(r.idle); this.map.delete(path); r.doc.destroy(); this.onClose?.(path);
  }
  flush() { for (const r of this.map.values()) r.save(); }
  /** Set a file's full content, through the live document when someone has it open. */
  setContent(path, content) {
    const r = this.map.get(path);
    if (r) { applyText(r.text, content.replace(/\r\n?/g, '\n'), 'server'); r.save(); } else this.files.write(path, content);
  }
  content(path) { const r = this.map.get(path); return r ? r.value() : this.files.readText(path); }
}
