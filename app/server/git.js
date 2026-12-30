// Git runs in the project's sandbox because a repository's own config and hooks can run code.
import { exec } from './exec.js';
import { clean } from './files.js';

const fail = msg => { throw Object.assign(new Error(msg), { user: true }); };

export class Git {
  constructor(box) { this.box = box; }
  async run(args, opts = {}) {
    const who = opts.by || 'Foundry', mail = who.toLowerCase().replace(/[^a-z0-9]+/g, '.') + '@foundry.local';
    const r = await exec(this.box, '/usr/bin/env', ['git', '-c', 'core.quotepath=off', '-c', 'commit.gpgsign=false', ...args],
      { timeout: opts.timeout, input: opts.input, env: { GIT_AUTHOR_NAME: who, GIT_COMMITTER_NAME: who, GIT_AUTHOR_EMAIL: mail, GIT_COMMITTER_EMAIL: mail, GIT_OPTIONAL_LOCKS: '0' } });
    if (r.code !== 0 && !opts.soft) fail((r.err || r.out).trim().split('\n').slice(-3).join('\n') || 'Git could not do that.');
    return r;
  }
  async init(by) { await this.run(['init', '-q', '-b', 'main']); await this.commit('Start project', by); }
  async status() {
    const r = await this.run(['status', '--porcelain=v1', '-z', '-b', '-uall'], { soft: true });
    if (r.code !== 0) return { repo: false, files: [] };
    const parts = r.out.split('\0').filter(Boolean), files = [];
    let branch = 'main';
    for (let i = 0; i < parts.length; i++) {
      const s = parts[i];
      if (s.startsWith('## ')) { branch = s.slice(3).replace(/^No commits yet on /, '').split('...')[0]; continue; }
      const code = s.slice(0, 2), path = s.slice(3);
      if (/[RC]/.test(code)) i++;
      files.push({ path, kind: code === '??' || code.includes('A') ? 'new' : code.includes('D') ? 'deleted' : /U/.test(code) ? 'conflict' : 'changed' });
    }
    return { repo: true, branch, files };
  }
  async commit(message, by, paths) {
    if (!String(message).trim()) fail('Write a short message first.');
    if (paths) {
      if (!paths.length) fail('Choose at least one file.');
      const list = paths.map(clean);
      await this.run(['add', '-A', '--', ...list.map(p => ':(literal)' + p)]);
      await this.run(['commit', '-q', '-F', '-', '--only', '--', ...list.map(p => ':(literal)' + p)], { input: message, by });
    } else { await this.run(['add', '-A']); await this.run(['commit', '-q', '--allow-empty', '-F', '-'], { input: message, by }); }
  }
  async log() {
    const r = await this.run(['log', '-n', '60', '--pretty=format:%h%x1f%an%x1f%at%x1f%s%x1e'], { soft: true });
    return r.code ? [] : r.out.split('\x1e').map(l => l.trim()).filter(Boolean).map(l => { const [id, who, at, msg] = l.split('\x1f'); return { id, who, at: +at * 1000, msg }; });
  }
  async show(id) {
    if (!/^[0-9a-f]{4,40}$/.test(id)) fail('Unknown commit.');
    return (await this.run(['show', '--no-ext-diff', '--no-textconv', '--stat', '--patch', '--format=%B', id])).out.slice(0, 400_000);
  }
  async original(path) { const r = await this.run(['show', 'HEAD:' + clean(path)], { soft: true }); return r.code ? '' : r.out; }
  /** One file exactly as it was at a commit, for running old versions of a page. */
  async fileAt(id, path) { if (!/^[0-9a-f]{40}$/.test(id)) fail('Unknown commit.'); const r = await exec(this.box, '/usr/bin/env', ['git', 'cat-file', 'blob', `${id}:${clean(path)}`], { raw: true, max: 60 * 1024 * 1024 }); if (r.code || r.cut) fail('That file did not exist yet.'); return r.out; }
  async discard(path) {
    const p = ':(literal)' + clean(path);
    const known = await this.run(['cat-file', '-e', 'HEAD:' + clean(path)], { soft: true });
    if (known.code !== 0) fail('This file is new, so there is no earlier version. Delete it from Files instead.');
    await this.run(['checkout', 'HEAD', '--', p]);
  }
  async branches() { const r = await this.run(['branch', '--format=%(refname:short)'], { soft: true }); return r.out.split('\n').filter(Boolean); }
  async switch(name, create) {
    if (!/^[\w][\w./-]{0,80}$/.test(name)) fail('Use letters, numbers, dashes and slashes for branch names.');
    await this.run(['switch', ...(create ? ['-c'] : []), name]);
  }
}
