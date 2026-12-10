// The zettelkasten in a browser. Run through test/run.sh. What it checks and why is in
// TEST-REQUIREMENTS.md under "Zettelkasten".
import { ok, eq, report, sleep, ev, send, viewport, goto, shoot, seed, kv } from './cdp.mjs';

// Errors, rejections and CSP violations from every page load, read by the checks that need them.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errs = [];
  addEventListener('error', e => __errs.push('error: ' + (e.message || e.target?.src)), true);
  addEventListener('unhandledrejection', e => __errs.push('rejection: ' + (e.reason?.stack || e.reason)));
  document.addEventListener('securitypolicyviolation', e => __errs.push('csp: ' + e.violatedDirective));` });

const AB = '202611281015-ab12', K3 = '202612071430-k3f9', C7 = '202612051200-c7d8';
const IMG = 'zettelkasten/imgs/0123456789abcdef.jpg';

const open = async () => { await goto('/zettelkasten/'); await sleep(300); };
// Tabs and drafts outlive a reload, which is the point; a section that needs none starts here.
const fresh = async () => {
  await ev(`(async () => { const { setKV } = await import('/shared/store.js'); await setKV('zettelkasten.tabs', null); })()`);
  await open();
};
const titles = () => ev(`[...document.querySelectorAll('.zcard .ztitle')].map(n => n.textContent)`);
const tabs = () => ev(`[...document.querySelectorAll('#ed .ztab')].map(t =>
  (t.classList.contains('preview') ? '~' : '') + (t.classList.contains('on') ? '*' : '') + t.querySelector('.ztab-name').textContent)`);
const bar = () => ev(`[...document.querySelectorAll('#ed .zbar button')].map(b => b.getAttribute('aria-label') || 'tags')`);
const disk = () => ev(`(() => { const d = document.querySelector('#ed .zbar [aria-label="Save"]');
  return d ? (d.disabled ? 'disabled' : 'on') : 'none'; })()`);
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const shown = sel => ev(`(() => { const n = document.querySelector(${JSON.stringify(sel)});
  return !!n && !n.hidden && getComputedStyle(n).display !== 'none'; })()`);

// The editor, through CodeMirror's own view on its content element.
const V = `document.querySelector('#ed .cm-content').cmTile.root.view`;
const text = () => ev(`${V}.state.doc.toString()`);
const cursor = async pos => {
  await ev(`(() => { const v = ${V}; v.focus();
    v.dispatch({ selection: { anchor: ${pos} < 0 ? v.state.doc.length : ${pos} } }); })()`);
  await sleep(80);
};
const type = async s => { await send('Input.insertText', { text: s }); await sleep(150); };
const CODES = { b: 66, k: 75, f: 70, h: 72, s: 83, Enter: 13, Escape: 27, Tab: 9 };
const key = async (k, mods = 0) => {
  const p = { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, modifiers: mods,
    windowsVirtualKeyCode: CODES[k], nativeVirtualKeyCode: CODES[k] };
  await send('Input.dispatchKeyEvent', { ...p, type: 'rawKeyDown' });
  await send('Input.dispatchKeyEvent', { ...p, type: 'keyUp' });
  await sleep(200);
};
const CTRL = 2, SHIFT = 8;

// A real mouse at an element's centre, so a double click carries its click count.
const centre = sel => ev(`(() => { const n = ${sel}; n.scrollIntoView({ block: 'center' });
  const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const mouse = async (sel, count = 1, modifiers = 0) => {
  const [x, y] = await centre(sel);
  for (let c = 1; c <= count; c++) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: c, modifiers });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: c, modifiers });
  }
  await sleep(500);
};
const card = t => `[...document.querySelectorAll('.zcard')].find(c => c.querySelector('.ztitle').textContent === ${JSON.stringify(t)})`;

const store = name => ev(`(async () => {
  const db = await new Promise(res => { const r = indexedDB.open('mine', 1); r.onsuccess = () => res(r.result); });
  return new Promise(res => {
    const q = db.transaction('${name}', 'readonly').objectStore('${name}').getAll();
    q.onsuccess = () => res(q.result.map(f => ({ path: f.path, text: f.text, oid: f.oid, op: f.op,
      baseOid: f.baseOid, blob: f.blob ? f.blob.size : 0 })));
  });
})()`);
const files = async () => (await store('files')).filter(f => f.path.startsWith('zettelkasten/'));
const queue = () => store('queue');
const fileOf = async id => (await files()).find(f => f.path.endsWith(`/${id}.md`));

// A JPEG of w x h drawn in the page, as a File.
const MAKE = (w, h) => `await new Promise(res => { const c = document.createElement('canvas');
  c.width = ${w}; c.height = ${h}; const g = c.getContext('2d'); g.fillStyle = '#c44'; g.fillRect(0, 0, ${w}, ${h});
  c.toBlob(b => res(new File([b], 'photo.jpg', { type: 'image/jpeg' })), 'image/jpeg'); })`;

// The fixture's image, put in the mirror as a pull would.
const putImage = () => ev(`(async () => {
  const f = ${MAKE(40, 30)};
  const db = await new Promise(res => { const r = indexedDB.open('mine', 1); r.onsuccess = () => res(r.result); });
  await new Promise(res => { const t = db.transaction('files', 'readwrite');
    t.objectStore('files').put({ path: '${IMG}', blob: new Blob([f], { type: 'image/jpeg' }), oid: 'img' });
    t.oncomplete = res; });
  return true;
})()`);

// ---- 1. the layout -----------------------------------------------------------------------------

await viewport(1200);
await goto('/zettelkasten/');
ok('fixture seeded', await seed('zettelkasten') === 5);
await putImage();
await open();

eq('the list is newest update first, a hand-written file by its first heading', await titles(),
  ['How a slip-box grows', 'Reading list', 'Loose idea', 'One idea per slip', 'Hand title']);
eq('a card carries only its title', await ev(`[...document.querySelector('.zcard').children].map(n => n.className)`),
  ['ztitle']);
const cols = await ev(`['#tagside', '#list', '#ed'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().left))`);
ok('at 1200px the tag list, the list and the editor sit side by side', cols[0] < cols[1] && cols[1] < cols[2], cols.join());
eq('CodeMirror is not loaded while only the list is shown',
  await ev(`performance.getEntriesByType('resource').some(e => e.name.includes('codemirror'))`), false);
await shoot('zettelkasten-list-1200');

// The list's edge is dragged wider; the `<` and Ctrl+B fold both columns away and back.
const listW = () => ev(`Math.round(document.querySelector('#list').getBoundingClientRect().width)`);
const w0 = await listW();
const [gx, gy] = await centre(`document.querySelector('#grip-list')`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: gx, y: gy, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: gx + 100, y: gy, button: 'left', buttons: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: gx + 100, y: gy, button: 'left', clickCount: 1 });
await sleep(150);
eq('dragging the list\'s edge widens it', await listW() - w0, 100);
const folded = () => ev(`['#tagside', '#list'].map(s => getComputedStyle(document.querySelector(s)).display)
  .concat(Math.round(document.querySelector('#ed').getBoundingClientRect().left))`);
const box = sel => ev(`(() => { const n = document.querySelector(${JSON.stringify(sel)});
  if (getComputedStyle(n).display === 'none') return null;
  const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.bottom)]; })()`);
ok('the tag list\'s edge is drawn without hovering',
  await ev(`getComputedStyle(document.querySelector('#grip-tags')).backgroundImage !== 'none'`));
const tagRight = await ev(`Math.round(document.querySelector('#tagside').getBoundingClientRect().right)`);
await click('#fold');
const f1 = await folded();
eq('the list\'s < hides the list alone, the editor moving up to the tag list', [f1[0] !== 'none', f1[1], f1[2]], [true, 'none', tagRight]);
const [ft, fl] = [await box('#fold-tags'), await box('#fold')];
ok('its > sits under the tag list\'s <, on the same edge', ft && fl && fl[1] >= ft[2] && Math.abs(fl[0] - ft[0]) < 2, JSON.stringify([ft, fl]));
await click('#fold-tags');
eq('with both folded the editor takes the width', await folded(), ['none', 'none', 0]);
eq('and there is one >', [await box('#fold-tags'), !!(await box('#fold'))], [null, true]);
await open();
eq('which stays folded after a reload', (await folded()).slice(0, 2), ['none', 'none']);
await click('#fold');
const f2 = await folded();
ok('the one > brings both back', f2[0] !== 'none' && f2[1] !== 'none', f2.join());
await click('#fold-tags');
const f3 = await folded();
eq('the tag list\'s < hides it alone, the list moving to the left edge',
  [f3[0], f3[1] !== 'none', await ev(`Math.round(document.querySelector('#list').getBoundingClientRect().left)`)], ['none', true, 0]);
await key('b', CTRL);
eq('Ctrl+B folds both while either shows', (await folded()).slice(0, 2), ['none', 'none']);
await key('b', CTRL);
const unfolded = await folded();
ok('and brings both back once both are folded', unfolded[0] !== 'none' && unfolded[1] !== 'none' && unfolded[2] > 0, unfolded.join());
eq('at the width they were dragged to', await listW() - w0, 100);
await ev(`(async () => { const { setKV } = await import('/shared/store.js'); await setKV('zettelkasten.layout', { folded: true }); })()`);
await open();
eq('a layout kept from before folds both', (await folded()).slice(0, 2), ['none', 'none']);
await click('#fold');
await open();
ok('and unfolded stays so', !(await folded()).slice(0, 2).includes('none'));
await ev(`(async () => { const { setKV } = await import('/shared/store.js'); await setKV('zettelkasten.layout', null); })()`);
await open();

for (const scheme of ['light', 'dark']) {
  for (const width of [320, 360]) {
    await viewport(width, scheme);
    await open();
    const head = await ev(`(() => {
      const bs = [...document.querySelectorAll('.topbar .nav')];
      return { n: bs.length, rows: new Set(bs.map(b => Math.round(b.getBoundingClientRect().top))).size,
        tags: getComputedStyle(document.querySelector('#tagside')).display,
        ed: getComputedStyle(document.querySelector('#ed')).display,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()`);
    eq(`${scheme} ${width}px: the header is six buttons in one row`, [head.n, head.rows], [6, 1]);
    eq(`${scheme} ${width}px: only the list shows`, [head.tags, head.ed], ['none', 'none']);
    eq(`${scheme} ${width}px: nothing scrolls sideways`, head.over, 0);
    await shoot(`zettelkasten-list-${scheme}-${width}`);
  }
}

// ---- 2. tabs -----------------------------------------------------------------------------------

await viewport(1200);
await open();
await mouse(card('One idea per slip'));
eq('a single click opens an italic preview tab', await tabs(), ['~*One idea per slip']);
ok('CodeMirror is loaded once a zettel is open',
  await ev(`performance.getEntriesByType('resource').some(e => e.name.includes('codemirror'))`));
const styled = await ev(`(() => { const e = document.querySelector('#ed .cm-editor');
  return { display: getComputedStyle(e).display, sheets: document.adoptedStyleSheets.length, errs: __errs }; })()`);
eq('the editor is styled under the real CSP, with no violation', styled, { display: 'flex', sheets: 1, errs: [] });
await mouse(card('Loose idea'));
eq('a second single click replaces the preview', await tabs(), ['~*Loose idea']);
await mouse(card('Reading list'), 2);
eq('a double click keeps it', await tabs(), ['*Reading list']);
const img = await ev(`(() => { const i = document.querySelector('#ed img.md-img');
  return i ? i.src.slice(0, 5) + ':' + i.complete : null; })()`);
eq('the fixture\'s image is drawn from the mirror', img, 'blob::true');
await mouse(card('Loose idea'));
eq('a later single click leaves a kept tab alone', await tabs(), ['Reading list', '~*Loose idea']);
await cursor(-1);
await type(' more');
eq('typing in a preview keeps it', await tabs(), ['Reading list', '*Loose idea']);
await mouse(card('Reading list'));
eq('a card already open focuses its tab', await tabs(), ['*Reading list', 'Loose idea']);
await shoot('zettelkasten-tabs-1200');

await click('#ed .ztab:nth-child(2) .ztab-x');
await sleep(150);
ok('closing an edited tab asks first', await shown('#ask'));
await click('#ask-keep');
await sleep(100);
eq('keep editing keeps it', (await tabs()).length, 2);
await ev(`(async () => { const { setPref } = await import('/shared/prefs.js'); await setPref('confirmDiscard', false); })()`);
await open();
await click('#ed .ztab:nth-child(2) .ztab-x');
await sleep(200);
ok('and does not once confirm discard is off', !(await shown('#ask')) && (await tabs()).length === 1);
await ev(`(async () => { const { setPref } = await import('/shared/prefs.js'); await setPref('confirmDiscard', true); })()`);
await click('#ed .ztab .ztab-x');
await sleep(200);

// ---- 2b. panes ---------------------------------------------------------------------------------

await fresh();
const panes = () => ev(`[...document.querySelectorAll('#ed .zgroup')].map(g => g.dataset.g + (g.classList.contains('active') ? '*' : '')
  + ':' + [...g.querySelectorAll('.ztab')].map(t => (t.classList.contains('on') ? '*' : '') + t.querySelector('.ztab-name').textContent).join('|'))`);
const pane = g => `document.querySelector('#ed .zgroup[data-g="${g}"] .zpanes')`;
const tabEl = t => `[...document.querySelectorAll('#ed .ztab')].find(x => x.querySelector('.ztab-name').textContent === ${JSON.stringify(t)})`;
const pressed = () => ev(`[...document.querySelectorAll('#ed .zsplit')].map(b => b.getAttribute('aria-pressed'))`);
const at = g => ev(`(() => { const r = document.querySelector('#ed .zgroup[data-g="${g}"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })()`);
const drag = (from, to) => ev(`(() => { const dt = new DataTransfer(), f = ${from}, t = ${to};
  f.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
  t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  f.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true })); })()`);
eq('one pane, its tab bar holding the two split toggles, off', [await panes(), await pressed()], [['0*:'], ['false', 'false']]);
await mouse(card('One idea per slip'), 2);
await click('#ed .zsplit[aria-label="Split right"]');
await sleep(200);
eq('Split right makes an empty pane beside it', [await panes(), await pressed()],
  [['0*:*One idea per slip', '1:'], ['true', 'false']]);
const [p0, p1] = [await at(0), await at(1)];
ok('to its right', p1[0] > p0[0] && p1[1] === p0[1], JSON.stringify([p0, p1]));
await mouse(pane(1));
await mouse(card('Loose idea'), 2);
eq('a card opens in the pane last worked in', await panes(), ['0:*One idea per slip', '1*:*Loose idea']);
await mouse(card('One idea per slip'));
eq('a zettel open in another pane is focused there, not opened twice', await panes(), ['0*:*One idea per slip', '1:*Loose idea']);
await click('#ed .zsplit[aria-label="Split down"]');
await sleep(200);
eq('Split down too makes four', (await panes()).map(p => p.split(':')[0].replace('*', '')), ['0', '1', '2', '3']);
const [r0, r2] = [await at(0), await at(2)];
ok('the third under the first', r2[1] > r0[1] && r2[0] === r0[0], JSON.stringify([r0, r2]));
await shoot('zettelkasten-panes-1200');

await drag(tabEl('Loose idea'), pane(2));
await sleep(400);
eq('a tab dragged onto another pane moves there', await panes(), ['0:*One idea per slip', '1:', '2*:*Loose idea', '3:']);
ok('its editor with it', await ev(`!!document.querySelector('#ed .zgroup[data-g="2"] .cm-content')`));
await mouse(card('Reading list'), 2);
eq('and the pane is the one opening goes to', (await panes())[2], '2*:Loose idea|*Reading list');
await drag(tabEl('Reading list'), tabEl('Loose idea'));
await sleep(300);
eq('dropped on a tab in its own bar, a tab goes before it', (await panes())[2], '2*:*Reading list|Loose idea');
await mouse(card('Hand title'));
await drag(tabEl('Hand title'), pane(3));
await sleep(300);
eq('a preview dragged to another pane is kept there', await ev(`${tabEl('Hand title')}.classList.contains('preview')`), false);
const all = await panes();
await open();
await sleep(800);
eq('the split and every pane\'s tabs outlive a reload', await panes(), all);

const V2 = `document.querySelector('#ed .zgroup[data-g="2"] .cm-content').cmTile.root.view`;
await ev(`(() => { const v = ${V2}; v.dispatch({ changes: { from: v.state.doc.length, insert: ' changed' } }); })()`);
await sleep(200);
await click('#ed .zsplit[aria-label="Split down"]');
await sleep(150);
ok('switching a split off with changes in its panes asks first', await shown('#ask'));
await click('#ask-keep');
await sleep(150);
eq('keep editing leaves the split', (await panes()).length, 4);
await click('#ed .zsplit[aria-label="Split down"]');
await sleep(150);
await click('#ask-discard');
await sleep(300);
eq('discard closes the bottom panes and their tabs', await panes(), ['0*:*One idea per slip', '1:']);
await click('#ed .zsplit[aria-label="Split right"]');
await sleep(300);
eq('and Split right off leaves one pane', await panes(), ['0*:*One idea per slip']);

// ---- 2c. a tab's right-click menu -----------------------------------------------------------------

await fresh();
for (const t of ['One idea per slip', 'Loose idea', 'Reading list']) await mouse(card(t), 2);
for (const t of ['Loose idea', 'Reading list']) { await mouse(card(t)); await cursor(-1); await type(' x'); }
const menu = async t => {
  await ev(`(() => { const r = ${tabEl(t)}.getBoundingClientRect();
    ${tabEl(t)}.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 }));
    ${tabEl(t)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
  await sleep(150);
};
const item = text => `[...document.querySelectorAll('#tabmenu .mrow')].find(b => b.textContent === ${JSON.stringify(text)}).click()`;
await menu('One idea per slip');
eq('right-clicking a tab offers close, close others and close all',
  await ev(`[...document.querySelectorAll('#tabmenu .mrow')].map(b => b.textContent)`), ['close', 'close others', 'close all']);
await key('Escape');
ok('Escape closes it', !(await shown('#tabmenu')));
await menu('One idea per slip');
await ev(item('close others'));
await sleep(150);
eq('close others with changes in two asks once, for both', [await shown('#ask'), await ev(`document.querySelector('#ask .ask-q').textContent`)],
  [true, 'Discard the changes in 2 zettels?']);
await click('#ask-keep');
await sleep(150);
eq('keep editing closes none of them', (await tabs()).length, 3);
await menu('One idea per slip');
await ev(item('close others'));
await sleep(150);
await click('#ask-discard');
await sleep(300);
eq('discard closes the others', await tabs(), ['*One idea per slip']);
await mouse(card('Hand title'), 2);
await click('#ed .zsplit[aria-label="Split right"]');
await sleep(200);
await mouse(pane(1));
await mouse(card('Loose idea'), 2);
await menu('Loose idea');
await ev(item('close all'));
await sleep(300);
eq('close all closes only the tabs of its pane', await panes(), ['0:One idea per slip|*Hand title', '1*:']);
await menu('Hand title');
await ev(item('close'));
await sleep(300);
eq('close closes that tab', await panes(), ['0*:*One idea per slip', '1:']);
await click('#ed .zsplit[aria-label="Split right"]');
await sleep(200);

// ---- 3. saving ---------------------------------------------------------------------------------

await fresh();
await mouse(card('Loose idea'), 2);
eq('a zettel opens with no disk', await disk(), 'none');
const before = await fileOf('202612020900-u1u1');
await cursor(-1);
await type('\nA second line.');
eq('an edit shows the disk', await disk(), 'on');
await click('#ed .zbar [aria-label="Save"]');
await sleep(400);
const after = await fileOf('202612020900-u1u1');
ok('the disk writes the file', after.text.includes('A second line.'));
ok('with the same created and a newer updated', after.text.includes('created: 2026-12-02T09:00:00Z')
  && !after.text.includes('updated: 2026-12-02T09:10:00Z'), after.text.slice(0, 120));
ok('keeping a key it does not own and writing no title key', after.text.includes('source: phone')
  && !/^title:/m.test(after.text));
eq('and the tab stays open', await tabs(), ['*Loose idea']);
eq('with no disk', await disk(), 'none');
await cursor(-1);
await type(' Saved by key.');
await key('s', CTRL);
ok('Ctrl+S saves too', (await fileOf('202612020900-u1u1')).text.includes('Saved by key.'));
eq('and leaves the tab open', await tabs(), ['*Loose idea']);
eq('the queue holds the base the edit was made against', (await queue()).at(-1).baseOid, before.oid);

await click('#new-btn');
await sleep(600);
eq('+ opens # with the cursor after it', [await text(),
  await ev(`${V}.state.selection.main.head`)], ['# ', 2]);
eq('its disk is disabled until line 1 is a heading', await disk(), 'disabled');
await type('Fresh thought');
eq('and enabled once it is', await disk(), 'on');
await click('#ed .zbar [aria-label="Save"]');
await sleep(400);
const made = (await files()).find(f => f.text?.includes('# Fresh thought'));
ok('a new zettel is written under zettelkasten/YYYY/MM/<id>.md',
  /^zettelkasten\/\d{4}\/\d\d\/\d{12}-[a-z0-9]{4}\.md$/.test(made?.path), made?.path);
const cu = made.text.match(/created: (\S+)\nupdated: (\S+)/);
ok('with created equal to updated', cu && cu[1] === cu[2], made.text.slice(0, 80));
await ev(`(() => { const v = ${V}; v.focus(); v.dispatch({ changes: { from: 0, to: 2, insert: '' } }); })()`);
await sleep(150);
eq('removing the heading from line 1 disables the disk again', await disk(), 'disabled');
await ev(`window.confirm = () => true`);
await click('#ed .zbar [aria-label="Delete"]');
await sleep(400);
ok('the trashcan deletes the file', !(await files()).some(f => f.path === made.path));
ok('and closes the tab', !(await tabs()).some(t => t.includes('Fresh')));

// ---- 4. links and the editor -------------------------------------------------------------------

await fresh();
await mouse(card('How a slip-box grows'), 2);
await cursor(0);
const prev = await ev(`(() => { const lines = [...document.querySelectorAll('#ed .cm-line')];
  const l = lines.find(l => l.textContent.includes('From links'));
  return { z: l.querySelector('.md-z')?.textContent, broken: !!l.querySelector('.md-z.broken'),
    a: lines.find(l => l.querySelector('a.md-a'))?.querySelector('a').textContent,
    raw: lines[0].textContent }; })()`);
eq('away from the cursor a [[link]] reads as its title and a link as its words',
  [prev.z, prev.broken, prev.a], ['One idea per slip', true, 'Zettlr']);
eq('the line holding the cursor is the raw markdown', prev.raw, '# How a slip-box grows');
const linkLine = await ev(`${V}.state.doc.toString().indexOf('From links')`);
await cursor(linkLine);
ok('with the cursor in it, [[id]] is raw',
  (await ev(`[...document.querySelectorAll('#ed .cm-line')].find(l => l.textContent.includes('From links')).textContent`))
    .includes(`[[${AB}]]`));
await cursor(0);
await mouse(`[...document.querySelectorAll('#ed .md-z')].find(z => !z.classList.contains('broken'))`, 1, CTRL);
eq('Ctrl+click opens the target, in another month folder, as a preview', await tabs(),
  ['How a slip-box grows', '~*One idea per slip']);
await click('#ed .ztab:nth-child(1) .ztab-name');
await sleep(300);
await cursor(0);
await mouse(`document.querySelector('#ed .md-z.broken')`, 1, CTRL);
eq('a missing id opens nothing', (await tabs()).length, 2);

eq('the open zettel lists its backlinks, none here', await ev(`document.querySelectorAll('#ed .zback-row').length`), 0);
await click('#ed .ztab:nth-child(2) .ztab-name');
await sleep(300);
eq('a linked zettel lists who links to it, newest first',
  await ev(`[...document.querySelectorAll('#ed .zback-row')].map(b => b.textContent)`),
  ['How a slip-box grows', 'Reading list']);
await click('#ed .zback-row:nth-of-type(2)');
await sleep(300);
eq('a backlink opens as a preview', await tabs(), ['How a slip-box grows', '~*Reading list']);

// [[ suggestions, in the kept tab.
await click('#ed .ztab:nth-child(1) .ztab-name');
await sleep(300);
await cursor(-1);
await type('\n[[');
await sleep(300);
const sugg = () => ev(`[...document.querySelectorAll('.cm-tooltip-autocomplete li')].map(l => l.textContent)`);
eq('[[ lists the most recently updated zettels, the open one left out', await sugg(),
  ['Loose idea', 'Reading list', 'One idea per slip', 'Hand title']);
const query = async q => {
  await ev(`(() => { const v = ${V}; const d = v.state.doc.toString(); const i = d.lastIndexOf('[[') + 2;
    v.dispatch({ changes: { from: i, to: d.length, insert: '' }, selection: { anchor: i } }); })()`);
  await type(q);
  await sleep(200);
};
await query('slip');
eq('typing narrows by title', await sugg(), ['One idea per slip']);
await query('written');
eq('a word only in a body finds nothing', await sugg(), []);
await query('one');
await key('Enter');
ok('Enter inserts [[id]]', (await text()).endsWith(`[[${AB}]]`), JSON.stringify((await text()).slice(-30)));
await type('\n[[202612020900-u1u1]]');
await key('Escape');
await mouse(card('Loose idea'));
eq('an unsaved link adds no backlink', await ev(`document.querySelectorAll('#ed .zback-row').length`), 0);
await click('#ed .ztab:nth-child(1) .ztab-name');
await sleep(300);

// Ctrl+K, with the clipboard stubbed.
const clip = v => ev(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: ${v} } })`);
const end = async () => { await cursor(-1); };
await end();
await type('\nsee here');
await ev(`(() => { const v = ${V}; const n = v.state.doc.length; v.dispatch({ selection: { anchor: n - 4, head: n } }); })()`);
await clip(`async () => 'https://example.org/x'`);
await key('k', CTRL);
ok('Ctrl+K with a selection and a URL writes [sel](url)', (await text()).endsWith('see [here](https://example.org/x)'));
await type('\nwords');
await ev(`(() => { const v = ${V}; const n = v.state.doc.length; v.dispatch({ selection: { anchor: n - 5, head: n } }); })()`);
await clip(`async () => 'not a url'`);
await key('k', CTRL);
const head = await ev(`${V}.state.selection.main.head`);
ok('with no URL it writes [sel]() and waits in the parentheses', (await text()).endsWith('[words]()')
  && head === (await text()).length - 1);
await clip(`async () => { throw new DOMException('denied', 'NotAllowedError'); }`);
await cursor(-1);
await key('Enter');
await key('k', CTRL);
ok('a refused clipboard does the same', (await text()).endsWith('[]()'), JSON.stringify((await text()).slice(-30)));

await key('f', CTRL);
ok('Ctrl+F opens the find panel', await ev(`!!document.querySelector('#ed .cm-search')`));
await key('Escape');
await key('h', CTRL);
eq('Ctrl+H opens it with the replace field focused', await ev(`document.activeElement.name`), 'replace');
await ev(`(() => { const p = document.querySelector('#ed .cm-search');
  const set = (n, v) => { const i = p.querySelector('[name=' + n + ']'); i.value = v; i.dispatchEvent(new Event('change')); i.dispatchEvent(new Event('keyup')); };
  set('search', 'slip-box'); set('replace', 'box of slips');
  p.querySelector('[name=replaceAll]').click(); })()`);
await sleep(200);
ok('replacing all rewrites the text', (await text()).startsWith('# How a box of slips grows'), (await text()).slice(0, 40));
await key('Escape');
await ev(`document.activeElement.blur(); document.body.focus(); window.__prevented = null;
  addEventListener('keydown', e => { if (e.key === 'f') window.__prevented = e.defaultPrevented; }, { once: true })`);
await key('f', CTRL);
eq('outside the editor Ctrl+F is the browser\'s', await ev(`window.__prevented`), false);

// A [[link]] keeps its brackets around the title, in its own colour.
await cursor(0);
eq('a [[link]] shows its brackets, in teal on the light theme', await ev(`(() => {
  const z = document.querySelector('#ed .md-z:not(.broken)');
  return [getComputedStyle(z, '::before').content, getComputedStyle(z, '::after').content, getComputedStyle(z).color]; })()`),
  ['"[["', '"]]"', 'rgb(14, 116, 144)']);

// Bullets continue on Enter, at their indent, and an empty one ends the list.
await cursor(-1);
await type('\n- one');
await key('Enter');
ok('Enter on a bullet starts the next', (await text()).endsWith('- one\n- '), JSON.stringify((await text()).slice(-12)));
await type('two');
await key('Enter');
await key('Enter');
ok('Enter on an empty bullet takes the - away', (await text()).endsWith('- two\n'), JSON.stringify((await text()).slice(-12)));
await type('  - sub');
await key('Enter');
ok('an indented bullet continues at its indent', (await text()).endsWith('  - sub\n  - '), JSON.stringify((await text()).slice(-14)));
await key('Enter');

// A fenced code block: mono, nothing rendered in it, its fences folded while the cursor is away.
await type('```python\nimport pandas as pd\n# a comment, not a heading [x](y)\n- not a bullet');
await key('Enter');
ok('in a code block Enter does not continue a bullet', (await text()).endsWith('- not a bullet\n'), JSON.stringify((await text()).slice(-20)));
await type('def f():');
await key('Enter');
await key('Tab');
await type('return 1');
await key('Enter');
ok('Tab indents by four spaces, and Enter keeps the indent', (await text()).endsWith('def f():\n    return 1\n    '),
  JSON.stringify((await text()).slice(-30)));
await type('[[');
await sleep(300);
eq('and [[ suggests nothing', await sugg(), []);
await ev(`(() => { const v = ${V}; const n = v.state.doc.length; v.dispatch({ changes: { from: n - 6, to: n, insert: '\\x60\\x60\\x60\\nafter' } }); })()`);
await sleep(150);
await cursor(-1);
const code = () => ev(`[...document.querySelectorAll('#ed .cm-line')].filter(l => l.classList.contains('cm-code'))
  .map(l => (l.classList.contains('cm-fence') ? 'F:' : '') + l.textContent)`);
eq('away from it, the fences fold, the opening one naming its language', await code(),
  ['F:python', 'import pandas as pd', '# a comment, not a heading [x](y)', '- not a bullet', 'def f():', '    return 1', 'F:']);
eq('in mono', await ev(`getComputedStyle(document.querySelector('#ed .cm-code')).fontFamily.includes('monospace')`), true);
const inCode = await ev(`${V}.state.doc.toString().indexOf('import pandas')`);
await cursor(inCode);
eq('with the cursor in it, the fences are raw', (await code()).filter(l => l.includes('`')), ['```python', '```']);
await cursor(-1);
await shoot('zettelkasten-editor-1200');

// ---- 5. images and the camera -------------------------------------------------------------------

await click('#ed .ztab:nth-child(1) .ztab-x');
await sleep(200);
if (await shown('#ask')) { await click('#ask-discard'); await sleep(200); }
await click('#ed .ztab .ztab-x');
await sleep(200);
const q0 = (await queue()).length;
await fresh();
await mouse(card('Loose idea'), 2);
await cursor(-1);
await type('\n');
await ev(`(async () => { const f = ${MAKE(1600, 1200)}; const dt = new DataTransfer(); dt.items.add(f);
  document.querySelector('#ed .cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
await sleep(800);
ok('pasting an image opens the image popup', await shown('#imgpop'));
eq('with 800 px and 70 preselected', await ev(`[...document.querySelectorAll('#imgpop .seg .on')].map(b => b.textContent)`), ['800', '70']);
eq('and the height following the ratio', await ev(`[...document.querySelectorAll('#imgpop .imgnum')].map(i => i.value)`), ['800', '600']);
await ev(`(() => { const i = document.querySelectorAll('#imgpop .imgnum')[1]; i.value = '300'; i.dispatchEvent(new Event('change')); })()`);
await sleep(500);
eq('typing a height sets the width', await ev(`[...document.querySelectorAll('#imgpop .imgnum')].map(i => i.value)`), ['400', '300']);
await shoot('zettelkasten-image-popup');
await click('#imgpop [aria-label="Close"]');
await sleep(300);
ok('its x inserts nothing', !(await text()).includes('!['));
await ev(`(async () => { const f = ${MAKE(400, 300)}; const dt = new DataTransfer(); dt.items.add(f);
  document.querySelector('#ed .cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
await sleep(800);
eq('a 400px image is not enlarged', await ev(`document.querySelector('#imgpop .imgnum').value`), '400');
await click('#imgpop [aria-label="Insert image"]');
await sleep(500);
const ins = (await text()).match(/!\[\]\(\.\.\/\.\.\/imgs\/([0-9a-f]{16})\.jpg\)/);
ok('the disk inserts ![](../../imgs/<16 hex>.jpg)', !!ins, (await text()).slice(-60));
eq('and queues nothing yet', (await queue()).length, q0);
await click('#ed .zbar [aria-label="Save"]');
await sleep(400);
const q1 = (await queue()).slice(q0).map(i => i.path);
eq('the save queues the image and the zettel together',
  q1, [`zettelkasten/imgs/${ins?.[1]}.jpg`, 'zettelkasten/2026/12/202612020900-u1u1.md']);
const q2 = (await queue()).length;
await cursor(-1);
await ev(`(async () => { const f = ${MAKE(300, 300)}; const dt = new DataTransfer(); dt.items.add(f);
  document.querySelector('#ed .cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
await sleep(800);
await click('#imgpop [aria-label="Insert image"]');
await sleep(400);
await ev(`window.confirm = () => true`);
await click('#ed .ztab .ztab-x');
await sleep(200);
if (await shown('#ask')) { await click('#ask-discard'); await sleep(200); }
eq('a discarded tab queues neither', (await queue()).length, q2);

eq('the camera takes any image and does not force the camera',
  await ev(`(() => { const i = document.querySelector('#camera-in'); return [i.accept, i.hasAttribute('capture')]; })()`),
  ['image/*', false]);
const camera = () => ev(`(async () => { const f = ${MAKE(500, 500)}; const dt = new DataTransfer(); dt.items.add(f);
  const i = document.querySelector('#camera-in'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
await camera();
await sleep(1200);
await click('#imgpop [aria-label="Insert image"]');
await sleep(500);
ok('with no tab open, the camera makes a new zettel holding # and the image',
  /^# \n\n!\[\]\(\.\.\/\.\.\/imgs\/[0-9a-f]{16}\.jpg\)$/.test(await text()), JSON.stringify(await text()));
await cursor(2);
await type('Photo');
await camera();
await sleep(1000);
await click('#imgpop [aria-label="Insert image"]');
await sleep(500);
ok('with a tab focused it goes in at the cursor', /^# Photo!\[\]/.test(await text()), JSON.stringify((await text()).slice(0, 30)));

// ---- 6. drafts kept ----------------------------------------------------------------------------

await click('#ed .ztab .ztab-x');
await sleep(200);
if (await shown('#ask')) { await click('#ask-discard'); await sleep(200); }
await fresh();
await mouse(card('One idea per slip'), 2);
await cursor(-1);
await type(' Kept draft.');
await mouse(card('Reading list'));
await cursor(-1);
await type(' Preview draft.');
await mouse(card('Hand title'));
await sleep(500);
const kept = await tabs();
await open();
await sleep(800);
eq('after a reload the tabs come back in order, the same one focused', await tabs(), kept);
eq('each with its draft', await text(), 'Some intro line\n\n# Hand title\n\nWritten by hand.\n');
await click('#ed .ztab:nth-child(1) .ztab-name');
await sleep(400);
ok('and its disk showing', (await text()).endsWith('Kept draft.') && await disk() === 'on');
await click('#ed .zbar [aria-label="Save"]');
await sleep(300);
await click('#ed .ztab:nth-child(2) .ztab-x');
await sleep(200);
if (await shown('#ask')) { await click('#ask-discard'); await sleep(200); }
await open();
await sleep(800);
const back = await kv('zettelkasten.tabs');
eq('a saved and a discarded draft are gone after a reload', back.tabs.map(t => !!t.draft), [false, false]);

// A draft whose file another device has since changed: restored as typed, and saved against the
// oid it was made on, which the drain then meets as a conflict.
await click('#ed .ztab:nth-child(1) .ztab-name');
await sleep(300);
await cursor(-1);
await type(' Mine.');
await sleep(500);
const base = (await fileOf(AB)).oid;
await ev(`(async () => {
  const db = await new Promise(res => { const r = indexedDB.open('mine', 1); r.onsuccess = () => res(r.result); });
  const t = db.transaction('files', 'readwrite'), s = t.objectStore('files');
  const q = s.get('zettelkasten/2026/11/${AB}.md');
  q.onsuccess = () => s.put({ ...q.result, text: q.result.text + 'Theirs.\\n', oid: 'theirs' });
  await new Promise(res => { t.oncomplete = res; });
})()`);
await open();
await sleep(800);
await click('#ed .ztab:nth-child(1) .ztab-name');
await sleep(300);
ok('a draft whose file changed is restored as typed', (await text()).endsWith(' Mine.') && !(await text()).includes('Theirs.'));
await click('#ed .zbar [aria-label="Save"]');
await sleep(300);
eq('and its save is queued against the oid it was made on, not the newer one',
  (await queue()).filter(i => i.path.endsWith(`${AB}.md`)).at(-1).baseOid, base);

// ---- 7. search and tags -------------------------------------------------------------------------

await fresh();
await sleep(300);
await ev(`document.activeElement?.blur()`);
await key('f', CTRL | SHIFT);
ok('Ctrl+Shift+F opens the search from the list', await shown('#search-pop'));
await ev(`(() => { const i = document.querySelector('#search-pop input'); i.value = 'hand'; i.dispatchEvent(new Event('input')); })()`);
await sleep(300);
eq('a result is titled by its first heading',
  await ev(`[...document.querySelectorAll('#search-pop .hit-title')].map(n => n.textContent)`), ['Hand title']);
await click('#search-pop .hit');
await sleep(500);
ok('a result opens a preview tab and closes the search',
  (await tabs()).includes('~*Hand title') && !(await shown('#search-pop')), JSON.stringify(await tabs()));
await cursor(0);
await key('f', CTRL | SHIFT);
ok('and from the editor', await shown('#search-pop'));
await key('Escape');

const side = () => ev(`[...document.querySelectorAll('#tagside .ztag-row')].map(r => r.querySelector('.ztag').textContent
  + (r.classList.contains('on') ? '*' : '') + ':' + r.querySelectorAll('.ib').length)`);
eq('every tag has a + and a pen, untagged neither', await side(), ['#method:2', '#reading:2', 'untagged:0']);
const vis = () => ev(`getComputedStyle(document.querySelector('#tagside .ztag-row .ztag-add')).visibility`);
eq('hidden until hovered', await vis(), 'hidden');
const [hx, hy] = await centre(`document.querySelector('#tagside .ztag-row .ztag')`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hx, y: hy });
await sleep(100);
eq('shown on hover', await vis(), 'visible');
await click('#tagside .ztag[data-tag="reading"]');
await sleep(200);
eq('clicking a tag narrows the list', await titles(), ['How a slip-box grows', 'Reading list']);
eq('and ticks it in the filter', await ev(`document.querySelector('#filter-btn .fcount')?.textContent`), '1');
const count = () => ev(`document.querySelector('#filter-btn .fcount')?.textContent ?? '0'`);
await click('#tagside .ztag[data-tag="method"]');
await sleep(200);
eq('clicking another shows that one alone', [await side(), await count()], [['#method*:2', '#reading:2', 'untagged:0'], '1']);
await mouse(`document.querySelector('#tagside .ztag[data-tag="reading"]')`, 1, CTRL);
eq('Ctrl+click adds one', [await side(), await count()], [['#method*:2', '#reading*:2', 'untagged:0'], '2']);
await click('#tagside .ztag[data-tag="reading"]');
await sleep(200);
eq('a click with several on leaves it alone', [await side(), await count()], [['#method:2', '#reading*:2', 'untagged:0'], '1']);
await click('#tagside .ztag[data-tag="reading"]');
await sleep(200);
eq('a second click on it shows everything', [await count(), (await titles()).length], ['0', 5]);
await click('#tagside .ztag[data-tag="reading"]');
await sleep(200);
const nt = (await tabs()).length;
await click('#tagside .ztag-row:nth-child(2) .ztag-add');
await sleep(600);
ok('the + opens a new zettel carrying the tag', (await tabs()).length === nt + 1
  && await ev(`document.querySelector('#ed .ztagrow').textContent`) === '#reading');
await click('#ed .ztab:last-child .ztab-x');
await sleep(200);

const q3 = (await queue()).length;
const updatedOf = async id => (await fileOf(id)).text.match(/updated: (\S+)/)[1];
const k3Updated = await updatedOf(K3);
await ev(`window.prompt = () => 'Method'`);
await click('#tagside .ztag-row:nth-child(2) .ztag-pen');
await sleep(600);
const q4 = (await queue()).slice(q3);
eq('renaming a tag rewrites every zettel carrying it, together', q4.map(i => i.path.split('/').pop()).sort(),
  [`${C7}.md`, `${K3}.md`]);
ok('merging with a tag already there', (await fileOf(K3)).text.includes('tags:\n  - method\n---'), (await fileOf(K3)).text.slice(0, 120));
eq('leaving updated as it was', await updatedOf(K3), k3Updated);
eq('and the tag stays ticked under its new name', await side(), ['#method*:2', 'untagged:0']);

// ---- the editor's width and its scrollbar ------------------------------------------------------

// The text sits 0.8rem (13 px) inside its pane at every width, and stops at 80rem, centred.
const edges = () => ev(`(() => { const e = [...document.querySelectorAll('#ed .cm-editor')].find(c => c.getClientRects().length);
  const p = e.closest('.zpanes'), r = p.getBoundingClientRect(), t = e.getBoundingClientRect(), h = e.closest('.zhold').getBoundingClientRect();
  return { edges: [Math.round(t.left - r.left), Math.round(r.left + p.clientWidth - t.right)],
    hold: Math.round(h.width), gaps: [Math.round(h.left - r.left), Math.round(r.left + p.clientWidth - h.right)] }; })()`);
for (const w of [1200, 360]) {
  await viewport(w);
  await fresh();
  await mouse(`document.querySelector('.zcard')`);
  await sleep(500);
  eq(`at ${w} px the text is 0.8rem inside its pane on both sides`, (await edges()).edges, [13, 13]);
}
await viewport(1920);
await fresh();
await mouse(`document.querySelector('.zcard')`);
await key('b', CTRL);
await sleep(300);
const wide = await edges();
eq('at 1920 px with both columns folded it is 80rem wide and centred',
  [wide.hold, Math.abs(wide.gaps[0] - wide.gaps[1]) <= 1], [1280, true]);
await key('b', CTRL);
// The harness hides scrollbars, so the rules are read rather than the bar.
eq('the editor\'s scrollbar is a 4 px line in --link, and the list has none', await ev(`(() => {
  const rules = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } });
  const r = sel => rules.find(x => x.selectorText === sel)?.style;
  return [r('.zpanes::-webkit-scrollbar')?.width, r('.zpanes::-webkit-scrollbar-thumb')?.background,
    getComputedStyle(document.querySelector('.zlist')).scrollbarWidth]; })()`), ['4px', 'var(--link)', 'none']);

eq('no error, rejection or CSP violation in any of it', await ev(`__errs`), []);

report('zettelkasten');
