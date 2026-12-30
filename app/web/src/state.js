import { signal, computed, effect } from '@preact/signals';

const get = (k, d) => { try { return JSON.parse(localStorage.getItem('fd.' + k)) ?? d; } catch { return d; } };
export const saved = (key, initial) => { const s = signal(get(key, initial)); effect(() => localStorage.setItem('fd.' + key, JSON.stringify(s.value))); return s; };

/* The key arrives once in the address (#key=...), then lives in this browser only. */
const found = /^#key=([\w-]+)$/.exec(location.hash)?.[1];
if (found) { localStorage.setItem('fd.key', JSON.stringify(found)); history.replaceState(null, '', location.pathname); }
export const key = () => get('key', '');

export const theme = saved('theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
export const prefs = saved('prefs', { font: 14, wrap: false, minimap: false, suggest: true });
export const layout = saved('layout', { side: 240, right: 370, dock: 210 });
effect(() => { document.documentElement.dataset.theme = theme.value; });

/* Who I am. Each window can be a different person, which is how several people share one Mac. */
export const myId = signal(sessionStorage.getItem('fd.me') || get('me', ''));
export function become(id) { sessionStorage.setItem('fd.me', id); localStorage.setItem('fd.me', JSON.stringify(id)); myId.value = id; }
export const host = signal(true), team = signal(null);
export const people = signal([]), AI = { id: 'ai', name: 'Foundry AI', color: '#d9e650' }, person = id => id === 'ai' ? AI : people.value.find(p => p.id === id);
export const me = computed(() => person(myId.value) || null);

/* the open project */
export const EMPTY = { tasks: [], events: [], channels: ['general'], chat: [], log: [], focus: {} };
export const project = signal(null), conn = signal('connecting'), gone = signal(''), view = signal('overview');
export const board = signal(EMPTY), tree = signal([]), online = signal([]), ports = signal([]);
export const tabs = signal([]), active = signal(null), cursor = signal({ line: 1, col: 1 });
export const terms = signal([]), term = signal(null), diags = signal({}), markers = signal({}), git = signal({ repo: true, files: [], branch: '' });
export const side = signal('files'), right = saved('right', null), dock = saved('dock', true), dockTab = signal('term'), channel = signal('general'), doc = signal(null), commit = signal(null);
export const models = signal(null), model = saved('model', ''), review = signal(null), ask = signal(null), previewAt = signal(null), following = signal(null), party = signal(null);
export const reads = saved('reads', {});
export const current = computed(() => tabs.value.find(t => t.id === active.value) || null);
export const problems = computed(() => Object.entries(markers.value).flatMap(([path, l]) => l.map(m => ({ path, ...m }))).sort((a, b) => a.severity - b.severity || a.path.localeCompare(b.path) || a.line - b.line));
export const focus = computed(() => board.value.tasks.find(t => t.id === board.value.focus[myId.value]) || null);
const readKey = c => `${project.value?.slug}/${c}`;
export const unread = c => { const at = reads.value[readKey(c)] || 0; return board.value.chat.filter(m => m.ch === c && m.at > at && m.uid !== myId.value).length; };
export const markRead = c => { const last = board.value.chat.findLast(m => m.ch === c)?.at || 0; if ((reads.value[readKey(c)] || 0) < last) reads.value = { ...reads.value, [readKey(c)]: last }; };

/* messages, dialogs, menus */
export const toasts = signal([]), dialog = signal(null), menu = signal(null), palette = signal(null);
let n = 0;
export function toast(text, kind = '') { const id = ++n; toasts.value = [...toasts.value.slice(-3), { id, text, kind }]; setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id); }, kind === 'bad' ? 7000 : 3000); }
export const attempt = async fn => { try { return await fn(); } catch (e) { toast(e.message, 'bad'); } };
export const confirmAsk = (title, text, yes, danger = true) => new Promise(done => { dialog.value = { kind: 'confirm', title, text, yes, danger, done }; });
export const promptAsk = (title, label, value = '', yes = 'Save') => new Promise(done => { dialog.value = { kind: 'prompt', title, label, value, yes, done }; });

export async function fetchKey(method, url, body) {
  let r; try { r = await fetch(url, { method, headers: { 'X-Foundry-Key': key(), ...(body && !(body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}) }, body: body instanceof Blob ? body : body && JSON.stringify(body) }); }
  catch { throw new Error('Foundry is not running. Double-click OPEN.command to start it.'); }
  if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'That did not work.'), { status: r.status });
  return r;
}
export const http = (...a) => fetchKey(...a).then(r => r.json());
/** Copying needs a fallback, because browsers limit it on pages that are not on this Mac. */
export async function copy(text, said = 'Copied.') {
  try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement('textarea'); t.value = text; (document.querySelector('dialog[open]:last-of-type') || document.body).append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); if (!ok) return toast('The browser blocked copying.', 'bad'); }
  toast(said);
}
export function go(path) { history.pushState(null, '', path); dispatchEvent(new PopStateEvent('popstate')); }
export function download(name, data, type = 'text/plain') { const a = document.createElement('a'), u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }

/* dates */
export const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const day = s => new Date(s + 'T00:00');
export const addDays = (s, k) => { const d = day(s); d.setDate(d.getDate() + k); return iso(d); };
export const nice = (s, o = { day: 'numeric', month: 'short' }) => s ? day(s).toLocaleDateString(undefined, o) : '';
export const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : s < 604800 ? `${Math.floor(s / 86400)} d ago` : nice(iso(new Date(t))); };
export const spent = s => s < 60 ? '' : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;

/* tasks */
export const STATES = [['todo', 'To do'], ['doing', 'In progress'], ['review', 'Review'], ['done', 'Done']];
export const progress = t => t.status === 'done' ? 1 : t.checks.length ? t.checks.filter(c => c.done).length / t.checks.length : { todo: 0, doing: 0.4, review: 0.8 }[t.status];
export const late = t => t.status !== 'done' && !!t.due && t.due < iso();
export function health(p, tasks) {
  const total = tasks.length, done = tasks.filter(t => t.status === 'done').length, pct = total ? tasks.reduce((a, t) => a + progress(t), 0) / total : 0, overdue = tasks.filter(late).length;
  let time = null; if (p.end && p.start && p.end > p.start) time = Math.min(1, Math.max(0, (Date.now() - day(p.start)) / (day(addDays(p.end, 1)) - day(p.start))));
  const left = p.end ? Math.round((day(p.end) - day(iso())) / 864e5) : null, gap = time === null ? 0 : time - pct;
  const [say, tone] = !total ? ['No tasks yet', 'mut'] : done === total ? ['All done', 'ok'] : left !== null && left < 0 ? [`${-left} ${left === -1 ? 'day' : 'days'} over`, 'bad'] : overdue ? [`${overdue} overdue`, 'bad'] : gap > 0.25 ? ['Behind schedule', 'bad'] : gap > 0.1 ? ['Slipping a little', 'warn'] : time === null ? [`${total - done} to go`, 'info'] : ['On track', 'ok'];
  return { total, done, pct, overdue, time, left, say, tone };
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const keys = s => isMac ? s.replace('Mod', '⌘').replace('Shift', '⇧').replace('Enter', '↵').replaceAll('+', '') : s.replace('Mod', 'Ctrl');
