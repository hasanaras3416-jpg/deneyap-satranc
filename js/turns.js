// Sıra kuralları (saf mantık, DOM yok): oyuncu hep siyah, yapay zekâ beyazla ilk hamleyi yapar.
export const PLAYER = 'b';
export const AI = 'w';

// Geri al: sıra sendeyse senin son hamleni ve yapay zekânın cevabını (2), oyun senin hamlenle
// bittiyse yalnız seninkini (1) geri alır. Yapay zekânın açılış hamlesi geri alınmaz: 0 döner.
// len: geçmişteki durum sayısı (başlangıç dahil), turn: sıradaki renk.
export function undoCount(len, turn, player = PLAYER) {
  const n = turn === player ? 2 : 1;
  return len - n >= 2 ? n : 0;
}
