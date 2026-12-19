// Hamle animasyonunun planı: taş hangi karelerden geçerek gidecek, ne kadar sürecek.
// Saf mantık, DOM yok; tarayıcıda ve Node'da çalışır.
import * as E from './engine.js';

const sq = (x, y) => y * 8 + x;

// Kare kare yol. Düz çizgi (kale, fil, vezir, şah, piyon, özel kayan taşlar):
// ışın boyunca birer kare. Düz olmayan sıçrama (at ve benzerleri): önce uzun kol, sonra kısa kol.
export function stepPath(board, from, to, piece) {
  const def = E.PIECE_TYPES[E.typeOf(piece)] || {};
  const fx = from & 7, fy = from >> 3, tx = to & 7, ty = to >> 3;
  const dx = tx - fx, dy = ty - fy, ax = Math.abs(dx), ay = Math.abs(dy), sx = Math.sign(dx), sy = Math.sign(dy);
  const path = [from];
  if (dx === 0 || dy === 0 || ax === ay) {
    const n = Math.max(ax, ay);
    for (let k = 1; k <= n; k++) path.push(sq(fx + sx * k, fy + sy * k));
    // Düz giden ama sıçrayan özel taş (ör. iki kare atlayan): arada taş varsa ya da yalnız sıçrıyorsa havalanır
    const over = path.slice(1, -1).some((i) => board[i]);
    const leaper = !!def.leap && !def.slide && !def.pawn && !def.royal && n > 1;
    return { path, jump: over || leaper };
  }
  let x = fx, y = fy;
  const legX = () => { while (x !== tx) { x += sx; path.push(sq(x, y)); } };
  const legY = () => { while (y !== ty) { y += sy; path.push(sq(x, y)); } };
  if (ax >= ay) { legX(); legY(); } else { legY(); legX(); }
  return { path, jump: true };
}

// Adım süresi: kısa hamlede ~125 ms, uzun ışında biraz kısalır; yolculuk en fazla ~560 ms,
// üstüne ~140 ms oturma, toplam ~700 ms.
export const TRAVEL_CAP = 560;
export function stepMs(steps) {
  if (steps <= 1) return 130;
  return Math.round(Math.max(80, Math.min(125, TRAVEL_CAP / steps)));
}

// Hamlenin tüm hareket planı. before: hamleden önceki durum.
export function motionPlan(before, m) {
  const B = before.board, white = E.colorOf(m.piece) === 'w';
  const segments = [];
  const main = stepPath(B, m.from, m.to, m.piece);
  segments.push({ piece: m.piece, ...main });
  const hide = [m.to];
  if (m.flag === 'castleK' || m.flag === 'castleQ') {
    const rFrom = m.flag === 'castleK' ? m.from + 3 : m.from - 4;
    const rTo = m.flag === 'castleK' ? m.from + 1 : m.from - 1;
    // Kale, yerine geçen şahın üstünden aşar: hafifçe havalanır
    segments.push({ piece: B[rFrom], ...stepPath(B, rFrom, rTo, B[rFrom]), jump: true });
    hide.push(rTo);
  }
  let capture = null;
  if (m.flag === 'ep') { const at = m.to + (white ? -8 : 8); capture = { sq: at, piece: B[at] }; }
  else if (B[m.to]) capture = { sq: m.to, piece: B[m.to] };
  for (const [k, s] of segments.entries()) {
    s.steps = s.path.length - 1;
    // Rokta kale şahtan sonra yürür: toplam ~700 ms'yi aşmasın diye adımları biraz daha kısa
    s.stepMs = k > 0 ? Math.min(100, stepMs(s.steps)) : stepMs(s.steps);
    s.ms = s.steps * s.stepMs;
  }
  return { segments, capture, promo: m.promo || null, hide };
}
