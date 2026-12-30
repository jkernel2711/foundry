// File access for the server itself, which is not sandboxed. Project code can create
// symlinks, so every path is resolved and must still land inside the project.
import fs from 'node:fs';
import path from 'node:path';

export const HIDDEN = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.DS_Store', '.next', '.cache', '.pytest_cache']);
export const MAX_TEXT = 2 * 1024 * 1024;
const MAX_ENTRIES = 6000;
const bad = msg => Object.assign(new Error(msg), { user: true });

export function clean(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 600 || rel.includes('\0') || rel.startsWith('/')) throw bad('That is not a valid path.');
  const parts = rel.split('/').filter(p => p && p !== '.');
  if (!parts.length || parts.includes('..') || parts.some(p => p.toLowerCase() === '.git')) throw bad('That is not a valid path.');
  return parts.join('/');
}

export class Files {
  constructor(root) { this.root = fs.realpathSync(root); }
  inside(p) { return p === this.root || p.startsWith(this.root + path.sep); }

  /** Absolute path whose existing ancestors are confirmed to be real folders in the project. */
  locate(rel) {
    const abs = path.join(this.root, clean(rel));
    let dir = path.dirname(abs);
    while (!fs.existsSync(dir)) dir = path.dirname(dir);
    if (!this.inside(fs.realpathSync(dir))) throw bad('That path leads outside the project.');
    return abs;
  }
  open(rel, flags) {
    const abs = this.locate(rel);
    const fd = fs.openSync(abs, flags | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK, 0o644);
    const a = fs.fstatSync(fd), real = fs.realpathSync(abs), b = fs.statSync(real);
    if (!a.isFile() || !this.inside(real) || a.ino !== b.ino || a.dev !== b.dev) { fs.closeSync(fd); throw bad('That is not a regular project file.'); }
    return fd;
  }
  readBuffer(rel, max = MAX_TEXT) {
    let fd;
    try { fd = this.open(rel, fs.constants.O_RDONLY); }
    catch (e) { if (e.user) throw e; throw bad(e.code === 'ENOENT' ? `${rel} no longer exists.` : `${rel} could not be opened.`); }
    try {
      if (fs.fstatSync(fd).size > max) throw bad(`${rel} is too large to open here.`);
      return fs.readFileSync(fd);
    } finally { fs.closeSync(fd); }
  }
  readText(rel) {
    const b = this.readBuffer(rel);
    if (b.subarray(0, 8000).includes(0)) throw Object.assign(bad(`${rel} is not a text file.`), { binary: true });
    return b.toString('utf8');
  }
  exists(rel) { try { fs.lstatSync(this.locate(rel)); return true; } catch { return false; } }
  write(rel, data) {
    const abs = this.locate(rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const fd = this.open(rel, fs.constants.O_RDWR | fs.constants.O_CREAT);
    try {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      fs.ftruncateSync(fd, 0);
      let at = 0; while (at < buf.length) at += fs.writeSync(fd, buf, at, buf.length - at, at);
    } finally { fs.closeSync(fd); }
  }
  mkdir(rel) { fs.mkdirSync(this.locate(rel), { recursive: true }); }
  rename(from, to) {
    if (this.exists(to) && from.toLowerCase() !== to.toLowerCase()) throw bad(`${to} already exists.`);
    if ((to + '/').startsWith(from + '/') && to !== from) throw bad('A folder cannot be moved into itself.');
    const dest = this.locate(to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(this.locate(from), dest);
  }
  moveOut(rel, dest) { fs.renameSync(this.locate(rel), dest); }

  /** Flat, sorted listing. Symlinks are never followed. */
  tree() {
    const out = [];
    const walk = (dir, rel) => {
      let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      list.sort((a, b) => b.isDirectory() - a.isDirectory() || a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const e of list) {
        if (out.length >= MAX_ENTRIES) return;
        if (HIDDEN.has(e.name)) continue;
        const p = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) { out.push({ p, d: 1 }); walk(path.join(dir, e.name), p); } else if (e.isFile()) out.push({ p });
      }
    };
    walk(this.root, '');
    return out;
  }
}
