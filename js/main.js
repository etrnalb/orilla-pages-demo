import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger.js';

gsap.registerPlugin(ScrollTrigger);

/* ------------------------------------------------------------------
 * CONFIG
 * Drop a Blender export at assets/models/cup.glb and set this path to
 * replace the procedural cup with a real model. The model should be
 * ~3 units tall, centered at the origin.
 * ------------------------------------------------------------------ */
const CUSTOM_MODEL = 'assets/models/cup.glb'; // built by blender/build_cup.py; set to null for the procedural cup

// ?debug exposes internals for testing (and disables GSAP lag smoothing so slow renderers don't fall behind)
const DEBUG = new URLSearchParams(location.search).has('debug');
if (DEBUG) gsap.ticker.lagSmoothing(0);

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Drinks shown in the pinned showcase.
 * Modeled on the shop's real cups: clear cup, layered drink with
 * streaks, thick cold-foam top, dusting + toppings, round brand sticker.
 *   bottom/mid : liquid gradient (bottom of cup -> just under the foam)
 *   foam       : cold-foam color, or null for no foam
 *   swirl      : optional color marbled into the foam
 *   dust       : powder dusted on the foam (cinnamon, cocoa, matcha...)
 *   extra      : 'cereal' | 'strawberry' | 'cookies' | null
 */
const DRINKS = [
  { name: 'Cielito', tag: 'La firma de la casa', desc: 'Cookie butter and marshmallow, cookie butter cold foam, torched marshmallow and graham crackers.',
    bottom: '#3f2416', mid: '#c9a27e', foam: '#fbf4ea', swirl: null, dust: '#8a4a22', extra: null },
  { name: 'Café de Olla', tag: 'Tradición', desc: 'Coffee made with piloncillo, cinnamon and spices, plus a shot of espresso.',
    bottom: '#2e180d', mid: '#7a4a2c', foam: null, swirl: null, dust: '#8a4a22', extra: null },
  { name: 'Choco Krispis', tag: 'De casa', desc: 'Mocha syrup and mocha cold foam, topped with Choco Krispis cereal.',
    bottom: '#3e2416', mid: '#a8775a', foam: '#f6ecdf', swirl: null, dust: '#4a2a18', extra: 'cereal' },
  { name: 'Fresas con Crema', tag: 'Matcha', desc: 'Matcha over strawberry purée, with condensed-milk cold foam and lechera.',
    bottom: '#d9576d', mid: '#8fb85a', foam: '#fff8ee', swirl: '#e86a82', dust: '#e2394f', extra: 'strawberry' },
  { name: 'Tiramisú', tag: 'De casa', desc: 'Tiramisu syrup and cold foam, bizcocho and a dusting of cocoa.',
    bottom: '#4a2a1a', mid: '#d9b48f', foam: '#fbf3e6', swirl: null, dust: '#5b3a26', extra: 'cookies' },
  { name: 'Matcha', tag: 'Matcha', desc: 'Matcha your way, with any milk, house-made syrup or cold foam. Most favoritos come as a matcha too.',
    bottom: '#f1ede0', mid: '#86b24e', foam: '#eef5e2', swirl: '#7aa84a', dust: '#6f9c3e', extra: null },
  { name: 'Beso del Sol', tag: 'Refresher', desc: 'Lemon, orange and cranberry with a Tajín rim. A refresher for hot Texas days.',
    bottom: '#ff5a2e', mid: '#ffb347', foam: null, swirl: null, dust: '#ff5a2e', extra: null },
];

/* ------------------------------------------------------------------
 * RENDERER / SCENE
 * ------------------------------------------------------------------ */
const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  document.documentElement.classList.add('no-webgl');
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 2.2, 8.8);
camera.lookAt(0, 0, 0); // looking slightly down so the foam toppings show, like a product shot

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
}

// Lights: warm key, cool sky rim
scene.add(new THREE.HemisphereLight(0xffc89a, 0x3a1206, 0.7));
const key = new THREE.DirectionalLight(0xffd2a8, 2.2);
key.position.set(4, 5, 6);
scene.add(key);
const rim = new THREE.DirectionalLight(0xfff27a, 2.2);
rim.position.set(-5, 2, -4);
scene.add(rim);

/* ------------------------------------------------------------------
 * PROCEDURAL DRINK (modeled on the shop's real cups)
 * ------------------------------------------------------------------ */
const cup = new THREE.Group();
scene.add(cup);
const drinkParts = new THREE.Group(); // hidden if a custom model loads
cup.add(drinkParts);

const H = 1.4;                       // half height of cup
const R_BOT = 0.82, R_TOP = 1.08;    // outer radii
const FLOOR = -1.34;                 // inside bottom
const outerR = (y) => R_BOT + ((y + H) / (2 * H)) * (R_TOP - R_BOT);
const innerR = (y) => 0.79 + ((y - FLOOR) / (H - FLOOR)) * (1.04 - 0.79) - 0.02;
const FOAM_TOP = 1.3, FOAM_BOT = 0.62;

// Seeded RNG so textures look the same on every redraw
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
const toCss = (c) => `#${c.getHexString()}`;

// --- Clear plastic cup
const cupProfile = [
  new THREE.Vector2(0, -H), new THREE.Vector2(R_BOT, -H), new THREE.Vector2(R_TOP, H),
  new THREE.Vector2(R_TOP - 0.035, H), new THREE.Vector2(0.79, FLOOR), new THREE.Vector2(0, FLOOR),
];
const glassMat = new THREE.MeshPhysicalMaterial({
  color: 0xffffff, transmission: 1, roughness: 0.05, thickness: 0.12, ior: 1.45,
  transparent: true, envMapIntensity: 0.7, clearcoat: 1, clearcoatRoughness: 0.04,
});
const glassMesh = new THREE.Mesh(new THREE.LatheGeometry(cupProfile, 96), glassMat);
drinkParts.add(glassMesh);
const lip = new THREE.Mesh(new THREE.TorusGeometry(R_TOP - 0.012, 0.03, 12, 96), glassMat);
lip.rotation.x = Math.PI / 2;
lip.position.y = H;
drinkParts.add(lip);

// --- Liquid: one cylinder with a painted gradient + streaks (like the espresso swirls in their photos)
const liquidCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
const liquidTex = new THREE.CanvasTexture(liquidCanvas);
liquidTex.colorSpace = THREE.SRGBColorSpace;
liquidTex.wrapS = THREE.RepeatWrapping;
const liquidMat = new THREE.MeshPhysicalMaterial({ map: liquidTex, roughness: 0.3, clearcoat: 0.5, sheen: 0.2 });
const LIQ_TOP = FOAM_TOP - 0.02;
const liquid = new THREE.Mesh(new THREE.CylinderGeometry(innerR(LIQ_TOP), innerR(FLOOR), LIQ_TOP - FLOOR, 96, 1), liquidMat);
liquid.position.y = (LIQ_TOP + FLOOR) / 2;
drinkParts.add(liquid);

const streaks = (() => {
  const r = rng(7), out = [];
  for (let i = 0; i < 40; i++) out.push({ x: r() * 512, w: 3 + r() * 12, top: 0.25 + r() * 0.3, wob: 10 + r() * 40, ph: r() * 6, a: 0.35 + r() * 0.45, up: r() > 0.3 });
  return out;
})();
const liq = { bottom: new THREE.Color(DRINKS[0].bottom), mid: new THREE.Color(DRINKS[0].mid) };
function drawLiquid() {
  const ctx = liquidCanvas.getContext('2d'), w = 512, h = 512;
  const g = ctx.createLinearGradient(0, 0, 0, h); // canvas top = top of liquid
  g.addColorStop(0, toCss(liq.mid)); g.addColorStop(0.3, toCss(liq.mid));
  g.addColorStop(0.55, toCss(liq.bottom)); g.addColorStop(1, toCss(liq.bottom));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round';
  ctx.filter = 'blur(5px)';
  for (const s of streaks) {
    ctx.strokeStyle = toCss(s.up ? liq.bottom : liq.mid);
    ctx.globalAlpha = s.a; ctx.lineWidth = s.w;
    const y0 = s.up ? h * 0.6 : h * 0.25, y1 = s.up ? h * s.top : h * (0.75 + s.top * 0.3);
    ctx.beginPath(); ctx.moveTo(s.x, y0);
    ctx.bezierCurveTo(s.x + Math.sin(s.ph) * s.wob, (y0 * 2 + y1) / 3, s.x - Math.cos(s.ph) * s.wob, (y0 + y1 * 2) / 3, s.x + Math.sin(s.ph * 2) * s.wob * 0.5, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  liquidTex.needsUpdate = true;
}

// --- Cold foam: a thick layer + soft dome. Pivot at the top so it can "melt" away upward.
const foamCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 256 });
const foamTex = new THREE.CanvasTexture(foamCanvas);
foamTex.colorSpace = THREE.SRGBColorSpace;
foamTex.wrapS = THREE.RepeatWrapping;
const foamMat = new THREE.MeshPhysicalMaterial({ map: foamTex, roughness: 0.9, sheen: 1, sheenColor: new THREE.Color('#ffffff') });
const foam = new THREE.Group();
foam.position.y = FOAM_TOP;
const foamBodyGeo = new THREE.CylinderGeometry(innerR(FOAM_TOP) + 0.006, innerR(FOAM_BOT) + 0.006, FOAM_TOP - FOAM_BOT, 96, 1, true);
foamBodyGeo.translate(0, -(FOAM_TOP - FOAM_BOT) / 2, 0);
const foamBody = new THREE.Mesh(foamBodyGeo, foamMat);
foam.add(foamBody);
const DOME_H = 0.16, DOME_R = innerR(FOAM_TOP) + 0.006;
const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 24, 0, Math.PI * 2, 0, Math.PI / 2), foamMat);
dome.scale.set(DOME_R, DOME_H, DOME_R);
foam.add(dome);
drinkParts.add(foam);

const foamBlobs = (() => {
  const r = rng(11), out = [];
  for (let i = 0; i < 40; i++) out.push({ x: r() * 512, y: r() * 256, rx: 20 + r() * 60, ry: 6 + r() * 18, rot: r() * 3 });
  return out;
})();
const fm = { base: new THREE.Color('#fbf4ea'), swirl: new THREE.Color('#fbf4ea'), swirlAmt: 0 };
function drawFoam() {
  const ctx = foamCanvas.getContext('2d');
  ctx.fillStyle = toCss(fm.base); ctx.fillRect(0, 0, 512, 256);
  // subtle bubbly texture
  const r = rng(3);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '120,100,80'},${0.05 + r() * 0.06})`;
    ctx.beginPath(); ctx.arc(r() * 512, r() * 256, 1 + r() * 3, 0, 7); ctx.fill();
  }
  if (fm.swirlAmt > 0.01) {
    ctx.fillStyle = toCss(fm.swirl); ctx.globalAlpha = 0.7 * fm.swirlAmt;
    for (const b of foamBlobs) { ctx.beginPath(); ctx.ellipse(b.x, b.y, b.rx, b.ry, b.rot, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  foamTex.needsUpdate = true;
}

// --- Dusting on top of the foam (cinnamon / cocoa / matcha powder)
const DUST = 3500;
const dustPos = new Float32Array(DUST * 3);
{
  const r = rng(5);
  for (let i = 0; i < DUST; i++) {
    const rr = Math.pow(r(), 0.8) * DOME_R * 0.96, th = r() * Math.PI * 2;
    dustPos[i * 3] = Math.cos(th) * rr;
    dustPos[i * 3 + 2] = Math.sin(th) * rr;
    dustPos[i * 3 + 1] = DOME_H * Math.sqrt(Math.max(0, 1 - (rr / DOME_R) ** 2)) + 0.004;
  }
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({ color: DRINKS[0].dust, size: 0.022, transparent: true, opacity: 0.85, depthWrite: false });
const dust = new THREE.Points(dustGeo, dustMat);
foam.add(dust);

// --- Toppings that sit on the foam
const domeY = (x, z) => DOME_H * Math.sqrt(Math.max(0, 1 - (x * x + z * z) / (DOME_R * DOME_R)));
const extras = {};
{
  // Choco Krispis: little cereal puffs
  const g = new THREE.Group(), r = rng(21);
  const m = new THREE.MeshStandardMaterial({ color: '#5a341c', roughness: 0.6 });
  const geo = new THREE.IcosahedronGeometry(0.045, 0);
  for (let i = 0; i < 45; i++) {
    const rr = Math.sqrt(r()) * DOME_R * 0.8, th = r() * 7;
    const c = new THREE.Mesh(geo, m);
    c.position.set(Math.cos(th) * rr, 0, Math.sin(th) * rr);
    c.position.y = domeY(c.position.x, c.position.z) + 0.02;
    c.rotation.set(r() * 3, r() * 3, r() * 3);
    c.scale.set(1, 0.8 + r() * 0.4, 1.2);
    g.add(c);
  }
  extras.cereal = g;
}
{
  // Fresas con Crema: strawberry halves
  const g = new THREE.Group();
  const red = new THREE.MeshPhysicalMaterial({ color: '#d42a3e', roughness: 0.35, clearcoat: 1 });
  const geo = new THREE.SphereGeometry(0.16, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  [[-0.25, 0.1, 0.4], [0.2, -0.2, 1.8], [0.05, 0.32, 3.1]].forEach(([x, z, rot]) => {
    const s = new THREE.Mesh(geo, red);
    s.scale.set(1, 1.25, 0.8);
    s.position.set(x, domeY(x, z) + 0.01, z);
    s.rotation.set(-0.5, rot, 0.2);
    g.add(s);
  });
  extras.strawberry = g;
}
{
  // Tiramisú: cookies (ladyfinger-style) dipped into the foam
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: '#d39a5c', roughness: 0.85 });
  const geo = new RoundedBoxGeometry(0.62, 0.11, 0.2, 3, 0.05);
  [[-0.2, 0.05, 0.5, 0.35], [0.22, -0.18, -0.6, -0.3]].forEach(([x, z, ry, rz]) => {
    const c = new THREE.Mesh(geo, m);
    c.position.set(x, domeY(x, z) + 0.06, z);
    c.rotation.set(0, ry, rz);
    g.add(c);
  });
  extras.cookies = g;
}
Object.values(extras).forEach((g) => { g.scale.setScalar(0.001); foam.add(g); });

// --- The round brand sticker, like on their real cups
const stickerCanvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 });
const stickerTex = new THREE.CanvasTexture(stickerCanvas);
stickerTex.colorSpace = THREE.SRGBColorSpace;
stickerTex.anisotropy = 8;
function arcText(ctx, text, radius, centerAngle, bottom) {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width + 6);
  const total = widths.reduce((a, b) => a + b, 0) / radius;
  let ang = bottom ? centerAngle + total / 2 : centerAngle - total / 2;
  chars.forEach((c, i) => {
    const half = widths[i] / 2 / radius;
    ang += bottom ? -half : half;
    ctx.save();
    ctx.rotate(ang);
    ctx.translate(0, bottom ? radius : -radius);
    ctx.fillText(c, 0, 0);
    ctx.restore();
    ang += bottom ? -half : half;
  });
}
function drawSticker(sunImg) {
  const ctx = stickerCanvas.getContext('2d'), c = 512;
  ctx.clearRect(0, 0, 1024, 1024);
  ctx.save(); ctx.translate(c, c);
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 500, 0, 7); ctx.fill();
  ctx.strokeStyle = '#D04F27'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(0, 0, 478, 0, 7); ctx.stroke();
  ctx.fillStyle = '#16110f';
  ctx.font = '800 92px Inter, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save(); arcText(ctx, 'ORILLA DEL CIELO', 395, 0, false); ctx.restore();
  ctx.save(); arcText(ctx, 'COFFEE SHOP', 395, 0, true); ctx.restore();
  // little suns between the two lines of text
  ctx.fillStyle = '#D04F27';
  [-1, 1].forEach((sgn) => { ctx.beginPath(); ctx.arc(sgn * 395, 0, 16, 0, 7); ctx.fill(); });
  // red center with the sun mark in white
  ctx.fillStyle = '#D04F27'; ctx.beginPath(); ctx.arc(0, 0, 300, 0, 7); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, 0, 282, 0, 7); ctx.stroke();
  if (sunImg) {
    const t = Object.assign(document.createElement('canvas'), { width: 440, height: 440 });
    const tc = t.getContext('2d');
    tc.drawImage(sunImg, 0, 0, 440, 440);
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = '#ffffff'; tc.fillRect(0, 0, 440, 440);
    ctx.drawImage(t, -220, -220);
  }
  ctx.restore();
  stickerTex.needsUpdate = true;
}
const STICKER_Y = -0.3, STICKER_H = 1.0;
const sRmid = outerR(STICKER_Y) + 0.012;
const sticker = new THREE.Mesh(
  new THREE.CylinderGeometry(outerR(STICKER_Y + STICKER_H / 2) + 0.012, outerR(STICKER_Y - STICKER_H / 2) + 0.012, STICKER_H, 48, 1, true, -STICKER_H / sRmid / 2, STICKER_H / sRmid),
  new THREE.MeshStandardMaterial({ map: stickerTex, transparent: true, roughness: 0.45, alphaTest: 0.05 }),
);
sticker.position.y = STICKER_Y;
sticker.renderOrder = 2;
drinkParts.add(sticker);
const sunImage = new Image();
sunImage.onload = () => drawSticker(sunImage);
sunImage.src = 'assets/img/sun.png';

// Orbiting coffee beans
const beans = new THREE.Group();
scene.add(beans);
const beanMat = new THREE.MeshStandardMaterial({ color: '#3b2314', roughness: 0.45, metalness: 0.05 });
const beanGeo = new THREE.SphereGeometry(1, 24, 16);
const BEAN_COUNT = 18;
for (let i = 0; i < BEAN_COUNT; i++) {
  const b = new THREE.Mesh(beanGeo, beanMat);
  b.scale.set(0.14, 0.1, 0.2);
  const a = (i / BEAN_COUNT) * Math.PI * 2;
  const rad = 2.1 + (i % 3) * 0.35;
  b.userData = { a, rad, y: (Math.random() - 0.5) * 2.4, spin: Math.random() * 2 + 1 };
  beans.add(b);
}

// Starfield
const starGeo = new THREE.BufferGeometry();
const STAR_COUNT = 1800;
const starPos = new Float32Array(STAR_COUNT * 3);
for (let i = 0; i < STAR_COUNT; i++) {
  starPos[i * 3] = (Math.random() - 0.5) * 60;
  starPos[i * 3 + 1] = (Math.random() - 0.5) * 40;
  starPos[i * 3 + 2] = -10 - Math.random() * 30;
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const starMat = new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.05, transparent: true, opacity: 0.55, depthWrite: false });
const stars = new THREE.Points(starGeo, starMat);
scene.add(stars);

// Optional: swap in a Blender model
/* The Blender model (blender/build_cup.py) names its parts Cup, Rim, Liquid,
 * Foam and Sticker, using the same dimensions as the procedural cup. When they
 * are all there, the live materials are swapped onto the Blender geometry so
 * per-drink colors, foam melt, dusting and toppings keep working. Any other
 * model is shown as-is in place of the procedural cup. */
if (CUSTOM_MODEL) {
  new GLTFLoader().load(CUSTOM_MODEL, (gltf) => {
    const part = (n) => gltf.scene.getObjectByName(n);
    const [mCup, mRim, mLiquid, mFoam, mSticker] = ['Cup', 'Rim', 'Liquid', 'Foam', 'Sticker'].map(part);
    if (!(mCup && mLiquid && mFoam && mSticker)) {
      drinkParts.visible = false;
      cup.add(gltf.scene);
      return;
    }
    // glTF UVs have the image origin at the top-left
    [liquidTex, foamTex, stickerTex].forEach((t) => { t.flipY = false; t.needsUpdate = true; });
    mCup.material = glassMat;
    if (mRim) mRim.material = glassMat;
    mLiquid.material = liquidMat;
    mFoam.material = foamMat;
    mSticker.material = sticker.material;
    mSticker.renderOrder = 2;
    [glassMesh, lip, liquid, foamBody, dome, sticker].forEach((m) => { m.visible = false; });
    drinkParts.add(mCup, mLiquid, mSticker);
    if (mRim) drinkParts.add(mRim);
    mFoam.position.set(0, 0, 0); // Blender origin is at the foam top, same as the foam group
    foam.add(mFoam);
    dust.position.y = 0.012; // sit the dusting just above the Blender foam's small lumps
    console.info('Loaded Blender cup model');
  }, undefined, (err) => console.warn('Custom model failed to load; using procedural cup.', err));
}

/* ------------------------------------------------------------------
 * PAGE PLACEMENT
 * Each page has its own spot for the cup. No scroll-scrubbed timeline:
 * the cup either scrolls away with the page or stays pinned (follow).
 * x/y are world units (one screen is about 5.7 units tall), s is scale.
 * ------------------------------------------------------------------ */
const PAGE = document.body.dataset.page || 'home';
const PLACES = {
  desktop: {
    home:  { x: 1.9,  y: -0.1, s: 1 },
    menu:  { x: 2.55, y: 0.1,  s: 0.75, follow: true },
    story: { x: 3.3,  y: 1.65, s: 0.36 },
    visit: { x: 2.5,  y: 0.0,  s: 0.62 },
  },
  phone: {
    home:  { x: 0,    y: 1.3,  s: 0.52 },
    menu:  { x: 0.92, y: 1.85, s: 0.2 },
    story: { x: 0.92, y: 1.85, s: 0.2 },
    visit: { x: 0.92, y: 1.85, s: 0.2 },
  },
};
const SKY = { home: 0.05, menu: 0.35, story: 0.6, visit: 0.9 }; // how far the sky has warmed on each page
const state = { x: 0, y: 0, s: 1, tilt: -0.06, tiltX: 0.05, rot: 0, follow: false };
const scrollP = SKY[PAGE] ?? 0;
document.documentElement.style.setProperty('--p', scrollP);
const intro = { y: 5, s: 0.6 }; // load-in drop animation offsets

function place() {
  const aspect = innerWidth / innerHeight;
  const phone = aspect < 0.8;
  const pl = (phone ? PLACES.phone : PLACES.desktop)[PAGE] || PLACES.desktop.home;
  const xf = phone ? 1 : aspect < 1.2 ? 0.6 : Math.min(aspect / 1.78, 1.25);
  const sf = phone ? 1 : aspect < 1.2 ? 0.8 : 1;
  Object.assign(state, { x: pl.x * xf, y: pl.y + (!phone && aspect < 1.2 ? 0.2 : 0), s: pl.s * sf, follow: !!pl.follow && !phone });
}
place();

/* ---------- Home carousel: tap the arrows, the dots, or swipe ---------- */
const nameEl = document.querySelector('.drink-name');
const descEl = document.querySelector('.drink-desc');
const tagEl = document.querySelector('.drink-tag');
const countEl = document.querySelector('.drink-count');
const textEl = document.querySelector('.drink-text');
const dotsEl = document.querySelector('.dots');
if (dotsEl) {
  document.querySelector('.drink-total').textContent = `/ ${String(DRINKS.length).padStart(2, '0')}`;
  DRINKS.forEach((d, j) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: d.name });
    b.addEventListener('click', () => { userStep(); setDrink(j); });
    dotsEl.appendChild(b);
  });
}

const dirty = { liquid: false, foam: false }; // repaint canvases at most once per frame
let current = -1;
function setDrink(i, instant = false) {
  if (i === current) return;
  current = i;
  const d = DRINKS[i];
  if (!nameEl) { pourLook(d, instant); return; }
  nameEl.textContent = d.name;
  descEl.textContent = d.desc;
  tagEl.textContent = d.tag;
  countEl.textContent = String(i + 1).padStart(2, '0');
  [...dotsEl.children].forEach((el, j) => el.classList.toggle('on', j === i));
  if (!instant) gsap.fromTo(textEl, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' });
  pourLook(d, instant);
}

/* Animate the 3D cup to a drink "look" (colors, foam, dusting, toppings). */
function pourLook(d, instant = false) {
  const t = { duration: 0.8, ease: 'power2.out' };
  const to = (col, hex, onUpdate) => { const c = new THREE.Color(hex); gsap.to(col, { r: c.r, g: c.g, b: c.b, ...t, onUpdate }); };
  const liqDirty = () => (dirty.liquid = true), foamDirty = () => (dirty.foam = true);
  to(liq.bottom, d.bottom, liqDirty);
  to(liq.mid, d.mid, liqDirty);
  if (d.foam) to(fm.base, d.foam, foamDirty);
  to(fm.swirl, d.swirl || d.foam || '#ffffff', foamDirty);
  gsap.to(fm, { swirlAmt: d.swirl ? 1 : 0, ...t, onUpdate: foamDirty });
  to(dustMat.color, d.dust || d.foam || '#ffffff');
  gsap.to(dustMat, { opacity: d.dust ? 0.85 : 0, duration: 0.5 });
  gsap.to(foam.scale, { y: d.foam ? 1 : 0.001, x: d.foam ? 1 : 0.999, z: d.foam ? 1 : 0.999, duration: 0.7, ease: d.foam ? 'back.out(1.6)' : 'power2.in' });
  for (const [k, g] of Object.entries(extras)) {
    const on = d.extra === k ? 1 : 0.001;
    gsap.to(g.scale, { x: on, y: on, z: on, duration: 0.6, delay: on === 1 ? 0.3 : 0, ease: on === 1 ? 'back.out(2.5)' : 'power2.in' });
  }
  // a little celebratory hop
  if (!instant) gsap.fromTo(intro, { s: 0.92 }, { s: 1, duration: 0.6, ease: 'elastic.out(1, 0.5)' });
}

/* Looks for every drink on the menu (showcase drinks included). Colors for
 * drinks that aren't in the photos are educated guesses: confirm with the shop. */
const LOOKS = Object.fromEntries(DRINKS.map((d) => [d.name, d]));
Object.assign(LOOKS, {
  'Horchata':           { bottom: '#4a2a1a', mid: '#e6d3b0', foam: '#fbf3e4', dust: '#a0612c' },
  'Glorias':            { bottom: '#6b3f1f', mid: '#c99a6a', foam: '#f7eddc', dust: '#7a4a22' },
  'Mazapán':            { bottom: '#a77b52', mid: '#e3c9a3', foam: '#fbf1e2', dust: '#c49a6c' },
  'La Güera':           { bottom: '#c79a5e', mid: '#f2e2c4', foam: '#fffaf0', dust: '#e2c084' },
  'PinPon':             { bottom: '#3e2416', mid: '#b58560', foam: '#fff6ee', swirl: '#f2b8c6', dust: '#3b2314' },
  'Brown Sugar':        { bottom: '#4a2a14', mid: '#c8a07a', foam: '#f6ead8', dust: '#8a5a2b' },
  'Plátano':            { bottom: '#6b4128', mid: '#f0d98a', foam: '#fff8e1', dust: '#c9a24a' },
  'Espresso':           { bottom: '#1e0f07', mid: '#3d2214', foam: null },
  'Cortado':            { bottom: '#2e180d', mid: '#a87a58', foam: '#f3e6d6' },
  'Americano':          { bottom: '#1f1008', mid: '#4a2a18', foam: null },
  'Cappuccino':         { bottom: '#3f2416', mid: '#c9a27e', foam: '#fbf4ea', dust: '#5b3a26' },
  'Latte':              { bottom: '#4a2a1a', mid: '#dcc0a0', foam: '#fbf4ea' },
  'Champurrado':        { bottom: '#341c10', mid: '#6b4128', foam: null, dust: '#8a4a22' },
  'Chocolate Mexicano': { bottom: '#3e2416', mid: '#7a4a30', foam: '#f6ecdf', dust: '#8a4a22' },
  'La Chismosa':        { bottom: '#c0325a', mid: '#ff9cbc', foam: null },
  'Limonada':           { bottom: '#e3cb3c', mid: '#fff3a8', foam: null },
  'Ferrero':            { bottom: '#3e2416', mid: '#a8775a', foam: '#d9b88a', dust: '#c9a24a', extra: 'cereal' },
  'Toasted Coconut':    { bottom: '#5a3420', mid: '#e3cfb0', foam: '#fffaf2', dust: '#b98a5a' },
  'Vanilla Chai':       { bottom: '#93643a', mid: '#e6caa0', foam: '#fbf1e2', dust: '#8a4a22' },
  'Spicy Chai':         { bottom: '#8a4f28', mid: '#d4a777', foam: '#fbf1e2', dust: '#a0461e' },
  'Sugar Cookie':       { bottom: '#7a5236', mid: '#efdcc0', foam: '#fffaf2', dust: '#e9c98f', extra: 'cookies' },
  'Horchata Refresher': { bottom: '#e6d6b8', mid: '#f6efe0', foam: null, dust: '#a0612c' },
});

const pourName = document.getElementById('pour-name');
document.querySelectorAll('.pour').forEach((btn) => {
  const go = () => {
    const look = LOOKS[btn.dataset.drink];
    if (!look) return;
    document.querySelectorAll('.pour.active').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    current = -1; // let the showcase re-apply its drink when scrolled back
    pourLook(look);
    if (pourName && pourName.textContent !== btn.textContent) {
      pourName.textContent = btn.textContent;
      gsap.fromTo(pourName, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' });
    }
  };
  btn.addEventListener('click', go);
  if (matchMedia('(hover: hover)').matches) btn.addEventListener('pointerenter', go);
});

drawLiquid();
drawFoam();
setDrink(0, true);

let autoTimer = null, pausedUntil = 0;
function userStep() { pausedUntil = performance.now() + 15000; }
const step = (n) => setDrink((current + n + DRINKS.length) % DRINKS.length);
if (nameEl) {
  document.querySelectorAll('.car-btn').forEach((b) => b.addEventListener('click', () => { userStep(); step(+b.dataset.step); }));
  const hero = document.querySelector('.home-hero');
  let x0 = null, y0 = null;
  hero.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) { userStep(); step(dx < 0 ? 1 : -1); }
    x0 = null;
  });
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea') || document.querySelector('.sidebar.open')) return;
    if (e.key === 'ArrowRight') { userStep(); step(1); }
    if (e.key === 'ArrowLeft') { userStep(); step(-1); }
  });
  if (!reducedMotion) autoTimer = setInterval(() => {
    if (performance.now() > pausedUntil && scrollY < innerHeight * 0.5 && !document.hidden) step(1);
  }, 5500);
} else {
  // Other pages: start the cup on a drink that fits the page
  const start = { menu: 'Cielito', story: 'Café de Olla', visit: 'Horchata' }[PAGE];
  if (start && LOOKS[start]) { current = -1; pourLook(LOOKS[start], true); }
}

/* ---------- Marquee: loops forever, speeds up with scroll velocity ---------- */
const marqueeTweens = [...document.querySelectorAll('.marquee-track')].map((track, i) =>
  gsap.fromTo(track, { xPercent: i % 2 ? -50 : 0 }, { xPercent: i % 2 ? 0 : -50, duration: i % 2 ? 40 : 28, ease: 'none', repeat: -1 }));
if (!reducedMotion && marqueeTweens.length) {
  ScrollTrigger.create({
    onUpdate: (self) => {
      const boost = 1 + Math.min(Math.abs(self.getVelocity()) / 250, 8);
      gsap.to(marqueeTweens, { timeScale: boost, duration: 0.15, overwrite: true,
        onComplete: () => gsap.to(marqueeTweens, { timeScale: 1, duration: 1.2, ease: 'power2.out' }) });
    },
  });
}

/* ---------- 3D tilt on cards (mouse only) ---------- */
if (matchMedia('(hover: hover)').matches && !reducedMotion) {
  document.querySelectorAll('.tilt').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      gsap.to(card, { rotateY: px * 10, rotateX: -py * 10, transformPerspective: 900, duration: 0.4, ease: 'power2.out' });
    });
    card.addEventListener('pointerleave', () => gsap.to(card, { rotateY: 0, rotateX: 0, duration: 0.7, ease: 'elastic.out(1, 0.6)' }));
  });
}

/* ---------- Story timeline draws itself ---------- */
const tlFill = document.querySelector('.tl-fill');
if (tlFill) {
  gsap.to(tlFill, { scaleX: 1, ease: 'none', scrollTrigger: { trigger: '.timeline', start: 'top 85%', end: 'top 35%', scrub: true } });
  gsap.from('.timeline li', { opacity: 0, y: 30, stagger: 0.15, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: '.timeline', start: 'top 80%' } });
}

/* ---------- Live open / closed badges (Houston time) ---------- */
function shopStatus(loc, now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' }))) {
  const day = now.getDay(), mins = now.getHours() * 60 + now.getMinutes(); // 0 = Sunday
  if (loc === 'pasadena') {
    // Each day's hours run 5 AM to 1 AM the next morning; no Wednesday session.
    const prev = (day + 6) % 7;
    if ((mins >= 300 && day !== 3) || (mins < 60 && prev !== 3)) return { open: true, text: 'Open now · till 1 AM' };
    const thursday = (day === 3 && mins >= 60) || (day === 4 && mins < 300);
    return { open: false, text: thursday ? 'Closed · opens Thu 5 AM' : 'Closed · opens 5 AM' };
  }
  // Galena Park: Mon–Fri 6 AM – 6 PM, Sat & Sun 6 AM – 5 PM
  const close = day === 0 || day === 6 ? 17 * 60 : 18 * 60;
  if (mins >= 360 && mins < close) return { open: true, text: `Open now · till ${close / 60 - 12} PM` };
  return { open: false, text: mins < 360 ? 'Closed · opens 6 AM' : 'Closed · opens 6 AM tomorrow' };
}
function updateStatus() {
  document.querySelectorAll('.status[data-loc]').forEach((el) => {
    const st = shopStatus(el.dataset.loc);
    el.textContent = st.text;
    el.classList.toggle('open', st.open);
    el.classList.toggle('closed', !st.open);
  });
}
updateStatus();
setInterval(updateStatus, 60000);

/* ---------- Social proof ----------
 * Real reviews only. Add the ones the shop picks (with their OK), e.g.
 *   { quote: 'Best horchata latte in Pasadena.', name: 'Maria G.', source: 'Google', stars: 5 }
 * and set RATING to their current Google rating, e.g. { value: 4.8, count: 212, source: 'Google' }.
 * Until then the section shows just the real stats. */
const REVIEWS = [];
const RATING = null;

const starText = (n) => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
if (RATING) {
  const el = document.getElementById('rating-badge');
  el.innerHTML = `<span class="stars">${starText(RATING.value)}</span><strong>${RATING.value.toFixed(1)}</strong><span>${RATING.count} reviews on ${RATING.source}</span>`;
  el.hidden = false;
}
if (REVIEWS.length) {
  const wrap = document.getElementById('reviews');
  for (const r of REVIEWS) {
    const card = document.createElement('figure');
    card.className = 'review tilt';
    card.innerHTML = `<div class="stars">${starText(r.stars ?? 5)}</div><blockquote></blockquote><cite></cite>`;
    card.querySelector('blockquote').textContent = `“${r.quote}”`;
    card.querySelector('cite').textContent = `${r.name} · ${r.source}`;
    wrap.appendChild(card);
  }
  wrap.hidden = false;
}

// Count-up numbers when the stats scroll into view
document.querySelectorAll('.stat-num[data-count]').forEach((el) => {
  const target = parseFloat(el.dataset.count), dec = +(el.dataset.decimals || 0), suffix = el.dataset.suffix || '';
  const fmt = (v) => (el.dataset.plain ? Math.round(v).toString() : v.toFixed(dec)) + suffix;
  el.textContent = fmt(reducedMotion ? target : el.dataset.plain ? target - 25 : 0);
  if (reducedMotion) return;
  const o = { v: el.dataset.plain ? target - 25 : 0 };
  gsap.to(o, { v: target, duration: 1.8, ease: 'power3.out', onUpdate: () => (el.textContent = fmt(o.v)),
    scrollTrigger: { trigger: el, start: 'top 85%' } });
});

const navEl = document.querySelector('.nav');
ScrollTrigger.create({ start: 80, onToggle: (self) => navEl.classList.toggle('scrolled', self.isActive) });

/* ---------- Mobile quick-action bar + location sheet ---------- */
const mobileBar = document.querySelector('.mobile-bar');
const sheet = document.getElementById('sheet');
if (mobileBar && sheet) {
  mobileBar.classList.add('show');
  const title = document.getElementById('sheet-title');
  const opts = sheet.querySelectorAll('.sheet-opt');
  let lastFocus = null;
  const openSheet = (mode) => {
    title.textContent = mode === 'order' ? 'Order from' : 'Directions to';
    opts.forEach((a) => { a.href = a.dataset[mode]; });
    lastFocus = document.activeElement;
    sheet.hidden = false;
    requestAnimationFrame(() => { sheet.classList.add('open'); opts[0].focus({ preventScroll: true }); });
  };
  const closeSheet = () => {
    sheet.classList.remove('open');
    setTimeout(() => { sheet.hidden = true; lastFocus?.focus?.({ preventScroll: true }); }, 400);
  };
  mobileBar.querySelectorAll('[data-sheet]').forEach((b) => b.addEventListener('click', () => openSheet(b.dataset.sheet)));
  sheet.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheet));
  opts.forEach((a) => a.addEventListener('click', () => setTimeout(closeSheet, 300)));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
  // swipe down to dismiss
  let y0 = null;
  const panel = sheet.querySelector('.sheet-panel');
  panel.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  panel.addEventListener('touchend', (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 60) closeSheet(); y0 = null; });
}

/* ---------- Sidebar menu ---------- */
const sidebar = document.getElementById('sidebar');
const menuToggle = document.querySelector('.menu-toggle');
if (sidebar && menuToggle) {
  const openSide = () => {
    sidebar.hidden = false;
    menuToggle.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('locked');
    requestAnimationFrame(() => { sidebar.classList.add('open'); sidebar.querySelector('.side-link')?.focus({ preventScroll: true }); });
  };
  const closeSide = () => {
    sidebar.classList.remove('open');
    menuToggle.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('locked');
    setTimeout(() => { sidebar.hidden = true; }, 350);
    menuToggle.focus({ preventScroll: true });
  };
  menuToggle.addEventListener('click', openSide);
  sidebar.querySelectorAll('[data-close-sidebar]').forEach((b) => b.addEventListener('click', closeSide));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sidebar.classList.contains('open')) closeSide(); });
  // swipe left to close
  let sx = null;
  const panel = sidebar.querySelector('.sidebar-panel');
  panel.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  panel.addEventListener('touchend', (e) => { if (sx !== null && sx - e.changedTouches[0].clientX > 60) closeSide(); sx = null; });
}

/* ---------- Text reveals ---------- */
document.querySelectorAll('.panel h2, .panel .card, .intro p, .hero .cta-row, .owners, .footer-inner > *, .stat').forEach((el) => {
  el.classList.add('reveal');
  gsap.to(el, {
    opacity: 1, y: 0, duration: 1, ease: 'power3.out',
    scrollTrigger: { trigger: el, start: 'top 88%' },
  });
});

/* ------------------------------------------------------------------
 * RENDER LOOP
 * ------------------------------------------------------------------ */
const mouse = { x: 0, y: 0 };
addEventListener('pointermove', (e) => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = (e.clientY / innerHeight) * 2 - 1;
});

gsap.to(intro, { y: 0, s: 1, duration: reducedMotion ? 0 : 1.8, ease: 'expo.out', delay: 0.15 });

const clock = new THREE.Clock();
let rendered = false;
function tick() {
  const t = clock.getElapsedTime();
  const idle = reducedMotion ? 0 : 1;

  // Scroll the cup away with the page (one screen = 5.7 units), unless this page pins it
  const scrolled = state.follow ? 0 : (scrollY / innerHeight) * 5.7;
  cup.position.set(state.x, state.y + scrolled + intro.y + Math.sin(t * 1.2) * 0.06 * idle, 0);
  cup.scale.setScalar(state.s * intro.s);
  cup.rotation.y = state.rot + t * 0.25 * idle + mouse.x * 0.25;
  cup.rotation.z = state.tilt + mouse.x * -0.05;
  cup.rotation.x = state.tiltX + mouse.y * 0.06;

  beans.position.copy(cup.position);
  beans.scale.setScalar(cup.scale.x);
  beans.children.forEach((b) => {
    const u = b.userData;
    const a = u.a + t * 0.25 * idle + state.rot * 0.15;
    b.position.set(Math.cos(a) * u.rad, u.y + Math.sin(t + u.a * 3) * 0.15 * idle, Math.sin(a) * u.rad);
    b.rotation.set(t * u.spin * idle, t * u.spin * 0.7 * idle, a);
  });

  starMat.opacity = 0.55 * (1 - scrollP * 0.7);
  stars.rotation.z = t * 0.004;

  if (dirty.liquid) { drawLiquid(); dirty.liquid = false; }
  if (dirty.foam) { drawFoam(); dirty.foam = false; }
  // Once the cup has scrolled off screen there is nothing new to draw: save the phone's battery
  const visible = state.follow || scrolled < 9;
  if (renderer && (visible || !rendered)) { renderer.render(scene, camera); rendered = !visible; }
  requestAnimationFrame(tick);
}

if (DEBUG) window.__orilla = { gsap, state, cup, camera, setDrink, intro, place, canvases: { liquid: liquidCanvas, foam: foamCanvas, sticker: stickerCanvas } };

/* ---------- Boot ---------- */
let lastW = innerWidth, lastH = innerHeight;
function onResize() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse && innerWidth === lastW && Math.abs(innerHeight - lastH) < 160) return;
  lastW = innerWidth; lastH = innerHeight;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (renderer) renderer.setSize(innerWidth, innerHeight);
  place();
  ScrollTrigger.refresh();
}
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(onResize, 150); });

// Wait for fonts so section heights are final before measuring
(document.fonts?.ready ?? Promise.resolve()).then(() => {
  drawSticker(sunImage.complete && sunImage.naturalWidth ? sunImage : null); // redraw with web fonts
  ScrollTrigger.refresh();
  tick();
});
