import { spawn } from 'node:child_process';
import { confine } from './sandbox.js';

/** Runs a short command inside the project's sandbox and collects its output. */
export function exec(box, cmd, args, { timeout = 20000, input, max = 4_000_000, env, raw } = {}) {
  return new Promise((resolve, reject) => {
    const c = confine(cmd, args, { ...box, extra: env });
    const p = spawn(c.cmd, c.args, { cwd: c.cwd, env: c.env, detached: true });
    let out = '', err = '', cut = false;
    const kill = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { } };
    const timer = setTimeout(() => { cut = true; kill(); }, timeout);
    if (raw) { out = []; let n = 0; p.stdout.on('data', d => { out.push(d); if ((n += d.length) > max) { cut = true; kill(); } }); } else p.stdout.setEncoding('utf8').on('data', d => { out += d; if (out.length > max) { cut = true; kill(); } });
    p.stderr.setEncoding('utf8').on('data', d => { if (err.length < 100_000) err += d; });
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, out: raw ? Buffer.concat(out) : out, err, cut }); });
    p.stdin.on('error', () => { }); p.stdin.end(input);
  });
}
