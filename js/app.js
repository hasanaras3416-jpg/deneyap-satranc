import * as E from './engine.js';
import { motionPlan } from './motion.js';
import { createBoard2D } from './board2d.js';
import { PLAYER, AI, undoCount } from './turns.js';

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
// "Ekip adı ..." şablondaki yer tutucu metin: ekibin adı henüz bilinmiyor demek
const hasTeam = (p) => !!(p && p.team && p.team.trim() && !/^Ekip adı/i.test(p.team.trim()));
// Hikâyesi yazılmış mı (şablondaki yer tutucu değilse)
const hasStory = (p) => !!(p && p.story && !/^Bu taşın hikâyesi ekip tarafından/.test(p.story.trim()));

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
// Oyuncu hep siyah taşlarla oynar; beyazı (klasik takım) yapay zekâ yönetir ve ilk hamleyi o yapar.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let animating = false, animGen = 0, animQ = Promise.resolve(), gameId = 0;
let history, sans, played, selected = null, hints = [], busy = false, lastMove = null;
let cardSq = null, cardNote = null; // kartta gösterilen taşın karesi ve altındaki not
let learn = localStorage.getItem('ogren') !== '0';
let worker = null;
const makeWorker = () => { try { return new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); } catch (e) { console.warn('Worker yok, ana iş parçacığında çalışılacak'); return null; } };
worker = makeWorker();

const state = () => history[history.length - 1];
const START_COUNT = { w: {}, b: {} };
for (const p of E.parseFEN(E.START_FEN).board) if (p) { const c = START_COUNT[E.colorOf(p)], t = E.typeOf(p); c[t] = (c[t] || 0) + 1; }

$('learn').checked = learn;
$('learn').onchange = (e) => { learn = e.target.checked; localStorage.setItem('ogren', learn ? '1' : '0'); render(); };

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

/* ---- tahta: WebGL varsa 3B, yoksa 2B yedek ---- */
function hasWebGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
const game = document.querySelector('.game');
let board = null;
if (hasWebGL()) {
  try {
    const { createBoard3D } = await import('./board3d.js');
    board = await createBoard3D($('stage3d'), {
      data: DATA,
      onTap: (i) => tap(i),
      onLoading: (on) => $('stageLoading').classList.toggle('on', on),
    });
    game.classList.add('is-3d');
  } catch (e) { console.warn('3B tahta açılamadı, 2B tahta kullanılıyor', e); board = null; }
}
if (!board) {
  $('stage3d').remove();
  $('board').hidden = false;
  game.classList.add('is-2d');
  board = createBoard2D($('board'), { pieceHTML, pieceLabel, onTap: (i) => tap(i) });
}

// Tahtaya gidecek görünüm: taşlar, işaretler, kimin sırası
function boardView() {
  const s = state();
  return {
    board: s.board, selected, hints, last: lastMove, learn, player: PLAYER,
    check: E.inCheck(s) ? E.kingSq(s, s.turn) : -1,
    interactive: !busy && !animating && s.turn === PLAYER && !E.gameStatus(s).over,
  };
}

function newGame() {
  cancelAnim(); gameId++;
  if (worker) { worker.terminate(); worker = makeWorker(); }
  history = [E.parseFEN(E.START_FEN)]; sans = []; played = []; selected = null; hints = []; lastMove = null; busy = false;
  cardSq = null; cardNote = null;
  render();
  maybeAI();
}

function render() {
  board.update(boardView());
  renderPanel();
}

// Tahta dışındaki her şey: sıra, durum, puan dengesi, kart, hamle listesi
function renderPanel() {
  const s = state(), st = E.gameStatus(s);
  $('tagTop').classList.toggle('turn', !st.over && s.turn === AI);
  $('tagBottom').classList.toggle('turn', !st.over && s.turn === PLAYER);
  $('thinking').classList.toggle('on', busy);
  if (st.over) {
    const verdict = st.result === '½-½' ? 'Berabere' : (st.result === '0-1') ? 'Kazandın' : 'Yapay zekâ kazandı';
    $('status').textContent = `${verdict}. ${st.reason}.`;
  } else if (s.turn === PLAYER) {
    $('status').textContent = E.inCheck(s) ? 'Şah! Şahını kurtar' : (history.length <= 2 ? 'Beyaz açtı, sıra sende' : 'Senin hamlen');
  } else {
    $('status').textContent = history.length === 1 ? 'Beyaz açıyor' : 'Yapay zekâ düşünüyor';
  }
  $('undo').disabled = !canUndo();

  renderMaterial(s);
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

function renderMaterial(s) {
  const m = material(s);
  for (const [el, by] of [['matTop', AI], ['matBottom', PLAYER]]) {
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
    const who = by === PLAYER ? 'Senin' : 'Yapay zekânın';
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
  const role = E.typeOf(p), color = E.colorOf(p);
  // Beyaz taraf klasik takım: ekibin hikâyesi siyah taşlarda
  const info = color === PLAYER ? (pieceForRole(role) || {}) : {};
  const pts = pointsOf(role);
  const roleName = ROLE_NAME[role] || 'Özel taş';
  const name = info.name || roleName;
  const sub = color === AI ? 'Klasik takım, yapay zekânın taşı'
    : [name !== roleName ? roleName : '', hasTeam(info) ? info.team : ''].filter(Boolean).join(', ');
  const moves = info.moves || (pieceForRole(role) || {}).moves;
  let count = '';
  if (learn && cardSq === selected && color === PLAYER) {
    const n = new Set(hints.map((m) => m.to)).size;
    count = n ? `Şu an ${n} kareye gidebilir.` : 'Şu an gidebileceği bir kare yok.';
  }
  let note = '';
  if (cardNote === 'ai' && lastMove && lastMove.to === cardSq) note = `Yapay zekâ bu taşı ${toSquare(cardSq)} sürdü.`;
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
    ${learn && moves ? `<div class="pc-moves"><h3>Nasıl gider</h3><p>${esc(moves)}</p>${count ? `<p class="pc-count">${count}</p>` : ''}</div>` : ''}
    ${role === 'k' && learn ? '<p class="pc-tip">Şah alınamaz. Şah çekilen taraf onu kurtarmak zorunda; kurtaramazsa oyun biter.</p>' : ''}
    ${info.id ? `<a class="pc-link" href="#envanter/${encodeURIComponent(info.id)}">${hasStory(info) ? 'Hikâyesini oku' : 'Taşı 3B incele'}</a>` : ''}`;
}

function play(m, by) {
  cancelAnim(); // önceki hareket yarıda kaldıysa hemen bitir
  const s = state();
  sans.push(E.toSAN(s, m));
  played.push(m);
  history.push(E.makeMove(s, m));
  lastMove = m; selected = null; hints = [];
  if (by === 'ai') { cardSq = learn ? m.to : null; cardNote = learn ? 'ai' : null; }
  else { cardSq = m.to; cardNote = null; }
  if (reduceMotion.matches || document.hidden) { render(); return; }
  const plan = motionPlan(s, m), gen = ++animGen;
  animating = true;
  renderPanel();
  animQ = board.animate(plan, boardView()).catch(() => {}).finally(() => {
    if (gen !== animGen) return;
    animating = false;
    render();
  });
}

// Hareketi yarıda kes: tahta eldeki duruma hemen otursun
function cancelAnim() {
  if (!animating) return;
  animGen++;
  board.cancel();
  animating = false;
  board.update(boardView());
}

async function tap(i) {
  if (animating) return; // taş yürürken tahta dinlenir
  const s = state();
  // Sıra sende değilken de taşlara bakabilirsin
  if (busy || s.turn !== PLAYER || E.gameStatus(s).over) {
    if (s.board[i]) { cardSq = i; cardNote = null; renderCard(s); }
    return;
  }
  const options = hints.filter((m) => m.to === i);
  if (options.length) {
    const m = options.length > 1 ? await choosePromo(options) : options[0];
    if (!m || animating || state() !== s) return;
    play(m, 'you'); maybeAI(); return;
  }
  if (s.board[i] && E.colorOf(s.board[i]) === PLAYER) {
    selected = i === selected ? null : i;
    hints = selected === null ? [] : E.legalMoves(s).filter((m) => m.from === i);
    cardSq = i; cardNote = null;
  } else {
    selected = null; hints = [];
    cardSq = s.board[i] ? i : null; cardNote = null; // rakip taşı: sadece incele
  }
  render();
}

function choosePromo(options) {
  return new Promise((resolve) => {
    const card = $('promoCard'), wrap = $('promo');
    card.innerHTML = '<p class="promo-q">Piyonun hangi taşa dönüşsün?</p><div class="promo-row">' + options.map((m, k) => {
      const role = E.typeOf(m.promo), info = pieceForRole(role);
      const name = (info && info.name) || ROLE_NAME[role] || role;
      return `<button data-k="${k}"><span class="promo-sq">${glyphHTML(role, PLAYER)}</span><span class="promo-name">${esc(name)}</span></button>`;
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
  if (s.turn === PLAYER || E.gameStatus(s).over) return;
  busy = true; render();
  const level = +$('level').value;
  const startedAt = history.length, game = gameId;
  const current = () => game === gameId && history.length === startedAt;
  // Oyunun ilk hamlesinde tahta önce bir görünsün
  const wait = history.length === 1 ? 650 : 250;
  const done = async (res) => {
    await animQ; // oyuncunun taşı yerine otursun, sonra yapay zekânınki yürüsün
    if (!current()) return;
    busy = false;
    const m = res && E.legalMoves(state()).find((x) => x.from === res.from && x.to === res.to && (x.promo || null) === res.promo);
    if (m) play(m, 'ai'); else render();
  };
  if (worker) {
    worker.onmessage = (e) => { if (current()) setTimeout(() => done(e.data), wait); };
    worker.postMessage({ fen: E.toFEN(s), level, customRules: DATA.customRules || {} });
  } else {
    setTimeout(() => { const r = E.search(s, { depth: level + 1, timeMs: 1000 }); done(r && { from: r.move.from, to: r.move.to, promo: r.move.promo || null }); }, wait);
  }
}

function canUndo() { return !busy && !!history && undoCount(history.length, state().turn) > 0; }

$('newGame').onclick = newGame;
$('undo').onclick = () => {
  if (!canUndo()) return;
  cancelAnim(); // geri alma anında olur
  const n = undoCount(history.length, state().turn);
  for (let k = 0; k < n; k++) { history.pop(); sans.pop(); played.pop(); }
  // geri alınan durumun son hamlesi (yapay zekânın) işaretli kalsın
  lastMove = played[played.length - 1] || null; selected = null; hints = []; cardSq = null; cardNote = null;
  render();
  maybeAI();
};
if ($('resetView')) $('resetView').onclick = () => board.resetView();

// Telefonda hamle listesi kapalı başlasın, yer kaplamasın
if (matchMedia('(max-width: 900px)').matches) document.querySelector('.moves-box').open = false;

newGame();
