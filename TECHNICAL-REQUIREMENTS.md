# Mine — technical requirements

How [REQUIREMENTS.md](REQUIREMENTS.md) is built. Everything here was verified against the live
API or on device on 2026-11-19; the device checks were
run by a throwaway page since removed — see [Platform findings](#platform-findings).

## Repos

| Repo | Visibility | Contents |
| --- | --- | --- |
| `maximilianharr/mine` | public | this app, served by Pages at `/mine/` |
| `maximilianharr/mine-data` | **private** | the markdown data |

Pages cannot serve a private repo without Enterprise, so data in the app repo would be
world-readable at a predictable URL. The token is scoped to the data repo only.

## Layout

One `manifest.json` with `scope: /mine/`, one service worker at the root. Subfolders are ordinary
pages inside that scope. `/mine/` and `/mine/calendar/` are the same origin, so they share one
IndexedDB — that is the whole mechanism behind "enter the token once".

```
/index.html /manifest.json /sw.js
/style.css  the shared base      /home.css  the tile screen's own
/shared/  apps.js  store.js  github.js  md.js  markdown.js  prefs.js
          ui.js  sync.js  search.js  drag.js  local.js  vendor/
/calendar/  index.html  app.js  data.js  ui.js  views.js  kanban.js  popup.js  settings.js
            style.css  icon.svg  sample/
/notes/   index.html  app.js  data.js  style.css  icon.svg  sample/
/zettelkasten/  index.html  app.js  data.js  editor.js  image.js  style.css  icon.svg  sample/
/memo/    index.html  app.js  style.css  icon.svg  sample/
          pipeline/  run.py  extract.md  memo.service  memo.timer   (the laptop's, not served)
/test/    run.sh  unit.mjs  serve.py  cdp.mjs  check-mine.mjs  check-calendar.mjs
          check-notes.mjs  check-zettelkasten.mjs  check-memo.mjs  pipeline.py
```

No build step: no bundler, no CI, no node_modules. `git push` deploys, every page opens from
disk, all paths relative so the `/mine/` prefix needs no config.

The checks in `test/` hold to the same rule: `run.sh` drives a headless Chromium over the
DevTools protocol with nothing installed, and what it covers — and the two mistakes that make
it lie to you — are in [TEST-REQUIREMENTS.md](TEST-REQUIREMENTS.md). One browser suite per app,
`check-<slug>.mjs`, discovered by `run.sh` rather than listed in it, over the harness in
`cdp.mjs`.

`shared/ui.js` is the chrome every app builds its screens out of: the DOM helpers, the icon set,
the three overlay mechanisms and the settings row. `shared/sync.js` is the sync line and the logs
panel. Both exist because both apps had their own copy: the drain-then-pull sequence was written
twice, the icon set and the overlays sat in `calendar/ui.js`, and the logs panel - which reports
on a queue shared by every app - was reachable only from the calendar.

Two couplings were cut to get them out of the calendar. `closePops()` took its list of overlays
from a literal naming the calendar's; it now takes it from `registerPops()`, which an app calls
once at boot, and the `aria-expanded` it resets is tracked by `openPop()` rather than named. The
icon set is shared for the verbs and the two conventions REQUIREMENTS.md states for all of Mine -
a green disk saves, a red trashcan deletes - and an app merges its own subjects in with
`addIcons()`; a second app drawing its own trashcan is how those conventions would quietly stop
being conventions.

`shared/search.js` is the search every app opens over its own folder. It reads the mirror with
`allFiles(folder)` and nothing else, so it is offline by construction, and it is given its
format rather than knowing one: `openSearch({ folder, title, date, fields, open })` names the
folder, the frontmatter keys for the title and the date, the further keys to search, and what a
result does when pressed. Its matching - `index()`, `find()`, `snippet()` - is pure and checked in
`test/unit.mjs`; the popup it builds itself and appends to the page, as `#search-pop`, so an app
needs no markup for it, only that id in its `registerPops()` list so its scrim and Escape close
it. Opening it re-reads the folder; `refreshSearch()`, called from an app's render, re-reads it
while it is open, so a result edited from the search reads as saved. The index is rebuilt on
every open rather than kept: a few thousand small files parse in milliseconds, and a kept index
is a second copy of the mirror that can disagree with it.

The header every app opens on is shared too, once a second app wanted one. `.topbar`, `.nav`,
the sync line, the dock zones and the popup's rows are in `style.css`; the press-and-drag is
`shared/drag.js`; and `dockable(bar, pos, onDock)` beside it makes a header draggable to the top or the bottom half
of the screen, sets `dock-bottom` on `body`, and stores the choice as `mine.barPosition`, which
`loadPrefs()` hands back with the theme. An app's own stylesheet keeps only what differs: the
calendar's centred period and its two-row phone layout. The discard prompt's *don't ask again*
is `mine.confirmDiscard`, read by `loadPrefs()` the same way, so every app's prompt obeys one
switch.

`shared/apps.js` exports the app list and is imported by the tile screen, `sw.js` and
`github.js`, so adding an app means editing one array, and its `files` are what the worker
precaches. The list is
written by hand on purpose: `install` uses `cache.addAll`, which rejects as a whole if any URL
404s, so a wrong entry fails loudly at install. A *missing* one fails silently, which is how
`shared/markdown.js` stayed out of the shell while `popup.js` imported it — an app installed and
taken offline before an entry was ever opened could not draw a details body.

## Adding an app

Everything shared is in place, so an app is its folder plus two one-line registrations.

1. **`/<slug>/`** with `index.html`, `icon.svg`, your modules, and `style.css` if it needs one.
   Also `REQUIREMENTS.md`, `TECHNICAL-REQUIREMENTS.md` and `sample/`, which is the convention
   [REQUIREMENTS.md](REQUIREMENTS.md) states for every app.
2. **The head of `index.html`** carries the same CSP, viewport and theme-color as the others,
   `../style.css` before its own stylesheet, and `icon.svg` as the apple-touch-icon. No
   `manifest.json`: there is one, at the root, and its scope covers every folder.
3. **`shared/apps.js`** — one entry: `{ slug, label, files }`. `files` are the app's own files
   beyond its folder index and icon, and they are what the worker precaches.
4. **`sw.js`** — bump `VERSION`. Nothing else: the shell reads the app list.
5. **`test/check-<slug>.mjs`**, importing `test/cdp.mjs`. `test/run.sh` finds it by its name.
   A fixture goes in `test/serve.py`'s `FIXTURES`.

What you do **not** have to build: the setup gate is a config read (`getConfig()`) and six lines
of HTML; the sync line and the logs panel are `createSync()` and `renderLogs()`; the icon set,
the overlays and the settings row come from `shared/ui.js`, the dockable header from
`shared/drag.js`; the markdown renderer and its
stylesheet are shared already. Data goes under `<slug>/` in the data repo, and device settings
under `<slug>.*` in `kv` — except the Mine-wide ones, under `mine.*`.

Two conventions the shared code assumes: an app that opens overlays has a `#scrim`, and it calls
`registerPops()` once with the overlays `closePops()` should close.

## Stylesheets

`style.css` is the **shared base**: the tokens, the form primitives, and the chrome every app
builds its screens out of - the icon button, the three overlay mechanisms, the settings row, the
logs panel and a rendered markdown body. Each app's own stylesheet loads after it and holds only
what is its own.

Every token is declared three times - once for the light theme, once inside the
`prefers-color-scheme: dark` query for the device's own choice, and once under
`:root[data-theme="dark"]` for the setting that overrides it - and that pair carry the same
values. The chosen palettes, `coffee` and `neutral`, are declared once each under
their own `data-theme`, after that pair, which they beat at equal specificity by coming
later. `applyTheme` also sets the `theme-color` metas to the pinned theme's `--bg`, and gives
them back their own media-keyed values for `system`. Beyond the colours themselves the set holds `--raise`, the surface a popup or a card
sits on, one shade above `--bg`; `--chip-bg`, the mix an entry's own
colour is drawn with, which differs between the themes because a dark page needs more tint; and `--serif` / `--sans` / `--mono`, so no stylesheet names a font family of its
own. **There are no web fonts**: the CSP is `default-src 'self'`, so every stack is system fonts
with a metric-compatible fallback behind the first name.

A colour that has to hold in both themes cannot be written in JavaScript, because the code
cannot see which theme is on. The calendar's three stage colours are the case: `STAGE_COLOR`
hands out `var(--todo)` rather than a hex, and an inline `style.color = 'var(--todo)'` resolves
against whichever theme is live. A colour that comes from the user's own data - a category's -
can only be the one hex they wrote, so the stylesheet mixes it against the theme instead: the
app sets `--c` on the element and the two `--chip-*` mixes do the rest.

`home.css` is the tile screen's own, loaded by the root `index.html` alone. It is there because
the tile screen is one app among the others: a full-width filled button and a 44rem body are its
choices, and while they sat in the base every app page had to undo them.

A rule in the base is a rule an app can no longer forget. `[hidden] { display: none !important }`
is the clearest case - a class rule setting `display` beats the UA stylesheet's `[hidden]`, so a
screen or a banner renders while still carrying the attribute. The calendar carried that rule and
the tile screen did not, which is why the root app showed "Update ready - reload" permanently.
The `.md-*` rules are the second case: `shared/markdown.js` is one renderer for every app, and
its stylesheet has to be shared with it or the second app renders a body unstyled.

Moving `.ib` into the base changed one thing on purpose. The kanban's `.knav` and `.kadd` carry
`.ib` and declare their own sizes; `.ib` used to come later in the same sheet and win, so those
sizes were dead. They apply now, which is what they were written to do.

`shared/md.js` and `shared/markdown.js` are two different jobs and stay two files. `md.js` is the
file envelope — it parses and serialises frontmatter and is imported by the paths that read and
write the repo. `markdown.js` renders a body for the screen and is imported only by UI, so nothing
on the file-IO path pulls a renderer in. It **returns a DOM node and never a string of HTML**, which
is what makes a body carrying a `<script>` tag harmless without a sanitiser to get right; what it
covers and why it is hand-rolled rather than vendored is in
[REQUIREMENTS.md](REQUIREMENTS.md#markdown-bodies).

## Fetching the repo

There is one read path, `pull`, and it is also the first mirror: with no stored ETag it fetches
the tree and every blob in it. A GraphQL query returning a folder's contents and blob SHAs in a
single request was built and measured — cost 1, 145 files in 6 s — and then never wired in,
because `pull` already handled the first run and the empty repo. It was deleted rather than left
as a second way to do the same thing; against a mirror measured in single-digit MB, fetched once
per device, the request count it saved was not worth a path nothing exercised.

**Do not use the tarball.** `GET /tarball/{ref}` 302-redirects to `codeload.github.com`, which
answers `access-control-allow-origin: https://render.githubusercontent.com` — one specific
foreign origin. `fetch()` applies CORS to the final response after the redirect, so it is
blocked, and the preflight an authenticated request needs returns 403. `api.github.com/graphql`
by contrast sends `allow-origin: *` and a 204 preflight allowing `Authorization`.

**A repo with no commits rejects the Git Data API outright.** Not just the ref read — `POST
/git/blobs` itself answers 409 "Git Repository is empty", so there is nothing to build a tree
from. Only `PUT /contents/{path}` can create the first commit. The first queued file goes that
way, and everything after drains normally once a history exists.

## Pull

1. `GET /repos/{o}/{r}/commits/{branch}` with `If-None-Match`. A 304 means nothing changed and
   costs no rate-limit quota, and no ETag at all means a first mirror.
2. On 200: fetch the tree **of that commit** (its `commit.tree.sha`, not the branch name, which
   can move between the two requests), diff blob SHAs, fetch only changed files, drop deleted
   paths — except a path still in the queue, which is a save made while the pull ran and not in
   the remote yet.
3. Only then store the commit's ETag. Stored on the 200, a pull that died on the tree or a blob —
   a phone resuming before its network is back — kept the ETag of a commit it never mirrored, and
   every pull after it answered 304 and reported `in sync` with the newest files missing, until
   someone committed again.

**Every request is `cache: 'no-store'`.** GitHub answers `cache-control: max-age=60`, and a push
clears the stored ETag, so the pull after it is a plain GET the browser would answer from its own
cache: the commit and the tree from before the push. That pull then deletes the note just pushed
from the mirror, and it reappears a minute later. A conditional GET is unaffected — a request
carrying its own `If-None-Match` bypasses the cache anyway, so the 304 still reaches the code.

**Always the whole repo, and deliberately no way to ask for one app's folder.** There is a single
`commitEtag` for the whole mirror, so a pull restricted to `diary/` would store the ETag of a
commit it had not mirrored, and the calendar's next pull would 304 against it and never see its
own files again. `pull()` used to take a prefix that did exactly this; no caller passed one, and
it was the parameter a second app would have reached for first. A per-folder pull would need a
per-folder ETag, and what it saves is one conditional GET.

Run on app open and on window focus. Background Sync does not exist in Safari, so all syncing is
foreground.

**A queue is drained first and the pull waits for it**, and the pull runs only if the drain got
through: whatever fails a drain — the token, the network — fails a pull too, and pulling over a
dirty queue rewrites the mirror underneath the changes still in it.

**One sync at a time across the whole origin**, under the Web Lock `mine-sync`. The queue and the
mirror are one IndexedDB shared by every tab and installed app, so ordering attempts within one
page is not enough: with the calendar and notes both open, a pull in one holding the tree from
before the other's push deleted the note just pushed from the mirror, and could store the older
ETag along with it.

## Writes — one commit per drain

Queue each change locally with the blob SHA it was based on, then drain the whole queue as one
commit via the Git Data API: `POST /git/blobs` per file, `POST /git/trees` with `base_tree`
(deletion = entry with `sha: null`), `POST /git/commits`, `PATCH /git/refs/heads/{branch}` with
the expected old SHA and **no force**.

One drain is one commit, so a move — delete plus create, because the date is in the path and the
API has no rename — cannot be half-applied, and a 20-item offline backlog is one commit.

**A drain removes the keys it read, never the store.** `queued()` returns each item with its key,
and the drain deletes exactly those keys when the commit lands. Clearing the store instead would
discard anything queued *while the drain was in flight* — a save made during a slow push — and
that loss is silent and total: the item's text stays in the mirror under the blob SHA it was
based on, and the next pull deletes the file for not being in the remote. The next drain picks up
those later keys. For the same reason the first commit into an empty repo now takes only its own
item out of the queue and leaves the rest where they are, rather than clearing and re-adding
them, which also keeps their queued-at times.

A rejected ref update means someone pushed elsewhere: pull, rebuild on the new base, retry. This
succeeds, because nearly every write is a create at a freshly generated path.

**True conflict** = a queued change whose base SHA no longer matches the remote blob **and whose
text differs from it**. Remote keeps the canonical path; the local version is committed beside it
as `<name>.conflict-<yyyymmdd>.md` with `conflictOf:`. Nothing is discarded and the queue never
jams.

**One tree entry per path, and no impossible deletion.** The queue is collapsed to the last
queued op per path before the tree is built, and a queued delete whose path is not in the remote
listing is dropped. `sha: null` on a path that `base_tree` does not contain answers **422
`GitRPC::BadObjectState`** and refuses the whole commit — and it refuses it identically on every
retry, so one such item wedges the queue for good. A file moved or deleted before the queue ever
drained is exactly that case, because a move is a delete of a path GitHub never saw: with the
date in the path, changing an unpushed entry's date queues `del <old>` for a path that was only
ever local. Dropping it is also what was asked for — the file is gone locally and GitHub has
nothing to remove. If every queued item turns out to be such a no-op, the queue is cleared and
no commit is made.

This is also why a concurrent delete from another device heals itself: the listing is re-read on
every attempt, so the path is gone from it and the entry is dropped rather than refused.

**A matching text is a receipt, not a conflict.** A drain that died between the ref update and
the queue being cleared leaves items behind whose base SHA no longer matches — because the remote
now holds our own commit. Those are dropped, not forked: the blob is fetched in that branch
anyway, so comparing it costs no request, and without the comparison the app forks its own
committed work into `.conflict` files on the next attempt.

**Every attempt is retried.** The queue is never a reason to skip a drain, including on 401/403:
the error is reported and recorded, and the next open or focus tries again. The user needs one
thing from a failure, which is to be told what it was.

## Binary files

Everything above is about markdown. There are two exceptions: memo's recordings, audio committed
as it was recorded ([memo/TECHNICAL-REQUIREMENTS.md](memo/TECHNICAL-REQUIREMENTS.md)), and the
[images](#images) a zettel carries. They go
through the same queue and the same drain, so an offline recording waits and is retried like any
save, and it lands in the same one commit as whatever else was queued.

`writeBinary(path, blob)` queues `{ op: 'put', path, blob, baseOid: null, at }`. It has a `blob`
where a text item has `text`, and it is **not written to the mirror**. The mirror holds `*.md`
only, and a pull would never read the file back.

- **Drain.** The blob is read as bytes and sent to `POST /git/blobs` base64-encoded, as text
  already is, so the tree, the commit and the ref update are unchanged. Into an empty repo,
  `PUT /contents/{path}` takes the same base64.
- **No conflict check.** A binary item is always a create at a freshly minted path and is never
  edited, so there is no base to compare and nothing to fork. The `.conflict` logic, which also
  assumes `.md`, is skipped for it.
- **Local mode** writes the `Blob` to the folder as it is. `FileSystemWritableFileStream.write`
  takes one directly. The disk check is skipped for the same reason as the conflict check.
- **Discarding the queue** drops it like any item. With no mirror copy, there is nothing to
  forget.

The IndexedDB queue stores the `Blob` natively, so a recording survives the app being closed
before it is pushed.

### Images

Unlike a recording, an image has to be **read back**: a zettel's image must show on the phone
that did not paste it, and offline. So an image is mirrored as its text is. The zettelkasten is
the only app that writes images today, but nothing below is its own: a pull mirrors any app's
`imgs/` folder, so notes can add images later without touching the sync.

- **Pull** takes every blob under an `<app>/imgs/` folder as well as every `*.md`, and stores it
  in the mirror as a `Blob`, with its SHA as any file's. An image is named by its hash and never
  edited, so after the first pull an image is fetched exactly once.
- **Local mode** reads `<app>/imgs/` from the folder the same way; the SHA-1 of its bytes is its
  `oid`.
- **Write.** A pasted image is held by the app's editor, not queued: it is queued with
  `writeBinary(path, blob)` **only when the body holding it is saved**, in the same drain, so a
  discarded draft leaves no orphaned image. `writeBinary` writes an image to the mirror as well,
  so it shows at once. A path already in the mirror is not queued again: the same hash is the same
  bytes.
- **Shown** through `URL.createObjectURL` on the mirror's `Blob`, which is what `img-src blob:` is
  for. A body's image the mirror does not hold is drawn as its alt text.

Removing an image from a body does not delete the file; another body may link the same hash.

**Mirroring every image is a bet on size**, and a safe one for years: at the popup's preselected
800 px and quality 70 a photo is about 100 KB, and ten a week is about 50 MB a year. What breaks
first is not the phone's quota (35 GB and more, see [Platform findings](#platform-findings)) but
a new device's first pull: one request per image, base64 a third larger than the bytes, against
5 000 requests an hour. **Past about 200 MB of images**, switch the pull to fetching an image the
first time it is shown and keeping it — one change, in the pull, and offline then lacks only the
images never viewed on that device.

## The sync record

One row in `kv` under `sync.last`, written inside `drain()` and `pull()` so that every caller is
covered — every app's refresh and every background push — and so the reason outlives the status
line, which the next focus overwrites.

`app` is the folder the attempt was made from, read off the path and checked against `APPS`. It
used to be a literal test for `/calendar/`, which would have named every later app `mine`.

`{ at, lastAt, count, app, op, outcome, status, detail }`. A repeat of the same op, outcome and
status bumps `count` and `lastAt` rather than appending, because a wedged queue is retried on
every window focus and twenty copies of one 403 would bury the pull that explains it. A 304 pull
is not an attempt at anything and is not recorded. It is one row and not a history: what is worth
knowing is what is failing and for how long.

Queued items carry `at`, the time they were queued, so a backlog can be told from a jam.

**Discarding the queue repairs the mirror.** `discardQueue()` clears it, forgets the local copy
of every path it held, and drops the ETag — the next pull then restores exactly what GitHub
holds. Forgetting the queue alone would leave unpushable text in the mirror filed under the blob
SHA it was based on, which every later pull would compare as equal and skip forever.

## Local mode

`shared/local.js`. The config is `{ mode: 'local', dir, name }`, `dir` being the
`FileSystemDirectoryHandle` from `showDirectoryPicker`, which IndexedDB stores as it is. The mirror
and the queue are unchanged, so no app and no view knows which mode it is in: `pull()` and
`drain()` in `github.js` hand over to `readFolder()` and `writeFolder()` when the mode is local, and
everything above them — the lock, drain-before-pull, the sync record — is shared.

- **A file's `oid` is the SHA-1 of its text**, standing where the blob SHA stands. A read walks
  the folder, skipping every dot-folder (`.git` above all) and anything not `*.md`, and takes the
  disk's text wherever its hash differs from the mirror's — the same diff a pull makes on blob
  SHAs, with the same exception for paths still queued.
- **A write checks every queued item against the disk before writing any**, as the GitHub drain
  checks against the remote tree, and the same rules follow: base differs and text differs is a
  `.conflict` copy, base differs and text matches is a receipt. Checked one at a time instead, a
  path saved twice — both items carry one base — conflicts with its own first write. Then the
  last op per path is written, creating folders as needed; a delete of a path not on disk is
  nothing.
- **Permission.** `queryPermission` on every read and write; `requestPermission` needs a user
  gesture, so it runs only from a click on the sync line, which `createSync` arms with a
  capturing listener when a sync fails for access — and which stops that click there, so an app
  whose line opens the logs panel does not also open it.
- **Wording.** `sync.js` holds the words for both modes in one table. GitHub mode keeps its own,
  since they are what a failed push gets searched for by.
- No network, so nothing to add to the CSP.

## Service worker

Registered `{type: 'module'}` so it can import `shared/apps.js`. A version constant names the
cache; install precaches the shell. Same-origin requests are cache-then-revalidate.

Requests off our own origin — the API, whichever host it is on — **bypass the worker entirely** — caching an API response would hand
back a stale ETag and silently break sync.

A new worker waits; the UI offers "Update ready — reload" and `skipWaiting()` runs only on tap —
of that banner, or of **Reload app** in Mine's settings, which calls `registration.update()` first.

**The offer is gated on the version, not on a worker waiting.** The worker answers a `version`
message over a `MessageChannel` port with its `VERSION` constant, and the page compares the
waiting worker's answer with the active one's; equal answers mean no banner. A worker that is
byte-identical to the running one can sit in `waiting` indefinitely, and `reg.waiting` alone as
the condition is what makes the banner appear on an app with no update and never go away. A
worker too old to answer reports `null` after a 1.5 s timeout, which differs from a real version
and so still offers the update.

**The worker narrows the CSP to this device's host.** Every page it serves gets a
`Content-Security-Policy` header with `connect-src 'self' <api base>`, the API base read from the
stored config — or `connect-src 'self'` alone in local mode, which needs no network. A header
policy and the `<meta>` one are both enforced, so the effective rule is the narrower one. With
nothing stored it adds no header, because the setup screen must test whatever host is typed into
it before anything is saved. See *Token and CSP* for why the `<meta>` rule is wide.

## Token and CSP

Stored plaintext in IndexedDB with its expiry: as safe as the unlocked device. The threat that
matters is injected script on our own origin, closed off by policy rather than encryption. Every
page's `<meta>` carries:

```
default-src 'self'; script-src 'self'; connect-src 'self' https:;
require-trusted-types-for 'script'; base-uri 'none'; form-action 'self'
```

**The zettelkasten's page adds `img-src 'self' blob:`**, and it is the only one that does. Its
images live in the private data repo, which no `<img>` can load by URL with a token, so they are
shown from the mirror as object URLs ([Images](#images)). Nothing else is allowed: an `https`
image in a body is never fetched. An app that starts showing images adds the same.

**`connect-src` is `https:` because the GitHub host is chosen at setup.** The `<meta>` is the same
file for every device, so it cannot name a host only one device knows; it used to say
`https://api.github.com`, which an Enterprise host can never pass. Keeping injected script out is
therefore what protects the token, not where it may connect to:

- `script-src 'self'` and no CDNs, as before.
- **Trusted Types** make the browser refuse HTML strings at `innerHTML` and the other injection
  sinks. Every view is built with `createElement` and `textContent`, so this costs nothing and
  must stay that way. The two exceptions — a tile's own `icon.svg` parsed, and `sw.js`
  registered, whose URL is a sink too — go through one policy named `mine` in `app.js`. Chrome, Edge and Safari enforce it; others ignore it.
- `base-uri 'none'` and `form-action 'self'` close the two holes `default-src` does not cover.
- The service worker adds a header narrowing `connect-src` to this device's API base (see
  *Service worker*). The wide rule alone applies only on a first visit before the worker is
  installed and on a hard reload, which skips the worker.

**The API base comes from the host.** The config is `{ host, owner, repo, branch, token,
expiresAt }`; a missing or empty `host` — every config stored before the field existed — is
`github.com`. `github.com` is `https://api.github.com`; a host ending `.ghe.com` (Enterprise Cloud
with data residency) is `https://api.<host>`; any other host (Enterprise Server) is
`https://<host>/api/v3`. The REST calls are the same on all three.

**No CDNs, ever.** Dependencies are committed to `/shared/vendor/`, pinned by hand, with source
URL and version in `VENDOR.md`. The token is never written to a log, a URL, or the DOM.

The OAuth device flow is not an option: GitHub's `login/device/code` endpoints send no CORS
headers, so a fine-grained PAT is the only no-backend path.

## Dependencies

| What | Why not hand-rolled |
| --- | --- |
| `js-yaml` | Files are hand-edited and must parse as real YAML — quoting, multiline scalars, flow maps. A subset parser misreads them silently. |
| `rrule` | `FREQ=MONTHLY;BYDAY=-1FR` and DST-crossing weeklies are where hand-rolled expansion is wrong without telling you. |
| CodeMirror 6 | A live-preview editor on `contenteditable` has to get undo, IME composition, phone keyboards and the cursor across re-rendered text right; each is where hand-rolled editors stay broken for years. Its search panel is Ctrl+F and Ctrl+H. Used by the zettelkasten only. |

**CodeMirror is vendored as one prebuilt ES module**, `shared/vendor/codemirror.mjs`: its packages
import each other by bare name, which a page without a bundler cannot resolve. The bundle is made
once, outside the repo, from the pinned package versions, and `VENDOR.md` records the versions and
the exact command, and the one edit made to it — `style-mod` told to use a constructable
stylesheet on a document too, since the `<style>` element it otherwise writes is blocked by the
CSP — as it records the one edit to `rrule.mjs`. Committing a built file is not a
build step; the repo still runs from disk. The zettelkasten imports it **only when a zettel is
first opened**, so the list draws without waiting for it, and no other app ever loads it.

YAML *writing* is ours (~20 lines): we control the output shape, so no dumper is needed.

**Load with `CORE_SCHEMA`, never js-yaml's default.** The default is YAML 1.1 and parses
`start: 2026-04-18` into a JS Date at UTC midnight — silently shifting every all-day entry by a
day east of UTC. `CORE_SCHEMA` keeps it a string and still handles bools, numbers, flow maps and
quoted scalars. This is the same off-by-one the bare-date format exists to prevent, arriving
through the parser instead.

## Platform findings

Verified in both installed home-screen apps (iPhone/Safari, Pixel/Chrome) on 2026-11-19.

| | Result |
| --- | --- |
| Storage shared across paths | **Yes.** A marker written by `/mine/spike/` was read back byte-identical by `/mine/spike/sub/`, both reporting `STANDALONE`. Cross-path module imports work too. |
| `{type:'module'}` service worker | Registers on Safari as well as Chrome. No classic fallback needed. |
| `storage.persisted()` | **Already granted**, no prompt, on both. An installed app is exempt from the ~7-day eviction that applies to uninstalled sites, so the token and mirror survive idle periods. |
| Quota | 35 GB (iPhone), 56 GB (Pixel), against a mirror measured in single-digit MB. |

Not tested, and no longer relevant: whether separately-installed PWAs get isolated storage. That
expectation is why the one-app topology was chosen.

Re-run them after a major iOS release — two of the four results above contradicted the
documented platform behaviour, and that is exactly the kind of thing that regresses silently.
`git checkout 4039dea -- spike` brings the page back; it needs no token.
