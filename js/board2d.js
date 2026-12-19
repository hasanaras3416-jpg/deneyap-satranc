// Yedek 2B tahta: tarayıcı WebGL açamazsa kullanılır. Kuş bakışı, siyah taraf altta.
// 3B tahtayla aynı arayüz: update(view), animate(plan, after), cancel().
import * as E from './engine.js';

export function createBoard2D(boardEl, { pieceHTML, pieceLabel, onTap = () => {} }) {
  const flipped = true; // oyuncu hep siyah: siyah altta
  const esc = (t = '') => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Hareket katmanı: tahtanın üstünde süzülen taş kopyaları. update() yalnız .sq hücrelerini yeniler, bu katman kalır.
  const layer = document.createElement('div');
  layer.className = 'anim-layer';
  layer.setAttribute('aria-hidden', 'true');
  boardEl.append(layer);
  let hold = new Set(), animGen = 0, running = [], animating = false;

  boardEl.addEventListener('click', (e) => {
    const cell = e.target.closest('.sq');
    if (cell) onTap(+cell.dataset.sq);
  });

  function update(v) {
    const B = v.board;
    let html = '';
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = flipped ? 7 - f : f, y = flipped ? r : 7 - r, i = y * 8 + x;
      const cls = ['sq', (x + y) % 2 ? 'l' : 'd'];
      if (v.last && (i === v.last.from || i === v.last.to)) cls.push('last');
      if (i === v.selected) cls.push('sel');
      if (i === v.check) cls.push('check');
      const h = (v.hints || []).find((m) => m.to === i);
      const label = E.sqName(i) + (B[i] ? ', ' + pieceLabel(B[i]) : '');
      html += `<div class="${cls.join(' ')}" data-sq="${i}" role="gridcell" aria-label="${esc(label)}">` +
        (B[i] ? pieceHTML(B[i], hold.has(i) ? 'hold' : '') : '') +
        (h ? `<span class="hint${B[i] || h.flag === 'ep' ? ' cap' : ''}"></span>` : '') +
        (r === 7 ? `<span class="coord f">${'abcdefgh'[x]}</span>` : '') +
        (f === 0 ? `<span class="coord r">${y + 1}</span>` : '') + '</div>';
    }
    boardEl.querySelectorAll(':scope > .sq').forEach((n) => n.remove());
    layer.insertAdjacentHTML('beforebegin', html);
    boardEl.classList.toggle('quiet', !v.learn);
  }

  /* ---- hareket: taş kare kare ilerler ---- */
  const STEP_EASE = 'cubic-bezier(.5,0,.25,1)'; // her karede kısa bir duruş: adım adım
  const cellOf = (i) => { const x = i & 7, y = i >> 3; return { c: flipped ? 7 - x : x, r: flipped ? y : 7 - y }; };
  const shadow = (lift, px) => lift <= 1 ? 'drop-shadow(0 0 0 rgba(0,0,0,0))'
    : `drop-shadow(0 ${(px * (lift - 1) * 0.9).toFixed(1)}px ${(px * (lift - 1) * 0.8).toFixed(1)}px rgba(0,0,0,.5))`;

  function ghost(piece, at, cls = '') {
    const el = document.createElement('div'), { c, r } = cellOf(at);
    el.className = 'ghost' + (cls ? ' ' + cls : '');
    el.style.left = c * 12.5 + '%'; el.style.top = r * 12.5 + '%';
    el.innerHTML = pieceHTML(piece);
    layer.append(el);
    return el;
  }
  function track(el, frames, opts) {
    const a = el.animate(frames, { fill: 'forwards', ...opts });
    running.push(a);
    return a.finished;
  }

  // Önce yeni durumu çiz, varış karelerindeki taşları gizle; kopyalar kare kare yürüsün.
  async function animate(plan, after) {
    if (typeof layer.animate !== 'function') { update(after); return; }
    const gen = ++animGen;
    hold = new Set(plan.hide);
    animating = true;
    update(after);
    try { await run(plan, gen); } finally { if (gen === animGen) endAnim(); }
  }

  function run(plan, gen) {
    const px = boardEl.clientWidth / 8 || 60; // gölge boyu kareye göre
    const alive = () => { if (gen !== animGen) throw new Error('iptal'); };
    const cap = plan.capture && ghost(plan.capture.piece, plan.capture.sq, 'taken');
    const segs = plan.segments.map((sg) => ({ ...sg, el: ghost(sg.piece, sg.path[0], sg.jump ? 'leap' : '') }));
    const settles = [];
    return (async () => {
      for (const sg of segs) {
        const lift = sg.jump ? 1.14 : 1.05, o = cellOf(sg.path[0]);
        const at = (i, k) => { const p = cellOf(i); return `translate(${(p.c - o.c) * 100}%, ${(p.r - o.r) * 100}%) scale(${k})`; };
        const end = sg.path[sg.path.length - 1];
        const frames = sg.path.map((i, k) => ({
          transform: at(i, k === 0 ? 1 : lift), filter: shadow(k === 0 ? 1 : lift, px),
          offset: k / sg.steps, easing: STEP_EASE,
        }));
        await track(sg.el, frames, { duration: sg.ms });
        alive();
        settles.push(track(sg.el, [
          { transform: at(end, lift), filter: shadow(lift, px) },
          { transform: at(end, 0.975), filter: shadow(1, px), offset: 0.65 },
          { transform: at(end, 1), filter: shadow(1, px) },
        ], { duration: sg.jump ? 170 : 140, easing: 'cubic-bezier(.3,.7,.4,1)' }));
        if (cap && sg === segs[0]) settles.push(track(cap, [
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(7%) scale(.84)' },
        ], { duration: 200, easing: 'cubic-bezier(.5,0,.75,0)' }));
      }
      await Promise.all(settles);
      alive();
      if (plan.promo) {
        const el = segs[0].el, end = segs[0].path[segs[0].path.length - 1], o = cellOf(segs[0].path[0]), p = cellOf(end);
        const at = (k) => `translate(${(p.c - o.c) * 100}%, ${(p.r - o.r) * 100}%) scale(${k})`;
        el.innerHTML = pieceHTML(plan.promo);
        await track(el, [
          { transform: at(0.7), opacity: 0.4, filter: 'drop-shadow(0 0 0 rgba(210,58,66,0))' },
          { transform: at(1.16), opacity: 1, filter: `drop-shadow(0 0 ${(px * 0.18).toFixed(1)}px rgba(210,58,66,.85))`, offset: 0.45 },
          { transform: at(1), opacity: 1, filter: 'drop-shadow(0 0 0 rgba(210,58,66,0))' },
        ], { duration: 300, easing: 'cubic-bezier(.3,.7,.4,1)' });
        alive();
      }
    })();
  }

  // Hareketi bitir: gizli taşları göster, kopyaları kaldır (aynı karede, titreme olmadan)
  function endAnim() {
    running = [];
    hold = new Set();
    boardEl.querySelectorAll('.pc.hold').forEach((n) => n.classList.remove('hold'));
    layer.replaceChildren();
    animating = false;
  }
  function cancel() {
    animGen++;
    for (const a of running) { try { a.cancel(); } catch (e) { /* zaten bitti */ } }
    endAnim();
  }

  return { update, animate, cancel, resetView() {}, is3D: false };
}
