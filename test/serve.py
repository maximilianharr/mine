#!/usr/bin/env python3
"""Serves the working tree for the browser checks, plus one synthetic route per app.

/__fixture/<app>.json is what test/check-<app>.mjs seeds the local mirror with. It is generated
rather than committed as markdown so that it always lands in the month the checks run in - a
fixture pinned to April would leave the month view empty and the checks green.

A new app adds a function here and names it in FIXTURES. An app with no data of its own - the
tile screen - takes the empty one, which still gets it a config and a mirror to open against.
"""
import http.server, json, os, sys
from datetime import date

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787

# Weekday offsets within the month, so there is always a Saturday task, a day with more entries
# than a desktop cell shows, all-day items, and the long titles that used to blow the grid open.
#
# A row may carry a sixth item: extra frontmatter lines - `important: true` for the importance
# checks, a recurrence rule for the repeating ones, an `end:` for the multi-day ones. `{+n}` in
# one of those is the start day plus n, written out, so a span lands in the month being checked.
# An explicit `end:` replaces the one a timed row is given automatically.
ROWS = [
    (1,  "09:00", "Sprint planning",                  "work",   "event"),
    (1,  "14:00", "Review the open pull requests",    "work",   "task",  "todo",
     ["important: true"]),
    (2,  None,    "Dentist",                          "health", "event"),
    (3,  "08:30", "Standup",                          "work",   "event"),
    (3,  "11:00", "Write the quarterly board report", "work",   "task",  "doing"),
    (3,  "17:00", "Gym",                              "health", "event"),
    # A fifth entry on the 3rd, so a desktop cell, which shows four, has a `+N` too.
    (3,  "19:00", "Choir rehearsal",                  "home",   "event"),
    (5,  "13:00", "Deploy the release",               "work",   "task",  "todo"),
    (3,  None,    "Water the plants",                 "home",   "task",  "todo",
     ['recurrence: "FREQ=WEEKLY"']),
    (6,  "10:00", "Fix the bathroom tap",             "home",   "task",  "todo"),
    (7,  None,    "Family lunch",                     "home",   "event"),
    (10, "08:30", "Standup",                          "work",   "event"),
    (12, "11:00", "Weekly shop",                      "home",   "task",  "done"),
    (15, "14:00", "Physiotherapy appointment",        "health", "event"),
    (17, "10:00", "Architecture review",              "work",   "event"),
    (17, "16:00", "Call the insurance company",       "home",   "task",  "todo"),
    (20, "09:00", "Design review",                    "work",   "event"),
    (20, "15:00", "Submit the expenses",              "work",   "task",  "todo",
     ["important: true"]),
    (21, "10:00", "Repaint the hallway",              "home",   "task",  "todo"),
    (24, "13:00", "Doctor",                           "health", "event"),
    (26, "09:00", "Sprint review",                    "work",   "event"),
    # Two spans: an all-day one across three days, and a timed one across midnight. Both are
    # top-row entries in every view, and the all-day one covers a day that already has an entry
    # on it, which is where a span and an ordinary line have to share a cell.
    (9,  None,    "Berlin conference",               "work",   "event", None, ["end: {+2}"]),
    (22, "21:00", "Night shift",                     "home",   "event", None,
     ["end: {+1}T06:00:00Z"]),
]


def plus(line, today, day):
    """`{+n}` is the row's own day plus n, as a date in the month being checked."""
    import re
    return re.sub(r"\{\+(\d+)\}",
                  lambda m: "%04d-%02d-%02d" % (today.year, today.month, day + int(m.group(1))),
                  line)


def calendar():
    today = date.today()
    files = [
        {"path": "calendar/groups.md", "oid": "g1",
         "text": open(os.path.join(REPO, "calendar/sample/groups.md")).read()},
        # One sprint covering the whole month, so the board shows every task above whatever day
        # the checks run on. Two weeks from the 1st left the 29th-31st in a third sprint holding
        # none of these rows, and the board checks failed on the last days of every month.
        {"path": "calendar/settings.md", "oid": "s1",
         "text": "---\nkanban-anchor: %s\nkanban-interval: 5\n---\n" % today.replace(day=1)},
    ]
    for i, row in enumerate(ROWS):
        day, time, title, group, kind = row[:5]
        key = "%04d-%02d-%02d" % (today.year, today.month, day)
        extra = [plus(x, today, day) for x in (row[6] if len(row) > 6 else [])]
        ends = any(x.startswith("end:") for x in extra)
        fm = ['title: "%s"' % title, "type: " + kind]
        if time:
            fm.append("start: %sT%s:00Z" % (key, time))
            if not ends:
                fm.append("end: %sT%02d:%s:00Z" % (key, int(time[:2]) + 1, time[3:]))
        else:
            fm.append("start: " + key)
        fm.append("group: " + group)
        if kind == "task":
            fm.append("stage: " + row[5])
        fm.extend(extra)
        files.append({
            "path": "calendar/%04d/%02d/%s-%s-%04x.md" % (
                today.year, today.month, key, (time or "0000").replace(":", ""), i),
            "oid": "f%d" % i,
            "text": "---\n" + "\n".join(fm) + "\n---\n\nNotes for %s.\n" % title})
    return files


# Notes with different `updated` times, two tags shared between them, one untagged, one with a
# long body, one carrying a key the app does not own, which a save must keep, and the oldest one
# pinned, so it leads the grid.
NOTES = [
    ("2026-11-20T08:00:00Z", "2026-11-25T09:00:00Z", "Groceries", ["home", "shopping"],
     "- [x] milk\n- [ ] eggs\n- [ ] **good** coffee", []),
    ("2026-11-18T10:00:00Z", "2026-11-24T19:40:00Z", "Trip ideas", ["travel"],
     "## Portugal\n\nLisbon, then the train to *Porto*. " + "A long paragraph about it. " * 40,
     ["source: phone"]),
    ("2026-11-10T12:00:00Z", "2026-11-22T07:00:00Z", "Quarterly report", ["work"],
     "Outline the `numbers` first.", []),
    ("2026-11-05T09:00:00Z", "2026-11-21T09:00:00Z", "Loose thought", [],
     "Nothing tagged here.", []),
    ("2026-11-01T09:00:00Z", "2026-11-20T09:00:00Z", "Paint the hallway", ["home"], "",
     ["pinned: true"]),
]


def notes():
    files = []
    for i, (created, updated, title, tags, body, extra) in enumerate(NOTES):
        fm = ['title: "%s"' % title, "created: " + created, "updated: " + updated]
        if tags:
            fm.append("tags:")
            fm.extend("  - " + t for t in tags)
        fm.extend(extra)
        day, time = created.split("T")
        files.append({
            "path": "notes/%s/%s/%s-%s-n%03d.md" % (day[:4], day[5:7], day, time[:5].replace(":", ""), i),
            "oid": "n%d" % i,
            "text": "---\n" + "\n".join(fm) + "\n---\n\n" + body + "\n"})
    return files


# Memo's inbox: two calendar proposals, listed out of date order, and a file with no title, which
# must still show as something. The dates are fixed: nothing here is placed on a grid.
MEMO = [
    ("inbox/calendar/2026/12/2026-12-08-1300-zahn.md",
     'title: Zahnarzt\ntype: event\nstart: "2026-12-08T13:00:00Z"\nend: "2026-12-08T14:00:00Z"\n'
     'source: memo/audio/2026/12/2026-12-01-0812-ab12.md', '„Zahnarzt Dienstag um 14 Uhr"'),
    ("inbox/calendar/2026/12/2026-12-04-0000-reif.md",
     "title: Reifenwechsel buchen\ntype: task\nstart: 2026-12-04\nstage: todo\n"
     "source: memo/audio/2026/12/2026-12-01-0812-ab12.md",
     '„Ich muss bis Freitag noch den Reifenwechsel buchen"'),
    ("inbox/diary/2026/12/2026-12-01-0812-dxyz.md", "mood: good", "A walk by the river."),
]


def memo():
    return [{"path": p, "oid": "m%d" % i, "text": "---\n%s\n---\n\n%s\n" % (fm, body)}
            for i, (p, fm, body) in enumerate(MEMO)]


# Zettels in three month folders linking each other by id, one link to an id that does not exist,
# tags shared between them, one untagged carrying a key the app does not own, one showing an image
# (whose bytes the suite puts in the mirror, since JSON cannot carry them), and one written by hand
# with no frontmatter and no heading on line 1. The dates are fixed: nothing here is on a grid.
ZETTELS = [
    ("2026/11/202611281015-ab12", "created: 2026-11-28T10:15:00Z\nupdated: 2026-11-28T10:40:00Z\n"
     "tags:\n  - method", "# One idea per slip\n\nA zettel holds **one** idea."),
    ("2026/12/202612071430-k3f9", "created: 2026-12-07T14:30:00Z\nupdated: 2026-12-07T15:02:11Z\n"
     "tags:\n  - method\n  - reading",
     "# How a slip-box grows\n\nFrom links, as [[202611281015-ab12]] says, not [[209901010000-gone]].\n\n"
     "See [Zettlr](https://www.zettlr.com)."),
    ("2026/12/202612051200-c7d8", "created: 2026-12-05T12:00:00Z\nupdated: 2026-12-05T12:30:00Z\n"
     "tags:\n  - reading", "# Reading list\n\nStart with [[202611281015-ab12]].\n\n"
     "![cover](../../imgs/0123456789abcdef.jpg)\n\nEnd of the list."),
    ("2026/12/202612020900-u1u1", "created: 2026-12-02T09:00:00Z\nupdated: 2026-12-02T09:10:00Z\n"
     "source: phone", "# Loose idea\n\nNothing tagged here."),
    ("2026/10/hand-written", None, "Some intro line\n\n# Hand title\n\nWritten by hand."),
]


def zettelkasten():
    return [{"path": "zettelkasten/%s.md" % p, "oid": "z%d" % i,
             "text": ("---\n%s\n---\n" % fm if fm else "") + body + "\n"}
            for i, (p, fm, body) in enumerate(ZETTELS)]


# The tile screen reads no files of its own: what it needs is the config the seed writes anyway.
FIXTURES = {"calendar": calendar, "notes": notes, "memo": memo, "zettelkasten": zettelkasten,
            "mine": lambda: []}

PREFIX = "/__fixture/"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=REPO, **k)

    def do_GET(self):
        if not self.path.startswith(PREFIX):
            return super().do_GET()
        app = self.path[len(PREFIX):].split("?")[0].removesuffix(".json")
        if app not in FIXTURES:
            return self.send_error(404, "no fixture for %r" % app)
        body = json.dumps(FIXTURES[app]()).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")   # never check a cached copy
        super().end_headers()

    def log_message(self, *a):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
