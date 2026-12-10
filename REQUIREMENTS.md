# Mine

Mine is a set of PWAs (Progressive Web Apps) to digitalize ones personal or professional life.
The key idea is to save everything in a repo as markdown files. This can be calendar entries,
diaries, markdowns extracted from voice recordings / pdfs / .. These .md files can easily be
ported to new apps without a vendor lock-in and are processed via an (AI) assistant to help you
plan your day, keep track of tasks, remind you of memories a.k.a. a second brain.

To keep complexity to a minimum each use-case lives in a separate folder. e.g. the calendar PWA
lives completely in a 'calendar' folder as does the [zettelkasten](zettelkasten/REQUIREMENTS.md) and all the other apps. Each
folder contains a 'sample' folder with samples how the markdowns shall look, a REQUIREMENTS.md
describing how the PWA works and a TECHNICAL-REQUIREMENTS.md describing how it is built.

Two things are stored as something other than markdown. An image is a JPEG under its app's
`imgs/` folder, linked from the markdown — the zettelkasten's today
([zettelkasten/REQUIREMENTS.md](zettelkasten/REQUIREMENTS.md#images)). A voice memo is audio: the
memo app commits it as recorded, under `memo/audio/`. Turning it into markdown is a later step outside the app:
a script on a laptop transcribes each recording beside it and proposes the tasks and appointments
in it under `inbox/`, where memo's inbox takes or drops them
([memo/REQUIREMENTS.md](memo/REQUIREMENTS.md#the-pipeline)).

See [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) for how this is built, and
[TEST-REQUIREMENTS.md](TEST-REQUIREMENTS.md) for how it is checked.

## One app, one setup

Mine installs as **one** app on the phone, with one icon. The apps in the subfolders are pages
inside it, not separate installs.

This is what makes the central requirement work: **the GitHub repo and token are entered once,
in the main app, and every app in a subfolder uses them.** Verified on iPhone and Android.

## Main app

A tile per app: its `icon.svg` above its folder name. **The icon is drawn in the page's ink**, the
colour of the name under it: dark on the light themes and the paper-coloured ink on the dark ones
— `dark`, `coffee`, and `system` while the device is dark. An icon is an outline in
`currentColor`, which an `<img>` cannot inherit, so left alone it is black on every theme and all
but invisible on a navy page.

## First run

1. Open the app URL and add it to the home screen (iOS: Share → Add to Home Screen;
   Android: menu → Install).
2. The setup screen asks for the GitHub host (optional), owner, data repo, branch, and a
   personal access token.
3. The app tests the connection and reports clearly if it fails.

Settings are stored on the device only. The token is never displayed again after entry, and the
app warns 14 days before it expires.

**GitHub host** is for a data repo on GitHub Enterprise. Left empty it means `github.com`. Otherwise
it is the hostname the repo is browsed at — `github.company.com` for Enterprise Server, or
`company.ghe.com` for Enterprise Cloud with data residency. A pasted URL such as
`https://github.company.com/me/mine-data` is cut down to its hostname. The host is set once per
device, like the mode: a browser set up against an enterprise host stays on it, and switching
means **forget settings on this device** and setting up again. Settings show it as **Host**,
`github.com` when it was left empty.

Two settings belong to Mine rather than to any one app, and the same two rows appear in the main
settings and in each app's: **theme** (system, light, dark, coffee or neutral) and **date format** (auto, which
follows the device's locale, or `dd.mm.yyyy`, or `mm/dd/yy`). Both default to following the
device, so Mine looks like the rest of the phone until you say otherwise.

Two more device preferences are Mine-wide, though they live in the apps that use them rather than
in the main settings: **where an app's header is docked**, top or bottom, and **whether leaving an
edited popup asks before discarding**. Your thumb and your patience are the same in every app, so
docking the header at the bottom in one, or ticking *don't ask again* in one, holds in all of
them.

## Local mode

On a laptop, Mine can use a clone of the data repo instead of GitHub. The setup screen offers
**Work local** under the GitHub form, in browsers that have a folder picker (Chrome, Edge);
pick the root of the clone. Mine then reads and writes that folder and **never runs git**: you
push and pull it from the command line.

- Chrome asks for read and write access when the folder is chosen. Answer **Allow on every
  visit** and it does not ask again. If access goes back to asking — after you revoke it — the
  sync line says `folder access needed — click to allow`, and a click on it asks. Saves made
  meanwhile wait in the queue as they would offline.
- Changes made in the folder — a `git pull` — appear when the window next gains focus.
- A save made against a file that has changed on disk since it was read is kept beside it as a
  `.conflict` file, as against GitHub; the line says to resolve it in the clone and commit.
- The sync line and logs say *writing* and *reading* rather than push and pull. Settings shows
  the folder's name in place of repo, branch and token.
- The mode is chosen per device at setup. To switch, **forget settings on this device** and set
  up again.

## How Mine looks

**Paper, not screen.** **Light** is cream paper and black ink, taken from Adobe Color's most
popular "Neutral Palette", and the surfaces that sit above it — a popup, a panel, a card, a
tile — are a shade lighter than the page and edged with a hairline. That is what makes an
overlay read as lifted, so none of them needs a heavy border or a dark drop shadow. **Dark**
is a deep navy with paper-coloured ink and an amber accent. "System" follows the device
between these two.

Two more can be chosen, and choosing one pins it day and night: **coffee**, an espresso
near-black with surfaces stepped clearly above it, paper-coloured ink and an ember accent, and
**neutral**, the warm off-white Linen with a terracotta accent and no grey anywhere in it. The
phone's bar always follows the page.

**One accent**, a bronze on light, and an app highlights its own thing with it rather than naming a
colour of its own: the calendar's today is that accent. **Serif for what is read, sans for what
is operated** — a heading, a period label, an entry's title and a rendered body's headings are
set in Charter; every control, label and value is set in the system sans.

**Icons are outlines**, drawn on one 16×16 box at a 1.2–1.4 stroke.

One convention is the same in every app: **a save icon is green and a trashcan is red**, wherever
either appears — a trashcan is red even where it only clears one field of one entry, because the
rule is the icon, not the consequence. Both are **glyphs on no
background**: a save is a green disk, a trashcan is a red trashcan. **Nothing in Mine is a filled
green button.** The weight of a primary action comes from the icon being the familiar one in the
familiar place, not from a block of colour — and a save drawn like the rest of the row cannot be
mistaken for a background that means something. The `x` that closes or abandons something is
neither green nor red, and stays plain.

A second convention follows from it: **the `x` is rightmost in every popup**, and the row ends
trashcan, save, `x`. The way out of an overlay is in the same corner wherever you are, so leaving
one is never something to look for — and that corner is worth more to the button reached for by
habit than to the one aimed at deliberately. The save keeps its familiar place beside it, which
is enough, because what makes it findable is the green disk and not the edge of the card.

A third: **a filter has no checkboxes.** Every list in a filter — the calendar's categories,
stages and types, the tags of notes and the Zettelkasten — and the calendar's `important only`
are rows you click, and **a ticked row is highlighted** the way a selected tag is in the
Zettelkasten's tag list: the soft background behind it and its words in the full ink at bold,
where an unticked one is plain and muted. A column of boxes at the left edge was the one thing in
the filter drawn as a form, and it said less than the row itself can. "Ticked" in these documents
still names the state; it is the highlight that shows it. Settings toggles and the tags row's own
popup in an open note keep their checkboxes — they edit something, and are not filters.

## Markdown bodies

Every app keeps its text as markdown, so every app has to show it. **One renderer, in `shared/`,
used by all of them** — the calendar's details body and a note's body today, a zettelkasten note
and a diary entry next. Two renderers would drift, and a note that looked right in one app and wrong in the next
would be the plainest possible sign that these files are not as portable as the whole idea claims.

It is **deliberately small**, and covers what a personal note actually holds: paragraphs, `#` to
`###` headings, bullet and numbered lists, `- [ ]` and `- [x]` checkboxes, **bold**, *italic*,
`code`, links, and **images** — added when the zettelkasten became the first app to genuinely need
them (see [zettelkasten/REQUIREMENTS.md](zettelkasten/REQUIREMENTS.md#images)). No tables, no blockquotes and no fenced code blocks — each of them
is more code to own for something an agenda or a diary page rarely carries, and the app that first
genuinely needs one can add it then.

**Images and `[[id]]` are drawn only where an app asks for them**, as the zettelkasten does;
every other app shows them as text, exactly as before. **An image is drawn only from the repo**: `![](../../imgs/3f9a….jpg)` resolved against the file
it is in, and shown from the device's copy, which every pull keeps for every app's `imgs/`
folder. An image from anywhere else — an `https` URL included
— is never fetched; it shows as a link with its alt text. The CSP allows nothing else, and an
image fetched from a stranger's server is a request that tells them when you read your note.

A `[[id]]` shows as the target's title, or muted and struck through when no such zettel exists.

A checkbox is **rendered, not operated**: `- [x]` draws a ticked box, and ticking it is an edit of
the text like any other. A body is read far more often than its checklist is advanced, and a
tappable box would have to write a file from a screen whose whole point is that it writes nothing.

**It builds nodes, never HTML.** The renderer makes DOM elements and sets text, so nothing in a
body can turn into markup: a body carrying a `<script>` tag shows that tag as text. This is the
threat the CSP exists for — injected script on our own origin — and a data file in your own repo
is the likeliest thing to carry a stray angle bracket. A link is rendered only for `http`, `https`
and `mailto`; anything else stays text, so a `javascript:` URL is never something to press. Links
open in a new tab, because leaving the app would lose the view you were in.

It is hand-written rather than vendored. It is small enough to be, and the dependency table in
[TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) asks of everything in it what would be
wrong with hand-rolling it — for this, nothing.

## Search

Every app gets the same search, **in `shared/`, over that app's own folder**: the calendar's
magnifier searches `calendar/` and nothing else, and a zettelkasten's would search its own. It
runs on the device's full copy of the repo, so it works offline and **lists as you type**.

It is **one search for every app, so it knows no app's format.** Each app says when it calls it
which folder is its own, which frontmatter key holds the title and which the date, which further
keys are worth searching, and what opening a result does. Every markdown file in Mine should have
a **title** and a **date**; where an app names no key for one, the search falls back — the title
to the first `#` heading and then the file name, the date to a `YYYY-MM-DD` in the path — so a
hand-written note with no frontmatter at all is still found. Where an app *does* name its title
key, a file without that key is not a document: that is how a folder's own settings files stay
out of the results.

What is matched:

- **The body as text, not as markdown.** Emphasis, heading marks, list and checkbox markers and
  backticks are dropped before matching, and a link matches on its words rather than its URL.
- **Every word of the query**, each one anywhere in the title, the body or a named key, and each
  one **at the start of a word**: `dent` finds "dentist", `entist` finds nothing. Case and accents
  are ignored, so `cafe` finds "Café". There is no fuzzy or typo matching.
- **Titles first**: a file whose title holds every word is listed before one where the body had
  to help. Within each, the nearest date to today first, what is coming before what has been,
  and an undated file last.

A result is a row with the title, the date and a line of the body around the first match, the
matched words marked. The list stops at 50 and says there are more; an empty query lists nothing.
It hangs from the top of the screen rather than being centred, because the list grows as you
type and a centred box would move its own input on every keystroke — and on a phone the keyboard
covers the lower half anyway.

## Using it

- Changes appear instantly and are queued for GitHub in the background.
- A sync indicator shows: in sync / pending / error. It is also a button: pressing it opens the
  app's `logs`, which says what the last attempt did and what is still waiting.
- Offline, the queue is kept and sent when you are back online or reopen the app. **Every open
  and every window focus retries it**, whatever went wrong last time, because a queue nothing
  retries is a queue that never empties — a browser left reporting a count it can neither
  explain nor clear.
- Editing the same entry on two devices never loses either version: the other device's version
  keeps the file, yours is kept beside it and flagged, and the sync indicator tells you there is
  something to review. Nothing is discarded and nothing is silently overwritten — but the app
  does not interrupt you to ask which to keep, because by then you are somewhere else.
- Everything works offline, including dates and search, because the app keeps a full local copy.

## Reminders

**Mine cannot notify you while it is closed.** No browser can schedule a notification for later;
this is a platform limitation, not a missing feature. Alerts are stored with each entry and
exported, and nothing fires. Opening the calendar is the reminder.

## Updates

When a new version is deployed the app shows "Update ready — reload". It never updates while you
are in the middle of editing.

The banner appears only when the version waiting to take over genuinely differs from the one
running. A new worker can sit waiting while being identical to the active one, so "a worker is
waiting" is not the test — if it were, the banner would appear on an app with no update at all
and never go away. Reloading twice with no deploy in between must leave no banner.

Mine's own settings carry a **Reload app** button, the way to a new version when the banner is not
there: it looks for one, lets it take over, and reloads. With nothing new, or offline, it just
reloads.

Below it, **Pull** pushes anything queued and pulls, as opening the tile screen does, and says
how it went under the button without leaving settings. Under the host, repo, branch and token, the
settings name the **Version** this device is running — the service worker's `VERSION`, a date
and a counter bumped on every deploy, or `unknown` with no worker. There is no git commit to
show: with no build step, nothing can write a commit's hash into that same commit.

## Privacy

Your data lives in a **private** repo. The app itself is public, but it contains no data, and the
token is scoped so that it can only touch the data repo.
