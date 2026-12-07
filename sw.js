import { APPS } from './shared/apps.js';
import { getConfig, apiBase } from './shared/store.js';

const VERSION = '2026-12-07.1';
const CACHE = `mine-${VERSION}`;

const SHELL = [
  './', './index.html', './app.js', './style.css', './home.css', './manifest.json', './icon.svg',
  './shared/apps.js', './shared/store.js', './shared/github.js', './shared/md.js',
  './shared/markdown.js', './shared/prefs.js', './shared/ui.js', './shared/sync.js',
  './shared/search.js', './shared/drag.js', './shared/local.js',
  './shared/vendor/js-yaml.mjs', './shared/vendor/rrule.mjs', './shared/vendor/tslib.mjs',
  './shared/vendor/codemirror.mjs',
  ...APPS.flatMap(a => [`./${a.slug}/`, `./${a.slug}/icon.svg`,
    ...(a.files || []).map(f => `./${a.slug}/${f}`)])
];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => undefined)
));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// The page asks both workers for their version and only offers the update when they differ:
// a byte-identical worker can sit waiting, and then "a worker is waiting" would mean a banner
// that never goes away.
self.addEventListener('message', e => {
  if (e.data === 'skip-waiting') self.skipWaiting();
  else if (e.data === 'version') e.ports[0]?.postMessage(VERSION);
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Never cache API traffic: a stale ETag would silently break sync.
  if (url.origin !== location.origin) return;
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const cached = await caches.match(e.request);
    const network = fetch(e.request).then(r => {
      if (r.ok) caches.open(CACHE).then(c => c.put(e.request, r.clone()));
      return r;
    }).catch(() => cached);
    return narrow(await (cached || network));
  })());
});

// The pages' own CSP allows any https host, since it cannot know the one chosen at setup. Both
// policies are enforced, so this header narrows it to the host this device uses — none at all in
// local mode. With nothing stored there is no header: setup must reach whatever host it is given.
// The trailing slash makes `/api/v3` a path prefix rather than one exact URL.
async function narrow(res) {
  if (!res?.headers.get('content-type')?.includes('text/html')) return res;
  const cfg = await getConfig();
  if (!cfg) return res;
  const headers = new Headers(res.headers);
  headers.set('Content-Security-Policy',
    `connect-src 'self'${cfg.mode === 'local' ? '' : ` ${apiBase(cfg.host)}/`}`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
