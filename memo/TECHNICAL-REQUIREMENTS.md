# Memo — technical requirements

How [REQUIREMENTS.md](REQUIREMENTS.md) is built. Sync, caching and writes are in
[../TECHNICAL-REQUIREMENTS.md](../TECHNICAL-REQUIREMENTS.md); what memo adds to them — binary
queue items — is described there, under [Writes](../TECHNICAL-REQUIREMENTS.md#binary-files).

## Paths

```
memo/audio/2026/12/2026-12-01-1430-k3f9.webm
memo/audio/2026/12/2026-12-01-1431-p2xa.m4a
```

The calendar's and notes' scheme, keyed on the time recording **first started**, in UTC, with
4 random characters so two devices never mint the same name. The extension follows the format the
browser recorded (see below). `memo/audio/` holds only recordings. The rest of `memo/` is left free
for the markdown that postprocessing will write later, which is not this app's concern.

`memo/sample/` holds one short recording, so the format is shown rather than described.

There is no `.md` beside a recording: no frontmatter, no stub. When it was recorded is in the
path, and how long it is lives in the audio container.

## The recorder

`MediaRecorder` over `getUserMedia({ audio: true })`, with no dependency. **The browser's encoder
is the compression**: there is no second step.

- **Format.** `audio/webm;codecs=opus` if `MediaRecorder.isTypeSupported` says so (Chrome, and
  Safari 18.4+), otherwise `audio/mp4` (AAC, older iOS). The extension is `.webm` or `.m4a`
  accordingly. Making every file one format would need a WASM encoder vendored into
  `shared/vendor/`, so the postprocessor reads both instead. ffmpeg and Whisper do.
- **Bitrate.** `audioBitsPerSecond: 24000`, which is enough for speech. That is about 180 KB a
  minute and 11 MB an hour, well inside the Git Data API's blob limit.
- **Pause and resume** are `MediaRecorder.pause()` / `resume()` on the one recorder, so a memo of
  several stretches is one continuous file. The timer counts only time spent recording.
- **Send** calls `stop()`, waits for the last `dataavailable`, joins the chunks into one `Blob`
  of the recorder's `mimeType`, and queues it. **Discard** calls `stop()` and drops the chunks.
  Either way the microphone track is stopped, so the OS indicator goes off.
- **Wake lock.** `navigator.wakeLock.request('screen')` on record and resume, released on pause,
  send and discard. Where it is missing, recording works without it.
- **Hidden.** On iOS (an `iPhone`, `iPad` or `iPod` user agent, or a `Mac` one with touch points,
  which is iPadOS), `visibilitychange` to `hidden` while recording pauses the recorder and the
  screen goes to the paused state. The page may be suspended before the event's work finishes;
  what has been recorded up to then is what the file holds. Elsewhere hiding does nothing: Chrome
  on Android keeps a live capture running with the screen locked, and the recorder with it.
- **Refused.** A `NotAllowedError` from `getUserMedia` leaves the screen idle with a line under
  the button saying microphone access was refused.

## Writing a recording

Send calls `writeBinary(path, blob)` (see the root document) and then
`sync.push('memo: recording <mm:ss>')`, exactly as notes calls `sync.push` after a save. Nothing
enters the mirror, because the mirror holds markdown only, so memo never reads `allFiles()` and
has no search.

## Modules

```
memo/app.js     the screen, the recorder, the settings, boot
memo/style.css  the button, its three states and the pulse
memo/icon.svg   a microphone, an outline like every tile's
```

One module: there is no model to keep pure. The record and pause glyphs are memo's own and go in
through `addIcons()`. The trashcan and the disk are the shared ones. The pulse is a CSS animation
on opacity, disabled under `@media (prefers-reduced-motion: reduce)`. The colour is `var(--bad)`,
never a hex.

The discard prompt reads and writes `mine.confirmDiscard`, and the dock position is
`mine.barPosition`. Memo has no `memo.*` settings of its own.

## Service worker

`memo` is one entry in `shared/apps.js`, and its files are precached like the others'.

## CSP

Unchanged. `getUserMedia` and `MediaRecorder` are not governed by CSP, and nothing is played back,
so no `media-src blob:` is needed.
