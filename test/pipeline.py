#!/usr/bin/env python3
"""memo/pipeline/run.py against a throwaway clone with a bare remote. ffmpeg, whisper-cli and
claude are stubs on PATH, so this needs neither a model nor a login. What it checks and why is in
TEST-REQUIREMENTS.md under "The pipeline". Run by test/run.sh.
"""
import atexit, json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
RUN = REPO / 'memo' / 'pipeline' / 'run.py'
fails = 0


def ok(name, cond, detail=''):
    global fails
    print(('pass  ' if cond else 'FAIL  ') + name + ('' if cond else f'  — {detail}'))
    fails += not cond


def sh(*a, cwd=None):
    return subprocess.run(a, cwd=cwd, check=True, text=True, capture_output=True).stdout


# The frontmatter as the app reads it: shared/md.js under node, not a second parser.
def parse(text):
    js = ("import { parse } from %s; let s = ''; process.stdin.on('data', d => s += d)"
          ".on('end', () => console.log(JSON.stringify(parse(s))));") % json.dumps(str(REPO / 'shared/md.js'))
    return json.loads(subprocess.run(['node', '--input-type=module', '-e', js], input=text,
                                     text=True, capture_output=True, check=True).stdout)


T = Path(tempfile.mkdtemp())
atexit.register(shutil.rmtree, T, True)
stubs, data, remote = T / 'bin', T / 'data', T / 'remote.git'
stubs.mkdir()
STUB = {
    # The last argument is the WAV to write.
    'ffmpeg': '#!/bin/sh\nfor a; do :; done; : > "$a"\n',
    # -of <base> -> <base>.json, in whisper.cpp's shape.
    'whisper-cli': '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = -of ] && base=$2; shift; done\n'
                   'cat "$STUB_DIR/whisper.json" > "$base.json"\n',
    # The prompt is kept for the checks; the answer is whatever the check put there.
    'claude': '#!/bin/sh\ncat > "$STUB_DIR/prompt.txt"\ncat "$STUB_DIR/answer.txt"\n',
}
for name, body in STUB.items():
    (stubs / name).write_text(body)
    (stubs / name).chmod(0o755)
(T / 'model.bin').write_text('')
(T / 'whisper.json').write_text(json.dumps({
    'result': {'language': 'de'},
    'transcription': [{'text': ' Ich muss bis Freitag den Reifenwechsel buchen.'},
                      {'text': ' Und Zahnarzt Dienstag um 14 Uhr.'}]}))
ANSWER = [
    {'title': 'Reifenwechsel buchen', 'type': 'task', 'start': '2026-12-04',
     'quote': 'Ich muss bis Freitag den Reifenwechsel buchen.'},
    {'title': 'Zahnarzt', 'type': 'event', 'start': '2026-12-08T14:00', 'important': True,
     'quote': 'Zahnarzt Dienstag um 14 Uhr.'},
    {'title': 'Call "Bob": re: taxes #1', 'type': 'task', 'start': '2026-12-01', 'quote': 'x'},
    {'title': '', 'type': 'task', 'start': '2026-12-01'},
]
(T / 'answer.txt').write_text('Here you go:\n' + json.dumps(ANSWER))
env = {**os.environ, 'PATH': f'{stubs}:{os.environ["PATH"]}', 'STUB_DIR': str(T),
       'MINE_DATA': str(data), 'WHISPER_MODEL': str(T / 'model.bin')}

sh('git', 'init', '-q', '--bare', '-b', 'main', str(remote))
sh('git', 'clone', '-q', str(remote), str(data))
for k, v in (('user.name', 'test'), ('user.email', 'test@example.invalid')):
    sh('git', 'config', k, v, cwd=data)
A = data / 'memo/audio/2026/12'
A.mkdir(parents=True)
(A / '2026-12-01-0812-ab12.webm').write_bytes(b'not really audio')
(A / '2026-11-30-1000-done.webm').write_bytes(b'not really audio')
DONE = '---\naudio: 2026-11-30-1000-done.webm\nlanguage: en\ntranscribed: x\nextracted: x\n---\n\nold\n'
(A / '2026-11-30-1000-done.md').write_text(DONE)
sh('git', 'add', '-A', cwd=data)
sh('git', 'commit', '-q', '-m', 'seed', cwd=data)
sh('git', 'push', '-q', '-u', 'origin', 'main', cwd=data)


def run(*a):
    return subprocess.run([sys.executable, str(RUN), *a], env=env, text=True, capture_output=True)


def head():
    return sh('git', 'rev-parse', 'HEAD', cwd=data).strip()


# ---- a first run ----

r = run()
ok('a clean run exits 0', r.returncode == 0, r.stdout + r.stderr)
md = A / '2026-12-01-0812-ab12.md'
t = parse(md.read_text()) if md.exists() else {'data': {}, 'body': ''}
ok('a recording without a transcript gets one, with audio, language and transcribed',
   t['data'].get('audio') == '2026-12-01-0812-ab12.webm' and t['data'].get('language') == 'de'
   and bool(t['data'].get('transcribed')), t)
ok('the transcript is the segments joined',
   t['body'].strip() == 'Ich muss bis Freitag den Reifenwechsel buchen. Und Zahnarzt Dienstag um 14 Uhr.',
   t['body'])
ok('and it is stamped extracted', bool(t['data'].get('extracted')), t['data'])
ok('a recording with a transcript is left alone', (A / '2026-11-30-1000-done.md').read_text() == DONE)

prompt = (T / 'prompt.txt').read_text()
ok('the extractor is told the recording start in Europe/Berlin, with the weekday',
   'Recorded: Tuesday 2026-12-01 09:12 (Europe/Berlin)' in prompt, prompt[-300:])
ok('and is handed the transcript', 'Reifenwechsel buchen. Und Zahnarzt' in prompt)

props = sorted(p.relative_to(data).as_posix() for p in (data / 'inbox').rglob('*.md'))
ok('each valid item is a proposal under inbox/calendar/YYYY/MM/<start>-xxxx.md, the invalid one skipped',
   len(props) == 3 and all(re.fullmatch(r'inbox/calendar/2026/12/2026-12-0\d-\d{4}-[a-z0-9]{4}\.md', p)
                           for p in props), props)
P = {parse((data / p).read_text())['data']['title']: (p, parse((data / p).read_text())) for p in props}
reif, zahn = P.get('Reifenwechsel buchen'), P.get('Zahnarzt')
ok('a task is all-day, stage todo, named by its day', reif and reif[1]['data'] == {
    'title': 'Reifenwechsel buchen', 'type': 'task', 'start': '2026-12-04', 'stage': 'todo',
    'source': 'memo/audio/2026/12/2026-12-01-0812-ab12.md'} and '/2026-12-04-0000-' in reif[0], reif)
ok('the quote is the body, in German quotation marks for a German memo',
   reif and reif[1]['body'].strip() == '„Ich muss bis Freitag den Reifenwechsel buchen.“', reif)
ok('an event has no stage, its local time is stored in UTC and names the file',
   zahn and zahn[1]['data'].get('start') == '2026-12-08T13:00:00Z' and 'stage' not in zahn[1]['data']
   and '/2026-12-08-1300-' in zahn[0], zahn)
ok('important comes through', zahn and zahn[1]['data'].get('important') is True, zahn)
ok('a title full of quotes and colons still parses', 'Call "Bob": re: taxes #1' in P, list(P))

files = sh('git', 'show', '--name-only', '--format=', 'HEAD', cwd=data).split()
ok('the proposals and the stamp are one commit',
   sorted(files) == sorted(props + ['memo/audio/2026/12/2026-12-01-0812-ab12.md']), files)
ok('and it was pushed', sh('git', 'rev-parse', 'origin/main', cwd=data).strip() == head())

# ---- nothing to do ----

before = head()
r = run()
ok('a second run does nothing', r.returncode == 0 and head() == before, r.stdout + r.stderr)

# ---- a bad answer, and a dry run ----

(A / '2026-12-02-1700-zz99.webm').write_bytes(b'not really audio')
sh('git', 'add', '-A', cwd=data)
sh('git', 'commit', '-q', '-m', 'another', cwd=data)
sh('git', 'push', '-q', cwd=data)

(T / 'answer.txt').write_text('[]')
before = head()
r = run('--dry-run')
ok('--dry-run leaves the clone untouched', r.returncode == 0 and head() == before
   and not sh('git', 'status', '--porcelain', cwd=data) and 'transcribed' in r.stdout, r.stdout)

(T / 'answer.txt').write_text('Sorry, I cannot help with that.')
r = run()
zz = (A / '2026-12-02-1700-zz99.md').read_text() if (A / '2026-12-02-1700-zz99.md').exists() else ''
ok('an answer that is not JSON exits non-zero', r.returncode != 0, r.stdout)
ok('and leaves that transcript written but unstamped', zz and 'extracted:' not in zz, zz)

(T / 'answer.txt').write_text('[]')
r = run()
zz = (A / '2026-12-02-1700-zz99.md').read_text()
ok('the next run picks it up, and a memo with nothing in it is stamped with no proposals',
   r.returncode == 0 and 'extracted:' in zz and 'memo: 0 proposal(s)' in sh('git', 'log', '-1', '--format=%s', cwd=data),
   r.stdout)

# ---- a dirty clone ----

(data / 'stray.md').write_text('hand edit')
before = head()
r = run()
ok('a dirty clone stops the run, committing nothing', r.returncode == 2 and head() == before, r.stdout)

print(f'\n{"all pipeline checks passed" if not fails else f"{fails} pipeline check(s) failed"}')
sys.exit(1 if fails else 0)
