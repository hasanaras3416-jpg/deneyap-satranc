// Oyun ekranının 3B tahtası: simsiyah zeminde, stüdyo ışığında ekibin tahtası.
// Beyaz taraf klasik Staunton taşları (kodla kurulur), siyah taraf ekiplerin modelleri (abanoz, el boyası).
// Tahta: pieces.json -> "board3d". "texture" varsa ekibin çizimi ince bir levhanın üstüne serilir;
// doku yüklenemezse kodla çizilen ceviz tahta kalır. "model" ile ekibin 3B tahta dosyası da takılabilir (README).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import * as M from './board-math.js';
import { stauntonGeometry } from './staunton.js';
import { MATS, loadModelGeometry, loadModelScene, teamMaterial } from './paint.js';

const FRAME = 0.62;              // yedek ceviz tahtanın çerçeve genişliği (kare = 1)
const BOARD_W = 8 + 2 * FRAME;
const BOARD_H = 0.34;            // yedek ceviz tahtanın kalınlığı
const TEX = 2048;
const TEAM_H = 0.16;             // ekibin tahtası: çerçevesiz ince levha (kare 50 mm ise ~8 mm)

// İşaret renkleri: akçaağaçta da siyah-kırmızı karede de okunsun diye iki tonlu (koyu hare + açık iç)
const IVORY = 0xf7efdc, INK = 0x0b0705, GOLD = 0xe9b45c;

export async function createBoard3D(host, { data = {}, onTap = () => {}, onLoading = () => {} } = {}) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- sahne ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'board3d-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(coarse ? 38 : 32, 1, 0.1, 120);

  // Işık: sol önden sıcak ana ışık (gölgeli), arkadan kenar ışığı (siyah taşların silüeti), çok hafif dolgu
  const key = new THREE.DirectionalLight(0xfff3e2, 2.3);
  key.position.set(-4.5, 11, -6);
  key.castShadow = true;
  key.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 30 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025; key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0xffe9cf, 1.5);
  rim.position.set(3, 4.5, 10);
  const fill = new THREE.DirectionalLight(0xd9e2ff, 0.25);
  fill.position.set(8, 3, -2);
  // gölgede kalan yüzler tamamen kararmasın (fildişi gri görünmesin)
  const sky = new THREE.HemisphereLight(0xfff2e0, 0x24170e, 0.55);
  scene.add(key, rim, fill, sky);

  // Yükleniyor göstergesi: tahta dokusu ve ekip modelleri ayrı ayrı yüklenir, hepsi bitince söner
  let loadingCount = 0;
  const busy = (d) => { loadingCount += d; onLoading(loadingCount > 0); };

  /* ---------- tahta ---------- */
  const boardGroup = new THREE.Group();
  scene.add(boardGroup);
  const boardCfg = data.board3d || {};
  await waitFont();
  let slab = null;
  if (boardCfg.texture) {
    busy(1);
    try { slab = await teamBoard(renderer, boardCfg); } catch (e) { console.warn('Tahta dokusu yüklenemedi, kodla çizilen tahta kullanılıyor:', boardCfg.texture, e); }
    busy(-1);
  }
  if (!slab) slab = buildBoard(renderer);
  boardGroup.add(slab.group);
  // kamera kadrajı için yarı genişlik (ekibin tahtasında zemindeki koordinatlar da kadraja girsin)
  const boardHalf = slab.half + (slab.team ? 0.62 : 0);

  // Zemin: tahtanın altında karanlığa doğru sönen sıcak bir ışık havuzu + tahtanın gölgesi
  const floorY = -slab.height;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(26, 64), new THREE.MeshBasicMaterial({ map: radialTexture(), depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = floorY - 0.002;
  const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.55 }));
  shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = floorY; shadowCatcher.receiveShadow = true;
  scene.add(floor, shadowCatcher);
  // Ekibin tahtasında koordinat yok: harfler ve rakamlar tahtanın dışında, zemine silik yazılır
  if (slab.team) { const lab = floorLabels(renderer); lab.position.y = floorY + 0.001; scene.add(lab); }
  if (boardCfg.model) loadCustomBoard(boardCfg);

  /* ---------- taşlar ---------- */
  const pieceGroup = new THREE.Group();
  scene.add(pieceGroup);
  const objs = new Map();            // kare -> taş
  const transient = new Set();       // hareket ederken haritadan çıkmış taşlar
  const team = {};                   // rol -> { geometry, material, scale, rotY }
  const PROXY_MAT = new THREE.MeshBasicMaterial({ visible: false });
  const proxyGeo = {};

  const info = (role) => (data.pieces || []).find((p) => p.id === (data.board || {})[role]);
  const deg = (d) => ((+d || 0) * Math.PI) / 180;

  function lookFor(color, role) {
    if (color === 'b' && team[role]) return { ...team[role], team: true };
    // At yana dönük dursun: siyahın bakış açısından başının profili görünsün
    const rotY = role === 'n' ? (color === 'w' ? Math.PI / 2 + 1.2 : -Math.PI / 2 + 1.2) : 0;
    return { geometry: stauntonGeometry(role), material: MATS[color], scale: 1, rotY, team: false };
  }

  function makePiece(ch) {
    const color = ch === ch.toUpperCase() ? 'w' : 'b', role = ch.toLowerCase();
    const root = new THREE.Group();
    const look = lookFor(color, role);
    const mesh = new THREE.Mesh(look.geometry, look.material);
    mesh.scale.setScalar(look.scale); mesh.rotation.y = look.rotY; mesh.castShadow = true;
    const h = M.heightOf(role);
    proxyGeo[role] ||= new THREE.CylinderGeometry(0.38, 0.38, h, 10).translate(0, h / 2, 0);
    const proxy = new THREE.Mesh(proxyGeo[role], PROXY_MAT);
    root.add(mesh, proxy);
    const o = { ch, color, role, root, mesh, proxy, lift: 0, liftTarget: 0, isTeam: look.team };
    proxy.userData.piece = o;
    pieceGroup.add(root);
    return o;
  }

  function place(o, sq) {
    const w = M.sqToWorld(sq);
    o.sq = sq;
    o.root.position.set(w.x, o.lift, w.z);
    o.root.scale.setScalar(1);
  }

  function removePiece(o) {
    pieceGroup.remove(o.root);
    if (o.ownMaterial) o.mesh.material.dispose();
  }

  // Ekip modelleri gelince siyah taşları değiştir
  const roles = ['k', 'q', 'r', 'b', 'n', 'p'];
  const pending = roles.filter((r) => info(r) && info(r).model);
  if (pending.length) busy(1);
  const teamReady = Promise.all(pending.map(async (r) => {
    const p = info(r);
    try {
      const g = await loadModelGeometry(p.model);
      const size = g.boundingBox.getSize(new THREE.Vector3());
      team[r] = { geometry: g, material: teamMaterial(p, g, renderer), scale: M.fitScale(size, r), rotY: deg(p.rotationY) };
      for (const o of objs.values()) if (o.color === 'b' && o.role === r && !o.isTeam) swapLook(o);
      dirty = true;
    } catch (e) { console.warn('Ekip modeli yüklenemedi:', p.model, e); }
  })).finally(() => { if (pending.length) busy(-1); });

  function swapLook(o) {
    const look = lookFor(o.color, o.role);
    o.mesh.geometry = look.geometry; o.mesh.material = look.material;
    o.mesh.scale.setScalar(look.scale); o.mesh.rotation.y = look.rotY; o.isTeam = look.team;
  }

  /* ---------- işaretler: son hamle, seçim, gidilebilecek kareler, şah tehdidi ---------- */
  const overlay = new THREE.Group();
  overlay.position.y = 0.004;
  scene.add(overlay);
  const flat = (geo, color, opacity, extra = {}, order = 2) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra,
    }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = order; m.visible = false; overlay.add(m); return m;
  };
  // İki tonlu işaret: altta koyu hare (akçaağaçta okunur), üstte açık iç (siyah karede okunur).
  // Hare, sakinleştirilmiş tahtada soluk oymaların arasında da seçilsin diye biraz koyu.
  const duo = (dark, light, op = 1) => {
    const g = new THREE.Group(); g.visible = false; overlay.add(g);
    for (const [geo, color, o, order] of [[dark, INK, 0.62 * op, 2], [light, IVORY, 0.95 * op, 3]]) {
      const m = flat(geo, color, o, {}, order); m.visible = true; overlay.remove(m); g.add(m);
    }
    return g;
  };
  const squareGeo = new THREE.PlaneGeometry(1, 1);
  const tint = (o) => flat(squareGeo, GOLD, o);
  // son hamle: altın rengi hafif dolgu + ince altın çerçeve
  const lastMarks = [0, 1].map((k) => { const g = new THREE.Group(); g.add(tint(k ? 0.34 : 0.24), flat(frameGeo(0.5, 0.465), GOLD, 0.9, {}, 3)); g.children.forEach((m) => (m.visible = true)); g.visible = false; overlay.add(g); return g; });
  const selMark = tint(0.3);
  const selRing = duo(new THREE.RingGeometry(0.385, 0.475, 56), new THREE.RingGeometry(0.4, 0.46, 56));
  const hoverMark = duo(frameGeo(0.5, 0.43), frameGeo(0.485, 0.445), 0.8);
  const checkMark = flat(new THREE.PlaneGeometry(1.5, 1.5), 0xffffff, 1, { map: glowTexture(), blending: THREE.AdditiveBlending });
  const dotGeo = [new THREE.CircleGeometry(0.155, 40), new THREE.CircleGeometry(0.115, 40)];
  const ringGeo = [new THREE.RingGeometry(0.355, 0.475, 56), new THREE.RingGeometry(0.375, 0.455, 56)];
  const hintPool = [];
  const hint = (k) => hintPool[k] ||= { dot: duo(...dotGeo, 0.9), ring: duo(...ringGeo, 0.9) };
  const at = (m, sq) => { const w = M.sqToWorld(sq); m.position.set(w.x, 0, w.z); m.visible = true; };

  let view = null, animating = false, hoverSq = -1;

  function setOverlays(v) {
    [lastMarks[0], lastMarks[1], selMark, selRing, checkMark].forEach((m) => (m.visible = false));
    for (const h of hintPool) h.dot.visible = h.ring.visible = false;
    if (v.last) { at(lastMarks[0], v.last.from); at(lastMarks[1], v.last.to); }
    if (v.selected !== null && v.selected !== undefined) { at(selMark, v.selected); at(selRing, v.selected); }
    if (v.check >= 0) at(checkMark, v.check);
    if (v.learn) {
      const seen = new Set();
      let k = 0;
      for (const h of v.hints || []) {
        if (seen.has(h.to)) continue; seen.add(h.to);
        const cap = !!(v.board[h.to] || h.flag === 'ep'), mk = hint(k++);
        at(cap ? mk.ring : mk.dot, h.to);
      }
    }
    for (const o of objs.values()) o.liftTarget = o.sq === v.selected ? M.PICK_LIFT : 0;
    updateHover();
    dirty = true;
  }

  function reconcile(board) {
    for (let sq = 0; sq < 64; sq++) {
      const ch = board[sq] || null, o = objs.get(sq);
      if (o && o.ch === ch) { place(o, sq); continue; }
      if (o) { removePiece(o); objs.delete(sq); }
      if (ch) { const n = makePiece(ch); place(n, sq); objs.set(sq, n); }
    }
  }

  /* ---------- kamera ---------- */
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.rotateSpeed = 0.7;
  controls.minPolarAngle = M.MIN_POLAR; controls.maxPolarAngle = M.MAX_POLAR;
  controls.minDistance = 5; controls.maxDistance = 32;
  const home = { pos: new THREE.Vector3(), target: new THREE.Vector3(0, 0.3, 0) };
  let userMoved = false, dirty = true;
  controls.addEventListener('change', () => (dirty = true));
  controls.addEventListener('start', () => { userMoved = true; host.classList.add('touched'); });

  function computeHome() {
    const d0 = M.homeDirection(), dir = new THREE.Vector3(d0.x, d0.y, d0.z);
    const e = boardHalf, top = M.KING_H;
    const pts = [[-e, 0, -e], [e, 0, -e], [-e, 0, e], [e, 0, e], [-e, top, e], [e, top, e], [-4, top, -3.5], [4, top, -3.5]]
      .map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const probe = camera.clone();
    let d = 6;
    for (; d < 60; d += 0.2) {
      probe.position.copy(home.target).addScaledVector(dir, d);
      probe.lookAt(home.target); probe.updateMatrixWorld(); probe.updateProjectionMatrix();
      if (pts.every((p) => { const v = p.clone().project(probe); return Math.abs(v.x) < 0.94 && v.y < 0.9 && v.y > -0.94; })) break;
    }
    home.pos.copy(home.target).addScaledVector(dir, d);
    controls.maxDistance = Math.max(32, d * 1.5);
  }
  function goHome() { camera.position.copy(home.pos); controls.target.copy(home.target); controls.update(); dirty = true; }

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    computeHome();
    if (!userMoved) goHome();
    dirty = true;
  }
  new ResizeObserver(resize).observe(host);
  resize();

  /* ---------- hareket ---------- */
  const tweens = new Set();
  let animGen = 0;
  function tween(ms, fn, kind = 'piece') {
    return new Promise((res, rej) => { tweens.add({ t0: performance.now(), ms: Math.max(1, ms), fn, res, rej, kind }); dirty = true; });
  }
  function runTweens(now) {
    for (const tw of [...tweens]) {
      const t = Math.min(1, (now - tw.t0) / tw.ms);
      tw.fn(t);
      if (t >= 1) { tweens.delete(tw); tw.res(); }
    }
  }
  function stepLifts() {
    let moving = false;
    for (const o of objs.values()) {
      if (Math.abs(o.lift - o.liftTarget) < 0.001) { if (o.lift !== o.liftTarget) { o.lift = o.liftTarget; o.root.position.y = o.lift; moving = true; } continue; }
      o.lift += (o.liftTarget - o.lift) * 0.25;
      o.root.position.y = o.lift;
      moving = true;
    }
    return moving;
  }

  // 3B'de taşlar 2B'den büyük görünür: adımlar biraz daha yavaş, okunaklı olsun
  const SLOW = 1.5;

  async function animate(plan, after) {
    const gen = ++animGen;
    animating = true;
    view = after;
    setOverlays({ ...after, selected: null, hints: [] });
    const alive = () => { if (gen !== animGen) throw new Error('iptal'); };
    try {
      const cap = plan.capture ? objs.get(plan.capture.sq) : null;
      if (cap) { objs.delete(plan.capture.sq); transient.add(cap); }
      for (const [k, sg] of plan.segments.entries()) {
        const o = objs.get(sg.path[0]);
        if (!o) continue;
        objs.delete(sg.path[0]); transient.add(o);
        o.liftTarget = 0;
        const y0 = o.lift;
        const ms = Math.max(110, sg.stepMs * SLOW);
        const lift = sg.jump ? (o.role === 'n' ? M.JUMP_LIFT : 0.45) : M.STEP_LIFT;
        for (let s = 1; s < sg.path.length; s++) {
          const a = M.sqToWorld(sg.path[s - 1]), b = M.sqToWorld(sg.path[s]);
          if (k === 0 && cap && s === sg.path.length - 1) sink(cap, gen);
          const base = s === 1 ? y0 : 0;
          await tween(ms, (t) => {
            const e = M.easeStep(t);
            o.root.position.set(a.x + (b.x - a.x) * e, base * (1 - e) + M.hopY(t, sg.jump, lift), a.z + (b.z - a.z) * e);
          });
          alive();
        }
        o.lift = 0; o.sq = sg.path[sg.path.length - 1];
        // oturma: minicik bir basılma
        await tween(sg.jump ? 170 : 130, (t) => { o.root.scale.set(1, 1 - 0.05 * Math.sin(Math.PI * t), 1); });
        alive();
        transient.delete(o); objs.set(o.sq, o);
      }
      if (plan.promo) {
        const to = plan.segments[0].path[plan.segments[0].path.length - 1];
        const old = objs.get(to);
        if (old) removePiece(old);
        const n = makePiece(plan.promo); place(n, to); objs.set(to, n);
        await tween(320, (t) => { const s = t < 0.45 ? 0.6 + (1.12 - 0.6) * (t / 0.45) : 1.12 - 0.12 * ((t - 0.45) / 0.55); n.root.scale.setScalar(s); });
        alive();
      }
    } finally {
      if (gen === animGen) { animating = false; reconcile(view.board); setOverlays(view); }
    }
  }

  function sink(o, gen) {
    const mat = o.mesh.material.clone();
    mat.transparent = true; o.mesh.material = mat; o.ownMaterial = true;
    tween(300, (t) => { o.root.position.y = -0.45 * t * t; o.root.scale.setScalar(1 - 0.12 * t); mat.opacity = 1 - t; })
      .then(() => { if (gen === animGen) { transient.delete(o); removePiece(o); } })
      .catch(() => {});
  }

  function cancel() {
    animGen++;
    for (const tw of [...tweens]) if (tw.kind === 'piece') { tweens.delete(tw); tw.rej(new Error('iptal')); }
    for (const o of transient) removePiece(o);
    transient.clear();
    animating = false;
  }

  function update(v) {
    view = v;
    if (animating) { setOverlays({ ...v, selected: null, hints: [] }); return; }
    reconcile(v.board);
    setOverlays(v);
  }

  function resetView() {
    userMoved = false; host.classList.remove('touched');
    const p0 = camera.position.clone(), t0 = controls.target.clone();
    if (reduceMotion.matches) { goHome(); return; }
    tween(650, (t) => {
      const e = M.easeStep(t);
      camera.position.lerpVectors(p0, home.pos, e); controls.target.lerpVectors(t0, home.target, e);
      dirty = true;
    }, 'camera').catch(() => {});
  }

  /* ---------- dokunma: taşa ya da kareye ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  function pick(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const proxies = [...objs.values()].map((o) => o.proxy);
    const hits = ray.intersectObjects(proxies, false);
    if (hits.length) return hits[0].object.userData.piece.sq;
    if (ray.ray.intersectPlane(plane, hit)) return M.worldToSq(hit.x, hit.z);
    return -1;
  }
  const pointers = new Map();
  let tapStart = null;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, e);
    tapStart = pointers.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (!tapStart || e.type !== 'pointerup') { if (!pointers.size) tapStart = null; return; }
    const moved = Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y);
    const quick = performance.now() - tapStart.t < 700;
    tapStart = null;
    if (moved < (e.pointerType === 'mouse' ? 5 : 12) && quick) {
      const sq = pick(e.clientX, e.clientY);
      if (sq >= 0) onTap(sq);
    }
  };
  el.addEventListener('pointerup', endPointer);
  el.addEventListener('pointercancel', endPointer);

  // Fareyle üstüne gelinen kareyi hafifçe çerçevele (dokunabileceğin yerse)
  let hoverEvt = null;
  el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) { hoverEvt = e; dirty = true; } });
  el.addEventListener('pointerleave', () => { hoverEvt = null; hoverSq = -1; updateHover(); });
  function updateHover() {
    const v = view;
    const ok = hoverSq >= 0 && v && v.interactive && !animating &&
      ((v.board[hoverSq] && (v.board[hoverSq] === v.board[hoverSq].toLowerCase()) === (v.player === 'b')) || (v.hints || []).some((h) => h.to === hoverSq));
    hoverMark.visible = !!ok;
    if (ok) { const w = M.sqToWorld(hoverSq); hoverMark.position.set(w.x, 0, w.z); }
    el.style.cursor = ok ? 'pointer' : '';
    dirty = true;
  }

  /* ---------- çizim döngüsü: yalnız bir şey değişince çizer ---------- */
  renderer.setAnimationLoop((now) => {
    if (!host.isConnected || host.offsetParent === null) return; // envanter sekmesindeyken çizme
    if (hoverEvt) { const sq = pick(hoverEvt.clientX, hoverEvt.clientY); hoverEvt = null; if (sq !== hoverSq) { hoverSq = sq; updateHover(); } }
    runTweens(now);
    const lifting = stepLifts();
    const changed = controls.update();
    if (dirty || lifting || changed || tweens.size) { renderer.render(scene, camera); dirty = false; }
  });

  /* ---------- ekibin tahta modeli ---------- */
  async function loadCustomBoard(cfg) {
    try {
      const src = await loadModelScene(cfg.model);
      const model = src.clone(true);
      const s = 1 / (+cfg.squareSize || 1), o = cfg.origin || [0, 0, 0];
      const inner = new THREE.Group(); inner.add(model);
      inner.scale.setScalar(s);
      inner.position.set(-o[0] * s, -o[1] * s, -o[2] * s);
      const outer = new THREE.Group(); outer.add(inner); outer.rotation.y = deg(cfg.rotationY);
      const wood = woodMaterial(renderer);
      model.traverse((m) => {
        if (!m.isMesh) return;
        if (!m.geometry.attributes.normal) m.geometry = toCreasedNormals(m.geometry, Math.PI / 6);
        const mat = m.material;
        // malzemesi olmayan model (STEP'ten gelen): ahşap ver
        const plain = !mat || (mat.isMeshStandardMaterial && !mat.map && mat.metalness === 1 && mat.roughness === 1 && mat.color.getHex() === 0xffffff);
        if (plain) m.material = wood;
        m.castShadow = true; m.receiveShadow = true;
      });
      boardGroup.remove(slab.group);
      boardGroup.add(outer);
      dirty = true;
    } catch (e) { console.warn('Tahta modeli yüklenemedi, kodla çizilen tahta kalıyor:', cfg.model, e); }
  }

  return { update, animate, cancel, resetView, ready: teamReady, is3D: true };
}

/* ================= tahtanın kendisi: ceviz çerçeve, kakma kareler ================= */

async function waitFont() {
  if (!document.fonts || !document.fonts.load) return;
  try { await Promise.race([document.fonts.load('64px Marcellus'), new Promise((r) => setTimeout(r, 1500))]); } catch (e) { /* yedek yazı tipi */ }
}

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Ahşap damarı: dalgalı ince çizgiler, ara ara koyu halkalar
function grain(g, x, y, w, h, { base, lines, vertical, rnd, density = 1, wave = 1 }) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = base; g.fillRect(x, y, w, h);
  const across = vertical ? w : h, along = vertical ? h : w;
  const n = Math.round(across * 0.22 * density);
  const phase = rnd() * 10, amp = (2 + rnd() * 5) * wave;
  for (let k = 0; k < n; k++) {
    const c = lines[Math.floor(rnd() * lines.length)];
    g.strokeStyle = c; g.globalAlpha = 0.18 + rnd() * 0.5; g.lineWidth = 0.6 + rnd() * 2.2;
    const off = rnd() * across, f = 0.004 + rnd() * 0.01, local = rnd() * 3;
    g.beginPath();
    for (let s = 0; s <= along; s += 12) {
      const d = off + Math.sin(phase + s * f) * amp + Math.sin(local + s * 0.031) * amp * 0.3;
      const px = vertical ? x + d : x + s, py = vertical ? y + s : y + d;
      s === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();
}

function buildBoard(renderer) {
  const px = TEX / BOARD_W;                // birim başına piksel
  const P = (u) => (u + BOARD_W / 2) * px; // dünya x/z -> tuval
  const cv = document.createElement('canvas'); cv.width = cv.height = TEX;
  const g = cv.getContext('2d');
  const rnd = rng(1453);

  // ceviz çerçeve: kenara paralel damar
  const walnut = { base: '#3a2416', lines: ['#1d0f07', '#24140a', '#5a3a22', '#4a2e1a'] };
  grain(g, 0, 0, TEX, TEX, { ...walnut, vertical: false, rnd, density: 0.9 });
  grain(g, 0, 0, P(-4) - 1, TEX, { ...walnut, vertical: true, rnd, density: 0.9 });
  grain(g, P(4) + 1, 0, TEX - P(4), TEX, { ...walnut, vertical: true, rnd, density: 0.9 });

  // kareler: akçaağaç ve ceviz, her karede damar yönü değişir (kakma işi gibi)
  const maple = { base: '#d8c29b', lines: ['#b89a6e', '#c8ad84', '#e8d8b6', '#a98a5e'] };
  const darkW = { base: '#5b3a22', lines: ['#2e1b0e', '#3d2515', '#7a5232', '#4a2e1a'] };
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const x0 = P(f - 4), z0 = P(3 - r), s = px;
    const light = (f + r) % 2 === 1;
    grain(g, x0, z0, s, s, { ...(light ? maple : darkW), vertical: (f + r) % 2 === 0, rnd, density: light ? 0.8 : 1, wave: 0.7 });
    // karenin tonu hafifçe farklı: gerçek ahşap parçaları gibi
    g.fillStyle = `rgba(${light ? '120,80,30' : '20,10,0'},${rnd() * 0.08})`; g.fillRect(x0, z0, s, s);
  }
  // kareler arası ince kakma çizgisi
  g.strokeStyle = 'rgba(20,10,4,.55)'; g.lineWidth = 1.4;
  for (let k = 0; k <= 8; k++) {
    g.beginPath(); g.moveTo(P(-4), P(k - 4)); g.lineTo(P(4), P(k - 4)); g.stroke();
    g.beginPath(); g.moveTo(P(k - 4), P(-4)); g.lineTo(P(k - 4), P(4)); g.stroke();
  }
  // oyun alanının çevresinde abanoz şerit, biraz dışında fildişi (kemik) fitil
  g.strokeStyle = '#0c0705'; g.lineWidth = 0.05 * px;
  g.strokeRect(P(-4) - 0.025 * px, P(-4) - 0.025 * px, 8.05 * px, 8.05 * px);
  g.strokeStyle = '#d9cdb5'; g.lineWidth = 0.022 * px;
  g.strokeRect(P(-4.14), P(-4.14), 8.28 * px, 8.28 * px);

  // koordinatlar: siyah oynayan için okunur yönde (ters çevrilmiş), kemik kakma rengi
  g.fillStyle = 'rgba(232,222,200,.62)';
  g.font = `${Math.round(px * 0.26)}px Marcellus, 'Times New Roman', serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const label = (t, x, z) => { g.save(); g.translate(x, z); g.rotate(Math.PI); g.fillText(t, 0, 0); g.restore(); };
  const mid = (4 + FRAME / 2 + 0.07);
  for (let k = 0; k < 8; k++) {
    const file = 'abcdefgh'[k], cx = P(k - 3.5);
    label(file, cx, P(-mid)); label(file, cx, P(mid));
    const rank = String(k + 1), cz = P(3.5 - k);
    label(rank, P(-mid), cz); label(rank, P(mid), cz);
  }

  const top = new THREE.CanvasTexture(cv);
  top.colorSpace = THREE.SRGBColorSpace;
  top.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // kabartma: aynı resmin küçüğü (damar çizgileri ve kare kenarları hafif kabarık)
  const bcv = document.createElement('canvas'); bcv.width = bcv.height = 1024;
  bcv.getContext('2d').drawImage(cv, 0, 0, 1024, 1024);
  const bump = new THREE.CanvasTexture(bcv);

  const lacquer = { roughness: 0.48, clearcoat: 0.55, clearcoatRoughness: 0.28, metalness: 0 };
  const topMat = new THREE.MeshPhysicalMaterial({ map: top, bumpMap: bump, bumpScale: 0.35, ...lacquer });
  const side = woodMaterial(renderer);
  const bottom = new THREE.MeshStandardMaterial({ color: 0x120a06, roughness: 0.9 });
  // RoundedBoxGeometry yüz sırası: +x, -x, +y, -y, +z, -z
  const geo = new RoundedBoxGeometry(BOARD_W, BOARD_H, BOARD_W, 4, 0.045);
  const mesh = new THREE.Mesh(geo, [side, side, topMat, bottom, side, side]);
  mesh.position.y = -BOARD_H / 2;
  mesh.receiveShadow = true; mesh.castShadow = true;
  const grp = new THREE.Group(); grp.add(mesh);
  return { group: grp, half: BOARD_W / 2, height: BOARD_H, team: false };
}

/* ================= ekibin tahtası: çizimden üretilen doku, ince levha ================= */

function loadTexture(url) {
  return new THREE.TextureLoader().loadAsync(url);
}

// Üst yüz: ekibin çizimi (tools/tahta_doku.py ile düzleştirildi; üst kenar 8. sıra, sol kenar a sütunu).
// "bump" dokusu: R = kabartma (lazer oymaları çukur), G = pürüzlülük (siyah kareler cilalı, akçaağaç saten).
async function teamBoard(renderer, cfg) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const [map, surf] = await Promise.all([
    loadTexture(cfg.texture),
    cfg.bump ? loadTexture(cfg.bump).catch((e) => { console.warn('Tahta yüzey dokusu yüklenemedi:', cfg.bump, e); return null; }) : null,
  ]);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso;
  const top = new THREE.MeshPhysicalMaterial({ map, roughness: surf ? 1 : 0.5, metalness: 0, color: 0xeeeeee });
  if (surf) {
    surf.colorSpace = THREE.NoColorSpace; surf.anisotropy = aniso;
    Object.assign(top, { roughnessMap: surf, bumpMap: surf, bumpScale: 1.2 });
  }
  const edge = new THREE.MeshStandardMaterial({ map: edgeGrain(renderer), roughness: 0.62 });
  const bottom = new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 0.9 });
  // BoxGeometry yüz sırası: +x, -x, +y, -y, +z, -z. Üst yüzün UV'si: u = a→h (+X), v = 1 siyah tarafı (-Z): çizimle aynı yön.
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(8, TEAM_H, 8), [edge, edge, top, bottom, edge, edge]);
  mesh.position.y = -TEAM_H / 2;
  mesh.receiveShadow = true; mesh.castShadow = true;
  const grp = new THREE.Group(); grp.add(mesh);
  return { group: grp, half: 4, height: TEAM_H, team: true };
}

// Levhanın kenarı: açık renk ahşap, boyuna damar (çizimdeki gibi)
function edgeGrain(renderer) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 64;
  grain(cv.getContext('2d'), 0, 0, 1024, 64, { base: '#a9794a', lines: ['#8a5e36', '#c4935f', '#97693f', '#b98955'], vertical: false, rnd: rng(1923), density: 2.2, wave: 0.4 });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

// Tahtanın çevresinde zemine silik koordinatlar (siyah oynayan için okunur yönde)
function floorLabels(renderer) {
  const span = 10, px = 1024 / span;            // 10x10 birimlik alan, tahta ortada
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024;
  const g = cv.getContext('2d');
  const P = (u) => (u + span / 2) * px;
  g.fillStyle = 'rgba(236,226,204,1)';
  g.font = `${Math.round(px * 0.3)}px Marcellus, 'Times New Roman', serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const label = (t, x, z) => { g.save(); g.translate(x, z); g.rotate(Math.PI); g.fillText(t, 0, 0); g.restore(); };
  const out = 4.42;
  for (let k = 0; k < 8; k++) {
    const file = 'abcdefgh'[k], cx = P(k - 3.5);
    label(file, cx, P(-out)); label(file, cx, P(out));
    const rank = String(k + 1), cz = P(3.5 - k);
    label(rank, P(-out), cz); label(rank, P(out), cz);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const m = new THREE.Mesh(new THREE.PlaneGeometry(span, span), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.34, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

let woodCache = null;
function woodMaterial(renderer) {
  if (woodCache) return woodCache;
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  grain(cv.getContext('2d'), 0, 0, 512, 512, { base: '#33200f', lines: ['#1a0d05', '#24140a', '#55361f'], vertical: false, rnd: rng(1071), density: 1.2 });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  woodCache = new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  return woodCache;
}

function radialTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  gr.addColorStop(0, '#1c1712'); gr.addColorStop(0.28, '#0d0a08'); gr.addColorStop(0.6, '#000'); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(230,40,48,.95)'); gr.addColorStop(0.45, 'rgba(196,36,44,.45)'); gr.addColorStop(1, 'rgba(196,36,44,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Karenin ince çerçevesi (dış ve iç yarı genişlik)
function frameGeo(o = 0.5, i = 0.46) {
  const sh = new THREE.Shape();
  sh.moveTo(-o, -o); sh.lineTo(o, -o); sh.lineTo(o, o); sh.lineTo(-o, o); sh.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-i, -i); hole.lineTo(-i, i); hole.lineTo(i, i); hole.lineTo(i, -i); hole.closePath();
  sh.holes.push(hole);
  return new THREE.ShapeGeometry(sh);
}
