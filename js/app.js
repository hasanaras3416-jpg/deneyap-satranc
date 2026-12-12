import * as E from './engine.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const VS = '︎'; // telefonlarda emoji yerine metin glifi
const $ = (id) => document.getElementById(id);

let DATA = { board: {}, pieces: [], customRules: {} };
try { DATA = await (await fetch('data/pieces.json', { cache: 'no-cache' })).json(); } catch (e) { console.warn('pieces.json okunamadı', e); }
E.registerPieceTypes(DATA.customRules || {});
const pieceById = Object.fromEntries((DATA.pieces || []).map((p) => [p.id, p]));
const pieceForRole = (role) => pieceById[(DATA.board || {})[role]];

/* ---------------- menü ve sekmeler ---------------- */
const drawer = $('drawer'), scrim = $('scrim'), menuBtn = $('menuBtn');
const setMenu = (open) => {
  drawer.classList.toggle('open', open); scrim.classList.toggle('show', open);
  menuBtn.setAttribute('aria-expanded', open); drawer.setAttribute('aria-hidden', !open);
};
menuBtn.onclick = () => setMenu(!drawer.classList.contains('open'));
scrim.onclick = () => setMenu(false);
addEventListener('keydown', (e) => e.key === 'Escape' && setMenu(false));

let inventoryLoaded = false;
function route() {
  const view = location.hash === '#envanter' ? 'envanter' : 'oyun';
  $('view-oyun').hidden = view !== 'oyun';
  $('view-envanter').hidden = view !== 'envanter';
  $('viewName').textContent = view === 'oyun' ? 'Oyun' : 'Taş Envanteri';
  document.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  setMenu(false);
  if (view === 'envanter' && !inventoryLoaded) {
    inventoryLoaded = true;
    import('./inventory.js').then((m) => m.initInventory(DATA)).catch((e) => {
      console.error(e);
      $('invText').innerHTML = '<p>3B görüntüleyici yüklenemedi. İnternet bağlantını kontrol et.</p>';
    });
  }
}
addEventListener('hashchange', route);
route();

/* ---------------- oyun ---------------- */
const boardEl = $('board');
let history, sans, selected = null, hints = [], flipped = false, player = 'w', busy = false, lastMove = null;
let worker = null;
try { worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); } catch (e) { console.warn('Worker yok, ana iş parçacığında çalışılacak'); }

const state = () => history[history.length - 1];

function newGame() {
  if (worker) { worker.terminate(); worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); }
  history = [E.parseFEN(E.START_FEN)]; sans = []; selected = null; hints = []; lastMove = null; busy = false;
  player = $('side').value; flipped = player === 'b';
  render();
  maybeAI();
}

function pieceHTML(p) {
  const role = E.typeOf(p), c = E.colorOf(p), info = pieceForRole(role);
  if (info && info.icon) return `<div class="pc ${c}"><img src="${info.icon}" alt="${info.name}"></div>`;
  return `<div class="pc ${c}">${(GLYPH[role] || role.toUpperCase()) + VS}</div>`;
}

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
    html += `<div class="${cls.join(' ')}" data-sq="${i}" role="gridcell" aria-label="${E.sqName(i)}">` +
      (s.board[i] ? pieceHTML(s.board[i]) : '') +
      (h ? `<span class="hint${s.board[i] || h.flag === 'ep' ? ' cap' : ''}"></span>` : '') +
      (r === 7 ? `<span class="coord f">${'abcdefgh'[x]}</span>` : '') +
      (f === 0 ? `<span class="coord r">${y + 1}</span>` : '') + '</div>';
  }
  boardEl.innerHTML = html;

  const ai = player === 'w' ? 'b' : 'w';
  $('tagTop').classList.toggle('turn', !st.over && s.turn === ai);
  $('tagBottom').classList.toggle('turn', !st.over && s.turn === player);
  $('thinking').classList.toggle('on', busy);
  $('status').textContent = st.over
    ? `${st.reason} · ${st.result === '½-½' ? 'Berabere' : (st.result === '1-0') === (player === 'w') ? 'Kazandın' : 'Yapay zekâ kazandı'}`
    : s.turn === player ? (E.inCheck(s) ? 'Şah! Senin hamlen' : 'Senin hamlen') : 'Yapay zekâ düşünüyor';

  let mv = '';
  for (let i = 0; i < sans.length; i += 2) mv += `<li><span class="n">${i / 2 + 1}.</span><span>${sans[i]}</span><span>${sans[i + 1] || ''}</span></li>`;
  $('moves').innerHTML = mv;
  $('moves').scrollTop = 1e6;
}

function play(m) {
  const s = state();
  sans.push(E.toSAN(s, m));
  history.push(E.makeMove(s, m));
  lastMove = m; selected = null; hints = [];
  render();
}

boardEl.addEventListener('click', async (e) => {
  const cell = e.target.closest('.sq');
  if (!cell || busy) return;
  const s = state();
  if (s.turn !== player || E.gameStatus(s).over) return;
  const i = +cell.dataset.sq;
  const options = hints.filter((m) => m.to === i);
  if (options.length) {
    const m = options.length > 1 ? await choosePromo(options) : options[0];
    if (!m) return;
    play(m); maybeAI(); return;
  }
  if (s.board[i] && E.colorOf(s.board[i]) === player) {
    selected = i === selected ? null : i;
    hints = selected === null ? [] : E.legalMoves(s).filter((m) => m.from === i);
  } else { selected = null; hints = []; }
  render();
});

function choosePromo(options) {
  return new Promise((resolve) => {
    const card = $('promoCard'), wrap = $('promo');
    card.innerHTML = options.map((m, k) => `<button data-k="${k}" aria-label="${m.promo}"><span class="pc ${player}">${GLYPH[E.typeOf(m.promo)] + VS}</span></button>`).join('');
    wrap.hidden = false;
    wrap.onclick = (e) => {
      const b = e.target.closest('button');
      wrap.hidden = true;
      resolve(b ? options[+b.dataset.k] : null);
    };
  });
}

function maybeAI() {
  const s = state();
  if (s.turn === player || E.gameStatus(s).over) return;
  busy = true; render();
  const level = +$('level').value;
  const done = (res) => {
    busy = false;
    const m = res && E.legalMoves(state()).find((x) => x.from === res.from && x.to === res.to && (x.promo || null) === res.promo);
    if (m) play(m); else render();
  };
  const startedAt = history.length;
  if (worker) {
    worker.onmessage = (e) => { if (history.length === startedAt) setTimeout(() => done(e.data), 250); };
    worker.postMessage({ fen: E.toFEN(s), level, customRules: DATA.customRules || {} });
  } else {
    setTimeout(() => { const r = E.search(s, { depth: level + 1, timeMs: 1000 }); done(r && { from: r.move.from, to: r.move.to, promo: r.move.promo || null }); }, 50);
  }
}

$('newGame').onclick = newGame;
$('side').onchange = newGame;
$('flip').onclick = () => { flipped = !flipped; render(); };
$('undo').onclick = () => {
  if (busy || history.length < 2) return;
  const n = state().turn === player ? 2 : 1;
  for (let k = 0; k < n && history.length > 1; k++) { history.pop(); sans.pop(); }
  lastMove = null; selected = null; hints = [];
  render();
  maybeAI();
};

newGame();
