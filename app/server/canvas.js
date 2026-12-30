// The shared whiteboard. Items are small records; the latest change to an item wins.
import fs from 'node:fs';
import { writeJson } from './store.js';

const TYPES = new Set(['note', 'box', 'oval', 'text', 'pen', 'arrow', 'task']), MAX = 3000;
const num = (v, d = 0, lo = -1e6, hi = 1e6) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v * 10) / 10)) : d;
const end = e => e && typeof e.id === 'string' ? { id: e.id.slice(0, 20) } : { x: num(e?.x), y: num(e?.y) };
function tidy(id, i, by) {
  if (!i || !TYPES.has(i.t)) return null;
  const o = { id, t: i.t, x: num(i.x), y: num(i.y), z: num(i.z, 0, 0, 1e9), c: num(i.c, 0, 0, 6), by: i.by ? String(i.by).slice(0, 20) : by };
  if (i.t === 'arrow') return { ...o, a: end(i.a), b: end(i.b) };
  if (i.t === 'pen') { if (!Array.isArray(i.p) || i.p.length < 4 || i.p.length > 6000) return null; return { ...o, p: i.p.slice(0, i.p.length & ~1).map(v => num(v)) }; }
  Object.assign(o, { w: num(i.w, 160, 20, 5000), h: num(i.h, 120, 20, 5000) });
  return i.t === 'task' ? { ...o, task: String(i.task).slice(0, 20) } : { ...o, text: String(i.text ?? '').slice(0, 2000) };
}
export class Canvas {
  constructor(file) { this.file = file; this.items = new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).map(i => [i.id, i]) : []); }
  /** Returns the changes that were accepted, ready to pass on to everyone else. */
  apply(ops, by) {
    const out = [];
    for (const { id, set } of (Array.isArray(ops) ? ops : []).slice(0, MAX)) {
      if (!/^[\w-]{4,20}$/.test(id)) continue;
      if (!set) { if (this.items.delete(id)) out.push({ id }); continue; }
      if (!this.items.has(id) && this.items.size >= MAX) continue;
      const i = tidy(id, set, by); if (i) { this.items.set(id, i); out.push({ id, set: i }); }
    }
    if (out.length) this.timer ||= setTimeout(() => this.save(), 800); return out;
  }
  save() { clearTimeout(this.timer); this.timer = null; writeJson(this.file, [...this.items.values()]); }
  flush() { if (this.timer) this.save(); }
  view() { return [...this.items.values()]; }
}
