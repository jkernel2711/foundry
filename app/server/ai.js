// AI help from Ollama on this Mac. Nothing leaves the machine. In Build mode the model
// works on a staged copy: files change only after a person reviews and accepts them.
import os from 'node:os';
const BASE = process.env.OLLAMA_HOST_URL || 'http://127.0.0.1:11434';
const fail = msg => { throw Object.assign(new Error(msg), { user: true }); };
const cut = (s, n) => s.length > n ? s.slice(0, n) + '\n… (cut short)' : s;
const CTX = 24576;

export async function models() {
  try {
    const r = await fetch(BASE + '/api/tags', { signal: AbortSignal.timeout(3000) });
    // Best first: the largest model that leaves this Mac room to work, then anything bigger, smallest first.
    const room = os.totalmem() * 0.4, fits = m => m.size <= room;
    return (await r.json()).models.filter(m => !/embed/i.test(m.name)).sort((a, b) => fits(b) - fits(a) || (fits(a) ? b.size - a.size : a.size - b.size)).map(m => m.name);
  } catch { return []; }
}

let active = 0; const waiting = [];
async function slot(signal) { // the whole team shares one Mac, so take turns
  while (active >= 2) await new Promise((ok, no) => { waiting.push(ok); signal?.addEventListener('abort', () => no(signal.reason), { once: true }); });
  active++; let done = false;
  return () => { if (!done) { done = true; active--; waiting.splice(0).forEach(f => f()); } };
}

async function* chat(body, signal) {
  let r;
  try { r = await fetch(BASE + '/api/chat', { method: 'POST', body: JSON.stringify({ stream: true, think: false, keep_alive: '20m', ...body }), signal }); }
  catch (e) { if (signal?.aborted) throw e; fail('The AI is not running. Open Ollama on the host Mac, then try again.'); }
  if (!r.ok) fail('The AI could not answer: ' + ((await r.json().catch(() => ({}))).error || r.status));
  let buf = ''; const dec = new TextDecoder();
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) { const m = JSON.parse(l); if (m.error) fail(m.error); yield m; } }
  }
}

const fn = (name, description, properties) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties) } } });
const str = description => ({ type: 'string', description });
const TOOLS = [
  fn('read_file', 'Read one project file.', { path: str('File path') }),
  fn('search', 'Find text across the project.', { text: str('Text to find') }),
  fn('write_file', 'Create a file, or replace a whole file. Give the complete content.', { path: str('File path'), content: str('Complete file content') }),
  fn('edit_file', 'Replace one exact piece of text in an existing file. Read the file first.', { path: str('File path'), old_text: str('Exact existing text; must occur once'), new_text: str('Replacement text') }),
  fn('delete_file', 'Delete one file.', { path: str('File path') }),
];

function context(ctx, { path, selection, problems }) {
  const files = ctx.files.tree().filter(f => !f.d).map(f => f.p);
  let s = `Project: ${ctx.info.name}\nFiles:\n${files.slice(0, 200).join('\n') || '(none yet)'}`;
  if (path) try { s += `\n\nOpen file: ${path}\n\`\`\`\n${cut(ctx.rooms.content(path), 18000)}\n\`\`\``; } catch { }
  if (selection) s += `\n\nSelected code:\n\`\`\`\n${cut(String(selection), 6000)}\n\`\`\``;
  if (problems?.length) s += `\n\nErrors shown by the editor:\n${problems.slice(0, 15).map(p => `${p.path}:${p.line} ${p.message}`).join('\n')}`;
  return s;
}
const history = msgs => (Array.isArray(msgs) ? msgs : []).slice(-10).filter(m => ['user', 'assistant'].includes(m.role)).map(m => ({ role: m.role, content: cut(String(m.content), 6000) }));

export async function ask(ctx, p, emit, signal) {
  const release = await slot(signal);
  try {
    const messages = [{ role: 'system', content: `You are the coding assistant inside Foundry, a shared code editor. Answer clearly and briefly. Put code in fenced blocks with the language name. You can see the project below but cannot change it in this mode; if the user wants files changed, give the code and say Build mode can apply it.\n\n${context(ctx, p)}` }, ...history(p.messages)];
    for await (const m of chat({ model: p.model, messages, options: { num_ctx: CTX, temperature: 0.3 } }, signal)) if (m.message?.content) emit({ text: m.message.content });
  } finally { release(); }
}

export async function build(ctx, p, emit, signal) {
  const release = await slot(signal), staged = new Map();
  const now = f => staged.has(f) ? staged.get(f).after : ctx.rooms.content(f);
  const stage = (f, after) => {
    let before = staged.get(f)?.before;
    if (before === undefined) { try { before = ctx.rooms.content(f); } catch (e) { if (ctx.files.exists(f)) throw e; before = null; } }
    before === after ? staged.delete(f) : staged.set(f, { before, after });
    emit({ changes: [...staged].map(([path, c]) => ({ path, ...c })) });
  };
  const run = async (name, a) => {
    const f = a.path !== undefined ? ctx.clean(String(a.path).replace(/^\.?\//, '')) : null;
    switch (name) {
      case 'read_file': { const t = now(f); return t === null ? 'That file is deleted.' : cut(t, 16000); }
      case 'search': return cut((await ctx.search(String(a.text || ''))).slice(0, 40).map(h => `${h.path}:${h.line}: ${h.text}`).join('\n') || 'No matches.', 5000);
      case 'write_file': stage(f, String(a.content ?? '')); return 'Saved ' + f;
      case 'edit_file': {
        const t = now(f), old = String(a.old_text ?? ''); if (t === null) return 'That file is deleted.';
        const n = old ? t.split(old).length - 1 : 0;
        if (n !== 1) return `Not changed: old_text occurs ${n} times. Read the file again, or use write_file with the full content.`;
        stage(f, t.replace(old, () => String(a.new_text ?? ''))); return 'Edited ' + f;
      }
      case 'delete_file': now(f); stage(f, null); return 'Deleted ' + f;
      default: return 'Unknown tool.';
    }
  };
  try {
    const messages = [{ role: 'system', content: `You are the coding agent inside Foundry, a shared code editor. Do what the user asks by changing project files with the tools. Write complete, working code with no placeholders. Do not paste code in your reply: put it in files. Keep existing files and style unless asked. Web pages should link their own CSS and JS files with relative paths. Servers must listen on the PORT environment variable. When finished, say in one to three short sentences what you changed and how to try it. A person reviews your changes before they are applied.\n\n${context(ctx, p)}` }, ...history(p.messages)];
    let nudged = false;
    for (let step = 0; step < 20; step++) {
      let text = ''; const calls = [];
      for await (const m of chat({ model: p.model, messages, tools: TOOLS, options: { num_ctx: CTX, num_predict: 9000, temperature: 0.2 } }, signal)) {
        if (m.message?.content) { text += m.message.content; emit({ text: m.message.content }); }
        if (m.message?.tool_calls) calls.push(...m.message.tool_calls);
      }
      messages.push({ role: 'assistant', content: text, ...(calls.length ? { tool_calls: calls } : {}) });
      if (!calls.length) {
        if (staged.size || nudged || !/```/.test(text)) return;
        nudged = true; messages.push({ role: 'user', content: 'Put that code into project files with write_file.' }); continue;
      }
      for (const c of calls) {
        const { name, arguments: a = {} } = c.function; let out;
        emit({ step: { name, path: a.path || a.text || '' } });
        try { out = await run(name, a); } catch (e) { out = 'Error: ' + e.message; }
        messages.push({ role: 'tool', tool_name: name, content: out });
      }
    }
    emit({ text: '\n\nI stopped here because this took many steps. Review what is ready, then ask me to continue.' });
  } finally { release(); }
}

const unfence = s => { const m = /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(s) || /```[^\n]*\n([\s\S]*?)\n?```/.exec(s); return m ? m[1] : s; };
export async function rewrite(p, signal) {
  const release = await slot(signal);
  try {
    let out = '';
    const user = `File: ${p.path}\n\nCode before:\n${String(p.before).slice(-3000)}\n\nCode after:\n${String(p.after).slice(0, 3000)}\n\n${p.code ? `Rewrite exactly this code:\n\`\`\`\n${cut(String(p.code), 12000)}\n\`\`\`` : 'Write new code for the gap between them.'}\n\nInstruction: ${p.instruction}`;
    for await (const m of chat({ model: p.model, messages: [{ role: 'system', content: 'You edit code. Reply with only the replacement code in one fenced block: no explanation, and do not repeat the code before or after. Keep the original indentation.' }, { role: 'user', content: user }], options: { num_ctx: 16384, temperature: 0.1 } }, signal)) out += m.message?.content || '';
    return unfence(out);
  } finally { release(); }
}

/** Suggestion while typing. Plain continuation suits small general models better than
 *  fill-in-the-middle tokens do. Skipped when the machine is busy. */
export async function suggest(p, signal) {
  if (active >= 2) return '';
  const release = await slot(signal);
  try {
    const before = String(p.before).slice(-3500), after = String(p.after).slice(0, 1200), prompt = before.replace(/[ \t]+$/, ''), typed = before.slice(prompt.length);
    const r = await fetch(BASE + '/api/generate', { method: 'POST', signal, body: JSON.stringify({ model: p.model, raw: true, stream: false, keep_alive: '20m', prompt, options: { num_predict: 64, temperature: 0, num_ctx: 8192, stop: ['<|', '\n\n', '```'] } }) });
    if (!r.ok) return '';
    const out = await r.json(); let s = out.response || '';
    if (s.startsWith(typed)) s = s.slice(typed.length); else if (typed) s = s.replace(/^[ \t]+/, '');
    const lines = s.split('\n'), next = after.split('\n').find(l => l.trim())?.trim();
    if (out.done_reason === 'length' && lines.length > 1) lines.pop(); // half a line is noise
    const stop = next ? lines.findIndex((l, k) => k && l.trim() === next) : -1; // do not repeat what follows
    return (stop > 0 ? lines.slice(0, stop) : lines).join('\n').trimEnd();
  } catch { return ''; } finally { release(); }
}

/** Turns a goal into a short list of concrete tasks. A person picks which ones to keep. */
export async function plan(ctx, p, signal) {
  const release = await slot(signal);
  try {
    const format = { type: 'object', required: ['tasks'], properties: { tasks: { type: 'array', maxItems: 10, items: { type: 'object', required: ['title', 'desc', 'priority', 'checks'], properties: { title: { type: 'string' }, desc: { type: 'string' }, priority: { type: 'string', enum: ['low', 'medium', 'high'] }, checks: { type: 'array', maxItems: 5, items: { type: 'string' } } } } } } };
    let out = '';
    const have = (p.existing || []).slice(0, 60).join('\n');
    for await (const m of chat({ model: p.model, format, messages: [{ role: 'system', content: `You plan software work for a small team. Break the goal into 4 to 8 tasks in the order they should be done. Each title is a short action of 3 to 8 words. desc is one or two plain sentences saying what to build. checks are 2 to 4 short things that must be true when it is done. Do not repeat existing tasks. Reply as JSON.\n\n${context(ctx, {})}\n\nExisting tasks:\n${have || '(none)'}` }, { role: 'user', content: 'Goal: ' + cut(String(p.goal), 3000) }], options: { num_ctx: 12288, num_predict: 3000, temperature: 0.3 } }, signal)) out += m.message?.content || '';
    let list; try { list = JSON.parse(out).tasks; } catch { fail('The AI did not return a usable plan. Try describing the goal in one or two sentences.'); }
    return list.filter(t => t.title?.trim()).slice(0, 10).map(t => ({ title: String(t.title).slice(0, 160), desc: String(t.desc || '').slice(0, 2000), priority: t.priority, checks: (t.checks || []).slice(0, 5).map(String) }));
  } finally { release(); }
}

/** The AI as a member of the team chat. It can look things up and add tasks, but never edits files here. */
export async function talk(ctx, { messages, tasks, addTask }, emit, signal) {
  const list = await models(); if (!list.length) return fail('The AI is not running. Open Ollama on the host Mac, then ask me again.');
  const model = list.find(m => /coder/i.test(m)) || list[0], release = await slot(signal);
  const tools = [TOOLS[0], TOOLS[1], fn('add_task', 'Add one task to the board. Use only when someone asks for a task.', { title: str('Short action, 3 to 10 words'), details: str('One or two sentences') })];
  try {
    const all = [{ role: 'system', content: `You are Foundry AI, a helpful member of this project's team chat. Several people talk here; each message starts with the speaker's name. Answer the last message, briefly and in plain words. Do not start with anyone's name. Refer to tasks as #number. Only state facts you can see below or look up with the tools. You cannot change files from chat: suggest the AI panel's Build mode for that.\n\n${context(ctx, {})}\n\nTasks:\n${tasks || '(none)'}` }, ...messages];
    for (let step = 0; step < 6; step++) {
      let text = ''; const calls = [];
      for await (const m of chat({ model, messages: all, tools, options: { num_ctx: 16384, num_predict: 1500, temperature: 0.4 } }, signal)) { if (m.message?.content) { text += m.message.content; emit(m.message.content); } if (m.message?.tool_calls) calls.push(...m.message.tool_calls); }
      if (!calls.length) return; all.push({ role: 'assistant', content: text, tool_calls: calls }); if (text.trim()) emit('\n\n');
      for (const c of calls) {
        const { name, arguments: a = {} } = c.function; let out;
        try { out = name === 'read_file' ? cut(ctx.rooms.content(ctx.clean(String(a.path))), 12000) : name === 'search' ? cut((await ctx.search(String(a.text || ''))).slice(0, 30).map(h => `${h.path}:${h.line}: ${h.text}`).join('\n') || 'No matches.', 4000) : name === 'add_task' ? `Added as #${addTask(String(a.title || ''), String(a.details || ''))}` : 'Unknown tool.'; } catch (e) { out = 'Error: ' + e.message; }
        all.push({ role: 'tool', tool_name: name, content: out });
      }
    }
  } finally { release(); }
}
