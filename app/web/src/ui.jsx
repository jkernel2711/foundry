// Small shared pieces: icons, avatars, dialogs, menus, messages and formatted text.
import { useEffect, useRef, useState } from 'preact/hooks';
import * as S from './state.js';

const P = {
  overview: 'M3 13h4l3-8 4 14 3-6h4', board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14', docs: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', chat: 'M4 5h16v11H10l-4 4v-4H4z', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  history: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4l3 2', plus: 'M12 5v14M5 12h14', canvas: 'M4 4h16v16H4zM8 15l3-4 2 2 3-5', 'cv-pick': 'M6 3l12 9-6 1 3 7-3 1-3-7-3 4z', 'cv-pan': 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', 'cv-note': 'M4 4h16v10l-6 6H4zM20 14h-6v6', 'cv-box': 'M4 6h16v12H4z', 'cv-oval': 'M12 6c5 0 9 2.7 9 6s-4 6-9 6-9-2.7-9-6 4-6 9-6z', 'cv-text': 'M5 7V5h14v2M12 5v14M9 19h6', 'cv-arrow': 'M5 19L19 5M10 5h9v9', 'cv-pen': 'M4 20l1-5L16 4l4 4L9 19z', x: 'M6 6l12 12M18 6L6 18', play: 'M8 5l11 7-11 7z', stop: 'M7 7h10v10H7z', spark: 'M12 3l2 6.5L20.5 12 14 14.5 12 21l-2-6.5L3.5 12 10 9.5z', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', more: 'M5 12h.01M12 12h.01M19 12h.01',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5', branch: 'M7 4v16M7 14c0-4 10-2 10-7M17 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3', folder: 'M3 6h6l2 2h10v11H3z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', right: 'M9 6l6 6-6 6', left: 'M15 6l-6 6 6 6', down: 'M6 9l6 6 6-6', check: 'M5 12.5l4.5 4.5L19 7.5', send: 'M12 20V5M6 11l6-6 6 6', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', reload: 'M20 12a8 8 0 1 1-2.5-5.8L20 8.5M20 4v4.5h-4.5', out: 'M8 5H5v14h14v-3M12 4h8v8M20 4l-9 9', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', flag: 'M6 21V4h12l-3 4 3 4H6', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2', target: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', term: 'M5 7l5 5-5 5M12 17h7', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', team: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20c0-4 2.5-6 6-6s6 2 6 6M16 5.5a3 3 0 0 1 0 5.5M17.5 14.5c2.200.7 3.5 2.5 3.500 5.5', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3',
};
export const Icon = ({ n, s = 18 }) => <svg class="ic" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={n === 'more' ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[n]} /></svg>;
export const IconButton = ({ icon, label, s, class: c = '', ...r }) => <button type="button" class={'icb ' + c} aria-label={label} title={label} {...r}><Icon n={icon} s={s} /></button>;
export const Logo = ({ s = 28 }) => <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--hot)" /><path d="M9 25V7h15M9 16h11" fill="none" stroke="var(--on-hot)" stroke-width="4.6" /><circle cx="23.5" cy="23.5" r="3" fill="var(--on-hot)" /></svg>;
export const Avatar = ({ id, p = S.person(id), s = 26 }) => <span class="av" style={{ width: s + 'px', height: s + 'px', fontSize: s * 0.42 + 'px', background: p?.color || 'var(--line)' }} title={p?.name || 'Nobody yet'} role="img" aria-label={p?.name || 'Nobody yet'}>{p ? p.name.split(/\s+/).map(w => [...w][0]).slice(0, 2).join('').toUpperCase() : '?'}</span>;
export const Empty = ({ title, children }) => <div class="empty"><b>{title}</b>{children}</div>;
export const PersonSelect = ({ value, none = 'Nobody yet', ...r }) => <select value={value} {...r}><option value="">{none}</option>{S.people.value.map(p => <option value={p.id}>{p.name}</option>)}</select>;

export function Modal({ title, onClose, wide, children }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); (d.querySelector('[autofocus]') || d.querySelector('input,textarea,button:not(.icb)'))?.focus(); }, []);
  return <dialog ref={ref} class={'modal' + (wide ? ' wide' : '')} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }} onMouseDown={e => { if (e.target === ref.current) onClose(); }}><div class="m-in"><header><h2>{title}</h2><IconButton icon="x" label="Close" onClick={onClose} /></header>{children}</div></dialog>;
}
export const openMenu = (e, items) => { e.preventDefault(); e.stopPropagation(); const r = e.type === 'contextmenu' ? { left: e.clientX, bottom: e.clientY, right: e.clientX } : e.currentTarget.getBoundingClientRect(); S.menu.value = { x: r.left, y: r.bottom + 4, r: r.right, items: items.filter(Boolean) }; };
function Menu({ m }) {
  const ref = useRef(), [at, setAt] = useState({ left: 0, top: 0, visibility: 'hidden' }), shut = () => { S.menu.value = null; };
  useEffect(() => { const el = ref.current, b = el.getBoundingClientRect(), from = document.activeElement; setAt({ left: Math.max(8, m.x + b.width > innerWidth - 8 ? m.r - b.width : m.x) + 'px', top: Math.max(8, Math.min(m.y, innerHeight - b.height - 8)) + 'px' }); setTimeout(() => el.querySelector('button')?.focus()); return () => from?.isConnected && document.activeElement === document.body && from.focus(); }, [m]);
  return <div class="scrim" onMouseDown={shut} onContextMenu={e => { e.preventDefault(); shut(); }}><div ref={ref} class="menu" role="menu" style={at} onMouseDown={e => e.stopPropagation()} onKeyDown={e => { const l = [...ref.current.querySelectorAll('button')], i = l.indexOf(document.activeElement), k = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (e.key === 'Escape') shut(); else if (k) { e.preventDefault(); l[(i + k + l.length) % l.length]?.focus(); } }}>
    {m.items.map(i => i.head ? <div class="m-head">{i.head}</div> : <button role="menuitem" class={i.danger ? 'danger' : ''} onClick={() => { shut(); i.do(); }}>{i.icon}{i.label}{i.on && <Icon n="check" s={16} />}</button>)}</div></div>;
}
function Ask({ d }) {
  const end = v => { S.dialog.value = null; d.done(v); }, ref = useRef(); useEffect(() => ref.current?.select(), []);
  return <Modal title={d.title} onClose={() => end(null)}><form onSubmit={e => { e.preventDefault(); end(d.kind === 'confirm' ? true : ref.current.value.trim() || null); }}>
    {d.kind === 'confirm' ? <p>{d.text}</p> : <label class="field">{d.label}<input ref={ref} defaultValue={d.value} required autofocus maxLength={600} /></label>}
    <footer><button type="button" class="btn" onClick={() => end(null)}>Cancel</button><button class={'btn ' + (d.kind === 'confirm' && d.danger ? 'bad' : 'hot')}>{d.yes}</button></footer></form></Modal>;
}
/** Sparks when somebody finishes a task. */
function Party({ p }) {
  const ref = useRef();
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const c = ref.current, x = c.getContext('2d'), k = devicePixelRatio || 1, W = innerWidth, H = innerHeight; c.width = W * k; c.height = H * k; x.scale(k, k); let raf, n = 0;
    const tint = [p.color, '#d9e650', '#67dba4', '#7fcbff', '#ff8787'], bits = Array.from({ length: 110 }, (_, i) => { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, s = 7 + Math.random() * 13; return { x: W / 2, y: H - 70, dx: Math.cos(a) * s * 1.5, dy: Math.sin(a) * s, r: 3 + Math.random() * 5, c: tint[i % 5], w: Math.random() * 6 }; });
    const go = () => { x.clearRect(0, 0, W, H); for (const b of bits) { b.x += b.dx; b.y += b.dy; b.dy += 0.34; b.dx *= 0.985; b.w += 0.2; x.globalAlpha = Math.max(0, 1 - n / 95); x.fillStyle = b.c; x.save(); x.translate(b.x, b.y); x.rotate(b.w); x.fillRect(-b.r, -b.r / 2, b.r * 2, b.r); x.restore(); } if (n++ < 95) raf = requestAnimationFrame(go); else S.party.value = null; }; go(); return () => cancelAnimationFrame(raf);
  }, [p]);
  return <canvas ref={ref} class="party" aria-hidden="true" />;
}
export function Overlays() {
  const d = S.dialog.value;
  return <>{d && (d.kind === 'confirm' || d.kind === 'prompt') && <Ask key={d.title} d={d} />}{S.menu.value && <Menu m={S.menu.value} />}{S.party.value && <Party p={S.party.value} />}<div class="toasts" role="status" popover="manual" ref={e => { if (e && !e.matches(':popover-open')) e.showPopover?.(); }}>{S.toasts.value.map(t => <div key={t.id} class={'toast ' + t.kind}>{t.text}</div>)}</div></>;
}

/* ---------- people ---------- */
export function PersonForm({ p, first, onDone }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  return <form onSubmit={async e => { e.preventDefault(); setBusy(true); const f = e.target; try { const r = await S.http('POST', '/api/person', { id: p?.id, name: f.pname.value, role: f.role.value }); onDone(r); } catch (x) { setErr(x.message); setBusy(false); } }}>
    <label class="field">Name<input name="pname" defaultValue={p?.name} required maxLength={40} autofocus /></label><label class="field">Role, if you like<input name="role" defaultValue={p?.role} maxLength={60} placeholder="Design, backend, testing" /></label>
    {err && <p class="err">{err}</p>}<footer><button class="btn hot" disabled={busy}>{first ? 'Open Foundry' : p ? 'Save' : 'Add person'}</button></footer></form>;
}

/* ---------- formatted text ---------- */
export const refs = { task: () => { }, file: () => { } }; // filled in by the workspace
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)]+)|(?<![\w&])#(\d{1,5})\b|(?<![\w/])@([\p{L}\p{N}_-]+)|((?:[\w.-]+\/)*[\w-]+\.(?:jsx?|mjs|tsx?|py|cpp|hpp|c|h|css|html|json|md|java|rs|go|sh)(?::\d+)?)\b/gu;
export function inline(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index)); at = m.index + m[0].length;
    if (m[1]) out.push(<code>{m[1].slice(1, -1)}</code>); else if (m[2]) out.push(<b>{inline(m[2].slice(2, -2))}</b>); else if (m[3]) out.push(<i>{m[3].slice(1, -1)}</i>);
    else if (m[4]) out.push(<a href={m[5]} target="_blank" rel="noreferrer">{m[4]}</a>); else if (m[6]) out.push(<a href={m[6]} target="_blank" rel="noreferrer">{m[6]}</a>);
    else if (m[7]) { const t = S.board.value.tasks.find(t => t.n === +m[7]); out.push(t ? <button type="button" class={'ref s-' + t.status} title={t.title} onClick={() => refs.task(t.id)}>#{t.n}</button> : m[0]); }
    else if (m[8]) { const p = m[8].toLowerCase() === 'ai' ? S.AI : S.people.value.find(p => p.name.split(/\s+/)[0].toLowerCase() === m[8].toLowerCase()); out.push(p ? <b class={'at' + (p.id === S.myId.value ? ' me' : '')}>@{m[8]}</b> : m[0]); }
    else { const [f, l] = m[9].split(':'); out.push(S.tree.value.some(x => x.p === f) ? <button type="button" class="ref" onClick={() => refs.file(f, +l || undefined)}>{m[9]}</button> : m[9]); }
  }
  if (at < text.length) out.push(text.slice(at)); return out;
}
export function Rich({ text, onCheck }) {
  const L = text.split('\n'), out = []; let i = 0;
  while (i < L.length) {
    const l = L[i]; let m;
    if (/^\s*```/.test(l)) { const lang = l.replace(/^\s*```/, '').trim(), b = []; i++; while (i < L.length && !/^\s*```\s*$/.test(L[i])) b.push(L[i++]); i++; const code = b.join('\n'); out.push(<div class="fence"><span>{lang || 'text'}<button type="button" onClick={() => S.copy(code)}>Copy</button></span><pre>{code}</pre></div>); continue; }
    if (m = /^(#{1,4})\s+(.*)/.exec(l)) { const H = 'h' + (m[1].length + 1); out.push(<H>{inline(m[2])}</H>); i++; continue; }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) { out.push(<hr />); i++; continue; }
    if (/^>\s?/.test(l)) { const b = []; while (i < L.length && /^>\s?/.test(L[i])) b.push(L[i++].replace(/^>\s?/, '')); out.push(<blockquote>{inline(b.join('\n'))}</blockquote>); continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(L[i + 1] || '')) { const cells = r => r.trim().slice(1, -1).split('|').map(c => c.trim()), head = cells(l), rows = []; i += 2; while (i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) rows.push(cells(L[i++])); out.push(<div class="tbl"><table><thead><tr>{head.map(c => <th>{inline(c)}</th>)}</tr></thead><tbody>{rows.map(r => <tr>{r.map(c => <td>{inline(c)}</td>)}</tr>)}</tbody></table></div>); continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const items = [], num = /^\s*\d/.test(l);
      while (i < L.length && (m = /^(\s*)([-*]|\d+\.)\s+(.*)/.exec(L[i]))) { const n = i, c = /^\[([ xX])\]\s+(.*)/.exec(m[3]), pad = { marginLeft: 20 + Math.min(4, m[1].length / 2) * 18 + 'px' }; items.push(c ? <li class="ck" style={pad}><label><input type="checkbox" checked={c[1] !== ' '} disabled={!onCheck} onChange={() => onCheck(n)} /><span>{inline(c[2])}</span></label></li> : <li style={pad}>{inline(m[3])}</li>); i++; }
      out.push(num ? <ol>{items}</ol> : <ul>{items}</ul>); continue;
    }
    if (!l.trim()) { i++; continue; }
    const b = [l]; i++; while (i < L.length && L[i].trim() && !/^(\s*```|#{1,4}\s|>|\s*([-*]|\d+\.)\s|\s*\|)/.test(L[i])) b.push(L[i++]); out.push(<p>{inline(b.join('\n'))}</p>);
  }
  return <div class="rich">{out}</div>;
}
export const Diff = ({ text }) => <pre class="diff">{text.split('\n').map(l => <span class={/^(\+\+\+|---|index |new file|deleted file|similarity|rename )/.test(l) ? 'mut' : l.startsWith('diff --git') ? 'df' : l.startsWith('@@') ? 'at' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''}>{l.startsWith('diff --git') ? l.replace(/^diff --git a\/.* b\//, '') : l}{'\n'}</span>)}</pre>;
