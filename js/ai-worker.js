// Yapay zekâ ayrı bir iş parçacığında düşünür, böylece sayfa donmaz.
import { parseFEN, search, registerPieceTypes } from './engine.js';

const LEVELS = {
  1: { depth: 1, timeMs: 400, randomness: 120 },
  2: { depth: 3, timeMs: 1200, randomness: 15 },
  3: { depth: 6, timeMs: 2500, randomness: 0 },
};

self.onmessage = (e) => {
  const { fen, level, customRules } = e.data;
  if (customRules) registerPieceTypes(customRules);
  const res = search(parseFEN(fen), LEVELS[level] || LEVELS[2]);
  self.postMessage(res ? { from: res.move.from, to: res.move.to, promo: res.move.promo || null, score: res.score, nodes: res.nodes } : null);
};
