// Taş envanteri: tek bir 3B görüntüleyici + müze vitrini gibi sergi metni.
// Envanterde ekiplerin siyah (abanoz) taşları görünür; oyundaki siyah taşlar da bunlardır.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MATS, loadModelGeometry, teamMaterial } from './paint.js';
import { stauntonGeometry } from './staunton.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const ROLE_NAME = { k: 'Şah', q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At', p: 'Piyon' };
const esc = (t = '') => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const paras = (t = '') => String(t).split(/\n\s*\n/).map((x) => `<p>${esc(x.trim())}</p>`).join('');
// "Ekip adı ..." şablondaki yer tutucu metin: ekibin adı henüz bilinmiyor demek
const hasTeam = (p) => !!(p && p.team && p.team.trim() && !/^Ekip adı/i.test(p.team.trim()));
const hasStory = (p) => !!(p && p.story && !/^Bu taşın hikâyesi ekip tarafından/.test(p.story.trim()));
// Sembol: { src, caption, backdrop }. Şeffaf çizim (svg/png) ise kendisi arka plan olur;
// fotoğraf (jpg) ise şeffaf hâli 'backdrop' alanından gelir.
const symbolOf = (p) => (p && p.symbol ? (typeof p.symbol === 'string' ? { src: p.symbol } : p.symbol) : null);
const isLineArt = (src = '') => /\.(svg|png)(\?|#|$)/i.test(src);
const backdropOf = (sym) => (sym ? sym.backdrop || (isLineArt(sym.src) ? sym.src : '') : '');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

let renderer, scene, camera, controls, current;
let ownMat = null, loadToken = 0, pieces = [], activeIndex = -1;
// Ekip görseli (texture) abanoz üstüne binerken koyulaşsın
const SKIN_TINT = 0x4a4642;

export function initInventory(data, initialId) {
  pieces = data.pieces || [];
  const list = document.getElementById('invList');
  list.innerHTML = pieces.map((p, i) => `
    <button class="inv-item" role="tab" aria-selected="false" data-i="${i}">
      <span class="inv-glyph" aria-hidden="true">${GLYPH[p.role] || '◆'}&#xFE0E;</span>
      <span class="inv-label">
        <span class="inv-name">${esc(p.name)}</span>
        <span class="inv-team">${hasTeam(p) ? esc(p.team) : hasStory(p) ? 'Ekip adı bekleniyor' : 'Ekip bekleniyor'}</span>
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
  controls.enableDamping = true; controls.autoRotate = !REDUCED.matches; controls.autoRotateSpeed = 1.2;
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

/* ---- taşın arkasındaki dairede soluk sembol ----
   İki katman sırayla kullanılır: yeni sembol biri belirirken öteki söner (çapraz geçiş).
   Sembolü olmayan taşta Haliç zinciri halkası geri gelir. */
let sigilSrc = null, sigilFront = 0;
function setSigil(src) {
  const host = document.getElementById('viewerSigil'), viewer = document.getElementById('viewer');
  if (!host || src === sigilSrc) return;
  sigilSrc = src;
  const layers = host.querySelectorAll('.sigil-layer');
  layers.forEach((l) => l.classList.remove('on'));
  viewer.classList.toggle('has-sigil', !!src);
  if (!src) return;
  sigilFront = 1 - sigilFront;
  const l = layers[sigilFront], url = `url("${src.replace(/"/g, '%22')}")`;
  l.style.webkitMaskImage = url; l.style.maskImage = url;
  // maske yüklenmeden belirmesin: önce görseli çöz, sonra aç.
  // Dolu şekiller (hilal, yıldız) ince çizgili armalardan daha ağır görünür: sembolün
  // kapladığı alana göre soluklaştır ki her taşın arka planı aynı ağırlıkta dursun.
  const img = new Image();
  const show = () => {
    if (sigilSrc !== src) return;
    const cov = inkCoverage(img);
    l.style.setProperty('--sigil-op', cov ? Math.min(0.14, Math.max(0.06, 0.018 / cov)).toFixed(3) : '');
    l.classList.add('on');
  };
  img.onload = show;
  img.onerror = () => { if (sigilSrc === src) viewer.classList.remove('has-sigil'); }; // yüklenemezse zincir halkası kalsın
  img.src = src;
}
function inkCoverage(img) {
  try {
    const S = 64, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    const w = img.naturalWidth || S, h = img.naturalHeight || S, r = Math.min(S / w, S / h);
    c.width = c.height = S;
    x.drawImage(img, (S - w * r) / 2, (S - h * r) / 2, w * r, h * r);
    const d = x.getImageData(0, 0, S, S).data;
    let a = 0; for (let i = 3; i < d.length; i += 4) a += d[i];
    return a / 255 / (S * S) || 0;
  } catch { return 0; } // okunamadıysa CSS'teki varsayılan soluklukta kalır
}

/* ---- sergi metni: ad, ekip, puan, hikâye, atölye fotoğrafları, sembol ---- */
function exhibitHTML(p) {
  const team = hasTeam(p), story = hasStory(p);
  const pts = typeof p.points === 'number' ? p.points : null;
  const photos = Array.isArray(p.photos) ? p.photos.filter((x) => x && x.src) : [];
  const sym = symbolOf(p);
  const motto = p.motto && (typeof p.motto === 'string' ? { text: p.motto } : p.motto);
  return `
    <header class="ex-head">
      <div class="ex-name">
        ${(ROLE_NAME[p.role] || 'Özel taş') !== p.name ? `<p class="ex-role">${esc(ROLE_NAME[p.role] || 'Özel taş')}</p>` : ''}
        <h1>${esc(p.name)}</h1>
        <p class="ex-team">${team ? esc(p.team) : story ? 'Ekibin adı henüz bildirilmedi.' : 'Bu taşın ekibi henüz malzemesini göndermedi.'}</p>
      </div>
      <div class="ex-points${pts === null ? ' king' : ''}">
        <b>${pts === null ? '∞' : pts}</b><span>${pts === null ? 'paha biçilmez' : 'puan'}</span>
      </div>
    </header>
    ${motto && motto.text ? `<div class="ex-motto"><p class="motto" lang="otk" dir="rtl">${esc(motto.text)}</p>${motto.caption ? `<p class="motto-note">${esc(motto.caption)}</p>` : ''}</div>` : ''}
    <div class="ex-body">
      <section${story ? '' : ' class="pending"'}><h2>Hikâyesi</h2>${paras(p.story)}</section>
      <section${story ? '' : ' class="pending"'}><h2>Neden bu tasarım</h2>${paras(p.why)}</section>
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
      <button type="button" class="symbol-btn" aria-label="Sembolü büyüt"><img class="symbol-img${isLineArt(sym.src) ? ' line' : ''}" src="${esc(sym.src)}" alt="${esc(p.name)} taşının sembolü" loading="lazy" decoding="async"></button>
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
    const sym = symbolOf(p);
    symBtn.onclick = () => openLightbox([{ ...sym, symbol: true }], 0);
  }
  setSigil(backdropOf(symbolOf(p)));
  if (fromUser && location.hash.startsWith('#envanter')) history.replaceState(null, '', `#envanter/${encodeURIComponent(p.id)}`);

  const badge = document.getElementById('viewerBadge');
  const token = ++loadToken;
  let geo = null, label;
  if (p.model) {
    try { geo = await loadModelGeometry(p.model); label = 'Ekip modeli'; } catch (e) {
      console.warn('Model yüklenemedi:', p.model, e);
      label = 'Model yüklenemedi, klasik taş gösteriliyor';
    }
  } else label = 'Klasik taş, ekibin modeli bekleniyor';
  const team = !!geo;
  if (!geo) geo = stauntonGeometry(p.role);
  let tex = null;
  if (team && p.texture) {
    try { tex = await loadTexture(p.texture); } catch (e) { console.warn('Doku yüklenemedi:', p.texture, e); }
  }
  if (token !== loadToken) { if (tex) tex.dispose(); return; } // bu arada başka taş seçildi

  let mat = MATS.b, own = null;
  if (tex) {
    own = MATS.b.clone(); own.map = tex; own.color.set(SKIN_TINT); mat = own;
    label += ', ekip dokusu';
  } else if (team && (p.paint || p.topper)) {
    mat = teamMaterial(p, geo, renderer);
    if (p.paint) label += ', boyası temsilî';
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.rotation.y = ((+p.rotationY || 0) * Math.PI) / 180;
  const obj = new THREE.Group(); obj.add(mesh);
  fit(obj);
  badge.textContent = label;
  if (current) scene.remove(current);
  if (ownMat) { if (ownMat.map) ownMat.map.dispose(); ownMat.dispose(); }
  ownMat = own;
  current = obj; scene.add(obj);
  controls.autoRotate = !REDUCED.matches;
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
  img.classList.toggle('line', !!it.symbol && isLineArt(it.src));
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

