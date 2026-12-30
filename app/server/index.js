// Foundry's server. It listens on this Mac only, plus this Wi-Fi while the host allows teammates in.
// The host's key works only on this Mac. Each teammate has a personal key. Every request sends one as a
// header and never as a cookie, so servers that you run on other local ports can never receive it.
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Store, bad, today } from './store.js';
import { Project } from './project.js';
import { Board } from './board.js';
import { TEMPLATES, starter } from './templates.js';
import { confine, sandboxAvailable } from './sandbox.js';
import { clean } from './files.js';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DIST = path.join(APP, 'dist');
const PORT = +process.env.PORT || 7640, PAGES = PORT + 1, HOST = '127.0.0.1';
const store = new Store(process.env.FOUNDRY_DATA || path.join(APP, '..')), open = new Map();
const known = slug => store.project(slug) || (() => { throw bad('That project no longer exists.', 404); })();
const project = slug => { known(slug); let p = open.get(slug); if (!p) { open.set(slug, p = new Project(store, slug)); p.onPorts = bridge; } return p; };
const castAll = (e, d) => open.forEach(p => p.cast(e, d));

const TYPES = { html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', map: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', wasm: 'application/wasm', txt: 'text/plain', md: 'text/plain', xml: 'text/xml', pdf: 'application/pdf' };
const typeOf = f => { const t = TYPES[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream'; return /^text|json|javascript/.test(t) ? t + '; charset=utf-8' : t; };
const heads = () => ({
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': `default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${hosts().map(h => 'ws://' + h).join(' ')}; frame-src http://127.0.0.1:* http://localhost:*${wifi.ip ? ` http://${wifi.ip}:*` : ''}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
});

/* ---------- who is asking ---------- */
const wifi = { ip: null, servers: [], error: '' };
const LOCAL = ['127.0.0.1', 'localhost'], hosts = () => [...LOCAL, ...(wifi.ip ? [wifi.ip] : [])].map(h => `${h}:${PORT}`), isLocal = req => LOCAL.some(h => req.headers.host === `${h}:${PORT}`);
function whoIs(key, req) { if (store.keyOk(key)) return isLocal(req) ? { host: true } : null; const person = store.invited(key); return person && { host: false, person }; }
const can = (who, slug) => who.host || !!who.person.projects?.includes(slug);
const hostOnly = who => { if (!who.host) throw bad('Only the host can do that.', 403); };
const enter = (who, slug) => { known(slug); if (!can(who, slug)) throw bad('You have not been added to this project.', 403); return project(slug); };
const kick = (id, unless = () => false) => open.forEach((p, slug) => { for (const c of [...p.clients]) if (!c.host && c.user.id === id && !unless(slug)) c.ws.close(4003, 'removed'); });

/* ---------- teammates on this Wi-Fi ---------- */
const lanIp = () => { const all = Object.entries(os.networkInterfaces()).filter(([n]) => /^en\d/.test(n)).flatMap(([, l]) => l).filter(i => i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)); return all[0]?.address || null; };
const listen = (srv, port, ip) => new Promise((ok, no) => { srv.once('error', no); srv.listen(port, ip, () => { srv.off('error', no); srv.on('error', e => console.error('wifi:', e.message)); ok(srv); }); });
async function share(on) {
  if (!on) { const { servers, ip } = wifi; Object.assign(wifi, { ip: null, servers: [] }); bridge(); for (const s of servers) { s.close(); s.closeAllConnections(); } if (ip) open.forEach(p => { for (const c of [...p.clients]) if (c.lan) c.ws.close(4005, 'sharing off'); }); return; }
  if (wifi.ip) return; const ip = process.env.FOUNDRY_LAN || lanIp(); if (!ip) throw bad('This Mac is not on Wi-Fi or a home network right now.');
  const a = http.createServer(onRequest), b = http.createServer(onPage); a.on('upgrade', onUpgrade);
  try { await listen(a, PORT, ip); await listen(b, PAGES, ip); } catch (e) { a.close(); b.close(); throw bad(`Teammates could not be let in: ${e.message}`); }
  Object.assign(wifi, { ip, servers: [a, b], error: '' }); bridge();
}
setInterval(async () => { if (!wifi.ip || process.env.FOUNDRY_LAN || lanIp() === wifi.ip) return; await share(false); await share(true).catch(e => { wifi.error = e.message; }); }, 10000).unref();
/** A teammate's computer may see a project's pages and servers only while they have that project open. */
const plain = a => String(a).replace(/^::ffff:/, ''), visiting = (addr, slug) => [...open.get(slug)?.clients || []].some(c => c.lan === plain(addr));
const bridges = new Map();
function bridge() {
  const want = new Map(); if (wifi.ip) open.forEach((p, slug) => p.live.forEach(port => want.set(port, slug)));
  for (const [port, b] of bridges) if (want.get(port) !== b.slug || b.ip !== wifi.ip) { b.srv.close(); b.socks.forEach(s => s.destroy()); bridges.delete(port); }
  for (const [port, slug] of want) if (!bridges.has(port)) {
    const socks = new Set(), srv = net.createServer(s => { if (!visiting(s.remoteAddress, slug)) return s.destroy(); const up = net.connect({ port, host: 'localhost', autoSelectFamily: true }), end = () => { s.destroy(); up.destroy(); socks.delete(s); }; socks.add(s); for (const x of [s, up]) x.on('error', end).on('close', end); s.pipe(up).pipe(s); });
    srv.on('error', () => { }); srv.listen(port, wifi.ip); bridges.set(port, { srv, slug, socks, ip: wifi.ip });
  }
}
/** Someone left or was removed: end the connections their computer still holds to project servers. */
const cutOff = () => bridges.forEach(b => b.socks.forEach(x => { if (!visiting(x.remoteAddress, b.slug)) x.destroy(); }));
const teamView = () => ({ sharing: !!wifi.ip, address: wifi.ip && `http://${wifi.ip}:${PORT}`, wifiError: wifi.error, team: store.d.people.map(p => ({ id: p.id, invited: !!p.invite, projects: p.projects || [], online: [...open.values()].some(o => [...o.clients].some(c => c.user.id === p.id)) })) });
async function body(req, max = 1_000_000) { const parts = []; let n = 0; for await (const d of req) { if ((n += d.length) > max) throw bad('That is too large.', 413); parts.push(d); } return Buffer.concat(parts); }
const json = async (req, max) => { const b = await body(req, max); try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw bad('Bad request.'); } };

const routes = {
  'GET /api/home': (q, req, res, who) => { const uid = who.person?.id || q.get('as'), boards = Object.keys(store.d.projects).filter(s => can(who, s)).map(slug => ({ slug, name: store.project(slug).name, d: (open.get(slug)?.board || new Board(store.boardFile(slug))).d })), now = today(); return {
    mine: boards.flatMap(b => b.d.tasks.filter(t => uid && t.who === uid && t.status !== 'done').map(t => ({ slug: b.slug, project: b.name, id: t.id, n: t.n, title: t.title, due: t.due, status: t.status, blocked: t.blocked, focus: b.d.focus[uid] === t.id }))).sort((a, b) => b.focus - a.focus || (a.due || '9').localeCompare(b.due || '9')).slice(0, 12),
    soon: boards.flatMap(b => b.d.events.filter(e => e.date >= now && !e.done).map(e => ({ slug: b.slug, project: b.name, title: e.title, date: e.date, time: e.time, kind: e.kind }))).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 5),
    host: who.host, me: who.person?.id || null, people: store.people(), ...(who.host ? teamView() : {}), templates: Object.entries(TEMPLATES).map(([id, t]) => ({ id, name: t.name, about: t.about })),
    projects: Object.entries(store.d.projects).filter(([slug]) => can(who, slug)).map(([slug, p]) => ({ slug, name: p.name, about: p.about, kind: p.kind, start: p.start, end: p.end, opened: p.opened, missing: !fs.existsSync(store.root(slug)), ...(open.get(slug)?.board || new Board(store.boardFile(slug))).summary() })).sort((a, b) => b.opened - a.opened),
  }; },
  'POST /api/person': async (q, req, res, who) => { const b = await json(req); if (!who.host && b.id !== who.person.id) hostOnly(who); const p = store.savePerson(b); if (who.host && Array.isArray(b.projects)) store.setAccess(p.id, b.projects); castAll('people', store.people()); return store.people().find(x => x.id === p.id); },
  'DELETE /api/person': (q, req, res, who) => { hostOnly(who); const id = q.get('id'); store.removePerson(id); kick(id); castAll('people', store.people()); return {}; },
  'POST /api/access': async (q, req, res, who) => { hostOnly(who); const b = await json(req); store.setAccess(b.id, Array.isArray(b.projects) ? b.projects.map(String) : []); kick(b.id, slug => store.person(b.id).projects.includes(slug)); return teamView(); },
  'POST /api/invite': async (q, req, res, who) => { hostOnly(who); const { id } = await json(req); if (!wifi.ip) throw bad('Let teammates join first.'); const k = store.newInvite(id); kick(id); return { link: `http://${wifi.ip}:${PORT}/#key=${k}` }; },
  'DELETE /api/invite': (q, req, res, who) => { hostOnly(who); store.dropInvite(q.get('id')); kick(q.get('id')); return teamView(); },
  'POST /api/share': async (q, req, res, who) => { hostOnly(who); await share(!!(await json(req)).on); return teamView(); },
  'POST /api/project': async (q, req, res, who) => {
    hostOnly(who); const b = await json(req, 25_000_000), by = store.person(b.by); if (!by) throw bad('Choose who you are first.');
    const files = b.files ? Object.fromEntries(b.files.slice(0, 2000).map(f => [clean(f.path), String(f.content)])) : null, kind = files ? 'blank' : Object.hasOwn(TEMPLATES, b.template) ? b.template : 'blank', t = TEMPLATES[kind];
    const slug = store.create(b.name, kind, files ? '' : t.run); Object.assign(store.project(slug), { about: String(b.about || '').trim().slice(0, 600), end: /^\d{4}-\d\d-\d\d$/.test(b.end) ? b.end : '' }); store.save();
    const p = project(slug); for (const [f, c] of Object.entries(files || starter(kind, store.project(slug).name))) p.files.write(f, c);
    await p.git.init(by.name).catch(e => console.error('git:', e.message)); await p.syncCommits();
    if (!files) for (const x of t.tasks || []) p.board.saveTask(by.id, x);
    return { slug, open: files ? null : t.open };
  },
  'DELETE /api/project': (q, req, res, who) => { hostOnly(who); const slug = q.get('p'); known(slug); const p = open.get(slug); if (p) { for (const c of [...p.clients]) c.ws.close(4001, 'deleted'); p.stop(); open.delete(slug); bridge(); } store.remove(slug); return {}; },
  'POST /api/upload': async (q, req, res, who) => { const p = enter(who, q.get('p')), f = clean(q.get('path') || ''); if (p.files.exists(f)) throw bad(`${f} already exists.`, 409); p.files.write(f, await body(req, 30 * 1024 * 1024)); p.refresh(); return {}; },
  'GET /api/raw': (q, req, res, who) => { const p = enter(who, q.get('p')), f = clean(q.get('path') || ''); res.writeHead(200, { ...heads(), 'Content-Type': typeOf(f), 'Cache-Control': 'no-store' }).end(p.files.readBuffer(f, 30 * 1024 * 1024)); return null; },
  'GET /api/zip': (q, req, res, who) => {
    const p = enter(who, q.get('p')); p.rooms.flush();
    const c = confine('/usr/bin/zip', ['-rqy', '-', '.', '-x', 'node_modules/*', '*/node_modules/*', '.git/*', '.venv/*', '*/__pycache__/*', '.DS_Store'], p.box), z = spawn(c.cmd, c.args, { cwd: c.cwd, env: c.env, stdio: ['ignore', 'pipe', 'ignore'] });
    res.writeHead(200, { ...heads(), 'Content-Type': 'application/zip' }); z.stdout.pipe(res); res.on('close', () => z.kill()); return null;
  },
};

const onRequest = async (req, res) => {
  const send = (status, d) => res.writeHead(status, { ...heads(), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(d));
  try {
    if (!hosts().includes(req.headers.host)) return send(403, { error: 'Unknown address.' });
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/hello') return send(200, { app: 'foundry' });
    if (url.pathname.startsWith('/api/')) {
      const who = whoIs(req.headers['x-foundry-key'], req); if (!who) return send(401, { error: 'This key does not work here.' });
      const r = routes[`${req.method} ${url.pathname}`]; if (!r) return send(404, { error: 'Not found.' });
      const out = await r(url.searchParams, req, res, who); return out === null ? undefined : send(200, out);
    }
    if (req.method !== 'GET') return send(405, {});
    const asset = url.pathname.startsWith('/assets/'), f = path.join(DIST, asset ? path.normalize(url.pathname) : 'index.html'); if (!f.startsWith(DIST + path.sep)) return send(404, {});
    fs.readFile(f, (e, d) => e ? send(404, { error: 'Not found.' }) : res.writeHead(200, { ...heads(), 'Content-Type': typeOf(f), 'Cache-Control': asset && /-[A-Z0-9]{8}\./.test(f) ? 'public, max-age=31536000, immutable' : 'no-cache' }).end(d));
  } catch (e) { if (!e.user) console.error(e); res.headersSent ? res.destroy() : send(e.status || (e.user ? 400 : 500), { error: e.user ? e.message : 'Something went wrong inside Foundry.' }); }
};
const server = http.createServer(onRequest);

/* A project's static pages, on their own port so that they can never act as Foundry itself. */
const LOGS = `<script>(()=>{if(parent===window)return;const say=(l,a)=>{try{parent.postMessage({fd:'log',level:l,text:a.map(x=>{if(x instanceof Error)return x.stack||x.message;if(typeof x==='object')try{return JSON.stringify(x)}catch{}return String(x)}).join(' ').slice(0,4000)},'*')}catch{}};
for(const l of['log','info','warn','error']){const o=console[l];console[l]=(...a)=>{say(l,a);o.apply(console,a)}}
addEventListener('error',e=>say('error',[e.message?e.message+' ('+(e.filename||'').split('/').pop()+':'+e.lineno+')':'Could not load '+(e.target?.src||e.target?.href||'a file').split('/').pop()]),true);addEventListener('unhandledrejection',e=>say('error',['Unhandled: ',e.reason]))})()</script>`;
const inject = h => { for (const re of [/<head[^>]*>/i, /<!doctype[^>]*>/i]) if (re.test(h)) return h.replace(re, m => m + LOGS); return LOGS + h; };
const onPage = async (req, res) => {
  const H = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    if (!hosts().map(h => h.replace(`:${PORT}`, `:${PAGES}`)).includes(req.headers.host)) throw 0;
    const of = p => /^\/([\w-]{16})(@[0-9a-f]{40})?(\/.*)?$/.exec(p), url = new URL(req.url, 'http://x'), m = of(url.pathname), slug = m && Object.keys(store.d.projects).find(s => store.project(s).preview === m[1]);
    if (!slug) { let from; try { from = of(new URL(req.headers.referer).pathname); } catch { } if (from) return res.writeHead(302, { ...H, Location: `/${from[1]}${from[2] || ''}${req.url}` }).end(); throw 0; }
    if (!LOCAL.some(h => req.headers.host === `${h}:${PAGES}`) && !visiting(req.socket.remoteAddress, slug)) throw 0;
    if (!m[3]) return res.writeHead(302, { ...H, Location: url.pathname + '/' }).end();
    const p = project(slug); p.rooms.flush(); let f = decodeURIComponent(m[3].slice(1)); if (!f || f.endsWith('/')) f += 'index.html';
    const b = m[2] ? await p.git.fileAt(m[2].slice(1), f) : p.files.readBuffer(f, 60 * 1024 * 1024), type = typeOf(f); res.writeHead(200, { ...H, 'Content-Type': type }).end(type.startsWith('text/html') ? inject(b.toString('utf8')) : b);
  } catch { res.writeHead(404, { ...H, 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><title>Nothing here</title><body style="font:16px system-ui;display:grid;place-content:center;min-height:90vh;margin:0;color:#6b5a70">This page is not in the project yet.'); }
};
const pages = http.createServer(onPage);

const wss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });
const onUpgrade = (req, sock, head) => {
  const url = new URL(req.url, 'http://x'), key = /(?:^|,)\s*key\.([\w-]+)/.exec(req.headers['sec-websocket-protocol'] || '')?.[1], who = whoIs(key, req), slug = url.searchParams.get('p'), user = who && (who.host ? store.person(url.searchParams.get('as')) : who.person);
  let from = ''; try { from = new URL(req.headers.origin).host; } catch { }
  if (url.pathname !== '/live' || !hosts().includes(req.headers.host) || !hosts().includes(from) || !user) return sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  wss.handleUpgrade(req, sock, head, ws => {
    ws.on('error', () => { });
    let p; try { p = enter(who, slug); } catch (e) { return ws.close(4004, Buffer.from(e.message).subarray(0, 120).toString().replace(/\uFFFD/g, '')); }
    p.info.opened = Date.now(); store.save();
    const c = { ws, user, host: who.host, lan: isLocal(req) ? null : plain(req.socket.remoteAddress), jobs: new Map(), view: '', path: null, line: 1, active: Date.now(), send: m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, event: (e, d) => c.send({ t: 'e', e, d }) };
    p.join(c); ws.on('close', () => { p.leave(c); if (c.lan) cutOff(); });
    ws.on('message', async raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t !== 'q') { try { if (Object.hasOwn(p.notes, m.t)) p.notes[m.t](c, m); } catch (e) { console.error(e.message); } return; }
      try { if (!Object.hasOwn(p.api, m.m)) throw bad('Unknown request.'); c.send({ t: 'r', id: m.id, r: await p.api[m.m](c, m.p || {}) ?? null }); }
      catch (e) { if (!e.user) console.error(m.m, e.message); c.send({ t: 'r', id: m.id, x: e.user ? e.message : 'That did not work. Try again.', binary: e.binary }); }
    });
  });
};
server.on('upgrade', onUpgrade);

const stop = () => { share(false); open.forEach(p => p.stop()); setTimeout(() => process.exit(0), 200); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, stop);
process.on('uncaughtException', e => console.error(e)); process.on('unhandledRejection', e => console.error(e));
if (!sandboxAvailable) { console.error('Foundry needs macOS, because it runs project code in the macOS sandbox.'); process.exit(1); }
const show = () => { if (process.env.OPEN_BROWSER) spawn('open', [`http://${HOST}:${PORT}/#key=${store.d.key}`], { stdio: 'ignore' }); };
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE') { console.error(e); process.exit(1); }
  const ours = await fetch(`http://${HOST}:${PORT}/api/hello`).then(r => r.json()).then(j => j.app === 'foundry').catch(() => false);
  console.log(ours ? '\n  Foundry is already running. Opening it.\n' : `\n  Port ${PORT} is used by another program. Close it, then try again.\n`); if (ours) show(); process.exit(ours ? 0 : 1);
});
pages.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `\n  Port ${PAGES}, which previews need, is used by another program.\n` : e); process.exit(1); });
server.listen(PORT, HOST, () => pages.listen(PAGES, HOST, () => { console.log(`\n  Foundry is running at http://${HOST}:${PORT}\n  Keep this window open. Press Ctrl+C to stop.\n`); show(); }));
