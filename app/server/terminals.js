// Shared terminals: the whole team sees the same shells and runs.
import pty from 'node-pty';
import { confine } from './sandbox.js';

const KEEP = 200_000, LIMIT = 10;

export class Terminals {
  constructor(ctx) { this.ctx = ctx; this.map = new Map(); this.n = 0; }
  list() { return [...this.map.values()].map(({ id, title, run, exit, by, command }) => ({ id, title, run, exit, by, command })); }
  create({ command, title, by, cols = 100, rows = 24 }) {
    const run = !!command;
    if (run) for (const t of this.map.values()) if (t.run) this.close(t.id);
    if (this.map.size >= LIMIT) throw Object.assign(new Error('Close a terminal first. Ten can be open at once.'), { user: true });
    const c = confine('/bin/zsh', run ? ['-c', command] : ['-f', '-i'], { ...this.ctx.box, extra: { PROMPT: '%F{yellow}%1~%f %# ', PS1: '%F{yellow}%1~%f %# ' } });
    const size = { cols: clamp(cols, 20, 400), rows: clamp(rows, 5, 200) };
    const id = ++this.n;
    const p = pty.spawn(c.cmd, c.args, { name: 'xterm-256color', cwd: c.cwd, env: c.env, ...size });
    const t = { id, title: title || (run ? 'Run' : `Terminal ${id}`), run, command, by, p, buf: '', exit: null };
    this.map.set(id, t);
    if (run) t.buf = `\x1b[2m$ ${command}\x1b[0m\r\n`;
    p.onData(d => { t.buf = (t.buf + d).slice(-KEEP); this.ctx.cast('term.data', { id, d }); });
    p.onExit(({ exitCode, signal }) => {
      t.exit = signal ? 128 + signal : exitCode;
      if (!this.map.has(id)) return;
      const d = `\r\n\x1b[2m${t.exit === 0 ? 'Finished' : `Stopped with exit code ${t.exit}`}\x1b[0m\r\n`;
      t.buf += d; this.ctx.cast('term.data', { id, d }); this.changed();
    });
    this.changed();
    return id;
  }
  changed() { this.ctx.cast('term.list', this.list()); }
  get(id) { const t = this.map.get(id); if (!t) throw Object.assign(new Error('That terminal is closed.'), { user: true }); return t; }
  input(id, d) { const t = this.map.get(id); if (t && t.exit === null) t.p.write(String(d)); }
  resize(id, cols, rows) { const t = this.map.get(id); if (t && t.exit === null) try { t.p.resize(clamp(cols, 20, 400), clamp(rows, 5, 200)); } catch { } }
  close(id) {
    const t = this.map.get(id); if (!t) return;
    this.map.delete(id);
    if (t.exit === null) {
      const { pid } = t.p;
      try { process.kill(-pid, 'SIGHUP'); } catch { }
      try { process.kill(-pid, 'SIGTERM'); } catch { }
      setTimeout(() => { if (t.exit === null) try { process.kill(-pid, 'SIGKILL'); } catch { } }, 1500);
    }
    this.changed();
  }
  running() { return [...this.map.values()].some(t => t.exit === null); }
  closeAll() { for (const id of [...this.map.keys()]) this.close(id); }
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.floor(+n) || a));
