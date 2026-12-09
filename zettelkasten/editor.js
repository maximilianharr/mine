// The zettelkasten's editor: CodeMirror, with a live preview in the manner of Zettlr. Every line
// but the one being edited shows its links, images, `[[id]]`, emphasis and heading marks rendered;
// the line holding the cursor is the raw markdown. No other app imports this file, and it is the
// only importer of the vendored CodeMirror - which app.js loads only when a zettel is first opened.
import {
  EditorState, EditorSelection, StateEffect, Prec,
  EditorView, keymap, Decoration, WidgetType, ViewPlugin, drawSelection,
  history, defaultKeymap, historyKeymap,
  search, searchKeymap, openSearchPanel,
  autocompletion, completionKeymap
} from '../shared/vendor/codemirror.mjs';
import { RICH, renderInline } from '../shared/markdown.js';
import { fold } from '../shared/search.js';
import { imagePopup } from './image.js';

// `from` relative to the file `to` is written in: zettelkasten/imgs/a.jpg from
// zettelkasten/2026/12/x.md is ../../imgs/a.jpg, which also renders on github.com.
export function relPath(target, from) {
  const a = from.split('/').slice(0, -1), b = target.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

const HEAD = /^(#{1,3})[ \t]+/;

// Fenced code: from a ``` line to the next bare ``` line, or to the end, as on github.com. Worked
// out once per document, which is immutable, so every caller of one state shares it.
const fences = new WeakMap();
function codeBlocks(doc) {
  let out = fences.get(doc);
  if (out) return out;
  out = [];
  let open = null;
  for (let n = 1; n <= doc.lines; n++) {
    const t = doc.line(n).text;
    if (!open) { if (/^\s*```/.test(t)) open = { from: n, lang: t.trim().slice(3).trim() }; }
    else if (/^\s*```\s*$/.test(t)) { out.push({ ...open, to: n, closed: true }); open = null; }
  }
  if (open) out.push({ ...open, to: doc.lines, closed: false });
  fences.set(doc, out);
  return out;
}
const blockAt = (doc, n) => codeBlocks(doc).find(b => n >= b.from && n <= b.to);
const coarse = () => matchMedia('(pointer: coarse)').matches;

// One rendered stretch of a line. `stamp` changes whenever the titles or the images it may show
// do, so a widget is redrawn then and reused otherwise.
class Rendered extends WidgetType {
  constructor(src, ctx) { super(); this.src = src; this.ctx = ctx; this.stamp = ctx.stamp; }
  eq(o) { return o.src === this.src && o.stamp === this.stamp; }
  toDOM() {
    const s = renderInline(this.src, this.ctx.render());
    s.className = 'cm-md';
    return s;
  }
  ignoreEvent() { return false; }
}

// The language of a fenced block, at the right of its folded opening line.
class Lang extends WidgetType {
  constructor(lang) { super(); this.lang = lang; }
  eq(o) { return o.lang === this.lang; }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-lang';
    s.textContent = this.lang;
    return s;
  }
}

// Refresh the preview: the titles or the images changed under an unchanged text.
const refresh = StateEffect.define();

function decorate(view, ctx) {
  const out = [];
  const { state } = view;
  // The lines holding a cursor or a selection are raw; without focus, none is.
  const raw = new Set();
  if (view.hasFocus)
    for (const r of state.selection.ranges)
      for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) raw.add(n);
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      // In a code block nothing is rendered; its fences fold to a thin line unless the cursor is
      // somewhere in the block.
      const b = blockAt(state.doc, line.number);
      if (b) {
        const top = line.number === b.from, bot = line.number === b.to;
        let editing = false;
        for (const n of raw) if (n >= b.from && n <= b.to) editing = true;
        const fence = !editing && (top || (bot && b.closed));
        out.push(Decoration.line({ class: `cm-code${top ? ' cm-code-top' : ''}${bot ? ' cm-code-bot' : ''}${fence ? ' cm-fence' : ''}` })
          .range(line.from));
        if (fence) out.push(Decoration.replace(top && b.lang ? { widget: new Lang(b.lang) } : {})
          .range(line.from, line.to));
        continue;
      }
      const h = line.text.match(HEAD);
      if (h) out.push(Decoration.line({ class: `cm-h cm-h${h[1].length}` }).range(line.from));
      if (!raw.has(line.number)) {
        if (h) out.push(Decoration.replace({}).range(line.from, line.from + h[0].length));
        const re = new RegExp(RICH, 'g');
        const start = h ? h[0].length : 0;
        re.lastIndex = start;
        for (let m; (m = re.exec(line.text));)
          out.push(Decoration.replace({ widget: new Rendered(m[0], ctx) })
            .range(line.from + m.index, line.from + m.index + m[0].length));
      }
    }
  }
  return Decoration.set(out, true);
}

const preview = ctx => ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = decorate(view, ctx); }
  update(u) {
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged
      || u.transactions.some(t => t.effects.some(e => e.is(refresh))))
      this.decorations = decorate(u.view, ctx);
  }
}, { decorations: v => v.decorations });

// Ctrl+K: the selection becomes the link's words, and a URL on the clipboard is already pasted in.
function makeLink(view) {
  const sel = view.state.selection.main;
  const text = view.state.sliceDoc(sel.from, sel.to);
  (async () => {
    let url = '';
    try {
      const c = (await navigator.clipboard.readText()).trim();
      if (/^(https?:|mailto:)\S+$/i.test(c)) url = c;
    } catch { /* refused: the parentheses stay empty */ }
    const ins = `[${text}](${url})`;
    // With both, after the link; with a URL only, in the words; otherwise in the parentheses.
    const at = sel.from + (url ? (text ? ins.length : 1) : text.length + 3);
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: ins }, selection: { anchor: at },
      userEvent: 'input' });
    view.focus();
  })();
  return true;
}

// Enter on a `- ` line starts the next bullet at the same indent; on a bullet with nothing in it,
// it takes the `- ` away and so ends the list.
function continueList(view) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(sel.head);
  if (blockAt(state.doc, line.number)) return false;
  const m = line.text.match(/^([ \t]*)- /);
  if (!m || sel.head < line.from + m[0].length) return false;
  if (!line.text.slice(m[0].length).trim())
    view.dispatch({ changes: { from: line.from, to: line.to, insert: '' }, selection: { anchor: line.from },
      userEvent: 'input' });
  else {
    const ins = `\n${m[1]}- `;
    view.dispatch({ changes: { from: sel.head, insert: ins }, selection: { anchor: sel.head + ins.length },
      scrollIntoView: true, userEvent: 'input' });
  }
  return true;
}

// Tab in a code block indents by four spaces: at the cursor, or every line of a selection.
function codeTab(view) {
  const { state } = view;
  const sel = state.selection.main;
  const first = state.doc.lineAt(sel.from), last = state.doc.lineAt(sel.to);
  if (!blockAt(state.doc, first.number)) return false;
  if (sel.empty) {
    view.dispatch({ changes: { from: sel.head, insert: '    ' }, selection: { anchor: sel.head + 4 }, userEvent: 'input' });
    return true;
  }
  const changes = [];
  for (let n = first.number; n <= last.number; n++) changes.push({ from: state.doc.line(n).from, insert: '    ' });
  view.dispatch(state.update({ changes, userEvent: 'input' }));
  return true;
}

// Ctrl+H: the find panel, with the cursor in its replace field.
function findReplace(view) {
  openSearchPanel(view);
  view.dom.querySelector('.cm-search [name=replace]')?.focus();
  return true;
}

const wordRe = w => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u');

// `[[`: the most recently updated zettels, narrowed by title only as you type.
const linkSource = o => ctx => {
  const m = ctx.matchBefore(/\[\[[^\]\n]*/);
  if (!m || blockAt(ctx.state.doc, ctx.state.doc.lineAt(ctx.pos).number)) return null;
  const words = fold(m.text.slice(2)).split(/\s+/).filter(Boolean).map(wordRe);
  const hits = [...o.byId().values()]
    .filter(z => z.id !== o.id() && words.every(w => w.test(fold(z.title))))
    .sort((a, b) => a.updated < b.updated ? 1 : -1)
    .slice(0, words.length ? 20 : 8);
  const close = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2) === ']]' ? 2 : 0;
  return {
    from: m.from, to: ctx.pos + close, filter: false,
    options: hits.map(z => ({ label: z.title, apply: `[[${z.id}]]`, type: 'text' }))
  };
};

// createEditor(parent, o): o.text, o.path() and o.id() (the zettel's, which a new one gets on
// save), o.byId() the id map, o.image(path) an object URL for a repo path, o.imgs the folder a
// pasted image goes to, o.onChange(text), o.onImage({ path, blob }), o.onOpen(id), o.onSave().
export function createEditor(parent, o) {
  const ctx = {
    stamp: 0,
    render: () => ({ path: o.path(), image: o.image, links: id => o.byId().get(id) ?? null })
  };

  async function insertImage(file) {
    const r = await imagePopup(file, o.imgs);
    if (!r) return view.focus();
    o.onImage(r);
    const sel = view.state.selection.main;
    const ins = `![](${relPath(r.path, o.path())})`;
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: ins },
      selection: { anchor: sel.from + ins.length }, userEvent: 'input' });
    view.focus();
  }

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: o.text,
      extensions: [
        Prec.highest(keymap.of([
          { key: 'Mod-s', run: () => { o.onSave(); return true; } },
          { key: 'Mod-k', run: makeLink },
          { key: 'Mod-h', run: findReplace }
        ])),
        history(), drawSelection(), search({ top: true }),
        autocompletion({ override: [linkSource(o)], icons: false }),
        keymap.of([...completionKeymap, { key: 'Enter', run: continueList }, { key: 'Tab', run: codeTab },
          ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Body', spellcheck: 'true', autocapitalize: 'sentences' }),
        preview(ctx),
        EditorView.updateListener.of(u => { if (u.docChanged) o.onChange(u.state.doc.toString()); }),
        EditorView.domEventHandlers({
          paste(e) {
            const f = [...(e.clipboardData?.files ?? [])].find(f => f.type.startsWith('image/'));
            if (!f) return false;
            e.preventDefault();
            insertImage(f);
            return true;
          },
          // Ctrl+click, or a tap on a phone, follows a link; a plain click edits the line.
          mousedown(e) {
            if (!(e.ctrlKey || e.metaKey || coarse())) return false;
            const z = e.target.closest?.('.md-z');
            const a = e.target.closest?.('a.md-a');
            if (z && !z.classList.contains('broken')) o.onOpen(z.dataset.id);
            else if (a) open(a.href, '_blank', 'noopener');
            else if (!z) return false;
            e.preventDefault();
            return true;
          }
        })
      ]
    })
  });

  return {
    view,
    insertImage,
    // The titles or the images changed: redraw the preview with them.
    refresh() { ctx.stamp++; view.dispatch({ effects: refresh.of(null) }); },
    focus() { view.focus(); },
    // The cursor at the end of the first line, where a new zettel's title is typed.
    titleCursor() {
      view.dispatch({ selection: EditorSelection.cursor(view.state.doc.line(1).to) });
      view.focus();
    },
    destroy() { view.destroy(); }
  };
}
