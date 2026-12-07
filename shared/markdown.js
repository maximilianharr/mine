// One markdown renderer for every app in Mine. Every app keeps its text as markdown, so every
// app has to show it, and two renderers would drift - a note that looked right in the calendar
// and wrong in the zettelkasten would be the plainest sign that these files are not as portable
// as the whole idea claims.
//
// It returns a DOM node and never a string of HTML, so nothing in a body can turn into markup:
// a body carrying a `<script>` tag shows that tag as text and there is no sanitiser to get
// right. That is the threat the CSP is there for, and a data file in your own repo is the
// likeliest thing to hold a stray angle bracket.
//
// What it covers: paragraphs, `#` to `###` headings, bullet and numbered lists, `- [ ]` and
// `- [x]` checkboxes, bold, italic, inline code and links. No tables, no blockquotes and no
// fenced code - each is more code to own for something an agenda or a diary page rarely carries,
// and the app that first genuinely needs one can add it then.
//
// Images and `[[id]]` links are drawn only for an app that asks, by passing `opts` - the
// zettelkasten. Without them both render exactly as they always have:
//   path    the file the text is in, which a relative image is resolved against
//   image   repo path -> object URL from the mirror, or null when the mirror lacks it
//   links   id -> { title } or null for a zettel that does not exist

const HEADING = /^(#{1,3})\s+(.+)$/;
const BULLET = /^[-*+]\s+(.+)$/;
const NUMBER = /^\d+[.)]\s+(.+)$/;
const TASK = /^\[([ xX])\]\s*(.*)$/;

// Bold, italic, code and a link in one pass. `**` is tried before `*`, so the longer marker
// wins. Built fresh per call rather than kept global, because inline() recurses and a shared
// lastIndex would eat its own matches.
// `k` is how many groups stand in front, which the two back-references count past.
const inlineRe = (k = 0) => String.raw`(\*\*|__)(\S(?:[\s\S]*?\S)?)` + `\\${k + 1}|` +
  String.raw`([*_])(\S(?:[\s\S]*?\S)?)` + `\\${k + 3}|` +
  '`([^`]+)`' + String.raw`|\[([^\]]*)\]\(([^()\s]+)\)`;
const INLINE = inlineRe();
// The same, with an image and a `[[id]]` tried before the link: for an app that passes opts.
export const RICH = String.raw`!\[([^\]]*)\]\(([^()\s]+)\)|\[\[([^\]\n]+)\]\]|` + inlineRe(3);

// Only a scheme that cannot execute is rendered as a link; anything else stays text, so a
// `javascript:` URL is never something to press.
const SAFE = /^(https?:|mailto:)/i;

const el = (tag, cls) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
};

// The text of a list item, or null when the line is not one.
const item = line => (line.match(BULLET) || line.match(NUMBER) || [])[1] ?? null;

export function render(text, opts) {
  const out = document.createDocumentFragment();
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }

    const h = line.match(HEADING);
    if (h) {
      // `#` is an h3: the popup's own title is the heading above it, and a body must not
      // out-shout the thing it belongs to.
      out.append(inline(el(`h${h[1].length + 2}`, 'md-h'), h[2], opts));
      i++;
      continue;
    }

    if (item(line) !== null) { i = list(out, lines, i, opts); continue; }

    // A paragraph runs to the next blank line, heading or list item, and keeps its newlines:
    // a body typed as lines is read as lines.
    const buf = [];
    for (; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l || HEADING.test(l) || item(l) !== null) break;
      buf.push(l);
    }
    out.append(inline(el('p', 'md-p'), buf.join('\n'), opts));
  }
  return out;
}

function list(out, lines, i, opts) {
  const list = el(NUMBER.test(lines[i].trim()) ? 'ol' : 'ul', 'md-list');
  for (; i < lines.length; i++) {
    const text = item(lines[i].trim());
    if (text === null) break;
    const li = el('li');
    const task = text.match(TASK);
    if (!task) { list.append(inline(li, text, opts)); continue; }
    // Rendered, not operated: ticking a box is an edit of the text like any other, and a body
    // is read far more often than its checklist is advanced.
    const box = el('input');
    box.type = 'checkbox';
    box.checked = task[1] !== ' ';
    box.disabled = true;
    li.className = 'md-task';
    li.append(box);
    list.append(inline(li, task[2], opts));
  }
  out.append(list);
  return i;
}

// One line's inline markdown as a span: what the zettelkasten's editor draws a link, an image or
// a `[[id]]` with, so the editor and the cards cannot show the same text differently.
export const renderInline = (text, opts) => inline(el('span'), text, opts);

function inline(node, text, opts) {
  const re = new RegExp(opts ? RICH : INLINE, 'g');
  const k = opts ? 3 : 0;   // RICH has three groups in front of INLINE's
  let last = 0;
  for (let m; (m = re.exec(text));) {
    if (m.index > last) node.append(text.slice(last, m.index));
    if (opts && m[2] != null) node.append(image(m[1], m[2], opts));
    else if (opts && m[3] != null) node.append(zettel(m[3].trim(), opts));
    else if (m[k + 2] != null) inline(node.appendChild(el('strong')), m[k + 2], opts);
    else if (m[k + 4] != null) inline(node.appendChild(el('em')), m[k + 4], opts);
    else if (m[k + 5] != null) node.appendChild(el('code', 'md-code')).textContent = m[k + 5];
    else node.append(link(m[k + 6], m[k + 7]));
    last = m.index + m[0].length;
  }
  if (last < text.length) node.append(text.slice(last));
  return node;
}

// A relative path against the file it is written in: `../../imgs/a.jpg` from
// `zettelkasten/2026/12/x.md` is `zettelkasten/imgs/a.jpg`.
export function resolve(rel, from) {
  const out = from.split('/').slice(0, -1);
  for (const p of rel.split('/')) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

// Only from the repo, shown from the mirror. Anything with a scheme is never fetched: it is a
// link with its alt text, so a stranger's server never learns when a note was read.
function image(alt, src, { path = '', image: url } = {}) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/')) return link(alt || src, src);
  const u = url?.(resolve(src, path));
  if (!u) {
    const s = el('span', 'md-alt');
    s.textContent = alt || src.split('/').pop();
    return s;
  }
  const img = el('img', 'md-img');
  img.src = u;
  img.alt = alt;
  return img;
}

// `[[id]]` as the target's title; muted, struck through and inert when there is no such zettel.
function zettel(id, { links }) {
  const z = links?.(id);
  const s = el('span', z ? 'md-z' : 'md-z broken');
  s.dataset.id = id;
  s.textContent = z ? z.title : id;
  return s;
}

// A new tab, because leaving the app would lose the view you were in.
function link(text, href) {
  if (!SAFE.test(href)) return `[${text}](${href})`;
  const a = el('a', 'md-a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = text || href;
  return a;
}
