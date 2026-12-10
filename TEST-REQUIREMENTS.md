# Mine — test requirements

What has to be checked before a change ships, and how. [REQUIREMENTS.md](REQUIREMENTS.md) says
what the apps do; this says how we find out whether they still do it.

There is no CI and no test framework. `test/run.sh` runs the model checks in node and then
drives a real browser against the real app, printing one line per check, so running it is the
whole of it:

```
test/run.sh                 the checks
test/run.sh --shot DIR      the checks, and a screenshot of each view into DIR
test/run.sh calendar        one app's browser checks, by the name in test/check-<app>.mjs
```

It needs `chromium` and node 20 or newer on the PATH, installs nothing, and writes nothing into
the repo. A failing check prints what it got and what it wanted, and the script exits non-zero.

## Why mostly a browser

Almost everything that has actually broken here is a layout or a wiring fault — a grid track
that will not shrink, a button that stops being wired when its markup moves, a key written into
the frontmatter that should have been left out. None of those show up in a function test, which
is why the bulk of the checks drive the real app.

The exception is the model arithmetic — dates, ISO weeks, sprints, recurrence expansion, the
zone conversion, and what a write actually serialises.
It is pure: `calendar/data.js` imports
nothing that needs a DOM, and `buildModel` takes files rather than reading them. A date bug there
surfaces in the browser as a cell in the wrong place, a minute into the run, which is the worst
possible instrument for it. So `test/unit.mjs` calls those functions directly and runs first.

## How the harness works

`test/unit.mjs` is plain node — no framework, no dependencies, same one-line-per-check output.
It imports `calendar/data.js` and asserts against values: that `addMonths('2026-01-31', 1)` is
the 28th, that `isoWeek('2027-01-01')` is 53, that an occurrence overridden in the date tree
reads as `done` while its neighbours read as `todo`, that a wall-clock time inside the hour a
zone skips in spring resolves to something stable rather than drifting an hour on every save,
and that an empty field is omitted from the frontmatter rather than written as `None`.

`test/serve.py` serves the working tree, plus one synthetic route per app,
`/__fixture/<app>.json`. The calendar's is a month of entries generated for *the month the checks
run in* — a fixture pinned to a fixed date would leave the month view empty and every check
green. It holds what has historically broken things: long titles, timed entries, a day with more
entries than a desktop cell shows, all-day items, a Saturday task.

**One browser suite per app**, `test/check-<app>.mjs`, over the harness in `test/cdp.mjs`. The
harness holds what is the same for all of them — the DevTools connection, the one-line-per-check
reporting, the viewport, the screenshot, and the readers and seeders for the shared store.
`run.sh` finds the suites by globbing their names rather than listing them, so adding
`test/check-diary.mjs` is all it takes for the diary to be checked. They share one Chromium and
run in turn, because they drive the same page target.

That sharing is the one thing to be careful of: **`seed()` clears every store before it writes.**
The suites run in the order the directory globs, so a seed that added to what was there would
make each suite's result depend on which ran before it — a theme chosen by the tile screen's
checks would be the theme another suite's colour checks read.

`test/check-mine.mjs` covers the tile screen, which had no suite at all until the sync line moved
into `shared/sync.js`. That is the reason it has one: the sequence that screen runs is now the
same code the calendar runs, so a change made for one app lands on the other, and the screen
nobody was looking at is the one that would break quietly.

Three things about the harness are deliberate and easy to get wrong:

- **The viewport comes from `Emulation.setDeviceMetricsOverride`, never from `--window-size`.**
  Chromium's headless mode lays the page out at a fixed 500 px and then *scales the capture* to
  the window size, so a 320 px screenshot taken with `--window-size` is a picture of a 500 px
  layout. It passes a fit check that a real phone fails. This cost an afternoon once.
- **The config holds a fake token.** The mirror is local, so every view renders from it; the
  push fails and writes a line into the sync indicator, which is correct and is not a failure.
  Nothing in the checks talks to GitHub, and no real token ever goes near a browser profile.
- **The microphone is fake.** `run.sh` starts Chromium with `--use-fake-device-for-media-stream`
  and `--use-fake-ui-for-media-stream`, so `getUserMedia` is granted without a prompt and
  records a synthetic tone. It changes nothing for a suite that never asks for the microphone.
- **A suite reports through `report()` and never its own counter.** `run.sh` adds up the exit
  codes, so a suite that printed `FAIL` and exited 0 would make a red run look green.

## What is checked

### The tile screen

**The setup gate.** That with nothing stored, the setup screen is the one shown, that it asks
for host, owner, repo, branch, token and expiry and nothing else, and that the token field is a
password field — the token is never a readable field, in Mine or anywhere. That the local option's
button reads **Work local**.

**The GitHub host.** That empty, missing (a config stored before the field) and `github.com` all
reach `https://api.github.com`; that `github.company.com` reaches
`https://github.company.com/api/v3` and `company.ghe.com` reaches `https://api.company.ghe.com`;
that a pasted `https://github.company.com/me/mine-data` is stored as `github.company.com`; and that
settings show the host.

**The CSP.** That every app's `<meta>` carries `connect-src 'self' https:`, Trusted Types,
`base-uri 'none'` and `form-action 'self'`. That a page served by the worker with a config stored
also carries a header narrowing `connect-src` to that config's API base — `'self'` alone in local
mode — and that with nothing stored it carries none, so setup can reach a host typed into it.

**A tile per app, each one opening its folder and drawing its own icon.** `naturalWidth > 0`,
not just that an `img` is in the markup: an app added to `shared/apps.js` without an `icon.svg`
beside it would otherwise pass. **The icon is drawn in the page's ink**: under `dark` and
`coffee` its stroke resolves to the theme's `--fg`, not black, and under `light` it stays dark.

**No update is offered when none is waiting**, and the banner is `display: none` rather than
merely invisible. A class rule setting `display` beats the UA stylesheet's `[hidden]`, so this
banner rendered permanently until that rule moved into the shared base —
[REQUIREMENTS.md](REQUIREMENTS.md) asks that reloading twice with no deploy in between leaves no
banner, and this is the check that holds it to that.

**The token expiry warning**: silent at 90 days, warning with the count at 9, and saying so
outright once it has passed.

**The sync line runs the same sequence the apps do.** That opening with a queue retries it
rather than reporting a count, that the failure reads as an error, that the queue survives a
failed push, and that the attempt is recorded with its reason. And that the record names the
screen that made it — `mine` here, `calendar` from inside the calendar. Note what this does
*not* prove: both answers were also right when `appName()` tested for the literal `/calendar/`,
so what catches a regression to that is a third app's suite asserting its own name. Write that
assertion when you write the app.

**The two Mine-wide settings are theme and date format**, with the same options every app
offers, the repo and branch named, the token never shown, the version shown being the running
worker's `VERSION`, **Pull** reporting its outcome under the button without leaving settings, and a theme chosen here applying at
once and still applying in an app opened afterwards, and a pinned palette pinning the phone's
bar to its page colour until system hands it back. That last one is the whole of what "one
setup, every app" means, in one check.

**The shared renderer**, called directly rather than through any one app's screens, because
every app shows its markdown through it. That `## Agenda`, a `- ` bullet, a `- [x]` and a
`- [ ]`, `**bold**`, `` `code` `` and a link render as a heading element, a list with a ticked
and an unticked box, a bold element, a code element and an anchor whose href is the link's — and
that a `javascript:` URL in the same text produces no anchor at all. That a ticked checkbox is
not pressable. That `<script>alert(1)</script>` puts that text on the screen and adds **no
script element to the document**: the renderer builds nodes and never markup, and this is the
check that keeps it so. That without options `![](../../imgs/a.jpg)` and `[[id]]` render as they
always have, with **no `img`**. That with `images: true`, the same text in a file at
`zettelkasten/2026/12/x.md` draws an `img` whose `src` is a `blob:` URL of the mirror's
`zettelkasten/imgs/a.jpg`, an image the mirror lacks is its alt text, and `![](https://…)` draws
**no `img` and makes no request**. That with a `links` map `[[id]]` is the target's title, or a
struck-through inert span for an unknown id.

**A pull that dies partway**, against a GitHub stubbed in the page with `window.fetch`: commit
`c2` adds a file, and the first tree request throws the `NetworkError` a phone resuming without a
network gets. That the failed pull **leaves the ETag it started from**, so the next pull fetches
the commit again and the file arrives — stored on the 200, it answered 304 and `in sync` for
good. That the tree is read **by the commit's tree SHA**, not the branch name. And that two
`createSync()`s refreshing at once — the calendar and notes open side by side — **never have two
requests in flight together**, which is the Web Lock and not the per-page chain. Each of the six
goes red with the fixes in `shared/github.js` and `shared/sync.js` reverted. The same tree carries
an image under `zettelkasten/imgs/` and a recording under `memo/audio/`: the image arrives in the
mirror as its bytes, typed by its name, and the recording does not.

**Local mode**, against a folder in the origin-private file system — a real, already-granted
`FileSystemDirectoryHandle`, since the picker cannot be driven headless — with `window.fetch`
made to throw, so any request to GitHub fails the run. That the setup screen offers the folder;
that a first read mirrors the markdown and the files under an `<app>/imgs/` folder and nothing
else — not under a dot-folder, not any other non-`.md` — and a second read changes nothing; that an image written by `writeBinary` is in the mirror before the
write and in the folder byte for byte after it; that a save and a delete reach the disk; that a path saved twice is
written once with no conflict; that a save against text a `git pull` has since replaced is kept
as a `.conflict` copy while the file keeps git's text; that a file git brought in is read on the
next refresh; that with permission back at `prompt` the line asks for it, a click grants and
reads, and that click does not also open the logs panel; and that settings name the folder.

### The calendar

**Every view fits a phone.** Day, week, month, year and kanban, at 320 and 360 CSS px, in light
and dark. The test is `scrollWidth === clientWidth`: nothing may extend past the screen, in any
view, at any width. 320 px is the floor because it is the narrowest phone still in use and it
leaves room for Android's display-zoom setting, which makes a wider screen behave like a
narrower one.

This is the check that earns its keep. The month grid once ran 1239 px wide at a 360 px
viewport, and it looked perfect on a desktop the whole time: a `1fr` track is
`minmax(auto, 1fr)`, and a cell holding a `white-space: nowrap` title has that whole title as
its minimum width, so seven cells grew to fit their text rather than sharing the screen. A grid
cell that holds text needs `min-width: 0` or it does not shrink. The other offender was the
period label in the top pane, which is long enough in the week and sprint views to overflow a
narrow phone on its own.

**One popup, opened on a row of text.** That clicking an entry — in a grid, in the day preview
and as a card on the board alike — opens a popup containing **no input, select or textarea at
all** until something in it is clicked, and that its top row runs trashcan, `x` with **no pen and
no disk** in it: a check for each one's absence is what keeps the old split from growing back.
That the type is shown as something not pressable on an entry that already exists, and as the
live pair on a new one. That a `+` or a click on empty space opens the same popup.

**The disk appears exactly when something differs from the file.** That a popup opened and not
touched has **no disk**; that changing any one thing — a row, a toggle, the title, the when —
makes one appear; and that putting it back by hand makes it **go away again**, which is the check
that the disk reads the same comparison the discard prompt does rather than a flag set on first
touch. That the disk is the **only** control in the popup that writes: no row, no toggle and no
list leaves anything in the repo on its own, read from the queue being empty until it is pressed.

**Every value is edited where it is read, and opening it does not move the row.** This is the
measurement the whole shape exists for, so it is a height and not a look: that an open row is
**exactly as tall as it was shut**, read off `getBoundingClientRect()` for the row that opened and
for every row in the popup, set and unset alike. A pixel of growth is a row below it having moved,
which is the eye losing the field it has just tapped.

For the title, the location and the participants: that clicking it puts an **input in
the line itself**, that the field's name is gone from the line and is the input's placeholder, and
that the row carries **a trashcan and an `x` and no save** — one save in the popup, in the top row
— with all three on the input's own line and the `x` rightmost, resolved from their top edges and
left edges. That **the title row carries neither**, the popup's own `x` being a thumb's width
above it. That the row's `x` **closes the row and keeps what is in it**, and still writes nothing.
That clicking a second row closes the first the same way.

For the when, the category and the repetition: that clicking it opens `#fpop`
**under the row**, that the row's height, its text and the number of rows in the popup are all
unchanged, that the row holds no control of its own, and that **no scrim is raised** — the tap
that dismisses this popup has to reach the row it landed on. That tapping a different row moves
straight to it in **one tap**, and that tapping the row it is already on **closes** it rather than
reopening it. That `#fpop`'s own `x` closes it and leaves the entry popup open. That no `#sub`
popup is opened by any of the eight.

**The when, and the flow that sets it.** That the row reads in halves — a weekday, a date with a
two-digit year, a time, then a dash and the end time alone on a single day, and two whole datings
on a span. That the flow opens **under the row with no scrim** and leaves the row's height and
text exactly as they were.

That tapping the **start half** enters at `Start date` with no back chevron and the day the field
holds marked; that picking a day advances to `Start time` and the 24 hours with the field's hour
marked; that picking an hour offers its four quarters **as whole times**; that picking one
advances to `End date` **with the start date highlighted**; and that the last step closes the
popup, the row then reading the span. That tapping the **end half** enters at `End date` whatever
the entry's shape. That on an **all-day** entry the flow is the two dates and nothing else.

That `‹` goes from the quarters back to the hours and from a step back to the one before, and
that the first step has none. That an **end before its start is clamped** to the start. That a
**digit** swaps a picker for a box in the chosen format, that Enter takes the date and opens the
time **as a box**, that Enter there moves to the end date **as a picker again**, and that a date
the calendar does not have — 31 February — is refused and the box goes back to the draft. That
leaving mid-flow keeps what the steps wrote, and that **none of it reaches the repo**: the queue
is still empty.

That only one is open at a time, an inline input and a field popup never both. That **Escape is
swallowed by a field popup and not by an inline row**: in a field popup it closes that and leaves
the entry popup open, and in an inline row it asks the discard question, the row staying as it is.
A new entry opens with its title row already an input, so a row that swallowed Escape would cost
two presses to leave the commonest popup in the app.

**One edit is one commit.** That editing four things in one popup and pressing the disk queues
**one** write, and that the file then holds all four values. This is the measurement a popup
writing per row could not pass, and it is the reason for the draft, so it is checked as a count
and not only as an outcome.

**The alert list and the repetition's two steps.** That the alerts open a list of `none` and
the five, that the one the entry holds is marked, and that picking one **writes it and closes
the list**. That a file holding two alerts shows them as a **custom row that cannot be picked**
and keeps them until one of the six is chosen.

That the repetition opens **the seven choices themselves**, with no `<select>` anywhere in it;
that picking one advances to the end condition — `never`, `on a date`, `after n times` — with
the current one marked; that `does not repeat` **ends the flow there**; that `on a date` opens
the month picker and writes an `UNTIL` into the rule; and that a hand-written rule the list
cannot express is a **custom row that cannot be picked** and survives untouched.

**The trashcan on a row.** That a set row carries one and an unset row does not. That
it clears the field in the draft — the row drops to its muted name and the disk appears — and that it does
**not** write on its own. That **clicking a row's trashcan does not activate the row**: the field
is cleared and no input appears, which is the same rule a kanban card holds to and matters more
here, the trashcan now being on the surface being tapped.

**A row shows its value, not its name.** That a set row's text is the value — `Work`, not
`Category Work` — and that the field's name appears **nowhere** in a set row. That an unset row
shows the field's name in its place, in the muted colour and not the plain one, resolved from the
computed colour against the two tokens rather than from a screenshot. That the **five** rows read
category, repeat, alerts, location, participants in that canonical order on a task and on an
event alike, with **details not among them** — it is the body at the foot, and a details row
appearing in the list is the body having been flattened into one; that **every one of the five
has a row whether it is set or not** once the chevron is open; and that **setting one does not move its row** — the index
of the row before and after filling it is the same — because a row that moves when it is filled
loses the field as surely as a row that grows.

**Picking a category closes its popup.** That tapping a group puts the label in the row and closes
the popup in one tap, with nothing pressed after it and the entry popup still open, and that
**nothing is written** — the queue is still empty and the disk is now showing. That the repetition
popup, by contrast, stays open when its dropdown changes, because a rule is the dropdown and the
ends control together.

**Times are typed and 24-hour.** That the when popup holds **four** boxes whose types are
`date, text, date, text` — never a native `<input type="time">`, which would take its 12- or
24-hour shape from the device's locale. That `9`, `900`, `0815`, `7:5` and `23:59` read back as `09:00`,
`09:00`, `08:15`, `07:05` and `23:59`, and that `25:00`, `9:70`, `noon` and `99` are **refused**,
the box going back to what the draft still holds. That the row does not restate the time while the
popup is open — that is what keeps it still — and reads it the moment the popup closes.

**A new entry is a draft like any other.** That a `+` opens the popup with the title row active
and **every other row live** — clicking one opens its editor — with the when seeded from where it
was created, and that the board's add field seeds the title and the stage, read off the title and
toggle rows.
That the **disk is disabled until the title has text** and enabled once it has, resolved from the
disabled state and not from how it looks. That closing it writes **nothing**: no file appears and
the queue is empty, which is what keeps a stray `+` from leaving an `Untitled` behind.

**The body.** That an entry's body is shown through the shared renderer — its heading is a
heading element — and is **rendered and shown in full** when the row is inactive — the whole
text, not a clipped line — and that clicking it replaces the rendered nodes with a textarea
holding the raw markdown, with its `x` at the foot. What the renderer does with each construct is
checked on the renderer itself, under the tile screen.

**The quick row.** That a new entry is an event whose row holds `24h`, `!`, and the three field
icons, and that choosing a task adds the stage between them — the stage alone, since important is
on every entry now. That stage cycles through three stages in three colours and back, the colour
being the button's background, behind a checkmark. That the category's **ball is drawn
in its category's colour** on the detail line when one is picked and in the row's ink when none
is. That
**important is a toggle and not a cycle** — two taps return it to where it started and there is
no third state to reach. That a tap on any of them
**changes the draft and not the repo**: the disk appears, the queue stays empty. That `24h` and
`!` never light with `--good`, because green is the
disk's. That the row sits **below** the when row, not above it — resolved from the elements'
document order, since a row that merely looks right can still be the old one.

**What the icons stand in for, and what they do not.** That the row carries all-day, the stage,
important, the category, the repetition, the alerts, the location and the participants **and no
names**. That with the chevron shut there is **no location or participants line** — on a new
entry and on one whose location and participants are set alike — and that opening the chevron
shows both, set or not, after the alerts and before the body, and shutting it hides both again,
the values **staying in the draft** while hidden — the chevron is display only. That a tap on the
pin or the person with the chevron shut **opens the chevron**, stored like a chevron tap, and puts
that line into typing; that with it open the tap puts the line into typing and **does not hide
it**; and that the pin and the person light by their value, not by their line being on show — a
tap on an empty one leaves it plain. That a field icon is **lit when its field holds something**
and plain when it does not, its value being in the label alone — and that it lights **in its own
field's colour**: the category's icon takes the background of the category it holds, read off
the `--on` the popup hands the stylesheet, with the ball on it knocked out in something else, so
an icon drawing a colour on itself cannot pass. That **tapping an icon opens
exactly what tapping its line opens**, anchored under the icon that was tapped rather than under
the row of the same name. That the chevron shows the lines, that `24h` and `!` share the first of
them **as two chips on one line**, that the stage line reads `Todo`, `Doing` or `Done` and
**cycles when tapped**, and that the state **survives a reload** — it is stored per device, like
the board's orientation. That the row fits 320px with every icon on it.

**An entry that lasts days.** In the model, in node: that an all-day `end` is the **last day,
inclusive**; that a timed end at midnight ends the **day before**, so `22:00`–`00:00` is one
evening and not two days; that an end before its start is no end at all; and that the range
query is an **overlap** — a range inside a span, one ending the day it starts and one beginning
the day it ends all hold it, and a range past it does not. That a **repeating** span that began
before the range is still generated, which is the check for a rule expanded over a window that
does not reach back far enough. The zone is pinned for these, since which day an instant falls
in is the viewer's question.

In the browser, against a fixture carrying one all-day span across three days and one timed span
across midnight: that the month shows the span **on all three days**, **rounded where it starts
and ends and flat where it goes on**, **first in each cell**, with its **title on every day**.
That the timed span is in the **top strip on both its days and in the hour grid on neither**,
reading its start on the first and its end **arrowed** on the last, and that the strip's corner
no longer says `all-day`. That the day preview for a day in the **middle** of a span lists it. At
360 px, across the weeks of the fixture's month: that **no cell of the top strip is wider than its
day's column** and the week grid does not scroll sideways — a title too long for its day is cut
short inside it, where it used to widen the column and push the week past the pane's edge.

**The filter, and the count on its button.** That the stage row opens the three stages. That switching a stage off **hides those tasks from the month
view** and leaves every event where it was; that `important only` keeps what is marked, **events
included**, and drops what is not. That the filter button carries **one per kind of narrowing** — two
switches on reads `2`, not the number of things hidden — that it is empty when nothing is
filtered, and that **both survive a reload**, which is what the per-device storage is for. That
unticking `Event` in the Type row hides every event from the month and leaves the tasks, that
unticking `Task` does the reverse, and that the Type row is **absent on the board**.

**That the `x` is the rightmost control in every popup**: the entry popup, each active row, each
field popup, the day preview, the filter dropdown and the settings panel. Resolved from the buttons' left edges, so a row that reads
correctly but was built in the old order cannot pass — and a check that only counted three
buttons would have passed on the old order, which is why this one reads their positions. That the
top row runs trashcan, disk, `x` in that order once the disk is showing.

**A repeating entry, which the fixture carries.** Nothing in it repeated before, so the scope
pair and the override paths had no entry to run against at all. That the pair is in the **top
row**, reading `this` and `all`, **right of the type marker** in document order, and named in
full — `This occurrence`, `All occurrences` — for a screen reader that has two words to go on.
That it is **on one line with the `x`** at 900px *and at 360px*: `.iconbar` wraps, so a pair that
stretched would put the trashcan and the `x` on a line of their own, and only the narrow
measurement can catch that. That **nothing of it is left among the rows** — no `.seg`, no
`.scope`, no line saying the entry repeats, no `skip this one`. That a save with `this` writes an
override and leaves the series file alone, and that the same change saved with `all` writes the
series and no override — the two must be checked separately, or a scope that is read but ignored
passes. That the **repetition row is absent** on an occurrence override, since only the series
carries the rule. That switching scope and then leaving **asks nothing** and leaves **no disk**
showing: switching rebuilds the draft from the other file, so it has to retake the baseline too,
and a baseline left behind is what puts a disk in an untouched popup and makes every way out ask
about changes nobody made.

**The trashcan reads the scope pair.** `skip this one` is gone and the trashcan does both jobs, so
which one it does has to be checked from the pair rather than taken on trust. That with `this` it
is labelled `Skip this occurrence`, **asks first** — `Skip "…" on YYYY-MM-DD?` — and then leaves
the rule file **in place with an `exdate` added**, not deleted; that with `all` it is labelled
`Delete every occurrence`, asks about the whole entry, still warns that override files stay
behind, and the rule file is **gone**. `confirm()` has no answer in a headless browser, so it is
stubbed and the question read back from what the stub recorded — which is also the only way to
check the wording. These two run **last** of the repeating checks, because the second deletes the
fixture's only rule file.

**Enter closes the row, not the entry.** The popup is a real `<form>`, so this is about native
implicit submission: a synthetic `KeyboardEvent` cannot trigger it and so cannot prove it has
stopped. The press goes through CDP's `Input.dispatchKeyEvent` with the element focused first,
because the one listener reads the event's target. That Enter in the title row **leaves the popup
open**, closes the row it was pressed in, leaves the typed title in the draft, and **writes
nothing** — compared against the queue length before the press, not against zero, since earlier
checks have saved entries. That **Shift+Enter in the details textarea leaves the row open and
puts a newline in it**, which is the browser's own default and the whole reason that case is a
bail-out. That plain Enter in the same textarea closes the row and keeps the text. And that Enter
**inside a field's own popup** does neither — `#fpop` is outside `#f-rows`, and that boundary is
what one listener buys instead of five.

**The open details row carries no name of its own.** That it holds **no `label` and no `small`**,
no line about raw markdown and no second reading of *Notes* — and that the textarea carries `aria-label="Details"`, unseen, because a
screen reader has no header to read it against.

**Discarding asks once, and only when there is something to lose.** That the `x` on a popup
nothing has been typed into closes it with no prompt; that changing something and then pressing
the popup's `x`, clicking the backdrop or pressing Escape each raise the same prompt; and that
**keep editing** leaves the popup open *with the change still in it*, which is the half of a
discard dialog that usually goes wrong. That ticking **don't ask again** and reopening a popup
makes the next `x` discard without asking, and that the settings panel's `Confirm discard` row
turns the prompt back on.

That **a row's own `x` never prompts** — it closes a row and keeps what is in it, so there is
nothing to lose by pressing it — and that a row opened and closed without typing leaves the popup
with no disk showing, so merely activating a row is not a change. That the prompt and the disk
agree in both
directions: nothing typed means no disk and no prompt, something typed means both.

**The hamburger's menu, and the filter's own button.** That there is no gear in the pane, and
that one tap on the hamburger opens a menu whose rows read `settings` and `logs` — no `filter` —
with the settings panel and the logs both still hidden. That the menu hangs under the hamburger
and within its right edge, read from the two bounding boxes. That the filter button opens the
filter **alone** and tapping `settings` opens the panel **alone**, each with the other and the
menu hidden — a check that fails the moment the two are merged back into one overlay. That the
filter hangs under its own button rather than being centred, because the view it narrows has to
stay in sight while it is narrowed.

**The settings panel.** That it holds the nine rows and **no filter section** — `#filter-body` is
not inside it. That the nine are two halves — every label's box in the left half of the row and
every control's box in the right — so the controls' left edges all agree, which is the one
measurement that separates the new panel from the old. That no label wraps to a second line at
320 px. That **groups are not listed in it**: it holds one *edit groups* button, which opens the
same list the category row opens, and that **only this way in carries the pen, the trashcan and
the `+ add`** — reached from an entry the same list has none of the three and no `no category` row
either, which is the check that keeps the two forms apart. That the panel's last element is a
settings row and **not a paragraph of explanation**. That the last of the nine rows is **above the
fold at 320 px**, which is now unobstructed: there is no filter section above them to push them
off the screen.

**The popup is centred.** At 320 px, that the entry popup — with its tallest row active, the
details body's textarea — the settings panel and the day preview each sit clear of the bottom
edge — their bounding box's bottom is above the
viewport's, and their top below it. Nothing in the app is a bottom sheet any more, and a card
that still stretches to the bottom edge is the old sheet in new paint. **And the day preview is
centred on a desktop too**, measured at 900 px, because it is no longer anchored to the cell that
opened it — the check that catches a third overlay mechanism growing back.

**The filter dropdown.** That it holds a `Category` row, a `Stage` row, a `Type` row and no list
of any of them. That
the category row opens a row per group, each with its colour, **every one highlighted** and **no
checkbox anywhere in the filter** — `important only` included; that clicking one unhighlights it
alone, leaves the rest on and **lights the row's icon**, and that clicking it again highlights it; that the list's `x` leaves the filter open, a second tap on
a row shuts its list, and a tap outside shuts both. That on the board the filter adds an assignee and **one** important
toggle, that neither appears in a calendar view, and that no `P1`, `P2` or `P3` chip is left
anywhere in it.

**The top pane.** That it holds no Today button, no `+`, no `-` or `+` zoom pair and **no caret
`▾`** — a check for each one's absence is what keeps it gone. That **clicking the label opens the
picker**, in every one of the five views and at 320 px as well as on a desktop, and that it does
**not** zoom: the label's one job is the picker now, and a cycle left behind on it would show up
as the view changing under the open picker. That the board icon reaches the kanban and is a
calendar icon there, returning to the month view, and that the home icon leaves for the Mine tile
screen. That the label reads `NOV/26`, `W47/NOV`, `FR 20/NOV`, `2026` and `7` in the five views,
and that the week label keeps its ISO number with *show calendar weeks* off.

**The zoom.** That the button reads the period it is in — `M` on opening, with no icon drawn
— and that it opens a dropdown **anchored under itself** — its top edge below
the button's bottom, as the picker's is — and not a centred card, which is the check that keeps
the app at two overlay mechanisms. That in a calendar view it lists exactly `day`, `week`,
`month`, `year` and marks the current one; that picking each lands in that view; and that it
lists **no** `vertical` or `horizontal` there. That on the board it lists exactly `vertical` and
`horizontal`, marks the current one, and lists none of the four periods — a popup offering a
period on the board is the view switcher growing a second head. That the orientation **survives a
reload** and the zoom level does not: reopening lands on the month view with the orientation last
picked.

**The pane's order and its phone layout.** That on a desktop the controls run board, zoom,
search, then the centred period group, then filter, hamburger and home — read from their left
edges, so a reordering that looks right but wires the wrong button cannot pass. That at 320 px
the pane is **two rows**: the six share the first with their bounding boxes on one line and none
dropped, and `‹`, the label and `›` share the second. That the six on the first row are of equal
width, and that the label on the second is **wider than either arrow** — which is the whole
reason the second row exists, so a layout that splits the pane but leaves the label narrow has
not done the job. That **no horizontal swipe does anything**: the same gesture on the label, on a
grid and on the board leaves the period, the sprint and the layout exactly as they were.

**Search.** That the magnifier opens the search with the cursor in its input, and that an empty
query lists nothing. That `wat pla` finds the weekly plants task **once** — a repeating entry is
its rule file, by the start of its words — that a word nothing holds lists nothing and says so,
and that `groups.md` and `settings.md` are never results. That the matched word is marked. That
a result opens its entry, the one it names, and that closing the entry **comes back to the search
with the query still in it**. That its `x` closes it, and that it hangs from the top of the screen
rather than being centred. What is matched and in which order — markdown read as text, accents
folded, every word at the start of a word, titles first and then the nearest date, the title-key
rule and the fallbacks for an app that names no keys — is pure and checked in `unit.mjs`.

**The dropdown's month of days.** That it draws seven weekday letters and a month of day
buttons with **today marked once**, and that picking a day moves the period and closes the
dropdown. That grid is drawn by the same `monthDays` the when's date steps and the repetition's
end date use, so this is the check that the shared one is wired at all.

**The period group's spacing and its arrows.** On a desktop, that the gap between `‹` and the
label and between the label and `›` is **about half an arrow glyph** — measured as the distance
between their bounding boxes, against the arrow's own font size, within a reasonable tolerance —
because the point is a visible separation, not a number. At 320 px, that the second row's `‹` and
`›` are drawn at **the same size as the first row's icons**: the arrows' font size resolves to
the same value as the board and home icons' box, and in particular is **not** the 2 rem it used
to be, which is the regression this check exists for.

**The month fills the window.** That the month grid's bottom edge reaches the bottom of the
calendar window — within a pixel or two of the sync line above the viewport's end — rather than
stopping at the height its cells happen to need, and that it does so at 320 px and on a desktop
alike without the page gaining a vertical scroll: the document's scroll height is no more than the
window's, **with the sync line showing** — `in sync` and a pending count alike — since a grid
that filled the window and pushed the sync line below it is the failure this check missed. That a cell still shows at most four lines on
a desktop and two at 320 px: the rows got taller, the cap did not change.

**A month cell.** That a task line carries the done square **on a desktop and none at 320 px**,
and that a long title is clipped with no `…` — resolved from the computed `text-overflow` and the
line's width against the cell's, not from a screenshot. The square must also be there in the week
grid, the day grid and the day preview.

**A month cell's top strip, on a desktop.** At 900 px: that clicking a cell's top strip, away from
the date digits, opens the **day preview** for that day and not a new entry; that clicking its
`+N` does the same, and that the preview lists every entry of the day, the hidden ones
included; and that clicking empty space below the strip still opens a new entry. That the strip
spans the cell's full width, read from the bounding boxes. At 320 px a tap anywhere in the cell
still opens the preview. The same click must give two different results at two heights in the
one cell, or a rule that sent the whole cell to the preview would pass.

**The done square.** That it is square — its width equals its height — and that it draws a
checkmark when the task is done and an empty outline otherwise, with **no solid fill** in either.
That ticking one writes `done`, and that unticking a done task writes **`doing`**, not `todo`,
read back from the file; and that on a repeating task it writes an override for that occurrence
and leaves the rule as it was.

**The year view.** That clicking a day opens the day preview, and that clicking a month's name
opens the month view showing the month that was clicked — not the month the anchor happened to be
in. That **no row holds more than six months**: measured at 1920 px, where the uncapped grid fit
ten, the months' top edges resolve to two distinct rows of six. And that it still reflows below
that — at 320 px a row holds fewer than six, so a grid frozen at six columns fails the same
check from the other side.

**The day view has no day header.** That the day view renders the all-day strip and the hour grid
and nothing above them, and that no element in it carries the weekday-and-date pair the top pane
is already showing. That the **week** view still has its seven, and that clicking one still opens
the day preview — the same check must come out the other way in the two views, or a rule that
removed both would pass as one that removed one.

**A week block carries no time.** That at 1200 px and at 360 px no timed block in the week's hour
grid shows a time — its text is its title and nothing else — while the same entry in the **day**
view does show `HH:MM–HH:MM`, and a timed span in the week's top strip still shows its start on
its first day. The day view is the half that makes the week's absence mean something: a rule
that dropped the time from every block would pass the week alone.

**The kanban on a phone, horizontally.** That exactly one column is visible: the next column's
left edge is at or past the viewport's right edge. This is the check the sliver of `done` beside
`doing` failed, and a gap reintroduced between the columns must turn it red. That the header's
`‹` `›` page between the columns and are disabled at todo and at done; that the two arrows and
the stage name **fill the header's width in three equal thirds**, read from their bounding
boxes, with the name centred in its third; that an enabled arrow's computed background and
border colour are the add field `+`'s, `--raise` and `--line`, in both themes, and that a
disabled one has neither, so the pair cannot be made large by making the disabled one look live; that a sideways touch gesture on the
board changes nothing; and that typing in the add field on `doing` and pressing Enter opens a new
task titled with what was typed, in **`doing`**. That the header carries **no `+`, no card count
and no colour dot**, and that the stage name is drawn in its own
stage colour — red, yellow, green — read off the `--doing` property rather than against a hex,
since each stage colour now has a light value and a dark one and a hex would pin the check to
one theme. Each of these
is read with the orientation set to horizontal, which is also the default, so none of them may be
written in a way that a stacked board would satisfy by accident.

**The kanban stacked.** With `vertical` picked in the zoom, at 320 px and at 900 px alike: that
**all three stages are on screen**, their boxes stacked — each one's top below the previous one's
bottom — and each as wide as the board; that **no header carries a `‹` or a `›`** at either
width, since there is nothing off screen to page to; that each header keeps its coloured name,
**centred on the header** — the phone pager's thirds must not leave it in the first one — and
no `+`; and that a card on a phone keeps its own `<` `>`, which move it as before. That the add
field opens its task in **`todo`** here, at both widths. That the
board **does not extend sideways** at 320 px, the rule that holds in every view. And that
switching back to `horizontal` restores the one-column strip and its pager, so the two layouts
are reachable from each other and not a one-way door.

**The add field.** That it sits directly above the stages — its bottom edge above the first
stage's top — and spans exactly their width: the one column at 320 px, all three at 900 px, read
from the bounding boxes. That `+` and Enter each open the popup on a new task **titled with the
typed text**, dated on the **first day of the selected sprint** — with a later sprint picked, not
the current one — in `todo` on a desktop, and that the field is then empty. That with nothing
typed it opens an empty new task. That with the pane docked at the bottom it is **still directly
above the stages**. That closing the popup unsaved writes nothing. That the `+` is **square and
exactly as tall as the field**, width, height and the field's height equal and their top edges
equal, read from the bounding boxes; and that its computed background and border colour are the
field's — `--raise` and `--line` — in both themes, and not transparent.

**The kanban on a desktop.** That the three columns are **of equal width** at 900 px and at
1920 px with a card whose title is far longer than a column, read from the bounding boxes; and
that the title is **one line ending in `…`**, from its computed `white-space` and
`text-overflow` and its width against the card's. A grid of `1fr` columns grows with the
longest title, and this is the check that catches it. That a column header has no `‹` `›` at all in either orientation,
since every stage is on screen, and that **a card has none either** — the stage is changed by
dragging, **in both orientations**. On a phone the card keeps its pair, so the same check must come out the other
way at 320 px.

**Dragging a card.** Through the DevTools input domain — a real touch and a real mouse, not
synthetic events — because what is being checked is that a held finger lifts and a moving one
scrolls, which only the browser's own gesture handling can say. At 360 px on the horizontal
board: that holding a todo card still lifts it; that the strip of three stages appears and marks
`doing` under the finger; that releasing there moves the card from todo to doing; that the strip
and the lifted copy are gone afterwards; and that the drop opened no popup. That a finger that
moves at once lifts nothing and moves nothing. At 900 px: that a mouse drags a card from todo onto
the done column with no strip shown and no popup, and that a click that does not move still opens
the card.

**Dragging an entry to another day.** Through the same input domain. At 900 px in the month:
that an all-day entry dropped on another cell starts there, with the popup shut; that a timed
entry moves its day and **keeps its hour and minute**, read back through the browser's clock, and
that its end moves with it; that the three-day span **held by its middle day** and dropped on the
16th runs 16th to 18th — the day released on is the start, whichever day was held; that dragging
one occurrence of the weekly task writes an **override** starting on the new day, leaves the rule
file byte for byte as it was, and is drawn on the new day. At 360 px: that a held line lifts and
lands on the day under the finger, opening neither the popup nor the day preview. In the week:
that a timed block dropped in the next column, two hours lower than it was, lands on that column's
day **two hours later, keeping its length**, and that the copy under the pointer **reads the time
it would land on** while it is held, though the block at rest shows none. In the day at 360 px, held and moved an hour up and
sideways: that the copy stays in its column, reads the time it would land on while it is held,
and the block lands an hour earlier on the same day. On a screen tall enough for the whole day,
that a block dropped at the bottom of the column **ends at midnight** and is still in the hour
grid. The arithmetic itself — a date moves as a date, an instant keeps its wall-clock
time across a DST change, a moved occurrence is listed on its new day and not its old — is in
`unit.mjs`.

**Docking the pane.** At 900 px: that a press on the label that moves at once leaves the pane
at the top; that the same press held for a moment and dragged into the lower half docks it at
the bottom, with the sync line above it, the choice stored as `mine.barPosition`, and neither
the picker nor a leftover drop zone or lifted copy on screen; that the filter then opens
**upwards**, its bottom edge above its button's top; and that a reload keeps it at the bottom. At
360 px: that the period row is **above** the buttons when docked at the bottom, and that a finger
held on the search button lifts the pane and drags it back to the top without opening the search.

**What is full width and what is capped.** At 1920 px: that the month grid's right edge reaches
the window's, within the pane's own padding, in the day, week, month and year views — a calendar
that still stops at 78 rem leaves a margin this check measures. That the **board does not**: the
columns' bounding box is at most 78 rem wide and is centred, in both orientations. And that the
**top pane is full width in both**, measured in a calendar view and on the board and found to be
the same — the pane narrowing with the board is the failure mode of capping `#cal` instead of the
board, and it is invisible until the two widths are compared.

**What a card holds, and what it no longer holds.** That a card's top row is the title alone,
with a `!` in front of it when the task is important and nothing in front of it when not; that
the `!` is **not a button** — no element bearing it is pressable; and that the card carries **no
pen, no trashcan, no sprint number and no priority chip** — and there is no pen
anywhere in the calendar to find. On a desktop the card
holds no pressable element at all, and on a phone only the two stage arrows: the count is what
keeps the removed controls removed, since each of them came back once as a chip.

**Clicking a control on a card does not open the ticket.** That tapping the phone's `<` or `>`
moves the card and leaves the entry popup closed, and that clicking the card's body does open it,
with no input element in it until a row is clicked.
This is the check for the bug where the board's own click delegation matched the card from inside
one of its buttons, so both happened at once; it must be written so that a handler that stops at
the button but lets the event bubble turns it red.

**A save is green and a trashcan is red**, in the popup's top row, on a field row, and in the
groups popup — no longer on a kanban card, which has no trashcan to colour. The check resolves
`--good`
and `--bad` from the page rather than naming colours, so retheming does not break it. Both are
**glyphs**: the save's `--good` must be its text colour and its background must be transparent.
A filled green button anywhere in Mine is a failure, so the check reads the background as well as
the colour — that is the half of it that
can catch a regression to the old style.

**What a saved task writes.** A new task saved with nothing but a title must land as
`stage: todo`, and must carry **no `estimate` key** — the field is gone, so nothing may write
one. A file that already has one keeps it through a save, the form not owning that key any more.
The same holds for importance: a task marked
important writes `important: true`, an unmarked one writes **no `important` key**, and no file
ever gains `important: false`. That a file carrying `important: true` reaches the toggle row lit
and one without the key does not. There is no `priority` and no `done` to read any more, and
`unit.mjs` asserts that neither is honoured — put either reader back and those two checks go red.
This is the check that holds the file format to
[calendar/TECHNICAL-REQUIREMENTS.md](calendar/TECHNICAL-REQUIREMENTS.md), and it reads the file
back out of the local mirror rather than trusting the form.

**The logs panel, over a queue that cannot drain.** The fake token makes every push fail, which
is the state the panel exists for, so the checks seed fourteen items into the queue and reload:
that opening **retries the queue** rather than reporting a count at it, that the sync line is a
**button** that says the push failed and where to look, and that pressing it opens the panel
naming the count, the two actions, what the last attempt failed with, and one line per queued
change with its kind, path and age. That the panel **fits 320 px with a backlog in it**. That
`push now` **counts a repeat rather than appending** a second record. And that `discard all` —
with `window.confirm` stubbed over CDP — empties the queue, **drops the ETag** so the next pull
restores those paths, and leaves the panel reading `in sync`.

The one thing this cannot check is the drain succeeding, because that needs a real token. What it
does check is the half that used to be unreachable: what the app says when the drain does not.

### Notes

`test/check-notes.mjs`, seeded from `serve.py`'s `notes` fixture: a handful of notes with
different `updated` times, tags shared between them, one untagged, and one with a long body.

**The grid.** That the header holds `+`, search, filter, ☰ and ⌂ in one row and fits 320 px; that
the cards are pinned first and then in `updated` order, newest first; that a card carries its
title, its rendered body, its tags and its date; that the grid is two columns at 360 px and four
at 1200 px, and that the `Columns` setting overrides both and is kept across a reload;
and that nothing scrolls sideways at 320 or 360 px, light and dark.

**The popup.** That a card opens its note with no disk showing; that changing the title shows the
disk and saving writes the file with the new title, a newer `updated`, the same `created`, and
any hand-added key kept; that the pin at the left of the top row shows the disk and saving writes
`pinned: true` and moves the note to the front; that the saved note moves to the front of the grid; that `+` opens an
empty note whose disk is disabled until it has a title, and whose save writes a file under
`notes/YYYY/MM/` with `created` and `updated` equal; that a tag can be ticked off and a new one
typed in the tags popup; that the trashcan, with `confirm` stubbed, deletes the file; and that
an edited popup's `x` asks before discarding, and does not once `mine.confirmDiscard` is off.

**The pin on a card.** That every card carries one, filled on pinned notes and an outline on the
rest; that tapping it on an unpinned note writes `pinned: true` **with `updated` unchanged**,
moves the card to the front and **opens no popup**; and that tapping it again removes the key and
the card goes back to its place by date.

**The filter.** That the dropdown holds a `Tags` row and no list; that the row opens the tag list
over the filter and its icon lights while a tag is ticked; that the list holds **no checkbox**,
nothing highlighted until a tag is clicked and that tag alone highlighted after. That ticking one tag shows only the
notes carrying it, two tags show either, and `untagged` shows the note with none; that the funnel
shows the count; and that a reload keeps it.

**The tag list.** That at 1200 px a list of every tag, then `untagged`, sits left of the grid, and
that at 360 px it is absent. That clicking a tag there narrows the grid, **ticks the same tag in
the filter** and raises the funnel's count, and that unticking it in the filter unmarks it in the
list.

**The header dock.** That a held drag of the header to the lower half docks it at the bottom and
stores `mine.barPosition`, and that the calendar then opens docked at the bottom too.

The model — sorting, the fallbacks for a hand-written file, a save keeping keys it does not
own — is in `unit.mjs`.

### Zettelkasten

`test/check-zettelkasten.mjs`, seeded from `serve.py`'s `zettelkasten` fixture: zettels in two
month folders linking each other by `[[id]]`, one link to a missing id, tags shared between them,
one untagged, one with an image under `zettelkasten/imgs/`, and one hand-written with no
frontmatter and no heading on line 1.

**The layout.** That the header holds `+`, search, camera, filter, ☰ and ⌂ in one row and fits
320 px; that at 1200 px the tag list, the zettel list and the editor sit side by side, and at
360 px only the list; that the list is in `updated` order and a card carries only its title; that
dragging the list's edge widens it and that the tag list's edge is drawn without hovering; that
the list's `<` hides the list alone and its `>` sits under the tag list's `<`, that the tag list's
`<` then leaves one `>`, the editor taking the width, that this outlives a reload and the one `>`
brings both back, that the tag list's `<` alone moves the list to the left edge, that Ctrl+B
hides both while either shows and brings both back at their dragged width, and that a layout kept
from before the per-column folds comes back with both hidden; and nothing scrolls sideways at 320 or 360 px, light and dark.

**The editor's width and its scrollbar.** That at 1200 px and at 360 px the text starts and ends
`0.8rem` inside its pane — the same margin at both widths, which is the rule — and that at 1920 px
with both columns folded it is **80rem wide and centred**, the measurement the old 46rem fails. That
the editor's scroller has a **4 px** scrollbar whose thumb is `--link`, and that the zettel list
still has none. The harness runs Chromium with its scrollbars hidden, so this reads the rules and
not the bar; what it looks like is a screenshot's to judge, and that it is the accent and thin is
what can fail.

**Tabs.** That a single click opens an italic preview tab and a second single click on another
card **replaces** it; that a double click opens an upright tab that a later single click leaves
alone; that typing in a preview tab makes it upright; that clicking an open zettel's card focuses
its tab rather than adding one; and that closing an edited tab asks before discarding, and does
not once `mine.confirmDiscard` is off; and that the fixture's image is drawn from the mirror in
the open tab. At 360 px, that a tap opens the zettel full-screen and its
`x` returns to the list.

**Panes.** That one pane shows with the two split toggles off; that split right adds an empty
pane to its right and split down then makes four, the third under the first; that a card opens in
the pane last worked in, and one already open in another pane is focused there; that a tab dragged
onto another pane moves there with its editor, that pane becoming the one opening goes to, that
dropped on a tab in its own bar it goes before it, and that a dragged preview is kept; that the
split and every pane's tabs outlive a reload; and that switching a split off with changes in its
panes asks first, keep editing leaving it and discard closing those panes and their tabs.

**A tab's menu.** That right-clicking a tab offers close, close others and close all, and Escape
closes it; that close others with changes in two asks once, naming two, keep editing closing none
and discard closing the others; that close all closes only its own pane's tabs; and close that one.

**Saving.** That a zettel opens with no disk; that an edit shows it; that the disk and Ctrl+S each
write the file with a newer `updated`, the same `created`, a hand-added key kept, **no `title`
key**, and **leave the tab open**. That `+` opens `# ` with the cursor after it, its disk disabled
until line 1 is a heading, and its save writes `zettelkasten/YYYY/MM/<YYYYMMDDHHMM>-<4>.md` with
`created` equal to `updated`; that removing the heading from line 1 of a saved zettel disables
the disk again; that the trashcan, `confirm` stubbed, deletes the file and closes the tab.

**Links.** That `[[id]]` away from the cursor reads as the target's title, and as `[[id]]` with
the cursor in it; that Ctrl+click opens the target as a preview tab, a link to the zettel in the
other month folder included; that the missing id is struck through and opens nothing. That typing
`[[` lists the most recently updated zettels without the open one, that typing narrows by
**title only** — a word only in a body finds nothing — and that Enter inserts `[[id]]`.

**The editor**, through the app's own tabs, since no other app has it. That a line away from
the cursor shows a link as its words and an image as an `img`, and the line holding the cursor
shows the raw markdown; that typing reaches the draft as the exact text. That **Ctrl+K** with a
selection and an `https` URL in a stubbed clipboard writes `[sel](url)`, with a non-URL in it
writes `[sel]()` with the cursor in the parentheses, and with the clipboard read refused does the
same. That **Ctrl+F** opens the find panel and **Ctrl+H** the replace, that replacing all rewrites
the text, and that neither key is taken when the editor is not focused. That CodeMirror is **not
loaded** until a zettel is opened — no request for `codemirror.mjs` while only the list is shown.
And that **the editor is styled under the real CSP** — its content has CodeMirror's computed
styles, and no CSP violation is reported — since a blocked stylesheet fails silently.
That a `[[link]]` keeps its brackets around the title, in teal on the light theme. That Enter on a
`- ` bullet starts the next at the same indent and Enter on an empty one takes the `- ` away. That
in a fenced code block nothing is rendered, Enter neither continues a bullet nor drops the indent,
Tab indents by four spaces and `[[` suggests nothing; that its fences fold away from the cursor,
the opening one naming the language, and are raw with the cursor in the block.

**The tag list.** That a click shows that tag alone, that Ctrl+click adds one, that a click with
several on leaves that one alone, and that a second click on the tag alone shows everything.

**Images and the camera.** That pasting an image opens the image popup with 800 px and 70
preselected; that the width and height boxes keep the ratio; that a 400 px image is not enlarged;
that the disk inserts `![](../../imgs/<16 hex>.jpg)` and queues **nothing** until the zettel is
saved, when the zettel and the image go in one drain, and a discarded tab queues neither; and that
the popup's `x` inserts nothing. That the fixture's image is drawn from the mirror. That the camera's
file input has `accept="image/*"` and no `capture`; that a file given to it with a tab focused
inserts at the cursor, and with no tab open makes a new zettel holding `# ` and the image.

**Drafts kept.** That unsaved tabs and a preview come back after a reload in the same order, the
same one focused and the preview still italic, each with its text and its disk showing; that a
saved tab's draft and a discarded one's are gone after a reload; and that a draft whose file a pull
has since changed is restored as typed, and its save is queued **against the oid it was made on**,
not the newer one — which is what makes a drain keep both versions, checked for the drain itself
under the tile screen's local mode.

**Backlinks.** That a zettel linked from two others lists both titles under its body, newest first,
and that one opens as a preview tab; that a zettel nobody links to shows no backlinks section; and
that a link typed but unsaved in another tab does not appear until that tab is saved.

**Keys.** That Ctrl+Shift+F opens the search over `zettelkasten/` from the list as well as from
the editor, that a result opens a preview tab, and that a result is titled by its first heading.

**Tags.** That the tag list and the filter are one selection, as in notes; that hovering a tag
shows `+` and the pen, `untagged` neither; that the `+` opens a new zettel with that tag; and
that renaming a tag rewrites every zettel carrying it **in one drain**, merges with a tag already
there, **leaves every `updated` as it was**, and keeps the tag ticked in the filter under its new
name.

The model — ids, the title from line 1 and the fallbacks for a hand-written file, `byId`,
`backlinks`, a save keeping keys it does not own, `renameTag` — is in `unit.mjs`.

### Memo

`test/check-memo.mjs`, against the fake microphone. Memo's only fixture is the inbox: two
calendar proposals and one file with no title, seeded into the mirror under `inbox/`.

**The button.** That idle shows the record glyph, `00:00`, and no trashcan or disk; that a tap
shows the pause glyph, sets the pulsing state, and the time counts up; that a second tap pauses,
holds the time, and shows the trashcan left and the disk right; that a third tap resumes **the
same recording**, with the time carrying on rather than restarting, and the trashcan and disk
gone; and that under emulated `prefers-reduced-motion: reduce` the button has no running
animation. The ring's colour resolves to the theme's `--bad`, light and dark.

**Sending.** That the disk queues exactly one item at `memo/audio/YYYY/MM/<start>-xxxx.webm`,
named by the minute recording started, holding a non-empty `Blob` of type `audio/webm`; that
nothing was written to the mirror; that the screen is back at idle and `00:00`; and that the item
is still queued after a reload. The drain to GitHub is not checked here (see below).

**Discarding.** That the trashcan, with `confirm` stubbed, asks and queues nothing; that it does
not ask once `mine.confirmDiscard` is off; and that ⌂ while paused asks the same.

**Hidden.** That emulating the page going `hidden` while recording keeps it recording, and that
under an iPhone user agent the same leaves it paused, with the trashcan and the disk showing.

**The inbox.** That the badge counts the proposals and the button is disabled while recording;
that the list shows each title, its date in Mine's format and its quoted body, in date order, and
the untitled file by its name; that the disk queues a `del` of the inbox path and a `put` of the
same text at the path without `inbox/`, and the row and one from the badge go; that the trashcan
asks, and on discard queues only the `del`; that the pen opens the raw file, that saving
frontmatter that does not parse is refused with the panel still open and nothing queued, and that
saving an edit queues a `put` of the new text at the inbox path; that with nothing left the list
says *Nothing to review* and the badge is gone; and that it fits 320 px, light and dark.

**The record.** That a push attempted from memo records its app as `memo`, which is the third-app
assertion the tile screen's checks ask for.

**The pipeline.** `test/pipeline.py`, run by `run.sh` before the browser, drives
`memo/pipeline/run.py` against a throwaway git repo with a bare remote, with `ffmpeg`,
`whisper-cli` and `claude` replaced by stubs on `PATH`, so it needs neither a model nor a login.
It checks that a recording without a transcript gets one with `audio`, `language` and
`transcribed`, and one with a transcript is left alone; that the stub's proposals land at
`inbox/calendar/YYYY/MM/<start>-xxxx.md` with `stage: todo` on a task only, `source`, and the
quote as the body; that a title full of quotes and colons still parses as YAML; that the
transcript is stamped `extracted` in the same commit as its proposals; that a second run does
nothing; that an answer that is not JSON leaves that transcript unstamped and the run exits
non-zero; that the recording start handed to the extractor is in Europe/Berlin; and that
`--dry-run` leaves the clone untouched. Whisper's and Claude's own quality is not checked here —
that is what reviewing the inbox is for.

**Local mode**, in `check-mine.mjs`'s folder in the origin-private file system: that a queued
recording is written to `memo/audio/…` byte-for-byte, and that a following read mirrors nothing
from it.

## A check must be able to fail

Before trusting a new check, break the thing it covers and watch it go red. A fit check written
against `--window-size` passes on a broken layout; a colour check that names `#0a7b3e` instead
of resolving `--good` passes when the token changes underneath it. Removing `min-width: 0` from
`.day` must turn the month fit checks red, and putting it back must turn them green.

## What the harness cannot tell you

Headless Chromium on a desktop is not a phone. It does not cover:

- **the real device** — a system font scale, a notch, a software keyboard, Safari's and
  Chrome's own quirks. Serve the tree with `python3 -m http.server` and open it from the phone
  on the same network, or push and open the live URL.
- **installing to the home screen, the service worker and the update banner** — these need an
  installed app over HTTPS. The platform questions are answered in
  [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md#platform-findings).
- **GitHub sync**: pulling, the one-commit drain, conflict files, an expiring token. Only a real
  token against the real data repo exercises those, and that is done by hand. That includes a
  memo's audio arriving in the repo intact and playable.
- **The real microphone**: recording on an iPhone and on Android, the `.m4a` fallback, the wake
  lock keeping the screen on, the recording pausing on iPhone and carrying on on Android
  when the app is locked or switched away from, and how it sounds.

A change to any of those three is checked on a device before it ships, and
[TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) records what was found and when.
