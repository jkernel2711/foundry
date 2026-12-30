// The team side of a project: tasks, calendar, channels and the log of what happened.
// Commits, edits and TODO comments all report here, which is how code and work stay linked.
import fs from 'node:fs';
import { bad, line, secret, writeJson, today } from './store.js';

export const STATES = ['todo', 'doing', 'review', 'done'];
const NAMES = { todo: 'To do', doing: 'In progress', review: 'Review', done: 'Done' };
const date = d => /^\d{4}-\d\d-\d\d$/.test(d || '') ? d : '';
const pick = (v, list, d) => list.includes(v) ? v : d;
const IDLE = 120_000; // a longer pause than this is not coding time

export class Board {
  constructor(file, cast = () => { }) {
    this.file = file; this.cast = cast;
    this.d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { next: 1, tasks: [], events: [], channels: ['general'], chat: [], log: [], focus: {}, seen: null };
    for (const m of this.d.chat) if (m.live) { delete m.live; m.text ||= 'I was interrupted. Ask me again.'; }
  }
  save() { clearTimeout(this.timer); this.timer = null; writeJson(this.file, this.d); }
  soon() { this.timer ||= setTimeout(() => { this.save(); this.cast('board', { tasks: this.d.tasks }); }, 1500); }
  flush() { if (this.timer) this.save(); }
  push(...keys) { this.save(); this.cast('board', Object.fromEntries(keys.map(k => [k, this.d[k]]))); }
  log(uid, kind, text, extra = {}) { this.d.log.push({ id: secret(5), uid, kind, text, at: Date.now(), ...extra }); this.d.log = this.d.log.slice(-1500); }
  task(id) { const t = this.d.tasks.find(t => t.id === id); if (!t) throw bad('That task no longer exists.'); return t; }

  saveTask(uid, x) {
    const old = x.id ? this.task(x.id) : null, t = old || { id: secret(6), n: this.d.next++, status: 'todo', created: Date.now(), doneAt: null, by: uid, commits: [], files: [], secs: 0 };
    const title = line(x.title ?? t.title, 160, 'The task'), wasBlocked = t.blocked;
    Object.assign(t, {
      title, desc: String(x.desc ?? t.desc ?? '').slice(0, 8000), who: String(x.who ?? t.who ?? '').slice(0, 20), due: date(x.due ?? t.due), blocked: String(x.blocked ?? t.blocked ?? '').trim().slice(0, 200),
      priority: pick(x.priority, ['low', 'medium', 'high'], t.priority || 'medium'),
      checks: (Array.isArray(x.checks) ? x.checks : t.checks || []).slice(0, 40).map(c => ({ text: String(c.text ?? c).trim().slice(0, 200), done: !!c.done })).filter(c => c.text),
    });
    if (x.src && !t.src) t.src = { path: String(x.src.path).slice(0, 600), text: String(x.src.text).slice(0, 300) };
    if (!old) { this.d.tasks.push(t); this.log(uid, 'task', `added ${t.title}`, { n: t.n }); }
    else if (t.blocked && !wasBlocked) this.log(uid, 'blocked', `is blocked on ${t.title}: ${t.blocked}`, { n: t.n });
    if (x.status && x.status !== t.status) this.setStatus(uid, t, x.status);
    this.push('tasks', 'log', 'focus'); return t;
  }
  setStatus(uid, t, status) {
    if (!STATES.includes(status) || t.status === status) return;
    t.status = status; t.doneAt = status === 'done' ? Date.now() : null;
    if (status === 'done') { t.blocked = ''; for (const k of Object.keys(this.d.focus)) if (this.d.focus[k] === t.id) delete this.d.focus[k]; }
    this.log(uid, status === 'done' ? 'done' : 'task', status === 'done' ? `finished ${t.title}` : `moved ${t.title} to ${NAMES[status]}`, { n: t.n });
  }
  move(uid, { id, status, before }) {
    const t = this.task(id); this.setStatus(uid, t, status);
    this.d.tasks = this.d.tasks.filter(x => x !== t); const i = before ? this.d.tasks.findIndex(x => x.id === before) : -1;
    i < 0 ? this.d.tasks.push(t) : this.d.tasks.splice(i, 0, t); this.push('tasks', 'log', 'focus');
  }
  removeTask(uid, id) { const t = this.task(id); this.d.tasks = this.d.tasks.filter(x => x !== t); for (const k of Object.keys(this.d.focus)) if (this.d.focus[k] === id) delete this.d.focus[k]; this.log(uid, 'task', `deleted ${t.title}`); this.push('tasks', 'log', 'focus'); }
  /** "I am working on this now": later edits and commits by this person count towards it. */
  setFocus(uid, id) {
    if (!id) delete this.d.focus[uid];
    else { const t = this.task(id); if (!t.who) t.who = uid; if (t.status !== 'doing') this.setStatus(uid, t, 'doing'); this.d.focus[uid] = id; }
    this.push('tasks', 'focus', 'log');
  }
  edited(uid, path) {
    const t = this.d.tasks.find(t => t.id === this.d.focus[uid]); if (!t) return;
    const now = Date.now(), last = (this.beats ||= {})[uid] || 0, gap = now - last; this.beats[uid] = now;
    if (gap < IDLE) t.secs = Math.round((t.secs + gap / 1000) * 10) / 10;
    if (!t.files.includes(path)) { t.files.push(path); t.files = t.files.slice(-60); }
    this.soon();
  }
  /** New commits link themselves: "#12" links to task 12, and "closes #12" also finishes it. */
  commits(list, uidOf) {
    if (!this.d.seen) { this.d.seen = list.map(c => c.id); return this.save(); }
    const seen = new Set(this.d.seen), fresh = list.filter(c => !seen.has(c.id)); if (!fresh.length) return;
    for (const c of fresh.reverse()) {
      const uid = uidOf(c.who), closing = new Set([...c.msg.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|done|finish(?:es)?)\s+#(\d+)/gi)].map(m => +m[1])), ns = new Set([...c.msg.matchAll(/#(\d+)\b/g)].map(m => +m[1]));
      const title = c.msg.split('\n')[0];
      this.log(uid, 'commit', title, { commit: c.id, n: [...ns].find(n => this.d.tasks.some(t => t.n === n)), who: c.who });
      for (const n of ns) { const t = this.d.tasks.find(t => t.n === n); if (!t) continue; t.commits.push({ id: c.id, msg: title, who: c.who, at: c.at }); for (const f of c.files) if (!t.files.includes(f)) t.files.push(f); t.files = t.files.slice(-60); if (closing.has(n)) this.setStatus(uid, t, 'done'); }
    }
    this.d.seen = [...fresh.map(c => c.id), ...this.d.seen].slice(0, 3000); this.push('tasks', 'log', 'focus');
  }

  saveEvent(uid, x) {
    const e = this.d.events.find(e => e.id === x.id) || { id: secret(6), by: uid }, isNew = !e.title; const wasDone = e.done;
    const when = date(x.date ?? e.date); if (!when) throw bad('Choose a date.');
    Object.assign(e, { title: line(x.title ?? e.title, 160, 'The title'), kind: pick(x.kind ?? e.kind, ['meeting', 'milestone'], 'meeting'), date: when, time: /^\d\d:\d\d$/.test(x.time ?? e.time ?? '') ? x.time ?? e.time : '', mins: Math.min(1440, Math.max(5, +(x.mins ?? e.mins) || 30)), note: String(x.note ?? e.note ?? '').slice(0, 4000), done: !!(x.done ?? e.done) });
    if (isNew) { this.d.events.push(e); this.log(uid, 'event', `put ${e.title} on the calendar`); } else if (e.done && !wasDone) this.log(uid, 'done', `reached ${e.title}`);
    this.push('events', 'log');
  }
  importEvents(uid, list) { let n = 0; for (const x of list.slice(0, 500)) { if (this.d.events.some(e => e.title === x.title && e.date === x.date && e.time === (x.time || ''))) continue; try { this.saveEvent(uid, { ...x, id: undefined }); n++; } catch { } } return n; }
  removeEvent(id) { this.d.events = this.d.events.filter(e => e.id !== id); this.push('events'); }

  addChannel(uid, name) { name = String(name).trim().toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 30); if (!name) throw bad('Give the channel a name.'); if (this.d.channels.includes(name)) throw bad(`#${name} already exists.`); this.d.channels.push(name); this.push('channels'); return name; }
  say(uid, ch, text) {
    text = String(text ?? '').trim(); if (!text) throw bad('The message is empty.'); if (text.length > 6000) throw bad('That message is too long. Put it in a doc instead.');
    if (!this.d.channels.includes(ch)) throw bad('That channel no longer exists.');
    this.d.chat.push({ id: secret(6), uid, ch, text, at: Date.now(), re: {} }); this.d.chat = this.d.chat.slice(-3000); this.push('chat');
  }
  /** The AI's reply grows while it writes. Only the finished text is saved. */
  begin(ch) { const m = { id: secret(6), uid: 'ai', ch, text: '', at: Date.now(), re: {}, live: true }; this.d.chat.push(m); this.push('chat'); let last = 0;
    return { grow: t => { m.text += t; if (Date.now() - last > 120) { last = Date.now(); this.cast('chat.part', { id: m.id, text: m.text }); } }, end: t => { if (t) m.text = (m.text.trim() ? m.text + '\n\n' : '') + t; m.text = m.text.trim().slice(0, 12000) || 'I have nothing to add.'; delete m.live; this.push('chat'); } }; }
  react(uid, id, e) { const m = this.d.chat.find(m => m.id === id); if (!m || !['👍', '🎉', '❤️', '👀'].includes(e)) return; const l = m.re[e] || []; m.re[e] = l.includes(uid) ? l.filter(x => x !== uid) : [...l, uid]; if (!m.re[e].length) delete m.re[e]; this.push('chat'); }
  unsay(uid, id) { this.d.chat = this.d.chat.filter(m => m.id !== id || (m.uid !== uid && !(m.uid === 'ai' && !m.live))); this.push('chat'); }

  view() { const { tasks, events, channels, chat, log, focus } = this.d; return { tasks, events, channels, chat: chat.slice(-800), log: log.slice(-600), focus }; }
  summary() { const t = this.d.tasks, d = today(); return { total: t.length, done: t.filter(x => x.status === 'done').length, doing: t.filter(x => x.status === 'doing').length, late: t.filter(x => x.status !== 'done' && x.due && x.due < d).length, blocked: t.filter(x => x.status !== 'done' && x.blocked).length, last: this.d.log.at(-1) || null }; }
}
