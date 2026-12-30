// One open project: files, live documents, terminals, Git and the board, wired together.
import fs from 'node:fs';
import net from 'node:net';
import { Files, HIDDEN, clean } from './files.js';
import { Rooms } from './rooms.js';
import { Terminals } from './terminals.js';
import { Git } from './git.js';
import { Lsp } from './lsp.js';
import { Board } from './board.js';
import { Canvas } from './canvas.js';
import { exec } from './exec.js';
import { bad, line, secret } from './store.js';
import * as ai from './ai.js';

const fail = m => { throw bad(m); };
const sq = s => `'${s.replace(/'/g, `'\\''`)}'`;
const CODE = /\.(jsx?|mjs|cjs|tsx?|py|c|h|cc|cpp|cxx|hpp|java|rs|go|css|scss|html?|vue|svelte|sh|sql|swift|kt|rb|php|lua)$/i;
const MARK = /(?:\/\/|#|\/\*|<!--|--|^\s*\*)\s*(?:@)?(TODO|FIXME|HACK|BUG)\b[:\s(-]*(.*?)(?:\*\/|-->)?\s*$/;

export class Project {
  constructor(store, slug) {
    if (!fs.existsSync(store.root(slug))) fail('This project’s folder is missing from the projects folder. Put it back, or delete the project from the home page.');
    this.store = store; this.slug = slug; this.info = store.project(slug); this.clean = clean; this.ports = store.ports(slug); this.clients = new Set(); this.live = [];
    this.box = { root: store.root(slug), home: store.home(slug), port: this.info.port, ports: this.ports, internet: this.info.internet };
    this.files = new Files(this.box.root); this.board = new Board(store.boardFile(slug), (e, d) => this.cast(e, d));
    this.canvas = new Canvas(store.canvasFile(slug)); this.git = new Git(this.box); this.terms = new Terminals(this); this.lsp = new Lsp(this); this.rooms = new Rooms(this.files);
    Object.assign(this.rooms, { onOpen: r => this.lsp.opened(r), onChange: r => this.lsp.changed(r), onClose: p => this.lsp.closed(p), onSave: p => this.cast('saved', p) });
    this.lastTree = JSON.stringify(this.files.tree());
    this.watcher = fs.watch(this.files.root, { recursive: true }, (_, f) => this.touched(f)); this.watcher.on('error', () => { });
    this.poll = setInterval(() => this.checkPorts(), 1500); this.poll.unref();
    this.syncCommits();
  }
  cast(e, d) { for (const c of this.clients) c.event(e, d); }
  touched(f) {
    if (f && f.split('/').some(p => HIDDEN.has(p) && p !== '.git')) return;
    (this.changed ||= new Set()).add(f || ''); clearTimeout(this.soon);
    this.soon = setTimeout(() => { const l = [...this.changed]; this.changed = null; if (l.some(p => !/^\.git(\/|$)/.test(p))) this.refresh(); if (l.some(p => /^\.git(\/|$)/.test(p))) this.syncCommits(); this.cast('git', null); }, 120);
  }
  refresh() {
    const tree = this.files.tree(), s = JSON.stringify(tree); if (s !== this.lastTree) { this.lastTree = s; this.cast('tree', tree); }
    for (const r of [...this.rooms.map.values()]) if (this.files.exists(r.path)) r.fromDisk(); else { r.gone = true; const who = [...r.clients.keys()]; this.rooms.drop(r.path); for (const c of who) c.event('closed', r.path); }
  }
  async history(n, extra = []) {
    const r = await this.git.run(['log', '-n', String(n), ...extra, '--numstat', '--pretty=format:%x1e%H%x1f%an%x1f%at%x1f%B%x1f'], { soft: true }); if (r.code) return [];
    return r.out.split('\x1e').filter(s => s.trim()).map(s => { const [id, who, at, msg, stat = ''] = s.split('\x1f'); const files = stat.trim().split('\n').filter(Boolean).map(l => l.split('\t')); return { id, who, at: +at * 1000, msg: msg.trim(), files: files.map(f => f[2]).filter(Boolean), add: files.reduce((a, f) => a + (+f[0] || 0), 0), del: files.reduce((a, f) => a + (+f[1] || 0), 0) }; });
  }
  /** Commits are found in Git itself, so ones made in the terminal link to tasks too. */
  async syncCommits() {
    if (this.syncing) { this.again = true; return; } this.syncing = true;
    try { do { this.again = false; this.board.commits(await this.history(200), n => this.store.d.people.find(p => p.name === n)?.id || ''); } while (this.again); } catch (e) { console.error('commits:', e.message); } finally { this.syncing = false; }
  }
  async checkPorts() {
    if (!this.terms.running() && !this.live.length) return;
    const up = (await Promise.all(this.ports.map(p => new Promise(ok => { const s = net.connect({ port: p, host: 'localhost', autoSelectFamily: true }); s.setTimeout(400); const end = v => { s.destroy(); ok(v && p); }; s.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false)); })))).filter(Boolean);
    if (up.join() !== this.live.join()) { this.live = up; this.cast('ports', up); this.onPorts?.(); }
  }
  online() { const m = new Map(); for (const c of this.clients) { const x = m.get(c.user.id); if (!x || c.active > x.active) m.set(c.user.id, { id: c.user.id, view: c.view, path: c.path, line: c.line, active: c.active }); } return [...m.values()]; }
  join(c) { this.clients.add(c); this.cast('online', this.online()); }
  leave(c) { this.clients.delete(c); this.rooms.leaveAll(c); c.jobs.forEach(j => j.abort()); this.cast('online', this.online()); }
  publicInfo() { const { name, about, kind, run, port, internet, preview, start, end } = this.info; return { slug: this.slug, name, about, kind, run, port, internet, preview, start, end }; }

  async search(text) {
    if (!text) return []; this.rooms.flush();
    const r = await exec(this.box, '/usr/bin/grep', ['-rnIF', '-i', '-m', '50', ...[...HIDDEN].map(h => '--exclude-dir=' + h), '-e', text, '.'], { timeout: 8000, max: 2_000_000 });
    return r.out.split('\n').slice(0, 500).map(l => /^\.\/(.+?):(\d+):(.*)$/.exec(l)).filter(Boolean).map(m => ({ path: m[1], line: +m[2], text: m[3].slice(0, 300) }));
  }
  /** TODO, FIXME, HACK and BUG comments in the code, with the task each one became. */
  radar() {
    const out = [];
    for (const f of this.files.tree()) {
      if (f.d || !CODE.test(f.p) || out.length >= 200) continue; let t; try { t = this.rooms.content(f.p); } catch { continue; } if (t.length > 300_000) continue;
      t.split('\n').forEach((l, i) => { const m = l.length < 500 && MARK.exec(l); if (m && out.length < 200) { const text = m[2].trim() || 'Look at this line'; out.push({ path: f.p, line: i + 1, tag: m[1], text, n: this.board.d.tasks.find(k => k.src?.path === f.p && k.src.text === text)?.n }); } });
    }
    return out;
  }
  runCommand(p) {
    const f = sq(p), out = '"$TMPDIR/fd-run"', need = (bin, name, brew, then) => `if ${bin} >/dev/null 2>&1; then ${then}; else echo "${name} is not installed on this Mac. Install it with: brew install ${brew}"; exit 1; fi`;
    switch (p.split('.').pop().toLowerCase()) {
      case 'py': return `if [ -x .venv/bin/python ]; then .venv/bin/python ${f}; else python3 ${f}; fi`;
      case 'js': case 'mjs': case 'cjs': case 'ts': case 'mts': return `node ${f}`;
      case 'cpp': case 'cc': case 'cxx': return `g++ -std=c++20 -O1 -Wall -Wextra ${f} -o ${out} && ${out}`;
      case 'c': return `clang -std=c17 -O1 -Wall -Wextra ${f} -o ${out} -lm && ${out}`;
      case 'java': return need('java -version', 'Java', 'openjdk', `java ${f}`);
      case 'rs': return need('command -v rustc', 'Rust', 'rust', `rustc --edition 2021 -o ${out} ${f} && ${out}`);
      case 'go': return need('command -v go', 'Go', 'go', `go run ${f}`);
      case 'sh': case 'zsh': return `zsh ${f}`;
      default: return null;
    }
  }
  toTrash(p) { this.files.moveOut(p, this.store.trashPath(p.split('/').pop())); }

  api = {
    hello: c => ({ me: c.user.id, people: this.store.people(), project: this.publicInfo(), tree: this.files.tree(), terms: this.terms.list(), ports: this.live, online: this.online(), board: this.board.view(), diags: Object.fromEntries(this.lsp.diags) }),
    presence: (c, { view, path, line }) => { Object.assign(c, { view: String(view || '').slice(0, 20), path: typeof path === 'string' ? path.slice(0, 600) : null, line: +line || 1, active: Date.now() }); this.cast('online', this.online()); },
    settings: (c, x) => {
      if (x.internet !== undefined && !!x.internet !== !!this.info.internet && !c.host) fail('Only the host can change internet access.');
      if (x.name !== undefined) this.info.name = line(x.name, 60, 'The name');
      for (const k of ['about', 'run']) if (x[k] !== undefined) this.info[k] = String(x[k]).trim().slice(0, 600);
      for (const k of ['start', 'end']) if (x[k] !== undefined) this.info[k] = /^\d{4}-\d\d-\d\d$/.test(x[k]) ? x[k] : '';
      if (x.internet !== undefined) this.box.internet = this.info.internet = !!x.internet;
      this.store.save(); this.cast('project', this.publicInfo());
    },

    'doc.open': (c, { path }) => this.rooms.open(c, clean(path)),
    'doc.close': (c, { path }) => this.rooms.leave(c, path),
    'file.create': (c, { path, dir, content }) => { const p = clean(path); if (this.files.exists(p)) fail(`${p} already exists.`); dir ? this.files.mkdir(p) : this.files.write(p, String(content || '')); this.refresh(); return p; },
    'file.rename': (c, { from, to }) => {
      const a = clean(from), b = clean(to); this.rooms.flush(); this.files.rename(a, b);
      for (const r of [...this.rooms.map.values()].filter(r => r.path === a || r.path.startsWith(a + '/'))) { const who = [...r.clients.keys()]; r.gone = true; this.rooms.drop(r.path); for (const x of who) x.event('moved', { from: r.path, to: b + r.path.slice(a.length) }); }
      this.refresh(); return b;
    },
    'file.delete': (c, { path }) => { const p = clean(path); this.rooms.flush(); this.toTrash(p); this.refresh(); this.board.log(c.user.id, 'file', `deleted ${p}`); this.board.push('log'); },
    'files.apply': (c, { changes }) => {
      if (!Array.isArray(changes) || changes.length > 200) fail('Too many changes at once.');
      for (const x of changes) { const p = clean(x.path), now = this.files.exists(p) ? this.rooms.content(p) : null; if (now !== x.before) fail(`${p} has changed since this was prepared. Ask the AI again so nobody's work is lost.`); }
      for (const x of changes) { const p = clean(x.path); if (x.content === null) { if (this.files.exists(p)) this.toTrash(p); } else this.rooms.setContent(p, String(x.content)); this.board.edited(c.user.id, p); }
      this.refresh();
    },
    sources: () => { let total = 0; const out = []; for (const f of this.files.tree()) { if (f.d || !/\.(jsx?|tsx?|mjs)$/.test(f.p)) continue; try { const t = this.rooms.content(f.p); if ((total += t.length) > 1_500_000) break; out.push([f.p, t]); } catch { } } return out; },
    search: (c, { text }) => this.search(String(text || '').slice(0, 300)),
    radar: () => this.radar(),
    lsp: (c, { path, method, params }) => this.lsp.ask(clean(path), method, params),

    run: (c, { path, cols, rows }) => { this.rooms.flush(); const command = path ? this.runCommand(clean(path)) : this.info.run; if (!command) fail(path ? 'Foundry does not know how to run this kind of file.' : 'Set a run command in project settings first.'); return this.terms.create({ command, by: c.user.name, cols, rows }); },
    'term.new': (c, { cols, rows }) => this.terms.create({ by: c.user.name, cols, rows }),
    'term.replay': (c, { id }) => this.terms.get(id).buf,
    'term.close': (c, { id }) => this.terms.close(id),

    'git.status': () => { this.rooms.flush(); return this.git.status(); },
    'git.init': c => this.git.init(c.user.name),
    'git.commit': async (c, { message, paths }) => { this.rooms.flush(); await this.git.commit(String(message || '').trim().slice(0, 4000), c.user.name, paths); await this.syncCommits(); this.cast('git', null); },
    'git.log': () => this.history(400),
    'git.show': (c, { id }) => this.git.show(id),
    'git.original': (c, { path }) => this.git.original(path),
    'git.discard': async (c, { path }) => { const p = clean(path); this.rooms.flush(); await this.git.discard(p); this.refresh(); this.cast('git', null); },
    'git.branches': () => this.git.branches(),
    'git.switch': async (c, { name, create }) => { this.rooms.flush(); await this.git.switch(name, create); this.refresh(); this.board.log(c.user.id, 'commit', `switched to branch ${name}`); this.board.push('log'); this.cast('git', null); },

    'task.save': (c, { task }) => this.board.saveTask(c.user.id, task),
    'task.many': (c, { tasks }) => { for (const t of tasks.slice(0, 40)) this.board.saveTask(c.user.id, { ...t, id: undefined }); },
    'task.move': (c, p) => this.board.move(c.user.id, p),
    'task.delete': (c, { id }) => this.board.removeTask(c.user.id, id),
    'task.focus': (c, { id }) => this.board.setFocus(c.user.id, id),
    'event.save': (c, { event }) => this.board.saveEvent(c.user.id, event),
    'event.import': (c, { events }) => this.board.importEvents(c.user.id, events),
    'event.delete': (c, { id }) => this.board.removeEvent(id),
    'chat.send': (c, { ch, text }) => { this.board.say(c.user.id, ch, text); if (/(^|[^\w@])@ai\b/i.test(text)) this.answer(c.user, ch); },
    canvas: () => this.canvas.view(),
    'chat.react': (c, { id, e }) => this.board.react(c.user.id, id, e),
    'chat.delete': (c, { id }) => this.board.unsay(c.user.id, id),
    'chat.channel': (c, { name }) => this.board.addChannel(c.user.id, name),

    'ai.models': () => ai.models(),
    'ai.suggest': (c, p) => { c.suggesting?.abort(); const a = c.suggesting = new AbortController(); return ai.suggest(p, a.signal); },
    'ai.rewrite': (c, p) => this.job(c, p.job, s => ai.rewrite(p, s)),
    'ai.plan': (c, p) => this.job(c, p.job, s => ai.plan(this, { ...p, existing: this.board.d.tasks.map(t => t.title) }, s)),
    'ai.chat': (c, p) => this.job(c, p.job, s => (p.mode === 'build' ? ai.build : ai.ask)(this, p, d => c.event('ai', { job: p.job, ...d }), s)),
    'ai.stop': (c, { job }) => c.jobs.get(job)?.abort(),
  };
  /** Someone wrote @ai in a channel. */
  async answer(user, ch) {
    const name = id => id === 'ai' ? 'Foundry AI' : this.store.person(id)?.name || 'Someone', said = this.board.d.chat.filter(m => m.ch === ch && !m.live).slice(-12), reply = this.board.begin(ch), stop = this.quit = new AbortController(), t = setTimeout(() => stop.abort(), 180000); let made = 0;
    try {
      await ai.talk(this, { messages: said.map(m => m.uid === 'ai' ? { role: 'assistant', content: m.text.slice(0, 3000) } : { role: 'user', content: `${name(m.uid)}: ${m.text.slice(0, 3000)}` }), tasks: this.board.d.tasks.slice(-60).map(t => `#${t.n} [${t.status}] ${t.title}${t.who ? ` (${name(t.who)})` : ''}${t.due ? ` due ${t.due}` : ''}${t.blocked ? ` BLOCKED: ${t.blocked}` : ''}`).join('\n'), addTask: (title, desc) => { if (++made > 8) throw bad('That is enough tasks for one message.'); return this.board.saveTask(user.id, { title, desc }).n; } }, reply.grow, stop.signal);
      reply.end();
    } catch (e) { reply.end(stop.signal.aborted ? 'I ran out of time. Try asking for something smaller.' : e.user ? e.message : 'Something went wrong. Ask me again.'); if (!e.user && !stop.signal.aborted) console.error('chat ai:', e.message); } finally { clearTimeout(t); }
  }
  async job(c, id, fn) {
    if (c.jobs.size >= 2) fail('Wait for the AI to finish, or stop it first.'); id ||= secret(4);
    const a = new AbortController(); c.jobs.set(id, a);
    try { return await fn(a.signal); } catch (e) { if (a.signal.aborted) return null; throw e; } finally { c.jobs.delete(id); }
  }
  notes = {
    u: (c, m) => { this.rooms.update(c, m.path, m.u); if (this.rooms.get(m.path)?.clients.has(c)) this.board.edited(c.user.id, m.path); },
    a: (c, m) => this.rooms.cursor(c, m.path, m.id, String(m.u).slice(0, 4000)),
    cv: (c, m) => { const ops = this.canvas.apply(m.ops, c.user.id); if (ops.length) for (const o of this.clients) if (o !== c) o.send({ t: 'cv', ops }); },
    cc: (c, m) => { const d = { t: 'cc', id: c.user.id, x: +m.x || 0, y: +m.y || 0, v: Array.isArray(m.v) ? m.v.slice(0, 3).map(Number) : null }; for (const o of this.clients) if (o !== c && o.view === 'canvas' && o.user.id !== c.user.id) o.send(d); },
    ti: (c, m) => this.terms.input(m.id, m.d),
    tr: (c, m) => this.terms.resize(m.id, m.cols, m.rows),
  };
  stop() { clearInterval(this.poll); clearTimeout(this.soon); this.watcher.close(); this.rooms.flush(); this.board.flush(); this.canvas.flush(); this.quit?.abort(); this.terms.closeAll(); this.lsp.stop(); }
}
