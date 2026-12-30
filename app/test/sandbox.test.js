// Proves what project code can and cannot do. Every "blocked" probe is read-only
// or aimed at this test's own temporary folder, so a failure does no harm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { confine } from '../server/sandbox.js';

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-sbx-')));
const root = path.join(base, 'project'), home = path.join(base, 'home'), secret = path.join(base, 'secret.txt');
fs.mkdirSync(root); fs.mkdirSync(home); fs.writeFileSync(secret, 'TOPSECRET');
test.after(() => fs.rmSync(base, { recursive: true, force: true }));

function sh(script, extra = {}) {
  const c = confine('/bin/zsh', ['-c', script], { root, home, port: 8101, ports: [8101], ...extra });
  const r = spawnSync(c.cmd, c.args, { cwd: c.cwd, env: c.env, encoding: 'utf8', timeout: 90000 });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim(), all: r.stdout + r.stderr };
}
const works = (name, script, expect) => test('works: ' + name, () => { const r = sh(script); assert.match(r.out, expect, r.all); });

works('python', 'python3 -c "import ssl,subprocess;print(40+2)"', /^42$/);
works('node', 'node -e "console.log(40+2)"', /^42$/);
works('C++ compile and run', `printf '#include <iostream>\\nint main(){std::cout<<42;}' > a.cpp && g++ -std=c++20 a.cpp -o a && ./a`, /^42$/);
works('git', 'git init -q . && git status --short', /a\.cpp/);
test('works: https, when the project may use the internet', () => assert.match(sh('curl -sI -m 15 https://registry.npmjs.org | head -1', { internet: true }).out, /200/));
test('blocked: the internet, by default', () => { assert.doesNotMatch(sh('curl -sI -m 5 https://registry.npmjs.org | head -1').out, /200/); assert.match(sh(`python3 -c "import socket
try: socket.create_connection(('1.1.1.1',443),3); print('CONNECTED')
except OSError: print('refused')"`).out, /refused/); });
works('stopping own processes', 'sleep 30 & kill $! && echo stopped', /stopped/);
works('a dev server on the project port', 'python3 -m http.server 8101 >/dev/null 2>&1 & sleep 1.5; curl -sI -m 3 http://127.0.0.1:8101 | head -1; kill %1', /200/);

test('works: g++ without xcrun noise', () => assert.equal(sh('g++ -std=c++20 a.cpp -o a2 && ./a2').all, '42'));
test('blocked: reading files outside the project', () => {
  assert.doesNotMatch(sh(`cat ${secret}`).all, /TOPSECRET/);
  assert.equal(sh(`ls ${os.homedir()} | wc -l`).out, '0');
  assert.equal(sh(`ls ${os.homedir()}/Desktop | wc -l`).out, '0');
});
test('blocked: symlink out of the project', () => assert.doesNotMatch(sh(`ln -sf ${secret} link; cat link`).all, /TOPSECRET/));
test('blocked: writing outside the project', () => { sh(`echo x > ${base}/escaped`); assert.ok(!fs.existsSync(path.join(base, 'escaped'))); });
test('blocked: opening apps outside the sandbox', () => assert.notEqual(sh('open -g .').code, 0));
test('blocked: AppleScript control', () => assert.notEqual(sh(`osascript -e 'tell application "Finder" to get name of home'`).code, 0));
test('file watching: works inside the project, reveals nothing outside', () => {
  fs.writeFileSync(path.join(root, 'w.c'), `#include <CoreServices/CoreServices.h>
void cb(ConstFSEventStreamRef s,void*i,size_t n,void*p,const FSEventStreamEventFlags*f,const FSEventStreamEventId*d){for(size_t k=0;k<n;k++)printf("EVENT %s\\n",((char**)p)[k]);fflush(stdout);}
int main(int c,char**v){CFStringRef s=CFStringCreateWithCString(0,v[1],kCFStringEncodingUTF8);CFArrayRef a=CFArrayCreate(0,(void*)&s,1,0);FSEventStreamRef e=FSEventStreamCreate(0,cb,0,a,kFSEventStreamEventIdSinceNow,0.1,kFSEventStreamCreateFlagFileEvents);FSEventStreamSetDispatchQueue(e,dispatch_queue_create("q",0));FSEventStreamStart(e);sleep(2);}`);
  assert.equal(sh('clang w.c -framework CoreServices -o w').code, 0);
  const seen = (dir, file) => { const t = spawn('/bin/sh', ['-c', `sleep 1; echo x > '${file}'`]); const r = sh(`./w '${dir}'`); t.kill(); return r.out; };
  assert.match(seen(root, path.join(root, 'inside.txt')), /inside\.txt/);
  assert.doesNotMatch(seen(base, path.join(base, 'private-name.txt')), /private-name/);
});
test('blocked: clipboard', () => assert.equal(sh('pbpaste | wc -c').out, '0'));
test('blocked: signalling other processes', () => assert.notEqual(sh(`kill -0 ${process.pid}`).code, 0));
for (const internet of [false, true]) test(`blocked: other localhost services, internet ${internet ? 'on' : 'off'}`, async () => {
  // spawnSync blocks this process, so probe with a raw connect: the kernel accepts it if allowed.
  const srv = http.createServer((_, r) => r.end('hi')); await new Promise(r => srv.listen(0, r));
  const port = srv.address().port, lan = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address;
  for (const h of ['127.0.0.1', 'localhost', '::1', '0.0.0.0', lan].filter(Boolean))
    assert.match(sh(`python3 -c "import socket
try: socket.create_connection(('${h}',${port}),2); print('CONNECTED')
except OSError: print('refused')"`, { internet }).out, /refused/, h);
  srv.close();
});
