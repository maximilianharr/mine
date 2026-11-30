# Calendar — technical requirements

File format and rendering for [REQUIREMENTS.md](REQUIREMENTS.md). Sync, caching and writes are
in [../TECHNICAL-REQUIREMENTS.md](../TECHNICAL-REQUIREMENTS.md).

## Paths

```
calendar/2026/04/2026-04-18-1400-k3f9.md     one-off entry
calendar/2026/04/2026-04-25-0000-ov1q.md     occurrence override
calendar/recurring/trash-p7qm.md             entry with a recurrence rule
calendar/groups.md                           group -> colour and label
calendar/settings.md                         kanban anchor and interval
```

The whole folder is mirrored locally, so the path is not a loading optimisation. It is for
humans: the repo browses chronologically on github.com, and no directory grows past a month of
entries. `-k3f9` is 4 random characters, **not** a counter — two devices creating entries offline
on the same day must never mint the same name. No title slug, so retitling is never a rename.

**The path is never the source of truth.** It is derived from `start` at creation; after a move
or an override the two can disagree. Always read `start`. Changing an entry's date is a rename,
which is a delete plus a create in one commit.

Entries with a `recurrence:` rule live in `recurring/` rather than the date tree, because an
open-ended rule must render in months it was not created in and there is no month folder to find
it under.

## Frontmatter

RFC 5545 (iCalendar) naming wherever one exists, so `.ics` export is close to a field copy.
**Empty keys are omitted, never written as `None`** — `None` is a YAML string, not null, and a
parser hands back the text `"None"`.

| Key | Applies to | Notes |
| --- | --- | --- |
| `title` | both | required |
| `type` | both | `event` or `task` |
| `start` | both | `DTSTART`. A bare date (`2026-04-18`) is all-day; a timestamp (`2026-04-18T14:00:00Z`) is an instant |
| `end` | both | same value types as `start`; omitted when a single all-day item. **Inclusive**: an all-day `end` is the last day, not the day after |
| `group` | both | a name, resolved through `groups.md` |
| `stage` | `task` only | `todo` / `doing` / `done` |
| `important` | both | `true` when important; absent otherwise, never `false`. Ours, no RFC 5545 equivalent |
| `location` | both | free text |
| `alerts` | both | minutes before start, `0` = at start. Stored and exported only; nothing fires in the background |
| `participants` | both | list of email addresses |
| `recurrence` | both | RRULE string, e.g. `FREQ=WEEKLY;BYDAY=SA` |
| `exdate` / `rdate` | recurring | occurrences to skip / extra occurrences |
| `status` | override | `cancelled` removes the occurrence. The only value used |
| `series` | override | id of the recurring file it belongs to |
| `recurrence-id` | override | the original occurrence date this file replaces |
| `conflictOf` | conflict file | written by sync |

No `duration` key — it is `end - start`.

`end` is **inclusive**, which is the one place the format departs from RFC 5545: there an
all-day `DTEND` is exclusive, so a Monday-to-Wednesday trip ends on the Thursday. Here it ends on
the Wednesday — the file says what the popup asked for and what a person reading the repo by hand
would mean — and an `.ics` export is the place that adds the day back. A timed `end` at midnight
is read as the end of the day before, so `22:00`–`00:00` covers one evening rather than two days.

An occurrence therefore carries two day keys: `dayKey`, the day it starts, and `endDayKey`, the
last day it covers. The range query is an **overlap** — `dayKey <= to && endDayKey >= from` —
rather than a test of where it starts, and a recurring entry's rule is expanded over a window
widened by the length of one occurrence, or an occurrence that began before the range would
never be generated at all.

There is no `priority` key. It was RFC 5545 `PRIORITY` and a scale of 1 to 3; importance is a
yes or no, so the scale had nothing to say. A file carrying one is not read for it, and the key
goes the next time the entry is saved, along with anything else the form does not own.

Type and time are independent: `type` decides whether the entry has a stage - `important` is
not a task's any more - and the value type of `start` decides whether it is all-day or timed. A task is usually all-day, but may carry a time
and then renders at it.

There is no `estimate` key either. It was a task's size in days, it was never read by anything
but its own field, and a number nobody acted on is a field that only asks to be filled in. A
file carrying one is not read for it — and unlike `priority`, **it is not taken out on the next
save**: the form does not own the key any more, so it survives untouched like any other key the
form never wrote, and the only thing that removes it is a hand that opens the file.

`stage` is a task's only progress field; there is no `done` key. A `stage` that is absent or is
not one of the three reads as `todo`.

`status` is deliberately *not* the stage field. It already means cancellation on an override,
and one key cannot carry both without an override's cancellation reading as a kanban column.

The bare-date form matters. An all-day task stored as `2026-04-18T00:00:00Z` lands on the wrong
day outside UTC and shifts twice a year on DST.

The markdown body is the entry's content and is preserved byte-for-byte by anything that does not
explicitly edit it.

## Moving by whole days, and to another time

A drag onto another day is `moveToDay(occ, day)` in `data.js`: the difference in days from the
occurrence's own day, applied to `start` and to `end` alike by `shiftDays`. A bare date moves as
a bare date; an instant is read as wall-clock date and time in the configured zone, the date is
moved, and the same time is resolved back to an instant with `toInstant` — so a 09:00 stays 09:00
across a DST change, which adding 24 hours a day would not do. The write is `patchOccurrence`,
so a plain entry is renamed into its new date folder and an occurrence of a series becomes an
override, exactly as a date changed in the popup would.

Dropped in the hour grid, a timed block is `moveToDay(occ, day, mins)`: `mins` is where the
copy's top edge is in the column, in quarters, worked out in `views.js` as the copy moves and
capped so that the block's length still ends by 24:00. The start is that wall-clock time on that
day, resolved with `toInstant`; the end is the start plus the block's old length in milliseconds,
so a block keeps its length exactly. `drag.js` hands the view an `over(ghost, target)` call on
every move for this, which is also what rewrites the copy's time, and takes `axis` as a function
so the day view can lock the copy to its column at pick-up.

## Overrides

A recurring file states the rule only. Anything that happens to a *single* occurrence — ticked,
moved, retitled, cancelled — is an override file in the date tree carrying `series:` and
`recurrence-id:`, holding only the keys that differ. The rule file is never rewritten, and since
each override is a fresh path it cannot conflict, even when two devices do it offline.

`exdate:` covers a plain skip where there is nothing to record — what the popup's trashcan writes
when the scope pair says `this`. It takes any override file for that occurrence with it, in the
same commit: the expansion tests `exdate` *before* it looks an override up, so a file left behind
would be read by nothing and shown nowhere.

## Rendering a range

1. Collect dated entries whose `start` falls in the range.
2. Expand every rule in `recurring/` over the range; drop dates in `exdate`, add `rdate`.
3. Replace an occurrence with the override matching `series` + `recurrence-id`; an override
   marked cancelled removes it. **An override that moves its occurrence is expanded where it
   now is**: its `recurrence-id` joins the rule's own dates whenever the override carries a
   `start`, and the covers test that follows keeps it only where it lands. Looking overrides up
   by the rule's dates alone drew an occurrence dragged from the 1st to the 30th in no view that
   held the 30th without the 1st.
4. Drop groups and types switched off in the filter.
5. Sort: all-day first, then by start time.

Index overrides by `` `${series}|${recurrenceId}` `` once per load; a linear scan per occurrence
is what makes month views slow.

## RRULE

Full RRULE on read — files may be hand-written or imported. The UI *writes* only the seven
shapes its dropdown offers, plus the ends control:

| Dropdown | Written |
| --- | --- |
| does not repeat | key omitted |
| daily | `FREQ=DAILY` |
| weekly | `FREQ=WEEKLY;BYDAY=<start's weekday>` |
| every 2 weeks | `FREQ=WEEKLY;INTERVAL=2;BYDAY=<start's weekday>` |
| monthly on the x-th | `FREQ=MONTHLY;BYMONTHDAY=<x>` |
| monthly on the x-th weekday | `FREQ=MONTHLY;BYDAY=<n><DD>` |
| yearly | `FREQ=YEARLY` |
| ends on a date | `+UNTIL=<yyyymmdd>T000000Z` |
| ends after n | `+COUNT=<n>` |

Anything the dropdown cannot round-trip to one of those is held as **custom**: displayed as
text, not editable, and written back byte-for-byte unless the user picks a dropdown value. The
test is round-tripping, not parsing — `FREQ=MONTHLY;BYDAY=-1FR` parses fine and is still custom,
because no dropdown entry regenerates it.

`rrule.js` works in UTC. For an all-day rule, set `DTSTART` to UTC midnight and read only the
year/month/day back, never `getDate()` on a local Date — east of UTC that returns the previous
day. `UNTIL` must be written in the `Z` form.

## Groups

`groups.md` is a markdown file whose frontmatter maps a group name to a colour and a label. An
entry stores the name, so recolouring or relabelling is a one-file edit instead of a rewrite of
every entry, and there is no cap on the number of groups. Unknown group renders grey. It lives in
the data repo, so the mapping follows you across devices.

## Settings

Two of the settings are data, not preferences, and live in `calendar/settings.md`:

```yaml
---
kanban-anchor: 2026-01-05     # bare date: the first day of sprint 1
kanban-interval: 2            # weeks
---
```

With no `settings.md` at all the anchor is `2024-01-01`, a Monday, and the interval is 2 weeks.
That fallback is a constant rather than anything read off the device, so two devices still agree
on the numbering before the file exists.

They are in the repo because the sprint a task belongs to is *derived* from them. On the device
they would make the same file report a different sprint on a phone than on a laptop, and moving
a card would then write the wrong date. Everything else — theme, date format, time zone, week
start, show-calendar-weeks, the group filter, the board's orientation — is a device preference
in IndexedDB, the group filter under `calendar.hiddenGroups`, the type filter under
`calendar.hiddenTypes` (the unticked of `task` and `event`, empty when both show) and the orientation under
`calendar.boardOrientation`, which holds `horizontal` or `vertical` and is absent until picked.
Theme and date format are Mine-wide keys, not the calendar's.

The calendar's own zoom is **not** stored: `S.view.mode` starts at `M` on every open, as the
anchor starts at today and the sprint at the current one.

## Sprints

There is no `sprint` key. Sprint *n* runs from `anchor + (n-1) × interval` weeks for `interval`
weeks, and a task's sprint is whichever range its `start` falls in. So:

- the number can never contradict the date, because there is only the date;
- moving a card to another sprint is a write of `start` and `end` and nothing else;
- changing the interval renumbers every card at once, which is correct — it is one timeline.

Computed on bare dates in whole days, never through a `Date` at local midnight: the anchor is a
bare date and sprint boundaries must not shift by a day with the viewer's zone. A `start` before
the anchor has no sprint and the card is not on the board.

## Time zone

One IANA zone name, defaulting to `Intl.DateTimeFormat().resolvedOptions().timeZone`, decides
which day a timed entry falls in, its minute offset within that day, and what a wall-clock time
typed into the form means. A bare date never goes near it.

The offset is read off the zone's own wall clock with `Intl.DateTimeFormat.formatToParts`, so
daylight saving comes for free and no table is needed. Converting a typed time to the stored
instant takes **two passes**, because the offset depends on the answer: a time within an hour of
a DST change resolves on the first pass with the wrong offset and on the second with the right
one. A wall-clock time that does not exist — the hour a zone skips in spring — resolves onto the
real time just before the gap, which is stable: it reads back as that time instead of drifting on
every save.

Read the hour with `% 24`: some engines answer `24` for midnight under `hour12: false`.

**A native `<input type="time">` cannot be made 24-hour.** Chrome and Firefox render it from the
browser or OS locale; the `lang` attribute, CSS and every input attribute leave it alone. Since
every time the calendar renders itself is `HH:MM` by construction, the when popup's two times are
typed boxes with a parser (`hhmm` in `popup.js`) rather than that control. The two dates stay
native: a date picker is worth more than a format, and `<input type="date">` hands back an ISO
value whatever it displays.

An unknown zone name falls back to the device's rather than throwing, because a bad value in
settings must not stop the calendar rendering.

## Writes from the popup

The popup holds a draft and writes once. The disk is `createEntry` on a new entry, `updateEntry`
on a saved one, and `saveOverride` when the scope pair says `this` — so **one entry edit is one
commit**, and the occurrence the popup was opened with stays valid for as long as the popup is
open, because nothing has moved under it.

**The trashcan reads the same pair.** On a repeating entry `all` is `deleteEntry` on the rule
file, as it always was, and `this` is `skipOccurrence` — one `exdate` line plus the removal of any
override for that occurrence. One choice, read by both writes in the row it sits in, so there is
no second control to keep in step with it.

**Enter in a row does not submit.** The popup is a real `<form>`, so Enter in any of its inputs
used to trigger implicit submission: the key that ended a word ran the disk's handler and closed
the popup. One delegated `keydown` on `#f-rows` calls `closeRow()` and prevents the default
instead. It is on `#f-rows` rather than on each editor because that node is never replaced — only
its children are — and because `#fpop` is outside it, which is what leaves a field's own popup
alone without a second rule saying so. `e.shiftKey` bails out before anything, so Shift+Enter is
the browser's own newline and costs no code.

**Per-row write-through was considered and rejected**, and the reasons are worth keeping, because
each of them is invisible until it bites:

- the popup would have to re-point at the saved entry after every write. `S.reload()` rebuilds
  the model, so the occurrence held by the popup is a generation stale the moment a row saves,
  and its `baseOid` with it. The row that saved looks perfectly correct — it put the value there
  itself — and the *next* row's save goes out against a dead base and lands as a conflict against
  a file the user just wrote;
- a date change moves the file, the day being in the path and the API having no rename, so the
  popup would have to follow the entry to a new path mid-edit or write to one that no longer
  exists;
- several saves can queue before a drain, offline or faster than the chain runs, and
  `POST /git/trees` is handed one entry per queued item — so the same path would appear more than
  once in one tree, which the save-once popup cannot produce.

A draft has none of these, and the only thing it gives up is that the popup shows a value the
file does not yet hold. The disk appearing exactly when the two differ is what says so.

**`snapshot(D)` is what the disk and the prompt both read.** It already exists for the discard
prompt: the draft's editable parts, serialised, compared against the baseline taken when the
popup opened. The disk's presence is the same comparison, so there is one definition of *changed*
and not two to drift apart — a disk that shows when the prompt would stay silent, or the reverse,
is that one function having grown a second copy.

Switching the scope pair rebuilds the draft from the other file and **must retake the baseline**.
A baseline left behind reads as changed, which puts a disk in the top row of a popup nobody has
edited and makes every way out ask about changes nobody made.

## Modules

```
calendar/data.js      the model, the date and sprint arithmetic, and the writes
calendar/ui.js        DOM helpers, the icon set, and the state every view reads
calendar/views.js     year, month, week, day, and the day preview
calendar/kanban.js    the board
calendar/popup.js     the one entry popup: its rows, their inline editors, their writes
calendar/settings.js  the filter dropdown, the settings panel and the logs panel: the filter
                      button's and the hamburger's two errands
calendar/app.js       the top pane, navigation, the picker, the zoom, the menu, the search's
                      wiring, the sync line
shared/prefs.js       theme, date format, dock position and confirm discard, which belong to
                      Mine rather than to one app
shared/drag.js        press-and-drag, for a card, an entry and the top pane
```

`ui.js` holds the state in one object with `render`, `status`, `push`, `refresh` and `reload` as
slots the shell fills in, so a view can ask for a redraw or a background push without importing
`app.js` back and making an import cycle. The logs panel's `push now` goes through `refresh`,
which is the same serialised drain-then-pull the app runs on open and on focus.

**Dragging is pointer events, in `shared/drag.js`**, not HTML5 drag and drop, which never fires for a
finger. `draggable(host, { item, target, drop, start, end })` listens for a press on the host;
`item` says what the press picks up and `target(x, y)` what lies under a point, read with
`elementFromPoint` while the lifted copy has `pointer-events: none`. A touch lifts after a 400 ms
hold with less than 8 px of movement, and anything more is left to the browser as a scroll; a
mouse lifts after 5 px. Once lifted, a non-passive `touchmove` listener on the window cancels the
page's own scrolling — it is registered once, at load, because a listener added mid-gesture is
too late on iOS — and the scroller under the item is scrolled by the pointer's distance into its
48 px edge. The first click within 400 ms of a release is swallowed, so a drop is never also a
click on whatever it landed on. A held element carries `user-select: none` and
`-webkit-touch-callout: none`, or iOS raises its callout instead.

**The pane is docked by a class on `body`**, `dock-bottom`, read from `mine.barPosition` in
the KV store at boot and set by a drop, through `dockable()` in `shared/ui.js`. The stylesheet does the rest by `order` inside `#cal`'s
column — the sync line first, the view, the pane last and sticky at `bottom: 0` — and on a phone
gives the period row `order: 0` so the buttons are the lower row. The dropdowns need nothing:
`openPop` already flips a dropdown above its button when there is no room below. The pane is
`draggable` with `hold: 'always'`, so a mouse must hold too: every pixel of the pane is a button,
and a slightly sloppy click must not move it.

`FIELDS` in `popup.js` is built while the module is still evaluating, so anything it calls must
be a function *declaration* — a `const` arrow is still in its temporal dead zone at that point.

**There are three overlay mechanisms.** `openPop` positions a dropdown under the button that
opened it — the date picker, the zoom, the hamburger's menu and the filter. The search, which is
`shared/search.js`'s, is a `.pop` hung from the top of the screen and opened with `openCentred`'s
scrim. `openCentred` only
unhides something already placed by `.centred` — the settings panel, the day preview, the group
manager. `openRowPop` is the third, and the one thing that distinguishes it is what it does *not*
do: it raises **no scrim**. That is deliberate and it is the reason it cannot be one of the other
two. A field's popup is dismissed by a tap that must still reach whatever it landed on, so that
moving from one field to the next is one tap; a scrim would stop that tap, and two taps to change
field is the friction this whole shape exists to remove. The filter's category and stage lists
open the same way, over the filter, whose scrim already covers them. `justClosed` in `popup.js` is the other
half of it: the capture-phase click listener closes the popup *before* the row's own handler runs,
so without it the tap that closed a popup would immediately reopen it.

Both `openPop` and `openRowPop` place through one `place()` in `ui.js`, which flips the popup above
its anchor when there is no room below — a field row near the foot of a long entry popup is the
case that needs it.

`openFieldPop` looks its anchor up by `data-field` rather than taking the node. On a dismissing
tap the capture-phase listener re-renders the rows before the row's own handler runs, so by the
time that handler asks for a popup its node is detached and its `getBoundingClientRect()` is all
zeros. The handler itself still fires: a click's propagation path is computed at dispatch, so
detaching the target mid-dispatch does not cancel it.

The popup-over-a-popup layer — `#sub` and `#sub-scrim` — is no longer part of editing an entry.
It survives for the group manager alone, which is reached from the settings panel and edits no
entry, and so is still the one overlay below the top row's disk that writes.

The one popup means one builder. There is no `viewCard` beside `fillForm` any more: a row is
drawn from the same `FIELDS` entry whether it is showing a value or editing one, which is what
stops the two from disagreeing about a field — the preview showing the stage while the form hid
it was exactly that, in two functions that had to be kept in step by hand. `mode` on a `FIELDS`
entry is the whole of how a field is edited: `inline` puts its control in the row, `pop` in a
popup anchored to the row, `block` is the body.

**A row's height is held by CSS, not by what it contains.** `.frow` carries a `min-height` set by
the tallest thing a row can hold — its trashcan and its `x`, which a set row already carries shut
— and every control a row opens is shorter than that. Nothing in script measures or equalises
anything, so a row cannot change height by being opened.

A mechanism invented twice is how the day preview came to be anchored by script and then dragged
back to the middle with `left: 50% !important` — one rule undoing another, in two files.

Every icon comes from the one table in `ui.js`. The buttons in `index.html` are empty and are
filled by `icon()` at boot, so an icon cannot drift between a hand-written path in the markup and
the table the views draw from.

## Width

`#cal` carries **no `max-width`**: the pane, the calendar window and the sync line are as wide as
the browser. The cap lives on the board alone — `.view.vK .kb` is `max-width: 78rem` and
`margin-inline: auto`, in both orientations — so the pane cannot change width when the view does.
A cap put back on `#cal` for the board's sake is the mistake this split exists to prevent: it
narrows the pane with it, and the pane then jumps every time the board icon is pressed.

The year grid is capped at six columns rather than by a container width, with
`repeat(auto-fill, minmax(max(10.5rem, (100% - 5 * .7rem) / 6), 1fr))` against its `gap: .7rem`.
The `max()` is what stops `auto-fill` from adding a seventh track on a wide monitor while still
letting the grid reflow to four, three and two as it narrows. **The five gaps have to be
subtracted**: a bare `100% / 6` makes six tracks plus five gaps wider than the container, so
`auto-fill` fits five and a year reads as 5 + 5 + 2 — the opposite of the fix.

## Service worker version

The update banner compares versions rather than merely noticing a waiting worker. The worker
answers a `version` message with its `VERSION` constant; the UI shows "Update ready" only when a
waiting worker's version differs from the active one's. `reg.waiting` alone is not the condition
— a byte-identical worker can wait, and then the banner never goes away.
