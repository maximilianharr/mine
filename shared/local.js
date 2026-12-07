// Local mode: a folder on this computer stands where the GitHub repo does - a clone the user
// pushes and pulls from the command line. Mine never runs git here.
//
// The mirror and the queue are exactly the ones GitHub mode uses, so no app knows which mode it
// is in. Only the two ends change: a read walks the folder into the mirror, a write empties the
// queue onto the folder. A file's `oid` is the SHA-1 of its text, which plays the part the blob
// SHA plays against GitHub: the base a queued change was made against.
import { getConfig, allFiles, putFile, delFile, queued, dequeue } from './store.js';
import { IMG, mirrored, imageType } from './github.js';
import { parse, serialize } from './md.js';

export const supported = () => 'showDirectoryPicker' in globalThis;

export async function hash(text) {
  const d = await crypto.subtle.digest('SHA-1',
    typeof text === 'string' ? new TextEncoder().encode(text) : await text.arrayBuffer());
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// `ask` only from a click: Chrome refuses requestPermission without one. Granted once with
// "Allow on every visit", the query alone answers `granted` from then on.
export async function access(dir, ask) {
  const mode = { mode: 'readwrite' };
  return await dir.queryPermission(mode) === 'granted'
    || (!!ask && await dir.requestPermission(mode) === 'granted');
}

export class AccessError extends Error {
  constructor() { super('folder access needed — click to allow'); }
}

async function root() {
  const { dir } = await getConfig();
  if (!await access(dir)) throw new AccessError();
  return dir;
}

// Dot-folders are skipped, `.git` above all; only markdown and an app's images are mirrored, as
// against GitHub.
async function* walk(dir, prefix = '') {
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.')) continue;
    if (h.kind === 'directory') yield* walk(h, `${prefix}${name}/`);
    else if (mirrored(`${prefix}${name}`)) yield [`${prefix}${name}`, h];
  }
}

// The handle of the file at `path`, or null when it or a folder above it is missing.
async function fileAt(dir, path, create = false) {
  const parts = path.split('/');
  try {
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create });
    return await dir.getFileHandle(parts.at(-1), { create });
  } catch (err) {
    if (err.name === 'NotFoundError') return null;
    throw err;
  }
}

const textAt = async (dir, path) => {
  const h = await fileAt(dir, path);
  return h ? (await h.getFile()).text() : null;
};

async function writeAt(dir, path, data) {
  const w = await (await fileAt(dir, path, true)).createWritable();
  await w.write(data);
  await w.close();
}

async function removeAt(dir, path) {
  const parts = path.split('/');
  for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
  await dir.removeEntry(parts.at(-1));
}

// ---- read: the folder into the mirror -------------------------------------------------------
// The same rules as a pull from GitHub: a path whose text changed on disk takes the disk's
// version (a pending change to it then meets that in the write as a conflict), and a path gone
// from disk leaves the mirror unless a change to it is still queued.

export async function readFolder() {
  const dir = await root();
  const local = new Map((await allFiles()).map(f => [f.path, f.oid]));
  const seen = new Set();
  let changed = 0;
  for await (const [path, h] of walk(dir)) {
    seen.add(path);
    const file = await h.getFile();
    const img = IMG.test(path);
    const data = img ? new Blob([await file.arrayBuffer()], { type: imageType(path) }) : await file.text();
    const oid = await hash(data);
    if (local.get(path) === oid) continue;
    await putFile(img ? { path, blob: data, oid } : { path, text: data, oid });
    changed++;
  }
  const pending = new Set((await queued()).map(i => i.path));
  for (const path of local.keys())
    if (!seen.has(path) && !pending.has(path)) { await delFile(path); changed++; }
  return { changed, unchanged: !changed };
}

// ---- write: the queue onto the folder --------------------------------------------------------
// Every item is checked against the disk before anything is written, as the GitHub drain checks
// against the remote tree: a path queued twice carries the same base both times, and checking
// the second against a disk the first has already written would call it a conflict with itself.

export async function writeFolder() {
  let items = await queued();
  if (!items.length) return { committed: 0, conflicts: [] };
  const keys = items.map(i => i.key);
  const dir = await root();

  const conflicts = [], done = [];
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  for (const it of items) {
    if (!it.baseOid) continue;
    const theirs = await textAt(dir, it.path);
    const live = theirs === null ? null : await hash(theirs);
    if (!live || live === it.baseOid) continue;
    await putFile({ path: it.path, text: theirs, oid: live });   // the disk wins the path
    if (it.op === 'put' && theirs === it.text) { done.push(it); continue; }
    const original = it.path;
    it.path = original.replace(/\.md$/, `.conflict-${stamp}.md`);
    if (it.op === 'put') {
      const { data, body } = parse(it.text);
      it.text = serialize({ ...data, conflictOf: original }, body);
    }
    conflicts.push({ path: original, keptAs: it.path });
  }
  items = items.filter(it => !done.includes(it));

  // The last queued op per path wins, as in one commit.
  const last = new Map();
  for (const it of items) last.set(it.path, it);
  for (const it of last.values()) {
    if (it.op === 'del') {
      if (await fileAt(dir, it.path)) await removeAt(dir, it.path);
      continue;
    }
    // A memo's audio goes to disk as it is and stays out of the mirror; an image is in it.
    if (it.blob) {
      await writeAt(dir, it.path, it.blob);
      if (IMG.test(it.path)) await putFile({ path: it.path, blob: it.blob, oid: await hash(it.blob) });
      continue;
    }
    await writeAt(dir, it.path, it.text);
    await putFile({ path: it.path, text: it.text, oid: await hash(it.text) });
  }
  await dequeue(keys);
  return { committed: last.size, conflicts };
}
