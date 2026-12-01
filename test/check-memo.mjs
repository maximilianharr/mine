// The memo app in a browser, against Chromium's fake microphone (run.sh passes the flags). Run
// through test/run.sh. What it checks and why is in TEST-REQUIREMENTS.md under "Memo".
import { ok, eq, report, sleep, ev, send, viewport, goto, shoot, seed, kv, queueSize } from './cdp.mjs';

const open = async () => { await goto('/memo/'); await sleep(200); };
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const shown = sel => ev(`(() => { const n = document.querySelector(${JSON.stringify(sel)});
  return !!n && !n.hidden; })()`);
const btn = () => ev(`(() => { const b = document.querySelector('#rec-btn');
  return { label: b.getAttribute('aria-label'), on: b.classList.contains('on'),
    trash: !!document.querySelector('#discard-slot [aria-label="Discard"]'),
    disk: !!document.querySelector('#send-slot [aria-label="Send"]'),
    time: document.querySelector('#rec-time').textContent }; })()`);
const secs = t => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);
const items = () => ev(`(async () => {
  const db = await new Promise(res => { const r = indexedDB.open('mine', 1); r.onsuccess = () => res(r.result); });
  return new Promise(res => {
    const q = db.transaction('queue', 'readonly').objectStore('queue').getAll();
    q.onsuccess = () => res(q.result.map(i => ({ path: i.path, type: i.blob?.type, size: i.blob?.size ?? 0 })));
  });
})()`);
const mirrored = () => ev(`(async () => {
  const db = await new Promise(res => { const r = indexedDB.open('mine', 1); r.onsuccess = () => res(r.result); });
  return new Promise(res => {
    const q = db.transaction('files', 'readonly').objectStore('files').getAllKeys();
    q.onsuccess = () => res(q.result.filter(p => p.startsWith('memo/')).length);
  });
})()`);
// The colour a custom property resolves to, read off a probe rather than named as a hex.
const token = name => ev(`(() => { const p = document.createElement('span');
  p.style.color = 'var(${name})'; document.body.append(p);
  const c = getComputedStyle(p).color; p.remove(); return c; })()`);

// ---- 1. the button ---------------------------------------------------------------------------

await viewport(360);
await goto('/memo/');
await seed('memo');
await open();

const idle = await btn();
eq('idle shows the record glyph and 00:00, and no trashcan or disk',
  idle, { label: 'Record', on: false, trash: false, disk: false, time: '00:00' });

for (const scheme of ['light', 'dark']) {
  for (const width of [320, 360]) {
    await viewport(width, scheme);
    await open();
    eq(`${scheme} ${width}px: nothing scrolls sideways`, await ev(`document.documentElement.scrollWidth
      - document.documentElement.clientWidth`), 0);
    await shoot(`memo-idle-${scheme}-${width}`);
  }
}
await viewport(360);
await open();

const minuteOf = d => d.toISOString().slice(0, 16).replace('T', '-').replace(':', '');
const startedAt = new Date();
await click('#rec-btn');
await sleep(2300);
const rec = await btn();
eq('a tap records: the pause glyph, pulsing, and no trashcan or disk',
  [rec.label, rec.on, rec.trash, rec.disk], ['Pause', true, false, false]);
ok('and the time counts up', secs(rec.time) >= 2, rec.time);
eq('the ring is the theme\'s red', await ev(`getComputedStyle(document.querySelector('#rec-btn')).borderColor`),
  await token('--bad'));
eq('and it pulses', await ev(`getComputedStyle(document.querySelector('#rec-btn')).animationName`), 'rec-pulse');
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
eq('but not under reduce motion', await ev(`getComputedStyle(document.querySelector('#rec-btn')).animationName`), 'none');
await viewport(360);
await shoot('memo-recording');

await click('#rec-btn');
const paused = await btn();
eq('a second tap pauses, with the trashcan and the disk', [paused.label, paused.on, paused.trash, paused.disk],
  ['Resume', false, true, true]);
const side = await ev(`(() => { const x = s => document.querySelector(s).getBoundingClientRect().left;
  return x('#discard-slot button') < x('#rec-btn') && x('#rec-btn') < x('#send-slot button'); })()`);
ok('the trashcan on the left, the disk on the right', side);
await sleep(1200);
eq('and the time holds', (await btn()).time, paused.time);
await shoot('memo-paused');

await click('#rec-btn');
await sleep(1200);
const resumed = await btn();
eq('a third tap resumes, and the trashcan and disk go', [resumed.label, resumed.trash, resumed.disk],
  ['Pause', false, false]);
ok('the time carries on rather than restarting', secs(resumed.time) > secs(paused.time), resumed.time);

// ---- 2. sending ------------------------------------------------------------------------------

await click('#rec-btn');
await click('#send-slot button');
await sleep(800);
const sent = await items();
eq('the disk queues exactly one item', sent.length, 1);
ok('at memo/audio/YYYY/MM/, named by the minute recording started',
  new RegExp(`^memo/audio/${startedAt.toISOString().slice(0, 4)}/${startedAt.toISOString().slice(5, 7)}/`
    + `${minuteOf(startedAt)}-[a-z0-9]{4}\\.webm$`).test(sent[0]?.path), sent[0]?.path);
ok('holding a non-empty webm audio Blob', /^audio\/webm/.test(sent[0]?.type) && sent[0].size > 0,
  JSON.stringify(sent[0]));
eq('nothing was written to the mirror', await mirrored(), 0);
eq('the screen is back at idle', await btn(), idle);
await open();
eq('the recording is still queued after a reload', (await items()).map(i => i.path), sent.map(i => i.path));
eq('the push was recorded as from memo', (await kv('sync.last'))?.app, 'memo');

// ---- 3. discarding ---------------------------------------------------------------------------

await click('#rec-btn');
await sleep(600);
await click('#rec-btn');
await click('#discard-slot button');
ok('the trashcan asks first', await shown('#ask'));
await click('#ask-keep');
eq('keep leaves it paused', (await btn()).label, 'Resume');
await click('#discard-slot button');
await click('#ask-discard');
await sleep(300);
eq('discard drops it and queues nothing', await queueSize(), 1);
eq('and the screen is back at idle', (await btn()).label, 'Record');

await click('#rec-btn');
await sleep(600);
await click('#home');
await sleep(200);
ok('⌂ while recording asks the same, and stays on the page', await shown('#ask')
  && await ev(`location.pathname`) === '/memo/');
eq('with the recording paused under the prompt', (await btn()).label, 'Resume');
await click('#ask-keep');

await click('#discard-slot button');
await ev(`document.querySelector('#ask-never').checked = true`);
await click('#ask-discard');
await sleep(300);
eq('don\'t ask again switches Mine\'s confirm off', await kv('mine.confirmDiscard'), false);
await click('#rec-btn');
await sleep(600);
await click('#rec-btn');
await click('#discard-slot button');
await sleep(300);
ok('and then the trashcan discards at once', !await shown('#ask') && (await btn()).label === 'Record');
eq('still queueing nothing', await queueSize(), 1);

// ---- 4. hidden -------------------------------------------------------------------------------

const hide = () => ev(`Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'))`);
await click('#rec-btn');
await sleep(600);
await hide();
const kept = await btn();
eq('hiding the page while recording keeps recording, off iOS',
  [kept.label, kept.on, kept.trash, kept.disk], ['Pause', true, false, false]);
await click('#rec-btn');
await click('#discard-slot button');

await send('Emulation.setUserAgentOverride', { userAgent:
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
await open();
await click('#rec-btn');
await sleep(600);
await hide();
const hid = await btn();
eq('on iOS, hiding the page while recording pauses it, with the trashcan and the disk',
  [hid.label, hid.trash, hid.disk], ['Resume', true, true]);
await click('#discard-slot button');

report('memo');
