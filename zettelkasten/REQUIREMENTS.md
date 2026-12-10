# Zettelkasten

Zettelkasten is an app of [Mine](../REQUIREMENTS.md) for a slip-box of linked notes, in the spirit
of Zettlr. Every zettel is one markdown file in the data repo, and a link between two zettels is
`[[id]]` in plain text, so the box stays readable and portable without this app.

It looks like [Notes](../notes/REQUIREMENTS.md) on purpose, and **shares none of its code**:
the two will diverge, and a change to either must never have to touch the other. What both use
lives in `shared/` — the renderer, the search, the sync, the header, the overlays — and
nothing in `notes/` is imported here or the other way round. **The editor is the zettelkasten's
own**: notes and the calendar keep their plain textareas, and never load it.

See [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) for the file format.

## What a zettel holds

**Tags** and a markdown **body**. The file also records when the zettel was created and when it
was last updated; neither is edited by hand in the app.

**The title is the body's first line, and it must be a `# ` heading.** There is no title key: the
heading a reader sees on github.com and the name the app lists are the same text and cannot
disagree. A zettel without one cannot be saved — its disk stays disabled — for the reason a
note's title is required: every card, tab, search result and link has a name to be shown by.

**There are no folders. Tags are the folders**, with the difference that one zettel can carry
several. They are plain words, in lower case, a space becoming `-`, and exist as long as some
zettel carries them, exactly as in notes.

**Zettels cannot be pinned.** There is no archive, no colour and no reminder either; a deleted
zettel is deleted, and the repo's history is the archive.

## Links

A link to another zettel is **`[[id]]`**, where the id is the target's file name without `.md`
(see [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md#paths)). The id never changes, so a
link never breaks when a title does, and it names a file rather than a path, so a file moved
between month folders by hand is still found.

**Shown, a link reads as `[[` the target's title `]]`** — the brackets kept, so a link between
zettels is never mistaken for a link out — in a colour of its own: **cyan** on the dark themes and
a **deep teal** of the same family on the light ones, apart from the bronze of an ordinary link.
The raw `[[id]]` appears only while the cursor is on its line, as Zettlr does
([the editor](#the-editor)).
**Ctrl+click** on it — or a tap, on a phone — opens the target as a preview tab. **A link whose
file does not exist** is drawn muted and struck through, and does nothing when pressed: ids are
not something you type by hand, so a missing one almost always means a deleted zettel, and a
click that created a file outside the id scheme would be a surprise.

**Typing `[[` opens a suggestion list** under the cursor: the most recently updated zettels, by
title, the open one excluded. Typing narrows it by **title only**, with the search's matching —
every word, each at the start of a word, case and accents ignored. Enter or a click inserts
`[[id]]` and closes the brackets; Escape closes the list and leaves what was typed.

## Layout

The header at the top, then three columns on a desktop: the **tag list**, the **zettel list**,
and the **editor** taking the rest.

**The tag list and the zettel list are resized by dragging** the line at their right edge, which
is always drawn, faintly, so it can be found; the editor keeps at least 320 px. **Each has its own
`<`** at the top of that line, which hides that column alone: the columns to its right move over,
and the `<` becomes a `>` that brings it back. With the list hidden and the tag list shown, the
list's `>` sits under the tag list's `<` on the same line. **With both hidden there is one `>`**,
at the left edge, and it brings both back. **Ctrl+B**, on a desktop and from anywhere in the app,
hides both while either shows and brings both back once both are hidden. The widths and which
columns are hidden are remembered per device.

```
[+] [search] [camera]                  [filter] [☰] [⌂]
```

The header is **one row at every width**, a phone at 320 px included, its six buttons drawn as
the calendar's and sharing the width equally on a phone. It docks to the top or the bottom as
every Mine header does, and the dock is the one Mine-wide setting.

- **`+`** opens a new zettel as a kept tab.
- **search** opens Mine's search over `zettelkasten/`. **Ctrl+Shift+F** does the same from
  anywhere in the app.
- **camera** takes a photo or picks an image: the phone offers camera, library and files, a
  desktop a file picker. The image goes through [the image popup](#images) and
  is inserted **at the cursor of the focused tab**; with no tab open, a new zettel is made, `# `
  on its first line and the image under it.
- **filter** opens the filter, the notes filter's: one **Tags** row.
- **☰** names `settings` and `logs`.
- **⌂** goes back to the Mine tile screen.

The sync line sits below the columns, or above them with the header docked at the bottom.

**The tag list** is notes': every tag any zettel carries, alphabetically, then `untagged`; it is
the filter shown a second time. **It is browsed like folders**: a click shows that tag alone,
unticking every other, and a second click on the tag that is alone shows everything again.
**Ctrl+click** (Cmd+click) adds or takes away one tag and leaves the rest, as selecting several
files does. The header's filter ticks several at a time, its rows highlighted as here rather than
boxed; on a phone it is the only
way to filter. **Hovering a tag row shows a
`+` and a pen at its right end.** The `+` opens a new zettel already carrying that tag; the pen
renames the tag (see [Renaming a tag](#renaming-a-tag)). `untagged` has neither — the header's
`+` already makes an untagged zettel, and there is nothing to rename.

**The zettel list** is one column, the most recently updated first. A card shows **only the
title**, in the serif on one line, cut with an ellipsis if it is too long, so the list holds as
many zettels as the screen allows. With
nothing to show it says `No zettels yet — + makes one`, or `No zettels match the filter`.

**On a phone** there is no tag list — the funnel's Tags row narrows the list — and no third
column: the list fills the screen, and a tap opens the zettel full-screen over it, one at a time,
with its `x` back to the list. Every screen fits 320 CSS px, light and dark, and nothing moves
sideways.

## Tabs

On a desktop, open zettels are **tabs** across the top of the editor column, as in a code
editor.

- **A single click on a card opens a preview tab**, its title in italics. There is at most one:
  the next single click replaces it rather than adding another. A search result and a Ctrl+clicked
  link open the same way.
- **A double click opens a kept tab**, upright, which stays until closed. Double-clicking the
  preview tab's card, or its tab, keeps it.
- **Editing a preview tab keeps it.** A change you have not saved is never replaced away by a
  click on another card.
- A card whose zettel is already open focuses its tab instead of opening a second.
- **A tab is dragged** to reorder it in its bar — dropped on a tab it goes before it — or onto
  another pane to move it there, where it is kept rather than a preview.

A tab shows the title and an `x`, with a dot in place of the `x` while it has unsaved changes.
Closing a tab with changes asks first — **discard** or **keep editing**, with **don't ask
again** — the calendar's prompt and the same Mine-wide setting.

**Right-clicking a tab** opens a small menu at the pointer: **close**, **close others** and
**close all**, the last two within that tab's own pane. Closing several with unsaved changes asks
once — "Discard the changes in 3 zettels?" — and keep editing closes none of them, the unchanged
included. Escape or a click elsewhere closes the menu.

### Split

**Two toggles at the right end of the top left pane's tab bar** split the editor: **split right**
(a rectangle halved by a vertical line) adds a second column of panes, **split down** (halved by a
horizontal line) a second row. So the editor is 1×1, 2×1, 1×2 or 2×2, and nothing else; a toggle
that is on shows pressed. A new pane is empty.

**Each pane is an editor group of its own**, as in a code editor: its own tab bar, its own focused
tab and its own preview. **A card, a search result or a link opens in the pane last worked in**,
whose focused tab is underlined. A zettel is open in one pane at most: its card focuses it where
it is, since two editors on one draft would have to be kept in step.

**Switching a toggle off closes the panes it made, and their tabs.** If any has unsaved changes it
asks first, once for all of them; keep editing leaves the split as it was. A pane whose last tab is
closed stays, empty: panes come and go by the toggles only. The split and every pane's tabs are
remembered with the tabs. A phone has no split and shows one zettel at a time.

## A zettel open

Under the tab bar, **the tags row** at the left and **the trashcan** and **the disk** at the
right, then the body in [the editor](#the-editor), and under it the [backlinks](#backlinks). The
editor and the backlinks are the rest of the column and scroll together.

**The text uses the pane's width.** Its margin left and right is a phone's — `0.8rem` — at every
width, so a wide window is not a narrow column centred in empty space while a narrow one is cramped
at the edge. It stops at **80rem** and centres from there, so a single pane on a very wide screen
still has lines that can be read across; the tags row and the backlinks share the same edges.

**Its scrollbar is a thin line**, in the accent (`--link`), on no track: on a long zettel it says
where you are and moves down as you read, and is otherwise out of the way. It is the browser's own
scrollbar, styled, so it can still be dragged — as thin as each browser allows, which is thinner in
Chrome than in Firefox, and on a phone the system's own indicator. Only the editor's has it; the
zettel list has none at all.

```
#home #ideas                                   [trash] [disk]   something has been changed
#home #ideas                                   [trash]          opened, nothing changed
Tags                                                   [disk]   a new one; disabled until line 1 is a # heading
```

**The tags row** is notes': `#home #ideas`, or a muted `Tags`, opening a popup with a checkbox for
every tag any zettel carries and a box for a new one. The frontmatter is never shown in the
editor; it is the app's to write.

- **The disk**, or **Ctrl+S** with the tab focused, saves: one commit, a new `updated`, and the
  tab **stays open** — a zettel is worked on, not glanced at, so saving is not leaving. The disk
  appears only once something differs from the file.
- **The trashcan** asks the browser's own confirm, deletes the file and closes the tab.

**A new zettel** opens with `# ` on its first line and the cursor after it. Nothing is written
to the repo until the disk; a `+` thought better of leaves no file.

**Unsaved work survives the app being closed.** A phone, iOS above all, kills an app left in the
background, and coming back reloads it. So every tab's unsaved draft is **kept on the device** as
it is typed — never committed — and the open tabs with it: a reload, a crash or a killed app
reopens the same tabs, the preview one included, each with its draft and its disk showing. A
draft is dropped when it is saved or discarded. If the file changed underneath a kept draft — a
pull brought another device's edit — the draft still wins on screen and the disk still shows; the
save is then a conflict like any other, and both versions are kept.

## Backlinks

Under the body, **every zettel that links to this one**, as a list of titles, the most recently
updated first, each opening its zettel as a preview tab like a card. With none, the list is not
there at all. They are read from the saved files, so a link just typed in another tab appears here
once that tab is saved. This is what turns a pile of notes into a web: a link written once is
followable from both ends.

## The editor

**A live preview, as Zettlr's.** The text is markdown and stays markdown, but a link shows as its
words, a `[[id]]` as its title, an image as the image, a heading in its size and `**bold**` as
bold — **except on the line the cursor is on**, where the raw markdown is shown and edited. What
you are typing is always the real text; what you are not is always readable. It is drawn by the
same renderer as the cards, so a zettel looks the same open and in the list.

**Lists continue.** Enter on a line starting `- ` (after any indent) starts the next line with
the same indent and `- `; Enter in the middle of one splits it into two bullets. Enter on a bullet
with nothing after its `- ` takes the `- ` away and so ends the list. Only `- ` continues, and a
bullet is shown as typed, its dash a dash.

**Fenced code blocks**, ```` ```python ```` to ```` ``` ````, are drawn in the monospace on a tint,
as one block. There is **no syntax highlighting**: the vendored CodeMirror carries no language
packages, and a grammar per language is a lot of bundle for notes. Away from the cursor the two
fence lines fold to a thin line, the opening one naming the language at its right; with the cursor
anywhere in the block they are raw. **Nothing inside is rendered** — a `#` in Python is a comment,
not a heading — `[[` suggests nothing, and Enter does not continue a bullet but keeps the line's
indent; **Tab** indents by four spaces, at the cursor or every selected line. A fence never closed
runs to the end of the zettel, as on github.com.

It is loaded **only when the first zettel is opened**, so the list is on screen at once.

## Keys

- **Ctrl+K makes a link.** The selection, if any, becomes the link's words. If the clipboard holds
  an `http`, `https` or `mailto` URL it is already pasted between the parentheses; otherwise the
  cursor waits there. The browser asks once for permission to read the clipboard; refused, the
  parentheses are simply empty.
- **Ctrl+F** finds within the zettel, **Ctrl+H** finds and replaces.
- **Ctrl+S** saves the focused tab.
- **Ctrl+Shift+F** opens the search over every zettel, from anywhere in the app.
- **Ctrl+B** hides or shows the tag list and the zettel list, from anywhere in the app.
- **Pasting an image** opens [the image popup](#images) and inserts `![](…)` at the cursor.

Ctrl+K, Ctrl+F and Ctrl+H take the key from the browser only while the editor has focus;
elsewhere the browser's own find and history are left alone. A phone has no keyboard for them and
gets nothing in their place — no toolbar: `[[` and `[]()` are typed, the camera button inserts
images, the magnifier searches.

## Images

An image pasted into the editor, or chosen with the camera, is **compressed before it is
committed**: a phone photo is several megabytes, and a repo of notes should not be a repo of
photos. The **image popup** shows the image and two rows of quick choices:

| | choices | preselected |
| --- | --- | --- |
| Width | 1200, 800, 600 px, or original | 800 |
| Quality | 100, 70, 50 | 70 |

Width and height boxes beside them take any size, **the ratio locked**: typing one sets the other.
An image narrower than the chosen width is never enlarged. The popup shows the file size the
choice will make; its disk inserts the image, its `x` inserts nothing. The output is always
**JPEG**, the one format every browser can encode, iPhone included; a transparent screenshot loses
its transparency.

**The file is named by its content**, a hash of the bytes, under `zettelkasten/imgs/`, so the same
image pasted twice is one file. It is committed **with the zettel's save**, so a discarded draft
leaves no image behind, and it **comes to every device with the pull**, so a zettel's images are
there offline as its text is.

## Renaming a tag

The pen beside a tag in the tag list asks for a new name, normalised like any tag, and rewrites
`tags` in **every zettel that carries it, as one commit**. A zettel that already carries the new
name keeps it once. **`updated` is left as it was**: a renamed tag is not an edit of the zettel,
as a pin is not an edit of a note. An open tab's tags row shows the new name. The filter and the
tag list follow, the renamed tag ticked if the old one was.

## Search

Mine's search over `zettelkasten/` and nothing else. The title is the first `#` heading, the date
is `updated`, and the tags are searched too. A result opens the zettel as a preview tab and
closes the search. Search ignores the filter.

## The filter, the settings and the logs

**The filter** is the notes filter: a Tags row, any of the ticked tags shows, `untagged` adds the
zettels with none, nothing ticked shows everything, the count on the funnel, remembered per
device. A tag no zettel carries any more drops out of it.

**The settings** are a centred panel with Mine's three shared rows — **Theme**, **Date format**,
**Confirm discard** — and nothing of its own: the list is one column at every width, so there is
no column count to set.

**The logs** are Mine's shared logs panel.
