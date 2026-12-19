// Klasik Staunton taşları: kodla, tornadaki gibi profil döndürülerek kurulur (resim/model dosyası yok).
// Beyaz taraf her zaman bu taşlarla oynar; siyah tarafta ekip modeli olmayan taş (şimdilik At) da bunu kullanır.
// Ölçü: bir kare = 1 birim, taban y=0'da, boylar board-math.js'teki oranlara göre.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightOf } from './board-math.js';

const V = (x, y) => new THREE.Vector2(x, y);
const RAD = 56; // döndürme bölümü

// Yay: (cx,cy) merkezli, a0'dan a1'e (radyan, +x ekseninden)
function arc(cx, cy, r, a0, a1, n = 10) {
  const out = [];
  for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * (k / n); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}
// Kontrol noktalarından yumuşak eğri
function smooth(pts, n = 12) {
  return new THREE.SplineCurve(pts.map(([x, y]) => V(x, y))).getPoints(n).map((p) => [p.x, p.y]);
}
// Birleştirirken üst üste binen noktaları at
function profile(...parts) {
  const out = [];
  for (const part of parts) for (const [x, y] of part) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - x) < 1e-5 && Math.abs(last[1] - y) < 1e-5) continue;
    out.push([Math.max(0, x), y]);
  }
  return out;
}

// Ortak taban: alt kenar, boncuk, oyuk. r: taban yarıçapı, k: ölçek.
function base(r) {
  const k = r / 0.36;
  return profile(
    [[0, 0], [r, 0], [r, 0.035 * k]],
    smooth([[r, 0.035 * k], [r * 1.01, 0.065 * k], [r * 0.93, 0.1 * k], [r * 0.82, 0.118 * k]], 8),
    smooth([[r * 0.82, 0.118 * k], [r * 0.74, 0.13 * k], [r * 0.7, 0.15 * k], [r * 0.74, 0.17 * k], [r * 0.7, 0.19 * k]], 8),
  );
}
// Yaka: gövde ile baş arasındaki halka
function collar(y, r, rIn, k = 1) {
  return profile(
    [[rIn, y - 0.015 * k]],
    smooth([[rIn, y - 0.015 * k], [r * 0.9, y - 0.005 * k], [r, y + 0.02 * k], [r * 0.92, y + 0.045 * k], [rIn * 1.05, y + 0.06 * k]], 8),
  );
}

function lathe(pts) {
  const g = new THREE.LatheGeometry(pts.map(([x, y]) => V(x, y)), RAD);
  return g;
}

function sphere(r, x, y, z = 0, w = 24, h = 16) {
  const g = new THREE.SphereGeometry(r, w, h);
  g.translate(x, y, z);
  return g;
}

function finish(parts) {
  // Hepsini indekssiz yap, birleştir, keskin kenarları koruyarak normal üret
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const key of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(key)) n.deleteAttribute(key);
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    if (!n.attributes.normal) n.computeVertexNormals();
    n.clearGroups();
    return n;
  });
  const merged = mergeGeometries(flat, false);
  const out = toCreasedNormals(merged, Math.PI / 5);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

// Rokun dişleri: halka diliminden kesilmiş, kenarı hafif yuvarlatılmış prizmalar
function merlons(rOut, rIn, y, h, n = 6, gap = 0.34) {
  const parts = [];
  const step = (Math.PI * 2) / n, half = (step * (1 - gap)) / 2;
  for (let k = 0; k < n; k++) {
    const a = k * step;
    const sh = new THREE.Shape();
    sh.moveTo(Math.cos(a - half) * rIn, Math.sin(a - half) * rIn);
    sh.lineTo(Math.cos(a - half) * rOut, Math.sin(a - half) * rOut);
    sh.absarc(0, 0, rOut, a - half, a + half, false);
    sh.lineTo(Math.cos(a + half) * rIn, Math.sin(a + half) * rIn);
    sh.absarc(0, 0, rIn, a + half, a - half, true);
    const g = new THREE.ExtrudeGeometry(sh, { depth: h - 0.016, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2, curveSegments: 6 });
    g.rotateX(-Math.PI / 2); // şekil XZ düzlemine, yukarı doğru uzasın
    g.translate(0, y + 0.008, 0);
    parts.push(g);
  }
  return parts;
}

// Atın başı: yandan profil, kalınlık verilip kenarları yuvarlatılmış. Burun +X yönünde.
function knightHead(h) {
  const s = h / 0.96;
  const P = (x, y) => V(x * s, y * s);
  const sh = new THREE.Shape();
  sh.moveTo(-0.23 * s, 0);
  sh.lineTo(0.2 * s, 0);
  sh.splineThru([P(0.215, 0.09), P(0.18, 0.2), P(0.125, 0.3), P(0.15, 0.39), P(0.25, 0.45), P(0.33, 0.5)]);
  sh.splineThru([P(0.355, 0.56), P(0.335, 0.625), P(0.27, 0.66)]);
  sh.splineThru([P(0.2, 0.71), P(0.14, 0.79), P(0.1, 0.85)]);
  sh.lineTo(0.06 * s, 0.96 * s); // kulak ucu
  sh.lineTo(0.005 * s, 0.875 * s);
  sh.splineThru([P(-0.07, 0.85), P(-0.16, 0.78), P(-0.24, 0.63), P(-0.285, 0.43), P(-0.275, 0.22), P(-0.25, 0.08), P(-0.23, 0)]);
  const depth = 0.17;
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.035, bevelSegments: 4, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  // Göz: iki yanda küçük çukur yerine minik boncuk (abanozda ışığı yakalar)
  const eyes = [-1, 1].map((side) => sphere(0.022, 0.175 * s, 0.72 * s, side * (depth / 2 + 0.04), 12, 8));
  return [g, ...eyes];
}

const cache = new Map();

// role: k q r b n p. Dönen geometri paylaşılır; tabanı y=0'da, ekseni Y.
export function stauntonGeometry(role) {
  if (cache.has(role)) return cache.get(role);
  const H = heightOf(role);
  let parts;
  switch (role) {
    case 'p': {
      const r = 0.25, rh = 0.16;
      const cy = H - rh;
      const neckR = 0.07, a0 = -Math.acos(neckR / rh);
      parts = [lathe(profile(
        base(r),
        smooth([[r * 0.7, 0.19 * r / 0.36], [0.13, 0.27], [0.095, 0.4], [0.085, 0.44]], 10),
        collar(0.47, 0.145, 0.085, 0.8),
        [[neckR, cy + rh * Math.sin(a0) - 0.01]],
        arc(0, cy, rh, a0, Math.PI / 2, 18),
      ))];
      break;
    }
    case 'r': {
      const r = 0.31;
      const top = H, crown = H - 0.11;
      parts = [lathe(profile(
        base(r),
        smooth([[r * 0.7, 0.19 * r / 0.36], [0.215, 0.3], [0.19, 0.55], [0.18, 0.66]], 10),
        smooth([[0.18, 0.66], [0.21, 0.7], [0.245, 0.73], [0.24, 0.76]], 6),
        [[0.225, 0.775], [0.235, 0.79], [0.25, 0.8], [0.25, crown], [0.17, crown], [0.17, crown - 0.04], [0, crown - 0.04]],
      )), ...merlons(0.25, 0.17, crown, top - crown)];
      break;
    }
    case 'b': {
      const r = 0.3;
      const mitreTop = H - 0.085;
      parts = [lathe(profile(
        base(r),
        smooth([[r * 0.7, 0.19 * r / 0.36], [0.17, 0.32], [0.115, 0.58], [0.1, 0.66]], 10),
        collar(0.7, 0.18, 0.1),
        [[0.075, 0.775]],
        smooth([[0.075, 0.775], [0.13, 0.84], [0.155, 0.92], [0.14, 1.0], [0.09, mitreTop - 0.04], [0.035, mitreTop]], 16),
        [[0.035, mitreTop + 0.005], [0, mitreTop + 0.005]],
      )), sphere(0.042, 0, H - 0.042)];
      break;
    }
    case 'q': {
      const r = 0.34;
      const crownY = H - 0.2;
      const bead = 0.034;
      const pts = profile(
        base(r),
        smooth([[r * 0.7, 0.19 * r / 0.36], [0.2, 0.34], [0.125, 0.68], [0.11, 0.8]], 12),
        collar(0.85, 0.2, 0.11),
        [[0.095, 0.93]],
        smooth([[0.095, 0.93], [0.12, 1.0], [0.17, 1.1], [0.205, crownY - 0.01], [0.2, crownY + 0.02]], 12),
        [[0.15, crownY + 0.02]],
        smooth([[0.15, crownY + 0.02], [0.08, crownY + 0.05], [0.06, crownY + 0.08]], 6),
        [[0, crownY + 0.08]],
      );
      const beads = [];
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; beads.push(sphere(bead, Math.cos(a) * 0.185, crownY + 0.035, Math.sin(a) * 0.185, 14, 10)); }
      parts = [lathe(pts), ...beads, sphere(0.065, 0, H - 0.065)];
      break;
    }
    case 'k': {
      const r = 0.36;
      const capY = H - 0.25;
      parts = [lathe(profile(
        base(r),
        smooth([[r * 0.7, 0.19 * r / 0.36], [0.21, 0.36], [0.13, 0.72], [0.12, 0.86]], 12),
        collar(0.9, 0.215, 0.12),
        [[0.105, 0.99]],
        smooth([[0.105, 0.99], [0.13, 1.06], [0.18, 1.16], [0.215, capY - 0.02], [0.21, capY + 0.01]], 12),
        smooth([[0.21, capY + 0.01], [0.17, capY + 0.04], [0.08, capY + 0.075], [0.04, capY + 0.08]], 8),
        [[0, capY + 0.08]],
      ))];
      // Klasik takımlardaki gibi haç
      const v = new THREE.BoxGeometry(0.06, 0.2, 0.06); v.translate(0, H - 0.1, 0);
      const hbar = new THREE.BoxGeometry(0.17, 0.055, 0.06); hbar.translate(0, H - 0.075, 0);
      parts.push(v, hbar);
      break;
    }
    case 'n': {
      const r = 0.3;
      const plinth = 0.24;
      parts = [lathe(profile(
        base(r),
        smooth([[r * 0.7, 0.19 * r / 0.36], [0.22, 0.2], [0.24, plinth - 0.01]], 6),
        [[0.235, plinth], [0, plinth]],
      ))];
      const head = knightHead(H - plinth - 0.03); // kenar yuvarlatması boyu biraz uzatır
      for (const g of head) g.translate(0, plinth - 0.02, 0);
      parts.push(...head);
      break;
    }
    default:
      parts = [lathe(profile(base(0.3), [[0.2, 0.4], [0.2, 0.7], [0, 0.7]]))];
  }
  const g = finish(parts);
  cache.set(role, g);
  return g;
}
