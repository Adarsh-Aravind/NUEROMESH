// The Specimen Hall: one fixed WebGL world, driven by scroll.
// Contract (continuous-world grammar): one fixed stage, one spacer, copy in a
// fixed layer with windows against the whole track, damped playhead, a map nav.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  buildShell, buildVase, buildCrystal, contactShadow, webglAvailable,
  reducedMotion, finePointer, mulberry,
} from './specimens.js';

const html = document.documentElement;
const RM = reducedMotion();
const FINE = finePointer();
// ?still: playhead follows scroll exactly (for screenshot verification only)
const STILL = new URLSearchParams(location.search).has('still');
const LOW = matchMedia('(max-width: 820px), (pointer: coarse)').matches;

/* ------------------------------------------------------------- the track -- */
const LEGS = [
  { id: 'entrance', w: 1.0, hold: 0.0 },
  { id: 'workshop', w: 1.4, hold: 1.75 },
  { id: 'dark', w: 0.9, hold: 2.95 },
  { id: 'specimen', w: 3.2, hold: 3.62 },
  { id: 'inputs', w: 1.6, hold: 7.35 },
  { id: 'glass', w: 1.2, hold: 9.3 },
];
let acc = 0;
LEGS.forEach((l) => { l.start = acc; acc += l.w; });
const TOTAL = acc; // 9.3 viewport-heights of travel
const PEAK0 = LEGS[3].start, PEAKW = LEGS[3].w;
const tp = (P) => PEAK0 + P * PEAKW; // peak-progress → track

const spacer = document.querySelector('[data-spacer]');
const wins = [...document.querySelectorAll('[data-win]')].map((el) => {
  const [a, b, r] = el.dataset.win.split(/\s+/).map(Number);
  return { el, a, b, r: isNaN(r) ? 0.26 : r, o: -1 };
});
const rooms = [...document.querySelectorAll('[data-room]')];
const roomName = document.querySelector('[data-room-name]');
const planDot = document.querySelector('[data-plan-dot]');
const planRay = document.querySelector('[data-plan-ray]');

function layout() {
  const h = innerHeight || document.documentElement.clientHeight || 800;
  if (spacer) spacer.style.height = Math.round((TOTAL + 1) * h) + 'px';
}
layout();
addEventListener('resize', layout);
addEventListener('load', () => dispatchEvent(new Event('resize')));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => dispatchEvent(new Event('resize')));

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sss = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

let target = 0, t = 0;
const readScroll = () => { target = Math.min(TOTAL, Math.max(0, scrollY / (innerHeight || 1))); };
addEventListener('scroll', readScroll, { passive: true });
readScroll(); t = target;

/* -------------------------------------------------------- copy windows -- */
function updateCopy(tt) {
  for (const w of wins) {
    const span = w.b - w.a;
    let o = clamp01((tt - w.a) / w.r) * clamp01((w.b - tt) / w.r);
    if (html.classList.contains('no-gl')) o = 1;
    if (Math.abs(o - w.o) < 0.002) continue;
    w.o = o;
    const y = RM ? 0 : 2 - 4 * clamp01((tt - w.a) / span); // ≤ 4vh across the window
    w.el.style.opacity = o.toFixed(3);
    w.el.style.transform = `translate3d(0, ${y.toFixed(2)}vh, 0)`;
    w.el.style.visibility = o < 0.02 ? 'hidden' : 'visible';
    w.el.style.pointerEvents = o > 0.5 ? 'auto' : 'none';
  }
}

/* ------------------------------------------------------------ the rooms -- */
let currentLeg = -1;
function legAt(tt) {
  for (let i = LEGS.length - 1; i >= 0; i--) if (tt >= LEGS[i].start - 0.001) return i;
  return 0;
}
function updateRoom(tt) {
  const i = legAt(tt);
  if (i === currentLeg) return;
  currentLeg = i;
  rooms.forEach((a) => a.setAttribute('aria-current', String(+a.dataset.room === i)));
  if (roomName) roomName.textContent = rooms.find((a) => +a.dataset.room === i)?.dataset.name || '';
  dispatchEvent(new CustomEvent('hall:waypoint', { detail: { index: i, id: LEGS[i].id } }));
}
rooms.forEach((a) => a.addEventListener('click', (e) => {
  if (html.classList.contains('no-gl')) { document.querySelector('.guide')?.setAttribute('data-open', 'false'); return; }
  e.preventDefault();
  const leg = LEGS[+a.dataset.room];
  scrollTo({ top: leg.hold * innerHeight + 2, behavior: RM ? 'auto' : 'smooth' });
  document.querySelector('.guide')?.setAttribute('data-open', 'false');
}));
document.querySelectorAll('[data-jump]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  scrollTo({ top: LEGS[+a.dataset.jump].hold * innerHeight + 2, behavior: RM ? 'auto' : 'smooth' });
}));
const planBtn = document.querySelector('[data-plan-toggle]');
planBtn?.addEventListener('click', () => {
  const g = document.querySelector('.guide');
  const open = g.getAttribute('data-open') === 'true';
  g.setAttribute('data-open', String(!open));
  planBtn.setAttribute('aria-expanded', String(!open));
});

updateCopy(t); updateRoom(t);

/* ---------------------------------------------------------- the world -- */
if (!webglAvailable()) {
  html.classList.add('no-gl');
  updateCopy(t);
} else {
  try { buildWorld(); } catch (err) {
    console.error(err);
    html.classList.add('no-gl');
    updateCopy(t);
  }
}

function buildWorld() {
  const canvas = document.getElementById('world');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 1.75));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.localClippingEnabled = true;

  const PAPER = new THREE.Color('#E6E7E2');
  const DIM = new THREE.Color('#7E807B');
  const COBALT = new THREE.Color('#2340C4');
  const INK = new THREE.Color('#16181B');

  const scene = new THREE.Scene();
  scene.background = PAPER.clone();
  scene.fog = new THREE.Fog(PAPER.clone(), 15, 46);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 80);

  /* lights */
  const hemi = new THREE.HemisphereLight(0xf3f5f1, 0xa6a8a2, 1.25);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(4, 9, 6);
  scene.add(key);
  const spot = new THREE.SpotLight(0xfff6ea, 0, 14, 0.36, 0.65, 1.4);
  spot.position.set(0, 4.6, -10.6);
  scene.add(spot, spot.target);

  /* ----------------------------------------------------------- the hall -- */
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe1e2dc, roughness: 1 });
  const plaster = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.93 });
  const inkMat = new THREE.MeshStandardMaterial({ color: 0x24272c, roughness: 0.55, metalness: 0.3 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 30), new THREE.MeshStandardMaterial({ color: 0xd9dad4, roughness: 0.82, map: terrazzo() }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -1);
  scene.add(floor);

  const wallGeo = new THREE.PlaneGeometry(30, 5);
  const lw = new THREE.Mesh(wallGeo, wallMat); lw.rotation.y = Math.PI / 2; lw.position.set(-4.6, 2.5, -1); scene.add(lw);
  const rw = new THREE.Mesh(wallGeo, wallMat); rw.rotation.y = -Math.PI / 2; rw.position.set(4.6, 2.5, -1); scene.add(rw);
  const bw = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 5), wallMat); bw.position.set(0, 2.5, -14.25); scene.add(bw);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 30), new THREE.MeshStandardMaterial({ color: 0xd6d8d2, roughness: 1, emissive: 0x9fa19b, emissiveIntensity: 0.55 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 4.6, -1); scene.add(ceil);
  const slitMat = new THREE.MeshBasicMaterial({ color: 0xfbfbf8 });
  for (let z = 7; z > -14; z -= 3.4) {
    const sl = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.5), slitMat); sl.rotation.x = Math.PI / 2; sl.position.set(0, 4.59, z); scene.add(sl);
  }
  // skirting: a thin ink line where wall meets floor
  const skirt = new THREE.MeshStandardMaterial({ color: 0xb9bbb5, roughness: 0.9 });
  [[-4.58, 0, Math.PI / 2], [4.58, 0, -Math.PI / 2]].forEach(([x, , r]) => {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(30, 0.12), skirt); s.rotation.y = r; s.position.set(x, 0.06, -1); scene.add(s);
  });

  function plinth(x, z, w = 0.8, h = 1.0, d = 0.8) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), plaster);
    m.position.set(x, h / 2, z);
    scene.add(m);
    const s = contactShadow(w * 1.9, d * 1.9, 0.75); s.position.set(x, 0.003, z); scene.add(s);
    return m;
  }

  function dome(x, y, z, r = 0.42, h = 0.6) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0, envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48, 1, true), mat); cyl.position.y = h / 2;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat); cap.position.y = h;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.04, r + 0.05, 0.05, 48), inkMat); base.position.y = 0.025;
    g.add(cyl, cap, base);
    g.position.set(x, y, z);
    scene.add(g);
    return g;
  }

  // Entrance: rope barrier in the near foreground (the nearest plane)
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x1e2f8f, roughness: 0.75 });
  [[2.6, 5.2], [0.85, 5.75]].forEach(([x, z]) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 16), inkMat); post.position.set(x, 0.475, z); scene.add(post);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), inkMat); top.position.set(x, 0.97, z); scene.add(top);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 24), inkMat); base.position.set(x, 0.02, z); scene.add(base);
    const s = contactShadow(0.6, 0.6, 0.7); s.position.set(x, 0.003, z); scene.add(s);
  });
  const ropeCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(2.6, 0.93, 5.2), new THREE.Vector3(1.72, 0.62, 5.48), new THREE.Vector3(0.85, 0.93, 5.75));
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 32, 0.022, 10), ropeMat));

  // Collection plinths along the hall
  plinth(-2.7, 1.6, 0.8, 1.05, 0.8);
  dome(-2.7, 1.05, 1.6, 0.36, 0.55);
  const crystal = buildCrystal(1, 5);
  crystal.traverse((m) => { if (m.isMesh) m.material = new THREE.MeshStandardMaterial({ color: 0xc9cfe6, roughness: 0.18, metalness: 0.1, flatShading: true, envMapIntensity: 1.6 }); });
  crystal.scale.setScalar(0.42); crystal.position.set(-2.7, 1.06, 1.6); scene.add(crystal);

  plinth(-2.6, -3.6, 0.75, 1.1, 0.75);
  const vaseSolid = new THREE.Mesh(buildVase(72), new THREE.MeshStandardMaterial({ color: 0x2a3b93, roughness: 0.3, envMapIntensity: 1.4 }));
  vaseSolid.scale.setScalar(0.62); vaseSolid.position.set(-2.6, 1.1, -3.6); scene.add(vaseSolid);

  plinth(2.7, -4.8, 0.7, 0.9, 0.7);
  const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 4), new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.95, flatShading: false }));
  roughen(stone.geometry, 0.035, 3);
  stone.position.set(2.7, 1.1, -4.8); scene.add(stone);

  // Workshop: the vase being drawn by hand, edge by edge, never finished
  const bench = plinth(2.75, 0.3, 1.1, 0.92, 0.85);
  const wireGeo = ringWire(vaseLow(), 28);
  const wireCount = wireGeo.attributes.position.count;
  const wire = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.8 }));
  const wireScale = 0.75 / 1.25;
  wire.scale.setScalar(wireScale);
  wire.position.set(2.75, 0.92, 0.3);
  scene.add(wire);
  const nib = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshBasicMaterial({ color: COBALT }));
  scene.add(nib);
  // a few loose vertices waiting to be placed
  const loose = new THREE.Points(new THREE.BufferGeometry().setFromPoints(
    Array.from({ length: 22 }, (_, i) => new THREE.Vector3(3.0 + (i % 6) * 0.06, 0.93, 0.45 + Math.floor(i / 6) * 0.08))
  ), new THREE.PointsMaterial({ color: INK, size: 0.018 }));
  scene.add(loose);

  /* ------------------------------------------------- the frame + print -- */
  const FRAME = new THREE.Vector3(0, 1.78, -14.2);
  const Wf = 1.04, Hf = 1.3;      // photo frustum in shell units
  const PW = 512, PH = 640;
  const S0 = 0.82;                 // shell units → metres on the wall
  const printW = Wf * S0, printH = Hf * S0;

  const frame = new THREE.Group();
  frame.position.copy(FRAME);
  const walnut = new THREE.MeshStandardMaterial({ color: 0x2a2421, roughness: 0.6 });
  const fw = printW + 0.36, fh = printH + 0.36, bar = 0.05;
  [[0, fh / 2, fw, bar], [0, -fh / 2, fw, bar], [fw / 2, 0, bar, fh + bar], [-fw / 2, 0, bar, fh + bar]].forEach(([x, y, w, h]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), walnut); b.position.set(x, y, 0.03); frame.add(b);
  });
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(fw - bar, fh - bar), new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.95 }));
  mat.position.z = 0.012; frame.add(mat);
  scene.add(frame);
  const frameShadow = new THREE.Mesh(new THREE.PlaneGeometry(fw + 0.5, fh + 0.5), new THREE.MeshBasicMaterial({ map: (contactShadow(1, 1).material.map), transparent: true, opacity: 0.35, depthWrite: false }));
  frameShadow.position.set(FRAME.x + 0.06, FRAME.y - 0.08, FRAME.z + 0.004); scene.add(frameShadow);

  // Render the specimen photograph: a real render of the real shell.
  const shellGeo = buildShell(LOW ? { uSeg: 220, vSeg: 52 } : { uSeg: 300, vSeg: 72 });
  shellGeo.computeBoundingBox();
  const zMin = shellGeo.boundingBox.min.z - 0.01, zMax = shellGeo.boundingBox.max.z + 0.01;

  const studio = new THREE.Scene();
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(Wf * 1.2, Hf * 1.2), new THREE.MeshBasicMaterial({ map: studioPaper() }));
  backdrop.position.set(0, 0.5, zMin - 0.3);
  studio.add(backdrop);
  studio.add(new THREE.HemisphereLight(0xffffff, 0x8c877c, 0.9));
  const sk = new THREE.DirectionalLight(0xfff4e6, 1.7); sk.position.set(-1.2, 2.2, 2); studio.add(sk);
  const sf = new THREE.DirectionalLight(0xdfe6ff, 0.45); sf.position.set(1.5, 0.2, 1); studio.add(sf);
  const studioShell = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
  studio.add(studioShell);
  const photoCam = new THREE.OrthographicCamera(-Wf / 2, Wf / 2, 0.5 + Hf / 2, 0.5 - Hf / 2, 0.01, 10);
  photoCam.position.set(0, 0, 4);

  const rt = new THREE.WebGLRenderTarget(PW, PH, { samples: 4 });
  renderer.setRenderTarget(rt);
  renderer.render(studio, photoCam);
  const rtRead = new THREE.WebGLRenderTarget(PW, PH);
  renderer.setRenderTarget(rtRead);
  renderer.render(studio, photoCam);
  const photoPx = new Uint8Array(PW * PH * 4);
  renderer.readRenderTargetPixels(rtRead, 0, 0, PW, PH, photoPx);

  // depth pass (nearest surface z per pixel, 16 bit across two channels)
  const depthMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { zmin: { value: zMin }, zmax: { value: zMax } },
    vertexShader: 'varying float vz; void main(){ vz = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform float zmin, zmax; varying float vz; void main(){ float d = clamp((vz - zmin)/(zmax - zmin), 0., 1.); float hi = floor(d*255.)/255.; gl_FragColor = vec4(hi, fract(d*255.), 0., 1.); }',
  });
  backdrop.visible = false;
  studio.overrideMaterial = depthMat;
  studio.background = new THREE.Color(0, 0, 0);
  renderer.render(studio, photoCam);
  const depthPx = new Uint8Array(PW * PH * 4);
  renderer.readRenderTargetPixels(rtRead, 0, 0, PW, PH, depthPx);
  renderer.setRenderTarget(null);
  studio.overrideMaterial = null;

  const printTex = rt.texture;
  const print = new THREE.Mesh(new THREE.PlaneGeometry(printW, printH), new THREE.MeshBasicMaterial({ map: printTex, toneMapped: false, transparent: true }));
  print.position.set(0, 0, 0.03);
  frame.add(print);

  /* ---------------------------------------------- the lifting specimen -- */
  const specimen = new THREE.Group();
  scene.add(specimen);
  const restPos = new THREE.Vector3(FRAME.x, FRAME.y - S0 * 0.5, FRAME.z + 0.034);

  const scanPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), -100);
  const solid = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, side: THREE.DoubleSide, clippingPlanes: [scanPlane], envMapIntensity: 0.9 }));
  specimen.add(solid);

  // sample the surface; each sample is a pixel of the print with a true depth
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(shellGeo)).build();
  const N = LOW ? 22000 : 52000;
  const vis = { p: [], c: [], r: [] }, hid = { p: [], c: [], r: [] };
  const v = new THREE.Vector3();
  const rnd = mulberry(14);
  for (let i = 0; i < N; i++) {
    sampler.sample(v);
    const u = (v.x + Wf / 2) / Wf, w = (v.y - (0.5 - Hf / 2)) / Hf;
    const px = Math.min(PW - 1, Math.max(0, Math.floor(u * PW)));
    const py = Math.min(PH - 1, Math.max(0, Math.floor(w * PH)));
    const k = (py * PW + px) * 4;
    const d = depthPx[k] / 255 + depthPx[k + 1] / 65025;
    const zs = zMin + d * (zMax - zMin);
    const seen = v.z >= zs - 0.018;
    const bucket = seen ? vis : hid;
    bucket.p.push(v.x, v.y, v.z);
    bucket.c.push(photoPx[k] / 255, photoPx[k + 1] / 255, photoPx[k + 2] / 255);
    bucket.r.push(rnd());
  }

  const pr = renderer.getPixelRatio();
  const pointUniforms = {
    uLift: { value: 0 }, uInfer: { value: 0 }, uAlpha: { value: 0 }, uScanY: { value: -100 },
    uSize: { value: 1 }, uInk: { value: COBALT.clone() },
  };
  const pointVert = `
    uniform float uLift, uInfer, uAlpha, uSize;
    attribute float aRand; attribute float aVis;
    varying vec3 vCol; varying float vA; varying float vWy;
    void main(){
      float lp = clamp(uLift * 1.55 - (1.0 - position.y) * 0.55 - aRand * 0.06, 0.0, 1.0);
      lp = lp * lp * (3.0 - 2.0 * lp);
      vec3 p = vec3(position.xy, position.z * lp);
      p.z += sin(lp * 3.14159) * 0.05 * (aRand - 0.35);
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWy = wp.y;
      vec4 mv = viewMatrix * wp;
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uSize / -mv.z;
      vCol = color;
      vA = uAlpha * mix(uInfer * smoothstep(0.35, 1.0, lp), 1.0, aVis);
    }`;
  const pointFrag = `
    uniform float uScanY; uniform vec3 uInk; uniform float uInfer;
    varying vec3 vCol; varying float vA; varying float vWy;
    void main(){
      if (vWy < uScanY) discard;
      vec2 c = gl_PointCoord - 0.5;
      if (dot(c, c) > 0.25) discard;
      if (vA < 0.01) discard;
      gl_FragColor = vec4(vCol, vA);
      #include <colorspace_fragment>
    }`;
  function makePoints(b, seen) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    const cols = seen ? b.c : b.p.map((_, i) => [COBALT.r, COBALT.g, COBALT.b][i % 3]);
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setAttribute('aRand', new THREE.Float32BufferAttribute(b.r, 1));
    g.setAttribute('aVis', new THREE.Float32BufferAttribute(new Array(b.r.length).fill(seen ? 1 : 0), 1));
    const m = new THREE.ShaderMaterial({
      uniforms: pointUniforms, vertexShader: pointVert, fragmentShader: pointFrag,
      vertexColors: true, transparent: !seen, depthWrite: seen, toneMapped: false,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    return pts;
  }
  const visPts = makePoints(vis, true), hidPts = makePoints(hid, false);
  specimen.add(visPts, hidPts);

  // the scan ring: a drawn cobalt line at the reveal height
  const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
    Array.from({ length: 96 }, (_, i) => new THREE.Vector3(Math.cos(i / 96 * Math.PI * 2) * 0.62, 0, Math.sin(i / 96 * Math.PI * 2) * 0.62))
  ), new THREE.LineBasicMaterial({ color: COBALT, transparent: true, opacity: 0 }));
  scene.add(ring);

  // the shell's plinth waits in front of the frame from the start
  const SHELL_PLINTH = new THREE.Vector3(0, 1.0, -12.35);
  plinth(SHELL_PLINTH.x, SHELL_PLINTH.z, 0.9, 1.0, 0.9);
  const shellShadow = contactShadow(0.9, 0.9, 0); shellShadow.position.set(SHELL_PLINTH.x, 1.003, SHELL_PLINTH.z); scene.add(shellShadow);
  // a thin specimen mount, so the shell is held rather than balanced on its tip
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 8), inkMat);
  mount.position.set(SHELL_PLINTH.x, 1.15, SHELL_PLINTH.z); scene.add(mount);
  const glass = dome(SHELL_PLINTH.x, 4, SHELL_PLINTH.z, 0.4, 0.78);

  /* ------------------------------------------------- the three ways in -- */
  const exhibits = [
    { z: -7.9, tex: printTex, linear: true, w: 0.36, h: 0.45 },
    { z: -9.35, tex: promptCard(), w: 0.5, h: 0.35 },
    { z: -10.8, tex: filmStrip(photoPx, PW, PH), w: 0.62, h: 0.26 },
  ];
  exhibits.forEach((ex) => {
    plinth(-3.15, ex.z, 0.62, 0.95, 0.62);
    const board = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(ex.w + 0.06, ex.h + 0.06, 0.025), walnut);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(ex.w, ex.h), new THREE.MeshBasicMaterial({ map: ex.tex, toneMapped: !!ex.linear ? false : true }));
    face.position.z = 0.014;
    board.add(back, face);
    board.position.set(-3.15, 0.95 + ex.h / 2 + 0.06, ex.z);
    board.rotation.set(-0.16, Math.PI / 2, 0, 'YXZ');
    scene.add(board);
  });

  /* --------------------------------------------------------- the camera -- */
  const K = [
    [0.0, [-2.2, 1.62, 8.4], [-2.0, 1.5, -12]],
    [0.45, [-2.05, 1.6, 7.6], [-1.85, 1.5, -12]],
    [LEGS[1].hold - 0.15, [0.1, 1.55, 3.6], [2.0, 1.12, 0.6]],
    [LEGS[1].hold + 0.45, [0.35, 1.5, 3.25], [2.1, 1.1, 0.55]],
    [LEGS[2].hold, [0, 1.7, -5.8], [0, 1.76, -14]],
    [PEAK0, [0, 1.72, -7.1], [0, 1.78, -14]],
    [tp(0.14), [0, 1.78, -10.0], [0, 1.78, -14]],
    [tp(0.42), [0.55, 1.8, -10.35], [0, 1.74, -13.4]],
    [tp(0.66), [1.4, 1.9, -10.35], [0, 1.68, -13.1]],
    [tp(0.88), [1.25, 1.72, -9.9], [-0.4, 1.4, -12.7], [0.6, 1.75, -9.6], [0, 1.45, -12.6]],
    [tp(1.0), [1.55, 1.68, -9.35], [-0.95, 1.3, -12.45], [0.55, 1.72, -9.3], [0, 1.38, -12.4]],
    [6.88, [1.5, 1.67, -9.3], [-0.95, 1.3, -12.45], [0.5, 1.71, -9.25], [0, 1.38, -12.4]],
    [LEGS[4].hold - 0.1, [0.55, 1.52, -8.6], [-3.15, 1.2, -9.4], [1.9, 1.7, -9.35], [-3.15, 1.1, -9.35]],
    [LEGS[4].hold + 0.45, [0.4, 1.52, -8.75], [-3.15, 1.2, -9.5], [1.85, 1.68, -9.4], [-3.15, 1.1, -9.4]],
    [LEGS[5].start + 0.65, [-1.35, 1.52, -8.85], [1.25, 1.22, -12.6], [-0.45, 1.62, -8.75], [0.05, 1.25, -12.35]],
    [TOTAL, [-1.2, 1.48, -9.1], [1.25, 1.2, -12.6], [-0.4, 1.6, -8.95], [0.05, 1.25, -12.35]],
  ];
  let PORTRAIT = innerWidth / innerHeight < 0.9;
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function camAt(tt) {
    let i = 0;
    while (i < K.length - 2 && tt > K[i + 1][0]) i++;
    const A = K[i], B = K[i + 1];
    const ta = A[0], tb = B[0];
    const pa = (PORTRAIT && A[3]) || A[1], la = (PORTRAIT && A[4]) || A[2];
    const pb = (PORTRAIT && B[3]) || B[1], lb = (PORTRAIT && B[4]) || B[2];
    const f = sss(clamp01((tt - ta) / (tb - ta)));
    camPos.set(...pa).lerp(_a.set(...pb), f);
    camLook.set(...la).lerp(_b.set(...lb), f);
  }

  // Reduced motion: the camera holds each room and the specimen steps through
  // its states. Opacity carries the change, nothing travels.
  function rmTrack(tt) {
    const i = legAt(tt);
    if (i === 4 && tt < LEGS[4].start + 0.45) return tp(1.0); // still reading the object line
    if (i !== 3) return [0.0, LEGS[1].hold, LEGS[2].hold, 0, LEGS[4].hold, TOTAL][i];
    const P = (tt - PEAK0) / PEAKW;
    const steps = [0.0, 0.3, 0.56, 0.8, 1.0];
    const q = P < 0.14 ? 0 : P < 0.42 ? 1 : P < 0.66 ? 2 : P < 0.86 ? 3 : 4;
    return tp(steps[q]);
  }

  /* ---------------------------------------------------------- pointer -- */
  let mx = 0, my = 0, lx = 0, ly = 0;
  if (FINE && !RM) {
    addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; dirty = 2; }, { passive: true });
  }

  /* ------------------------------------------------------------ resize -- */
  function resize() {
    const w = innerWidth, h = innerHeight, a = w / h;
    PORTRAIT = a < 0.9;
    renderer.setSize(w, h, false);
    camera.aspect = a;
    camera.fov = a >= 1.25 ? 40 : Math.min(64, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(20)) * 1.25 / a)));
    // Desktop: subject sits right of the copy column. Phone: subject rides high.
    if (a >= 1.0) camera.setViewOffset(w, h, -w * 0.09, 0, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.13, w, h);
    camera.updateProjectionMatrix();
    pointUniforms.uSize.value = (LOW ? 7.2 : 6.0) * pr * (h / 900) * (40 / camera.fov) * (LOW ? 1 : Math.sqrt(52000 / N));
    dirty = 2;
  }
  let dirty = 2;
  addEventListener('resize', resize);
  resize();

  /* ------------------------------------------------------------- frame -- */
  const clock = new THREE.Clock();
  let lastT = -1;
  const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3();

  let lastEnv = -1;
  function apply(tt) {
    const P = (tt - PEAK0) / PEAKW;

    // light: the hall lowers its lights for the frame, then comes back up
    const D = ss(2.3, 2.95, tt) * (1 - ss(tp(0.6), tp(0.92), tt));
    hemi.intensity = 1.25 * (1 - 0.78 * D);
    key.intensity = 1.5 * (1 - 0.92 * D);
    spot.intensity = 34 * D + 8 * ss(tp(0.86), TOTAL, tt);
    spot.target.position.lerpVectors(FRAME, SHELL_PLINTH, ss(tp(0.8), tp(1.0), tt));
    spot.position.set(0, 4.6, lerp(-10.6, -9.6, ss(tp(0.8), tp(1.0), tt)));
    const env = 1 - 0.82 * D;
    if (env !== lastEnv) { lastEnv = env; scene.traverse((o) => { if (o.material && o.material.isMeshStandardMaterial) { o.material.userData.env ??= o.material.envMapIntensity; o.material.envMapIntensity = o.material.userData.env * env; } }); }
    scene.background.copy(PAPER).lerp(DIM, D);
    scene.fog.color.copy(scene.background);
    html.style.setProperty('--dim', D.toFixed(3));

    // workshop: edges arrive with the hand, and it stops at sixty per cent
    const W = ss(LEGS[1].start - 0.2, LEGS[2].start + 0.2, tt) * 0.6 + 0.02;
    const cnt = Math.floor(W * wireCount / 2) * 2;
    wire.geometry.setDrawRange(0, cnt);
    const nv = new THREE.Vector3().fromBufferAttribute(wireGeo.attributes.position, Math.max(0, cnt - 1));
    nib.position.copy(wire.localToWorld(nv));

    // the specimen
    const L = ss(0.12, 0.42, P);
    const inf = ss(0.44, 0.62, P);
    const S = ss(0.66, 0.86, P);
    const Dn = ss(0.86, 1.0, P);
    const yaw = 0.4 * ss(0.14, 0.42, P) + (Math.PI - 0.4) * ss(0.42, 0.66, P) + (Math.PI + 0.5) * ss(0.66, 0.97, P);
    const out = ss(0.14, 0.5, P) * 0.95;
    const scale = lerp(S0, 0.64, Dn);
    specimen.scale.setScalar(scale);
    specimen.rotation.y = yaw;
    specimen.position.set(
      lerp(restPos.x, SHELL_PLINTH.x, Dn),
      lerp(restPos.y + out * 0.05, SHELL_PLINTH.y + 0.11, Dn),
      lerp(restPos.z + out, SHELL_PLINTH.z, Dn)
    );
    const live = P > 0.115;
    print.material.opacity = 1 - ss(0.12, 0.15, P);
    print.visible = print.material.opacity > 0.001;
    pointUniforms.uAlpha.value = ss(0.115, 0.14, P);
    pointUniforms.uLift.value = L;
    pointUniforms.uInfer.value = inf;
    visPts.visible = hidPts.visible = live && S < 0.999;
    solid.visible = S > 0.001;
    const scanY = specimen.position.y + scale * (-0.02 + 1.06 * S);
    scanPlane.constant = S >= 0.999 ? 100 : scanY;
    pointUniforms.uScanY.value = S > 0.001 ? scanY : -100;
    ring.visible = S > 0.001 && S < 0.999;
    ring.material.opacity = Math.sin(S * Math.PI) * 0.9;
    ring.position.set(specimen.position.x, scanY, specimen.position.z);
    ring.scale.setScalar(scale * (0.55 + 0.45 * Math.sin(Math.min(1, S * 1.2) * Math.PI)));
    shellShadow.material.opacity = Dn * 0.8;
    mount.visible = Dn > 0.98;

    // the glass comes down over it at the end
    const G = ss(LEGS[4].start + 0.9, LEGS[5].start + 0.5, tt);
    glass.position.y = lerp(3.4, SHELL_PLINTH.y, G);
    glass.visible = G > 0.001;
  }

  function tick() {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, clock.getDelta());
    const k = 1 - Math.pow(1 - 0.12, dt * 60);
    if (RM || STILL) t = target; else t += (target - t) * k;
    if (Math.abs(target - t) < 0.0004) t = target;
    lx += (mx - lx) * k; ly += (my - ly) * k;

    const moving = t !== lastT || Math.abs(mx - lx) > 0.0005 || Math.abs(my - ly) > 0.0005;
    if (!moving && dirty <= 0) return;
    dirty--;
    lastT = t;

    const tt = RM ? rmTrack(t) : t;
    apply(tt);
    camAt(tt);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (FINE && !RM) {
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      camera.position.addScaledVector(right, lx * 0.22).addScaledVector(up, -ly * 0.1);
      camera.lookAt(camLook);
    }
    updateCopy(t);
    updateRoom(t);
    updatePlan();
    renderer.render(scene, camera);
  }

  // floor plan: world x∈[-4.6,4.6] → 8..72, z∈[9,-14.3] → 196..8
  const _dir = new THREE.Vector3();
  function updatePlan() {
    if (!planDot) return;
    const sx = 40 + (camera.position.x / 4.6) * 32;
    const sy = 196 - ((9 - camera.position.z) / 23.3) * 188;
    planDot.setAttribute('cx', sx.toFixed(1));
    planDot.setAttribute('cy', sy.toFixed(1));
    camera.getWorldDirection(_dir);
    const len = Math.hypot(_dir.x, _dir.z) || 1;
    planRay.setAttribute('x1', sx.toFixed(1)); planRay.setAttribute('y1', sy.toFixed(1));
    planRay.setAttribute('x2', (sx + (_dir.x / len) * 16).toFixed(1));
    planRay.setAttribute('y2', (sy + (_dir.z / len) * 16).toFixed(1));
  }

  html.classList.add('gl-ready');
  tick();
}

/* ------------------------------------------------------------ textures -- */
function vaseLow() {
  const pts = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const r = 0.16 + 0.34 * Math.sin(Math.PI * Math.pow(t, 0.85)) * (1 - 0.35 * t) + 0.09 * Math.exp(-Math.pow((t - 0.93) / 0.06, 2));
    pts.push(new THREE.Vector2(r, t * 1.25));
  }
  return pts;
}

// Lines ordered bottom-up: each ring, then the verticals to the next ring,
// so a partial draw range reads as a vase being built upward.
function ringWire(profile, seg) {
  const out = [];
  const at = (p, k) => { const a = (k / seg) * Math.PI * 2; return [p.x * Math.cos(a), p.y, p.x * Math.sin(a)]; };
  for (let i = 0; i < profile.length; i++) {
    for (let k = 0; k < seg; k++) out.push(...at(profile[i], k), ...at(profile[i], k + 1));
    if (i < profile.length - 1) for (let k = 0; k < seg; k++) out.push(...at(profile[i], k), ...at(profile[i + 1], k));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

function roughen(g, amt, seed) {
  const r = mulberry(seed), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 21 + seed) * Math.sin(v.y * 17) * Math.sin(v.z * 19);
    v.multiplyScalar(1 + n * amt + (r() - 0.5) * amt * 0.3);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
}

function terrazzo() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#dcddd7'; x.fillRect(0, 0, 512, 512);
  const r = mulberry(3);
  for (let i = 0; i < 1400; i++) {
    const s = r() * 2.2 + 0.4;
    x.fillStyle = ['#c8c9c2', '#eceee8', '#b6b8b1', '#cfd2d9'][Math.floor(r() * 4)];
    x.globalAlpha = 0.55;
    x.beginPath(); x.arc(r() * 512, r() * 512, s, 0, Math.PI * 2); x.fill();
  }
  x.globalAlpha = 0.16; x.strokeStyle = '#9fa19a'; x.lineWidth = 1.2;
  x.beginPath(); x.moveTo(0, 0.5); x.lineTo(512, 0.5); x.moveTo(0.5, 0); x.lineTo(0.5, 512); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 13);
  t.anisotropy = 4;
  return t;
}

function studioPaper() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 320;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 120, 10, 128, 160, 220);
  g.addColorStop(0, '#e4e1d9'); g.addColorStop(0.6, '#cfcbc1'); g.addColorStop(1, '#a9a59b');
  x.fillStyle = g; x.fillRect(0, 0, 256, 320);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function promptCard() {
  const c = document.createElement('canvas'); c.width = 640; c.height = 448;
  const x = c.getContext('2d');
  const draw = () => {
    x.fillStyle = '#f6f5ef'; x.fillRect(0, 0, 640, 448);
    x.strokeStyle = 'rgba(35,64,196,.35)'; x.lineWidth = 2;
    for (let y = 150; y < 420; y += 54) { x.beginPath(); x.moveTo(40, y); x.lineTo(600, y); x.stroke(); }
    x.strokeStyle = 'rgba(200,60,50,.45)'; x.beginPath(); x.moveTo(90, 0); x.lineTo(90, 448); x.stroke();
    x.fillStyle = '#2340C4'; x.font = '500 26px Geist, system-ui, sans-serif'; x.fillText('PROMPT', 110, 92);
    x.fillStyle = '#16181B'; x.font = 'italic 40px Newsreader, Georgia, serif';
    ['a spiral seashell, bone', 'white with sienna bands'].forEach((s, i) => x.fillText(s, 110, 196 + i * 54));
    tex.needsUpdate = true;
  };
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  draw();
  if (document.fonts) document.fonts.ready.then(draw);
  return tex;
}

function filmStrip(px, W, H) {
  // the print as a 2D canvas (linear → sRGB, flipped upright)
  const src = document.createElement('canvas'); src.width = W; src.height = H;
  const sx = src.getContext('2d'); const img = sx.createImageData(W, H);
  const enc = (v) => Math.round(255 * Math.pow(v / 255, 1 / 2.2));
  for (let y = 0; y < H; y++) for (let x2 = 0; x2 < W; x2++) {
    const s = ((H - 1 - y) * W + x2) * 4, d = (y * W + x2) * 4;
    img.data[d] = enc(px[s]); img.data[d + 1] = enc(px[s + 1]); img.data[d + 2] = enc(px[s + 2]); img.data[d + 3] = 255;
  }
  sx.putImageData(img, 0, 0);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 430;
  const x = c.getContext('2d');
  x.fillStyle = '#1b1d21'; x.fillRect(0, 0, 1024, 430);
  x.fillStyle = '#e9e9e3';
  for (let i = 0; i < 22; i++) { x.fillRect(14 + i * 46.5, 16, 24, 18); x.fillRect(14 + i * 46.5, 396, 24, 18); }
  const tiny = document.createElement('canvas'); const tx = tiny.getContext('2d');
  const blurs = [10, 5, 0, 7, 12];
  blurs.forEach((b, i) => {
    const fx = 22 + i * 198, fy = 52, fw = 182, fh = 326;
    if (b) {
      tiny.width = Math.max(4, Math.round(fw / b)); tiny.height = Math.max(4, Math.round(fh / b));
      tx.drawImage(src, 0, 0, tiny.width, tiny.height);
      x.imageSmoothingEnabled = true; x.drawImage(tiny, fx, fy, fw, fh);
    } else {
      x.drawImage(src, fx, fy, fw, fh);
      x.strokeStyle = '#3d5bff'; x.lineWidth = 8; x.strokeRect(fx - 4, fy - 4, fw + 8, fh + 8);
    }
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
