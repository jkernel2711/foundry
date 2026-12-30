// The frame around every screen: navigation, the "working on" strip, search and dialogs.
import { useEffect, useRef, useState } from 'preact/hooks';
import * as S from './state.js';
import * as X from './studio.js';
import { Avatar, Icon, IconButton, Logo, Modal, PersonSelect, Rich, openMenu } from './ui.jsx';
import { MeButton, TeamButton } from './home.jsx';
import { Code } from './code.jsx';
import { Overview } from './overview.jsx';
import { Board } from './board.jsx';
import { Docs, Chat } from './talk.jsx';
import { Calendar, History } from './time.jsx';
import { Right } from './side.jsx';
import { Canvas } from './canvas.jsx';

const VIEWS = [['overview', 'Overview'], ['board', 'Board'], ['code', 'Code'], ['canvas', 'Canvas'], ['docs', 'Docs'], ['chat', 'Chat'], ['calendar', 'Calendar'], ['history', 'History']];

export function Workspace({ slug }) {
  const el = useRef();
  useEffect(() => {
    const at = location.pathname.split('/')[3]; S.view.value = VIEWS.some(v => v[0] === at) ? at : 'overview'; X.start(slug, el.current);
    const key = e => {
      if (!(S.isMac ? e.metaKey : e.ctrlKey)) return; const k = e.key.toLowerCase();
      const f = k === 'k' || k === 'p' ? () => { S.palette.value = S.palette.value === null ? '' : null; } : /^[1-8]$/.test(k) && !e.shiftKey ? () => X.show(VIEWS[k - 1][0]) : k === 'enter' && !e.target.closest?.('form') ? (e.shiftKey ? X.run : X.runFile) : k === 's' ? () => X.editor.getAction('editor.action.formatDocument')?.run().then(() => S.toast('Foundry saves as you type.')) : k === 'j' ? () => { X.show('code'); S.dock.value = !S.dock.value; } : k === 'f' && e.shiftKey ? () => { X.show('code'); S.side.value = 'search'; } : null;
      if (f) { e.preventDefault(); e.stopPropagation(); f(); }
    };
    addEventListener('keydown', key, true); return () => { removeEventListener('keydown', key, true); X.stop(); };
  }, []);
  const p = S.project.value, v = S.view.value, d = S.dialog.value;
  useEffect(() => { if (p) document.title = `${p.name} · Foundry`; }, [p?.name]);
  if (S.gone.value) return <main class="gate"><div><Logo s={44} /><h1>This project cannot open</h1><p>{S.gone.value}</p><button class="btn hot" onClick={() => S.go('/')}>All projects</button></div><div hidden ref={el} /></main>;
  const lead = S.following.value && S.person(S.following.value), badge = { chat: S.board.value.channels.reduce((n, c) => n + S.unread(c), 0), code: S.git.value.files.length };
  return <div class={'shell' + (S.right.value ? ' has-right' : '')} style={{ '--right': S.layout.value.right + 'px' }}>
    <nav class="rail" aria-label="Project"><a href="/" aria-label="All projects" title="All projects" onClick={e => { e.preventDefault(); S.go('/'); }}><Logo s={32} /></a>
      {VIEWS.map(([id, name], i) => <button class={v === id ? 'on' : ''} aria-current={v === id ? 'page' : undefined} title={`${name} (${S.keys('Mod+' + (i + 1))})`} onClick={() => { S.following.value = null; X.show(id); }}><Icon n={id} s={20} /><span>{name}</span>{badge[id] > 0 && <i class={id}>{badge[id]}</i>}</button>)}</nav>
    <header class="top"><button class="pname" onClick={X.settings} title="Project settings">{p?.name || ''}</button><Focus /><span class="grow" />
      <button class="find" onClick={() => { S.palette.value = ''; }}><Icon n="search" s={16} /><span>Search or do anything</span><kbd>{S.keys('Mod+K')}</kbd></button>
      <div class="crew">{S.online.value.filter(o => o.id !== S.myId.value).map(o => <button class={S.following.value === o.id ? 'on' : ''} aria-pressed={S.following.value === o.id} title={`${S.person(o.id)?.name} is in ${o.path || o.view || 'the project'}. Click to follow them`} onClick={() => X.toggleFollow(o.id)}><Avatar id={o.id} s={28} /></button>)}</div>
      <TeamButton slug={slug} />
      <button class={'btn small' + (S.right.value === 'ai' ? ' on' : '')} onClick={() => { S.right.value = S.right.value === 'ai' ? null : 'ai'; }}><Icon n="spark" s={16} /> AI</button><button class={'btn small' + (S.right.value === 'preview' ? ' on' : '')} onClick={() => { S.right.value = S.right.value === 'preview' ? null : 'preview'; }}><Icon n="eye" s={16} /> Preview</button>
      <RunButton /><MeButton /></header>
    <div class={'stage' + (lead ? ' led' : '')} style={lead ? { '--c': lead.color } : {}}>{lead && <div class="leadbar">Following {lead.name}<button onClick={() => { S.following.value = null; }}>Stop</button></div>}{p ? v === 'overview' ? <Overview /> : v === 'board' ? <Board /> : v === 'canvas' ? <Canvas /> : v === 'docs' ? <Docs /> : v === 'chat' ? <Chat /> : v === 'calendar' ? <Calendar /> : v === 'history' ? <History /> : null : <div class="loading">Opening the project</div>}<Code refEl={el} hidden={v !== 'code' || !p} /></div>
    {S.right.value && p && <><Split k="right" from="right" min={280} max={820} /><Right /></>}
    {S.conn.value === 'off' && <div class="offline" role="alert">Foundry stopped. Start OPEN.command again: your typing is kept in this window until then.</div>}
    {S.palette.value !== null && <Palette />}{d?.kind === 'task' && <TaskDialog key={d.id || 'new'} d={d} />}{d?.kind === 'project' && p && <ProjectDialog p={p} />}{d?.kind === 'prefs' && <Prefs />}{d?.kind === 'plan' && <Plan />}
  </div>;
}
function RunButton() {
  const r = S.terms.value.find(t => t.run && t.exit === null);
  return r ? <button class="btn small bad" onClick={() => X.call('term.close', { id: r.id })}><Icon n="stop" s={16} /> Stop</button> : <button class="btn small hot" title={`Run the project (${S.keys('Mod+Shift+Enter')})`} onClick={X.run}><Icon n="play" s={16} /> Run</button>;
}
function Focus() {
  const t = S.focus.value; if (!t) return S.board.value.tasks.some(x => x.status !== 'done') ? <button class="nowon none" onClick={e => openMenu(e, [{ head: 'What are you working on?' }, ...S.board.value.tasks.filter(x => x.status !== 'done').slice(0, 12).map(x => ({ label: `#${x.n} ${x.title}`, do: () => X.call('task.focus', { id: x.id }) }))])}><Icon n="target" s={16} /> Pick a task to work on</button> : null;
  return <div class="nowon"><i class="pulse" /><button class="f-name" onClick={() => X.openTask(t.id)} title="Your edits and commits count towards this task"><small>Working on #{t.n}</small>{t.title}</button>{t.secs >= 60 && <span class="f-time">{S.spent(t.secs)}</span>}<IconButton icon="check" s={17} label="Finish this task" onClick={() => X.call('task.move', { id: t.id, status: 'done' })} /><IconButton icon="x" s={15} label="Stop working on this" onClick={() => X.call('task.focus', { id: null })} /></div>;
}
export function Split({ k, from, min, max }) {
  const row = from === 'top', down = e => { e.preventDefault(); const t = e.currentTarget, a = row ? e.clientY : e.clientX, v = S.layout.value[k], s = from === 'left' ? 1 : -1; t.setPointerCapture(e.pointerId); document.body.classList.add('dragging'); const mv = m => { S.layout.value = { ...S.layout.value, [k]: Math.round(Math.max(min, Math.min(max, v + s * ((row ? m.clientY : m.clientX) - a)))) }; }; const up = () => { t.removeEventListener('pointermove', mv); document.body.classList.remove('dragging'); }; t.addEventListener('pointermove', mv); t.addEventListener('lostpointercapture', up, { once: true }); };
  return <div class={'split ' + k} role="separator" tabIndex={0} aria-label="Resize panel" aria-orientation={row ? 'horizontal' : 'vertical'} aria-valuenow={S.layout.value[k]} aria-valuemin={min} aria-valuemax={max} onPointerDown={down} onKeyDown={e => { const d = { ArrowLeft: -20, ArrowUp: -20, ArrowRight: 20, ArrowDown: 20 }[e.key]; if (d) { e.preventDefault(); S.layout.value = { ...S.layout.value, [k]: Math.max(min, Math.min(max, S.layout.value[k] + (from === 'left' ? d : -d))) }; } }} />;
}

function Palette() {
  const [q, setQ] = useState(''), [i, setI] = useState(0), shut = () => { S.palette.value = null; }, open = S.board.value;
  const acts = [['New task', () => { S.dialog.value = { kind: 'task', task: {} }; }], ['Plan with AI', () => { S.dialog.value = { kind: 'plan' }; }], ['New file', () => X.newItem('')], ['Run the project', X.run], ['Run this file', X.runFile], ['New terminal', X.newTerm], ['Commit changes', () => { X.show('code'); S.side.value = 'git'; }], ['Search inside files', () => { X.show('code'); S.side.value = 'search'; }], ['Write a status report', X.saveReport], ['Export tasks as a spreadsheet (.csv)', X.tasksCsv], ['Export the calendar (.ics)', X.calendarIcs], ['Editor settings', () => { S.dialog.value = { kind: 'prefs' }; }], ['Project settings', X.settings], ['Switch theme', () => { S.theme.value = S.theme.value === 'dark' ? 'light' : 'dark'; }], ['All projects', () => S.go('/')], ...(S.host.value ? [['Add teammates', () => { S.team.value = S.project.value.slug; }]] : []), ...VIEWS.map(([id, n]) => ['Go to ' + n, () => X.show(id)])];
  const w = q.toLowerCase().replace(/^#/, '').split(/\s+/).filter(Boolean), hit = s => w.every(x => s.toLowerCase().includes(x)), out = [];
  for (const t of open.tasks) if (q && hit(`${t.n} ${t.title}`)) out.push({ g: 'Task', icon: 'board', t: `#${t.n} ${t.title}`, do: () => X.openTask(t.id) });
  for (const f of S.tree.value) if (!f.d && q && hit(f.p)) out.push({ g: X.isDoc(f.p) ? 'Doc' : 'File', icon: X.isDoc(f.p) ? 'docs' : 'file', t: f.p, do: () => X.isDoc(f.p) ? X.openDoc(f.p) : X.openFile(f.p) });
  for (const [t, f] of acts) if (hit(t)) out.push({ g: 'Action', icon: 'right', t, do: f });
  if (q) for (const m of open.chat.toReversed()) if (hit(m.text)) out.push({ g: 'Message in #' + m.ch, icon: 'chat', t: m.text.slice(0, 120), do: () => { S.channel.value = m.ch; X.show('chat'); } });
  const list = out.slice(0, 60), pick = x => { shut(); x?.do(); };
  return <Modal title="Search or do anything" onClose={shut}><input class="p-in" autofocus value={q} placeholder="A task, file, doc, message or action" aria-label="Search" spellcheck={false} onInput={e => { setQ(e.target.value); setI(0); }} onKeyDown={e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d && list.length) { e.preventDefault(); setI((i + d + list.length) % list.length); } else if (e.key === 'Enter') { e.preventDefault(); pick(list[i]); } }} />
    <div class="p-out">{list.map((x, n) => <button class={n === i ? 'on' : ''} ref={e => n === i && e?.scrollIntoView({ block: 'nearest' })} onMouseMove={() => n !== i && setI(n)} onClick={() => pick(x)}><Icon n={x.icon} s={16} /><span>{x.t}</span><small>{x.g}</small></button>)}{!list.length && <p class="mut">Nothing matches “{q}”.</p>}</div></Modal>;
}

/* ---------- a task ---------- */
function TaskDialog({ d }) {
  const live = d.id && S.board.value.tasks.find(t => t.id === d.id), shut = () => { S.dialog.value = null; };
  const [t, set] = useState(() => ({ title: '', desc: '', who: S.myId.value, due: '', priority: 'medium', status: 'todo', blocked: '', checks: [], ...(d.task || {}), ...(live || {}) })), [more, setMore] = useState(''), dirty = useRef(false);
  const up = x => { dirty.current = true; set(o => ({ ...o, ...x })); };
  if (d.id && !live) return <Modal title="Task" onClose={shut}><p>This task was deleted.</p></Modal>;
  const save = async () => { const checks = more.trim() ? [...t.checks, { text: more, done: false }] : t.checks, x = { ...t, checks, id: live?.id }; if (live && !dirty.current && !more.trim()) return shut(); if (live) { x.status = t.status === live.status ? undefined : t.status; } const r = await X.call('task.save', { task: x }); if (r) { shut(); if (!live) S.toast(`#${r.n} added.`); } };
  const mine = live && S.focus.value?.id === live.id;
  return <Modal wide title={live ? `Task #${live.n}` : 'New task'} onClose={() => dirty.current && live ? save() : shut()}><form class="task-form" onSubmit={e => { e.preventDefault(); save(); }}><div class="t-main">
    <input class="t-title" value={t.title} onInput={e => up({ title: e.target.value })} required maxLength={160} placeholder="What needs doing?" aria-label="Title" autofocus={!live} />
    <label class="field">Details<textarea rows={4} value={t.desc} onInput={e => up({ desc: e.target.value })} placeholder="What it should do. Mention files or other tasks like #1." /></label>
    <div class="field"><span>Done when</span><ul class="checks">{t.checks.map((c, i) => <li><input type="checkbox" checked={c.done} aria-label={`Done: ${c.text}`} onChange={() => up({ checks: t.checks.with(i, { ...c, done: !c.done }) })} /><input value={c.text} aria-label="Checklist item" maxLength={200} onInput={e => up({ checks: t.checks.with(i, { ...c, text: e.target.value }) })} /><IconButton icon="x" s={14} label="Remove" onClick={() => up({ checks: t.checks.toSpliced(i, 1) })} /></li>)}<li><Icon n="plus" s={14} /><input value={more} placeholder="Add something that must be true" aria-label="New checklist item" maxLength={200} onInput={e => setMore(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (more.trim()) { up({ checks: [...t.checks, { text: more.trim(), done: false }] }); setMore(''); } } }} /></li></ul></div>
    {live && (live.commits.length > 0 || live.files.length > 0) && <div class="t-code"><h3>Code for this task</h3>{live.commits.toReversed().map(c => <button type="button" onClick={() => { shut(); S.commit.value = c.id; X.show('history'); }}><Icon n="branch" s={15} /><span>{c.msg}</span><small>{c.who}, {S.ago(c.at)}</small></button>)}<div class="files">{live.files.map(f => <button type="button" class="ref" onClick={() => { shut(); X.openFile(f); }}>{f}</button>)}</div></div>}
  </div><aside>
    <label class="field">Status<select value={t.status} onChange={e => up({ status: e.target.value })}>{S.STATES.map(([v, n]) => <option value={v}>{n}</option>)}</select></label>
    <label class="field">Owner<PersonSelect value={t.who} onChange={e => up({ who: e.target.value })} /></label><label class="field">Due<input type="date" value={t.due} onInput={e => up({ due: e.target.value })} /></label>
    <label class="field">Priority<select value={t.priority} onChange={e => up({ priority: e.target.value })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
    <label class="field">Blocked by<input value={t.blocked} maxLength={200} placeholder="Nothing" onInput={e => up({ blocked: e.target.value })} /></label>{live?.secs >= 60 && <p class="mut"><Icon n="clock" s={15} /> {S.spent(live.secs)} of coding</p>}
  </aside><footer>{live && <><IconButton icon="trash" label="Delete task" onClick={async () => { shut(); if (await S.confirmAsk(`Delete #${live.n}?`, live.title, 'Delete task')) X.call('task.delete', { id: live.id }); }} /><span class="grow" />{live.status !== 'done' && <><button type="button" class="btn" onClick={() => X.buildTask({ ...live, ...t })}><Icon n="spark" s={16} /> Build with AI</button>{!mine && <button type="button" class="btn" onClick={async () => { if (dirty.current) await save(); X.call('task.focus', { id: live.id }); shut(); X.show('code'); }}><Icon n="target" s={16} /> Start working</button>}</>}</>}<button class="btn hot">{live ? 'Save' : 'Add task'}</button></footer></form></Modal>;
}
function Plan() {
  const [goal, setGoal] = useState(S.project.value.about || ''), [list, setList] = useState(null), [busy, setBusy] = useState(false), [on, setOn] = useState({}), job = useRef('plan' + Date.now()), shut = () => { if (busy) X.call('ai.stop', { job: job.current }); S.dialog.value = null; };
  const ask = async e => { e.preventDefault(); if (!S.model.value) return S.toast('Open Ollama on this Mac to use the AI.', 'bad'); setBusy(true); const r = await X.call('ai.plan', { model: S.model.value, goal, job: job.current }); setBusy(false); if (r) { setList(r); setOn(Object.fromEntries(r.map((_, i) => [i, true]))); } }, n = Object.values(on).filter(Boolean).length;
  return <Modal title="Plan with AI" wide onClose={shut}>{!list ? <form onSubmit={ask}><label class="field">What do you want to finish?<textarea rows={4} required value={goal} autofocus onInput={e => setGoal(e.target.value)} placeholder="A two player mode with a shared score and a rematch button" /></label><p class="mut">The AI on this Mac reads your file list and suggests tasks. You choose which ones to keep.</p><footer><button class="btn hot" disabled={busy}>{busy ? 'Planning' : 'Suggest tasks'}</button></footer></form>
    : <form onSubmit={async e => { e.preventDefault(); await X.call('task.many', { tasks: list.filter((_, i) => on[i]) }); S.dialog.value = null; X.show('board'); S.toast(`${n} ${n === 1 ? 'task' : 'tasks'} added.`); }}><ul class="plan">{list.map((t, i) => <li class={on[i] ? '' : 'off'}><label><input type="checkbox" checked={on[i]} onChange={() => setOn(o => ({ ...o, [i]: !o[i] }))} /><span><b>{t.title}</b><small>{t.desc}</small>{t.checks.length > 0 && <small class="mut">Done when: {t.checks.join('; ')}</small>}</span></label></li>)}</ul><footer><button type="button" class="btn" onClick={() => setList(null)}>Change the goal</button><button class="btn hot" disabled={!n}>Add {n} {n === 1 ? 'task' : 'tasks'}</button></footer></form>}</Modal>;
}
function ProjectDialog({ p }) {
  const shut = () => { S.dialog.value = null; };
  return <Modal title="Project settings" onClose={shut}><form onSubmit={e => { e.preventDefault(); const f = e.target; X.call('settings', { name: f.pname.value, about: f.about.value, run: f.run.value, start: f.start.value, end: f.end.value, internet: f.net.checked }).then(() => { shut(); S.toast('Project settings saved.'); }); }}>
    <label class="field">Name<input name="pname" defaultValue={p.name} required maxLength={60} /></label><label class="field">What are you building?<input name="about" defaultValue={p.about} maxLength={600} /></label>
    <div class="two"><label class="field">Started<input type="date" name="start" defaultValue={p.start} /></label><label class="field">Finish by<input type="date" name="end" defaultValue={p.end} /></label></div>
    <label class="field">Run command<input name="run" class="mono" defaultValue={p.run} placeholder="node server.js" /><small>Servers should listen on 127.0.0.1 and the PORT variable, which is {p.port} here.</small></label>
    <label class="tick"><input type="checkbox" name="net" defaultChecked={p.internet} disabled={!S.host.value} /><span><b>Let this project use the internet</b><small>Off keeps its code on this laptop. Turn it on to install packages with npm or pip. Applies to terminals and runs you start next.</small></span></label><footer><button class="btn hot">Save</button></footer></form></Modal>;
}
function Prefs() { const p = S.prefs.value, set = x => { S.prefs.value = { ...p, ...x }; }; return <Modal title="Editor settings" onClose={() => { S.dialog.value = null; }}><label class="field">Text size: {p.font}<input type="range" min={11} max={22} value={p.font} onInput={e => set({ font: +e.target.value })} /></label>{[['suggest', 'Suggest code with AI while I type. Tab accepts'], ['wrap', 'Wrap long lines'], ['minimap', 'Show the code map']].map(([k, n]) => <label class="tick"><input type="checkbox" checked={p[k]} onChange={() => set({ [k]: !p[k] })} /><span>{n}</span></label>)}</Modal>; }
