// Ortak 3B malzeme işleri: fildişi/abanoz yüzey, ekip modellerini yükleme, silindirik UV,
// ekiplerin el boyasını taklit eden kodla çizilmiş dokular (Kale'nin damlaları, Şah ve Vezir'in kan izleri).
// Hem oyundaki 3B tahta hem envanter bunu kullanır; aynı model bir kez indirilir.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/* ---- malzemeler: cilalı fildişi ve parlak abanoz ---- */
export const MATS = {
  w: new THREE.MeshPhysicalMaterial({
    color: 0xf1e9d8, roughness: 0.32, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.08,
    sheen: 0.25, sheenColor: new THREE.Color(0xfff6e8), sheenRoughness: 0.6,
    specularIntensity: 0.5,
  }),
  b: new THREE.MeshPhysicalMaterial({
    color: 0x0e0d0d, roughness: 0.28, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.04,
    sheen: 0.2, sheenColor: new THREE.Color(0x5a4d40), sheenRoughness: 0.4,
    specularIntensity: 0.9,
  }),
};

/* ---- model yükleme ---- */
const sceneCache = new Map();

// .glb, .stl veya .glb.b64.txt (base64 metin) -> Object3D. Malzeme yoksa sonradan verilir.
export function loadModelScene(url) {
  if (!sceneCache.has(url)) sceneCache.set(url, (async () => {
    const path = url.split('?')[0].toLowerCase();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    let buf = await res.arrayBuffer();
    if (path.endsWith('.b64.txt')) buf = Uint8Array.from(atob(new TextDecoder().decode(buf).trim()), (c) => c.charCodeAt(0)).buffer;
    const ext = path.replace(/\.b64\.txt$/, '').split('.').pop();
    if (ext === 'stl') {
      const m = new THREE.Mesh(new STLLoader().parse(buf));
      m.rotation.x = -Math.PI / 2; // CAD'de Z yukarı, three.js'te Y yukarı
      const grp = new THREE.Group(); grp.add(m); return grp;
    }
    const g = await new Promise((ok, fail) => new GLTFLoader().parse(buf, '', ok, fail));
    return g.scene;
  })());
  return sceneCache.get(url);
}

const geoCache = new Map();

// Tek parça taş geometrisi: model biriminde (mm), tabanı y=0, ekseni ortada; normal ve silindirik UV hazır.
export function loadModelGeometry(url) {
  if (!geoCache.has(url)) geoCache.set(url, loadModelScene(url).then((root) => {
    root.updateMatrixWorld(true);
    const parts = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
      parts.push(g.index ? g.toNonIndexed() : g);
    });
    if (!parts.length) throw new Error(`${url}: model boş`);
    let g = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
    g.computeBoundingBox();
    const b = g.boundingBox, c = b.getCenter(new THREE.Vector3());
    g.translate(-c.x, -b.min.y, -c.z);
    // STEP'ten gelen ağlarda normal yok; keskin CAD kenarlarını koruyarak yumuşak normal üret
    g = toCreasedNormals(g, Math.PI / 6);
    cylindricalUV(g);
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }));
  return geoCache.get(url);
}

/*
 * STEP'ten gelen modellerde UV yok. Boyayı taşın etrafına deri gibi sarmak için dikey eksen
 * çevresinde silindirik izdüşümle UV üretir: u = açı, v = yükseklik (0 taban, 1 tepe).
 * Geometri indekssiz olmalı (dikiş düzeltmesi üçgen başına).
 */
export function cylindricalUV(g) {
  g.computeBoundingBox();
  const y0 = g.boundingBox.min.y, h = Math.max(g.boundingBox.max.y - y0, 1e-6);
  const pos = g.attributes.position, n = pos.count, uv = new Float32Array(n * 2), TAU = Math.PI * 2;
  for (let i = 0; i < n; i++) {
    uv[i * 2] = Math.atan2(pos.getZ(i), pos.getX(i)) / TAU + 0.5;
    uv[i * 2 + 1] = (pos.getY(i) - y0) / h;
  }
  for (let t = 0; t + 2 < n; t += 3) {
    // eksene çok yakın köşede açı belirsiz: üçgenin merkezinin açısını kullan
    const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3, cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    for (let k = t; k < t + 3; k++) if (pos.getX(k) ** 2 + pos.getZ(k) ** 2 < 1e-8) uv[k * 2] = Math.atan2(cz, cx) / TAU + 0.5;
    // dikişi (u 1->0) kesen üçgenleri sarmala
    const a = uv[t * 2], b = uv[t * 2 + 2], c = uv[t * 2 + 4];
    if (Math.max(a, b, c) - Math.min(a, b, c) > 0.5) for (let k = t; k < t + 3; k++) if (uv[k * 2] < 0.5) uv[k * 2] += 1;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/* ---- boya dokuları ---- */
const SIZE = 1024;
const IVORY = '#ece4d3';

function rng(seedText) {
  let seed = 7; for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Tek damla: üstte geniş, aşağı inerken incelir, ucunda küçük bir boncuk.
function drip(g, x, top, w, len, rnd) {
  const neck = w * (0.35 + rnd() * 0.2), sway = (rnd() - 0.5) * w * 0.6;
  g.beginPath();
  g.moveTo(x - w / 2, top);
  g.quadraticCurveTo(x - w / 2, top + len * 0.4, x - neck / 2 + sway, top + len * 0.85);
  g.quadraticCurveTo(x + sway - neck * 0.9, top + len + neck * 0.8, x + sway, top + len + neck * 0.7);
  g.quadraticCurveTo(x + sway + neck * 0.9, top + len + neck * 0.8, x + neck / 2 + sway, top + len * 0.85);
  g.quadraticCurveTo(x + w / 2, top + len * 0.4, x + w / 2, top);
  g.closePath(); g.fill();
}

function lathe(g, rnd) {
  // tornanın bıraktığı ince yatay halkalar
  for (let k = 0; k < 260; k++) {
    g.fillStyle = `rgba(255,240,225,${0.012 + rnd() * 0.02})`;
    g.fillRect(0, rnd() * SIZE, SIZE, 1 + rnd() * 2);
  }
}

/*
 * Kale Süvarileri'nin boyası: siyah gövdede mazgallardan aşağı akan bayrak kırmızısı.
 * Kırmızının miktarı taşın puanıyla artar (ekibin fikri). Kat yükseklikleri models/kale.glb'ye göre:
 * üst mazgal 0.833, alt mazgal 0.667, bayrak direği 0.842 üstü.
 */
function paintDrips(g, rnd, points) {
  const y = (v) => (1 - v) * SIZE;
  g.fillStyle = '#cdb48e'; g.fillRect(0, 0, SIZE, y(0.842)); // bayrak direği: açık ahşap
  const RED = ['#8e0f17', '#a5141d', '#7a0c13'];
  const levels = [{ v: 0.833, floor: 0.68 }, { v: 0.667, floor: 0.10 }];
  for (const L of levels) {
    g.fillStyle = RED[0]; g.fillRect(0, y(L.v) - 6, SIZE, 22);
    for (let x = 0; x < SIZE; x += 6 + rnd() * 10) drip(g, x, y(L.v) + 14, 8 + rnd() * 14, 2 + rnd() * 12, rnd);
  }
  const pts = Math.max(1, Math.min(9, points || 3));
  const count = Math.round(pts * 3.2);
  for (let k = 0; k < count; k++) {
    const L = levels[rnd() < 0.38 ? 0 : 1];
    const room = (L.v - L.floor) * SIZE;
    const len = Math.min(room, SIZE * (0.05 + rnd() * 0.045 * pts));
    const x = rnd() * SIZE, w = 12 + rnd() * 22;
    g.fillStyle = RED[Math.floor(rnd() * RED.length)];
    for (const dx of [-SIZE, 0, SIZE]) drip(g, x + dx, y(L.v) - 4, w, len, rnd);
  }
}

/*
 * Şah ve Vezir'in kan izleri: siyah gövdeye kırmızı kalemle elde çekilmiş, üst kenardan aşağı inen
 * düzensiz çizgiler. Kalem izi gibi yarı saydam, üst üste binen ince vuruşlar; bazılarının ucunda damla,
 * üst kenarda ve tabanda kırmızı halka. top: gövdenin bittiği yükseklik (0..1).
 */
function paintStreaks(g, rnd, top) {
  const y = (v) => (1 - v) * SIZE;
  const yTop = y(top), yBase = y(0.02);
  const body = yBase - yTop;
  const reds = [[150, 20, 28], [128, 14, 22], [170, 30, 36], [110, 12, 18]];
  const stroke = (x0, ya, yb, w, alpha, col) => {
    // bir çizgi: ince kalem vuruşlarından oluşur, aşağı inerken hafifçe kıvrılır
    const wobble = (rnd() - 0.5) * 18, freq = 1 + rnd() * 2, phase = rnd() * 6;
    const lines = Math.max(3, Math.round(w / 2.2));
    for (let l = 0; l < lines; l++) {
      const off = (l / (lines - 1) - 0.5) * w + (rnd() - 0.5) * 2;
      g.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${alpha * (0.45 + rnd() * 0.55)})`;
      g.lineWidth = 1.2 + rnd() * 2.2;
      g.beginPath();
      // yukarıda dolu başlar, aşağıda kalem kuruyormuş gibi kesik kesik biter
      let yy = ya, drawing = true;
      g.moveTo(x0 + off, yy);
      while (yy < yb) {
        const step = 6 + rnd() * 10;
        yy = Math.min(yb, yy + step);
        const t = (yy - ya) / Math.max(1, yb - ya);
        const x = x0 + off + Math.sin(phase + t * freq * Math.PI) * wobble * t;
        if (drawing) g.lineTo(x, yy); else g.moveTo(x, yy);
        drawing = rnd() > t * 0.35; // uca doğru boşluklar artar
      }
      g.stroke();
    }
  };

  // üst kenarda kırmızı halka, alt kenarı düzensiz
  g.fillStyle = 'rgb(140,18,26)';
  g.fillRect(0, yTop, SIZE, 16);
  for (let x = 0; x < SIZE; x += 5 + rnd() * 9) drip(g, x, yTop + 12, 6 + rnd() * 12, 3 + rnd() * 16, rnd);

  // uzun izler (bazıları tabana kadar iner), arada kısa olanlar
  const count = 36;
  for (let k = 0; k < count; k++) {
    const x = (k + rnd() * 0.8) * (SIZE / count);
    const long = rnd() < 0.45;
    const ya = yTop + 8 + (long ? 0 : rnd() * body * 0.35);
    const yb = Math.min(yBase, ya + body * (long ? 0.65 + rnd() * 0.35 : 0.18 + rnd() * 0.35));
    const w = 8 + rnd() * (long ? 26 : 16);
    const col = reds[Math.floor(rnd() * reds.length)];
    for (const dx of [-SIZE, 0, SIZE]) stroke(x + dx, ya, yb, w, 0.85, col);
    if (rnd() < 0.4) { g.fillStyle = `rgb(${col.join(',')})`; drip(g, x + (rnd() - 0.5) * w * 0.4, yb - 10, w * 0.5, 10 + rnd() * 24, rnd); }
  }
  // birkaç koyu kan lekesi
  for (let k = 0; k < 7; k++) {
    const x = rnd() * SIZE, yy = yTop + body * (0.15 + rnd() * 0.7), r = 6 + rnd() * 12;
    g.fillStyle = `rgba(105,10,16,${0.6 + rnd() * 0.3})`;
    g.beginPath(); g.ellipse(x, yy, r * (0.6 + rnd() * 0.5), r * (1 + rnd()), 0, 0, Math.PI * 2); g.fill();
  }
  // tabanın üstünde kırmızı halka, yer yer kopuk
  for (let x = 0; x < SIZE; x += 4) if (rnd() > 0.2) {
    g.fillStyle = `rgba(140,18,26,${0.55 + rnd() * 0.4})`;
    g.fillRect(x, y(0.16) - rnd() * 4, 5, 9 + rnd() * 6);
  }
}

/*
 * Taşın dokusunu çizer. paint: "drips" | "streaks" | "" ; topper: tepelik açık renkte (0..1 yükseklik oranı).
 * Silindirik UV'de v=1 taşın tepesi; tuvalin üst satırı da tepeye denk gelir.
 */
export function paintTexture({ paint = '', points = 3, topFrom = null, seed = '' }, renderer) {
  const cv = document.createElement('canvas'); cv.width = SIZE; cv.height = SIZE;
  const g = cv.getContext('2d');
  const rnd = rng(seed + paint);
  g.fillStyle = '#0d0c0b'; g.fillRect(0, 0, SIZE, SIZE);
  lathe(g, rnd);
  if (paint === 'drips') paintDrips(g, rnd, points);
  else if (paint === 'streaks') paintStreaks(g, rnd, topFrom ?? 0.97);
  if (topFrom !== null) {
    // tepelik (hilal, yıldız): açık renk, ince ahşap damarı
    const yy = (1 - topFrom) * SIZE;
    g.fillStyle = IVORY; g.fillRect(0, 0, SIZE, yy);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(150,120,85,${0.03 + rnd() * 0.05})`; g.fillRect(0, rnd() * yy, SIZE, 1 + rnd() * 2); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  if (renderer) t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

// pieces.json'daki "topper": { "height": 88.75 } -> 0..1 oranı. Kenar siyah kalsın diye biraz yukarıdan başlar.
export function topperFrom(info, modelHeight) {
  const tp = info && info.topper;
  if (!tp) return null;
  if (typeof tp.from === 'number') return tp.from;
  if (typeof tp.height === 'number' && modelHeight > 0) return Math.min(0.999, (tp.height + modelHeight * 0.006) / modelHeight);
  return null;
}

const matCache = new Map();

// Ekip taşının siyah malzemesi: düz abanoz ya da boyalı/tepelikli doku. Taş başına bir kez kurulur.
export function teamMaterial(info, geometry, renderer) {
  const key = info.id;
  if (matCache.has(key)) return matCache.get(key);
  const h = geometry.boundingBox ? geometry.boundingBox.max.y - geometry.boundingBox.min.y : 0;
  const topFrom = topperFrom(info, h);
  const paint = info.paint === 'drips' || info.paint === 'streaks' ? info.paint : '';
  let m = MATS.b;
  if (paint || topFrom !== null) {
    m = MATS.b.clone();
    m.map = paintTexture({ paint, points: info.points, topFrom, seed: info.id }, renderer);
    m.color.set(0xffffff);
    // boya akrilik/kalem: cila biraz daha mat
    m.roughness = 0.42; m.clearcoat = 0.55; m.clearcoatRoughness = 0.2; m.sheen = 0;
  }
  matCache.set(key, m);
  return m;
}
