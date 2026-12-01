# Memo

Memo is an app of [Mine](../REQUIREMENTS.md) for voice memos: one button, press it and talk. A
memo is committed to the data repo as the audio it was recorded as. Turning it into markdown is
done later, on a laptop, by [the pipeline](#the-pipeline): it transcribes each recording and
proposes the tasks and appointments it heard. Nothing in the app waits on it. What the pipeline
proposes waits in memo's [inbox](#the-inbox) until you take it or throw it away.

See [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) for the file format and the recorder.

Memo is a page inside Mine like the calendar and notes, not an install of its own: a tile on the
tile screen, the same repo and token, the same queue.

## The screen

```
 [▤ 3]                             [☰] [⌂]

                    ( ● )
                    00:00

                 in sync
```

**One large round button in the middle, the elapsed time under it**, and nothing else to operate.
There is no list of past memos and no playback: what was sent is in the repo, and a list would
need the audio back on the device, which Mine's mirror deliberately does not hold.

The header holds the **inbox** on the left, with a count of what is waiting in it, and on the
right **☰** — `settings` and `logs` — and **⌂**, back to the tile screen. It can
be dragged to the bottom and back, as every app's header can, and where it is docked is one
setting for all of Mine. The sync line sits below the button, or above it when the header is
docked at the bottom, and is a button to the logs. It is the only way to tell that a memo sent
offline has not reached GitHub yet, which is why it is there at all.

## Recording

The button has three states.

| state | the button | beside it | the time |
| --- | --- | --- | --- |
| **idle** | an outlined circle, a red dot inside — *record* | nothing | `00:00` |
| **recording** | a red pause glyph (two bars) in a red ring, **pulsing slowly** | nothing | counting |
| **paused** | the red dot again — *resume* | **red trashcan** left, **green disk** right | held |

- **Tap in idle** starts a recording. The first time, the browser asks for the microphone. If
  access is refused, the screen says so under the button and stays idle.
- **Tap while recording** pauses. The trashcan and the disk appear on either side.
- **Tap while paused** resumes **the same recording**: one memo can be several stretches of
  talking, and the time carries on from where it stopped.
- **The disk** sends the memo, and the screen goes back to idle at `00:00`.
- **The trashcan** discards it, after the **discard / keep** prompt every app in Mine uses. Its
  *don't ask again* and the `Confirm discard` setting are Mine's single switch, so once you've
  turned it off, the trashcan discards at once.

The pulse is the button's ring and glyph fading slowly, about once every second and a half. It is
not a blink. Under *reduce motion* it does not pulse at all and stays a steady red. The red is the
theme's own `--bad`, so it holds in every theme. Nothing here is a filled button: Mine's save is a
green outline disk and its delete a red outline trashcan, and these are those.

**There is no maximum length.** The time keeps counting for as long as you talk.

### When the screen goes away

On Android a recording **carries on with the screen locked**: start it, put the phone in a pocket
and talk into a Bluetooth headset. Chrome keeps the microphone live and shows its own notification
while it does. On iPhone a web app cannot record with the screen off: an installed app is
suspended as soon as it is hidden and the microphone stops with it. So:

- **While recording, the screen is kept awake**, so a long memo is not cut off by the screen
  timing out.
- **On iPhone, if the app is hidden anyway** — the lock button, a switch to another app, a call — the
  recording is **paused, not lost**. Coming back finds it paused, with the trashcan and the disk,
  and a tap resumes it.

**⌂ while recording or paused** asks the same discard question as the trashcan, since leaving
throws the memo away.

## Sending

Sending never fails on the spot. The memo goes into Mine's queue as every other save does, and is
committed on the next sync — at once when online, or on the next open or focus when not. A memo
recorded underground stays on the phone until there is a network, closing the app included, and
the sync line says it is pending until then.

A memo is filed under `memo/audio/` in the data repo by the time recording **first started**, not
when it was sent.

## The pipeline

Memo itself only records. A script on a laptop does the rest, once a day from a timer or by hand
with `/memo` in Claude Code:

1. **Transcribe.** Every recording without a transcript is transcribed on the laptop — German or
   English, detected per memo — and the transcript is committed next to it under the same name,
   `.md` instead of `.webm`. No audio leaves the laptop.
2. **Propose.** Every transcript not yet looked at is read by Claude, which proposes the
   **tasks and appointments** in it, each as a calendar entry under `inbox/`:
   - a task is an all-day `todo`; an appointment with a time is an event at that time;
   - "morgen", "Friday", "bis Freitag" are read from **when you spoke**, not when the pipeline
     ran; "bis Freitag" is a task on the Friday;
   - **no date said means the day it was recorded**;
   - the title is short and in the language you spoke; the sentence it came from is quoted in
     the body;
   - "wichtig" or "important" makes it important; a group, a place or a time is set only when
     you said one.

   A memo with nothing in it to do proposes nothing. Each memo is looked at once.

The pipeline only ever adds files, so it never collides with what you do in the inbox.

## The inbox

```
 [▤ 3]                             [☰] [⌂]
 ─────────────────────────────────────────
  Reifenwechsel buchen           04.12.2026
  › „Ich muss bis Freitag noch den
     Reifenwechsel buchen"
                            [🗑]  [✎]  [💾]
 ─────────────────────────────────────────
  Zahnarzt                 08.12.2026 14:00
  › „Zahnarzt Dienstag um 14 Uhr"
                            [🗑]  [✎]  [💾]
```

**The inbox button** in the header opens a list in place of the record button, and pressing it
again, or ⌂, goes back to the recorder. It is disabled while a memo is being recorded or is
paused. Its badge is the number of proposals waiting; with none it has no badge, and the list
says *Nothing to review.*

**A row** is one proposal: its title, its date in Mine's date format (and its time, if it has
one), and its body rendered, which is the quoted sentence it came from. Rows are in date order.
A proposal without a title shows its file name, so a kind of proposal memo does not know yet
still shows as something.

- **The green disk** takes it: the entry goes into the calendar exactly as it is, and appears
  there on the next sync.
- **The red trashcan** throws it away, after Mine's **discard / keep** prompt and its *don't ask
  again*.
- **The pen** opens the whole file — the frontmatter and the body — as raw text. The disk saves
  it back into the inbox and the `x` leaves it as it was; it is taken or thrown away from the
  row as before. Nothing checks the fields: a date written wrong puts the entry on the wrong day
  or none, and that is yours to get right. The one thing refused is frontmatter that is not
  valid YAML, because no app could read that file at all; the editor says so and keeps it open.

Taking and throwing away go through Mine's queue like every other save, so both work offline and
reach GitHub with the next sync.

## Settings

A centred panel with Mine's three rows and nothing of memo's own:

| row | control |
| --- | --- |
| Theme | system, light, dark, coffee or neutral |
| Date format | `auto`, `dd.mm.yyyy` or `mm/dd/yy` |
| Confirm discard | whether discarding asks first, in every app |

**The logs** are Mine's shared logs panel.

## On a phone

Every screen fits a 320 CSS px viewport, light and dark, and nothing moves sideways. The button is
large enough to hit without looking; the trashcan and the disk are each a thumb's width from it.
