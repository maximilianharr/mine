// The image popup: a pasted or chosen image, shrunk and re-encoded as JPEG before it is ever
// committed, and named by the hash of the bytes that came out. It resolves to { path, blob }, or
// null when closed with its `x`. Nothing is queued here: the zettel's save does that.
import { el, iconBtn } from '../shared/ui.js';

const WIDTHS = [1200, 800, 600, 0];        // 0 is the original
const QUALITIES = [100, 70, 50];

const hex = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

function encode(bitmap, w, h, q) {
  const c = el('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';          // JPEG has no transparency; a transparent pixel goes white, not black
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  return new Promise(res => c.toBlob(res, 'image/jpeg', q / 100));
}

const kb = n => n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export async function imagePopup(file, folder) {
  const bitmap = await createImageBitmap(file);
  const W = bitmap.width, H = bitmap.height;
  // Never larger than the original.
  const fit = w => Math.min(w || W, W);
  const S = { pick: 800, w: fit(800), q: 70 };   // pick: the width chip, or null once typed
  const hOf = w => Math.max(1, Math.round(w * H / W));

  const modal = el('div', 'modal imgpop');
  modal.id = 'imgpop';
  const card = el('div', 'card');
  const bar = el('div', 'iconbar');
  const disk = iconBtn('disk', 'Insert image', 'save');
  const x = iconBtn('x', 'Close');
  bar.append(el('strong', '', 'Image'), el('span', 'spacer'), disk, x);

  const preview = el('img', 'imgprev');
  preview.alt = '';
  preview.src = URL.createObjectURL(file);

  const segs = (values, label, cur, pick) => {
    const r = el('div', 'seg');
    r.setAttribute('role', 'group');
    r.setAttribute('aria-label', label);
    for (const v of values) {
      const b = el('button', v === cur ? 'on' : '', label === 'Width' ? (v ? String(v) : 'original') : String(v));
      b.type = 'button';
      b.dataset.v = String(v);
      b.setAttribute('aria-pressed', String(v === cur));
      b.addEventListener('click', () => pick(v));
      r.append(b);
    }
    return r;
  };
  const num = label => {
    const i = el('input', 'imgnum');
    i.type = 'number';
    i.min = '1';
    i.setAttribute('aria-label', label);
    return i;
  };
  const wIn = num('Width in pixels'), hIn = num('Height in pixels');
  const size = el('p', 'imgsize');
  const rows = el('div', 'imgrows');

  let pending = 0, out = null;
  async function draw() {
    wIn.value = String(S.w);
    hIn.value = String(hOf(S.w));
    const wRow = el('div', 'imgrow');
    const dims = el('div', 'imgdims');
    dims.append(wIn, el('span', '', '×'), hIn, el('span', '', 'px'));
    wRow.append(el('span', 'slab', 'Width'), segs(WIDTHS, 'Width', S.pick,
      v => { S.pick = v; S.w = fit(v); draw(); }), dims);
    const qRow = el('div', 'imgrow');
    qRow.append(el('span', 'slab', 'Quality'), segs(QUALITIES, 'Quality', S.q, v => { S.q = v; draw(); }));
    rows.replaceChildren(wRow, qRow);
    // Only the last of several quick taps is the one shown.
    const n = ++pending;
    disk.disabled = true;
    size.textContent = '…';
    const blob = await encode(bitmap, S.w, hOf(S.w), S.q);
    if (n !== pending) return;
    out = blob;
    disk.disabled = false;
    size.textContent = `${S.w} × ${hOf(S.w)} px · ${kb(blob.size)}`;
  }
  // The ratio is locked: typing one side sets the other.
  const typed = w => { if (w > 0) { S.pick = null; S.w = fit(w); draw(); } };
  wIn.addEventListener('change', () => typed(Math.round(+wIn.value)));
  hIn.addEventListener('change', () => typed(Math.round(+hIn.value * W / H)));

  card.append(bar, preview, rows, size);
  modal.append(card);
  document.body.append(modal);
  draw();

  return new Promise(res => {
    const done = async keep => {
      removeEventListener('keydown', esc, true);
      URL.revokeObjectURL(preview.src);
      modal.remove();
      bitmap.close?.();
      res(keep ? { path: `${folder}/${(await hex(out)).slice(0, 16)}.jpg`, blob: out } : null);
    };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    addEventListener('keydown', esc, true);
    disk.addEventListener('click', () => { if (out) done(true); });
    x.addEventListener('click', () => done(false));
    modal.addEventListener('click', e => { if (e.target === modal) done(false); });
  });
}
