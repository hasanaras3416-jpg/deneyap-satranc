// 3B tahtanın saf hesapları: kare <-> dünya koordinatı, taş boyları, adım eğrileri.
// three.js ve DOM yok; tarayıcıda ve Node'da çalışır (testler bunu kullanır).
//
// Dünya: bir kare 1 birim. Tahtanın oyun yüzeyi y=0'da, ortası (0,0,0).
// Dosyalar (a..h) +X yönünde, sıralar (1..8) -Z yönünde artar:
// a1 köşesi (-X, +Z), h8 köşesi (+X, -Z). Beyaz +Z tarafında, siyah -Z tarafında oturur.

export const SQ = 1;

export function sqToWorld(i) {
  return { x: (i & 7) - 3.5, z: 3.5 - (i >> 3) };
}

// Tahta dışıysa -1
export function worldToSq(x, z) {
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  return r * 8 + f;
}

// Gerçek bir takımdaki gibi boy oranları (şah = 1)
export const HEIGHT_RATIO = { k: 1, q: 0.92, b: 0.8, n: 0.72, r: 0.68, p: 0.58 };
// Şahın boyu, kare boyunun katı olarak (turnuva takımlarında ~1.6)
export const KING_H = 1.55;
// Taş tabanı kareyi taşmasın: en geniş yeri karenin en fazla bu kadarı
export const MAX_FOOT = 0.8;

export const heightOf = (role) => (HEIGHT_RATIO[role] || 0.7) * KING_H;

// Ekip modelinin ölçüsü (model biriminde, ör. mm) -> tahtaya oturan ölçek
export function fitScale(size, role) {
  const h = Math.max(size.y, 1e-6);
  let s = heightOf(role) / h;
  const foot = Math.max(size.x, size.z) * s;
  if (foot > MAX_FOOT) s *= MAX_FOOT / foot;
  return s;
}

// Bir kareden ötekine adım: yumuşak başla, yumuşak dur (her karede kısa bir duruş hissi)
export const easeStep = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Adım sırasında yükseklik. Yürüyen taş her karede hafifçe kalkar; sıçrayan taş (at) yay çizer.
export const STEP_LIFT = 0.07;
export const JUMP_LIFT = 0.55;
export function hopY(t, jump, lift) {
  const h = lift ?? (jump ? JUMP_LIFT : STEP_LIFT);
  return h * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
}

// Seçili taş tahtadan biraz kalkar
export const PICK_LIFT = 0.09;

// Kamera siyahın arkasından bakar. polar: dikeyden açı, radyan.
export const HOME_POLAR = 0.8;
export const MIN_POLAR = 0.05;
export const MAX_POLAR = 1.27; // ~73°: tahtanın altına geçilemez
export function homeDirection(polar = HOME_POLAR) {
  // Siyah -Z tarafında: kamera -Z'de, +Z'ye bakar
  return { x: 0, y: Math.cos(polar), z: -Math.sin(polar) };
}
