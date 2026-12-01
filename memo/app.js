// Memo: one button that records, pauses and resumes; a trashcan and a disk while paused. A sent
// memo is the audio as recorded, queued for the repo under memo/audio/. The laptop pipeline
// (pipeline/run.py) transcribes it and proposes calendar entries under inbox/, which the inbox
// here takes into the calendar or throws away.
import { getConfig, allFiles } from '../shared/store.js';
import { writeBinary, write, remove } from '../shared/github.js';
import { parse } from '../shared/md.js';
import { render } from '../shared/markdown.js';
import { createSync, renderLogs } from '../shared/sync.js';
import { loadPrefs, applyTheme, setPref, formatDate, THEMES, DATE_FORMATS } from '../shared/prefs.js';
import {
  $, el, icon, iconBtn, addIcons, openPop, openCentred, closePops, registerPops, row, choose, toggle
} from '../shared/ui.js';
import { dockable } from '../shared/drag.js';

addIcons({
  rec:   { d: 'M8 4.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z' },     // a dot, filled
  pause: { d: 'M5.8 4v8M10.2 4v8', stroke: 2 },
  // A tray: the proposals waiting to be taken or thrown away.
  inbox: { d: 'M2.5 9.2 4.4 3.5h7.2l1.9 5.7v3.8h-11zM2.5 9.2h3.3l.8 1.6h2.8l.8-1.6h3.3', stroke: 1.3 }
});

// Opus where the browser has it (Chrome, Safari 18.4+), AAC in MP4 on older iOS.
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4'];
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

let prefs = {};
// state: 'idle' | 'recording' | 'paused'. `acc` is the time recorded before the current stretch,
// `since` when that stretch began; `started` names the file.
const R = { state: 'idle', rec: null, stream: null, chunks: [], started: null, acc: 0, since: 0,
  lock: null, tick: null };

const elapsed = () => R.acc + (R.state === 'recording' ? Date.now() - R.since : 0);

function clock(ms) {
  const s = Math.floor(ms / 1000), p = n => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:${p(Math.floor(s / 60) % 60)}` : p(Math.floor(s / 60))}:${p(s % 60)}`;
}

function rand4() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return [...b].map(n => ALPHABET[n % ALPHABET.length]).join('');
}

// Keyed on when recording first started, in UTC, as the calendar and notes name their files.
function pathFor(d, mime) {
  const [day, time] = d.toISOString().split('T');
  const ext = mime.startsWith('audio/mp4') ? 'm4a' : 'webm';
  return `memo/audio/${day.slice(0, 4)}/${day.slice(5, 7)}/${day}-${time.slice(0, 5).replace(':', '')}`
    + `-${rand4()}.${ext}`;
}

// ---- the screen ----------------------------------------------------------------------------

function draw() {
  const b = $('#rec-btn');
  const on = R.state === 'recording';
  b.classList.toggle('on', on);
  b.setAttribute('aria-label', on ? 'Pause' : R.state === 'paused' ? 'Resume' : 'Record');
  b.replaceChildren(icon(on ? 'pause' : 'rec'));
  const paused = R.state === 'paused';
  $('#discard-slot').replaceChildren(...paused ? [side('trash', 'Discard', 'bad', askDiscard)] : []);
  $('#send-slot').replaceChildren(...paused ? [side('disk', 'Send', 'save', send)] : []);
  $('#rec-time').textContent = clock(elapsed());
  $('#inbox-btn').disabled = R.state !== 'idle';
}

function act(name, label, cls, fn) {
  const b = iconBtn(name, label, cls);
  b.addEventListener('click', fn);
  return b;
}
const side = (name, label, cls, fn) => act(name, label, `side ${cls}`, fn);

const note = text => { $('#rec-note').textContent = text; $('#rec-note').hidden = !text; };

// ---- the recorder --------------------------------------------------------------------------

async function wake(on) {
  if (on) R.lock = await navigator.wakeLock?.request('screen').catch(() => null);
  else { await R.lock?.release().catch(() => {}); R.lock = null; }
}

async function start() {
  note('');
  try {
    R.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    note(err.name === 'NotAllowedError'
      ? 'Microphone access was refused — allow it for this site to record.'
      : `Cannot record: ${err.message}`);
    return;
  }
  const mimeType = TYPES.find(t => MediaRecorder.isTypeSupported(t));
  R.rec = new MediaRecorder(R.stream, { ...mimeType ? { mimeType } : {}, audioBitsPerSecond: 24000 });
  R.chunks = [];
  R.rec.ondataavailable = e => { if (e.data.size) R.chunks.push(e.data); };
  // A chunk a second: if iOS suspends the page mid-memo, what was recorded is already in hand.
  R.rec.start(1000);
  R.started = new Date();
  R.acc = 0;
  R.since = Date.now();
  R.state = 'recording';
  R.tick = setInterval(() => { $('#rec-time').textContent = clock(elapsed()); }, 250);
  wake(true);
  draw();
}

function pause() {
  if (R.state !== 'recording') return;
  R.rec.pause();
  R.acc += Date.now() - R.since;
  R.state = 'paused';
  wake(false);
  draw();
}

function resume() {
  R.rec.resume();
  R.since = Date.now();
  R.state = 'recording';
  wake(true);
  draw();
}

// Stops the recorder and the microphone, so the OS indicator goes off; the audio, if kept.
async function stop() {
  const rec = R.rec;
  await new Promise(res => { rec.onstop = res; rec.stop(); });
  for (const t of R.stream.getTracks()) t.stop();
  clearInterval(R.tick);
  wake(false);
  const blob = new Blob(R.chunks, { type: rec.mimeType });
  const kept = { blob, started: R.started, length: R.acc };
  Object.assign(R, { state: 'idle', rec: null, stream: null, chunks: [], started: null, acc: 0 });
  draw();
  return kept;
}

async function send() {
  const { blob, started, length } = await stop();
  await writeBinary(pathFor(started, blob.type), blob);
  sync.push(`memo: recording ${clock(length)}`);
}

$('#rec-btn').addEventListener('click', () =>
  R.state === 'idle' ? start() : R.state === 'recording' ? pause() : resume());

// On iOS the microphone stops with a hidden page, so it pauses: paused, not lost. Elsewhere
// (Android Chrome) a live capture keeps running with the screen locked, so it keeps recording.
// iPadOS reports itself as a Mac; the touch points give it away.
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
document.addEventListener('visibilitychange', () => { if (document.hidden && IOS) pause(); });

// ---- discarding ----------------------------------------------------------------------------
// The trashcan, ⌂ while a memo is in hand, and a proposal's trashcan ask once unless Mine's
// switch says not to. `onDiscard` is what a discard does.

let onDiscard = null;

function ask(question, fn) {
  onDiscard = fn;
  if (!prefs.confirmDiscard) return discard();
  $('#ask-q').textContent = question;
  $('#ask-never').checked = false;
  $('#ask').hidden = false;
}

// `after` is what follows throwing the recording away: nothing for the trashcan, leaving for ⌂.
function askDiscard(after = null) {
  ask('Discard the recording?', async () => {
    await stop();
    if (typeof after === 'function') after();
  });
}

function discard() {
  $('#ask').hidden = true;
  return onDiscard();
}

$('#ask-keep').addEventListener('click', () => { $('#ask').hidden = true; });
$('#ask').addEventListener('click', e => { if (e.target === $('#ask')) $('#ask').hidden = true; });
$('#ask-discard').addEventListener('click', async () => {
  if ($('#ask-never').checked) {
    prefs.confirmDiscard = false;
    await setPref('confirmDiscard', false);
  }
  discard();
});

$('#home').addEventListener('click', e => {
  if (R.state === 'idle') return;
  e.preventDefault();
  pause();
  askDiscard(() => { location.href = $('#home').href; });
});

// ---- the inbox -----------------------------------------------------------------------------
// Every file under inbox/ is a proposal at the path it will have once taken, with inbox/ in
// front. Taking is a move to the path without the prefix; nothing here knows what a proposal is.

const INBOX = 'inbox/';
let props = [];

const pad = n => String(n).padStart(2, '0');

// A bare date is a calendar day; a timestamp is an instant, shown in local time.
function when(start) {
  if (!start) return '';
  const s = String(start);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return formatDate(s, prefs.dateFormat);
  const d = new Date(s);
  if (isNaN(d)) return s;
  const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${formatDate(key, prefs.dateFormat)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// A file whose frontmatter does not parse is still listed, by its name, so it can be fixed or
// thrown away.
function read(f) {
  let data = {}, body = f.text;
  try { ({ data, body } = parse(f.text)); } catch { /* listed by its name */ }
  return { path: f.path, text: f.text, data, body };
}

const nameOf = p => p.data.title ? String(p.data.title) : p.path.split('/').pop();

async function loadInbox() {
  props = (await allFiles(INBOX)).map(read).sort((a, b) =>
    String(a.data.start ?? '\uffff').localeCompare(String(b.data.start ?? '\uffff'))
      || a.path.localeCompare(b.path));
  const btn = $('#inbox-btn');
  btn.querySelector('.fcount')?.remove();
  btn.setAttribute('aria-label', props.length ? `Inbox — ${props.length} waiting` : 'Inbox');
  if (props.length) btn.append(el('span', 'fcount', String(props.length)));
  if (!$('#inbox').hidden) drawInbox();
}

function drawInbox() {
  if (!props.length) return $('#inbox').replaceChildren(el('p', 'empty', 'Nothing to review.'));
  $('#inbox').replaceChildren(...props.map(p => {
    const row = el('div', 'prop');
    row.dataset.path = p.path;
    const head = el('div', 'prop-head');
    head.append(el('span', 'prop-title', nameOf(p)), el('span', 'prop-when', when(p.data.start)));
    const body = el('div', 'prop-body');
    body.append(render(p.body));
    const acts = el('div', 'prop-acts');
    acts.append(act('trash', 'Discard', 'bad', () => drop(p)), act('pen', 'Edit', '', () => edit(p)),
      act('disk', 'Take', 'save', () => take(p)));
    row.append(head, body, acts);
    return row;
  }));
}

function showInbox(on) {
  $('#inbox').hidden = !on;
  $('#view').hidden = on;
  $('#inbox-btn').setAttribute('aria-pressed', String(on));
  if (on) drawInbox();
}

async function take(p) {
  await write(p.path.slice(INBOX.length), p.text);
  await remove(p.path);
  await loadInbox();
  sync.push(`memo: take ${nameOf(p)}`);
}

function drop(p) {
  ask('Discard the proposal?', async () => {
    await remove(p.path);
    await loadInbox();
    sync.push(`memo: drop ${nameOf(p)}`);
  });
}

let editing = null;

function edit(p) {
  closePops();
  editing = p;
  $('#raw-name').textContent = nameOf(p);
  $('#raw-text').value = p.text;
  $('#raw-note').hidden = true;
  openCentred($('#raw'));
}

$('#raw-save').addEventListener('click', async () => {
  const text = $('#raw-text').value;
  try { parse(text); } catch (err) {
    $('#raw-note').textContent = `The frontmatter does not parse: ${err.reason || err.message}`;
    $('#raw-note').hidden = false;
    return;
  }
  const p = editing;
  closePops();
  await write(p.path, text);
  await loadInbox();
  sync.push(`memo: edit ${nameOf(read({ path: p.path, text }))}`);
});
$('#raw-close').addEventListener('click', closePops);
$('#inbox-btn').addEventListener('click', () => showInbox($('#inbox').hidden));

// ---- the hamburger: settings and logs ------------------------------------------------------

async function setMine(key, value) {
  prefs[key] = value;
  await setPref(key, value);
  if (key === 'theme') applyTheme(value);
}

function openSettings() {
  closePops();
  $('#settings-body').replaceChildren(
    row('Theme', choose(THEMES.map(t => [t, t]), prefs.theme, v => setMine('theme', v))),
    row('Date format', choose(DATE_FORMATS.map(f => [f, f]), prefs.dateFormat,
      v => setMine('dateFormat', v))),
    row('Confirm discard', toggle(prefs.confirmDiscard, v => setMine('confirmDiscard', v)))
  );
  openCentred($('#settings-panel'));
}

function openLogs() {
  closePops();
  openCentred($('#logs-panel'));
  renderLogs($('#logs-body'), sync);
}

$('#menu-btn').addEventListener('click', () => {
  if (!$('#menu-pop').hidden) return closePops();
  closePops();
  $('#menu-body').replaceChildren(...[['gear', 'settings', openSettings], ['logs', 'logs', openLogs]]
    .map(([ic, text, open]) => {
      const b = el('button', 'mrow');
      b.type = 'button';
      b.append(icon(ic), el('span', '', text));
      b.addEventListener('click', open);
      return b;
    }));
  openPop($('#menu-pop'), $('#menu-btn'), 'right');
});
$('#settings-close').addEventListener('click', closePops);
$('#logs-close').addEventListener('click', closePops);
$('#sync').addEventListener('click', openLogs);

for (const [id, name] of [['#menu-btn', 'menu'], ['#home', 'house'], ['#settings-close', 'x'],
  ['#logs-close', 'x'], ['#inbox-btn', 'inbox'], ['#raw-save', 'disk'], ['#raw-close', 'x']])
  $(id).append(icon(name));

// ---- sync and boot -------------------------------------------------------------------------

const sync = createSync({ line: $('#sync'), hint: ' — tap for details', onPulled: loadInbox });

registerPops(['#menu-pop', '#settings-panel', '#logs-panel', '#raw']);

prefs = await loadPrefs();
applyTheme(prefs.theme);

if (!await getConfig()) {
  $('#needs-setup').hidden = false;
} else {
  $('#memo').hidden = false;
  dockable($('.topbar'), prefs.barPosition, pos => { prefs.barPosition = pos; });
  draw();
  await loadInbox();
  await sync.refresh();
  addEventListener('focus', sync.refresh);
}
