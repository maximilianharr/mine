import { APPS } from './shared/apps.js';
import { getConfig, setConfig, persist, hostOf } from './shared/store.js';
import { THEMES, DATE_FORMATS, loadPrefs, setPref, applyTheme } from './shared/prefs.js';
import { testConnection } from './shared/github.js';
import { supported, access } from './shared/local.js';
import { createSync } from './shared/sync.js';
import { el, row, choose } from './shared/ui.js';

const $ = s => document.querySelector(s);

// Trusted Types refuse plain strings at the two places this screen hands the browser something to
// parse or run: a tile's own icon.svg and the worker's own sw.js, both from our own origin.
const trusted = self.trustedTypes?.createPolicy('mine', { createHTML: s => s, createScriptURL: s => s });
const show = id => document.querySelectorAll('section').forEach(s => s.hidden = s.id !== id);

// The same sequence every screen in Mine runs, and for the same reason: the queue is shared, so
// whichever screen is open is the one that has to push what the other one left behind. This
// screen has no model to reload and no logs panel to send you to, so it takes neither.
const sync = createSync({ line: $('#status') });

// ---- setup ----

$('#setup-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const msg = $('#setup-msg');
  const cfg = Object.fromEntries(new FormData(e.target));
  btn.disabled = true;
  msg.className = 'msg';
  msg.textContent = 'Checking…';
  try {
    cfg.host = hostOf(cfg.host);
    const info = await testConnection(cfg);
    await setConfig(cfg);
    await persist();
    msg.textContent = info.private ? '' : 'Note: that repo is public.';
    await home();
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'msg bad';
  } finally {
    btn.disabled = false;
  }
});

// Local mode: the folder is the whole setup. Chrome offers "Allow on every visit" on the
// permission prompt this click raises, after which no screen has to ask again.
$('#local').hidden = !supported();

$('#choose-folder').addEventListener('click', async () => {
  const msg = $('#setup-msg');
  msg.className = 'msg';
  msg.textContent = '';
  let dir;
  try { dir = await showDirectoryPicker({ id: 'mine', mode: 'readwrite' }); }
  catch { return; }                                   // the picker was dismissed
  if (!await access(dir, true)) {
    msg.textContent = 'Mine needs read and write access to that folder.';
    msg.className = 'msg bad';
    return;
  }
  await setConfig({ mode: 'local', dir, name: dir.name });
  await persist();
  await home();
});

// ---- home ----

// The icon inline rather than as an <img>: it is an outline in `currentColor`, which an image
// cannot inherit, so as an <img> it was black on every theme. Inline it takes the tile's ink.
async function tileIcon(slug) {
  try {
    const text = await (await fetch(`./${slug}/icon.svg`)).text();
    const svg = new DOMParser().parseFromString(trusted ? trusted.createHTML(text) : text, 'image/svg+xml').documentElement;
    if (svg.nodeName !== 'svg') return null;
    svg.setAttribute('aria-hidden', 'true');
    return document.importNode(svg, true);
  } catch { return null; }
}

async function home() {
  const cfg = await getConfig();

  $('#tiles').replaceChildren(...APPS.map(a => {
    const link = document.createElement('a');
    link.className = 'tile';
    link.href = `./${a.slug}/`;
    const name = document.createElement('span');
    name.textContent = a.label;
    link.append(name);
    tileIcon(a.slug).then(svg => svg && link.prepend(svg));
    return link;
  }));

  const days = cfg.expiresAt ? Math.ceil((new Date(cfg.expiresAt) - Date.now()) / 86400000) : null;
  const expiry = $('#expiry');
  expiry.hidden = days === null || days > 14;
  if (!expiry.hidden) {
    expiry.textContent = days <= 0
      ? 'Your token has expired. Replace it in settings.'
      : `Your token expires in ${days} day(s). Replace it in settings.`;
  }

  show('home');
  await sync.refresh();
}

addEventListener('focus', () => { if (!$('#home').hidden) sync.refresh(); });

// ---- settings ----

$('#to-settings').addEventListener('click', async () => {
  const cfg = await getConfig();
  const version = await versionOf(navigator.serviceWorker?.controller);
  $('#pull-msg').textContent = '';
  const local = cfg.mode === 'local';
  $('#pull').textContent = local ? 'Read folder' : 'Pull';
  $('#settings-info').replaceChildren(...Object.entries(local ? {
    Folder: `${cfg.name} (local, no git)`,
    Version: version ?? 'unknown'
  } : {
    Host: cfg.host || 'github.com',
    Repo: `${cfg.owner}/${cfg.repo}`,
    Branch: cfg.branch,
    Token: `on this device only${cfg.expiresAt ? `, expires ${cfg.expiresAt}` : ''}`,
    Version: version ?? 'unknown'
  }).flatMap(([k, v]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    return [dt, dd];
  }));
  await minePrefs();
  show('settings');
});

$('#to-home').addEventListener('click', home);

// The same push-then-pull as opening the tile screen, without leaving settings; its outcome is
// the home line's, repeated under the button.
$('#pull').addEventListener('click', async e => {
  e.target.disabled = true;
  await sync.refresh();
  $('#pull-msg').textContent = $('#status').textContent;
  $('#pull-msg').classList.toggle('bad', $('#status').classList.contains('bad'));
  e.target.disabled = false;
});

// Theme and date format belong to Mine rather than to any one app, so the same two rows appear
// here and in every app's settings.
async function minePrefs() {
  const prefs = await loadPrefs();
  const set = key => async v => {
    await setPref(key, v);
    if (key === 'theme') applyTheme(v);
  };
  $('#mine-prefs').replaceChildren(
    row('Theme', choose(THEMES.map(t => [t, t]), prefs.theme, set('theme'))),
    row('Date format', choose(DATE_FORMATS.map(f => [f, f]), prefs.dateFormat, set('dateFormat'))),
    el('p', 'note', 'Both apply to all of Mine. They follow the device until you choose otherwise.')
  );
}

$('#forget').addEventListener('click', () => {
  if (!confirm('Remove the repo settings and token from this device? Your data in GitHub is untouched.')) return;
  indexedDB.deleteDatabase('mine');
  location.reload();
});

// ---- service worker ----

// Ask a worker for its VERSION. An older worker that predates the version message answers
// nothing, and the timeout reports that as null.
function versionOf(worker) {
  return new Promise(resolve => {
    if (!worker) return resolve(null);
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 1500);
    ch.port1.onmessage = e => { clearTimeout(timer); resolve(e.data); };
    try { worker.postMessage('version', [ch.port2]); }
    catch { clearTimeout(timer); resolve(null); }
  });
}

// Skip-waiting, then reload once the new worker has taken over.
function takeOver(worker) {
  navigator.serviceWorker.addEventListener('controllerchange',
    () => location.reload(), { once: true });
  worker.postMessage('skip-waiting');
}

// The way to the newest version that does not depend on the banner being there. A plain reload
// would leave a waiting worker waiting, so look for one first and hand over to it.
$('#reload-app').addEventListener('click', async () => {
  const reg = await navigator.serviceWorker?.getRegistration();
  // Offline there is nothing to fetch, and the reload still happens.
  await reg?.update().catch(() => {});
  const w = reg?.installing;
  if (w) await new Promise(done => w.addEventListener('statechange', done, { once: true }));
  if (reg?.waiting) takeOver(reg.waiting);
  else location.reload();
});

function registerSW() {
  if (!navigator.serviceWorker) return;
  navigator.serviceWorker.register(trusted ? trusted.createScriptURL('./sw.js') : './sw.js', { type: 'module', scope: './' }).then(reg => {
    // "A worker is waiting" is not the test: a byte-identical worker can wait, and the banner
    // would then show on an app with no update at all and never go away. Offer it only when the
    // version waiting to take over genuinely differs from the one running.
    const offer = async () => {
      if (!reg.waiting || !navigator.serviceWorker.controller) return;
      const [waiting, active] = await Promise.all([versionOf(reg.waiting), versionOf(reg.active)]);
      if (waiting !== active) $('#update').hidden = false;
    };
    offer();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(); });
    });
    $('#reload').addEventListener('click', () => { if (reg.waiting) takeOver(reg.waiting); });
  }).catch(() => { /* an app that cannot cache still works online */ });
}

// ---- boot ----

registerSW();
applyTheme((await loadPrefs()).theme);
if (await getConfig()) await home(); else show('setup');
