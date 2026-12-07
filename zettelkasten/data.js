// The zettelkasten model and its writes. Pure apart from the writes at the end, so test/unit.mjs
// runs it in node. The format is in TECHNICAL-REQUIREMENTS.md. Nothing here is shared with notes:
// the two apps are meant to drift apart.
import { allFiles } from '../shared/store.js';
import { write, writeBinary, remove } from '../shared/github.js';
import { parse, serialize } from '../shared/md.js';

export const ROOT = 'zettelkasten';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function rand4() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return [...b].map(n => ALPHABET[n % ALPHABET.length]).join('');
}

// A UTC instant to the second.
export const nowStamp = (d = new Date()) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

// Lower case, a space written as `-`, and a typed `#` dropped.
export const tagOf = t => String(t).trim().replace(/^#+/, '').toLowerCase().replace(/\s+/g, '-');

const list = v => v == null || v === '' ? [] : Array.isArray(v) ? v : [v];

export const idOf = path => path.split('/').pop().replace(/\.md$/, '');

// The title is line 1 as a `# ` heading. Saving needs one; reading a hand-written file falls back
// to the first heading anywhere, then the id.
export const TITLE = /^#[ \t]+(\S.*)$/;
export const titleLine = body => (String(body).split('\n')[0].match(TITLE) || [])[1]?.trim() ?? '';

// 202612071430-k3f9 -> 2026-12-07T14:30:00Z, the last fallback for a missing `updated`.
const idTime = id => {
  const m = id.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z` : '';
};

export function zettelOf({ path, text, oid }) {
  // `serialize` puts a blank line after the frontmatter and drops it again on the way in, so the
  // body is read without it: line 1 is the title line, as the user typed it.
  const { data, body: raw } = parse(text);
  const body = raw.replace(/^\n+/, '');
  const id = idOf(path);
  const head = (body.match(/^#{1,6}[ \t]+(.+)$/m) || [])[1];
  return {
    path, id, oid, data, body,
    title: titleLine(body) || head?.trim() || id,
    tags: [...new Set(list(data.tags).map(tagOf).filter(Boolean))],
    updated: String(data.updated ?? data.created ?? idTime(id))
  };
}

// Newest first, the path breaking a tie.
export function buildZettels(files) {
  return files
    .filter(f => f.path.startsWith(`${ROOT}/`) && f.path.endsWith('.md') && f.text != null
      && !parse(f.text).data.conflictOf)
    .map(zettelOf)
    .sort((a, b) => a.updated !== b.updated ? (a.updated < b.updated ? 1 : -1)
      : a.path < b.path ? -1 : 1);
}

export const loadZettels = async () => buildZettels(await allFiles(`${ROOT}/`));

// id -> zettel. The folder is not part of the id; of two files with one name, the first in path
// order wins.
export function byId(zettels) {
  const m = new Map();
  for (const z of [...zettels].sort((a, b) => a.path < b.path ? -1 : 1))
    if (!m.has(z.id)) m.set(z.id, z);
  return m;
}

const LINK = /\[\[([^\]\n]+)\]\]/g;
export const linksOf = body => new Set([...String(body).matchAll(LINK)].map(m => m[1].trim()));

// Every zettel whose saved body links to `id`, newest first - the order `zettels` is already in.
export const backlinks = (zettels, id) => zettels.filter(z => z.id !== id && linksOf(z.body).has(id));

export const allTags = zettels => [...new Set(zettels.flatMap(z => z.tags))].sort();

export const shows = (z, ticked) => !ticked.size
  || (z.tags.length ? z.tags.some(t => ticked.has(t)) : ticked.has(''));

// zettelkasten/2026/12/202612071430-k3f9.md, from the creation instant in UTC. It never changes.
export function pathFor(created, r = rand4()) {
  const [day, time] = created.split('T');
  const [y, m, d] = day.split('-');
  return `${ROOT}/${y}/${m}/${y}${m}${d}${time.slice(0, 2)}${time.slice(3, 5)}-${r}.md`;
}

// The keys the app owns written over what the file held, a new `updated`, every other key kept.
// A `title` key is never written: the title is the body's first line.
export function zettelFile(z, { tags, body }, now = nowStamp()) {
  const { created, updated: _u, tags: _g, ...rest } = z?.data ?? {};
  const made = created == null ? now : String(created);
  return {
    path: z?.path ?? pathFor(made),
    text: serialize({ created: made, updated: now, tags, ...rest }, body)
  };
}

// Every zettel carrying `from`, with `to` in its place once and `updated` untouched: a renamed tag
// is not an edit of the zettel.
export function renameTag(zettels, from, to) {
  return zettels.filter(z => z.tags.includes(from)).map(z => {
    const tags = [...new Set(z.tags.map(t => t === from ? to : t))];
    return { path: z.path, text: serialize({ ...z.data, tags }, z.body) };
  });
}

// ---- writes: the mirror and the queue; the push runs behind them ----

// `draft.oid` is the file's oid when the tab opened it, the base the save is made against.
// The images pasted into this draft and still linked from it go in the same drain as the zettel,
// so a discarded draft leaves none behind.
export async function saveZettel(z, draft, images = []) {
  const f = zettelFile(z, draft);
  for (const { path, blob } of images)
    if (draft.body.includes(path.split('/').pop())) await writeBinary(path, blob);
  await write(f.path, f.text, draft.oid);
  return f.path;
}

export async function writeRename(zettels, from, to) {
  const files = renameTag(zettels, from, to);
  for (const f of files) await write(f.path, f.text);
  return files.length;
}

export const deleteZettel = path => remove(path);
