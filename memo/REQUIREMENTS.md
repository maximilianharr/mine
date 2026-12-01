# Memo

Memo is an app of [Mine](../REQUIREMENTS.md) for voice memos: one button, press it and talk. A
memo is committed to the data repo as the audio it was recorded as. Turning it into markdown — a
transcript, a summary — is a later step done outside this app, and nothing here waits on it.

See [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) for the file format and the recorder.

Memo is a page inside Mine like the calendar and notes, not an install of its own: a tile on the
tile screen, the same repo and token, the same queue.

## The screen

```
                                   [☰] [⌂]

                    ( ● )
                    00:00

                 in sync
```

**One large round button in the middle, the elapsed time under it**, and nothing else to operate.
There is no list of past memos and no playback: what was sent is in the repo, and a list would
need the audio back on the device, which Mine's mirror deliberately does not hold.

The header holds only **☰** — `settings` and `logs` — and **⌂**, back to the tile screen. It can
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
