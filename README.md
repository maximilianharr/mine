# Mine

A set of small PWAs that keep your personal data as markdown in a private GitHub repo —
calendar, notes, zettelkasten, diary — so it stays portable and free of vendor lock-in.

**Live: https://maximilianharr.github.io/mine/** — install it to your home screen.

## Docs

| | |
| --- | --- |
| [REQUIREMENTS.md](REQUIREMENTS.md) | what the app does and how it behaves |
| [TECHNICAL-REQUIREMENTS.md](TECHNICAL-REQUIREMENTS.md) | how it is built, and the verified platform findings |
| [TEST-REQUIREMENTS.md](TEST-REQUIREMENTS.md) | what is checked before a change ships, and how |
| [calendar/](calendar/) | the calendar app, with its own pair of docs |
| [notes/](notes/) | the notes app, with its own pair of docs |
| [zettelkasten/](zettelkasten/) | the zettelkasten app, with its own pair of docs |
| [CLAUDE.md](CLAUDE.md) | how to find your way around without reading all of it |

## Layout

```
style.css                                         the shared base: tokens and chrome
index.html app.js home.css sw.js manifest.json    the main app
shared/   apps.js store.js github.js md.js        used by every app
          markdown.js prefs.js ui.js sync.js
          search.js drag.js
          vendor/
calendar/ notes/ zettelkasten/                    one folder per app
test/                                             the checks: test/run.sh
```

No build step: no bundler, no CI, no dependencies to install. `git push` deploys to GitHub
Pages. To run it locally, `python3 -m http.server` in this folder and open the printed URL.
`test/run.sh` runs the model checks in node and the rest in a headless browser, and installs
nothing either.

Voice memos are processed on the laptop: `python3 memo/pipeline/run.py` (add `--dry-run` to
only print) transcribes new recordings in `~/ws/mine-data` and proposes calendar entries into the
memo inbox. Setup is in [memo/TECHNICAL-REQUIREMENTS.md](memo/TECHNICAL-REQUIREMENTS.md#the-pipeline).

Data lives in a **separate private repo**, never in this one. The token is entered once in the
app, stored on the device, and scoped so it can only touch that data repo.

## Status

The main app, the sync layer and the on-device checks are done and verified end to end against a
real repo. The calendar is built — the five views, the kanban, the entry popup and its field
popups, the filter and the settings — and so are notes, a Keep-like grid of tagged markdown
notes, and the zettelkasten, linked markdown zettels in a live-preview editor; `test/run.sh`
covers them all.
