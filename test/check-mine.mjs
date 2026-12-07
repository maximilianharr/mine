// The tile screen in a browser. Run through test/run.sh.
//
// It had no suite at all until the sync line moved into shared/sync.js, and that is exactly why
// it needs one: the sequence this screen runs is now the same code the calendar runs, so a
// change made for one app lands on the other, and the screen where nobody was looking is the one
// that would break quietly.
import {
  ok, eq, report, sleep, ev, viewport, goto, shoot, seed, kv, queueSize, seedQueue, wipe
} from './cdp.mjs';

// ---- 1. the setup gate ----------------------------------------------------------------------
// With nothing stored, the screen asks for the repo and the token and shows nothing else.

await viewport(390);
await goto('/');
await wipe();
await goto('/');

const setup = await ev(`(() => ({
  screen: [...document.querySelectorAll('section')].filter(s => !s.hidden).map(s => s.id),
  fields: [...document.querySelectorAll('#setup-form [name]')].map(i => i.name),
  token: document.querySelector('#setup-form [name=token]').type,
  local: document.querySelector('#choose-folder').textContent
}))()`);
eq('with nothing stored, the setup screen is the one shown', setup.screen, ['setup']);
eq('it asks for the repo and the token, and nothing else', setup.fields,
  ['host', 'owner', 'repo', 'branch', 'token', 'expiresAt']);
eq('and the token is never a readable field', setup.token, 'password');
eq('the local option reads Work local', setup.local, 'Work local');

// Every page allows any https host, so the worker's header is what narrows it to this device's.
const csp = await ev(`(async () => {
  const pages = await Promise.all(['/', '/calendar/', '/memo/', '/notes/'].map(async p =>
    (await (await fetch(p)).text()).match(/Content-Security-Policy"[^>]*?content="([^"]*)"/)[1]));
  const header = async () => (await fetch('/calendar/')).headers.get('content-security-policy');
  const { setConfig } = await import('/shared/store.js');
  const none = await header();
  await setConfig({ owner: 'o', repo: 'r', branch: 'main', token: 't' });
  const old = await header();
  await setConfig({ host: 'github.company.com', owner: 'o', repo: 'r', branch: 'main', token: 't' });
  const server = await header();
  await setConfig({ mode: 'local', name: 'clone' });
  const local = await header();
  return { pages, none, old, server, local, controlled: !!navigator.serviceWorker.controller };
})()`);
eq('every page allows https, with Trusted Types, base-uri and form-action', [...new Set(csp.pages)],
  ["default-src 'self'; script-src 'self'; connect-src 'self' https:; " +
   "require-trusted-types-for 'script'; base-uri 'none'; form-action 'self'"]);
eq('the page is served by the worker', csp.controlled, true);
eq('with nothing stored the worker narrows nothing, so setup can reach any host', csp.none, null);
eq('a config without a host is narrowed to api.github.com', csp.old,
  "connect-src 'self' https://api.github.com/");
eq('an Enterprise Server host is narrowed to its /api/v3', csp.server,
  "connect-src 'self' https://github.company.com/api/v3/");
eq('local mode reaches no host at all', csp.local, "connect-src 'self'");
await wipe();
await shoot('mine-setup');

// ---- 2. the tiles ---------------------------------------------------------------------------
// One tile per app in shared/apps.js, each linking into its folder. This is the check that
// catches an app added to the list without an icon or a folder to open.

await seed('mine');
await goto('/');

const tiles = await ev(`(() => ({
  screen: [...document.querySelectorAll('section')].filter(s => !s.hidden).map(s => s.id),
  tiles: [...document.querySelectorAll('.tile')].map(a => ({
    href: a.getAttribute('href'),
    name: a.querySelector('span').textContent,
    icon: !!a.querySelector('svg'),
    drawn: (a.querySelector('svg')?.getBBox().width || 0) > 0
  })),
  over: document.documentElement.scrollWidth - document.documentElement.clientWidth
}))()`);
eq('once set up, the tiles are the screen', tiles.screen, ['home']);
ok('there is a tile per app', tiles.tiles.length >= 1, `${tiles.tiles.length} tiles`);
eq('each one opens its folder', tiles.tiles.map(t => t.href),
  tiles.tiles.map(t => `./${t.name}/`));
ok('and draws its own icon', tiles.tiles.every(t => t.drawn),
  JSON.stringify(tiles.tiles.map(t => [t.icon, t.drawn])));
eq('the screen fits a 390px phone', tiles.over, 0);

// The icon is drawn in the page's ink: inline, so its `currentColor` is the tile's, where an
// <img> drew it black on every theme - all but invisible on a navy page.
const ink = await ev(`(() => {
  const out = {}, was = document.documentElement.dataset.theme;
  for (const t of ['light', 'dark', 'coffee']) {
    document.documentElement.dataset.theme = t;
    const tile = document.querySelector('.tile'), svg = tile.querySelector('svg');
    out[t] = { stroke: getComputedStyle(svg).stroke, ink: getComputedStyle(tile).color };
  }
  if (was === undefined) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = was;
  return out;
})()`);
ok('a tile icon takes the ink of every theme', Object.values(ink).every(v => v.stroke === v.ink),
  JSON.stringify(ink));
ok('and is not black on the dark ones', ink.dark.stroke !== 'rgb(0, 0, 0)' && ink.coffee.stroke !== 'rgb(0, 0, 0)',
  JSON.stringify(ink));
await shoot('mine-tiles');

// ---- 3. the update banner -------------------------------------------------------------------
// A class rule setting `display` beats the UA stylesheet's [hidden], so this banner rendered
// permanently until that rule moved into the shared base. REQUIREMENTS.md asks that reloading
// twice with no deploy in between leaves no banner, and this is the check that holds it to that.

eq('no update is offered when none is waiting',
  await ev(`document.querySelector('#update').hidden`), true);
eq('and the banner is not merely transparent',
  await ev(`getComputedStyle(document.querySelector('#update')).display`), 'none');

// ---- 4. the token expiry warning ------------------------------------------------------------

const expiry = async days => {
  await ev(`(async () => {
    const db = await new Promise(res => { const r = indexedDB.open('mine', 1); r.onsuccess = () => res(r.result); });
    const c = await new Promise(res => {
      const q = db.transaction('kv', 'readonly').objectStore('kv').get('config');
      q.onsuccess = () => res(q.result);
    });
    c.expiresAt = new Date(Date.now() + ${days} * 86400000).toISOString().slice(0, 10);
    await new Promise(res => {
      const t = db.transaction('kv', 'readwrite');
      t.objectStore('kv').put(c, 'config');
      t.oncomplete = res;
    });
  })()`);
  await goto('/');
  return ev(`(() => { const b = document.querySelector('#expiry');
    return { hidden: b.hidden, text: b.textContent }; })()`);
};
eq('a token with months left says nothing', (await expiry(90)).hidden, true);
const soon = await expiry(9);
eq('one expiring inside a fortnight warns', soon.hidden, false);
ok('and says how long is left', /9 day\(s\)/.test(soon.text), soon.text);
const gone = await expiry(-1);
ok('an expired one says so outright', /has expired/.test(gone.text), gone.text);

// ---- 5. the sync line -----------------------------------------------------------------------
// The queue is shared with every app, so it drains from whichever screen is open. This screen
// used to run a shorter sequence of its own; it runs the same one as the calendar now, which is
// what makes a queue left behind by one app something the other will push.

await seed('mine');
await seedQueue(3, 'diary/2026/11/2026-11-24-');
await goto('/', 3500);

const line = await ev(`(() => { const s = document.querySelector('#status');
  return { text: s.textContent, bad: s.classList.contains('bad') }; })()`);
ok('opening with a queue retries it rather than reporting a count',
  /not pushed/.test(line.text), `the line reads "${line.text}"`);
ok('and reads as an error', line.bad);
eq('a failed push leaves the queue intact', await queueSize(), 3);

// The record behind the logs panel, written in shared/github.js on every drain and every pull.
const rec = await kv('sync.last');
eq('the attempt is recorded', [rec.op, rec.outcome], ['drain', 'failed']);
eq('and named for the screen that made it', rec.app, 'mine');
ok('with the reason kept, so it outlives this line', !!rec.detail, JSON.stringify(rec.detail));

// The same record from inside an app names that app. appName() reads the folder off the path and
// checks it against APPS, so this is also the check that it is not a literal for one app.
await goto('/calendar/', 3500);
eq('an attempt from an app is named for that app', (await kv('sync.last')).app, 'calendar');

// ---- 6. settings ----------------------------------------------------------------------------
// The two rows that belong to Mine rather than to any one app, and the one button that can
// forget the device.

await goto('/');
await ev(`document.querySelector('#to-settings').click()`);
await sleep(400);
const settings = await ev(`(() => ({
  screen: [...document.querySelectorAll('section')].filter(s => !s.hidden).map(s => s.id),
  info: [...document.querySelectorAll('#settings-info dt')].map(d => d.textContent),
  version: document.querySelector('#settings-info dd:last-of-type').textContent,
  token: document.querySelector('#settings-info').textContent,
  prefs: [...document.querySelectorAll('#mine-prefs .srow')].map(r => ({
    label: r.querySelector('.slab').textContent,
    options: [...r.querySelectorAll('option')].map(o => o.value)
  })),
  over: document.documentElement.scrollWidth - document.documentElement.clientWidth
}))()`);
eq('the settings screen opens', settings.screen, ['settings']);
eq('it names the host, the repo, the branch, the token and the version', settings.info,
  ['Host', 'Repo', 'Branch', 'Token', 'Version']);
eq('a config stored before the host field shows github.com',
  await ev(`document.querySelector('#settings-info dd').textContent`), 'github.com');
eq('the version is the running worker\'s', settings.version,
  (await import('node:fs')).readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
    .match(/VERSION = '(.+?)'/)[1]);
ok('and never shows the token itself',
  !settings.token.includes('not-a-real-token'), settings.token);
eq('the two Mine-wide settings are theme and date format',
  settings.prefs.map(p => p.label), ['Theme', 'Date format']);
eq('with the same options every app offers', settings.prefs.map(p => p.options),
  [['system', 'light', 'dark', 'coffee', 'neutral'], ['auto', 'dd.mm.yyyy', 'mm/dd/yy']]);
eq('the screen fits a 390px phone', settings.over, 0);
await shoot('mine-settings');

// Pull runs the home screen's push-then-pull without leaving settings, and says how it went
// under the button. The queue from section 5 is still there and the token is fake, so it fails.
await ev(`document.querySelector('#pull').click()`);
await sleep(3500);
const pulled = await ev(`(() => { const m = document.querySelector('#pull-msg');
  return { text: m.textContent, bad: m.classList.contains('bad'),
    screen: [...document.querySelectorAll('section')].filter(s => !s.hidden).map(s => s.id) }; })()`);
ok('Pull reports its outcome under the button', /not pushed/.test(pulled.text), pulled.text);
ok('and a failure reads as one', pulled.bad);
eq('without leaving settings', pulled.screen, ['settings']);

// A theme chosen here applies to every app, because it is written to a key they all read.
await ev(`(() => {
  const s = [...document.querySelectorAll('#mine-prefs select')][0];
  s.value = 'dark';
  s.dispatchEvent(new Event('change'));
})()`);
await sleep(300);
eq('a theme chosen here is written where every app reads it', await kv('mine.theme'), 'dark');
eq('and applies at once', await ev(`document.documentElement.dataset.theme`), 'dark');
await goto('/calendar/');
eq('including in an app opened afterwards',
  await ev(`document.documentElement.dataset.theme`), 'dark');

// A palette chosen rather than followed pins the phone's bar to its page as well.
await ev(`(async () => {
  const { applyTheme } = await import('/shared/prefs.js');
  applyTheme('neutral');
})()`);
eq('a pinned palette pins the bar to its page colour',
  await ev(`[...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.content)`),
  ['#faf7f2', '#faf7f2']);
await ev(`(async () => (await import('/shared/prefs.js')).applyTheme('system'))()`);
eq('and system hands the bar back to the device',
  await ev(`[...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.content)`),
  ['#EBE6D2', '#12161f']);

// ---- 7. the shared renderer ----------------------------------------------------------------
// Every app shows its markdown through shared/markdown.js, so it is checked here, on its own,
// rather than through any one app's screens. It builds nodes and never markup, so a body
// carrying a script tag shows that tag as text and adds nothing to the document.

const rich = await ev(`(async () => {
  const { render } = await import('/shared/markdown.js');
  const text = '![cover](../../imgs/a.jpg) ![gone](../../imgs/b.jpg) ![far](https://example.com/x.png) [[k3f9]] [[nope]] **bold** and *it*';
  const plain = document.createElement('div');
  plain.append(render(text));
  const opts = { path: 'zettelkasten/2026/12/x.md', image: p => p === 'zettelkasten/imgs/a.jpg' ? 'blob:fake' : null,
    links: id => id === 'k3f9' ? { title: 'A zettel' } : null };
  const b = document.createElement('div');
  const before = performance.getEntriesByType('resource').length;
  b.append(render(text, opts));
  return { plainImgs: plain.querySelectorAll('img').length, plainText: plain.textContent,
    imgs: [...b.querySelectorAll('img')].map(i => i.getAttribute('src')),
    alt: [...b.querySelectorAll('.md-alt')].map(n => n.textContent),
    links: [...b.querySelectorAll('a')].map(a => a.textContent + ' ' + a.getAttribute('href')),
    z: [...b.querySelectorAll('.md-z')].map(n => n.textContent + (n.classList.contains('broken') ? ' (broken)' : '')),
    fetched: performance.getEntriesByType('resource').slice(before).map(e => e.name),
    marks: [...b.querySelectorAll('strong, em')].map(n => n.tagName + ':' + n.textContent) };
})()`);
eq('without options images and [[id]] render as they always have', [rich.plainImgs, rich.plainText.includes('[[k3f9]]')], [0, true]);
eq('with them an image in the repo is drawn from the mirror', rich.imgs, ['blob:fake']);
eq('one the mirror lacks is its alt text', rich.alt, ['gone']);
eq('one from elsewhere is a link with its alt text, never an img', rich.links, ['far https://example.com/x.png']);
eq('and nothing is fetched', rich.fetched, []);
eq('[[id]] is the target\'s title, or struck through', rich.z, ['A zettel', 'nope (broken)']);
eq('and bold and italic still render beside them', rich.marks, ['STRONG:bold', 'EM:it']);

const md = await ev(`(async () => {
  const { render } = await import('/shared/markdown.js');
  const b = document.createElement('div');
  b.append(render(${JSON.stringify(['## Agenda', '- rollout dates', '- [x] token scope',
    '- [ ] dns cutover', '**blocker** here and `code`', '[spec](https://example.com/spec)',
    '[bad](javascript:alert(1))', '<script>alert(1)</script>'].join('\n'))}));
  const boxes = [...b.querySelectorAll('input[type=checkbox]')];
  return { heads: [...b.querySelectorAll('.md-h')].map(h => h.textContent),
    items: b.querySelectorAll('li').length,
    boxes: boxes.map(i => i.checked), pressable: boxes.filter(i => !i.disabled).length,
    strong: [...b.querySelectorAll('strong')].map(n => n.textContent),
    code: [...b.querySelectorAll('code')].map(n => n.textContent),
    links: [...b.querySelectorAll('a')].map(a => a.getAttribute('href')),
    scripts: b.querySelectorAll('script').length,
    text: b.textContent };
})()`);
eq('a heading renders as one', md.heads, ['Agenda']);
eq('and list items as items', md.items, 3);
eq('a checklist renders ticked and unticked', md.boxes, [true, false]);
eq('and neither box is pressable', md.pressable, 0);
eq('bold renders bold', md.strong, ['blocker']);
eq('and inline code renders code', md.code, ['code']);
eq('a safe link becomes one, and a javascript: URL does not', md.links,
  ['https://example.com/spec']);
ok('the unsafe one stays text', md.text.includes('javascript:alert(1)'), md.text);
eq('and no script element is added', md.scripts, 0);
ok('a script tag shows as text', md.text.includes('<script>alert(1)</script>'), md.text);

// ---- 8. a pull that dies partway ------------------------------------------------------------
// GitHub is stubbed in the page: commit c2 adds notes/new.md, and the first tree request fails the
// way a phone resuming without a network does. The ETag must not be stored until the mirror holds
// the commit, or every pull after it is a 304 that reports `in sync` with the new file missing.
// The tree must be the commit's own, by its tree SHA, and two screens syncing at once - two
// createSync()s, as the calendar and notes open side by side are - must not overlap.

await seed('mine', { commitEtag: '"c1"' });
await goto('/');
const partial = await ev(`(async () => {
  const { pull } = await import('/shared/github.js');
  const { putFile, allFiles, getKV } = await import('/shared/store.js');
  const { createSync } = await import('/shared/sync.js');
  await putFile({ path: 'notes/old.md', text: 'old', oid: 'a1' });
  const urls = [];
  let failTree = 1, active = 0, most = 0;
  const json = (status, body, etag) => new Response(status === 304 ? null : JSON.stringify(body),
    { status, headers: etag ? { ETag: etag } : {} });
  window.fetch = async (url, o = {}) => {
    const p = new URL(url).pathname;
    urls.push(p.split('/').slice(4).join('/'));
    most = Math.max(most, ++active);
    await new Promise(r => setTimeout(r, 20));
    active--;
    if (p.includes('/commits/')) return o.headers?.['If-None-Match'] === '"c2"'
      ? json(304) : json(200, { sha: 'c2', commit: { tree: { sha: 't2' } } }, '"c2"');
    if (p.endsWith('/git/trees/t2')) {
      if (failTree-- > 0) throw new TypeError('NetworkError when attempting to fetch resource.');
      return json(200, { tree: [{ type: 'blob', path: 'notes/old.md', sha: 'a1' },
                                { type: 'blob', path: 'notes/new.md', sha: 'b2' },
                                { type: 'blob', path: 'zettelkasten/imgs/ffff.jpg', sha: 'i3' },
                                { type: 'blob', path: 'memo/audio/2026/12/x.webm', sha: 'm4' }] });
    }
    if (p.endsWith('/git/blobs/b2')) return json(200, { content: btoa('new') });
    if (p.endsWith('/git/blobs/i3')) return json(200, { content: btoa(String.fromCharCode(255, 216, 255, 0, 7)) });
    return json(404, {});
  };
  let first = '';
  try { await pull(); } catch (e) { first = e.message; }
  const etagAfterFailure = await getKV('commitEtag');
  const second = await pull();
  const mirror = (await allFiles()).map(f => f.path).sort();
  const img = (await allFiles()).find(f => f.blob);
  const image = img && [img.blob.type, [...new Uint8Array(await img.blob.arrayBuffer())], img.oid];
  const treeAsked = urls.find(u => u.startsWith('git/trees/'));

  // Two screens at once: each refresh is a commit check, and the lock keeps one from starting
  // before the other has finished - so no two requests are ever in flight together.
  most = 0;
  const line = () => document.createElement('p');
  await Promise.all([createSync({ line: line() }).refresh(), createSync({ line: line() }).refresh()]);
  return { first, etagAfterFailure, second, mirror, image, treeAsked, inFlight: most };
})()`);
ok('a pull that dies partway fails', /NetworkError/.test(partial.first), partial.first);
eq('and leaves the ETag it started from', partial.etagAfterFailure, '"c1"');
eq('so the next pull fetches the commit again', partial.second, { changed: 2 });
eq('and the files it missed arrive: markdown and an app\'s image, never audio', partial.mirror,
  ['notes/new.md', 'notes/old.md', 'zettelkasten/imgs/ffff.jpg']);
eq('the image is mirrored as its bytes, typed by its name', partial.image,
  ['image/jpeg', [255, 216, 255, 0, 7], 'i3']);
ok('the tree read is the checked commit\'s, not the branch\'s',
  partial.treeAsked?.startsWith('git/trees/t2'), partial.treeAsked);
eq('two screens syncing at once take turns', partial.inFlight, 1);

// ---- 9. local mode --------------------------------------------------------------------------
// A folder on this computer stands where the repo does. The picker cannot be driven headless, so
// the folder is one in the origin-private file system: a real FileSystemDirectoryHandle, already
// granted, stored in the config exactly as the picker's would be.

await wipe();
await goto('/');
eq('the setup screen offers a local folder where the browser has a picker',
  await ev(`!document.querySelector('#local').hidden`), true);

const local = await ev(`(async () => {
  const { pull, drain, write, remove, writeBinary } = await import('/shared/github.js');
  const { setConfig, allFiles, getFile } = await import('/shared/store.js');
  const { createSync } = await import('/shared/sync.js');
  const opfs = await navigator.storage.getDirectory();
  await opfs.removeEntry('clone', { recursive: true }).catch(() => {});
  const dir = await opfs.getDirectoryHandle('clone', { create: true });
  const put = async (path, text) => {
    let d = dir; const parts = path.split('/');
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await w.write(text); await w.close();
  };
  const read = async path => {
    let d = dir; const parts = path.split('/');
    try {
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
      return await (await (await d.getFileHandle(parts.at(-1))).getFile()).text();
    } catch { return null; }
  };
  const names = async sub => { const out = [];
    for await (const k of (await dir.getDirectoryHandle(sub)).keys()) out.push(k); return out.sort(); };
  await put('calendar/a.md', 'a1');
  await put('notes/n.md', 'n1');
  await put('.git/HEAD.md', 'not data');
  await put('notes/readme.txt', 'not markdown');
  await put('zettelkasten/imgs/aa.jpg', new Uint8Array([255, 216, 1, 2]));
  await setConfig({ mode: 'local', dir, name: dir.name });
  window.fetch = async () => { throw new Error('local mode went to the network'); };

  const out = {};
  out.first = await pull();
  out.mirror = (await allFiles()).map(f => f.path).sort();
  out.imgBytes = [...new Uint8Array(await (await getFile('zettelkasten/imgs/aa.jpg')).blob.arrayBuffer())];
  out.again = await pull();

  await write('calendar/b.md', 'b1');
  await remove('notes/n.md');
  out.drained = await drain();
  out.b = await read('calendar/b.md');
  out.n = await read('notes/n.md');

  // Saved twice before a write: both carry one base, and the second is no conflict with the first.
  await write('calendar/a.md', 'a2');
  await write('calendar/a.md', 'a3');
  out.twice = await drain();
  out.a = await read('calendar/a.md');

  // A git pull on the command line, then a save made against the text from before it.
  await put('calendar/b.md', 'b-from-git');
  await write('calendar/b.md', '---\\ntitle: mine\\n---\\nb2');
  out.conflict = await drain();
  out.calendar = await names('calendar');
  out.bMirror = (await getFile('calendar/b.md')).text;

  await put('notes/m.md', 'from git');
  out.pulled = await pull();

  // A memo's audio: written to the folder byte for byte, and never read back into the mirror.
  const audio = new Uint8Array(3000).map((_, i) => (i * 7) & 255);
  await writeBinary('memo/audio/2026/12/2026-12-01-0815-abcd.webm', new Blob([audio], { type: 'audio/webm' }));
  await drain();
  let d = dir;
  for (const p of ['memo', 'audio', '2026', '12']) d = await d.getDirectoryHandle(p);
  const back = new Uint8Array(await (await (await d.getFileHandle('2026-12-01-0815-abcd.webm')).getFile()).arrayBuffer());
  out.audio = back.length === audio.length && back.every((b, i) => b === audio[i]);
  out.audioRead = await pull();
  out.audioMirror = (await allFiles()).some(f => f.path.startsWith('memo/'));

  // An image: written to the folder, and into the mirror at once, so it shows before the write.
  await writeBinary('zettelkasten/imgs/bb.jpg', new Blob([new Uint8Array([255, 216, 9])], { type: 'image/jpeg' }));
  out.imgEarly = !!(await getFile('zettelkasten/imgs/bb.jpg'))?.blob;
  await drain();
  let z = dir;
  for (const p of ['zettelkasten', 'imgs']) z = await z.getDirectoryHandle(p);
  out.imgWritten = [...new Uint8Array(await (await (await z.getFileHandle('bb.jpg')).getFile()).arrayBuffer())];
  out.imgRead = await pull();

  // The permission gone back to 'prompt': the line asks, and a click on it grants and syncs.
  const proto = FileSystemDirectoryHandle.prototype, q = proto.queryPermission;
  proto.queryPermission = async () => 'prompt';
  proto.requestPermission = async () => { proto.queryPermission = q; return 'granted'; };
  const line = document.createElement('button');
  let opened = 0;
  line.addEventListener('click', () => opened++);
  const sync = createSync({ line, hint: ' — tap for details' });
  await sync.refresh();
  out.asking = line.textContent;
  line.click();
  await new Promise(r => setTimeout(r, 300));
  out.granted = line.textContent;
  out.opened = opened;
  return out;
})()`);
eq('a first read mirrors the markdown and an app\'s images, nothing under a dot-folder',
  local.mirror, ['calendar/a.md', 'notes/n.md', 'zettelkasten/imgs/aa.jpg']);
eq('an image as its bytes', local.imgBytes, [255, 216, 1, 2]);
eq('and reports what it read', local.first, { changed: 3, unchanged: false });
eq('a second read with nothing changed changes nothing', local.again, { changed: 0, unchanged: true });
eq('a save is written to the folder', local.b, 'b1');
eq('and a delete removes the file', local.n, null);
eq('a path saved twice is written once, with no conflict', local.twice, { committed: 1, conflicts: [] });
eq('and the folder holds the last save', local.a, 'a3');
eq('a save against text git has since replaced is a conflict', local.conflict.conflicts.length, 1);
ok('kept beside the file as a .conflict copy',
  local.calendar.some(n => /^b\.conflict-\d{8}\.md$/.test(n)), JSON.stringify(local.calendar));
eq('and the file itself keeps what git brought', local.bMirror, 'b-from-git');
eq('a file git brought in is read on the next refresh', local.pulled, { changed: 1, unchanged: false });
eq('a queued recording is written to the folder byte for byte', local.audio, true);
eq('and a following read mirrors nothing from it', [local.audioRead.changed, local.audioMirror], [0, false]);
eq('an image is in the mirror before it is written', local.imgEarly, true);
eq('and written to the folder byte for byte', local.imgWritten, [255, 216, 9]);
eq('and the next read finds nothing new in it', local.imgRead.changed, 0);
eq('without access the line asks for it, and says nothing else', local.asking,
  'folder access needed — click to allow');
eq('a click on it grants and reads the folder', local.granted, 'in sync');
eq('and does not open the logs panel as well', local.opened, 0);

await goto('/');
await ev(`document.querySelector('#to-settings').click()`);
await sleep(300);
const localSettings = await ev(`(() => ({
  info: [...document.querySelectorAll('#settings-info dt')].map(d => d.textContent),
  folder: document.querySelector('#settings-info dd').textContent,
  pull: document.querySelector('#pull').textContent
}))()`);
eq('settings name the folder rather than a repo and a token', localSettings.info, ['Folder', 'Version']);
eq('and say it is local', localSettings.folder, 'clone (local, no git)');
eq('the pull button reads the folder', localSettings.pull, 'Read folder');
await ev(`(async () => (await navigator.storage.getDirectory()).removeEntry('clone', { recursive: true }))()`);

report('mine');
