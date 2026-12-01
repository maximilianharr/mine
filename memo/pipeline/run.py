#!/usr/bin/env python3
"""Memo's laptop side: transcribe new recordings in the data repo, propose calendar entries from
each transcript into inbox/, commit and push. See memo/TECHNICAL-REQUIREMENTS.md, "The pipeline".

    memo/pipeline/run.py            the whole run
    memo/pipeline/run.py --dry-run  transcribe and extract, print, write nothing to the clone

MINE_DATA (default ~/ws/mine-data) is the clone. WHISPER_CLI and WHISPER_MODEL override where
whisper.cpp and its model are. Standard library only.
"""
import argparse, json, os, re, secrets, shutil, subprocess, sys, tempfile
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get('MINE_DATA', '~/ws/mine-data')).expanduser()
WHISPER = os.environ.get('WHISPER_CLI', 'whisper-cli')
MODEL = Path(os.environ.get('WHISPER_MODEL', '~/.local/share/whisper/ggml-medium.bin')).expanduser()
TZ = ZoneInfo('Europe/Berlin')
AUDIO = ('.webm', '.m4a')
ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
# memo/audio/2026/12/2026-12-01-0812-ab12.webm: the minute recording started, in UTC.
STARTED = re.compile(r'^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})-')
DAY = re.compile(r'^\d{4}-\d{2}-\d{2}$')
TIME = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}')
FM = re.compile(r'^---\n(.*?)\n---\n?', re.S)


def git(*args):
    return subprocess.run(['git', '-C', str(DATA), *args], check=True, text=True,
                          capture_output=True).stdout


def push():
    # The phone may have taken a proposal meanwhile. The pipeline only adds files and stamps
    # transcripts, which the app never touches, so the rebase cannot conflict.
    if subprocess.run(['git', '-C', str(DATA), 'push', '-q'], capture_output=True).returncode:
        git('pull', '-q', '--rebase')
        git('push', '-q')


def now():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


# ---- frontmatter, written as shared/md.js writes it ----

PLAIN = re.compile(r'^[A-Za-z0-9][A-Za-z0-9 _.:+/@-]*$')
TYPED = re.compile(r'^(true|false|null|~|-?\d+(\.\d+)?)$', re.I)


def scalar(v):
    if isinstance(v, bool):
        return 'true' if v else 'false'
    s = str(v)
    safe = PLAIN.match(s) and ': ' not in s and not s[-1:].isspace() and not TYPED.match(s)
    return s if safe else json.dumps(s, ensure_ascii=False)   # valid YAML double-quoted scalar


def serialize(data, body):
    lines = [f'{k}: {scalar(v)}' for k, v in data.items() if v not in (None, '')]
    return '---\n' + '\n'.join(lines) + '\n---\n\n' + body


def stamp(text, key, value):
    m = FM.match(text)
    return text[:m.end(1)] + f'\n{key}: {value}' + text[m.end(1):]


def has_key(text, key):
    m = FM.match(text)
    return bool(m and re.search(rf'^{key}:', m.group(1), re.M))


# ---- transcribe ----

def transcribe(audio):
    """The recording's text and the language whisper heard."""
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / 'a.wav'
        subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-i', str(audio), '-ar', '16000',
                        '-ac', '1', '-c:a', 'pcm_s16le', str(wav)], check=True)
        subprocess.run([WHISPER, '-m', str(MODEL), '-f', str(wav), '-l', 'auto', '-nt', '-np',
                        '-oj', '-of', str(Path(tmp) / 'a')], check=True, capture_output=True)
        out = json.loads((Path(tmp) / 'a.json').read_text())
    text = ' '.join(s['text'].strip() for s in out['transcription']).strip()
    return text, out['result']['language']


# ---- extract ----

def started(path):
    y, mo, d, h, mi = map(int, STARTED.match(path.name).groups())
    return datetime(y, mo, d, h, mi, tzinfo=timezone.utc)


def utc(local):
    """A local 'YYYY-MM-DDTHH:MM' as the calendar's UTC instant."""
    t = datetime.fromisoformat(local[:16]).replace(tzinfo=TZ).astimezone(timezone.utc)
    return t.strftime('%Y-%m-%dT%H:%M:%SZ')


def when(v):
    v = str(v or '')
    return v if DAY.match(v) else utc(v) if TIME.match(v) else None


def ask_claude(transcript, recorded):
    prompt = ((HERE / 'extract.md').read_text()
              + f'\n\nRecorded: {recorded:%A %Y-%m-%d %H:%M} (Europe/Berlin)\n\nTranscript:\n'
              + transcript)
    # No tools at all: text in, JSON out.
    out = subprocess.run(['claude', '-p', '--tools', '', '--no-session-persistence',
                          '--model', 'sonnet'], input=prompt, text=True, capture_output=True,
                         check=True, timeout=600).stdout
    return json.loads(out[out.index('['):out.rindex(']') + 1])


def proposals(md_rel, text, language):
    """[(path, file text)] for one transcript."""
    body = FM.sub('', text, count=1).strip()
    if not body:
        return []
    items = ask_claude(body, started(Path(md_rel)).astimezone(TZ))
    if not isinstance(items, list):
        raise ValueError('the answer is not a list')
    open_q, close_q = ('„', '“') if language == 'de' else ('“', '”')
    out = []
    for it in items:
        start = when(it.get('start')) if isinstance(it, dict) else None
        title = str(it.get('title') or '').strip() if isinstance(it, dict) else ''
        if not title or it.get('type') not in ('task', 'event') or not start:
            print(f'  skipped, not a proposal: {json.dumps(it, ensure_ascii=False)}')
            continue
        data = {'title': title, 'type': it['type'], 'start': start, 'end': when(it.get('end')),
                'stage': 'todo' if it['type'] == 'task' else None,
                'important': True if it.get('important') is True else None,
                'location': str(it.get('location') or '').strip() or None, 'source': md_rel}
        quote = str(it.get('quote') or '').strip()
        hhmm = '0000' if DAY.match(start) else start[11:13] + start[14:16]
        name = f'{start[:10]}-{hhmm}-' + ''.join(secrets.choice(ALPHABET) for _ in range(4))
        path = f'inbox/calendar/{start[:4]}/{start[5:7]}/{name}.md'
        out.append((path, serialize(data, f'{open_q}{quote}{close_q}\n' if quote else '')))
    return out


# ---- the run ----

def missing():
    need = [] if shutil.which(WHISPER) else [f'{WHISPER} (build whisper.cpp, or set WHISPER_CLI)']
    if not MODEL.is_file():
        need.append(f'{MODEL} (the medium model, or set WHISPER_MODEL)')
    need += [t for t in ('ffmpeg', 'claude', 'git') if not shutil.which(t)]
    if not (DATA / '.git').exists():
        need.append(f'a clone of the data repo at {DATA} (or set MINE_DATA)')
    return need


def main():
    ap =argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--dry-run', action='store_true')
    dry = ap.parse_args().dry_run

    need = missing()
    if need:
        print('memo: missing', *need, sep='\n  ')
        return 2
    if git('status', '--porcelain'):
        print(f'memo: {DATA} has uncommitted changes; nothing done')
        return 2
    if not dry:
        git('pull', '-q', '--rebase')

    audio_dir = DATA / 'memo' / 'audio'
    failed = 0
    texts = {}   # transcript path -> text, for this run's extraction

    fresh = sorted(p for p in audio_dir.rglob('*')
                   if p.suffix in AUDIO and STARTED.match(p.name) and not p.with_suffix('.md').exists())
    for a in fresh:
        try:
            text, lang = transcribe(a)
        except Exception as e:
            print(f'failed to transcribe {a.relative_to(DATA)}: {e}')
            failed += 1
            continue
        md = a.with_suffix('.md')
        texts[md] = serialize({'audio': a.name, 'language': lang, 'transcribed': now()},
                              text + '\n')
        print(f'transcribed {a.relative_to(DATA)} ({lang})')
    if texts and not dry:
        for md, t in texts.items():
            md.write_text(t)
        git('add', '--', *[str(md) for md in texts])
        git('commit', '-q', '-m', f'memo: transcribe {len(texts)} recording(s)')
        push()

    for md in sorted(audio_dir.rglob('*.md')):
        texts.setdefault(md, md.read_text())
    proposed = 0
    for md, text in sorted(texts.items()):
        if has_key(text, 'extracted') or not STARTED.match(md.name):
            continue
        rel = str(md.relative_to(DATA))
        m = re.search(r'^language: *(\S+)', FM.match(text).group(1), re.M) if FM.match(text) else None
        try:
            props = proposals(rel, text, m.group(1) if m else '')
        except Exception as e:
            print(f'failed to extract from {rel}: {e}')
            failed += 1
            continue
        for path, body in props:
            print(f'proposed {path}: {re.search(r"^title: (.*)$", body, re.M).group(1)}')
        if dry:
            continue
        for path, body in props:
            (DATA / path).parent.mkdir(parents=True, exist_ok=True)
            (DATA / path).write_text(body)
        md.write_text(stamp(text, 'extracted', now()))
        # The proposals and the stamp in one commit: never proposals whose memo reads unread.
        git('add', '--', rel, *[p for p, _ in props])
        git('commit', '-q', '-m', f'memo: {len(props)} proposal(s) from {md.stem}')
        proposed += 1
    if proposed:
        push()

    print(f'memo: {len(fresh)} to transcribe, {failed} failed'
          + (' (dry run, nothing written)' if dry else ''))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
