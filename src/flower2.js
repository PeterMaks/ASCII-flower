import * as THREE from 'three';
import { createLeafGeometry } from './flower.js';

export const ATLAS_COLS = 6;
export const ATLAS_ROWS = 6;
export const FRAME_COUNT = 36;
export const ROSE_LOOP_DURATION = 11.2;

function smooth01(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Samples keyframe pair + blend factor across the 36-frame atlas:
 * 0..5.2s plays forward 1:1 with after.mp4, 5.2..6.2s holds full bloom,
 * 6.2..11.2s smoothly refolds back to frame 0 for a seamless loop.
 */
export function sampleKeyframeInterpolation(timeSec) {
  const phase = timeSec >= 0
    ? timeSec % ROSE_LOOP_DURATION
    : ((timeSec % ROSE_LOOP_DURATION) + ROSE_LOOP_DURATION) % ROSE_LOOP_DURATION;
  let progress;
  if (phase <= 5.2) {
    progress = phase / 5.2;
  } else if (phase <= 6.2) {
    progress = 1.0;
  } else {
    progress = 1.0 - smooth01(6.2, ROSE_LOOP_DURATION, phase);
  }

  const pos = progress * (FRAME_COUNT - 1);
  const frameA = Math.min(FRAME_COUNT - 1, Math.floor(pos));
  const frameB = Math.min(FRAME_COUNT - 1, frameA + 1);
  const blend = pos - frameA;
  return { frameA, frameB, blend, progress };
}

/**
 * 3D boat-cupped pointed water-lily / dahlia petal BufferGeometry anchored at (0,0,0) along +Y.
 */
export function createPointedPetalGeometry({
  width = 0.48,
  length = 1.25,
  cup = 0.16,
  arch = 0.24,
  twist = 0.06,
  seed = 1,
  segX = 10,
  segY = 16,
} = {}) {
  const geom = new THREE.PlaneGeometry(1, 1, segX, segY);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;

  const p1 = hash(seed) * Math.PI * 2;
  const asym = (hash(seed + 13.7) - 0.5) * 0.12;
  const twistDir = (hash(seed + 29.3) - 0.5) * 2.0 * twist;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    const sx = (u - 0.5) * 2.0;

    // Lancet profile: narrow claw at base, belly around v=0.38, tapering smoothly to a pointed tip
    const baseExpand = Math.pow(Math.sin(Math.min(v / 0.42, 1.0) * Math.PI * 0.5), 0.78);
    const tipTaper = v <= 0.40 ? 1.0 : Math.pow(Math.max(0.0, 1.0 - (v - 0.40) / 0.60), 0.72);
    const profile = 0.08 + 0.92 * baseExpand * tipTaper;

    const x = sx * width * 0.5 * profile + asym * Math.sin(v * Math.PI) * width * 0.25;
    const y = v * length;

    // Boat cupping across width + graceful outward arch + subtle organic ripple
    const boatCup = (1.0 - sx * sx) * cup * Math.sin(v * Math.PI * 0.94);
    const outwardArch = -arch * Math.pow(v, 1.85);
    const ripple = 0.025 * Math.sin(v * 7.0 + p1) * sx * sx * v;
    const z = boatCup + outwardArch + ripple + twistDir * sx * v;

    pos.setXYZ(i, x, y, z);
  }

  geom.computeVertexNormals();
  return geom;
}

/**
 * Slender pointed calyx sepal tucked behind the flower head.
 */
export function createSepalGeometry({
  width = 0.26,
  length = 0.76,
  arch = 0.24,
  seed = 5,
  segX = 6,
  segY = 10,
} = {}) {
  const geom = new THREE.PlaneGeometry(1, 1, segX, segY);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const twist = (hash(seed) - 0.5) * 0.14;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    const sx = (u - 0.5) * 2.0;

    const taper = Math.pow(Math.max(0.0, 1.0 - v), 0.72);
    const x = sx * width * 0.5 * (0.10 + 0.90 * taper);
    const y = v * length;
    const z = -arch * Math.pow(v, 1.7) + (1.0 - sx * sx) * 0.05 + twist * sx * v;
    pos.setXYZ(i, x, y, z);
  }

  geom.computeVertexNormals();
  return geom;
}

const flower3DVert = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying vec2 vRefUv;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    // Project world XY into reference video frame (w=6.48, h=4.65 centered at y=-0.22)
    vRefUv = vec2(worldPos.x / 6.48 + 0.5, (worldPos.y + 0.22) / 4.65 + 0.5);

    vec4 mvPos = viewMatrix * worldPos;
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

// Strict GLSL ES safe 360-deg 3D iridescent shader + front-projected reference color blend
const flower3DFrag = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uFrameA;
  uniform float uFrameB;
  uniform float uBlend;
  uniform float uPartType;   // 0 = petal, 1 = leaf, 2 = stem, 3 = core/stamen, 4 = sepal
  uniform float uWhorl;      // 0..1 inner to outer
  uniform float uSeed;
  uniform float uTime;
  uniform float uInnerOpen;
  uniform vec3 uCoreWorld;

  varying vec3 vNormalView;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying vec2 vRefUv;

  vec3 sampleTile(vec2 uv, float idx) {
    float col = mod(idx, 6.0);
    float row = floor(idx / 6.0);
    vec2 safeUv = clamp(uv, vec2(0.5 / 240.0, 0.5 / 172.0), vec2(1.0 - 0.5 / 240.0, 1.0 - 0.5 / 172.0));
    vec2 atlasUv = vec2((col + safeUv.x) / 6.0, (5.0 - row + safeUv.y) / 6.0);
    return texture2D(uAtlas, atlasUv).rgb;
  }

  vec3 thinFilm(float t) {
    vec3 a = vec3(0.48, 0.38, 0.68);
    vec3 b = vec3(0.48, 0.42, 0.34);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.82, 0.14, 0.44);
    return clamp(a + b * cos(6.28318 * (c * t + d)), 0.0, 1.0);
  }

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 WN = normalize(vWorldNormal);
    float side = gl_FrontFacing ? 1.0 : -1.0;
    N *= side;
    WN *= side;
    vec3 V = normalize(vViewDir);

    // Subtle longitudinal petal striations
    float striation = sin(vUv.x * 22.0 + sin(vUv.y * 8.0 + uSeed)) * 0.075;
    N = normalize(N + vec3(striation, 0.0, 0.0));

    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(max(1.0 - ndv, 1e-4), 1.55);

    vec3 L_warm = normalize(vec3(-0.38, 0.72, 0.68));
    vec3 L_cyan = normalize(vec3(-0.74, -0.48, 0.56));
    vec3 L_rim  = normalize(vec3(0.78, 0.30, 0.48));

    float diffWarm = clamp(dot(N, L_warm), 0.0, 1.0);
    float diffCyan = pow(max(clamp(dot(N, L_cyan) * 0.8 + 0.2, 0.0, 1.0), 1e-4), 1.4);
    float diffRim  = pow(max(clamp(dot(N, L_rim) * 0.8 + 0.2, 0.0, 1.0), 1e-4), 1.5);

    vec3 col;

    if (uPartType > 3.5) {
      // Back calyx sepals & receptacle
      col = vec3(0.16, 0.10, 0.28) * (0.35 + 0.75 * diffWarm) + vec3(0.14, 0.56, 0.88) * fresnel * 0.35;
    } else if (uPartType > 2.5) {
      // Glowing hot-magenta inner stamen heart
      float tip = smoothstep(0.15, 0.95, vUv.y);
      float pulse = 0.94 + 0.06 * sin(uTime * 1.4);
      col = vec3(1.0, 0.16, 0.84) * (0.72 + 0.55 * ndv) * (0.45 + 0.65 * tip) * pulse * (0.85 + 0.30 * uInnerOpen);
      col += vec3(1.0, 0.65, 0.94) * pow(max(ndv, 1e-4), 2.2) * 0.38 * tip;
    } else if (uPartType > 1.5) {
      // Curved 3D dark plum stem
      float stemLit = clamp(dot(N, L_warm) * 0.5 + 0.42, 0.0, 1.0);
      col = vec3(0.28, 0.11, 0.16) * (0.30 + 0.95 * stemLit);
      col += vec3(0.16, 0.10, 0.28) * fresnel * 0.35;
    } else if (uPartType > 0.5) {
      // 3D pointed leaves: moody mid-left cobalt, electric cyan lower-left & right leaf
      vec3 baseBlue = vec3(0.07, 0.14, 0.52);
      vec3 cyanGlow = vec3(0.16, 0.92, 1.00);
      vec3 iceWhite = vec3(0.84, 0.97, 1.00);
      vec3 violetRim = vec3(0.52, 0.28, 0.92);

      float leafGrad = smoothstep(0.06, 0.84, vUv.y);
      float specCyan = pow(max(clamp(dot(reflect(-L_cyan, N), V), 0.0, 1.0), 1e-4), 3.0);
      float specRim  = pow(max(clamp(dot(reflect(-L_rim, N), V), 0.0, 1.0), 1e-4), 3.4);
      float bladeContrast = 0.38 + 0.62 * smoothstep(0.0, 0.52, abs(vUv.x - 0.5) * 2.0);
      float tipBoost = smoothstep(0.35, 0.94, vUv.y);

      float isRight = step(0.55, uWhorl) * (1.0 - step(0.92, uWhorl));
      float specGain = mix(0.28, 1.0, smoothstep(0.2, 0.95, uWhorl));
      float specTerm = mix(specCyan, specRim, isRight) * specGain;

      col = baseBlue * (0.30 + 0.74 * diffWarm) * leafGrad * bladeContrast;
      col += cyanGlow * (diffCyan * 0.54 * specGain + specTerm * 1.15) * leafGrad;
      col += iceWhite * specTerm * tipBoost * 0.56;
      col += violetRim * fresnel * 0.44;
    } else {
      // 360-deg 3D pointed petals: deep base crevices + vivid magenta core + peach crests + cyan/cobalt rims
      vec3 deltaCore = vWorldPos - uCoreWorld;
      float distCore = length(deltaCore);
      float coreGlow = exp(-distCore * mix(1.75, 1.38, uInnerOpen));

      float baseAO = pow(max(smoothstep(0.04, 0.66, vUv.y), 1e-4), 1.32);
      float backShadow = mix(0.48, 1.0, step(0.0, side));
      float tipFocus = smoothstep(0.42, 0.96, vUv.y);
      float edgeCurl = smoothstep(0.32, 0.92, abs(vUv.x - 0.5) * 2.0);

      float petalShift = fract(sin(uSeed * 19.7) * 437.5);
      float petalAO = 0.64 + 0.40 * petalShift;
      float filmT = fresnel * 0.62 + uWhorl * 0.34 + petalShift * 0.30 + vUv.y * 0.22 + sin(uTime * 0.22 + uSeed) * 0.04;
      vec3 irid = thinFilm(filmT);

      vec3 deepIndigo   = vec3(0.03, 0.04, 0.18);
      vec3 hotMagenta   = vec3(1.00, 0.14, 0.80);
      vec3 royalBlue    = vec3(0.14, 0.32, 0.90);
      vec3 electricCyan = vec3(0.18, 0.88, 1.00);
      vec3 peachPearl   = vec3(1.00, 0.86, 0.76);

      vec3 petalHue = mix(hotMagenta, mix(royalBlue, irid, 0.64), smoothstep(0.06, 0.82, uWhorl));
      petalHue = mix(petalHue, hotMagenta, coreGlow * (0.76 + 0.14 * uInnerOpen));

      float lightFactor = pow(max(diffWarm * 0.82 + 0.18, 1e-4), 1.30) * backShadow * petalAO;
      col = mix(deepIndigo, petalHue, 0.24 + 0.76 * lightFactor) * (0.16 + 0.92 * baseAO);

      // Warm peach / pearl crests on upper sunlit pointed petals
      float sunlit = smoothstep(-0.45, 0.65, deltaCore.y + 0.25) * 0.74 + smoothstep(0.05, 0.90, deltaCore.x) * 0.52;
      float warmCrest = pow(max(diffWarm, 1e-4), 1.45) * (0.34 * baseAO + 0.66 * tipFocus) * clamp(sunlit, 0.0, 1.0) * (1.0 - coreGlow * 0.72);
      col += peachPearl * warmCrest * 0.84;

      // Soft lavender-pearl fill on right-side petals
      col += vec3(0.96, 0.86, 1.00) * pow(max(diffRim, 1e-4), 1.8) * tipFocus * 0.40;

      // Lower-left royal indigo contrast dip (strictly ordered smoothstep)
      float lowerLeftDip = (1.0 - smoothstep(-0.55, 0.15, deltaCore.x)) * (1.0 - smoothstep(-0.55, 0.10, deltaCore.y));
      col *= mix(1.0, 0.74, lowerLeftDip * (1.0 - coreGlow));

      // Electric cyan iridescence along pointed petal edges & tips
      float cyanMask = (fresnel * 0.64 + edgeCurl * 0.36) * tipFocus;
      col += electricCyan * cyanMask * (0.38 + 0.52 * diffCyan + 0.48 * diffRim) * (0.35 + 0.65 * uWhorl);

      // Hot-magenta center glow
      col += hotMagenta * coreGlow * (0.48 + 0.44 * ndv) * (0.90 + 0.28 * uInnerOpen) * (1.0 - 0.22 * uWhorl);

      float spec = pow(max(clamp(dot(reflect(-L_warm, N), V), 0.0, 1.0), 1e-4), 9.5);
      col += vec3(1.0, 0.94, 0.92) * spec * 0.36 * tipFocus;
    }

    // Best-fit front-projected reference color harmony (blends smoothly on petals/leaves, zero effect on side/back)
    if (uPartType < 1.5) {
      float inBounds = step(0.01, vRefUv.x) * step(vRefUv.x, 0.99) * step(0.01, vRefUv.y) * step(vRefUv.y, 0.99);
      vec3 refCol = mix(sampleTile(vRefUv, uFrameA), sampleTile(vRefUv, uFrameB), uBlend);
      float refLum = dot(refCol, vec3(0.299, 0.587, 0.114));
      float frontFacing = smoothstep(0.05, 0.55, abs(WN.z));
      float refWeight = inBounds * smoothstep(0.05, 0.20, refLum) * frontFacing * 0.68;
      col = mix(col, refCol * 1.18, refWeight);
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.35), 1.0);
  }
`;

function createFlower3DMaterial(sharedAtlas, partType, whorl = 0, seed = 0, coreWorld = new THREE.Vector3()) {
  return new THREE.ShaderMaterial({
    vertexShader: flower3DVert,
    fragmentShader: flower3DFrag,
    side: THREE.DoubleSide,
    uniforms: {
      uAtlas: { value: sharedAtlas },
      uFrameA: { value: 0 },
      uFrameB: { value: 0 },
      uBlend: { value: 0 },
      uPartType: { value: partType },
      uWhorl: { value: whorl },
      uSeed: { value: seed },
      uTime: { value: 0 },
      uInnerOpen: { value: 0 },
      uCoreWorld: { value: coreWorld },
    },
  });
}

/**
 * Builds Flower 2 as a full 360-degree 3D pointed-petal water-lily / dahlia flower
 * synchronized to the 36-frame opening choreography of after.mp4.
 */
export function buildFlower2(coreWorld = new THREE.Vector3()) {
  const root = new THREE.Group();
  const head = new THREE.Group();
  head.position.set(0, 0.44, 0.04);
  root.add(head);

  const atlas = new THREE.TextureLoader().load('/flower2-atlas.webp');
  atlas.minFilter = THREE.LinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = false;
  atlas.wrapS = THREE.ClampToEdgeWrapping;
  atlas.wrapT = THREE.ClampToEdgeWrapping;

  const materials = [];
  const petals = [];
  const stamens = [];
  const sepals = [];

  // 3D glowing magenta center bud + 12 upright pointed stamen blades
  const coreMat = createFlower3DMaterial(atlas, 3, 0, 0, coreWorld);
  materials.push(coreMat);
  const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), coreMat);
  coreMesh.scale.set(1.0, 1.15, 1.0);
  coreMesh.position.set(0, 0.24, 0.02);
  head.add(coreMesh);

  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.2;
    const geom = createPointedPetalGeometry({
      width: 0.16,
      length: 0.54,
      cup: 0.05,
      arch: 0.06,
      twist: 0.03,
      seed: 200 + i,
      segX: 6,
      segY: 10,
    });
    const mat = createFlower3DMaterial(atlas, 3, 0, 200 + i, coreWorld);
    materials.push(mat);

    const pivot = new THREE.Group();
    pivot.rotation.y = angle;
    pivot.position.set(Math.sin(angle) * 0.09, 0.14, Math.cos(angle) * 0.09);

    const mesh = new THREE.Mesh(geom, mat);
    pivot.add(mesh);
    head.add(pivot);
    stamens.push({ mesh, baseTilt: 0.14 + (i % 2) * 0.08, seed: 200 + i });
  }

  // 5 full-360 golden-angle whorls of 3D pointed petals (~58 petals total)
  const whorls = [
    { count: 8,  r: 0.12, y: 0.12, cTilt: 0.18, oTilt: 0.44, w: 0.36, l: 0.88, cup: 0.14, arch: 0.16, band: 'inner' },
    { count: 11, r: 0.18, y: 0.06, cTilt: 0.32, oTilt: 0.66, w: 0.46, l: 1.06, cup: 0.16, arch: 0.22, band: 'inner' },
    { count: 13, r: 0.24, y: 0.00, cTilt: 0.48, oTilt: 0.92, w: 0.54, l: 1.22, cup: 0.17, arch: 0.28, band: 'mid' },
    { count: 14, r: 0.30, y: -0.06, cTilt: 0.68, oTilt: 1.18, w: 0.60, l: 1.32, cup: 0.16, arch: 0.32, band: 'outer' },
    { count: 12, r: 0.32, y: -0.14, cTilt: 0.90, oTilt: 1.44, w: 0.56, l: 1.26, cup: 0.13, arch: 0.30, band: 'outer' },
  ];

  const goldenAngle = 2.39996323;
  let idx = 0;

  whorls.forEach((cfg, wi) => {
    const wNorm = wi / (whorls.length - 1);
    for (let k = 0; k < cfg.count; k++) {
      const seed = idx * 3.71 + 5.0;
      const angle = idx * goldenAngle + wi * 0.55;
      const jitter = Math.sin(seed * 6.3) * 0.08;

      const geom = createPointedPetalGeometry({
        width: cfg.w * (0.90 + 0.20 * hash(seed + 1.0)),
        length: cfg.l * (0.92 + 0.16 * hash(seed + 2.0)),
        cup: cfg.cup,
        arch: cfg.arch,
        twist: 0.06,
        seed,
      });

      const mat = createFlower3DMaterial(atlas, 0, wNorm, seed, coreWorld);
      materials.push(mat);

      const pivot = new THREE.Group();
      pivot.rotation.y = angle;
      pivot.position.set(Math.sin(angle) * cfg.r, cfg.y, Math.cos(angle) * cfg.r);

      const mesh = new THREE.Mesh(geom, mat);
      mesh.rotation.z = jitter * 0.6;
      pivot.add(mesh);
      head.add(pivot);

      petals.push({
        mesh,
        band: cfg.band,
        cTilt: cfg.cTilt + jitter,
        oTilt: cfg.oTilt + jitter,
        phase: seed,
      });
      idx++;
    }
  });

  // 3D receptacle bowl & 6 pointed calyx sepals so side/rear 3D orbits look complete
  const recepMat = createFlower3DMaterial(atlas, 4, 1.0, 99, coreWorld);
  materials.push(recepMat);
  const recep = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), recepMat);
  recep.scale.set(1.15, 0.72, 1.15);
  recep.position.set(0, -0.22, 0);
  head.add(recep);

  for (let s = 0; s < 6; s++) {
    const angle = (s / 6) * Math.PI * 2 + 0.35;
    const geom = createSepalGeometry({ seed: 120 + s });
    const mat = createFlower3DMaterial(atlas, 4, 1.0, 120 + s, coreWorld);
    materials.push(mat);

    const pivot = new THREE.Group();
    pivot.rotation.y = angle;
    pivot.position.set(Math.sin(angle) * 0.24, -0.24, Math.cos(angle) * 0.24);

    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.x = 1.48;
    pivot.add(mesh);
    head.add(pivot);
    sepals.push(mesh);
  }

  // Curved 3D dark-plum stem descending cleanly past viewport bottom
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.32, -0.14),
    new THREE.Vector3(-0.07, -0.55, -0.09),
    new THREE.Vector3(0.02, -1.55, -0.03),
    new THREE.Vector3(0.24, -3.50, 0.06),
  ]);
  const stemMat = createFlower3DMaterial(atlas, 2, 0.5, 5.0, coreWorld);
  materials.push(stemMat);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 32, 0.056, 10, false), stemMat));

  // 3 sculpted 3D leaves matching after.mp4 placement
  const leafSpecs = [
    // Right sweeping cyan-rimmed leaf
    { pos: new THREE.Vector3(0.01, -0.78, -0.04), rot: new THREE.Euler(0.30, 0.20, -0.82), w: 0.54, l: 1.30, arch: 0.24, whorl: 0.86, seed: 11 },
    // Mid-left moody cobalt leaf
    { pos: new THREE.Vector3(-0.04, -0.72, 0.02), rot: new THREE.Euler(0.32, -0.20, 1.32), w: 0.60, l: 1.16, arch: 0.22, whorl: 0.22, seed: 23 },
    // Prominent lower-left electric-cyan leaf
    { pos: new THREE.Vector3(0.01, -1.40, 0.04), rot: new THREE.Euler(0.22, -0.15, 2.02), w: 0.66, l: 1.46, arch: 0.20, whorl: 0.98, seed: 37 },
  ];

  const leaves = leafSpecs.map((spec) => {
    const geom = createLeafGeometry({ width: spec.w, length: spec.l, arch: spec.arch, cup: 0.14, seed: spec.seed });
    const mat = createFlower3DMaterial(atlas, 1, spec.whorl, spec.seed, coreWorld);
    materials.push(mat);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.copy(spec.pos);
    mesh.rotation.copy(spec.rot);
    root.add(mesh);
    return { mesh, baseRotZ: spec.rot.z };
  });

  function update(elapsed) {
    const { frameA, frameB, blend, progress } = sampleKeyframeInterpolation(elapsed);
    const outerBloom = smooth01(0.0, 0.72, progress);
    const midBloom = smooth01(0.14, 0.88, progress);
    const innerBloom = smooth01(0.30, 1.0, progress);
    const overall = smooth01(0.0, 1.0, progress);

    const sway = Math.sin(elapsed * 0.55) * 0.028;
    root.rotation.z = sway - 0.03;
    root.rotation.y = sway * 1.2;
    root.position.set(-0.045 * overall, -0.16 - 0.14 * overall, 0);
    root.scale.setScalar(0.84 + 0.28 * overall);
    head.rotation.x = 0.44 + 0.40 * overall;

    for (const st of stamens) {
      st.mesh.rotation.x = st.baseTilt + innerBloom * 0.24 + Math.sin(elapsed + st.seed) * 0.01;
    }

    for (const p of petals) {
      const bandBloom =
        p.band === 'outer' ? outerBloom :
        p.band === 'mid' ? midBloom :
        innerBloom;
      const flutter = Math.sin(elapsed * 0.85 + p.phase) * 0.012;
      p.mesh.rotation.x = THREE.MathUtils.lerp(p.cTilt, p.oTilt, bandBloom) + flutter;
    }

    for (const sep of sepals) {
      sep.rotation.x = 1.42 + outerBloom * 0.34;
    }

    leaves[0].mesh.rotation.z = leaves[0].baseRotZ - overall * 0.07;
    leaves[1].mesh.rotation.z = leaves[1].baseRotZ + overall * 0.05;
    leaves[2].mesh.rotation.z = leaves[2].baseRotZ + overall * 0.08;

    root.updateMatrixWorld(true);
    coreMesh.getWorldPosition(coreWorld);

    for (const m of materials) {
      m.uniforms.uFrameA.value = frameA;
      m.uniforms.uFrameB.value = frameB;
      m.uniforms.uBlend.value = blend;
      m.uniforms.uTime.value = elapsed;
      m.uniforms.uInnerOpen.value = innerBloom;
      m.uniforms.uCoreWorld.value.copy(coreWorld);
    }
  }

  return { root, update };
}
