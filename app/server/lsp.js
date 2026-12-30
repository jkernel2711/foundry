// Language servers: clangd for C and C++, Pyright for Python. One per project, shared by
// the team, fed from the live documents so everyone sees the same errors.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { confine } from './sandbox.js';

const pyright = path.dirname(fileURLToPath(import.meta.resolve('pyright/package.json')));
const clangd = '/Library/Developer/CommandLineTools/usr/bin/clangd';
const KINDS = {
  python: { ext: /\.pyi?$/, id: () => 'python', cmd: () => [process.execPath, [path.join(pyright, 'langserver.index.js'), '--stdio']], readOnly: [pyright], ok: () => true },
  cpp: {
    ext: /\.(c|h|cc|cpp|cxx|hpp|hh)$/, id: p => p.endsWith('.c') ? 'c' : 'cpp', readOnly: [], ok: () => fs.existsSync(clangd),
    cmd: () => [clangd, ['--background-index=false', '--header-insertion=never', '--clang-tidy=false', '--log=error', '--pch-storage=memory']],
  },
};
export const lspKind = p => Object.keys(KINDS).find(k => KINDS[k].ext.test(p));
const ALLOWED = new Set(['completion', 'hover', 'definition', 'references', 'signatureHelp', 'rename', 'formatting', 'documentSymbol'].map(m => 'textDocument/' + m));

class Server {
  constructor(owner, kind) {
    this.owner = owner; this.kind = KINDS[kind]; this.name = kind; this.pending = new Map(); this.seq = 0; this.docs = new Map(); this.buf = Buffer.alloc(0);
    this.root = pathToFileURL(owner.ctx.files.root).href;
    const { box } = owner.ctx;
    if (kind === 'cpp') {
      const dir = path.join(box.home, 'Library/Preferences/clangd'); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'config.yaml'), 'If:\n  PathMatch: .*\\.(cpp|cc|cxx|hpp|hh|h)\nCompileFlags:\n  Add: [-std=c++20, -Wall, -Wextra]\n---\nIf:\n  PathMatch: .*\\.c\nCompileFlags:\n  Add: [-std=c17, -Wall, -Wextra]\n');
    }
    const [cmd, args] = this.kind.cmd(), c = confine(cmd, args, { ...box, readOnly: this.kind.readOnly, network: false });
    this.p = spawn(c.cmd, c.args, { cwd: c.cwd, env: c.env, stdio: ['pipe', 'pipe', 'ignore'] });
    this.p.stdin.on('error', () => { });
    this.p.stdout.on('data', d => this.read(d));
    this.p.on('error', () => this.end()); this.p.on('exit', () => this.end());
    this.ready = this.request('initialize', {
      processId: null, rootUri: this.root, workspaceFolders: [{ uri: this.root, name: 'project' }],
      capabilities: {
        workspace: { configuration: true, workspaceFolders: true },
        textDocument: {
          synchronization: {}, publishDiagnostics: {}, hover: { contentFormat: ['markdown', 'plaintext'] },
          completion: { completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'] } },
          signatureHelp: { signatureInformation: { documentationFormat: ['markdown', 'plaintext'] } },
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
        },
      },
    }, 30000).then(() => { this.notify('initialized', {}); });
    this.ready.catch(() => this.stop());
  }
  end() { this.dead = true; for (const { no } of this.pending.values()) no(new Error('Language server stopped')); this.pending.clear(); this.owner.gone(this); }
  write(m) { if (this.dead) return; const b = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...m })); this.p.stdin.write(`Content-Length: ${b.length}\r\n\r\n`); this.p.stdin.write(b); }
  notify(method, params) { this.write({ method, params }); }
  request(method, params, ms = 8000) {
    return new Promise((ok, no) => {
      const id = ++this.seq, t = setTimeout(() => { this.pending.delete(id); this.notify('$/cancelRequest', { id }); no(new Error('Language server is busy')); }, ms);
      this.pending.set(id, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } });
      this.write({ id, method, params });
    });
  }
  read(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const h = this.buf.indexOf('\r\n\r\n'); if (h < 0) return;
      const len = +/Content-Length: (\d+)/i.exec(this.buf.toString('latin1', 0, h))?.[1];
      if (!len) { this.buf = this.buf.subarray(h + 4); continue; }
      if (this.buf.length < h + 4 + len) return;
      const raw = this.buf.toString('utf8', h + 4, h + 4 + len); this.buf = this.buf.subarray(h + 4 + len);
      try { this.message(JSON.parse(raw.replaceAll(this.root + '/', 'cf:/'))); } catch { }
    }
  }
  message(m) {
    if (m.method && m.id !== undefined) {
      const result = m.method === 'workspace/configuration' ? m.params.items.map(i => /python|pyright/.test(i.section || '') ? this.python(i.section) : null) : null;
      return this.write({ id: m.id, result });
    }
    if (m.method === 'textDocument/publishDiagnostics') {
      const { uri, diagnostics } = m.params;
      if (uri.startsWith('cf:/')) this.owner.diagnostics(decodeURIComponent(uri.slice(4)), diagnostics);
      return;
    }
    const w = this.pending.get(m.id); if (!w) return;
    this.pending.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result);
  }
  python(section) {
    const venv = path.join(this.owner.ctx.files.root, '.venv/bin/python');
    const python = { pythonPath: fs.existsSync(venv) ? venv : '/opt/homebrew/opt/python@3.12/libexec/bin/python', analysis: { typeCheckingMode: 'basic', autoSearchPaths: true, useLibraryCodeForTypes: true, diagnosticMode: 'openFilesOnly', diagnosticSeverityOverrides: { reportMissingModuleSource: 'none', reportUnusedVariable: 'warning', reportUnusedImport: 'warning' } } };
    return section === 'python' ? python : section === 'python.analysis' ? python.analysis : null;
  }
  uri(p) { return this.root + '/' + p.split('/').map(encodeURIComponent).join('/'); }
  open(p, text) { this.docs.set(p, 1); this.notify('textDocument/didOpen', { textDocument: { uri: this.uri(p), languageId: this.kind.id(p), version: 1, text } }); }
  change(p, text) { const v = this.docs.get(p) + 1; this.docs.set(p, v); this.notify('textDocument/didChange', { textDocument: { uri: this.uri(p), version: v }, contentChanges: [{ text }] }); }
  close(p) { this.docs.delete(p); this.notify('textDocument/didClose', { textDocument: { uri: this.uri(p) } }); }
  stop() { this.dead = true; this.p.kill('SIGKILL'); }
}

export class Lsp {
  constructor(ctx) { this.ctx = ctx; this.servers = new Map(); this.timers = new Map(); this.diags = new Map(); this.crashes = 0; }
  server(kind) {
    let s = this.servers.get(kind);
    if (!s && KINDS[kind].ok() && this.crashes < 5) { s = new Server(this, kind); this.servers.set(kind, s); }
    return s;
  }
  async opened(room) {
    const kind = lspKind(room.path), s = kind && this.server(kind); if (!s) return;
    try { await s.ready; } catch { return; }
    if (!room.gone && !s.docs.has(room.path)) s.open(room.path, room.value());
  }
  changed(room) {
    if (!lspKind(room.path) || this.timers.has(room.path)) return;
    this.timers.set(room.path, setTimeout(() => this.push(room), 180));
  }
  push(room) {
    clearTimeout(this.timers.get(room.path)); this.timers.delete(room.path);
    const s = this.servers.get(lspKind(room.path));
    if (s?.docs.has(room.path) && !room.gone) s.change(room.path, room.value());
  }
  closed(p) {
    clearTimeout(this.timers.get(p)); this.timers.delete(p);
    const kind = lspKind(p), s = this.servers.get(kind); if (!s) return;
    if (s.docs.has(p)) s.close(p);
    this.diagnostics(p, []);
    if (!s.docs.size) { this.servers.delete(kind); s.stop(); }
  }
  gone(s) {
    if (this.servers.get(s.name) !== s) return;
    this.servers.delete(s.name); this.crashes++;
    setTimeout(() => { for (const r of this.ctx.rooms.map.values()) if (lspKind(r.path) === s.name) this.opened(r); }, 1500).unref();
  }
  diagnostics(p, list) {
    const items = list.slice(0, 200).map(d => ({ range: d.range, severity: d.severity || 1, message: d.message, source: d.source === 'clang' ? 'clang' : d.source || '', tags: d.tags }));
    items.length ? this.diags.set(p, items) : this.diags.delete(p);
    this.ctx.cast('diag', { path: p, items });
  }
  async ask(p, method, params) {
    if (!ALLOWED.has(method)) throw new Error('Unsupported request');
    const s = this.servers.get(lspKind(p)), room = this.ctx.rooms.get(p);
    if (!s || !room) return null;
    await s.ready;
    if (this.timers.has(p)) this.push(room);
    const r = await s.request(method, { ...params, textDocument: { uri: s.uri(p) } });
    const items = Array.isArray(r) ? r : r?.items;
    if (method.endsWith('/completion') && items?.length > 300) return { isIncomplete: true, items: items.slice(0, 300) };
    return r;
  }
  stop() { for (const s of [...this.servers.values()]) { this.servers.delete(s.name); s.stop(); } }
}
