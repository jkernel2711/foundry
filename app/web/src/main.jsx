import '@fontsource-variable/instrument-sans/standard.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './style.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import * as S from './state.js';
import { Home, Gate, Team } from './home.jsx';
import { Overlays, PersonForm } from './ui.jsx';

function App() {
  const [path, setPath] = useState(location.pathname), [data, setData] = useState(null), [err, setErr] = useState(null), [W, setW] = useState(null);
  const load = () => S.http('GET', '/api/home?as=' + S.myId.value).then(d => { S.people.value = d.people; S.host.value = d.host; if (d.me) S.become(d.me); setData(d); setErr(null); }, setErr);
  const slug = /^\/p\/([\w-]+)/.exec(path)?.[1];
  useEffect(() => { const f = () => setPath(location.pathname); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  useEffect(() => { S.following.value = null; if (slug) return; document.title = 'Foundry'; load(); const t = setInterval(load, 6000); return () => clearInterval(t); }, [slug, S.myId.value]);
  useEffect(() => { if (slug) { if (!data) load(); if (!W) import('./workspace.jsx').then(m => setW(() => m.Workspace), () => setErr(new Error('The workspace could not load. Reload the page.'))); } }, [slug]);
  const away = !['127.0.0.1', 'localhost'].includes(location.hostname); let v;
  if (err && !data) v = <Gate title={away ? err.status === 401 ? 'This invite does not work' : 'Foundry is not answering' : err.status === 401 ? 'Start Foundry first' : 'Foundry is not running'}><p>{away ? err.status === 401 ? 'Ask the person who sent it for a new link.' : 'Check that you are on the same Wi-Fi as the host and that their Foundry is open.' : err.status === 401 ? 'Double-click OPEN.command in the Foundry folder. It opens this page with your key.' : 'Double-click OPEN.command in the Foundry folder, then reload this page.'}</p><button class="btn hot" onClick={() => location.reload()}>Reload</button></Gate>;
  else if (!data) v = null;
  else if (!S.people.value.length) v = <Gate title="Who is building?"><p>Your name goes on your tasks, messages and commits. Everything stays on this Mac.</p><PersonForm first onDone={p => { S.become(p.id); load(); }} /></Gate>;
  else if (!S.me.value) v = <Gate title="Who are you?"><div class="who">{S.people.value.map(p => <button class="btn" onClick={() => S.become(p.id)}>{p.name}</button>)}</div></Gate>;
  else if (slug) v = W ? <W key={slug + S.myId.value} slug={slug} /> : <div class="loading">Opening the project</div>;
  else v = <Home data={data} reload={load} />;
  return <>{v}{S.team.value !== null && <Team slug={S.team.value} onClose={() => { S.team.value = null; if (!slug) load(); }} />}<Overlays /></>;
}
render(<App />, document.getElementById('app'));
