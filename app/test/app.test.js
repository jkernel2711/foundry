// End-to-end checks against a real server with its own temporary data folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import WebSocket from 'ws';

const PORT = 18600 + (process.pid % 400) * 2, BASE = `http://127.0.0.1:${PORT}`, data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fd-')));
const LAN = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address;
const srv = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], { env: { ...process.env, PORT, FOUNDRY_DATA: data, FOUNDRY_LAN: LAN || '', OPEN_BROWSER: '', OLLAMA_HOST_URL: 'http://127.0.0.1:9' } });
let log = ''; for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { log += d; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Timed out: ' + what + '\n' + log); await sleep(50); } }
let key, slug, A, B, asha, ravi; const file = f => fs.readFileSync(path.join(data, 'projects', slug, f), 'utf8');
const req = (m, u, b, h = {}) => fetch(BASE + u, { method: m, headers: { 'X-Foundry-Key': key, ...h }, body: b && JSON.stringify(b) });
const api = async (...a) => { const r = await req(...a), j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j; };
class Peer {
  static async open(as, p = slug, k = key, origin = BASE, at = BASE) { const c = new Peer(); Object.assign(c, { ev: [], wait: new Map(), n: 0, docs: new Map(), board: {} }); c.ws = new WebSocket(`${at.replace('http', 'ws')}/live?p=${p}&as=${as}`, ['foundry', 'key.' + k], { origin }); c.ws.on('close', (code, why) => { c.code = code; c.why = String(why); });
    c.ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'r') { const w = c.wait.get(m.id); m.x ? w.no(new Error(m.x)) : w.ok(m.r); } else if (m.t === 'u') Y.applyUpdate(c.docs.get(m.path), Buffer.from(m.u, 'base64'), 'net'); else { c.ev.push(m); if (m.e === 'board') Object.assign(c.board, m.d); } }); await new Promise((ok, no) => { c.ws.on('open', ok); c.ws.on('error', no); }); return c; }
  call(m, p) { return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.ws.send(JSON.stringify({ t: 'q', id, m, p })); }); }
  async edit(p) { const r = await this.call('doc.open', { path: p }), d = new Y.Doc(); this.docs.set(p, d); Y.applyUpdate(d, Buffer.from(r.state, 'base64'), 'net'); d.on('update', (u, o) => o !== 'net' && this.ws.send(JSON.stringify({ t: 'u', path: p, u: Buffer.from(u).toString('base64') }))); return d.getText('t'); }
  out(id) { return this.ev.filter(m => m.e === 'term.data' && m.d.id === id).map(m => m.d.d).join(''); }
}
const task = async n => (await A.call('hello')).board.tasks.find(t => t.n === n);

test.before(async () => {
  await until(() => log.includes('is running'), 'start'); key = JSON.parse(fs.readFileSync(path.join(data, 'data/workspace.json'))).key;
  asha = (await api('POST', '/api/person', { name: 'Asha' })).id; ravi = (await api('POST', '/api/person', { name: 'Ravi', role: 'Design' })).id;
  slug = (await api('POST', '/api/project', { by: asha, name: 'Demo App', template: 'node' })).slug; A = await Peer.open(asha); B = await Peer.open(ravi); await A.call('hello');
});
test.after(async () => { srv.kill(); await new Promise(r => srv.on('exit', r)); fs.rmSync(data, { recursive: true, force: true }); });

test('access: no key, wrong key, other sites and other addresses are refused', async () => {
  assert.equal((await fetch(BASE + '/api/home')).status, 401); assert.equal((await req('GET', '/api/home', null, { 'X-Foundry-Key': 'nope' })).status, 401);
  await assert.rejects(Peer.open(asha, slug, 'nope')); await assert.rejects(Peer.open(asha, slug, key, 'https://evil.example')); await assert.rejects(Peer.open('stranger'));
  const r = await new Promise(ok => { const s = spawn('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Host: evil.example', '-H', 'X-Foundry-Key: ' + key, BASE + '/api/home']); let o = ''; s.stdout.on('data', d => { o += d; }); s.on('close', () => ok(o)); }); assert.equal(r, '403');
});
test('the key is never put in a cookie', async () => { for (const u of ['/', '/api/home']) assert.equal((await req('GET', u)).headers.get('set-cookie'), null); });
test('templates bring starter tasks, docs and a first commit', async () => { const h = await A.call('hello'); assert.equal(h.board.tasks.length, 2); assert.ok(h.tree.some(f => f.p === 'docs/Home.md')); assert.equal((await A.call('git.log')).length, 1); });
test('co-editing: both people converge and the file is saved', async () => { const a = await A.edit('docs/Home.md'), b = await B.edit('docs/Home.md'); a.insert(0, 'AAA '); b.insert(b.length, ' ZZZ'); await until(() => a.toString() === b.toString() && file('docs/Home.md').startsWith('AAA ') && file('docs/Home.md').endsWith(' ZZZ'), 'converge'); });
test('focus: edits count towards the task being worked on', async () => {
  const t = await task(1); await A.call('task.focus', { id: t.id }); const s = await A.edit('server.js'); s.insert(0, '// a\n'); await sleep(150); s.insert(0, '// b\n'); await sleep(200);
  const now = await task(1); assert.equal(now.status, 'doing'); assert.equal(now.who, asha); assert.deepEqual(now.files, ['server.js']); assert.ok(now.secs > 0 && now.secs < 5); assert.deepEqual((await task(2)).files, []);
});
test('commits: "#1" links, "Closes #1" finishes, and authors are right', async () => {
  await A.call('git.commit', { message: 'Add comments (#1)', paths: ['server.js'] }); let t = await task(1); assert.equal(t.commits.length, 1); assert.equal(t.status, 'doing');
  assert.ok((await A.call('git.status')).files.some(f => f.path === 'docs/Home.md'), 'unselected files stay uncommitted');
  await B.call('git.commit', { message: 'Update docs\n\nCloses #1' }); t = await task(1); assert.equal(t.status, 'done'); assert.equal(t.commits.length, 2); assert.equal(t.commits[1].who, 'Ravi'); assert.ok(!(await A.call('hello')).board.focus[asha]);
});
test('commits made in the terminal link too, exactly once', async () => { const id = await A.call('term.new', {}); await sleep(300); A.ws.send(JSON.stringify({ t: 'ti', id, d: 'git -c user.name=Asha -c user.email=a@b commit -q --allow-empty -m "From the terminal #2"\r' })); await until(async () => (await task(2)).commits.length, 'link'); await sleep(400); assert.equal((await task(2)).commits.length, 1); await A.call('term.close', { id }); });
test('TODO comments are found and become tasks once', async () => { const r = await A.call('radar'), x = r.find(x => /empty notes/.test(x.text)); assert.equal(x.path, 'server.js'); await A.call('task.save', { task: { title: x.text, src: { path: x.path, text: x.text } } }); assert.ok((await A.call('radar')).find(y => y.text === x.text).n); });
test('tasks: move, block, checklist and bad input', async () => {
  const t = await A.call('task.save', { task: { title: 'Ship it', blocked: 'Waiting for art', checks: [{ text: 'one', done: true }, { text: '' }], due: 'not a date', priority: 'silly' } }); assert.equal(t.checks.length, 1); assert.equal(t.due, ''); assert.equal(t.priority, 'medium');
  await B.call('task.move', { id: t.id, status: 'done' }); const d = await task(t.n); assert.equal(d.blocked, ''); assert.ok(d.doneAt); await A.call('task.move', { id: t.id, status: 'todo' }); assert.equal((await task(t.n)).doneAt, null);
  await assert.rejects(A.call('task.save', { task: { title: '  ' } }), /empty/); await A.call('task.delete', { id: t.id }); assert.equal(await task(t.n), undefined);
});
test('chat: channels, reactions, and only your own messages can be deleted', async () => { assert.equal(await A.call('chat.channel', { name: '#Game Art!' }), 'game-art'); await A.call('chat.send', { ch: 'game-art', text: 'Hi @Ravi' }); await until(() => B.board.chat?.length, 'arrive'); const m = B.board.chat.at(-1); await B.call('chat.react', { id: m.id, e: '🎉' }); await B.call('chat.delete', { id: m.id }); const c = (await A.call('hello')).board.chat; assert.equal(c.length, 1); assert.deepEqual(c[0].re, { '🎉': [ravi] }); await assert.rejects(A.call('chat.send', { ch: 'nope', text: 'x' })); });
test('calendar: save, import without duplicates, milestones', async () => { await A.call('event.save', { event: { title: 'Demo day', kind: 'milestone', date: '2027-01-05' } }); const l = [{ title: 'Sync', date: '2027-01-02', time: '10:00', mins: 30 }, { title: 'Bad', date: 'x' }]; assert.equal(await A.call('event.import', { events: l }), 1); assert.equal(await A.call('event.import', { events: l }), 0); assert.equal((await A.call('hello')).board.events.length, 2); });
test('files: paths stay inside, and AI changes are refused if the file moved on', async () => { for (const p of ['../x', '/etc/passwd', '.git/config']) await assert.rejects(A.call('file.create', { path: p })); await assert.rejects(A.call('files.apply', { changes: [{ path: 'server.js', before: 'old', content: 'new' }] }), /has changed/); await A.call('files.apply', { changes: [{ path: 'lib/new.js', before: null, content: 'export {}' }] }); assert.equal(file('lib/new.js'), 'export {}'); });
test('run: the server starts, answers on its own port, and stops', async () => { const id = await A.call('run', {}), port = (await A.call('hello')).project.port; await until(() => A.ev.some(m => m.e === 'ports' && m.d.includes(port)), 'port'); assert.match(await (await fetch(`http://127.0.0.1:${port}/api/notes`)).text(), /Hello/); await A.call('term.close', { id }); await until(() => fetch(`http://127.0.0.1:${port}/`).then(() => false, () => true), 'stop'); });
test('internet: off for project code unless the setting is on', async () => {
  const go = async () => { await A.call('file.create', { path: `net${Date.now()}.sh`, content: 'curl -sI -m 8 https://registry.npmjs.org >/dev/null && echo NET_YES || echo NET_NO' }).then(async p => { const id = await A.call('run', { path: p }); go.out = await until(() => /NET_(YES|NO)/.exec(A.out(id))?.[0], 'curl'); }); return go.out; };
  assert.equal(await go(), 'NET_NO'); await A.call('settings', { internet: true }); assert.equal(await go(), 'NET_YES'); await A.call('settings', { internet: false });
});
test('previews: served on a separate port, with links from the root working', async () => { const w = (await api('POST', '/api/project', { by: asha, name: 'Site', template: 'website' })).slug, p = await Peer.open(asha, w), tok = (await p.call('hello')).project.preview, base = `http://127.0.0.1:${PORT + 1}`; assert.match(await (await fetch(`${base}/${tok}/index.html`)).text(), /<h1>Site/); assert.equal((await fetch(`${base}/style.css`, { headers: { Referer: `${base}/${tok}/` } })).status, 200); assert.equal((await fetch(`${base}/style.css`)).status, 404); p.ws.close(); });
test('errors: Python and C++ problems appear live', async () => { for (const [f, c] of [['bad.py', 'x: int = "no"\n'], ['bad.cpp', 'int main() { return nope; }\n']]) { await A.call('file.create', { path: f, content: c }); await A.edit(f); await until(() => A.ev.some(m => m.e === 'diag' && m.d.path === f && m.d.items.length), f, 25000); } });
test('deleting works even after the folder was removed in Finder', async () => { const s = (await api('POST', '/api/project', { by: asha, name: 'Gone', template: 'blank' })).slug; fs.rmSync(path.join(data, 'projects', s), { recursive: true }); assert.equal((await api('GET', '/api/home')).projects.find(p => p.slug === s).missing, true); await api('DELETE', '/api/project?p=' + s); assert.ok(!(await api('GET', '/api/home')).projects.some(p => p.slug === s)); });

test('teammates: joining is off until the host allows it, and links are personal', { skip: !LAN && 'no network' }, async () => {
  const L = `http://${LAN}:${PORT}`, as = (k, m, u, b) => fetch(L + u, { method: m, headers: { 'X-Foundry-Key': k }, body: b && JSON.stringify(b) });
  await assert.rejects(fetch(L)); await assert.rejects(api('POST', '/api/invite', { id: ravi }));
  const t = await api('POST', '/api/share', { on: true }); assert.equal(t.address, L);
  const mine = async id => /#key=([\w-]+)$/.exec((await api('POST', '/api/invite', { id })).link)[1], k = await mine(ravi);
  assert.equal((await as(key, 'GET', '/api/home')).status, 401, 'the host key must not work over Wi-Fi'); assert.equal((await as('wrong', 'GET', '/api/home')).status, 401);
  let h = await (await as(k, 'GET', '/api/home')).json(); assert.equal(h.me, ravi); assert.equal(h.host, false); assert.deepEqual(h.projects, []); assert.ok(!JSON.stringify(h).includes('invite')); assert.equal(h.team, undefined);
  for (const [m, u] of [['GET', `/api/zip?p=${slug}`], ['GET', `/api/raw?p=${slug}&path=server.js`], ['POST', `/api/upload?p=${slug}&path=x.txt`]]) assert.equal((await as(k, m, u)).status, 403, u);
  for (const [m, u, b] of [['POST', '/api/project', { name: 'x', by: ravi }], ['DELETE', `/api/project?p=${slug}`], ['POST', '/api/access', { id: ravi, projects: [slug] }], ['POST', '/api/invite', { id: asha }], ['POST', '/api/share', { on: false }], ['DELETE', `/api/person?id=${asha}`], ['POST', '/api/person', { name: 'New' }], ['POST', '/api/person', { id: asha, name: 'Hacked' }]]) assert.equal((await as(k, m, u, b)).status, 403, m + u);
  const no = await Peer.open(asha, slug, k, L, L); await until(() => no.code === 4004, 'kept out of the project');
  await api('POST', '/api/access', { id: ravi, projects: [slug] }); h = await (await as(k, 'GET', '/api/home')).json(); assert.equal(h.projects.length, 1);
  const R = await Peer.open(asha, slug, k, L, L), hi = await R.call('hello'); assert.equal(hi.me, ravi, 'nobody can pretend to be someone else'); assert.ok(!JSON.stringify(hi.people).includes('invite'));
  await assert.rejects(R.call('settings', { internet: true }), /Only the host/);
  const a = await A.edit('lib/new.js'), r = await R.edit('lib/new.js'); r.insert(0, '// Ravi\n'); await until(() => a.toString().startsWith('// Ravi'), 'live typing over Wi-Fi');
  const id = await R.call('run', {}), port = hi.project.port; await until(async () => (await R.call('hello')).ports.includes(port), 'port'); assert.match(await until(() => fetch(`http://${LAN}:${port}/api/notes`).then(x => x.text(), () => null), 'their preview'), /Hello/);
  assert.equal((await fetch(`http://${LAN}:${PORT + 1}/${hi.project.preview}/server.js`)).status, 200);
  R.ws.close(); await until(() => R.code, 'leave'); await sleep(100); await assert.rejects(fetch(`http://${LAN}:${port}/api/notes`)); assert.equal((await fetch(`http://${LAN}:${PORT + 1}/${hi.project.preview}/server.js`)).status, 404); await A.call('term.close', { id });
  const R2 = await Peer.open(ravi, slug, k, L, L), k2 = await mine(ravi); await until(() => R2.code === 4003, 'new link signs out the old one'); assert.equal((await as(k, 'GET', '/api/home')).status, 401); assert.equal((await as(k2, 'GET', '/api/home')).status, 200);
  const R3 = await Peer.open(ravi, slug, k2, L, L); await api('POST', '/api/access', { id: ravi, projects: [] }); await until(() => R3.code === 4003, 'access removed'); assert.ok(!B.code, 'local windows stay open');
  await api('POST', '/api/share', { on: false }); await assert.rejects(fetch(L)); await assert.rejects(api('DELETE', `/api/person?id=${asha}`), /host/);
});
test('canvas: changes reach others, are cleaned, and survive', async () => {
  const seen = []; B.ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'cv') seen.push(...m.ops); }); const send = ops => A.ws.send(JSON.stringify({ t: 'cv', ops }));
  send([{ id: 'note1', set: { t: 'note', x: 10, y: 1e12, w: 5, text: 'x'.repeat(5000), evil: 1 } }, { id: 'bad', set: { t: 'note' } }, { id: 'evil1', set: { t: 'script' } }, { id: 'pen01', set: { t: 'pen', x: 0, y: 0, p: [1, 2, 3, 4, 'x'] } }, { id: 'arrow1', set: { t: 'arrow', a: { id: 'note1' }, b: { x: 5, y: 'q' } } }]);
  await until(() => seen.length === 3, 'arrive'); const n = seen[0].set; assert.equal(n.y, 1e6); assert.equal(n.w, 20); assert.equal(n.text.length, 2000); assert.equal(n.evil, undefined); assert.equal(n.by, asha); assert.deepEqual(seen[1].set.p, [1, 2, 3, 4]);
  send([{ id: 'pen01' }]); await until(async () => (await B.call('canvas')).length === 2, 'delete'); await until(() => { try { return JSON.parse(fs.readFileSync(path.join(data, 'data/canvas', slug + '.json'))).length === 2; } catch { } }, 'saved');
});
test('time machine: old versions of a page run as they were', async () => {
  const w = (await api('POST', '/api/project', { by: asha, name: 'Past', template: 'website' })).slug, p = await Peer.open(asha, w), h = await p.call('hello'), get = u => fetch(`http://127.0.0.1:${PORT + 1}/${h.project.preview}${u}`), first = (await p.call('git.log'))[0].id, f = path.join(data, 'projects', w);
  fs.writeFileSync(path.join(f, 'index.html'), '<h1>Second</h1>'); fs.writeFileSync(path.join(f, 'pic.png'), Buffer.from([137, 80, 255, 0, 200])); await p.call('git.commit', { message: 'Two' }); const second = (await p.call('git.log'))[0].id;
  assert.match(await (await get(`@${first}/index.html`)).text(), /<h1>Past/); assert.match(await (await get(`@${second}/`)).text(), /Second/); assert.equal((await get(`@${first}/pic.png`)).status, 404); assert.deepEqual([...new Uint8Array(await (await get(`@${second}/pic.png`)).arrayBuffer())], [137, 80, 255, 0, 200]); assert.equal((await get(`@${first}/.git/config`)).status, 404); p.ws.close();
});
test('home: shows my open tasks from every project', async () => { const t = await A.call('task.save', { task: { title: 'Mine to do', who: asha } }); const m = (await api('GET', '/api/home?as=' + asha)).mine; assert.ok(m.some(x => x.id === t.id && x.slug === slug)); assert.ok(!(await api('GET', '/api/home?as=' + ravi)).mine.some(x => x.id === t.id)); });
test('@ai in chat always gets an answer, even with no AI running', async () => { await A.call('chat.send', { ch: 'general', text: 'mail me at a@ai.example' }); await A.call('chat.send', { ch: 'general', text: 'hey @ai hello' }); await until(async () => (await A.call('hello')).board.chat.some(m => m.uid === 'ai' && !m.live && /not running/.test(m.text)), 'reply'); assert.equal((await A.call('hello')).board.chat.filter(m => m.uid === 'ai').length, 1); });
