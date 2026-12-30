// Monaco setup: themes, language services and the bridge to the project's language servers.
import * as monaco from 'monaco-editor';
import { theme, prefs, model } from './state.js';

self.MonacoEnvironment = {
  getWorker(_, label) {
    const w = { typescript: 'ts', javascript: 'ts', json: 'json', css: 'css', scss: 'css', less: 'css', html: 'html', handlebars: 'html', razor: 'html' }[label] || 'editor';
    return new Worker(`/assets/${w}.worker.js`);
  },
};
const define = (name, base, colors, rules) => monaco.editor.defineTheme(name, { base, inherit: true, colors, rules: Object.entries(rules).map(([token, foreground]) => ({ token, foreground })) });
define('fd-dark', 'vs-dark', {
  'editor.background': '#1b131f', 'editor.foreground': '#efe6ee', 'editorLineNumber.foreground': '#665669', 'editorLineNumber.activeForeground': '#cdbccb', 'editorCursor.foreground': '#d9e650', 'editor.selectionBackground': '#563f5c', 'editor.inactiveSelectionBackground': '#3f2f45',
  'editor.lineHighlightBackground': '#241a29', 'editor.lineHighlightBorder': '#00000000', 'editorIndentGuide.background1': '#33273a', 'editorIndentGuide.activeBackground1': '#67556c', 'editorWidget.background': '#2a1f30', 'editorWidget.border': '#46364d', 'editorSuggestWidget.selectedBackground': '#4a3851', 'editorHoverWidget.background': '#2a1f30',
  'input.background': '#1b131f', 'focusBorder': '#d9e650', 'minimap.background': '#1b131f', 'editorGhostText.foreground': '#8f7c92', 'editorBracketHighlight.foreground1': '#cdbccb', 'editorBracketHighlight.foreground2': '#ffb574', 'editorBracketHighlight.foreground3': '#7fcbff', 'diffEditor.insertedTextBackground': '#67dba42b', 'diffEditor.removedTextBackground': '#ff6f7d2b',
}, { comment: '8f7c92', keyword: 'f58fb5', string: 'd9e650', number: 'ffb574', type: '7fcbff', 'type.identifier': '7fcbff', tag: 'f58fb5', 'attribute.name': 'ffb574', 'attribute.value': 'd9e650', delimiter: 'b9a7b8', function: '8fe3bd', 'string.key.json': '7fcbff' });
define('fd-light', 'vs', {
  'editor.background': '#fdfbfd', 'editor.foreground': '#2b1a30', 'editorLineNumber.foreground': '#ab9bae', 'editorLineNumber.activeForeground': '#5b4760', 'editorCursor.foreground': '#8b1c5c', 'editor.selectionBackground': '#ead5e6', 'editor.lineHighlightBackground': '#f6f0f6', 'editor.lineHighlightBorder': '#00000000', 'focusBorder': '#8b1c5c', 'minimap.background': '#fdfbfd', 'editorGhostText.foreground': '#927f96',
}, { comment: '7d6a81', keyword: 'a3195b', string: '4f6200', number: 'a34a00', type: '0a5f96', 'type.identifier': '0a5f96', tag: 'a3195b', 'attribute.name': 'a34a00', 'attribute.value': '4f6200', delimiter: '5b4760', 'string.key.json': '0a5f96' });
theme.subscribe(t => monaco.editor.setTheme('fd-' + t));

const ts = monaco.typescript;
for (const d of [ts.typescriptDefaults, ts.javascriptDefaults]) {
  d.setCompilerOptions({ target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.NodeJs, jsx: ts.JsxEmit.ReactJSX, allowJs: true, allowNonTsExtensions: true, allowImportingTsExtensions: true, noEmit: true, esModuleInterop: true, resolveJsonModule: true, strict: d === ts.typescriptDefaults });
  // Packages live on the host, so "cannot find module" would be noise here.
  d.setDiagnosticsOptions({ diagnosticCodesToIgnore: [2307, 2792, 7016, 7026, 2875, 2580, 2591, 1259] });
  d.setEagerModelSync(true);
}
export function setSources(list) { const libs = list.filter(([p]) => !p.endsWith('.json')).map(([p, content]) => ({ content, filePath: uriOf(p).toString() })); ts.typescriptDefaults.setExtraLibs(libs); ts.javascriptDefaults.setExtraLibs(libs); }

export const uriOf = path => monaco.Uri.file('/' + path);
export const pathOf = uri => uri.path.slice(1);
export { monaco };

export function createEditor(el) {
  const ed = monaco.editor.create(el, {
    model: null, automaticLayout: true, fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace", fontLigatures: true, lineHeight: 1.65, padding: { top: 12, bottom: 12 },
    smoothScrolling: true, cursorSmoothCaretAnimation: 'on', cursorBlinking: 'smooth', roundedSelection: true, renderLineHighlight: 'all', stickyScroll: { enabled: true }, bracketPairColorization: { enabled: true }, guides: { bracketPairs: 'active' },
    scrollBeyondLastLine: false, fixedOverflowWidgets: true, linkedEditing: true, inlineSuggest: { enabled: true }, quickSuggestions: { other: true, comments: false, strings: false }, tabSize: 2, 'semanticHighlighting.enabled': true, overviewRulerBorder: false, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
  });
  prefs.subscribe(p => ed.updateOptions({ fontSize: p.font, wordWrap: p.wrap ? 'on' : 'off', minimap: { enabled: p.minimap, renderCharacters: false } }));
  document.fonts?.ready.then(() => monaco.editor.remeasureFonts());
  return ed;
}

/* ---------- language servers ---------- */
const LANGS = ['python', 'cpp', 'c'];
const pos = p => ({ line: p.lineNumber - 1, character: p.column - 1 });
const range = r => new monaco.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
const md = d => !d ? undefined : { value: typeof d === 'string' ? d : d.kind === 'plaintext' ? '```text\n' + d.value + '\n```' : d.language ? '```' + d.language + '\n' + d.value + '\n```' : d.value };
const K = monaco.languages.CompletionItemKind;
const KIND = [K.Text, K.Text, K.Method, K.Function, K.Constructor, K.Field, K.Variable, K.Class, K.Interface, K.Module, K.Property, K.Unit, K.Value, K.Enum, K.Keyword, K.Snippet, K.Color, K.File, K.Reference, K.Folder, K.EnumMember, K.Constant, K.Struct, K.Event, K.Operator, K.TypeParameter];
const local = uri => uri?.startsWith('cf:/') ? decodeURIComponent(uri.slice(4)) : null;

export function connectLanguages(live, openFile) {
  const ask = async (m, method, params) => { try { return await live.call('lsp', { path: pathOf(m.uri), method: 'textDocument/' + method, params }); } catch { return null; } };
  const L = monaco.languages, offs = [];
  const places = r => (Array.isArray(r) ? r : r ? [r] : []).map(x => ({ path: local(x.uri || x.targetUri), range: range(x.range || x.targetSelectionRange) })).filter(x => x.path).map(x => ({ uri: uriOf(x.path), range: x.range }));
  for (const lang of LANGS) offs.push(
    L.registerCompletionItemProvider(lang, {
      triggerCharacters: ['.', ':', '>', '<', '"', '/', '#'],
      async provideCompletionItems(m, p) {
        const r = await ask(m, 'completion', { position: pos(p) }); if (!r) return null;
        const w = m.getWordUntilPosition(p), def = new monaco.Range(p.lineNumber, w.startColumn, p.lineNumber, w.endColumn);
        return { incomplete: !!r.isIncomplete, suggestions: (r.items || r).map(i => ({ label: i.label.trim(), kind: KIND[i.kind] ?? K.Text, detail: i.detail, documentation: md(i.documentation), sortText: i.sortText, filterText: i.filterText, insertText: i.textEdit?.newText ?? i.insertText ?? i.label.trim(), insertTextRules: i.insertTextFormat === 2 ? 4 : 0, range: i.textEdit?.range ? range(i.textEdit.range) : def, additionalTextEdits: i.additionalTextEdits?.map(e => ({ range: range(e.range), text: e.newText })) })) };
      },
    }),
    L.registerHoverProvider(lang, { async provideHover(m, p) { const r = await ask(m, 'hover', { position: pos(p) }); return r?.contents ? { contents: [r.contents].flat().map(md), range: r.range && range(r.range) } : null; } }),
    L.registerDefinitionProvider(lang, { provideDefinition: async (m, p) => places(await ask(m, 'definition', { position: pos(p) })) }),
    L.registerReferenceProvider(lang, { async provideReferences(m, p) { const r = places(await ask(m, 'references', { position: pos(p), context: { includeDeclaration: true } })); await Promise.all([...new Set(r.map(x => pathOf(x.uri)))].slice(0, 20).map(f => openFile(f, { quiet: true }))); return r; } }),
    L.registerSignatureHelpProvider(lang, { signatureHelpTriggerCharacters: ['(', ','], async provideSignatureHelp(m, p) { const r = await ask(m, 'signatureHelp', { position: pos(p) }); return r?.signatures?.length ? { value: { activeSignature: r.activeSignature || 0, activeParameter: r.activeParameter || 0, signatures: r.signatures.map(s => ({ label: s.label, documentation: md(s.documentation), parameters: (s.parameters || []).map(x => ({ label: x.label, documentation: md(x.documentation) })) })) }, dispose() { } } : null; } }),
    L.registerRenameProvider(lang, {
      async provideRenameEdits(m, p, newName) {
        const r = await ask(m, 'rename', { position: pos(p), newName }); if (!r) return { edits: [], rejectReason: 'This cannot be renamed.' };
        const list = Object.entries(r.changes || {}).concat((r.documentChanges || []).filter(d => d.edits).map(d => [d.textDocument.uri, d.edits])).map(([u, e]) => [local(u), e]).filter(([f]) => f);
        await Promise.all(list.map(([f]) => openFile(f, { quiet: true })));
        return { edits: list.flatMap(([f, es]) => es.map(e => ({ resource: uriOf(f), versionId: undefined, textEdit: { range: range(e.range), text: e.newText } }))) };
      },
    }),
    L.registerDocumentSymbolProvider(lang, { async provideDocumentSymbols(m) { const conv = s => ({ name: s.name, detail: s.detail || '', kind: s.kind - 1, tags: [], range: range(s.range || s.location.range), selectionRange: range(s.selectionRange || s.location.range), children: (s.children || []).map(conv) }); return (await ask(m, 'documentSymbol', {}) || []).map(conv); } }),
  );
  for (const lang of ['cpp', 'c']) offs.push(L.registerDocumentFormattingEditProvider(lang, { provideDocumentFormattingEdits: async (m, o) => (await ask(m, 'formatting', { options: { tabSize: o.tabSize, insertSpaces: o.insertSpaces } }) || []).map(e => ({ range: range(e.range), text: e.newText })) }));
  offs.push(monaco.editor.registerEditorOpener({ openCodeEditor(_, uri, at) { if (uri.scheme !== 'file') return false; const line = at?.startLineNumber ?? at?.lineNumber ?? 1; openFile(pathOf(uri), { line, col: at?.startColumn ?? at?.column ?? 1 }); return true; } }));
  offs.push(L.registerInlineCompletionsProvider({ scheme: 'file' }, {
    async provideInlineCompletions(m, p, ctx, token) {
      if (!prefs.value.suggest || !model.value || !live.up) return { items: [] };
      await new Promise(r => setTimeout(r, ctx.triggerKind === 1 ? 0 : 320)); if (token.isCancellationRequested) return { items: [] };
      const text = m.getValue(), o = m.getOffsetAt(p), rest = m.getLineContent(p.lineNumber).slice(p.column - 1);
      if (/\w/.test(rest[0] || '') || !text.slice(0, o).trim()) return { items: [] };
      const s = await live.call('ai.suggest', { model: model.value, before: text.slice(0, o), after: text.slice(o) }).catch(() => '');
      return { items: s && s.trim() && !token.isCancellationRequested ? [{ insertText: s, range: new monaco.Range(p.lineNumber, p.column, p.lineNumber, p.column) }] : [] };
    },
    disposeInlineCompletions() { }, freeInlineCompletions() { },
  }));
  return () => offs.forEach(o => o.dispose());
}
export const toMarkers = items => items.map(d => ({ ...(({ startLineNumber, startColumn, endLineNumber, endColumn }) => ({ startLineNumber, startColumn, endLineNumber, endColumn }))(range(d.range)), message: d.message, source: d.source, severity: [8, 8, 4, 2, 1][d.severity] || 8, tags: d.tags }));
