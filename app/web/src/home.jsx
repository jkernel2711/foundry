import { useEffect, useState } from 'preact/hooks';
import * as S from './state.js';
import { Avatar, Empty, Icon, IconButton, Logo, Modal, PersonForm, openMenu } from './ui.jsx';

export const Gate = ({ title, children }) => <main class="gate"><div><Logo s={44} /><h1>{title}</h1>{children}</div></main>;
export const TeamButton = ({ slug = '' }) => S.host.value ? <button class="btn small" title="Add teammates" onClick={() => { S.team.value = slug; }}><Icon n="team" s={16} /> Team</button> : null;
export function MeButton() {
  const [form, setForm] = useState(null), me = S.me.value;
  return <><button class="mebtn" aria-label={`${me.name}. Your options`} onClick={e => openMenu(e, [...(S.host.value && S.people.value.length > 1 ? [{ head: 'Use this window as' }, ...S.people.value.map(p => ({ label: p.name, icon: <Avatar p={p} s={22} />, on: p.id === me.id, do: () => S.become(p.id) }))] : []), S.host.value && { label: 'Team', icon: <Icon n="team" />, do: () => { S.team.value = S.project.value && location.pathname !== '/' ? S.project.value.slug : ''; } }, { label: 'Edit my name and role', icon: <Icon n="gear" />, do: () => setForm(me) },
    { label: S.theme.value === 'dark' ? 'Light theme' : 'Dark theme', icon: <Icon n="sun" />, do: () => { S.theme.value = S.theme.value === 'dark' ? 'light' : 'dark'; } }])}><Avatar p={me} s={32} /></button>
    {form && <Modal title="Your name and role" onClose={() => setForm(null)}><PersonForm p={form} onDone={p => { S.people.value = S.people.value.map(x => x.id === p.id ? p : x); setForm(null); S.toast(`${p.name} saved.`); }} /></Modal>}</>;
}

/** Teammates: who is in, which projects they can open, and a personal link for each of them. */
export function Team({ slug, onClose }) {
  const [d, setD] = useState(null), [edit, setEdit] = useState(null), [busy, setBusy] = useState(false), [link, setLink] = useState(null), load = () => S.http('GET', '/api/home').then(x => { S.people.value = x.people; setD(x); }, e => S.toast(e.message, 'bad'));
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  const act = async (m, u, b) => { const r = await S.attempt(() => S.http(m, u, b)); await load(); return r; }, share = on => act('POST', '/api/share', { on });
  const invite = async p => {
    const t = d.team.find(x => x.id === p.id); if (!t.projects.length) return S.toast(`Choose at least one project for ${p.name} first.`, 'bad');
    if (!d.sharing) { if (!await S.confirmAsk('Let teammates join on this Wi-Fi?', 'People with an invite link can then open Foundry from their own computer, as long as they are on the same network as this Mac.', 'Let them join', false)) return; if (!await share(true)) return; }
    if (t.invited && !await S.confirmAsk(`Make a new link for ${p.name}?`, 'The link they have now will stop working.', 'Make a new link', false)) return;
    const r = await act('POST', '/api/invite', { id: p.id }); if (r) { setLink({ id: p.id, url: r.link }); S.copy(r.link, `Link copied. Send it to ${p.name}.`); }
  };
  const add = async e => { e.preventDefault(); const f = e.target; setBusy(true); const p = await act('POST', '/api/person', { name: f.tname.value, role: f.trole.value, projects: slug ? [slug] : d.projects.map(x => x.slug) }); setBusy(false); if (p) { f.reset(); f.tname.focus(); S.toast(`${p.name} is on the team. Copy their link to invite them.`); } };
  return <Modal title="Team" wide onClose={onClose}>{!d ? <p>Loading</p> : <div class="team">
    <label class="tick t-share"><input type="checkbox" role="switch" checked={d.sharing} onChange={() => share(!d.sharing)} /><span><b>Let teammates join on this Wi-Fi</b><small>{d.sharing ? `On at ${d.address}. Invite links work while Foundry is open here.` : d.wifiError || 'Off. Only this Mac can open Foundry.'}</small></span></label>
    <form class="t-add" onSubmit={add}><input name="tname" required maxLength={40} placeholder="Teammate’s name" aria-label="Teammate’s name" autofocus /><input name="trole" maxLength={60} placeholder="Role, if you like" aria-label="Role" /><button class="btn hot" disabled={busy}><Icon n="plus" s={16} /> Add</button></form>
    <ul>{d.people.map(p => { const t = d.team.find(x => x.id === p.id) || { projects: [] }; return <li><Avatar p={p} s={38} /><div class="t-who"><b>{p.name}</b><small>{[p.role, p.host ? 'Host' : t.online ? 'Here now' : t.invited ? 'Invited' : 'Not invited yet'].filter(Boolean).join(' · ')}</small></div>
      {!p.host && <><button class="btn small" disabled={!d.projects.length} onClick={() => setEdit(p.id === edit ? null : p.id)} aria-expanded={edit === p.id}>{t.projects.length} {t.projects.length === 1 ? 'project' : 'projects'}<Icon n="down" s={14} /></button><button class="btn small" onClick={() => invite(p)}><Icon n="copy" s={15} /> {t.invited ? 'New link' : 'Copy invite link'}</button>
        <IconButton icon="more" label={`Options for ${p.name}`} onClick={e => openMenu(e, [{ label: 'Change name or role', do: async () => { const n = await S.promptAsk('Change name', 'Name', p.name); if (n) { const r = await S.promptAsk('Change role', 'Role', p.role || n); act('POST', '/api/person', { id: p.id, name: n, role: r ?? p.role }); } } }, t.invited && { label: 'Cancel their link', do: () => act('DELETE', '/api/invite?id=' + p.id).then(() => { setLink(null); S.toast(`${p.name}’s link no longer works.`); }) }, { label: `Remove ${p.name}`, danger: true, do: async () => { if (await S.confirmAsk(`Remove ${p.name}?`, 'They lose access straight away. Their messages and commits stay, and their tasks show as belonging to nobody.', 'Remove')) act('DELETE', '/api/person?id=' + p.id); } }])} /></>}
      {link?.id === p.id && <label class="t-link">Send this to {p.name} only. Whoever has it is signed in as them.<input readOnly value={link.url} onFocus={e => e.target.select()} /></label>}
      {edit === p.id && <fieldset class="t-acc"><legend>Projects {p.name} can open</legend>{d.projects.map(x => <label class="tick"><input type="checkbox" checked={t.projects.includes(x.slug)} onChange={() => act('POST', '/api/access', { id: p.id, projects: t.projects.includes(x.slug) ? t.projects.filter(s => s !== x.slug) : [...t.projects, x.slug] })} /><span>{x.name}</span></label>)}</fieldset>}</li>; })}</ul>
    <p class="mut">Teammates can edit files and run programs on this Mac, inside each project’s sandbox. Invite people you trust, on a network you trust.</p></div>}</Modal>;
}
export const Ring = ({ v, s = 46 }) => <svg class="ring" width={s} height={s} viewBox="0 0 46 46" role="img" aria-label={`${Math.round(v * 100)}% complete`}><circle cx="23" cy="23" r="19" /><circle cx="23" cy="23" r="19" class="on" stroke-dasharray={`${v * 119.4} 119.4`} transform="rotate(-90 23 23)" /><text x="23" y="27">{Math.round(v * 100)}</text></svg>;

export function Home({ data, reload }) {
  const [making, setMaking] = useState(false), h = new Date().getHours();
  const del = p => S.confirmAsk(`Delete ${p.name}?`, 'The code, tasks, docs and chat move to data/trash inside the Foundry folder.', 'Delete project').then(y => y && S.attempt(async () => { await S.http('DELETE', '/api/project?p=' + p.slug); reload(); }));
  return <div class="home"><header><Logo /><b>Foundry</b><span class="grow" /><TeamButton /><MeButton /></header><main>
    <div class="h-head"><h1>Good {h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, {S.me.value.name.split(' ')[0]}</h1>{S.host.value && <button class="btn hot" onClick={() => setMaking(true)}><Icon n="plus" /> New project</button>}</div>
    {!data.projects.length ? !S.host.value ? <Empty title="No projects yet"><p>Ask the host to add you to one.</p></Empty> : <Empty title="Start something"><p>Each project gets a code studio, a task board, docs, chat and a calendar that all know about each other.</p><button class="btn hot" onClick={() => setMaking(true)}>New project</button></Empty>
      : <ul class="p-list">{data.projects.map(p => <li key={p.slug} class={p.missing ? 'missing' : ''}><a href={'/p/' + p.slug} onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); S.go('/p/' + p.slug); }}>
        <Ring v={p.total ? p.done / p.total : 0} /><span class="p-main"><b>{p.name}</b><small>{p.missing ? 'Its folder is missing from the projects folder' : p.about || data.templates.find(t => t.id === p.kind)?.name}</small></span>
        <span class="p-now">{p.late ? <em class="bad">{p.late} overdue</em> : p.blocked ? <em class="warn">{p.blocked} blocked</em> : p.doing ? <em class="info">{p.doing} in progress</em> : p.total ? <em>{p.total - p.done} to go</em> : <em>No tasks yet</em>}</span>
        <span class="p-last">{p.last ? <><Avatar id={p.last.uid} s={20} /><span>{p.last.kind === 'commit' ? `committed “${p.last.text}”` : p.last.text}</span><small>{S.ago(p.last.at)}</small></> : ''}</span></a>
        <IconButton icon="more" label={`Options for ${p.name}`} onClick={e => openMenu(e, [{ label: 'Download as ZIP', do: () => S.attempt(async () => S.download(p.slug + '.zip', await (await S.fetchKey('GET', '/api/zip?p=' + p.slug)).blob())) }, S.host.value && { label: 'Delete project', danger: true, do: () => del(p) }])} /></li>)}</ul>}
    {(data.mine?.length > 0 || data.soon?.length > 0) && <div class="h-mine">{data.mine.length > 0 && <section><h2>Yours to do</h2><ul>{data.mine.map(t => <li><button onClick={() => { S.go(`/p/${t.slug}/board`); S.dialog.value = { kind: 'task', id: t.id }; }}><i class={'st s-' + t.status} /><span><b>{t.title}</b><small>{t.project} #{t.n}{t.focus ? ', working on it now' : t.blocked ? `, blocked by ${t.blocked}` : ''}</small></span>{t.due && <em class={t.due < S.iso() ? 'bad' : ''}>{t.due === S.iso() ? 'Today' : S.nice(t.due)}</em>}</button></li>)}</ul></section>}{data.soon.length > 0 && <section><h2>Coming up</h2><ul>{data.soon.map(e => <li><button onClick={() => S.go(`/p/${e.slug}/calendar`)}><time>{S.nice(e.date, { day: 'numeric' })}<small>{S.nice(e.date, { month: 'short' })}</small></time><span><b>{e.title}</b><small>{e.project}{e.time ? `, ${e.time}` : ''}</small></span></button></li>)}</ul></section>}</div>}
  </main>{making && <NewProject templates={data.templates} onClose={() => setMaking(false)} />}</div>;
}
function NewProject({ templates, onClose }) {
  const [from, setFrom] = useState('game'), [files, setFiles] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const pick = async e => {
    const skip = /(^|\/)(node_modules|\.git|\.venv|venv|__pycache__|dist|build|\.next)\//, l = [...e.target.files].filter(f => !skip.test(f.webkitRelativePath) && f.name !== '.DS_Store' && f.size < 1_000_000); if (l.length > 1500) return setErr('That folder has more than 1,500 files. Choose a smaller one.');
    const out = []; let left = 0, size = 0; for (const f of l) { const t = await f.text(); if (t.includes('\0') || (size += t.length) > 15_000_000) { left++; continue; } out.push({ path: f.webkitRelativePath.split('/').slice(1).join('/'), content: t }); } setErr(''); setFiles({ list: out, left });
  };
  const make = async e => { e.preventDefault(); const f = e.target; setBusy(true); try { const r = await S.http('POST', '/api/project', { by: S.myId.value, name: f.pname.value, about: f.about.value, end: f.end.value, ...(from === 'folder' ? { files: files?.list || [] } : { template: from }) }); S.go('/p/' + r.slug); } catch (x) { setErr(x.message); setBusy(false); } };
  return <Modal title="New project" wide onClose={onClose}><form onSubmit={make}>
    <div class="two"><label class="field">Name<input name="pname" required maxLength={60} autofocus placeholder="Weekend game" /></label><label class="field">Finish by, if there is a date<input name="end" type="date" min={S.iso()} /></label></div>
    <label class="field">What are you building?<input name="about" maxLength={600} placeholder="A space shooter that two people can play" /></label>
    <fieldset class="kinds"><legend>Start with</legend>{[...templates, { id: 'folder', name: 'A folder on this Mac', about: 'Bring in code you already have' }].map(t => <label class={from === t.id ? 'on' : ''}><input type="radio" name="kind" checked={from === t.id} onChange={() => setFrom(t.id)} /><b>{t.name}</b><small>{t.about}</small></label>)}</fieldset>
    {from === 'folder' && <label class="field">Folder<input type="file" webkitdirectory required onChange={pick} />{files && <small>{files.list.length} text files ready.{files.left ? ` ${files.left} images or other binary files are left out. Drop them into Files afterwards.` : ''}</small>}</label>}
    {err && <p class="err">{err}</p>}<footer><button type="button" class="btn" onClick={onClose}>Cancel</button><button class="btn hot" disabled={busy || (from === 'folder' && !files?.list.length)}>{busy ? 'Creating' : 'Create project'}</button></footer></form></Modal>;
}
