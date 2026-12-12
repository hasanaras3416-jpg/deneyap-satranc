// Deneyap Satranç – kural motoru ve yapay zekâ (bağımlılıksız, tarayıcıda ve Node'da çalışır)
// Kare indeksi: i = y*8 + x  (x: a..h = 0..7, y: 1..8 = 0..7). Beyaz +y yönüne ilerler.
// Taş tipleri veri ile tanımlanır: leap (tek adım sıçrama) ve slide (kayma) vektörleri.
// Özel taşlar eklemek için PIECE_TYPES'a yeni bir harf ekleyin (bkz. README).

export const PIECE_TYPES = {
  p: { value: 100, pawn: true },
  n: { value: 320, leap: [[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]] },
  b: { value: 330, slide: [[1,1],[1,-1],[-1,1],[-1,-1]] },
  r: { value: 500, slide: [[1,0],[-1,0],[0,1],[0,-1]] },
  q: { value: 900, slide: [[1,1],[1,-1],[-1,1],[-1,-1],[1,0],[-1,0],[0,1],[0,-1]] },
  k: { value: 0, leap: [[1,1],[1,-1],[-1,1],[-1,-1],[1,0],[-1,0],[0,1],[0,-1]], royal: true },
};

// pieces.json içindeki "customRules" ile taş tiplerini genişletir/değiştirir.
export function registerPieceTypes(defs = {}) {
  for (const [k, d] of Object.entries(defs)) PIECE_TYPES[k] = { value: 300, ...d };
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
export const sqName = (i) => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const nameSq = (s) => (s.charCodeAt(0) - 97) + (s.charCodeAt(1) - 49) * 8;
export const colorOf = (p) => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);
export const typeOf = (p) => p.toLowerCase();

export function parseFEN(fen) {
  const [pos, turn, castle, ep, half, full] = fen.trim().split(/\s+/);
  const board = new Array(64).fill(null);
  pos.split('/').forEach((row, r) => {
    let x = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) x += +ch;
      else { board[(7 - r) * 8 + x] = ch; x++; }
    }
  });
  return { board, turn: turn || 'w', castle: castle && castle !== '-' ? castle : '',
    ep: ep && ep !== '-' ? nameSq(ep) : -1, half: +half || 0, full: +full || 1 };
}

export function toFEN(s) {
  let out = '';
  for (let y = 7; y >= 0; y--) {
    let e = 0;
    for (let x = 0; x < 8; x++) {
      const p = s.board[y * 8 + x];
      if (!p) e++; else { if (e) out += e; e = 0; out += p; }
    }
    if (e) out += e;
    if (y) out += '/';
  }
  return `${out} ${s.turn} ${s.castle || '-'} ${s.ep >= 0 ? sqName(s.ep) : '-'} ${s.half} ${s.full}`;
}

// sq karesi, by rengindeki bir taş tarafından tehdit ediliyor mu?
export function isAttacked(s, sq, by) {
  const B = s.board, x0 = sq & 7, y0 = sq >> 3, dir = by === 'w' ? 1 : -1;
  // piyon
  for (const dx of [-1, 1]) {
    const x = x0 - dx, y = y0 - dir;
    if (on(x, y)) { const p = B[y * 8 + x]; if (p && colorOf(p) === by && PIECE_TYPES[typeOf(p)].pawn) return true; }
  }
  for (const [t, def] of Object.entries(PIECE_TYPES)) {
    if (def.leap) for (const [dx, dy] of def.leap) {
      const x = x0 - dx, y = y0 - dy * dir;
      if (!on(x, y)) continue;
      const p = B[y * 8 + x];
      if (p && colorOf(p) === by && typeOf(p) === t) return true;
    }
    if (def.slide) for (const [dx, dy] of def.slide) {
      let x = x0 - dx, y = y0 - dy * dir;
      while (on(x, y)) {
        const p = B[y * 8 + x];
        if (p) { if (colorOf(p) === by && typeOf(p) === t) return true; break; }
        x -= dx; y -= dy * dir;
      }
    }
  }
  return false;
}

export function kingSq(s, c) {
  for (let i = 0; i < 64; i++) { const p = s.board[i]; if (p && colorOf(p) === c && PIECE_TYPES[typeOf(p)].royal) return i; }
  return -1;
}
export const inCheck = (s, c = s.turn) => { const k = kingSq(s, c); return k >= 0 && isAttacked(s, k, c === 'w' ? 'b' : 'w'); };

// Hamle: { from, to, piece, captured, promo, flag }  flag: 'ep' | 'castleK' | 'castleQ' | 'double'
export function pseudoMoves(s) {
  const B = s.board, c = s.turn, them = c === 'w' ? 'b' : 'w', dir = c === 'w' ? 1 : -1, out = [];
  for (let i = 0; i < 64; i++) {
    const p = B[i];
    if (!p || colorOf(p) !== c) continue;
    const t = typeOf(p), def = PIECE_TYPES[t], x0 = i & 7, y0 = i >> 3;
    if (def.pawn) {
      const lastRank = c === 'w' ? 7 : 0, startRank = c === 'w' ? 1 : 6;
      const push = (to, captured, flag) => {
        if ((to >> 3) === lastRank) for (const pr of ['q', 'r', 'b', 'n']) out.push({ from: i, to, piece: p, captured, promo: c === 'w' ? pr.toUpperCase() : pr });
        else out.push({ from: i, to, piece: p, captured, flag });
      };
      const y1 = y0 + dir;
      if (on(x0, y1) && !B[y1 * 8 + x0]) {
        push(y1 * 8 + x0, null);
        const y2 = y0 + 2 * dir;
        if (y0 === startRank && !B[y2 * 8 + x0]) out.push({ from: i, to: y2 * 8 + x0, piece: p, captured: null, flag: 'double' });
      }
      for (const dx of [-1, 1]) {
        const x = x0 + dx;
        if (!on(x, y1)) continue;
        const to = y1 * 8 + x, q = B[to];
        if (q && colorOf(q) === them) push(to, q);
        else if (to === s.ep) out.push({ from: i, to, piece: p, captured: c === 'w' ? 'p' : 'P', flag: 'ep' });
      }
      continue;
    }
    if (def.leap) for (const [dx, dy] of def.leap) {
      const x = x0 + dx, y = y0 + dy * dir;
      if (!on(x, y)) continue;
      const q = B[y * 8 + x];
      if (!q || colorOf(q) === them) out.push({ from: i, to: y * 8 + x, piece: p, captured: q });
    }
    if (def.slide) for (const [dx, dy] of def.slide) {
      let x = x0 + dx, y = y0 + dy * dir;
      while (on(x, y)) {
        const q = B[y * 8 + x];
        if (q) { if (colorOf(q) === them) out.push({ from: i, to: y * 8 + x, piece: p, captured: q }); break; }
        out.push({ from: i, to: y * 8 + x, piece: p, captured: null });
        x += dx; y += dy * dir;
      }
    }
    if (def.royal) { // rok
      const home = c === 'w' ? 4 : 60, K = c === 'w' ? 'K' : 'k', Q = c === 'w' ? 'Q' : 'q';
      if (i === home && !isAttacked(s, i, them)) {
        if (s.castle.includes(K) && !B[i + 1] && !B[i + 2] && B[i + 3] && typeOf(B[i + 3]) === 'r' && colorOf(B[i + 3]) === c &&
            !isAttacked(s, i + 1, them) && !isAttacked(s, i + 2, them)) out.push({ from: i, to: i + 2, piece: p, captured: null, flag: 'castleK' });
        if (s.castle.includes(Q) && !B[i - 1] && !B[i - 2] && !B[i - 3] && B[i - 4] && typeOf(B[i - 4]) === 'r' && colorOf(B[i - 4]) === c &&
            !isAttacked(s, i - 1, them) && !isAttacked(s, i - 2, them)) out.push({ from: i, to: i - 2, piece: p, captured: null, flag: 'castleQ' });
      }
    }
  }
  return out;
}

const CASTLE_MASK = { 0: 'Q', 4: 'KQ', 7: 'K', 56: 'q', 60: 'kq', 63: 'k' };
export function makeMove(s, m) {
  const B = s.board.slice(), c = s.turn;
  B[m.from] = null;
  B[m.to] = m.promo || m.piece;
  if (m.flag === 'ep') B[m.to + (c === 'w' ? -8 : 8)] = null;
  if (m.flag === 'castleK') { B[m.from + 1] = B[m.from + 3]; B[m.from + 3] = null; }
  if (m.flag === 'castleQ') { B[m.from - 1] = B[m.from - 4]; B[m.from - 4] = null; }
  let castle = s.castle;
  for (const sq of [m.from, m.to]) if (CASTLE_MASK[sq]) for (const ch of CASTLE_MASK[sq]) castle = castle.replace(ch, '');
  const isPawn = PIECE_TYPES[typeOf(m.piece)].pawn;
  return {
    board: B, turn: c === 'w' ? 'b' : 'w', castle,
    ep: m.flag === 'double' ? (m.from + m.to) >> 1 : -1,
    half: isPawn || m.captured ? 0 : s.half + 1,
    full: s.full + (c === 'b' ? 1 : 0),
  };
}

export function legalMoves(s) {
  const c = s.turn;
  return pseudoMoves(s).filter((m) => !inCheck(makeMove(s, m), c));
}

export function gameStatus(s) {
  const moves = legalMoves(s);
  if (!moves.length) return inCheck(s) ? { over: true, result: s.turn === 'w' ? '0-1' : '1-0', reason: 'Şah mat' } : { over: true, result: '½-½', reason: 'Pat' };
  if (s.half >= 100) return { over: true, result: '½-½', reason: '50 hamle kuralı' };
  const pcs = s.board.filter(Boolean).map(typeOf);
  if (pcs.length === 2) return { over: true, result: '½-½', reason: 'Yetersiz materyal' };
  return { over: false, moves };
}

export function perft(s, d) {
  if (d === 0) return 1;
  let n = 0;
  for (const m of legalMoves(s)) n += perft(makeMove(s, m), d - 1);
  return n;
}

// Kısa cebirsel gösterim (SAN)
export function toSAN(s, m, legal = legalMoves(s)) {
  if (m.flag === 'castleK') return 'O-O' + suffix(s, m);
  if (m.flag === 'castleQ') return 'O-O-O' + suffix(s, m);
  const t = typeOf(m.piece), cap = m.captured ? 'x' : '';
  let str;
  if (PIECE_TYPES[t].pawn) str = (cap ? 'abcdefgh'[m.from & 7] : '') + cap + sqName(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '');
  else {
    const others = legal.filter((o) => o !== m && o.to === m.to && o.piece === m.piece && o.from !== m.from);
    let dis = '';
    if (others.length) {
      const sameFile = others.some((o) => (o.from & 7) === (m.from & 7));
      const sameRank = others.some((o) => (o.from >> 3) === (m.from >> 3));
      dis = !sameFile ? 'abcdefgh'[m.from & 7] : !sameRank ? String((m.from >> 3) + 1) : sqName(m.from);
    }
    str = t.toUpperCase() + dis + cap + sqName(m.to);
  }
  return str + suffix(s, m);
}
function suffix(s, m) {
  const n = makeMove(s, m);
  if (!inCheck(n)) return '';
  return legalMoves(n).length ? '+' : '#';
}

// ---------------- Yapay zekâ: negamax + alfa-beta + quiescence ----------------
// Basit konum tabloları (beyaz açısından, y=0 = 1. sıra)
const PST = {
  p: [0,0,0,0,0,0,0,0, 5,10,10,-20,-20,10,10,5, 5,-5,-10,0,0,-10,-5,5, 0,0,0,20,20,0,0,0, 5,5,10,25,25,10,5,5, 10,10,20,30,30,20,10,10, 50,50,50,50,50,50,50,50, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,5,5,0,-20,-40, -30,5,10,15,15,10,5,-30, -30,0,15,20,20,15,0,-30, -30,5,15,20,20,15,5,-30, -30,0,10,15,15,10,0,-30, -40,-20,0,0,0,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,5,0,0,0,0,5,-10, -10,10,10,10,10,10,10,-10, -10,0,10,10,10,10,0,-10, -10,5,5,10,10,5,5,-10, -10,0,5,10,10,5,0,-10, -10,0,0,0,0,0,0,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,5,5,0,0,0, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 5,10,10,10,10,10,10,5, 0,0,0,0,0,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,5,0,0,0,0,-10, -10,5,5,5,5,5,0,-10, 0,0,5,5,5,5,0,-5, -5,0,5,5,5,5,0,-5, -10,0,5,5,5,5,0,-10, -10,0,0,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [20,30,10,0,0,10,30,20, 20,20,0,0,0,0,20,20, -10,-20,-20,-20,-20,-20,-20,-10, -20,-30,-30,-40,-40,-30,-30,-20, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30],
};

export function evaluate(s) {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const p = s.board[i];
    if (!p) continue;
    const t = typeOf(p), w = colorOf(p) === 'w';
    const idx = w ? i : (7 - (i >> 3)) * 8 + (i & 7);
    const v = PIECE_TYPES[t].value + (PST[t] ? PST[t][idx] : 0);
    score += w ? v : -v;
  }
  return s.turn === 'w' ? score : -score;
}

const MATE = 100000;
const val = (p) => (p ? PIECE_TYPES[typeOf(p)].value || 1000 : 0);
const order = (moves) => moves.sort((a, b) => (val(b.captured) * 10 - val(b.piece) + (b.promo ? 800 : 0)) - (val(a.captured) * 10 - val(a.piece) + (a.promo ? 800 : 0)));

export function search(s, { depth = 3, timeMs = 1500, randomness = 0 } = {}) {
  const deadline = Date.now() + timeMs;
  let nodes = 0, stopped = false;

  function qsearch(st, alpha, beta, ply) {
    nodes++;
    const stand = evaluate(st);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (ply > 6) return alpha;
    const c = st.turn;
    for (const m of order(pseudoMoves(st).filter((m) => m.captured || m.promo))) {
      const n = makeMove(st, m);
      if (inCheck(n, c)) continue;
      const sc = -qsearch(n, -beta, -alpha, ply + 1);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }

  function negamax(st, d, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) stopped = true;
    if (stopped) return 0;
    const moves = order(legalMoves(st));
    if (!moves.length) return inCheck(st) ? -MATE + ply : 0;
    if (st.half >= 100) return 0;
    if (d <= 0) return qsearch(st, alpha, beta, 0);
    for (const m of moves) {
      const sc = -negamax(makeMove(st, m), d - 1, -beta, -alpha, ply + 1);
      if (stopped) return 0;
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }

  let root = order(legalMoves(s));
  if (!root.length) return null;
  let best = root[0], bestScore = -Infinity;
  for (let d = 1; d <= depth; d++) {
    let curBest = null, curScore = -Infinity, alpha = -Infinity;
    const scored = [];
    for (const m of root) {
      const sc = -negamax(makeMove(s, m), d - 1, -Infinity, -alpha + (randomness ? randomness : 0), 1);
      if (stopped) break;
      scored.push([m, sc]);
      if (sc > curScore) { curScore = sc; curBest = m; }
      if (sc > alpha) alpha = sc;
    }
    if (stopped && !curBest) break;
    if (curBest) {
      best = curBest; bestScore = curScore;
      // bir sonraki derinlikte en iyi hamleyi önce dene
      root = [curBest, ...root.filter((m) => m !== curBest)];
      if (randomness && !stopped && Math.abs(curScore) < MATE - 100) {
        // pencere dışında kalan (fail-low) hamleler tam olarak alpha-randomness döner; onları ele
        const near = scored.filter(([, sc]) => sc > curScore - randomness);
        const pick = near[Math.floor(Math.random() * near.length)];
        if (pick) { best = pick[0]; bestScore = pick[1]; }
      }
    }
    if (stopped || Math.abs(bestScore) > MATE - 100) break;
  }
  return { move: best, score: bestScore, nodes };
}
