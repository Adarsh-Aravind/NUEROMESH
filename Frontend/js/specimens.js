// NeuroMesh specimens: procedural objects shared by every page.
// The landing page uses buildShell for the lifting print. Inner pages use
// mountPlate() for a single turning specimen in their header.
import * as THREE from 'three';

const TAU = Math.PI * 2;

/* --------------------------------------------------------------- shell -- */
// A conical spiral shell (Bourke's seashell surface) with growth ridges,
// spiral ribs and sienna banding. Returns a centred, unit-height geometry.
export function buildShell({ uSeg = 280, vSeg = 64 } = {}) {
  const U = 6 * Math.PI;
  const pos = [], col = [], idx = [];
  const bone = new THREE.Color('#EFE6D6');
  const sienna = new THREE.Color('#9B5A34');
  const umber = new THREE.Color('#4E3324');
  const lip = new THREE.Color('#F2C9B0');
  const c = new THREE.Color();

  for (let i = 0; i <= uSeg; i++) {
    const u = (i / uSeg) * U;
    const e6 = Math.exp(u / (6 * Math.PI));
    const e3 = Math.exp(u / (3 * Math.PI));
    for (let j = 0; j <= vSeg; j++) {
      const v = (j / vSeg) * TAU;
      const rib = 1 + 0.045 * Math.sin(v * 13) * Math.min(1, u / 4);
      const growth = 1 + 0.018 * Math.sin(u * 22);
      const k = Math.pow(Math.cos(v / 2), 2) * rib * growth;
      const x = 2 * (1 - e6) * Math.cos(u) * k;
      const y = 2 * (-1 + e6) * Math.sin(u) * k;
      const z = 1 - e3 - Math.sin(v) + e6 * Math.sin(v);
      // stand the shell upright: spiral axis becomes world Y
      pos.push(x, -z, y);

      // banding follows the growth spiral; the inner lip is blush
      const band = 0.5 + 0.5 * Math.sin(u * 3.1 + Math.sin(v * 2.0) * 0.8);
      const fleck = 0.5 + 0.5 * Math.sin(u * 17 + v * 5);
      const t = THREE.MathUtils.smoothstep(band, 0.55, 0.85) * 0.75 + fleck * 0.08;
      c.copy(bone).lerp(sienna, t);
      if (band > 0.93) c.lerp(umber, 0.45);
      const inner = THREE.MathUtils.smoothstep(Math.cos(v - Math.PI), 0.6, 1.0);
      const nearMouth = THREE.MathUtils.smoothstep(u / U, 0.82, 1.0);
      c.lerp(lip, inner * nearMouth * 0.8);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < uSeg; i++) {
    for (let j = 0; j < vSeg; j++) {
      const a = i * (vSeg + 1) + j, b = a + vSeg + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  normalise(g, 1);
  g.computeVertexNormals();
  return g;
}

/* ---------------------------------------------------------------- vase -- */
export function vaseProfile(steps = 48) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = 0.16 + 0.34 * Math.sin(Math.PI * Math.pow(t, 0.85)) * (1 - 0.35 * t)
      + 0.09 * Math.exp(-Math.pow((t - 0.93) / 0.05, 2)) + 0.05 * (t < 0.04 ? 1 - t / 0.04 : 0);
    pts.push(new THREE.Vector2(Math.max(0.02, r), t * 1.25));
  }
  return pts;
}
export function buildVase(segments = 72) {
  const g = new THREE.LatheGeometry(vaseProfile(), segments);
  normalise(g, 1);
  return g;
}

/* ------------------------------------------------------------- crystal -- */
export function buildCrystal(detail = 1, seed = 7) {
  const group = new THREE.Group();
  const rnd = mulberry(seed);
  const specs = [[0, 0, 0, 1, 0], [0.22, 0, 0.08, 0.7, 0.35], [-0.2, 0, -0.05, 0.62, -0.4], [0.05, 0, -0.22, 0.5, 0.2]];
  specs.forEach(([x, y, z, s, tilt]) => {
    const g = new THREE.CylinderGeometry(0.0, 0.13, 0.22, 6, 1); // tip
    const body = new THREE.CylinderGeometry(0.13, 0.13, 0.7, 6, 1);
    body.translate(0, 0.35, 0);
    g.translate(0, 0.81, 0);
    const merged = mergeSimple([body, g]);
    merged.scale(s, s, s);
    merged.rotateZ(tilt * 0.6 + (rnd() - 0.5) * 0.2);
    merged.rotateX((rnd() - 0.5) * 0.4);
    merged.translate(x, y, z);
    group.add(new THREE.Mesh(merged));
  });
  return group;
}

/* -------------------------------------------------------------- helpers -- */
export function normalise(g, height = 1) {
  g.computeBoundingBox();
  const b = g.boundingBox, size = new THREE.Vector3(), ctr = new THREE.Vector3();
  b.getSize(size); b.getCenter(ctr);
  g.translate(-ctr.x, -b.min.y, -ctr.z);
  const s = height / size.y;
  g.scale(s, s, s);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function mergeSimple(geos) {
  const pos = [];
  geos.forEach((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...ng.attributes.position.array);
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

export function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Soft contact shadow: a radial falloff baked once into a canvas.
let _shadowTex = null;
export function contactShadowTexture() {
  if (_shadowTex) return _shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(28,32,38,0.55)');
  g.addColorStop(0.45, 'rgba(28,32,38,0.22)');
  g.addColorStop(1, 'rgba(28,32,38,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  _shadowTex = new THREE.CanvasTexture(c);
  _shadowTex.colorSpace = THREE.SRGBColorSpace;
  return _shadowTex;
}
export function contactShadow(w, d, opacity = 1) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity })
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  return m;
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2')) || !!c.getContext('webgl');
  } catch (e) { return false; }
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const finePointer = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

/* --------------------------------------------- plate viewer (inner pages) -- */
// One specimen on a plaster plinth. Turns with scroll, can be dragged.
export function mountPlate(host, kind = 'vase') {
  if (!host || !webglAvailable()) { host && host.classList.add('plate__stage--static'); return; }
  const small = matchMedia('(max-width: 820px)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: !small, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  host.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, 1.25, 4.2);
  cam.lookAt(0, 0.62, 0);

  scene.add(new THREE.HemisphereLight(0xf4f6f2, 0x9a9c96, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2.5, 4, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfe6ff, 1.0); rim.position.set(-3, 2, -2); scene.add(rim);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 1.1), new THREE.MeshStandardMaterial({ color: 0xf3f3ef, roughness: 0.92 }));
  plinth.position.y = -0.25; scene.add(plinth);
  const sh = contactShadow(1.2, 1.2, 0.9); sh.position.y = 0.002; scene.add(sh);

  const pivot = new THREE.Group(); scene.add(pivot);
  let obj;
  if (kind === 'vase') {
    obj = new THREE.Mesh(buildVase(96), new THREE.MeshStandardMaterial({ color: 0x3a52c8, roughness: 0.28, metalness: 0.05 }));
    obj.scale.setScalar(1.05);
  } else if (kind === 'crystal') {
    obj = buildCrystal(1, 11);
    obj.traverse((m) => { if (m.isMesh) m.material = new THREE.MeshPhysicalMaterial({ color: 0xd9def2, roughness: 0.12, metalness: 0, transmission: 0.55, thickness: 0.4, ior: 1.5, flatShading: true }); });
    obj.scale.setScalar(1.15);
  } else {
    obj = new THREE.Mesh(buildShell({ uSeg: 200, vSeg: 48 }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }));
    obj.scale.setScalar(1.25);
  }
  pivot.add(obj);

  let drag = 0, dragV = 0, down = false, lastX = 0, visible = true;
  const el = renderer.domElement;
  el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', (e) => { down = true; lastX = e.clientX; });
  addEventListener('pointerup', () => { down = false; });
  addEventListener('pointermove', (e) => { if (!down) return; dragV = (e.clientX - lastX) * 0.01; drag += dragV; lastX = e.clientX; });

  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; }, { rootMargin: '100px' });
  io.observe(host);

  function size() {
    const r = host.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    cam.aspect = r.width / r.height; cam.updateProjectionMatrix();
  }
  new ResizeObserver(size).observe(host); size();

  const rm = reducedMotion();
  const clock = new THREE.Clock();
  (function loop() {
    requestAnimationFrame(loop);
    if (!visible) return;
    const t = clock.getElapsedTime();
    if (!down) { dragV *= 0.94; drag += dragV; }
    const sp = Math.min(1, scrollY / innerHeight);
    pivot.rotation.y = (rm ? 0.5 : t * 0.18) + sp * 1.4 + drag;
    renderer.render(scene, cam);
  })();
}
