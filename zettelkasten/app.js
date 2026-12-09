// Zettelkasten: the header, the tag list, the zettel list, and the open zettels as tabs. It looks
// like notes on purpose and imports nothing from it. What is shared - the sync, the search, the
// renderer, the prefs, the icons and overlays, the header's dock - is in ../shared/; the editor is
// this app's own, in ./editor.js, loaded only once a zettel is opened.
import { getConfig, getKV, setKV, allFiles } from '../shared/store.js';
import { createSync, renderLogs } from '../shared/sync.js';
import { openSearch, refreshSearch } from '../shared/search.js';
import { loadPrefs, applyTheme, setPref, THEMES, DATE_FORMATS } from '../shared/prefs.js';
import {
  $, el, icon, iconBtn, addIcons, openPop, openRowPop, openCentred, closePops, registerPops,
  row, choose, toggle, phone
} from '../shared/ui.js';
import { dockable } from '../shared/drag.js';
import {
  ROOT, loadZettels, byId, backlinks, allTags, shows, tagOf, titleLine, saveZettel, deleteZettel,
  writeRename
} from './data.js';

addIcons({
  tag: { d: 'M2.6 2.6h5.2l5.6 5.6-5.2 5.2-5.6-5.6zM5.4 5.4h.01', stroke: 1.4 },
  camera: { d: 'M2.4 5.2h2.6l1.2-1.8h3.6l1.2 1.8h2.6v7.4H2.4zM8 6.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z', stroke: 1.3 }
});

const IMGS = `${ROOT}/imgs`;
const S = { zettels: [], byId: new Map(), prefs: {}, ticked: new Set() };

// ---- images ----------------------------------------------------------------------------------
// An object URL per image the mirror holds, made once; and the ones pasted into an unsaved draft,
// which are not in the mirror until the save.

const urls = new Map();

async function loadImages() {
  for (const f of await allFiles(`${IMGS}/`))
    if (f.blob && !urls.has(f.path)) urls.set(f.path, URL.createObjectURL(f.blob));
}

const imageUrl = path => urls.get(path) ?? null;

function holdImage({ path, blob }) {
  if (!urls.has(path)) urls.set(path, URL.createObjectURL(blob));
}

// ---- the list ----------------------------------------------------------------------------------

const tagLine = tags => tags.map(t => `#${t}`).join(' ');

// Only the title, one line, so the list shows as many zettels as fit.
function card(z) {
  const c = el('article', 'zcard');
  c.tabIndex = 0;
  c.dataset.path = z.path;
  c.title = z.title;
  if (tabOf(z.path)) c.classList.add('open');
  c.append(el('h2', 'ztitle', z.title));
  // A single click is a preview, a double click keeps it.
  // The second click of a double click is told by its count, not by a dblclick event: the first
  // click redraws the list, and a dblclick needs both clicks on one element.
  c.addEventListener('click', e => openZettel(z, e.detail < 2));
  c.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === c) openZettel(z, false); });
  return c;
}

function renderList() {
  const shown = S.zettels.filter(z => shows(z, S.ticked));
  $('#list').replaceChildren(...(shown.length ? shown.map(card)
    : [el('p', 'empty', S.zettels.length ? 'No zettels match the filter' : 'No zettels yet — + makes one')]));
  $('#tagside').replaceChildren(...tagSide());
  renderFilter();
  refreshSearch();
}

function render() {
  renderList();
  renderTabs();
}

async function reload() {
  S.zettels = await loadZettels();
  S.byId = byId(S.zettels);
  await loadImages();
  // A tab follows its file: one with no changes takes the file as it now is; one with changes
  // keeps them, and adopts the new oid only when the text underneath is still what it opened.
  for (const t of tabs) {
    if (!t.path) continue;
    const z = S.zettels.find(x => x.path === t.path);
    if (!z) continue;
    const same = t.zettel && z.body === t.zettel.body && JSON.stringify(z.data) === JSON.stringify(t.zettel.data);
    if (!dirty(t)) { if (!same) setDraft(t, z); t.zettel = z; t.oid = z.oid; }
    else if (same) { t.zettel = z; t.oid = z.oid; }
  }
  render();
  for (const t of tabs) t.ed?.refresh();
}

// ---- tabs --------------------------------------------------------------------------------------
// Each tab: { key, path, zettel, oid, preview, draft: { tags, body }, clean, images, ed, pane }.
// At most one preview; editing it keeps it.

let tabs = [];
let focus = null;    // the focused tab's key

const snap = d => JSON.stringify([d.tags, d.body]);
// Changed since opened; a new zettel always has something to save, but asks before closing only
// once something was typed or ticked.
const changed = t => snap(t.draft) !== t.clean;
const dirty = t => !t.zettel || changed(t);
const tabOf = path => tabs.find(t => t.path === path);
const current = () => tabs.find(t => t.key === focus) ?? null;
let mint = 0;

function setDraft(t, z) {
  t.draft = { tags: [...(z?.tags ?? [])], body: z?.body ?? '# ' };
  t.clean = snap(t.draft);
  drop(t);
}

function openZettel(z, preview) {
  if (!z) return;
  let t = tabOf(z.path);
  if (t) { if (!preview) t.preview = false; }
  else {
    t = { key: `t${++mint}`, path: z.path, zettel: z, oid: z.oid, preview, images: [] };
    setDraft(t, z);
    // The preview is replaced in its place. It is never one with changes: editing one keeps it.
    const old = preview ? tabs.findIndex(x => x.preview) : -1;
    if (old >= 0) { drop(tabs[old]); tabs[old] = t; } else tabs.push(t);
  }
  show(t);
}

// A new zettel, kept; `tags` from the tag list's `+`.
function newZettel(tags = [], then) {
  const t = { key: `t${++mint}`, path: null, zettel: null, oid: null, preview: false, images: [] };
  setDraft(t, null);
  t.draft.tags = tags;
  t.clean = snap(t.draft);
  tabs.push(t);
  show(t, ed => { ed.titleCursor(); then?.(ed); });
}

function drop(t) {
  t.ed?.destroy();
  t.pane?.remove();
  t.ed = t.pane = t.mounting = null;
}

function show(t, then) {
  closePops();
  focus = t.key;
  render();
  keepNow();
  mount(t).then(ed => { if (ed && focus === t.key) (then ?? (e => e.focus()))(ed); });
}

function closeTab(t) {
  drop(t);
  const i = tabs.indexOf(t);
  tabs = tabs.filter(x => x !== t);
  // On a phone closing goes back to the list; on a desktop to the tab beside it.
  if (focus === t.key) focus = phone() ? null : (tabs[i] ?? tabs[i - 1])?.key ?? null;
  render();
  keepNow();
}

function askClose(t) {
  if (changed(t) && S.prefs.confirmDiscard) return ask(() => closeTab(t));
  closeTab(t);
}

// ---- the editor column -------------------------------------------------------------------------

let loading;
const editorModule = () => loading ||= import('./editor.js');

// Once per tab, however many callers ask at the same time.
const mount = t => t.mounting ||= mountNow(t);

async function mountNow(t) {
  const { createEditor } = await editorModule();
  if (!tabs.includes(t)) return null;
  t.pane = el('div', 'zpane');
  t.pane.dataset.key = t.key;
  t.ed = createEditor(t.pane, {
    text: t.draft.body,
    path: () => t.path ?? `${ROOT}/0000/00/new.md`,
    id: () => t.zettel?.id,
    byId: () => S.byId,
    image: imageUrl,
    imgs: IMGS,
    onChange: text => {
      const was = dirty(t);
      t.draft.body = text;
      if (t.preview) { t.preview = false; drawTabBar(); }
      if (was !== dirty(t)) drawTabBar();
      drawBar(t);
      keep();
    },
    onImage: img => { holdImage(img); t.images.push(img); keep(); },
    onOpen: id => openZettel(S.byId.get(id), true),
    onSave: () => save(t)
  });
  placePane(t);
  return t.ed;
}

function placePane(t) {
  const holder = $(`#panes .zhold[data-key="${t.key}"] .zedit`);
  if (holder && t.pane && t.pane.parentNode !== holder) holder.append(t.pane);
}

// The title line as typed; a hand-written file without one keeps the title it is listed by.
const tabName = t => titleLine(t.draft.body) || t.zettel?.title || 'Untitled';

function drawTabBar() {
  $('#tabs').replaceChildren(...tabs.map(t => {
    const b = el('div', `ztab${t.key === focus ? ' on' : ''}${t.preview ? ' preview' : ''}`);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(t.key === focus));
    b.dataset.key = t.key;
    const name = el('button', 'ztab-name', tabName(t));
    name.type = 'button';
    name.addEventListener('click', e => {
      if (e.detail >= 2 && t.preview) { t.preview = false; drawTabBar(); keep(); }
      else if (focus !== t.key) show(t);
    });
    const x = iconBtn('x', dirty(t) ? 'Close — unsaved changes' : 'Close', `ztab-x${dirty(t) ? ' dirty' : ''}`);
    x.addEventListener('click', () => askClose(t));
    b.append(name, x);
    return b;
  }));
}

// The row over the body: tags at the left, trashcan and disk at the right; on a phone the `x`.
function drawBar(t) {
  const bar = $(`#panes .zhold[data-key="${t.key}"] .zbar`);
  if (!bar) return;
  const tags = el('button', `ftap ztagrow${t.draft.tags.length ? '' : ' unset'}`,
    t.draft.tags.length ? tagLine(t.draft.tags) : 'Tags');
  tags.type = 'button';
  tags.addEventListener('click', () => toggleTags(t, tags));
  const kids = [icon('tag'), tags, el('span', 'spacer')];
  if (t.zettel) {
    const trash = iconBtn('trash', 'Delete', 'bad');
    trash.addEventListener('click', () => removeZettel(t));
    kids.push(trash);
  }
  if (dirty(t)) {
    const disk = iconBtn('disk', 'Save', 'save');
    disk.disabled = !titleLine(t.draft.body);
    disk.addEventListener('click', () => save(t));
    kids.push(disk);
  }
  const x = iconBtn('x', 'Close', 'zclose');
  x.addEventListener('click', () => askClose(t));
  kids.push(x);
  bar.replaceChildren(...kids);
  // The tab's name follows the title line as it is typed.
  const name = $(`#tabs .ztab[data-key="${t.key}"] .ztab-name`);
  if (name) name.textContent = tabName(t);
}

function backlinkList(t) {
  const from = t.zettel ? backlinks(S.zettels, t.zettel.id) : [];
  if (!from.length) return null;
  const sec = el('section', 'zback');
  sec.append(el('h3', '', 'Linked from'));
  for (const z of from) {
    const b = el('button', 'zback-row', z.title);
    b.type = 'button';
    b.addEventListener('click', () => openZettel(z, true));
    sec.append(b);
  }
  return sec;
}

function renderTabs() {
  document.body.classList.toggle('reading', !!current());
  drawTabBar();
  const t = current();
  if (!t) {
    $('#panes').replaceChildren(el('p', 'empty', tabs.length ? '' : 'Click a zettel to open it; double-click to keep it open.'));
    return;
  }
  const hold = el('div', 'zhold');
  hold.dataset.key = t.key;
  const edit = el('div', 'zedit');
  hold.append(el('div', 'zbar'), edit);
  const back = backlinkList(t);
  if (back) hold.append(back);
  $('#panes').replaceChildren(hold);
  drawBar(t);
  if (t.ed) placePane(t); else mount(t);
}

// ---- the tags row's popup ------------------------------------------------------------------------

let tagTab = null;

function toggleTags(t, anchor) {
  if (!$('#fpop').hidden) { $('#fpop').hidden = true; return; }
  tagTab = t;
  drawTags();
  openRowPop($('#fpop'), anchor);
}

function drawTags() {
  const t = tagTab;
  const known = [...new Set([...allTags(S.zettels), ...t.draft.tags])].sort();
  const boxes = known.map(tag => {
    const lab = el('label', 'glab');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = t.draft.tags.includes(tag);
    box.addEventListener('change', () => {
      t.draft.tags = box.checked ? [...t.draft.tags, tag] : t.draft.tags.filter(x => x !== tag);
      afterTags(t);
    });
    lab.append(box, el('span', '', `#${tag}`));
    return lab;
  });
  const add = el('input', 'tag-in');
  add.placeholder = 'new tag';
  add.setAttribute('aria-label', 'New tag');
  add.autocapitalize = 'off';
  add.enterKeyHint = 'done';
  add.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const tag = tagOf(add.value);
    if (tag && !t.draft.tags.includes(tag)) t.draft.tags = [...t.draft.tags, tag];
    afterTags(t);
    drawTags();
    $('#fpop-body .tag-in').focus();
  });
  const list = el('div', 'glist');
  list.append(...boxes);
  $('#fpop-body').replaceChildren(list, add);
}

function afterTags(t) {
  if (t.preview) t.preview = false;
  drawTabBar();
  drawBar(t);
  keep();
}

document.addEventListener('click', e => {
  if ($('#fpop').hidden || $('#fpop').contains(e.target)) return;
  if (e.target.closest('.ztagrow')) return;
  $('#fpop').hidden = true;
}, true);
$('#fpop-close').addEventListener('click', () => { $('#fpop').hidden = true; });

// ---- writing, and leaving ----------------------------------------------------------------------

async function save(t) {
  if (!dirty(t) || !titleLine(t.draft.body)) return;
  const fresh = !t.zettel;
  const title = titleLine(t.draft.body);
  const path = await saveZettel(t.zettel, { ...t.draft, oid: t.oid }, t.images);
  t.images = [];
  S.zettels = await loadZettels();
  S.byId = byId(S.zettels);
  const z = S.zettels.find(x => x.path === path);
  Object.assign(t, { path, zettel: z, oid: z.oid });
  t.draft.tags = [...z.tags];
  t.clean = snap(t.draft);
  render();
  for (const o of tabs) o.ed?.refresh();
  keepNow();
  sync.push(`zettelkasten: ${fresh ? 'new' : 'edit'} "${title}"`);
}

async function removeZettel(t) {
  if (!confirm(`Delete "${t.zettel.title}"?`)) return;
  const { path, title } = t.zettel;
  await deleteZettel(path);
  closeTab(t);
  await reload();
  sync.push(`zettelkasten: delete "${title}"`);
}

let pendingClose = null;

function ask(then) {
  pendingClose = then;
  $('#ask-never').checked = false;
  $('#ask').hidden = false;
}

$('#ask-keep').addEventListener('click', () => { $('#ask').hidden = true; pendingClose = null; });
$('#ask').addEventListener('click', e => { if (e.target === $('#ask')) { $('#ask').hidden = true; pendingClose = null; } });
$('#ask-discard').addEventListener('click', async () => {
  if ($('#ask-never').checked) {
    S.prefs.confirmDiscard = false;
    await setPref('confirmDiscard', false);
  }
  $('#ask').hidden = true;
  const then = pendingClose;
  pendingClose = null;
  then?.();
});

addEventListener('keydown', e => {
  // Ctrl+B folds the tag list and the list away, or brings both back once both are folded.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && !phone()) {
    e.preventDefault();
    const both = !(LAYOUT.noTags && LAYOUT.noList);
    fold(both, both);
    return;
  }
  // Ctrl+Shift+F searches every zettel, from anywhere in the app.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    search();
    return;
  }
  if (e.key !== 'Escape') return;
  if (!$('#ask').hidden) { $('#ask').hidden = true; pendingClose = null; }
  else if (!$('#fpop').hidden) $('#fpop').hidden = true;
  else closePops();
});

// ---- drafts kept on the device -------------------------------------------------------------------
// The open tabs, which is the preview and which is focused, and every unsaved draft, so a phone
// that killed the app in the background reopens it as it was. Never committed.

let keeping = null;

// Typing is kept a moment after it stops; opening, closing and saving at once, since a reload or
// a killed app may follow straight after.
function keep() {
  clearTimeout(keeping);
  keeping = setTimeout(keepNow, 300);
}

function keepNow() {
  clearTimeout(keeping);
  return setKV('zettelkasten.tabs', {
    focus,
    tabs: tabs.map(t => ({
      key: t.key, path: t.path, oid: t.oid, preview: t.preview,
      draft: dirty(t) ? t.draft : null, images: t.images.map(({ path, blob }) => ({ path, blob }))
    }))
  });
}

addEventListener('pagehide', keepNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepNow(); });

async function restore() {
  const kept = await getKV('zettelkasten.tabs');
  if (!kept?.tabs?.length) return;
  for (const k of kept.tabs) {
    const z = k.path ? S.zettels.find(x => x.path === k.path) : null;
    if (k.path && !z && !k.draft) continue;
    const t = { key: `t${++mint}`, path: z ? k.path : null, zettel: z, oid: z ? (k.draft ? k.oid : z.oid) : null,
      preview: !!k.preview, images: k.images ?? [] };
    setDraft(t, z);
    if (k.draft) t.draft = { tags: [...k.draft.tags], body: k.draft.body };
    for (const img of t.images) holdImage(img);
    tabs.push(t);
    if (k.key === kept.focus) focus = t.key;
  }
  focus ??= tabs.at(-1)?.key ?? null;
  // On a phone the list comes first: a kept tab waits behind it rather than covering it.
  if (phone()) focus = null;
  render();
}

// ---- the camera --------------------------------------------------------------------------------
// A photo or an image goes in at the cursor of the focused tab, or starts a new zettel.

$('#camera-btn').addEventListener('click', () => { closePops(); $('#camera-in').click(); });
$('#camera-in').addEventListener('change', async () => {
  const file = $('#camera-in').files[0];
  $('#camera-in').value = '';
  if (!file) return;
  const t = current();
  if (t) { (await mount(t))?.insertImage(file); return; }
  newZettel([], ed => {
    ed.view.dispatch({ changes: { from: ed.view.state.doc.length, insert: '\n\n' },
      selection: { anchor: ed.view.state.doc.length + 2 } });
    ed.insertImage(file);
  });
});

// ---- the filter and the tag list -----------------------------------------------------------------

const tagList = () => [...allTags(S.zettels).map(t => [t, `#${t}`]), ['', 'untagged']];

async function tick(t, on) {
  if (on) S.ticked.add(t); else S.ticked.delete(t);
  await setKV('zettelkasten.tags', [...S.ticked]);
  renderList();
}

// A click in the tag list shows that tag alone, as opening a folder, and a second click on it shows
// everything again; Ctrl+click adds or takes away one tag, as selecting several files.
async function pick(t, e) {
  if (e.ctrlKey || e.metaKey) return tick(t, !S.ticked.has(t));
  const alone = S.ticked.size === 1 && S.ticked.has(t);
  S.ticked = new Set(alone ? [] : [t]);
  await setKV('zettelkasten.tags', [...S.ticked]);
  renderList();
}

// A row per tag; hovering one shows a `+` for a new zettel with that tag and a pen to rename it.
function tagSide() {
  return tagList().map(([t, text]) => {
    const r = el('div', `ztag-row${S.ticked.has(t) ? ' on' : ''}`);
    const b = el('button', 'ztag', text);
    b.type = 'button';
    b.dataset.tag = t;
    b.setAttribute('aria-pressed', String(S.ticked.has(t)));
    b.addEventListener('click', e => pick(t, e));
    r.append(b);
    if (t) {
      const add = iconBtn('plus', `New zettel tagged #${t}`, 'ztag-add');
      add.addEventListener('click', () => newZettel([t]));
      const pen = iconBtn('pen', `Rename #${t}`, 'ztag-pen');
      pen.addEventListener('click', () => rename(t));
      r.append(add, pen);
    }
    return r;
  });
}

async function rename(from) {
  const typed = prompt(`Rename #${from} to`, from);
  const to = typed == null ? '' : tagOf(typed);
  if (!to || to === from) return;
  const n = await writeRename(S.zettels, from, to);
  if (S.ticked.delete(from)) { S.ticked.add(to); await setKV('zettelkasten.tags', [...S.ticked]); }
  for (const t of tabs) t.draft.tags = [...new Set(t.draft.tags.map(x => x === from ? to : x))];
  await reload();
  // A tab without other changes is clean again against the renamed file.
  for (const t of tabs) if (t.zettel) {
    const clean = JSON.stringify([t.zettel.tags, t.zettel.body]);
    if (snap(t.draft) === clean) t.clean = clean;
  }
  render();
  keep();
  if (n) sync.push(`zettelkasten: rename #${from} to #${to}`);
}

function tagRows() {
  return tagList().map(([t, text]) => {
    const lab = el('label', 'glab');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = S.ticked.has(t);
    box.addEventListener('change', () => tick(t, box.checked));
    lab.append(box, el('span', '', text));
    return lab;
  });
}

function renderFilter() {
  const known = new Set(['', ...allTags(S.zettels)]);
  for (const t of S.ticked) if (!known.has(t)) S.ticked.delete(t);
  const tags = el('button', S.ticked.size ? 'mrow on' : 'mrow');
  tags.type = 'button';
  tags.dataset.list = 'tags';
  tags.append(icon('tag'), el('span', '', 'Tags'));
  tags.addEventListener('click', () => {
    const pop = $('#filter-sub');
    if (!pop.hidden) { pop.hidden = true; return; }
    openRowPop(pop, tags);
  });
  $('#filter-body').replaceChildren(tags);
  $('#filter-sub-body').replaceChildren(...tagRows());

  const n = S.ticked.size;
  const btn = $('#filter-btn');
  btn.querySelector('.fcount')?.remove();
  btn.setAttribute('aria-label', n ? `Filter — ${n} tag${n > 1 ? 's' : ''} on` : 'Filter');
  if (n) btn.append(el('span', 'fcount', String(n)));
}

$('#filter-btn').addEventListener('click', () => {
  if (!$('#filter-pop').hidden) return closePops();
  closePops();
  renderFilter();
  openPop($('#filter-pop'), $('#filter-btn'), 'right');
});
$('#filter-close').addEventListener('click', closePops);
$('#filter-sub-close').addEventListener('click', () => { $('#filter-sub').hidden = true; });

// ---- settings and logs ---------------------------------------------------------------------------

async function setMine(key, value) {
  S.prefs[key] = value;
  await setPref(key, value);
  if (key === 'theme') applyTheme(value);
  renderList();
}

function openSettings() {
  closePops();
  $('#settings-body').replaceChildren(
    row('Theme', choose(THEMES.map(t => [t, t]), S.prefs.theme, v => setMine('theme', v))),
    row('Date format', choose(DATE_FORMATS.map(f => [f, f]), S.prefs.dateFormat,
      v => setMine('dateFormat', v))),
    row('Confirm discard', toggle(S.prefs.confirmDiscard, v => setMine('confirmDiscard', v)))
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

// ---- the header --------------------------------------------------------------------------------

for (const [id, name] of [['#new-btn', 'plus'], ['#search-btn', 'search'], ['#camera-btn', 'camera'],
  ['#filter-btn', 'filter'], ['#menu-btn', 'menu'], ['#home', 'house'], ['#fpop-close', 'x'],
  ['#filter-close', 'x'], ['#filter-sub-close', 'x'], ['#settings-close', 'x'], ['#logs-close', 'x']])
  $(id).append(icon(name));

$('#new-btn').addEventListener('click', () => newZettel());

// A result opens the zettel as a preview tab and closes the search.
const search = () => openSearch({
  folder: `${ROOT}/`, date: 'updated', fields: ['tags'],
  open: path => { closePops(); openZettel(S.zettels.find(z => z.path === path), true); }
});
$('#search-btn').addEventListener('click', search);

// ---- the column widths and the folds -------------------------------------------------------------
// Kept on the device, like the tabs. The editor keeps at least 20rem. A folded column keeps its
// width for when it comes back.

const LAYOUT = { tagw: 176, listw: 288, noTags: false, noList: false };
const HIDE = { tagw: 'noTags', listw: 'noList' };
const width = k => LAYOUT[HIDE[k]] ? 0 : LAYOUT[k];

function label(b, text) { b.title = text; b.setAttribute('aria-label', text); }

function layout() {
  const v = $('#view');
  v.style.setProperty('--tagw', `${width('tagw')}px`);
  v.style.setProperty('--listw', `${width('listw')}px`);
  v.classList.toggle('no-tags', LAYOUT.noTags);
  v.classList.toggle('no-list', LAYOUT.noList);
  label($('#fold-tags'), LAYOUT.noTags ? 'Show the tag list' : 'Hide the tag list');
  label($('#fold'), LAYOUT.noTags && LAYOUT.noList ? 'Show the tags and the list (Ctrl+B)'
    : LAYOUT.noList ? 'Show the list' : 'Hide the list');
}

function fold(noTags, noList) {
  Object.assign(LAYOUT, { noTags, noList });
  layout();
  setKV('zettelkasten.layout', LAYOUT);
}

$('#fold-tags').append(icon('chev'));
$('#fold').append(icon('chev'));
$('#fold-tags').addEventListener('click', () => fold(!LAYOUT.noTags, LAYOUT.noList));
// With both folded it is the one `>`, and brings both.
$('#fold').addEventListener('click', () =>
  LAYOUT.noTags && LAYOUT.noList ? fold(false, false) : fold(LAYOUT.noTags, !LAYOUT.noList));

for (const [grip, k, min, max] of [['#grip-tags', 'tagw', 80, 360], ['#grip-list', 'listw', 140, 640]])
  $(grip).addEventListener('pointerdown', e => {
    e.preventDefault();
    const g = e.currentTarget, x0 = e.clientX, w0 = LAYOUT[k];
    g.setPointerCapture(e.pointerId);
    g.classList.add('drag');
    document.body.classList.add('dragging');
    const move = m => {
      const room = $('#view').clientWidth - width('tagw') - width('listw') + LAYOUT[k] - 320;
      LAYOUT[k] = Math.round(Math.max(min, Math.min(max, room, w0 + m.clientX - x0)));
      layout();
    };
    const up = () => {
      g.removeEventListener('pointermove', move);
      g.classList.remove('drag');
      document.body.classList.remove('dragging');
      setKV('zettelkasten.layout', LAYOUT);
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('lostpointercapture', up, { once: true });
  });

// ---- sync and boot -----------------------------------------------------------------------------

const sync = createSync({ line: $('#sync'), hint: ' — tap for details', onPulled: reload });

registerPops(['#search-pop', '#menu-pop', '#filter-pop', '#filter-sub', '#settings-panel', '#logs-panel']);

S.prefs = await loadPrefs();
applyTheme(S.prefs.theme);

if (!await getConfig()) {
  $('#needs-setup').hidden = false;
} else {
  $('#zk').hidden = false;
  S.ticked = new Set(await getKV('zettelkasten.tags') || []);
  // Before each column folded on its own, one flag folded both.
  const { folded, ...kept } = await getKV('zettelkasten.layout') ?? {};
  Object.assign(LAYOUT, kept, folded ? { noTags: true, noList: true } : {});
  layout();
  dockable($('.topbar'), S.prefs.barPosition, pos => { S.prefs.barPosition = pos; });
  await reload();
  await restore();
  await sync.refresh();
  addEventListener('focus', sync.refresh);
}
