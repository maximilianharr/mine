# Memo — technical requirements

How [REQUIREMENTS.md](REQUIREMENTS.md) is built. Sync, caching and writes are in
[../TECHNICAL-REQUIREMENTS.md](../TECHNICAL-REQUIREMENTS.md); what memo adds to them — binary
queue items — is described there, under [Writes](../TECHNICAL-REQUIREMENTS.md#binary-files).

## Paths

```
memo/audio/2026/12/2026-12-01-1430-k3f9.webm     a recording
memo/audio/2026/12/2026-12-01-1430-k3f9.md       its transcript, written by the pipeline
memo/audio/2026/12/2026-12-01-1431-p2xa.m4a
inbox/calendar/2026/12/2026-12-04-0000-r7tn.md   a proposal, waiting in the inbox
```

The calendar's and notes' scheme, keyed on the time recording **first started**, in UTC, with
4 random characters so two devices never mint the same name. The extension follows the format the
browser recorded (see below). `memo/audio/` holds recordings and, beside each one once the
pipeline has run, its transcript under the same name with `.md` for the extension. The app writes
only the recordings; the transcripts are the pipeline's.

`memo/sample/` holds one short recording, so the format is shown rather than described.

There is no `.md` beside a recording until the pipeline writes the transcript: no frontmatter,
no stub. When it was recorded is in the path, and how long it is lives in the audio container.

### The inbox

**A proposal's path is the path it will have once taken, with `inbox/` in front.** Taking it is a
move to the path with the prefix stripped: `inbox/calendar/2026/12/…md` becomes
`calendar/2026/12/…md`. The inbox needs to know nothing about what a proposal is to file it, so a
diary proposal later is a new folder under `inbox/` and no new code. The file inside is in its
target's format exactly — a calendar proposal is a calendar entry (see
[../calendar/TECHNICAL-REQUIREMENTS.md](../calendar/TECHNICAL-REQUIREMENTS.md#frontmatter)) —
plus one key of the pipeline's:

| Key | Notes |
| --- | --- |
| `source` | the transcript it was proposed from, e.g. `memo/audio/2026/12/2026-12-01-0812-ab12.md`. Kept when taken: the calendar leaves keys it does not own untouched, and an entry that links back to its memo is worth having |

Nothing else reads `inbox/`: the calendar loads `calendar/` and notes `notes/`, so a proposal is
invisible to both until it is taken.

### The transcript

```markdown
---
audio: 2026-12-01-0812-ab12.webm
language: de
transcribed: 2026-12-01T06:00:12Z
extracted: 2026-12-01T06:01:40Z
---
Ich muss bis Freitag noch den Reifenwechsel buchen, und morgen Anna wegen dem Geburtstag anrufen.
```

**The frontmatter is the pipeline's state**, so there is no state file to drift from the repo:

| Key | Notes |
| --- | --- |
| `audio` | the recording's file name, beside it |
| `language` | what whisper detected, `de` or `en` |
| `transcribed` | when the transcript was written, UTC |
| `extracted` | when proposals were taken from it, UTC. Absent until then. Deleting the line by hand has the next run look at the memo again |

A recording with no `.md` beside it is **to transcribe**; a transcript with no `extracted` is **to
extract**. The two are separate so that a run that dies between them leaves the second to the
next run, and nothing is done twice.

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
enters the mirror, because the mirror holds markdown only. Memo has no search.

## The inbox screen

The list is `allFiles('inbox/')`, parsed with `shared/md.js`, re-read after every pull that
changed something (`onPulled`). The badge is its length.

- **A row** shows `title` (or the file name), `start` through `formatDate` in Mine's date format,
  with `HH:MM` in local time when `start` is a timestamp, and the body through
  `shared/markdown.js`. Sorted by `start` as a string, then by path; a proposal without a `start`
  sorts last.
- **Take** is `write(target, text)` and `remove(path)`, the text unchanged, then
  `sync.push('memo: take <title>')`: a delete and a create in one drain, so one commit, as the
  calendar's move is. A file already at the target — which a fresh random name makes all but
  impossible — is overwritten.
- **Throw away** is `remove(path)` and `sync.push('memo: drop <title>')`, behind the discard prompt
  that reads `mine.confirmDiscard`.
- **The pen** opens `#raw`, a centred panel holding one monospace `<textarea>` with the file's
  text, a disk and an `x`. The disk runs `parse()` on the text: if it throws, a line in the panel
  says the frontmatter does not parse and the panel stays open; otherwise `write(path, text)` and
  `sync.push('memo: edit <title>')`. `parse()` is the only check. The panel is memo's own until a
  second app needs it.
- The inbox button is disabled outside idle, so a list never covers a recording in hand.

## The pipeline

```
memo/pipeline/run.py       the pipeline: pull, transcribe, extract, commit, push
memo/pipeline/extract.md   the prompt the extractor is given
memo/pipeline/memo.service / memo.timer   the systemd user units
```

`run.py` is Python with one dependency, `faster-whisper` (plus `tzdata` on Windows, which has no
zone database) — a JSON-to-frontmatter step and a frontmatter stamp are no job for bash, and
nothing in it is Linux-specific, so it runs natively on Windows, macOS and Linux. It works in a git clone of
the data repo (`--mine-data`, else `MINE_DATA`, default `~/ws/mine-data`) with the `git` CLI, not the app's API queue:
the app already copes with commits made elsewhere. Text is read and written as UTF-8 with LF line
endings on every OS.

1. `git pull --rebase`. A dirty clone stops the run: nothing is ever committed over a hand edit.
2. **Transcribe** every `memo/audio/**/*.{webm,m4a}` with no `.md` beside it: PyAV (installed with
   faster-whisper) decodes to 16 kHz mono samples, then faster-whisper detects the language and
   transcribes with the `large-v3-turbo` model (`WHISPER_MODEL`: a model name or a local directory), which hears German noticeably better than `medium` for about half as
   long again on a laptop CPU. No `ffmpeg` is needed. Write the transcript with `audio`, `language` and `transcribed`. One commit
   for all of them, `memo: transcribe N recording(s)`, and push.
3. **Extract** from every transcript with no `extracted`: one agent call each, `--agent claude`
   (default, `claude -p --tools ""`, model `sonnet`) or `--agent copilot` (`copilot -s
   --available-tools`, model `claude-sonnet-5.5`); `--model` overrides the model. Either is
   given `extract.md`, the recording's start in Europe/Berlin (from the path, which is UTC) with its
   weekday, and the transcript text, on stdin, with no tools at all — text in, JSON
   out. The answer is a JSON array of `{ title, type, start, end?, important?, location?, quote }`.
   Each item is checked (`title` non-empty, `type` `task` or `event`, `start` a date or a
   timestamp) and written to `inbox/calendar/YYYY/MM/<start>-xxxx.md` with `stage: todo` for a
   task, `source`, and the quote in quotation marks as the body (Mine's renderer has no blockquotes). Every scalar is written as a JSON
   string, which is valid YAML, so nothing the model says can break the frontmatter. Then the
   transcript gets `extracted`, and the proposals and the stamp are **one commit**,
   `memo: N proposal(s) from <name>`, so a crash cannot leave proposals whose transcript says it
   was never looked at. An answer that is not valid JSON fails that one memo, which stays
   unstamped for the next run.
4. `git push`. A rejected push — the phone took a proposal meanwhile — is a `pull --rebase` and
   one more push, which cannot conflict: the pipeline only adds files and edits transcripts, and
   the app never touches either.

`--dry-run` transcribes and extracts but writes nothing to the clone, printing what it would
have done. Exit status is non-zero if any memo failed, so the timer's journal shows it.

**Setup**, once: `pip install faster-whisper tzdata` (on Windows: `conda activate mine-env`; with a
Python too new for onnxruntime wheels, `pip install --no-deps faster-whisper` plus its other
dependencies works, as the pipeline does not use the VAD filter). The model downloads on the first
run. Run it as `python memo/pipeline/run.py [--agent copilot]`. `run.py` checks for faster-whisper, the
chosen agent's CLI and `git` before touching the clone, and stops with what is missing. Both
agents use the login already on the laptop; there is no API key.

**The timer** is a systemd user timer (Linux only), daily at 06:30, `Persistent=true`, so a laptop asleep at
06:30 runs it on waking rather than skipping the day. `/memo`, a skill in `~/.claude/skills/memo/`
outside this repo, runs the same script by hand and reports what it did.

## Modules

```
memo/app.js     the screen, the recorder, the inbox, the raw editor, the settings, boot
memo/style.css  the button, its three states and the pulse, the inbox rows
memo/icon.svg   a microphone, an outline like every tile's
memo/pipeline/  the laptop side, above
```

One module: there is no model to keep pure. The record, pause and inbox glyphs are memo's own and
go in through `addIcons()`. The trashcan, the disk and the pen are the shared ones. The pulse is a CSS animation
on opacity, disabled under `@media (prefers-reduced-motion: reduce)`. The colour is `var(--bad)`,
never a hex.

The discard prompt reads and writes `mine.confirmDiscard`, and the dock position is
`mine.barPosition`. Memo has no `memo.*` settings of its own.

## Service worker

`memo` is one entry in `shared/apps.js`, and its files are precached like the others'.

## CSP

Unchanged. `getUserMedia` and `MediaRecorder` are not governed by CSP, and nothing is played back,
so no `media-src blob:` is needed.
