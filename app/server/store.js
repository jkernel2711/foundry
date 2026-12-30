// The workspace: people, projects and the key that opens Foundry. One private JSON file.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const secret = (n = 24) => randomBytes(n).toString('base64url');
export const bad = (msg, status = 400) => Object.assign(new Error(msg), { user: true, status });
export function writeJson(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 }); fs.renameSync(tmp, file); }
export const line = (s, max, what) => { s = String(s ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim(); if (!s) throw bad(`${what} is empty.`); if (s.length > max) throw bad(`${what} is too long.`); return s; };
const hash = s => createHash('sha256').update(String(s)).digest();
export const COLORS = ['#ff8a5c', '#5cb8ff', '#c79bff', '#5fd6a0', '#ff7fb0', '#e0c04a', '#7f9bff', '#4fd0cf', '#f29bd8'];
const FIRST_PORT = 43000, PORTS_EACH = 10;

export class Store {
  constructor(base) {
    this.projectsDir = path.join(base, 'projects'); this.dataDir = path.join(base, 'data'); this.file = path.join(this.dataDir, 'workspace.json');
    fs.mkdirSync(this.projectsDir, { recursive: true }); fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    this.d = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : { key: secret(), people: [], projects: {} };
    this.save();
  }
  save() { writeJson(this.file, this.d); }
  keyOk(k) { return !!k && timingSafeEqual(hash(k), hash(this.d.key)); }

  /** Whose invite is this? Only a hash of each invite key is stored. */
  invited(k) { if (!k) return null; const h = hash(k).toString('hex'); return this.d.people.find(p => p.invite === h) || null; }
  newInvite(id) { const p = this.person(id); if (!p) throw bad('That person is no longer here.'); if (p.id === this.hostId()) throw bad('You are the host, so you do not need an invite.'); const k = secret(); p.invite = hash(k).toString('hex'); this.save(); return k; }
  dropInvite(id) { const p = this.person(id); if (p) { delete p.invite; this.save(); } }
  hostId() { return this.d.people[0]?.id; }
  setAccess(id, slugs) { const p = this.person(id); if (!p) throw bad('That person is no longer here.'); p.projects = [...new Set(slugs)].filter(s => this.project(s)); this.save(); }
  /** What other people may know about each person: never the invite. */
  people() { return this.d.people.map(({ id, name, role, color }) => ({ id, name, role, color, ...(id === this.hostId() ? { host: true } : {}) })); }
  person(id) { return this.d.people.find(p => p.id === id); }
  savePerson({ id, name, role, color }) {
    name = line(name, 40, 'The name'); role = String(role || '').trim().slice(0, 60);
    if (this.d.people.some(p => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw bad(`Someone called ${name} is already here.`);
    let p = this.person(id);
    if (id && !p) throw bad('That person is no longer here.');
    if (!p) this.d.people.push(p = { id: secret(6), color: COLORS.find(c => !this.d.people.some(x => x.color === c)) || COLORS[this.d.people.length % COLORS.length], joined: Date.now() });
    Object.assign(p, { name, role }, COLORS.includes(color) ? { color } : {}); this.save(); return p;
  }
  removePerson(id) { if (id === this.hostId()) throw bad('The host cannot be removed.'); this.d.people = this.d.people.filter(p => p.id !== id); this.save(); }

  project(slug) { return Object.hasOwn(this.d.projects, slug) ? this.d.projects[slug] : null; }
  root(slug) { return path.join(this.projectsDir, slug); }
  home(slug) { return path.join(this.dataDir, 'homes', slug); }
  boardFile(slug) { return path.join(this.dataDir, 'boards', slug + '.json'); }
  canvasFile(slug) { return path.join(this.dataDir, 'canvas', slug + '.json'); }
  create(name, kind, run = '') {
    name = line(name, 60, 'The project name');
    const stem = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
    let slug = stem, n = 2; while (this.project(slug) || fs.existsSync(this.root(slug)) || fs.existsSync(this.home(slug))) slug = `${stem}-${n++}`;
    const used = new Set(Object.values(this.d.projects).map(p => p.port)); let port = FIRST_PORT; while (used.has(port)) port += PORTS_EACH;
    fs.mkdirSync(this.root(slug)); fs.mkdirSync(this.home(slug), { recursive: true });
    this.d.projects[slug] = { name, about: '', kind, run, port, internet: false, preview: secret(12), start: today(), end: '', created: Date.now(), opened: Date.now() };
    this.save(); return slug;
  }
  ports(slug) { const { port } = this.project(slug); return Array.from({ length: PORTS_EACH }, (_, i) => port + i); }
  trashPath(label) { const dir = path.join(this.dataDir, 'trash', new Date().toISOString().replace(/[:.]/g, '-') + '-' + secret(3)); fs.mkdirSync(dir, { recursive: true }); return path.join(dir, label); }
  /** Everything goes to data/trash. Works even when the folder was already removed in Finder. */
  remove(slug) {
    const bin = path.dirname(this.trashPath(slug));
    for (const [from, to] of [[this.root(slug), slug], [this.boardFile(slug), 'board.json'], [this.canvasFile(slug), 'canvas.json'], [this.home(slug), 'home']]) if (fs.existsSync(from)) fs.renameSync(from, path.join(bin, to));
    delete this.d.projects[slug]; for (const p of this.d.people) if (p.projects) p.projects = p.projects.filter(s => s !== slug); this.save();
  }
}
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
