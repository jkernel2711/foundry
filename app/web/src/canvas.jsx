// The team whiteboard: notes, shapes, arrows, drawing and live task cards, with everyone's cursors.
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import * as S from './state.js';
import * as X from './studio.js';
import { Avatar, Icon, IconButton, openMenu } from './ui.jsx';

const TOOLS = [['pick', 'Select', 'v'], ['pan', 'Move around', 'h'], ['note', 'Sticky note', 'n'], ['box', 'Box', 'r'], ['oval', 'Oval', 'o'], ['text', 'Text', 't'], ['arrow', 'Arrow', 'a'], ['pen', 'Draw', 'p']];
const TINT = ['#ffe27a', '#ffb59e', '#a9e6c4', '#a6d8ff', '#d9c2ff', '#ffb8d6', '#f1ecf2'], SIZE = { note: [180, 140], box: [200, 110], oval: [190, 120], text: [260, 44], task: [240, 104] };
const nid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_-'[b & 63]).join(''), views = new Map();
const bounds = i => { if (i.t === 'pen') { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let k = 0; k < i.p.length; k += 2) { a = Math.min(a, i.p[k]); c = Math.max(c, i.p[k]); b = Math.min(b, i.p[k + 1]); d = Math.max(d, i.p[k + 1]); } return { x: i.x + a, y: i.y + b, w: c - a, h: d - b }; } return i; };
/** Where a line from the middle of a box towards (tx, ty) leaves the box. */
const edge = (b, tx, ty) => { const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy; if (!dx && !dy) return [cx, cy]; const k = Math.min((b.w / 2 + 7) / Math.abs(dx || 1e-9), (b.h / 2 + 7) / Math.abs(dy || 1e-9), 1); return [cx + dx * k, cy + dy * k]; };

export function Canvas() {
  const el = useRef(), items = useRef(new Map()), v = useRef(views.get(S.project.value.slug) || { x: 0, y: 0, z: 1, fresh: true }), [, draw] = useReducer(n => n + 1, 0), [tool, setTool] = useState('pick'), [sel, setSel] = useState([]), [edit, setEdit] = useState(null), [color, setColor] = useState(0), [ready, setReady] = useState(false), g = useRef(null), undo = useRef([]), redo = useRef([]), out = useRef(new Map()), peers = useRef(new Map()), space = useRef(false), R = useRef({});
  const all = [...items.current.values()].sort((a, b) => a.z - b.z), get = id => items.current.get(id), top = () => all.reduce((m, i) => Math.max(m, i.z), 0) + 1;
  const flush = () => { clearTimeout(out.t); out.t = null; if (out.current.size) X.live.note({ t: 'cv', ops: [...out.current].map(([id, set]) => ({ id, set })) }); out.current = new Map(); };
  const put = (id, set) => { set ? items.current.set(id, set) : items.current.delete(id); out.current.set(id, set); out.t ||= setTimeout(flush, 35); draw(); };
  const begin = ids => new Map(ids.map(id => [id, get(id) || null])), commit = before => { const c = [...before].map(([id, b]) => [id, b, get(id) || null]).filter(([, b, a]) => b !== a); if (c.length) { undo.current.push(c); undo.current = undo.current.slice(-100); redo.current = []; } };
  const change = (ids, f) => { const b = begin(ids); for (const id of ids) put(id, f(get(id))); commit(b); }, step = (from, to, k) => { const c = from.current.pop(); if (!c) return; for (const x of c) put(x[0], x[k]); to.current.push(c); setSel([]); };
  const make = (t, x, y, more = {}) => { const id = nid(), [w, h] = SIZE[t] || []; const b = new Map([[id, null]]); put(id, { t, x, y, w, h, z: top(), c: color, by: S.myId.value, text: '', ...more, id }); commit(b); return id; };
  const drop = ids => { const gone = new Set(ids), arrows = all.filter(i => i.t === 'arrow' && (gone.has(i.a.id) || gone.has(i.b.id))).map(i => i.id); change([...new Set([...ids, ...arrows])], () => null); setSel([]); };
  const at = e => { const r = el.current.getBoundingClientRect(); return { x: (e.clientX - r.left - v.current.x) / v.current.z, y: (e.clientY - r.top - v.current.y) / v.current.z }; };
  const zoom = (k, cx, cy) => { const r = el.current.getBoundingClientRect(), o = v.current; cx ??= r.width / 2; cy ??= r.height / 2; const z = Math.max(0.1, Math.min(3, o.z * k)); v.current = { x: cx - (cx - o.x) * z / o.z, y: cy - (cy - o.y) * z / o.z, z }; draw(); };
  const fit = () => { const r = el.current.getBoundingClientRect(), b = [...items.current.values()].filter(i => i.t !== 'arrow').map(bounds); if (!b.length) { v.current = { x: r.width / 2, y: r.height / 2, z: 1 }; return draw(); } const a = Math.min(...b.map(i => i.x)), c = Math.min(...b.map(i => i.y)), w = Math.max(...b.map(i => i.x + i.w)) - a, h = Math.max(...b.map(i => i.y + i.h)) - c, z = Math.min(1.25, (r.width - 140) / (w || 1), (r.height - 190) / (h || 1)); v.current = { z: Math.max(0.1, z), x: (r.width - w * z) / 2 - a * z, y: (r.height - h * z) / 2 - c * z }; draw(); };
  const middle = () => { const r = el.current.getBoundingClientRect(); return { x: (r.width / 2 - v.current.x) / v.current.z, y: (r.height / 2 - v.current.y) / v.current.z }; };
  Object.assign(R.current, { sel, edit, drop, step, change, setTool, setSel, setEdit, top, fit, zoom });

  useEffect(() => {
    const L = X.live; let on = true, told = 0; const load = () => L.call('canvas').then(l => { if (!on) return; items.current = new Map(l.map(i => [i.id, i])); setReady(true); if (v.current.fresh) R.current.fit(); draw(); }, () => { }); load(); addEventListener('fd-back', load);
    L.on.cv = m => { for (const { id, set } of m.ops) if (!out.current.has(id)) set ? items.current.set(id, set) : items.current.delete(id); draw(); };
    L.on.cc = m => { peers.current.set(m.id, { ...m, t: Date.now() }); if (S.following.value === m.id && m.v && el.current) { const r = el.current.getBoundingClientRect(), [x, y, z] = m.v; if (z > 0) v.current = { z, x: r.width / 2 - x * z, y: r.height / 2 - y * z }; } draw(); };
    const old = setInterval(() => { for (const [id, p] of peers.current) if (Date.now() - p.t > 12000) { peers.current.delete(id); draw(); } }, 3000);
    const wheel = e => { e.preventDefault(); S.following.value = null; const r = el.current.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) R.current.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.008)), e.clientX - r.left, e.clientY - r.top); else { v.current = { ...v.current, x: v.current.x - e.deltaX, y: v.current.y - e.deltaY }; draw(); } }; el.current.addEventListener('wheel', wheel, { passive: false });
    R.current.tell = p => { if (Date.now() - told < 45) return; told = Date.now(); const m = middle(); L.note({ t: 'cc', x: p.x, y: p.y, v: [m.x, m.y, v.current.z] }); };
    const key = e => {
      const { sel, edit } = R.current; if (edit || e.target.closest?.('input,textarea,select,dialog,.right,.menu')) return; const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
      if (k === ' ' && !e.target.closest?.('button')) { space.current = e.type === 'keydown'; e.preventDefault(); return draw(); } if (e.type === 'keyup') return;
      const f = mod && k === 'z' ? () => e.shiftKey ? R.current.step(redo, undo, 2) : R.current.step(undo, redo, 1) : mod && k === 'a' ? () => R.current.setSel([...items.current.keys()]) : mod && k === 'd' && sel.length ? () => dup(sel) : (k === 'backspace' || k === 'delete') && sel.length ? () => R.current.drop(sel) : k === 'escape' ? () => { R.current.setSel([]); R.current.setTool('pick'); } : k === 'enter' && sel.length === 1 && 'text' in items.current.get(sel[0]) ? () => R.current.setEdit(sel[0])
        : k.startsWith('arrow') && sel.length ? () => { const s = e.shiftKey ? 40 : 8, d = { arrowleft: [-s, 0], arrowright: [s, 0], arrowup: [0, -s], arrowdown: [0, s] }[k]; R.current.change(sel.filter(i => items.current.get(i).t !== 'arrow'), i => ({ ...i, x: i.x + d[0], y: i.y + d[1] })); } : !mod && TOOLS.find(t => t[2] === k) ? () => R.current.setTool(TOOLS.find(t => t[2] === k)[0]) : !mod && k === '1' ? R.current.fit : null;
      if (f) { e.preventDefault(); f(); }
    };
    addEventListener('keydown', key); addEventListener('keyup', key);
    return () => { on = false; flush(); clearInterval(old); removeEventListener('fd-back', load); removeEventListener('keydown', key); removeEventListener('keyup', key); delete L.on.cv; delete L.on.cc; views.set(L.slug, { ...v.current, fresh: false }); };
  }, []);
  const dup = ids => { const b = new Map(), map = new Map(ids.map(i => [i, nid()])); let z = R.current.top(); for (const [o, id] of map) { const i = get(o), link = e => e.id ? { id: map.get(e.id) || e.id } : { x: e.x + 24, y: e.y + 24 }; b.set(id, null); put(id, { ...i, id, x: i.x + 24, y: i.y + 24, z: z++, by: S.myId.value, ...(i.t === 'arrow' ? { a: link(i.a), b: link(i.b) } : {}) }); } commit(b); R.current.setSel([...map.values()]); };
  const under = p => all.findLast(i => i.t !== 'arrow' && i.t !== 'pen' && p.x >= i.x && p.x <= i.x + i.w && p.y >= i.y && p.y <= i.y + i.h);

  const down = e => {
    if (e.button > 1 || e.target.closest('textarea')) return; if (edit) setEdit(null); S.following.value = null; const p = at(e), hit = e.target.closest('[data-id]')?.dataset.id, corner = e.target.closest('.grip'); el.current.setPointerCapture(e.pointerId); el.current.focus({ preventScroll: true });
    if (e.button === 1 || tool === 'pan' || space.current) { g.current = { k: 'pan', sx: e.clientX, sy: e.clientY, ...v.current }; return; }
    if (corner) { g.current = { k: 'size', id: sel[0], p, o: get(sel[0]), before: begin(sel) }; return; }
    if (tool === 'pen') { g.current = { k: 'pen', pts: [p.x, p.y] }; return draw(); }
    if (tool === 'arrow') { const u = under(p); g.current = { k: 'arrow', a: u ? { id: u.id } : p, p }; return draw(); }
    if (SIZE[tool]) { const [w, h] = SIZE[tool]; const id = make(tool, p.x - (tool === 'text' ? 8 : w / 2), p.y - (tool === 'text' ? 20 : h / 2)); setSel([id]); setEdit(id); setTool('pick'); return; }
    if (hit) { const ids = e.shiftKey ? sel.includes(hit) ? sel.filter(i => i !== hit) : [...sel, hit] : sel.includes(hit) ? sel : [hit]; setSel(ids); const mv = ids.filter(i => get(i).t !== 'arrow'); g.current = { k: 'move', p, os: new Map(mv.map(i => [i, get(i)])), before: begin(mv), moved: false }; return; }
    if (!e.shiftKey) setSel([]); g.current = { k: 'lasso', p, q: p, base: e.shiftKey ? sel : [] }; draw();
  };
  const move = e => {
    const p = at(e), s = g.current; R.current.tell?.(p); if (!s) return;
    if (s.k === 'pan') { v.current = { ...v.current, x: s.x + e.clientX - s.sx, y: s.y + e.clientY - s.sy }; draw(); }
    else if (s.k === 'move') { const dx = p.x - s.p.x, dy = p.y - s.p.y; if (!s.moved && Math.hypot(dx, dy) * v.current.z < 3) return; s.moved = true; for (const [id, o] of s.os) if (get(id)) put(id, { ...get(id), x: Math.round(o.x + dx), y: Math.round(o.y + dy) }); }
    else if (s.k === 'size') { if (get(s.id)) put(s.id, { ...get(s.id), w: Math.max(60, Math.round(s.o.w + p.x - s.p.x)), h: Math.max(36, Math.round(s.o.h + p.y - s.p.y)) }); }
    else if (s.k === 'pen') { for (const c of e.getCoalescedEvents?.() || [e]) { const q = at(c), n = s.pts.length; if (n < 5900 && Math.hypot(q.x - s.pts[n - 2], q.y - s.pts[n - 1]) * v.current.z > 2) s.pts.push(Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10); } draw(); }
    else if (s.k === 'arrow') { s.p = p; draw(); }
    else if (s.k === 'lasso') { s.q = p; const a = Math.min(s.p.x, p.x), b = Math.min(s.p.y, p.y), c = Math.max(s.p.x, p.x), d = Math.max(s.p.y, p.y); setSel([...new Set([...s.base, ...all.filter(i => { if (i.t === 'arrow') return false; const r = bounds(i); return r.x < c && r.x + r.w > a && r.y < d && r.y + r.h > b; }).map(i => i.id)])]); draw(); }
  };
  const up = () => {
    const s = g.current; g.current = null; if (!s) return;
    if ((s.k === 'move' && s.moved) || s.k === 'size') commit(s.before);
    if (s.k === 'pen' && s.pts.length > 3) make('pen', 0, 0, { p: s.pts, w: undefined, h: undefined });
    if (s.k === 'arrow') { const u = under(s.p), b = u ? { id: u.id } : s.p; if (!(s.a.id && s.a.id === b.id) && (s.a.id || b.id || Math.hypot(s.a.x - b.x, s.a.y - b.y) > 12)) { setSel([make('arrow', 0, 0, { a: s.a, b, w: undefined, h: undefined })]); } setTool('pick'); }
    draw();
  };
  const line = i => { const box = e => e.id ? get(e.id) : null, A = box(i.a), B = box(i.b), ca = A ? [A.x + A.w / 2, A.y + A.h / 2] : [i.a.x, i.a.y], cb = B ? [B.x + B.w / 2, B.y + B.h / 2] : [i.b.x, i.b.y]; if ((i.a.id && !A) || (i.b.id && !B)) return null; const p = A ? edge(A, ...cb) : ca, q = B ? edge(B, ...ca) : cb; return `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`; };
  const path = p => { let d = `M${p[0]} ${p[1]}`; for (let k = 2; k < p.length - 2; k += 2) d += `Q${p[k]} ${p[k + 1]} ${(p[k] + p[k + 2]) / 2} ${(p[k + 1] + p[k + 3]) / 2}`; return d + `L${p.at(-2)} ${p.at(-1)}`; };
  const chosen = sel.map(get).filter(Boolean), notes = chosen.filter(i => 'text' in i && i.text.trim()), one = chosen.length === 1 && 'w' in chosen[0] ? chosen[0] : null, V = v.current, s = g.current;
  const toTasks = async () => { let n = 0; for (const i of notes) { const [title, ...rest] = i.text.trim().split('\n'), t = await X.call('task.save', { task: { title: title.slice(0, 160), desc: rest.join('\n') } }); if (t) { n++; change([i.id], o => ({ id: o.id, t: 'task', task: t.id, x: o.x, y: o.y, w: Math.max(o.w, 220), h: Math.max(o.h, 104), z: o.z, c: o.c, by: o.by })); } } if (n) S.toast(`${n} ${n === 1 ? 'task' : 'tasks'} added to the board.`); };
  const addTask = e => { const l = S.board.value.tasks.filter(t => !all.some(i => i.task === t.id)); if (!l.length) return S.toast('Every task is already on the canvas.'); openMenu(e, [{ head: 'Put a task on the canvas' }, ...l.slice(-20).reverse().map(t => ({ label: `#${t.n} ${t.title}`, do: () => { const m = middle(); setSel([make('task', m.x - 120, m.y - 52, { task: t.id, text: undefined })]); } }))]); };
  return <main class="cv"><div ref={el} class={`cv-pad t-${space.current ? 'pan' : tool}`} tabIndex={0} aria-label="Canvas" style={{ backgroundPosition: `${V.x}px ${V.y}px`, backgroundSize: `${28 * V.z}px ${28 * V.z}px` }} onMouseDown={e => { if (!e.target.closest('textarea')) e.preventDefault(); }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    onDblClick={e => { const id = e.target.closest('[data-id]')?.dataset.id, i = id && get(id); if (i?.t === 'task') X.openTask(i.task); else if (i && 'text' in i) setEdit(id); else if (!i && tool === 'pick') { const p = at(e), n = make('note', p.x - 90, p.y - 70); setSel([n]); setEdit(n); } }}>
    <div class="cv-world" style={{ transform: `translate(${V.x}px, ${V.y}px) scale(${V.z})` }}>
      <svg class="cv-ink"><defs><marker id="tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1l8 4-8 4" fill="none" stroke="context-stroke" stroke-width="1.8" stroke-linecap="round" /></marker></defs>
        {all.map(i => { if (i.t === 'arrow') { const d = line(i); return d && <g key={i.id} data-id={i.id} class={sel.includes(i.id) ? 'on' : ''}><path d={d} class="fat" /><path d={d} class="ln" marker-end="url(#tip)" /></g>; } return i.t === 'pen' ? <g key={i.id} data-id={i.id} class={sel.includes(i.id) ? 'on' : ''} transform={`translate(${i.x} ${i.y})`}><path d={path(i.p)} class="fat" /><path d={path(i.p)} class="ln pen" style={{ stroke: `var(--c${i.c})` }} /></g> : null; })}
        {s?.k === 'pen' && s.pts.length > 3 && <path d={path(s.pts)} class="ln pen" style={{ stroke: `var(--c${color})` }} />}{s?.k === 'arrow' && <path d={line({ a: s.a, b: s.p }) || ''} class="ln" marker-end="url(#tip)" />}</svg>
      {all.map(i => { if (!('w' in i) || i.w === undefined) return null; const st = { left: i.x + 'px', top: i.y + 'px', width: i.w + 'px', height: i.h + 'px', '--n': TINT[i.c] }, c = `it ${i.t}${sel.includes(i.id) ? ' on' : ''}`;
        if (i.t === 'task') { const t = S.board.value.tasks.find(t => t.id === i.task); return <div key={i.id} data-id={i.id} class={`${c} s-${t?.status}`} style={st}>{t ? <><small>#{t.n} · {S.STATES.find(x => x[0] === t.status)[1]}</small><b>{t.title}</b><div class="bar"><i style={{ width: S.progress(t) * 100 + '%' }} /></div>{t.who && <Avatar id={t.who} s={22} />}</> : <b>This task was deleted</b>}</div>; }
        return <div key={i.id} data-id={i.id} class={c} style={st}>{edit === i.id ? <textarea ref={e => { if (e && document.activeElement !== e) { e.focus(); e.select(); } }} value={i.text} maxLength={2000} aria-label="Text" onInput={e => { edit !== R.current.was && (R.current.was = edit, R.current.b4 = begin([i.id])); put(i.id, { ...get(i.id), text: e.target.value }); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { setEdit(null); el.current.focus(); } }} onBlur={() => { if (R.current.was === i.id) { commit(R.current.b4); R.current.was = null; } setEdit(x => x === i.id ? null : x); if (i.t === 'text' && !get(i.id)?.text.trim() && get(i.id)) put(i.id, null); }} /> : <span>{i.text}</span>}</div>; })}
      {one && !edit && <i class="grip" style={{ left: one.x + one.w + 'px', top: one.y + one.h + 'px', transform: `translate(-50%, -50%) scale(${1 / V.z})` }} />}
      {s?.k === 'lasso' && <i class="lasso" style={{ left: Math.min(s.p.x, s.q.x) + 'px', top: Math.min(s.p.y, s.q.y) + 'px', width: Math.abs(s.q.x - s.p.x) + 'px', height: Math.abs(s.q.y - s.p.y) + 'px' }} />}
      {[...peers.current.values()].map(c => { const p = S.person(c.id); return p && <div class="cur" key={c.id} style={{ left: c.x + 'px', top: c.y + 'px', '--c': p.color, transform: `scale(${1 / V.z})` }}><svg width="18" height="20" viewBox="0 0 18 20"><path d="M1 1l5.5 17 3-7 7-3z" fill="var(--c)" stroke="#fff" stroke-width="1.3" /></svg><span>{p.name}</span></div>; })}</div></div>
    {ready && !all.length && !s && <div class="cv-hi"><b>Think together</b><p>Double-click anywhere for a sticky note. Turn the good ideas into tasks.</p></div>}
    <div class="cv-tools" role="toolbar" aria-label="Canvas tools">{TOOLS.map(([k, n, key]) => <button aria-pressed={tool === k} aria-label={n} title={`${n} (${key.toUpperCase()})`} onClick={() => { setTool(k); setEdit(null); }}><Icon n={'cv-' + k} s={20} /></button>)}<button aria-label="Put a task on the canvas" title="Put a task on the canvas" onClick={addTask}><Icon n="board" s={20} /></button><u />{TINT.map((t, k) => <button class="tint" style={{ '--n': t }} aria-label={`Colour ${k + 1}`} aria-pressed={color === k} onClick={() => { setColor(k); if (chosen.length) change(sel, i => ({ ...i, c: k })); }} />)}</div>
    {chosen.length > 0 && !edit && <div class="cv-sel"><span>{chosen.length} selected</span>{notes.length > 0 && <button class="btn small hot" onClick={toTasks}>Make {notes.length === 1 ? 'a task' : `${notes.length} tasks`}</button>}<IconButton icon="copy" s={17} label="Duplicate" onClick={() => dup(sel)} /><IconButton icon="trash" s={17} label="Delete" onClick={() => drop(sel)} /></div>}
    <div class="cv-zoom"><IconButton icon="undo" s={17} label="Undo" onClick={() => step(undo, redo, 1)} /><button onClick={() => zoom(1 / 1.25)} aria-label="Zoom out">−</button><button onClick={() => { zoom(1 / V.z); }} title="Back to 100%">{Math.round(V.z * 100)}%</button><button onClick={() => zoom(1.25)} aria-label="Zoom in">+</button><button onClick={fit} title="Show everything (1)">Fit</button></div></main>;
}
