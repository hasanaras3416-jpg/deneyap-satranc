// Taş envanteri: tek bir 3B görüntüleyici + müze vitrini gibi sergi metni.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const ROLE_NAME = { k: 'Şah', q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At', p: 'Piyon' };
const esc = (t = '') => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const paras = (t = '') => String(t).split(/\n\s*\n/).map((x) => `<p>${esc(x.trim())}</p>`).join('');
// "Ekip adı" şablondaki yer tutucu metin: henüz ekip yok demek
const hasTeam = (p) => !!(p && p.team && p.team.trim() && p.team.trim() !== 'Ekip adı');

let renderer, scene, camera, controls, current, material;
let side = 'w', skin = null, loadToken = 0, pieces = [], activeIndex = -1;

/* ---- malzemeler: cilalı fildişi ve parlak abanoz ---- */
const MATS = {
  w: new THREE.MeshPhysicalMaterial({
    color: 0xf4eee2, roughness: 0.3, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.06,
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
// Doku (ekip görseli) üstüne binerken renk çarpanı: beyazda görsel aynen, siyahta koyulaşmış hâli.
const SKIN_TINT = { w: 0xffffff, b: 0x4a4642 };
material = MATS.w; // yer tutucu geometriler bu referansla kurulur, sonra applyLook() günceller

export function initInventory(data, initialId) {
  pieces = data.pieces || [];
  const list = document.getElementById('invList');
  list.innerHTML = pieces.map((p, i) => `
    <button class="inv-item" role="tab" aria-selected="false" data-i="${i}">
      <span class="inv-glyph" aria-hidden="true">${GLYPH[p.role] || '◆'}&#xFE0E;</span>
      <span class="inv-label">
        <span class="inv-name">${esc(p.name)}</span>
        <span class="inv-team">${hasTeam(p) ? esc(p.team) : 'Ekip bekleniyor'}</span>
      </span>
      <span class="inv-pts" aria-label="${typeof p.points === 'number' ? p.points + ' puan' : 'puanı yok'}">${typeof p.points === 'number' ? p.points : '∞'}</span>
    </button>`).join('');
  list.onclick = (e) => { const b = e.target.closest('.inv-item'); if (b) select(+b.dataset.i, true); };
  // ok tuşlarıyla taşlar arasında gezinme
  list.onkeydown = (e) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d || !pieces.length) return;
    e.preventDefault();
    const i = (activeIndex + d + pieces.length) % pieces.length;
    select(i, true); list.querySelector(`[data-i="${i}"]`).focus();
  };
  setupViewer();
  setupSideToggle();
  setupLightbox();
  const start = Math.max(0, pieces.findIndex((p) => p.id === initialId));
  if (pieces.length) select(start, false);
  return { show: (id) => { const i = pieces.findIndex((p) => p.id === id); if (i >= 0 && i !== activeIndex) select(i, false); } };
}

function setupViewer() {
  const host = document.getElementById('viewer');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  // ACES beyazı griye/sarıya çeker; Neutral tonlama fildişini beyaz tutar.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  host.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
  camera.position.set(2.2, 1.5, 2.6);

  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(2, 4, 3); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  // arkadan sıcak kenar ışığı: siyah taşın silüeti koyu zeminden ayrılsın
  const rim = new THREE.DirectionalLight(0xfff1dc, 1.1);
  rim.position.set(-2.5, 2.5, -3);
  scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.15));

  // yumuşak gölge zemini
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.35 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.5, 0);
  controls.enableDamping = true; controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches; controls.autoRotateSpeed = 1.2;
  controls.minDistance = 1.2; controls.maxDistance = 6; controls.maxPolarAngle = Math.PI * 0.49;
  renderer.domElement.addEventListener('pointerdown', () => (controls.autoRotate = false));

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(host); resize();
  renderer.setAnimationLoop(() => {
    if (!host.offsetParent) return; // sekme gizliyken çizme
    controls.update(); renderer.render(scene, camera);
  });
}

/* ---- sergi metni: ad, ekip, puan, hikâye, atölye fotoğrafları, sembol ---- */
function exhibitHTML(p) {
  const team = hasTeam(p);
  const pts = typeof p.points === 'number' ? p.points : null;
  const photos = Array.isArray(p.photos) ? p.photos.filter((x) => x && x.src) : [];
  const sym = p.symbol && (typeof p.symbol === 'string' ? { src: p.symbol } : p.symbol);
  const motto = p.motto && (typeof p.motto === 'string' ? { text: p.motto } : p.motto);
  return `
    <header class="ex-head">
      <div class="ex-name">
        ${(ROLE_NAME[p.role] || 'Özel taş') !== p.name ? `<p class="ex-role">${esc(ROLE_NAME[p.role] || 'Özel taş')}</p>` : ''}
        <h1>${esc(p.name)}</h1>
        <p class="ex-team">${team ? esc(p.team) : 'Bu taşın ekibi henüz malzemesini göndermedi.'}</p>
      </div>
      <div class="ex-points${pts === null ? ' king' : ''}">
        <b>${pts === null ? '∞' : pts}</b><span>${pts === null ? 'paha biçilmez' : 'puan'}</span>
      </div>
    </header>
    ${motto && motto.text ? `<div class="ex-motto"><p class="motto" lang="otk" dir="rtl">${esc(motto.text)}</p>${motto.caption ? `<p class="motto-note">${esc(motto.caption)}</p>` : ''}</div>` : ''}
    <div class="ex-body">
      <section${team ? '' : ' class="pending"'}><h2>Hikâyesi</h2>${paras(p.story)}</section>
      <section${team ? '' : ' class="pending"'}><h2>Neden bu tasarım</h2>${paras(p.why)}</section>
      <section><h2>Nasıl gider</h2>${paras(p.moves)}</section>
    </div>
    ${photos.length ? `
    <section class="ex-photos">
      <h2>Atölyeden</h2>
      <ul class="strip">${photos.map((ph, k) => `
        <li><button type="button" class="thumb" data-k="${k}" aria-label="Fotoğrafı büyüt: ${esc(ph.caption || p.name)}">
          <img src="${esc(ph.src)}" alt="" loading="lazy" decoding="async">
        </button></li>`).join('')}
      </ul>
    </section>` : ''}
    ${sym && sym.src ? `
    <section class="ex-symbol">
      <button type="button" class="symbol-btn" aria-label="Sembolü büyüt"><img class="symbol-img" src="${esc(sym.src)}" alt="${esc(p.name)} taşının sembolü" loading="lazy" decoding="async"></button>
      <div><h2>Taşın altındaki sembol</h2>${sym.caption ? `<p>${esc(sym.caption)}</p>` : ''}</div>
    </section>` : ''}`;
}

async function select(i, fromUser) {
  const p = pieces[i];
  if (!p) return;
  activeIndex = i;
  document.querySelectorAll('.inv-item').forEach((b) => {
    const on = +b.dataset.i === i;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
  });
  const text = document.getElementById('invText');
  text.innerHTML = exhibitHTML(p);
  const photos = (p.photos || []).filter((x) => x && x.src);
  text.querySelectorAll('.thumb').forEach((b) => (b.onclick = () => openLightbox(photos, +b.dataset.k)));
  const symBtn = text.querySelector('.symbol-btn');
  if (symBtn) {
    const sym = typeof p.symbol === 'string' ? { src: p.symbol } : p.symbol;
    symBtn.onclick = () => openLightbox([{ ...sym, symbol: true }], 0);
  }
  if (fromUser && location.hash.startsWith('#envanter')) history.replaceState(null, '', `#envanter/${encodeURIComponent(p.id)}`);

  const badge = document.getElementById('viewerBadge');
  const token = ++loadToken;
  let obj, label;
  try {
    obj = p.model ? await loadModel(p.model) : placeholder(p.role);
    label = p.model ? 'Ekip modeli' : 'Yer tutucu model';
  } catch (e) {
    console.warn('Model yüklenemedi:', p.model, e);
    obj = placeholder(p.role); label = 'Model yüklenemedi, yer tutucu gösteriliyor';
  }
  let tex = null;
  if (p.texture) {
    try { tex = await loadTexture(p.texture); } catch (e) { console.warn('Doku yüklenemedi:', p.texture, e); }
  }
  if (token !== loadToken) { if (tex) tex.dispose(); return; } // bu arada başka taş seçildi
  fit(obj);
  let next = null;
  if (tex) {
    next = { w: tex, b: tex, tint: SKIN_TINT, paint: false };
    label += ', ekip dokusu';
  } else if (p.paint === 'drips') {
    next = { w: paintTexture(p.points, 'w', p.id), b: paintTexture(p.points, 'b', p.id), tint: { w: 0xffffff, b: 0xffffff }, paint: true };
    label += ', boyası temsilî';
  }
  if (next) cylindricalUV(obj);
  badge.textContent = label;
  disposeSkin();
  skin = next;
  if (current) scene.remove(current);
  current = obj; scene.add(obj);
  applyLook();
  controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function disposeSkin() {
  if (!skin) return;
  new Set([skin.w, skin.b]).forEach((t) => t && t.dispose());
  if (skin.mats) Object.values(skin.mats).forEach((m) => m.dispose());
  skin = null;
}

/*
 * Kale Süvarileri'nin boyası: siyah gövdede mazgallardan aşağı akan bayrak kırmızısı.
 * Kırmızının miktarı taşın puanıyla artar (ekibin fikri). Resim dosyası yok, tuvalde çizilir.
 * Silindirik UV'de v=1 taşın tepesi; tuvalin üst satırı da tepeye denk gelir.
 * Kat yükseklikleri models/kale.glb'ye göre (taş boyuna oranla): üst mazgal 0.833, alt mazgal 0.667.
 */
function paintTexture(points = 3, which = 'b', seedText = '') {
  const W = 1024, H = 1024;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let seed = 7; for (const ch of seedText + which) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const black = which === 'b';
  const y = (v) => (1 - v) * H;

  g.fillStyle = black ? '#0d0c0b' : '#f3ede1';
  g.fillRect(0, 0, W, H);
  // tornanın bıraktığı ince yatay halkalar
  for (let k = 0; k < 260; k++) {
    g.fillStyle = black ? `rgba(255,240,225,${0.012 + rnd() * 0.02})` : `rgba(120,90,60,${0.015 + rnd() * 0.025})`;
    g.fillRect(0, rnd() * H, W, 1 + rnd() * 2);
  }
  // bayrak direği: açık ahşap
  g.fillStyle = '#cdb48e'; g.fillRect(0, 0, W, y(0.842));

  const RED = black ? ['#8e0f17', '#a5141d', '#7a0c13'] : ['#a3151d', '#b21a23', '#8e1118'];
  const levels = [{ v: 0.833, floor: 0.68 }, { v: 0.667, floor: 0.10 }];
  // mazgalların tepesi kırmızı
  for (const L of levels) {
    const band = black ? 22 : 10;
    g.fillStyle = RED[0]; g.fillRect(0, y(L.v) - 6, W, band);
    // bandın alt kenarı fırça izi gibi düzensiz olsun
    for (let x = 0; x < W; x += 6 + rnd() * 10) drip(g, x, y(L.v) - 8 + band, 8 + rnd() * 14, 2 + rnd() * (black ? 12 : 5), rnd);
  }

  const pts = Math.max(1, Math.min(9, points || 3));
  const count = Math.round(pts * (black ? 3.2 : 1.1));
  for (let k = 0; k < count; k++) {
    const L = levels[rnd() < 0.38 ? 0 : 1];
    const room = (L.v - L.floor) * H;
    const len = Math.min(room, H * (0.05 + rnd() * 0.045 * pts)) * (black ? 1 : 0.45);
    const x = rnd() * W, w = (black ? 12 : 7) + rnd() * (black ? 22 : 10);
    g.fillStyle = RED[Math.floor(rnd() * RED.length)];
    for (const dx of [-W, 0, W]) drip(g, x + dx, y(L.v) - 4, w, len, rnd);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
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

/* ---- Beyaz / Siyah seçimi ---- */
function setupSideToggle() {
  const group = document.getElementById('viewerSide');
  if (!group) return;
  group.onclick = (e) => {
    const b = e.target.closest('button[data-side]');
    if (!b || b.dataset.side === side) return;
    side = b.dataset.side;
    group.querySelectorAll('button[data-side]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.side === side));
    applyLook();
  };
}

// Seçili renge göre malzemeyi (ve varsa ekip dokusunu ya da boyayı) sahnedeki taşa uygular.
function applyLook() {
  document.getElementById('viewer').dataset.side = side;
  if (!current) return;
  let m = MATS[side];
  if (skin) {
    skin.mats ||= {};
    if (!skin.mats[side]) {
      const c = MATS[side].clone();
      c.map = skin[side]; c.color.set(skin.tint[side]);
      // boya akrilik: cila biraz daha mat
      if (skin.paint) { c.roughness = 0.42; c.clearcoat = 0.55; c.clearcoatRoughness = 0.2; c.sheen = 0; }
      skin.mats[side] = c;
    }
    m = skin.mats[side];
  }
  current.traverse((o) => { if (o.isMesh) o.material = m; });
}

/* ---- basit fotoğraf büyüteci ---- */
let lbList = [], lbIndex = 0;
function setupLightbox() {
  const dlg = document.getElementById('lightbox');
  if (!dlg) return;
  document.getElementById('lbClose').onclick = () => dlg.close();
  document.getElementById('lbPrev').onclick = () => showLightbox(lbIndex - 1);
  document.getElementById('lbNext').onclick = () => showLightbox(lbIndex + 1);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // boşluğa tıkla: kapat
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') showLightbox(lbIndex - 1);
    if (e.key === 'ArrowRight') showLightbox(lbIndex + 1);
  });
}
function openLightbox(list, k) {
  const dlg = document.getElementById('lightbox');
  if (!dlg || !list.length) return;
  lbList = list;
  dlg.classList.toggle('single', list.length < 2);
  showLightbox(k);
  if (!dlg.open) dlg.showModal();
}
function showLightbox(k) {
  lbIndex = (k + lbList.length) % lbList.length;
  const it = lbList[lbIndex], img = document.getElementById('lbImg');
  img.src = it.src; img.alt = it.caption || '';
  img.classList.toggle('symbol-img', !!it.symbol);
  document.getElementById('lbCap').textContent = it.caption || '';
}

async function loadTexture(url) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; // silindir etrafında dikişsiz sarılsın
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

/*
 * STEP'ten gelen GLB'lerde UV yok. Görseli taşın etrafına deri gibi sarmak için
 * dikey (Y) eksen çevresinde silindirik izdüşümle UV üretir: u = açı, v = yükseklik.
 * fit() sonrası çağrılır (taş ortalı, tabanı y=0'da).
 */
function cylindricalUV(obj) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const y0 = box.min.y, h = Math.max(box.max.y - box.min.y, 1e-6);
  const v = new THREE.Vector3(), TAU = Math.PI * 2;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry;
    g = g.index ? g.toNonIndexed() : g.clone(); // dikiş düzeltmesi üçgen başına yapılır; paylaşılan geometriyi bozma
    const pos = g.attributes.position, n = pos.count, uv = new Float32Array(n * 2);
    const px = new Float32Array(n), pz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      px[i] = v.x; pz[i] = v.z;
      uv[i * 2] = Math.atan2(v.z, v.x) / TAU + 0.5;
      uv[i * 2 + 1] = (v.y - y0) / h;
    }
    for (let t = 0; t + 2 < n; t += 3) {
      // eksene çok yakın köşede açı belirsiz: üçgenin merkezinin açısını kullan
      const cx = (px[t] + px[t + 1] + px[t + 2]) / 3, cz = (pz[t] + pz[t + 1] + pz[t + 2]) / 3;
      for (let k = t; k < t + 3; k++) if (px[k] * px[k] + pz[k] * pz[k] < 1e-8) uv[k * 2] = Math.atan2(cz, cx) / TAU + 0.5;
      // dikişi (u 1→0) kesen üçgenleri sarmala, yoksa tüm görsel o üçgene sıkışır
      const a = uv[t * 2], b = uv[t * 2 + 2], c = uv[t * 2 + 4];
      if (Math.max(a, b, c) - Math.min(a, b, c) > 0.5) for (let k = t; k < t + 3; k++) if (uv[k * 2] < 0.5) uv[k * 2] += 1;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    o.geometry = g;
  });
}

// STEP dönüşümünden gelen ağlarda normal yok; keskin CAD kenarlarını koruyarak yumuşak normaller üret.
function withNormals(g) {
  return g.attributes.normal ? g : toCreasedNormals(g, Math.PI / 6);
}

async function loadModel(url) {
  const path = url.split('?')[0].toLowerCase();
  let buf = await (await fetch(url)).arrayBuffer();
  // .b64.txt: base64 metin olarak saklanan model (önizleme sayfaları .glb sunamadığı için)
  if (path.endsWith('.b64.txt')) buf = Uint8Array.from(atob(new TextDecoder().decode(buf).trim()), (c) => c.charCodeAt(0)).buffer;
  const ext = path.replace(/\.b64\.txt$/, '').split('.').pop();
  if (ext === 'stl') {
    const g = toCreasedNormals(new STLLoader().parse(buf), Math.PI / 6);
    const m = new THREE.Mesh(g, material); m.castShadow = true;
    m.rotation.x = -Math.PI / 2; // CAD'de Z yukarı, three.js'te Y yukarı
    const grp = new THREE.Group(); grp.add(m); return grp;
  }
  const g = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
  // ekiplerin modellerinde malzeme yok; seçili premium yüzey applyLook() ile verilir
  g.scene.traverse((o) => { if (o.isMesh) { o.geometry = withNormals(o.geometry); o.material = material; o.castShadow = true; } });
  return g.scene;
}

// Modeli 1 birim yüksekliğe ölçekler, zemine oturtur, ortalar.
function fit(obj) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
  const s = 1 / Math.max(size.y, size.x * 0.8, size.z * 0.8, 1e-6);
  obj.scale.multiplyScalar(s);
  obj.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(obj), c = b2.getCenter(new THREE.Vector3());
  obj.position.x -= c.x; obj.position.z -= c.z; obj.position.y -= b2.min.y;
}

/* -------- yer tutucu taşlar (gerçek STEP modelleri gelene kadar) -------- */
function lathe(points) {
  const g = new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 96);
  const m = new THREE.Mesh(g, material); m.castShadow = true; return m;
}
const BASE = [[0, 0], [0.42, 0], [0.43, 0.04], [0.40, 0.08], [0.36, 0.10], [0.37, 0.13], [0.30, 0.16]];

function placeholder(role) {
  const g = new THREE.Group();
  const add = (m) => (g.add(m), m);
  switch (role) {
    case 'p':
      add(lathe([...BASE, [0.17, 0.30], [0.13, 0.48], [0.22, 0.52], [0.13, 0.56], [0, 0.56]]));
      add(sphere(0.17, 0.68)); break;
    case 'r':
      add(lathe([...BASE, [0.26, 0.30], [0.24, 0.62], [0.32, 0.66], [0.32, 0.82], [0.24, 0.82], [0.24, 0.76], [0, 0.76]]));
      for (let k = 0; k < 4; k++) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.09), material);
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        t.position.set(Math.cos(a) * 0.27, 0.87, Math.sin(a) * 0.27); t.rotation.y = -a; t.castShadow = true; add(t);
      } break;
    case 'b':
      add(lathe([...BASE, [0.16, 0.36], [0.12, 0.62], [0.22, 0.66], [0.12, 0.70], [0, 0.70]]));
      { const h = sphere(0.17, 0.86); h.scale.set(1, 1.35, 1); add(h); }
      add(sphere(0.05, 1.12)); break;
    case 'n': {
      add(lathe([...BASE, [0.28, 0.22], [0, 0.22]]));
      const sh = new THREE.Shape();
      [[-0.22, 0], [0.22, 0], [0.18, 0.30], [0.10, 0.52], [0.24, 0.62], [0.30, 0.74], [0.26, 0.80], [0.06, 0.86], [-0.04, 0.98], [-0.10, 0.88], [-0.22, 0.70], [-0.26, 0.40]]
        .forEach(([x, y], k) => (k ? sh.lineTo(x, y) : sh.moveTo(x, y)));
      const head = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.22, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 4 }), material);
      head.position.set(0, 0.2, -0.11); head.castShadow = true; add(head); break;
    }
    case 'q':
      add(lathe([...BASE, [0.20, 0.36], [0.14, 0.78], [0.26, 0.84], [0.16, 0.88], [0.22, 1.02], [0.12, 1.06], [0, 1.06]]));
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; const b = sphere(0.035, 1.05); b.position.x = Math.cos(a) * 0.2; b.position.z = Math.sin(a) * 0.2; add(b); }
      add(sphere(0.06, 1.12)); break;
    case 'k':
      add(lathe([...BASE, [0.21, 0.36], [0.15, 0.82], [0.27, 0.88], [0.17, 0.92], [0.23, 1.06], [0, 1.08]]));
      { const v = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.06), material); v.position.y = 1.2; add(v);
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.06), material); h.position.y = 1.23; add(h); } break;
    default:
      add(lathe([...BASE, [0.2, 0.4], [0.2, 0.7], [0, 0.7]]));
  }
  return g;
}
function sphere(r, y) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), material); m.position.y = y; m.castShadow = true; return m; }
