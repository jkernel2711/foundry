// Every process that touches project code (terminals, runs, git, language servers)
// goes through this macOS sandbox. Teammates can edit the code that you run, so
// your own runs are confined exactly like theirs.
import { realpathSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const q = s => JSON.stringify(s);
const CLT = '/Library/Developer/CommandLineTools';
// g++ and gcc from Apple are wrappers that call xcrun, so these names point straight at clang.
const SHIMS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../shims');
const TOOL_PATH = [
  ...(existsSync(SHIMS + '/g++') ? [SHIMS] : []),
  '/opt/homebrew/opt/python@3.12/libexec/bin', '/opt/homebrew/opt/openjdk/bin', '/opt/homebrew/opt/rustup/bin',
  '/opt/homebrew/bin', '/usr/local/bin',
  // Apple's tools directly: the /usr/bin versions go through xcrun, which wants a cache outside the sandbox.
  ...(existsSync(CLT + '/usr/bin/clang') ? [CLT + '/usr/bin'] : []),
  '/usr/bin', '/bin', '/usr/sbin', '/sbin',
];
export const sandboxAvailable = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec');

function ancestors(p) {
  const out = ['/'];
  let cur = '';
  for (const part of p.split('/').filter(Boolean)) out.push(cur += '/' + part);
  return out;
}

/** `ports` are the project's own. Everything else on localhost (Foundry itself,
 *  Ollama, your other apps, other projects) is off limits to project code. The internet
 *  is off too, unless the project's own setting turns it on. */
export function profile({ root, home, port, ports = [port], readOnly = [], network = true, internet = false }) {
  const dirs = [root, home, SHIMS, ...readOnly];
  const metas = [...new Set(dirs.flatMap(ancestors))];
  const list = (kind, items) => items.map(i => `(${kind} ${q(i)})`).join(' ');
  return `(version 1)
(deny default)
(allow process-fork)
(allow process-exec)
(allow process-info* (target same-sandbox))
(allow signal (target same-sandbox))
(allow sysctl-read)
(allow pseudo-tty)
(allow ipc-posix-sem)
(allow system-fsctl)
(allow file-ioctl (literal "/dev/tty") (literal "/dev/ptmx") (regex #"^/dev/ttys[0-9]+$"))
(allow file-read* file-test-existence
  ${list('subpath', ['/System', '/usr', '/bin', '/sbin', '/opt/homebrew', '/Library/Developer', '/Library/Java', '/Library/Apple',
    '/private/etc', '/private/var/db/timezone', '/private/var/db/dyld', '/private/var/select', '/private/var/db/xcode_select_link', '/dev/fd', ...dirs])}
  ${list('literal', ['/', '/private/var/run/resolv.conf', '/dev/random', '/dev/urandom'])})
(allow file-read-metadata
  ${list('literal', ['/etc', '/var', '/tmp', '/private', '/private/var', '/private/tmp', '/Library', '/dev', '/opt', ...metas])})
(allow file-write* ${list('subpath', [root, home])})
(allow file-read* file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/ptmx") (regex #"^/dev/ttys[0-9]+$") (literal "/dev/dtracehelper"))
(allow mach-lookup
  ${list('global-name', ['com.apple.FSEvents', 'com.apple.system.opendirectoryd.libinfo', 'com.apple.system.opendirectoryd.membership', 'com.apple.system.logger',
    'com.apple.system.notification_center', 'com.apple.logd', 'com.apple.trustd', 'com.apple.trustd.agent',
    'com.apple.SystemConfiguration.configd', 'com.apple.SystemConfiguration.DNSConfiguration', 'com.apple.dnssd.service'])})
${network ? `(allow system-socket)
(allow network-bind (local ip "*:*"))
(allow network-inbound (local ip "*:*"))
${internet ? `(allow network-outbound (literal "/private/var/run/mDNSResponder") (remote ip "*:*"))
(deny network-outbound (remote ip "localhost:*"))` : ''}
(allow network-outbound ${ports.filter(Boolean).map(p => `(remote ip "localhost:${p}")`).join(' ')})` : ''}
`;
}

export function sandboxEnv({ root, home, port, extra = {} }) {
  return {
    HOME: home, ZDOTDIR: home, TMPDIR: path.join(home, 'tmp') + '/', PATH: TOOL_PATH.join(':'), SHELL: '/bin/zsh',
    LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', TERM: 'xterm-256color', COLORTERM: 'truecolor',
    GIT_TERMINAL_PROMPT: '0', PROMPT_EOL_MARK: '', npm_config_update_notifier: 'false', npm_config_fund: 'false',
    BROWSERSLIST_ROOT_PATH: root, PYTHONDONTWRITEBYTECODE: '1', PYTHONUNBUFFERED: '1',
    ...(existsSync(CLT + '/SDKs/MacOSX.sdk') ? { SDKROOT: CLT + '/SDKs/MacOSX.sdk' } : {}),
    ...(port ? { PORT: String(port) } : {}), ...extra,
  };
}

/** Wraps a command so it can be handed to spawn() or pty.spawn(). */
export function confine(cmd, args, opts) {
  if (!sandboxAvailable) throw new Error('Foundry runs project code only on macOS, where it can be sandboxed.');
  mkdirSync(path.join(opts.home, 'tmp'), { recursive: true });
  const o = { ...opts, root: realpathSync(opts.root), home: realpathSync(opts.home) };
  return { cmd: '/usr/bin/sandbox-exec', args: ['-p', profile(o), cmd, ...args], env: sandboxEnv(o), cwd: o.root };
}
