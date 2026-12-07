// Single source of truth: the tile screen, sw.js and github.js all import this.
// `files` are the app's own files beyond its folder index and icon, for the worker to precache.
export const APPS = [
  { slug: 'calendar', label: 'calendar', files: ['index.html', 'app.js', 'data.js', 'ui.js',
      'views.js', 'kanban.js', 'popup.js', 'settings.js', 'style.css'] },
  { slug: 'notes', label: 'notes', files: ['index.html', 'app.js', 'data.js', 'style.css'] },
  { slug: 'zettelkasten', label: 'zettelkasten', files: ['index.html', 'app.js', 'data.js', 'editor.js',
      'image.js', 'style.css'] },
  { slug: 'memo', label: 'memo', files: ['index.html', 'app.js', 'style.css'] }
];
