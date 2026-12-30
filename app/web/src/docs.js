// Open files as shared documents, bound to the editor.
import * as Y from 'yjs';
import { MonacoBinding } from 'y-monaco';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { monaco, uriOf, toMarkers } from './monaco.js';
import { me, diags } from './state.js';

const enc = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const css = document.head.appendChild(document.createElement('style')), styled = new Set();
function style(id, user) {
  if (styled.has(id) || !user) return; styled.add(id);
  const color = /^#[0-9a-f]{6}$/i.test(user.color) ? user.color : '#888888', name = String(user.name).replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 30).replace(/'/g, "\\'");
  css.append(`.yRemoteSelection-${id}{background:${color}38}.yRemoteSelectionHead-${id}{border-color:${color}}.yRemoteSelectionHead-${id}::after{content:'${name}';background:${color}}`);
}

export class Docs {
  constructor(live, editor) {
    this.live = live; this.editor = editor; this.map = new Map(); this.opening = new Map(); this.views = new Map();
    live.on.u = m => { const d = this.map.get(m.path); if (d) Y.applyUpdate(d.doc, dec(m.u), 'net'); };
    live.on.a = m => this.cursor(m.path, m.u);
    live.on.gone = m => { const d = this.map.get(m.path); if (d) removeAwarenessStates(d.aware, m.ids, 'net'); };
  }
  cursor(path, u) { const d = this.map.get(path); if (!d) return; applyAwarenessUpdate(d.aware, dec(u), 'net'); for (const [id, s] of d.aware.getStates()) if (id !== d.doc.clientID) style(id, s.user); d.binding._rerenderDecorations(); }
  open(path) {
    if (this.map.has(path)) return Promise.resolve(this.map.get(path));
    if (!this.opening.has(path)) this.opening.set(path, this.live.call('doc.open', { path }).then(r => this.start(path, r)).finally(() => this.opening.delete(path)));
    return this.opening.get(path);
  }
  start(path, r, keep) {
    const doc = new Y.Doc(); Y.applyUpdate(doc, dec(r.state), 'net');
    const text = doc.getText('t'), aware = new Awareness(doc);
    const old = this.map.get(path), model = old?.model || monaco.editor.getModel(uriOf(path)) || monaco.editor.createModel(text.toString(), undefined, uriOf(path));
    if (!old) { model.setEOL(0); model.detectIndentation(/\.(py|cpp|cc|c|h|hpp|java|rs|go)$/.test(path) ? false : true, 2); if (/\.(py|cpp|cc|c|h|hpp|java|rs|go)$/.test(path)) model.updateOptions({ tabSize: 4, insertSpaces: !path.endsWith('.go') }); }
    const d = { path, doc, text, aware, model, epoch: r.epoch, offline: false };
    doc.on('update', (u, origin) => { if (origin === 'net') return; if (this.live.up) this.live.note({ t: 'u', path, u: enc(u) }); else d.offline = true; });
    aware.on('update', (_, origin) => { if (origin !== 'net') this.live.note({ t: 'a', path, id: doc.clientID, u: enc(encodeAwarenessUpdate(aware, [doc.clientID])) }); });
    d.binding = new MonacoBinding(text, model, new Set([this.editor]), aware);
    d.undo = new Y.UndoManager(text, { trackedOrigins: new Set([d.binding]), captureTimeout: 400 });
    aware.setLocalStateField('user', { name: me.value.name, color: me.value.color });
    this.map.set(path, d);
    for (const c of r.cursors) this.cursor(path, c);
    if (keep !== undefined && keep !== text.toString()) this.replace(d, keep);
    if (diags.value[path]) this.mark(path, diags.value[path]);
    return d;
  }
  replace(d, next) { const cur = d.text.toString(); let a = 0, b = 0; const m = Math.min(cur.length, next.length); while (a < m && cur[a] === next[a]) a++; while (b < m - a && cur.at(-1 - b) === next.at(-1 - b)) b++; d.doc.transact(() => { d.text.delete(a, cur.length - a - b); d.text.insert(a, next.slice(a, next.length - b)); }); }
  mark(path, items) { const d = this.map.get(path); if (d) monaco.editor.setModelMarkers(d.model, 'server', toMarkers(items)); }
  show(path) {
    const d = this.map.get(path); if (!d) return;
    if (this.shown && this.map.has(this.shown)) this.views.set(this.shown, this.editor.saveViewState());
    this.shown = path; this.editor.setModel(d.model);
    const v = this.views.get(path); if (v) this.editor.restoreViewState(v);
    d.binding._rerenderDecorations();
  }
  undo(redo) { const d = this.map.get(this.shown); if (d) redo ? d.undo.redo() : d.undo.undo(); }
  close(path, silent) {
    const d = this.map.get(path); if (!d) return;
    this.map.delete(path); if (!silent) this.live.note({ t: 'q', id: 0, m: 'doc.close', p: { path } });
    if (this.shown === path) { this.shown = null; this.editor.setModel(null); }
    d.aware.destroy(); d.undo.destroy(); d.model.dispose(); d.doc.destroy();
  }
  /** After a dropped connection: merge what both sides did meanwhile. */
  async resync() {
    const lost = [];
    for (const [path, d] of [...this.map]) {
      try {
        const r = await this.live.call('doc.open', { path });
        if (r.epoch === d.epoch) { Y.applyUpdate(d.doc, dec(r.state), 'net'); this.live.note({ t: 'u', path, u: enc(Y.encodeStateAsUpdate(d.doc)) }); d.aware.setLocalStateField('user', { name: me.value.name, color: me.value.color }); r.cursors.forEach(c => this.cursor(path, c)); d.offline = false; }
        else { const mine = d.offline ? d.text.toString() : undefined; d.binding.destroy(); d.aware.destroy(); d.undo.destroy(); this.start(path, r, mine); d.doc.destroy(); }
      } catch { lost.push(path); }
    }
    return lost;
  }
  destroy() { for (const p of [...this.map.keys()]) this.close(p, true); }
}
