# Zettelkasten — technical requirements

File format and modules for [REQUIREMENTS.md](REQUIREMENTS.md). Sync, caching, writes and how
images are mirrored are in [../TECHNICAL-REQUIREMENTS.md](../TECHNICAL-REQUIREMENTS.md).

## Paths

```
zettelkasten/2026/12/202612071430-k3f9.md
zettelkasten/imgs/3f9a0c1d2e4b5a67.jpg
```

A zettel's file name is its **id**: the creation time in UTC to the minute, `-`, and 4 random
characters, so two devices creating zettels offline in the same minute never mint the same one.
It is filed under the year and month of that time only so that no folder grows without bound —
some file systems and tools slow down on folders of thousands of files. **The folder is not part
of the id**: `[[202612071430-k3f9]]` resolves by file name wherever under `zettelkasten/` the file
is, so a file moved by hand between folders keeps every link to it. The app itself never moves or
renames a file. Two files with the same name in different folders are a hand-made mistake; the
link goes to the first in path order.

Every `.md` under `zettelkasten/` is a zettel. Images are under `zettelkasten/imgs/`, named by
their hash ([../TECHNICAL-REQUIREMENTS.md](../TECHNICAL-REQUIREMENTS.md#images)).

## Frontmatter

```
---
created: 2026-12-07T14:30:00Z
updated: 2026-12-07T15:02:11Z
tags:
  - ideas
  - reading
---
# How a slip-box grows

Starts from [[202612011015-ab12]] and ...

![](../../imgs/3f9a0c1d2e4b5a67.jpg)
```

| Key | Notes |
| --- | --- |
| `created` | UTC instant to the second, set once when the zettel is first saved |
| `updated` | UTC instant to the second, set by every save; a tag rename leaves it as it was |
| `tags` | a YAML list, lower case, a space written as `-`; omitted when empty |

There is **no `title` key**: the title is the body's first line with its `# ` removed. Written by
`shared/md.js`'s `serialize`; a key the app does not own survives a save, and the body is
preserved byte-for-byte by anything that does not edit it.

A file written by hand is read leniently. A missing `updated` falls back to `created`, then to the
time in the file name; a body whose first line is not a `#` heading shows its first `#` heading
anywhere, then the id — but **saving from the app still requires line 1 to be one**, so the disk
stays disabled until it is fixed. `tags` given as a single string is one tag. The list sorts on
`updated`, newest first, with the path as the tie-break.

An image is linked **relative to the zettel**, `../../imgs/<hash>.jpg` from a month folder, so it
renders on github.com and in any other markdown editor as well.

## Modules

```
zettelkasten/data.js    the model, the file format, the link index, backlinks and the writes;
                        pure, so test/unit.mjs runs it
zettelkasten/app.js     everything on screen: the columns, the tabs, the tags row, the filter,
                        the settings, boot
zettelkasten/editor.js  the CodeMirror editor and its live preview, Ctrl+K, the [[ list
zettelkasten/image.js   the image popup
zettelkasten/style.css  the three columns, the tabs, the cards, the editor
```

**Nothing is imported from `notes/`**, and nothing in `notes/` imports from here. Where the two
look alike — the cards, the tag list, the tags popup — each has its own copy.

`buildZettels(files)` is the mirror's `zettelkasten/` files parsed and sorted, each with its id
and title. `byId(zettels)` maps an id to its zettel, and is what the editor's `[[ ]]` rendering and
suggestions are given; it is rebuilt on every render, as the search rebuilds its index.
`backlinks(zettels, id)` is every zettel whose body holds `[[id]]`, newest first.
`zettelFile(zettel, draft)` is what a save would write. `renameTag(zettels, from, to)` returns the
files a rename rewrites, each with `updated` untouched, and the app queues them together so the
drain makes them one commit.

The cards and the backlinks are drawn by `shared/markdown.js` with this app's two options —
`links: byId` for `[[id]]` and `images: true` — which no other app passes.

## The editor

`editor.js` is this app's alone; no other app imports it, and it is the only importer of
`shared/vendor/codemirror.mjs`. `app.js` imports it with a dynamic `import()` when the first zettel
is opened, so the list never waits on CodeMirror. `createEditor(parent, o)` returns a handle on
the view, one per tab, with `insertImage(file)` for the camera and `refresh()` for when titles or
images change under an unchanged text:

- `o.path()` is the zettel's, so a relative image resolves and a pasted one is linked relative
  to it; a new zettel's stands in as `zettelkasten/0000/00/new.md`, the same depth it will have.
- `o.id()` is the zettel's id, left out of the `[[` list; `o.byId()` is the id map behind the
  `[[id]]` widgets and the list.
- `o.image(path)` is the object URL for a repo path; `o.imgs` is where a pasted image goes.
- `o.onChange(text)` writes the draft; `o.onImage({ path, blob })` hands over a pasted image;
  `o.onOpen(id)` follows a link; `o.onSave()` is bound to Ctrl+S.

**The live preview** is CodeMirror decorations: a line holding the cursor or the selection is left
as text; every other line has its links, images, `[[ ]]`, headings and emphasis replaced by
widgets drawn by `shared/markdown.js`'s inline rendering, so the editor and the cards cannot show
the same text differently.

**Styles.** CodeMirror injects its stylesheet through `style-mod`, which on a document writes a
`<style>` element — and `default-src 'self'` blocks that, silently, leaving an unstyled editor.
Inside a shadow root `style-mod` uses a constructable stylesheet (`adoptedStyleSheets`) instead,
which the CSP does not govern; the vendored bundle carries a one-line edit so it does the same on a
document ([shared/vendor/VENDOR.md](../shared/vendor/VENDOR.md#codemirror)). Its DOM is built with
`createElement`, so Trusted Types cost nothing. **Both are checked in the browser suite**: with
the edit undone, the check that the editor is styled and no CSP violation is reported goes red.

`image.js` is the image popup: it draws the image to a canvas at the chosen size, encodes it with
`canvas.toBlob(…, 'image/jpeg', q)`, hashes the bytes with `crypto.subtle.digest('SHA-256')` and
names the file by the first 16 hex characters. It hands the editor back the path and the `Blob`,
which the tab keeps with its draft; the save queues it with `writeBinary` beside the zettel.

## State

Each tab holds a **draft** — tags, body, and the images pasted since the last save — compared
with the file as opened; the disk shows when the two differ.

**The tabs and their drafts are kept in IndexedDB**, under `zettelkasten.tabs` in `kv`: the split
(`cols` and `rows`, each 1 or 2), the pane last worked in, the open ids in order, the pane each is
in (0 top left, 1 top right, 2 bottom left, 3 bottom right), which are previews, which is focused
in each pane, and per tab the draft with the `oid` of the
file it was opened from. Typing is written a fraction of a second after it stops; opening,
closing and saving a tab are written at once, since a reload may follow straight after; and
`pagehide` and a hidden page write it too, the last events a killed phone app reliably gets. Boot
reopens it. A saved or discarded tab's draft is removed at once. A draft whose `oid` no longer
matches the mirror is still restored as it was; saving it queues it with that `oid` as its base,
so the drain sees a true conflict and keeps both versions, as it does for any save.

The page's CSP adds `img-src 'self' blob:` to Mine's
([../TECHNICAL-REQUIREMENTS.md](../TECHNICAL-REQUIREMENTS.md#token-and-csp)). The filter is `zettelkasten.tags` in `kv`, as notes' `notes.tags`,
`''` standing for `untagged`. The column widths in px and whether the two are hidden are
`zettelkasten.layout` in `kv`, `{ tagw, listw, folded }`. The discard prompt reads `mine.confirmDiscard`; the dock is
`mine.barPosition`.

The camera button is an `<input type="file" accept="image/*">` **without** `capture`: with it, a
phone opens the camera directly and offers no library or files.

## Service worker

`zettelkasten` is one entry in `shared/apps.js`; its files are precached like every app's.
