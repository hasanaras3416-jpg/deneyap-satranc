// Taş envanteri: tek bir 3B görüntüleyici + açıklamalar.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const ROLE_NAME = { k: 'Şah', q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At', p: 'Piyon' };
const esc = (t = '') => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let renderer, scene, camera, controls, current, material;
let side = 'w', currentTexture = null, skinMats = null, loadToken = 0;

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

export function initInventory(data) {
  const pieces = data.pieces || [];
  const list = document.getElementById('invList');
  list.innerHTML = pieces.map((p, i) => `
    <button class="inv-item" role="tab" data-i="${i}">
      <span class="inv-glyph">${GLYPH[p.role] || '◆'}&#xFE0E;</span>
      <span><div class="inv-name">${esc(p.name)}</div><div class="inv-team">${esc(p.team)}</div></span>
    </button>`).join('');
  list.onclick = (e) => { const b = e.target.closest('.inv-item'); if (b) select(pieces, +b.dataset.i); };
  setupViewer();
  setupSideToggle();
  if (pieces.length) select(pieces, 0);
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
  controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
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

async function select(pieces, i) {
  const p = pieces[i];
  document.querySelectorAll('.inv-item').forEach((b) => b.classList.toggle('active', +b.dataset.i === i));
  document.getElementById('invText').innerHTML = `
    <div class="kicker">${esc(ROLE_NAME[p.role] || 'Özel taş')}</div>
    <h1>${esc(p.name)}</h1>
    <div class="team">${esc(p.team)}</div>
    <h2>Hikâyesi</h2><p>${esc(p.story)}</p>
    <h2>Neden bu tasarım</h2><p>${esc(p.why)}</p>
    <h2>Hareketi</h2><p>${esc(p.moves)}</p>`;
  const badge = document.getElementById('viewerBadge');
  const token = ++loadToken;
  let obj, label;
  try {
    obj = p.model ? await loadModel(p.model) : placeholder(p.role);
    label = p.model ? 'Ekip modeli' : 'Yer tutucu model';
  } catch (e) {
    console.warn('Model yüklenemedi:', p.model, e);
    obj = placeholder(p.role); label = 'Model yüklenemedi · yer tutucu';
  }
  let tex = null;
  if (p.texture) {
    try { tex = await loadTexture(p.texture); } catch (e) { console.warn('Doku yüklenemedi:', p.texture, e); }
  }
  if (token !== loadToken) { if (tex) tex.dispose(); return; } // bu arada başka taş seçildi
  badge.textContent = label + (tex ? ' · ekip dokusu' : '');
  fit(obj);
  if (tex) cylindricalUV(obj);
  if (currentTexture) currentTexture.dispose();
  currentTexture = tex;
  if (current) scene.remove(current);
  current = obj; scene.add(obj);
  applyLook();
  controls.autoRotate = true;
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

// Seçili renge göre malzemeyi (ve varsa ekip dokusunu) sahnedeki taşa uygular.
function applyLook() {
  document.getElementById('viewer').dataset.side = side;
  if (!current) return;
  let m = MATS[side];
  if (currentTexture) {
    if (!skinMats || skinMats.tex !== currentTexture) {
      if (skinMats) { skinMats.w.dispose(); skinMats.b.dispose(); }
      const make = (k) => { const c = MATS[k].clone(); c.map = currentTexture; c.color.set(SKIN_TINT[k]); return c; };
      skinMats = { tex: currentTexture, w: make('w'), b: make('b') };
    }
    m = skinMats[side];
  }
  current.traverse((o) => { if (o.isMesh) o.material = m; });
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
