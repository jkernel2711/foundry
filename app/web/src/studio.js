// The open project's actions. Screens call these; none of them draw anything.
import { batch } from '@preact/signals';
import * as S from './state.js';
import { Live } from './live.js';
import { Docs } from './docs.js';
import { monaco, createEditor, connectLanguages, setSources, pathOf } from './monaco.js';
import { refs } from './ui.jsx';

export let live, docs, editor;
const { attempt, toast } = S;
let offs = [], first = true, started = false;
const IMG = /\.(png|jpe?g|gif|webp|ico|svg)$/i, fire = (n, detail) => dispatchEvent(new CustomEvent(n, { detail }));
export const isDoc = p => /\.md$/i.test(p);
export const call = (m, p) => attempt(() => live.call(m, p));

export function start(slug, el) {
  batch(() => { S.project.value = null; S.conn.value = 'connecting'; S.gone.value = ''; S.board.value = S.EMPTY; S.tree.value = []; S.tabs.value = []; S.active.value = null; S.markers.value = {}; S.diags.value = {}; S.review.value = null; S.term.value = null; S.channel.value = 'general'; S.doc.value = null; S.commit.value = null; S.ports.value = []; S.ask.value = null; S.following.value = null; S.previewAt.value = null; });
  first = true; editor = createEditor(el); live = new Live(slug); docs = new Docs(live, editor); live.ready = () => attempt(hello);
  refs.task = openTask; refs.file = (f, line) => isDoc(f) && !line ? openDoc(f) : openFile(f, { line });
  Object.assign(live.on, {
    board: d => { const had = S.board.value.chat.length, won = d.tasks?.find(t => t.status === 'done' && S.board.value.tasks.some(o => o.id === t.id && o.status !== 'done')), by = won && d.log?.findLast(l => l.kind === 'done' && l.n === won.n)?.uid; if (won) { S.party.value = { color: S.person(by)?.color || '#d9e650', at: Date.now() }; toast(`${by === S.myId.value ? 'You' : S.person(by)?.name || 'Someone'} finished #${won.n} ${won.title}`); } S.board.value = { ...S.board.value, ...d }; if (d.chat && d.chat.length > had) heard(d.chat.at(-1)); },
    tree: t => { S.tree.value = t; sourcesSoon(); }, online: o => { S.online.value = o; follow(); }, 'chat.part': d => { S.board.value = { ...S.board.value, chat: S.board.value.chat.map(m => m.id === d.id ? { ...m, text: d.text } : m) }; }, people: p => { S.people.value = p; }, project: p => { S.project.value = p; },
    'term.list': t => { S.terms.value = t; if (!t.some(x => x.id === S.term.value)) S.term.value = t.at(-1)?.id ?? null; }, 'term.data': d => fire('fd-term', d),
    ports: p => { const fresh = p.find(x => !S.ports.value.includes(x)); S.ports.value = p; if (fresh && started) { started = false; showPreview('port:' + fresh); } },
    diag: d => { S.diags.value = { ...S.diags.value, [d.path]: d.items }; docs.mark(d.path, d.items); }, git: () => gitSoon(), saved: p => fire('fd-saved', p), saveError: d => toast(`${d.path} could not be saved: ${d.message}`, 'bad'), ai: d => fire('fd-ai', d),
    closed: p => { const was = S.tabs.value.some(t => t.id === 'file:' + p); docs.close(p, true); closeTab('file:' + p); if (S.doc.value === p) S.doc.value = null; if (was) toast(`${p} was deleted.`); },
    moved: ({ from, to }) => { docs.close(from, true); if (S.doc.value === from) S.doc.value = to; const i = S.tabs.value.findIndex(t => t.id === 'file:' + from); if (i < 0) return; const was = S.active.value === 'file:' + from; S.tabs.value = S.tabs.value.with(i, { id: 'file:' + to, kind: 'file', path: to }); if (was) openFile(to, { stay: true }); },
  });
  const k = monaco.KeyMod.CtrlCmd, C = monaco.KeyCode, act = (id, label, keybindings, run) => editor.addAction({ id: 'fd.' + id, label, keybindings, run, contextMenuGroupId: '1_fd' });
  editor.addCommand(k | C.KeyZ, () => docs.undo()); editor.addCommand(k | monaco.KeyMod.Shift | C.KeyZ, () => docs.undo(true));
  act('edit', 'Change with AI', [k | C.KeyI], editWithAi); act('explain', 'Explain with AI', [], () => askAi('Explain this code.', 'ask', true)); act('task', 'Make a task from this line', [], () => { const p = S.current.value?.path, l = editor.getPosition().lineNumber; if (p) S.dialog.value = { kind: 'task', task: { title: '', desc: `See ${p}:${l}` } }; });
  let t; const tell = () => { clearTimeout(t); t = setTimeout(() => live.up && live.call('presence', { view: S.view.value, path: S.view.value === 'code' ? S.current.value?.path : S.view.value === 'docs' ? S.doc.value : null, line: editor.getPosition()?.lineNumber }).catch(() => { }), 200); };
  editor.onDidChangeModelContent(e => { if (!e.isFlush && editor.hasTextFocus()) S.following.value = null; });
  editor.onDidChangeCursorPosition(e => { S.cursor.value = { line: e.position.lineNumber, col: e.position.column }; tell(); });
  offs = [connectLanguages(live, openFile), S.active.subscribe(tell), S.view.subscribe(tell), S.doc.subscribe(tell), S.tabs.subscribe(keep), S.active.subscribe(keep), () => clearTimeout(t),
    monaco.editor.onDidChangeMarkers(uris => { const next = { ...S.markers.value }; for (const u of uris) { if (u.scheme !== 'file') continue; const l = monaco.editor.getModelMarkers({ resource: u }).filter(m => m.severity >= 4).map(m => ({ line: m.startLineNumber, col: m.startColumn, message: m.message, severity: m.severity === 8 ? 1 : 2 })); l.length ? next[pathOf(u)] = l : delete next[pathOf(u)]; } S.markers.value = next; }).dispose];
}
export function stop() { offs.forEach(f => typeof f === 'function' && f()); live.close(); docs.destroy(); editor.dispose(); clearTimeout(gt); clearTimeout(st); }
async function hello() {
  const h = await live.call('hello');
  batch(() => { S.people.value = h.people; S.project.value = h.project; S.board.value = h.board; S.tree.value = h.tree; S.terms.value = h.terms; S.ports.value = h.ports; S.online.value = h.online; S.diags.value = h.diags; if (!h.terms.some(t => t.id === S.term.value)) S.term.value = h.terms.at(-1)?.id ?? null; });
  live.call('ai.models').then(m => { S.models.value = m; if (!m.includes(S.model.value)) S.model.value = m.find(x => /coder/i.test(x)) || m[0] || ''; }, () => { });
  refreshGit(); sourcesSoon();
  if (!first) { for (const p of await docs.resync()) closeTab('file:' + p); fire('fd-back'); return; }
  first = false; const last = JSON.parse(sessionStorage.getItem('fd.tabs.' + h.project.slug) || 'null'), has = p => h.tree.some(f => f.p === p && !f.d);
  const pick = last?.files.filter(has) || []; if (!pick.length) { const main = ['game.js', 'index.html', 'main.py', 'main.cpp', 'server.js', 'docs/Home.md'].find(has); if (main) pick.push(main); }
  S.tabs.value = pick.map(p => ({ id: 'file:' + p, kind: 'file', path: p })); if (pick.length) openFile(pick.includes(last?.active) ? last.active : pick[0], { stay: true });
}
function keep() { const s = S.project.value?.slug; if (s && !first) sessionStorage.setItem('fd.tabs.' + s, JSON.stringify({ files: S.tabs.value.filter(t => t.kind === 'file').map(t => t.path), active: S.current.value?.path })); }
function heard(m) { const seen = S.view.value === 'chat' && S.channel.value === m.ch && document.hasFocus(); if (seen || m.uid === S.myId.value) return; const n = S.me.value.name.split(/\s+/)[0]; if (new RegExp(`@${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(m.text)) toast(`${S.person(m.uid)?.name || 'Someone'} mentioned you in #${m.ch}`); }
let gt, st;
const gitSoon = () => { clearTimeout(gt); gt = setTimeout(() => { refreshGit(); fire('fd-git'); }, 300); };
export async function refreshGit() { try { S.git.value = await live.call('git.status'); } catch { } }
function sourcesSoon() { clearTimeout(st); st = setTimeout(async () => { if (S.tree.value.some(f => /\.[jt]sx?$/.test(f.p))) try { setSources(await live.call('sources')); } catch { } }, 500); }

/* ---------- moving around ---------- */
export const show = v => { if (S.view.value !== v) { S.view.value = v; history.replaceState(null, '', `/p/${S.project.value?.slug || live.slug}/${v}`); } };
export const openTask = id => { S.dialog.value = { kind: 'task', id }; };
export const openDoc = p => { S.doc.value = p; show('docs'); };
export const showPreview = at => { S.right.value = 'preview'; if (at) S.previewAt.value = { at }; };
export async function openFile(path, { line, col = 1, quiet, stay } = {}) {
  if (!quiet && !stay) show('code');
  if (IMG.test(path) && !quiet) return openTab({ id: 'image:' + path, kind: 'image', path });
  try { await docs.open(path); } catch (e) { if (!quiet) { closeTab('file:' + path); toast(e.message, 'bad'); } return; }
  const tab = { id: 'file:' + path, kind: 'file', path };
  if (quiet) { if (!S.tabs.value.some(t => t.id === tab.id)) S.tabs.value = [...S.tabs.value, tab]; return; }
  openTab(tab); docs.show(path); if (line) { editor.setPosition({ lineNumber: line, column: col }); editor.revealLineInCenter(line, 0); } if (!stay) editor.focus();
}
export function openTab(tab) { batch(() => { S.tabs.value = S.tabs.value.some(t => t.id === tab.id) ? S.tabs.value : [...S.tabs.value, tab]; S.active.value = tab.id; }); }
export const pickTab = t => t.kind === 'file' ? openFile(t.path) : openTab(t);
export function closeTab(id) {
  const i = S.tabs.value.findIndex(t => t.id === id); if (i < 0) return; const t = S.tabs.value[i], rest = S.tabs.value.filter(x => x.id !== id); S.tabs.value = rest;
  if (t.kind === 'file' && S.doc.value !== t.path) docs.close(t.path);
  if (S.active.value === id) { const n = rest[Math.min(i, rest.length - 1)]; n ? n.kind === 'file' ? openFile(n.path, { stay: true }) : openTab(n) : (S.active.value = null); }
}

/* ---------- following someone ---------- */
let lastSeen = '';
export function follow() {
  const o = S.online.value.find(x => x.id === S.following.value); if (!S.following.value) return; if (!o) { S.following.value = null; return; }
  const now = [o.view, o.path, o.line].join(); if (now === lastSeen) return; lastSeen = now;
  if (o.view === 'code' && o.path) { show('code'); openFile(o.path, { line: o.line, stay: true }); } else if (o.view === 'docs' && o.path) openDoc(o.path); else if (o.view) show(o.view);
}
export const toggleFollow = id => { lastSeen = ''; S.following.value = S.following.value === id ? null : id; follow(); };

/* ---------- files ---------- */
export async function newItem(dir, folder) { const p = await S.promptAsk(folder ? 'New folder' : 'New file', dir ? `Name, inside ${dir}` : 'Name. Use / to put it in a folder', '', 'Create'); if (p) attempt(async () => { const f = await live.call('file.create', { path: (dir ? dir + '/' : '') + p, dir: folder }); if (!folder) openFile(f); }); }
export async function renameItem(path) { const to = await S.promptAsk('Rename or move', 'Path', path, 'Rename'); if (to && to !== path) call('file.rename', { from: path, to }); }
export async function deleteItem(path) { if (await S.confirmAsk(`Delete ${path.split('/').pop()}?`, 'It moves to data/trash inside the Foundry folder.', 'Delete')) call('file.delete', { path }); }
export async function upload(files, dir = '') { for (const f of files) await attempt(async () => { await S.http('POST', `/api/upload?p=${S.project.value.slug}&path=${encodeURIComponent((dir ? dir + '/' : '') + f.name)}`, new Blob([f])); toast(`${f.name} added.`); }); }

/* ---------- running ---------- */
export const runnable = p => /\.(py|[cm]?js|m?ts|cpp|cc|cxx|c|java|rs|go|sh|zsh)$/i.test(p || '');
export const isPage = p => /\.html?$/i.test(p || '');
const showTerm = id => { show('code'); S.dock.value = true; S.dockTab.value = 'term'; S.term.value = id; };
export function runFile() { const p = S.current.value?.kind === 'file' && S.current.value.path; if (isPage(p)) return showPreview('page:' + p); if (!runnable(p)) return toast('Open a code file to run it.'); return attempt(async () => { started = true; showTerm(await live.call('run', { path: p })); }); }
export function run() { if (S.project.value.run) return attempt(async () => { started = true; showTerm(await live.call('run', {})); }); if (S.tree.value.some(f => f.p === 'index.html')) return showPreview('page:index.html'); return runnable(S.current.value?.path) ? runFile() : settings(); }
export const newTerm = () => attempt(async () => showTerm(await live.call('term.new', {})));
export const settings = () => { S.dialog.value = { kind: 'project' }; };

/* ---------- AI ---------- */
export function selection() { const s = editor?.getSelection(), m = editor?.getModel(); return S.view.value === 'code' && S.current.value?.kind === 'file' && s && m && !s.isEmpty() ? m.getValueInRange(s) : null; }
export function askAi(text, mode = 'ask', send) { S.right.value = 'ai'; S.ask.value = { text, mode, send }; }
export function buildTask(t) { S.dialog.value = null; call('task.focus', { id: t.id }); show('code'); askAi(`Task #${t.n}: ${t.title}${t.desc ? '\n' + t.desc : ''}${t.checks.length ? '\nIt is done when:\n' + t.checks.map(c => '- ' + c.text).join('\n') : ''}`, 'build', true); }
export async function editWithAi() {
  const m = editor.getModel(), sel = editor.getSelection(), path = S.current.value?.path; if (!m || !path) return; if (!S.model.value) return toast('Open Ollama on this Mac to use the AI.', 'bad');
  const code = m.getValueInRange(sel), what = await S.promptAsk(code ? `Change lines ${sel.startLineNumber} to ${sel.endLineNumber}` : `Add code at line ${sel.startLineNumber}`, 'What should it do?', '', 'Write it'); if (!what) return;
  toast('Writing. This can take a moment.');
  attempt(async () => { const all = m.getValue(), a = m.getOffsetAt(sel.getStartPosition()), b = m.getOffsetAt(sel.getEndPosition()); const out = await live.call('ai.rewrite', { model: S.model.value, path, before: all.slice(0, a), after: all.slice(b), code, instruction: what }); if (out) openReview([{ path, before: all, after: all.slice(0, a) + out + all.slice(b) }]); });
}
export function openReview(changes) { S.review.value = changes; show('code'); openTab({ id: 'review', kind: 'review', path: 'Review changes' }); }
const drop = list => { const left = (S.review.value || []).filter(c => !list.some(x => x.path === c.path)); S.review.value = left.length ? left : null; if (!left.length) closeTab('review'); return left.length; };
export const reject = drop;
export const accept = list => attempt(async () => { await live.call('files.apply', { changes: list.map(c => ({ path: c.path, before: c.before, content: c.after })) }); const more = drop(list); toast(list.length === 1 ? `${list[0].path} updated.` : `${list.length} files updated.`); const f = list.find(c => c.after !== null); if (!more && f) openFile(f.path); if (!more) S.side.value = 'git'; });

/* ---------- moving data in and out ---------- */
const csv = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; };
export function tasksCsv() { const rows = [['Number', 'Title', 'Status', 'Owner', 'Priority', 'Due', 'Blocked by', 'Coding minutes', 'Description'], ...S.board.value.tasks.map(t => [t.n, t.title, S.STATES.find(s => s[0] === t.status)[1], S.person(t.who)?.name || '', t.priority, t.due, t.blocked, Math.round(t.secs / 60), t.desc])]; S.download(`${S.project.value.slug}-tasks.csv`, '\ufeff' + rows.map(r => r.map(csv).join(',')).join('\r\n'), 'text/csv'); }
const ie = s => String(s).replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
export function calendarIcs() {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), D = d => d.replaceAll('-', ''), ev = [];
  const add = (id, title, d, time, mins, note) => { let when = `DTSTART;VALUE=DATE:${D(d)}\r\nDTEND;VALUE=DATE:${D(S.addDays(d, 1))}`; if (time) { const e = new Date(`${d}T${time}`); e.setMinutes(e.getMinutes() + mins); const pad = n => String(n).padStart(2, '0'); when = `DTSTART:${D(d)}T${time.replace(':', '')}00\r\nDTEND:${D(S.iso(e))}T${pad(e.getHours())}${pad(e.getMinutes())}00`; } ev.push(`BEGIN:VEVENT\r\nUID:${id}@foundry.local\r\nDTSTAMP:${stamp}\r\n${when}\r\nSUMMARY:${ie(title)}${note ? '\r\nDESCRIPTION:' + ie(note) : ''}\r\nEND:VEVENT`); };
  for (const e of S.board.value.events) add(e.id, e.title, e.date, e.time, e.mins, e.note); for (const t of S.board.value.tasks) if (t.due && t.status !== 'done') add(t.id, `#${t.n} ${t.title}`, t.due, '', 0, t.desc);
  if (!ev.length) return toast('There is nothing on the calendar yet.'); S.download(`${S.project.value.slug}.ics`, `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Foundry//EN\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR\r\n`, 'text/calendar');
}
export function parseIcs(text) {
  const un = s => s.replace(/\\n/gi, '\n').replace(/\\([\\;,])/g, '$1');
  const when = v => { const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?/.exec(v || ''); if (!m) return null; return m[4] ? new Date(m[7] ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) : new Date(m[1], m[2] - 1, m[3], m[4], m[5])) : { all: `${m[1]}-${m[2]}-${m[3]}` }; };
  return text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).map(b => { const g = k => new RegExp(`^${k}(?:;[^:\\n]*)?:(.*)$`, 'm').exec(b)?.[1].trim(), a = when(g('DTSTART')), z = when(g('DTEND')); if (!a) return null; const title = un(g('SUMMARY') || 'Untitled').slice(0, 160), note = un(g('DESCRIPTION') || '').slice(0, 4000); return a.all ? { title, note, kind: 'meeting', date: a.all } : { title, note, kind: 'meeting', date: S.iso(a), time: a.toTimeString().slice(0, 5), mins: z instanceof Date ? (z - a) / 6e4 : 30 }; }).filter(Boolean);
}
export function report() {
  const p = S.project.value, b = S.board.value, h = S.health(p, b.tasks), who = t => S.person(t.who)?.name || 'nobody yet', week = Date.now() - 7 * 864e5, L = [`# ${p.name}: status on ${S.nice(S.iso(), { day: 'numeric', month: 'long', year: 'numeric' })}`, '', `**${h.say}.** ${h.done} of ${h.total} tasks finished${p.end ? `, due ${S.nice(p.end)}` : ''}.`];
  const sec = (t, l) => { if (l.length) L.push('', `## ${t}`, '', ...l); };
  sec('Finished this week', b.tasks.filter(t => t.doneAt > week).map(t => `- #${t.n} ${t.title} (${who(t)})`)); sec('In progress', b.tasks.filter(t => t.status === 'doing' || t.status === 'review').map(t => `- #${t.n} ${t.title} (${who(t)}${t.due ? `, due ${S.nice(t.due)}` : ''})`));
  sec('Needs attention', b.tasks.filter(t => t.status !== 'done' && (t.blocked || S.late(t))).map(t => `- #${t.n} ${t.title}: ${t.blocked ? 'blocked by ' + t.blocked : 'was due ' + S.nice(t.due)}`)); sec('Next', b.tasks.filter(t => t.status === 'todo').slice(0, 5).map(t => `- #${t.n} ${t.title}`));
  const c = b.log.filter(l => l.kind === 'commit' && l.at > week && l.commit); sec('Code', c.length ? [`${c.length} ${c.length === 1 ? 'commit' : 'commits'} this week. Latest: ${c.at(-1).text}`] : []); return L.join('\n') + '\n';
}
export const saveReport = () => attempt(async () => { let n = `docs/Status ${S.iso()}.md`, i = 2; while (S.tree.value.some(f => f.p === n)) n = `docs/Status ${S.iso()} (${i++}).md`; openDoc(await live.call('file.create', { path: n, content: report() })); });
