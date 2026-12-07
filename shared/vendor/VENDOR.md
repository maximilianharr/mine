# Vendored dependencies

Committed, not loaded from a CDN: the CSP is `script-src 'self'`. Update by downloading the
pinned URL again and committing the result.

| File | Version | Source |
| --- | --- | --- |
| `js-yaml.mjs` | 4.1.0 | https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.mjs |
| `rrule.mjs` | 2.8.1 | https://cdn.jsdelivr.net/npm/rrule@2.8.1/+esm |
| `tslib.mjs` | 2.6.2 | https://cdn.jsdelivr.net/npm/tslib@2.6.2/+esm |
| `codemirror.mjs` | see below | built locally with esbuild, see below |

**Load YAML with `CORE_SCHEMA`, never the default.** The default schema is YAML 1.1 and parses
`start: 2026-04-18` into a JS Date at UTC midnight, which silently shifts all-day entries by a
day east of UTC. `shared/md.js` already does this; anything else reading frontmatter must too.

## rrule

`rrule.mjs` is jsDelivr's bundle of `rrule@2.8.1/dist/esm/index.js`. It is the only vendored
file with an edit: jsDelivr emits a single `import` of its tslib helpers from a CDN path, which
`script-src 'self'` forbids and which would not resolve from disk. That one specifier is
rewritten to a relative import of the tslib bundle beside it:

```
-import{__extends as ne,…}from"/npm/tslib@2.6.2/+esm"
+import{__extends as ne,…}from"./tslib.mjs"
```

Nothing else is changed, and neither file references any other URL. Re-apply that single
substitution when updating. `tslib.mjs` is jsDelivr's bundle of `tslib@2.6.2/tslib.es6.mjs` and
imports nothing.

**rrule works in UTC.** For an all-day rule, `DTSTART` is UTC midnight and the occurrence is
read back with `getUTC*()`; calling `getDate()` on the returned Date gives the previous day east
of UTC. `UNTIL` is written in the `Z` form. `calendar/data.js` is the only caller.

## codemirror

`codemirror.mjs` is one ES module bundling the CodeMirror 6 packages the zettelkasten's editor
uses. Its packages import each other by bare name, which a page without a bundler cannot
resolve, so unlike the others it is built rather than downloaded. Pinned:

| Package | Version |
| --- | --- |
| `@codemirror/state` | 6.7.6 |
| `@codemirror/view` | 6.44.2 |
| `@codemirror/commands` | 6.11.2 |
| `@codemirror/search` | 6.7.3 |
| `@codemirror/autocomplete` | 6.20.4 |
| `style-mod` | 4.1.5 (pulled in by `view`) |
| `esbuild` | 0.28.2 |

In an empty folder outside the repo:

```
npm install @codemirror/state@6.7.6 @codemirror/view@6.44.2 @codemirror/commands@6.11.2 \
  @codemirror/search@6.7.3 @codemirror/autocomplete@6.20.4 esbuild@0.28.2
sed -i 's/if (!root.head && root.adoptedStyleSheets && win.CSSStyleSheet) {/if (root.adoptedStyleSheets \&\& win.CSSStyleSheet) {/' \
  node_modules/style-mod/src/style-mod.js
cat > entry.js <<'X'
export { EditorState, EditorSelection, StateEffect, Prec } from '@codemirror/state';
export { EditorView, keymap, Decoration, WidgetType, ViewPlugin, drawSelection } from '@codemirror/view';
export { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
export { search, searchKeymap, openSearchPanel } from '@codemirror/search';
export { autocompletion, completionKeymap } from '@codemirror/autocomplete';
X
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=none --outfile=codemirror.mjs
```

then prepend the two comment lines at the top of the committed file (the MIT notice) and copy it
here. Exports are only what `zettelkasten/editor.js` imports; add one there, add it to the entry.

**The one edit, to `style-mod`.** On a document, `style-mod` injects CodeMirror's styles as a
`<style>` element, which `default-src 'self'` blocks, leaving an unstyled editor and no error. It
already uses a constructable stylesheet (`adoptedStyleSheets`) inside a shadow root, which the CSP
does not govern; the `sed` drops the `!root.head` test so it does the same on a document.
`test/check-zettelkasten.mjs` fails if the editor is unstyled or a CSP violation is reported.
