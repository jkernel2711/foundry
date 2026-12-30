// Bundles the web app into dist/. Runs automatically on start when sources change.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url)), out = path.join(root, 'dist', 'assets');
const monaco = path.join(root, 'node_modules/monaco-editor/esm/vs');
// node-pty ships this helper without its execute permission
for (const a of ['arm64', 'x64']) { const f = path.join(root, `node_modules/node-pty/prebuilds/darwin-${a}/spawn-helper`); if (fs.existsSync(f)) fs.chmodSync(f, 0o755); }
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });

const common = { bundle: true, minify: true, format: 'esm', target: 'es2022', logLevel: 'warning', absWorkingDir: root };
const alias = { name: 'monaco', setup(b) { b.onResolve({ filter: /^monaco-editor(\/esm\/vs\/editor\/editor\.api\.js)?$/ }, () => ({ path: path.join(monaco, 'index.js') })); } };
const [, web] = await Promise.all([
  build({ ...common, format: 'iife', outdir: out, entryPoints: { 'editor.worker': `${monaco}/editor/editor.worker.js`, 'ts.worker': `${monaco}/language/typescript/ts.worker.js`, 'json.worker': `${monaco}/language/json/json.worker.js`, 'css.worker': `${monaco}/language/css/css.worker.js`, 'html.worker': `${monaco}/language/html/html.worker.js` } }),
  build({ ...common, metafile: true, outdir: out, entryPoints: { app: 'web/src/main.jsx' }, splitting: true, chunkNames: '[name]-[hash]', assetNames: '[name]-[hash]', loader: { '.ttf': 'file', '.woff2': 'file' }, jsx: 'automatic', jsxImportSource: 'preact', plugins: [alias] }),
]);
// The editor's own styles load first, so that style.css can override them.
const editorCss = Object.keys(web.metafile.outputs).find(f => /\/workspace-\w+\.css$/.test(f));
const v = Date.now().toString(36);
fs.writeFileSync(path.join(root, 'dist/index.html'), fs.readFileSync(path.join(root, 'web/index.html'), 'utf8').replaceAll('{v}', v).replace('{editor.css}', '/assets/' + path.basename(editorCss)));
fs.writeFileSync(path.join(root, 'dist/.built'), v);
console.log('Built.');
