import * as E from './engine.js';
import { motionPlan } from './motion.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const ROLE_NAME = { k: 'Şah', q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At', p: 'Piyon' };
const STD_POINTS = { q: 9, r: 5, b: 3, n: 3, p: 1 };
const VS = '︎'; // telefonlarda emoji yerine metin glifi
const $ = (id) => document.getElementById(id);
const esc = (t = '') => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let DATA = { board: {}, pieces: [], customRules: {} };
try { DATA = await (await fetch('data/pieces.json', { cache: 'no-cache' })).json(); } catch (e) { console.warn('pieces.json okunamadı', e); }
E.registerPieceTypes(DATA.customRules || {});
const pieceById = Object.fromEntries((DATA.pieces || []).map((p) => [p.id, p]));
const pieceForRole = (role) => pieceById[(DATA.board || {})[role]];
// "Ekip adı" şablondaki yer tutucu metin: henüz ekip yok demek
const hasTeam = (p) => !!(p && p.team && p.team.trim() && p.team.trim() !== 'Ekip adı');

// Taşın puanı: pieces.json > klasik değer > motorun değeri. Şahın puanı yok (null).
function pointsOf(role) {
  const p = pieceForRole(role);
  if (p && typeof p.points === 'number') return p.points;
  if (role === 'k') return null;
  if (role in STD_POINTS) return STD_POINTS[role];
  const t = E.PIECE_TYPES[role];
  return t && !t.royal ? Math.round(t.value / 100) : 0;
}

/* ---------------- menü ve sekmeler ---------------- */
const drawer = $('drawer'), scrim = $('scrim'), menuBtn = $('menuBtn');
const setMenu = (open) => {
  drawer.classList.toggle('open', open); scrim.classList.toggle('show', open);
  menuBtn.setAttribute('aria-expanded', open); drawer.setAttribute('aria-hidden', !open);
  menuBtn.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
};
menuBtn.onclick = () => setMenu(!drawer.classList.contains('open'));
scrim.onclick = () => setMenu(false);
addEventListener('keydown', (e) => e.key === 'Escape' && setMenu(false));

// #oyun, #envanter veya #envanter/<taş-id>
let inventory = null;
function route() {
  const [head, arg] = location.hash.slice(1).split('/');
  const view = head === 'envanter' ? 'envanter' : 'oyun';
  const changed = $(`view-${view}`).hidden;
  $('view-oyun').hidden = view !== 'oyun';
  $('view-envanter').hidden = view !== 'envanter';
  $('viewName').textContent = view === 'oyun' ? 'Oyun' : 'Taş envanteri';
  document.querySelectorAll('.nav-item').forEach((a) => {
    const on = a.dataset.view === view;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  setMenu(false);
  if (changed) scrollTo(0, 0);
  if (view === 'envanter') {
    const id = arg ? decodeURIComponent(arg) : null;
    if (!inventory) {
      inventory = import('./inventory.js').then((m) => m.initInventory(DATA, id)).catch((e) => {
        console.error(e);
        $('invText').innerHTML = '<p>3B görüntüleyici yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.</p>';
        return null;
      });
    } else if (id) inventory.then((api) => api && api.show(id));
  }
}
addEventListener('hashchange', route);
route();

/* ---------------- oyun ---------------- */
const boardEl = $('board');
// Hareket katmanı: tahtanın üstünde süzülen taş kopyaları. render() yalnız .sq hücrelerini yeniler, bu katman kalır.
const layer = document.createElement('div');
layer.className = 'anim-layer';
layer.setAttribute('aria-hidden', 'true');
boardEl.append(layer);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let hold = new Set(), animating = false, animGen = 0, running = [], animQ = Promise.resolve(), gameId = 0;
let history, sans, selected = null, hints = [], flipped = false, player = 'w', busy = false, lastMove = null;
let cardSq = null, cardNote = null; // kartta gösterilen taşın karesi ve altındaki not
let learn = localStorage.getItem('ogren') !== '0';
let worker = null;
try { worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); } catch (e) { console.warn('Worker yok, ana iş parçacığında çalışılacak'); }

const state = () => history[history.length - 1];
const START_COUNT = { w: {}, b: {} };
for (const p of E.parseFEN(E.START_FEN).board) if (p) { const c = START_COUNT[E.colorOf(p)], t = E.typeOf(p); c[t] = (c[t] || 0) + 1; }

$('learn').checked = learn;
$('learn').onchange = (e) => { learn = e.target.checked; localStorage.setItem('ogren', learn ? '1' : '0'); render(); };

function newGame() {
  cancelAnim(); gameId++;
  if (worker) { worker.terminate(); worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); }
  history = [E.parseFEN(E.START_FEN)]; sans = []; selected = null; hints = []; lastMove = null; busy = false;
  cardSq = null; cardNote = null;
  player = $('side').value; flipped = player === 'b';
  render();
  maybeAI();
}

// Küçük glif (kart, puan dengesi, terfi seçici). Taşın ikonu varsa onu kullanır.
function glyphHTML(role, color, cls = 'pc') {
  const info = pieceForRole(role);
  if (info && info.icon) return `<span class="${cls} ${color}"><img src="${esc(info.icon)}" alt=""></span>`;
  return `<span class="${cls} ${color}">${(GLYPH[role] || role.toUpperCase()) + VS}</span>`;
}

function pieceHTML(p, extra = '') {
  const role = E.typeOf(p), c = E.colorOf(p), info = pieceForRole(role), cls = `pc ${c}${extra ? ' ' + extra : ''}`;
  if (info && info.icon) return `<div class="${cls}"><img src="${esc(info.icon)}" alt="${esc(info.name)}"></div>`;
  return `<div class="${cls}">${(GLYPH[role] || role.toUpperCase()) + VS}</div>`;
}

const pieceLabel = (p) => {
  const role = E.typeOf(p), info = pieceForRole(role);
  return `${E.colorOf(p) === 'w' ? 'beyaz' : 'siyah'} ${(info && info.name) || ROLE_NAME[role] || role}`;
};

function render() {
  const s = state(), st = E.gameStatus(s);
  const checkSq = E.inCheck(s) ? E.kingSq(s, s.turn) : -1;
  let html = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const x = flipped ? 7 - f : f, y = flipped ? r : 7 - r, i = y * 8 + x;
    const cls = ['sq', (x + y) % 2 ? 'l' : 'd'];
    if (lastMove && (i === lastMove.from || i === lastMove.to)) cls.push('last');
    if (i === selected) cls.push('sel');
    if (i === checkSq) cls.push('check');
    const h = hints.find((m) => m.to === i);
    const label = E.sqName(i) + (s.board[i] ? ', ' + pieceLabel(s.board[i]) : '');
    html += `<div class="${cls.join(' ')}" data-sq="${i}" role="gridcell" aria-label="${esc(label)}">` +
      (s.board[i] ? pieceHTML(s.board[i], hold.has(i) ? 'hold' : '') : '') +
      (h ? `<span class="hint${s.board[i] || h.flag === 'ep' ? ' cap' : ''}"></span>` : '') +
      (r === 7 ? `<span class="coord f">${'abcdefgh'[x]}</span>` : '') +
      (f === 0 ? `<span class="coord r">${y + 1}</span>` : '') + '</div>';
  }
  boardEl.querySelectorAll(':scope > .sq').forEach((n) => n.remove());
  layer.insertAdjacentHTML('beforebegin', html);
  boardEl.classList.toggle('quiet', !learn);

  const ai = player === 'w' ? 'b' : 'w';
  $('tagTop').classList.toggle('turn', !st.over && s.turn === ai);
  $('tagBottom').classList.toggle('turn', !st.over && s.turn === player);
  $('thinking').classList.toggle('on', busy);
  if (st.over) {
    const verdict = st.result === '½-½' ? 'Berabere' : (st.result === '1-0') === (player === 'w') ? 'Kazandın' : 'Yapay zekâ kazandı';
    $('status').textContent = `${verdict}. ${st.reason}.`;
  } else {
    $('status').textContent = s.turn === player ? (E.inCheck(s) ? 'Şah! Şahını kurtar' : 'Senin hamlen') : 'Yapay zekâ düşünüyor';
  }

  renderMaterial(s, ai);
  renderCard(s);

  let mv = '';
  for (let i = 0; i < sans.length; i += 2) mv += `<li><span class="n">${i / 2 + 1}.</span><span>${sans[i]}</span><span>${sans[i + 1] || ''}</span></li>`;
  $('moves').innerHTML = mv;
  $('moves').scrollTop = 1e6;
}

/* ---- puan dengesi: kim kimin hangi taşlarını aldı, kim kaç puan önde ---- */
function material(s) {
  const now = { w: {}, b: {} };
  for (const p of s.board) if (p) { const c = now[E.colorOf(p)], t = E.typeOf(p); c[t] = (c[t] || 0) + 1; }
  const out = {};
  for (const c of ['w', 'b']) {
    const lost = {};
    let promoted = 0;
    for (const t of new Set([...Object.keys(START_COUNT[c]), ...Object.keys(now[c])])) {
      const d = (START_COUNT[c][t] || 0) - (now[c][t] || 0);
      if (d > 0) lost[t] = d; else if (d < 0 && t !== 'p') promoted -= d; // terfiyle gelen taş = eksilen piyon
    }
    if (lost.p) lost.p = Math.max(0, lost.p - promoted);
    let score = 0;
    for (const [t, n] of Object.entries(now[c])) score += (pointsOf(t) || 0) * n;
    out[c] = { lost, score };
  }
  return out;
}

function renderMaterial(s, ai) {
  const m = material(s);
  for (const [el, by] of [['matTop', ai], ['matBottom', player]]) {
    const opp = by === 'w' ? 'b' : 'w', lost = m[opp].lost;
    const roles = Object.keys(lost).filter((t) => lost[t] > 0).sort((a, b) => (pointsOf(b) || 0) - (pointsOf(a) || 0));
    let html = '', total = 0;
    for (const t of roles) {
      total += (pointsOf(t) || 0) * lost[t];
      html += `<span class="cap-group">${glyphHTML(t, opp, 'cap-pc').repeat(lost[t])}</span>`;
    }
    const lead = m[by].score - m[opp].score;
    if (lead > 0) html += `<span class="lead">+${lead}</span>`;
    $(el).innerHTML = html;
    const who = by === player ? 'Senin' : 'Yapay zekânın';
    if (total) $(el).setAttribute('aria-label', `${who} aldığı taşlar ${total} puan` + (lead > 0 ? `, ${lead} puan önde` : ''));
    else $(el).removeAttribute('aria-label');
    $(el).setAttribute('role', total ? 'img' : 'presentation');
  }
}

/* ---- taş kartı: seçilen ya da incelenen taş ---- */
const DATIVE = { 1: "'e", 2: "'ye", 3: "'e", 4: "'e", 5: "'e", 6: "'ya", 7: "'ye", 8: "'e" };
const toSquare = (i) => E.sqName(i) + DATIVE[(i >> 3) + 1];

function renderCard(s) {
  const card = $('pieceCard');
  const p = cardSq !== null ? s.board[cardSq] : null;
  if (!p) {
    card.className = 'piece-card empty';
    card.innerHTML = '<p>Bir taşa dokun. Adını, puanını ve nasıl gittiğini burada gör.</p>';
    return;
  }
  const role = E.typeOf(p), color = E.colorOf(p), info = pieceForRole(role) || {};
  const pts = pointsOf(role);
  const roleName = ROLE_NAME[role] || 'Özel taş';
  const name = info.name || roleName;
  const sub = [name !== roleName ? roleName : '', hasTeam(info) ? info.team : ''].filter(Boolean).join(', ');
  let count = '';
  if (learn && cardSq === selected && color === player) {
    const n = new Set(hints.map((m) => m.to)).size;
    count = n ? `Şu an ${n} kareye gidebilir.` : 'Şu an gidebileceği bir kare yok.';
  }
  let note = '';
  if (cardNote === 'ai' && lastMove && lastMove.to === cardSq) note = `Yapay zekâ bu taşı ${toSquare(cardSq)} sürdü.`;
  else if (color !== player) note = 'Yapay zekânın taşı.';
  card.className = 'piece-card';
  card.innerHTML = `
    <div class="pc-head">
      <div class="pc-figure ${color}">${glyphHTML(role, color, 'card-pc')}</div>
      <div class="pc-title">
        <h2>${esc(name)}</h2>
        ${sub ? `<p>${esc(sub)}</p>` : ''}
      </div>
      <div class="pc-points${pts === null ? ' king' : ''}">
        <b>${pts === null ? '∞' : pts}</b><span>${pts === null ? 'paha biçilmez' : 'puan'}</span>
      </div>
    </div>
    ${note ? `<p class="pc-note">${esc(note)}</p>` : ''}
    ${info.short ? `<p class="pc-story">${esc(info.short)}</p>` : ''}
    ${learn && info.moves ? `<div class="pc-moves"><h3>Nasıl gider</h3><p>${esc(info.moves)}</p>${count ? `<p class="pc-count">${count}</p>` : ''}</div>` : ''}
    ${role === 'k' && learn ? '<p class="pc-tip">Şah alınamaz. Şah çekilen taraf onu kurtarmak zorunda; kurtaramazsa oyun biter.</p>' : ''}
    ${info.id ? `<a class="pc-link" href="#envanter/${encodeURIComponent(info.id)}">${hasTeam(info) ? 'Hikâyesini oku' : 'Taşı 3B incele'}</a>` : ''}`;
}

function play(m, by) {
  cancelAnim(); // önceki hareket yarıda kaldıysa hemen bitir
  const s = state();
  sans.push(E.toSAN(s, m));
  history.push(E.makeMove(s, m));
  lastMove = m; selected = null; hints = [];
  if (by === 'ai') { cardSq = learn ? m.to : null; cardNote = learn ? 'ai' : null; }
  else { cardSq = m.to; cardNote = null; }
  const animated = !reduceMotion.matches && !document.hidden && typeof layer.animate === 'function';
  if (!animated) { render(); return; }
  // Önce yeni durumu çiz, varış karelerindeki taşları gizle; kopyalar kare kare yürüsün.
  const plan = motionPlan(s, m), gen = ++animGen;
  hold = new Set(plan.hide);
  animating = true;
  render();
  animQ = runMotion(plan, gen).catch(() => {}).finally(() => { if (gen === animGen) endAnim(); });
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

function runMotion(plan, gen) {
  const px = boardEl.clientWidth / 8 || 60; // gölge boyu kareye göre
  const alive = () => { if (gen !== animGen) throw new Error('iptal'); };
  // Yenilecek taş yerinde dursun; hareket eden taşlar kendi başlangıç karelerinde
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
      // Oturma: hafifçe iner, minicik bir sekme, yerine yerleşir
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
function cancelAnim() {
  if (!animating) return;
  animGen++;
  for (const a of running) { try { a.cancel(); } catch (e) { /* zaten bitti */ } }
  endAnim();
}

boardEl.addEventListener('click', async (e) => {
  const cell = e.target.closest('.sq');
  if (!cell) return;
  if (animating) return; // taş yürürken tahta dinlenir
  const s = state(), i = +cell.dataset.sq;
  // Sıra sende değilken de taşlara bakabilirsin
  if (busy || s.turn !== player || E.gameStatus(s).over) {
    if (s.board[i]) { cardSq = i; cardNote = null; renderCard(s); }
    return;
  }
  const options = hints.filter((m) => m.to === i);
  if (options.length) {
    const m = options.length > 1 ? await choosePromo(options) : options[0];
    if (!m || animating || state() !== s) return;
    play(m, 'you'); maybeAI(); return;
  }
  if (s.board[i] && E.colorOf(s.board[i]) === player) {
    selected = i === selected ? null : i;
    hints = selected === null ? [] : E.legalMoves(s).filter((m) => m.from === i);
    cardSq = i; cardNote = null;
  } else {
    selected = null; hints = [];
    cardSq = s.board[i] ? i : null; cardNote = null; // rakip taşı: sadece incele
  }
  render();
});

function choosePromo(options) {
  return new Promise((resolve) => {
    const card = $('promoCard'), wrap = $('promo');
    card.innerHTML = '<p class="promo-q">Piyonun hangi taşa dönüşsün?</p><div class="promo-row">' + options.map((m, k) => {
      const role = E.typeOf(m.promo), info = pieceForRole(role);
      const name = (info && info.name) || ROLE_NAME[role] || role;
      return `<button data-k="${k}"><span class="promo-sq">${glyphHTML(role, player)}</span><span class="promo-name">${esc(name)}</span></button>`;
    }).join('') + '</div>';
    wrap.hidden = false;
    const first = card.querySelector('button'); if (first) first.focus();
    const close = (val) => { wrap.hidden = true; removeEventListener('keydown', onKey); resolve(val); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    addEventListener('keydown', onKey);
    wrap.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b && e.target.closest('.promo-card')) return; // kartın boş yerine tıklamak kapatmasın
      close(b ? options[+b.dataset.k] : null);
    };
  });
}

function maybeAI() {
  const s = state();
  if (s.turn === player || E.gameStatus(s).over) return;
  busy = true; render();
  const level = +$('level').value;
  const startedAt = history.length, game = gameId;
  const current = () => game === gameId && history.length === startedAt;
  const done = async (res) => {
    await animQ; // oyuncunun taşı yerine otursun, sonra yapay zekânınki yürüsün
    if (!current()) return;
    busy = false;
    const m = res && E.legalMoves(state()).find((x) => x.from === res.from && x.to === res.to && (x.promo || null) === res.promo);
    if (m) play(m, 'ai'); else render();
  };
  if (worker) {
    worker.onmessage = (e) => { if (current()) setTimeout(() => done(e.data), 250); };
    worker.postMessage({ fen: E.toFEN(s), level, customRules: DATA.customRules || {} });
  } else {
    setTimeout(() => { const r = E.search(s, { depth: level + 1, timeMs: 1000 }); done(r && { from: r.move.from, to: r.move.to, promo: r.move.promo || null }); }, 50);
  }
}

$('newGame').onclick = newGame;
$('side').onchange = newGame;
$('flip').onclick = () => { cancelAnim(); flipped = !flipped; render(); };
$('undo').onclick = () => {
  if (busy || history.length < 2) return;
  cancelAnim(); // geri alma anında olur
  const n = state().turn === player ? 2 : 1;
  for (let k = 0; k < n && history.length > 1; k++) { history.pop(); sans.pop(); }
  lastMove = null; selected = null; hints = []; cardSq = null; cardNote = null;
  render();
  maybeAI();
};

// Telefonda hamle listesi kapalı başlasın, yer kaplamasın
if (matchMedia('(max-width: 900px)').matches) document.querySelector('.moves-box').open = false;

newGame();
