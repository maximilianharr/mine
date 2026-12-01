// Memo: one button that records, pauses and resumes; a trashcan and a disk while paused. A sent
// memo is the audio as recorded, queued for the repo under memo/audio/. What it becomes after
// that - a transcript, a summary - is not this app's concern.
import { getConfig } from '../shared/store.js';
import { writeBinary } from '../shared/github.js';
import { createSync, renderLogs } from '../shared/sync.js';
import { loadPrefs, applyTheme, setPref, THEMES, DATE_FORMATS } from '../shared/prefs.js';
import {
  $, el, icon, iconBtn, addIcons, openPop, openCentred, closePops, registerPops, row, choose, toggle
} from '../shared/ui.js';
import { dockable } from '../shared/drag.js';

addIcons({
  rec:   { d: 'M8 4.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z' },     // a dot, filled
  pause: { d: 'M5.8 4v8M10.2 4v8', stroke: 2 }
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
}

function side(name, label, cls, fn) {
  const b = iconBtn(name, label, `side ${cls}`);
  b.addEventListener('click', fn);
  return b;
}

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
// The trashcan, and ⌂ while a memo is in hand, ask once unless Mine's switch says not to.
// `then` is what follows a discard: nothing for the trashcan, leaving for ⌂.

let then = null;

function askDiscard(after = null) {
  then = typeof after === 'function' ? after : null;
  if (!prefs.confirmDiscard) return discard();
  $('#ask-never').checked = false;
  $('#ask').hidden = false;
}

async function discard() {
  $('#ask').hidden = true;
  await stop();
  then?.();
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
  ['#logs-close', 'x']])
  $(id).append(icon(name));

// ---- sync and boot -------------------------------------------------------------------------

const sync = createSync({ line: $('#sync'), hint: ' — tap for details' });

registerPops(['#menu-pop', '#settings-panel', '#logs-panel']);

prefs = await loadPrefs();
applyTheme(prefs.theme);

if (!await getConfig()) {
  $('#needs-setup').hidden = false;
} else {
  $('#memo').hidden = false;
  dockable($('.topbar'), prefs.barPosition, pos => { prefs.barPosition = pos; });
  draw();
  await sync.refresh();
  addEventListener('focus', sync.refresh);
}
