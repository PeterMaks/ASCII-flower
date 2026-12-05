import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ASCII_RAMP,
  createLeafGeometry,
  createPetalGeometry,
  sampleBloomState,
} from './flower.js';
import { buildFlower2 } from './flower2.js';

// --- 1. Crisp monospace ASCII atlas (" .-=+xX80S#@") ---
function createAsciiAtlasTexture() {
  const cellW = 64;
  const cellH = 108;
  const canvas = document.createElement('canvas');
  canvas.width = cellW * ASCII_RAMP.length;
  canvas.height = cellH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#fff';
  ctx.font = '500 84px Consolas, "Roboto Mono", "DejaVu Sans Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < ASCII_RAMP.length; i++) {
    ctx.fillText(ASCII_RAMP[i], i * cellW + cellW * 0.5, cellH * 0.53);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// --- 2. Iridescent Flower ShaderMaterial ---
const flowerVert = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPos = viewMatrix * worldPos;
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const flowerFrag = /* glsl */ `
  uniform float uPartType;   // 0 = petal, 1 = leaf, 2 = stem, 3 = core
  uniform float uLayer;      // 0..1 inner to outer (for leaves: brightness/side tag)
  uniform float uSeed;
  uniform float uTime;
  uniform vec3 uCoreWorld;

  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  vec3 thinFilm(float t) {
    vec3 a = vec3(0.46, 0.38, 0.66);
    vec3 b = vec3(0.48, 0.42, 0.34);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.82, 0.14, 0.44);
    return clamp(a + b * cos(6.28318 * (c * t + d)), 0.0, 1.0);
  }

  void main() {
    vec3 N = normalize(vNormalView);
    float side = gl_FrontFacing ? 1.0 : -1.0;
    N *= side;
    vec3 V = normalize(vViewDir);

    // Organic petal micro-veins & subtle ripple for crisp glyph texture
    float vein = sin(vUv.x * 24.0 + sin(vUv.y * 9.0 + uSeed) * 1.4) * 0.10;
    float fold = sin(vUv.y * 15.0 + uSeed * 2.1) * 0.07;
    N = normalize(N + vec3(vein, fold, 0.0));

    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 1.55);

    vec3 L_warm = normalize(vec3(-0.38, 0.62, 0.76));   // upper-left/front peach-pearl
    vec3 L_cyan = normalize(vec3(-0.70, -0.46, 0.60));  // lower-left electric cyan
    vec3 L_rim  = normalize(vec3(0.76, 0.32, 0.52));    // right lavender/cyan rim

    float diffWarm = clamp(dot(N, L_warm), 0.0, 1.0);
    float diffCyan = pow(clamp(dot(N, L_cyan) * 0.8 + 0.2, 0.0, 1.0), 1.4);
    float diffRim  = pow(clamp(dot(N, L_rim) * 0.8 + 0.2, 0.0, 1.0), 1.5);

    vec3 col;

    if (uPartType > 2.5) {
      // Vivid saturated hot-magenta inner heart
      float pulse = 0.94 + 0.06 * sin(uTime * 1.4);
      col = vec3(1.0, 0.14, 0.80) * (0.85 + 0.55 * ndv) * pulse;
      col += vec3(1.0, 0.58, 0.90) * pow(ndv, 2.2) * 0.35;
    } else if (uPartType > 1.5) {
      // Dark plum / burgundy-brown stem
      float stemLit = clamp(dot(N, L_warm) * 0.5 + 0.42, 0.0, 1.0);
      col = vec3(0.28, 0.11, 0.16) * (0.30 + 0.95 * stemLit);
      col += vec3(0.16, 0.10, 0.28) * fresnel * 0.35;
    } else if (uPartType > 0.5) {
      // Leaves: mid-left stays deep moody cobalt; lower-left & upper-right flash bright cyan
      vec3 baseBlue = vec3(0.06, 0.12, 0.48);
      vec3 cyanGlow = vec3(0.14, 0.92, 1.00);
      vec3 iceWhite = vec3(0.80, 0.96, 1.00);
      vec3 violetRim = vec3(0.50, 0.26, 0.90);

      float leafGrad = smoothstep(0.06, 0.84, vUv.y);
      float specCyan = pow(clamp(dot(reflect(-L_cyan, N), V), 0.0, 1.0), 3.0);
      float specRim  = pow(clamp(dot(reflect(-L_rim, N), V), 0.0, 1.0), 3.4);
      float bladeContrast = 0.36 + 0.64 * smoothstep(0.0, 0.52, abs(vUv.x - 0.5) * 2.0);
      float tipBoost = smoothstep(0.38, 0.94, vUv.y);

      // uLayer encodes leaf spec intensity: 0.25 = moody mid-left, 0.72 = right leaf, 1.0 = bright lower-left
      float isRight = step(0.55, uLayer) * (1.0 - step(0.88, uLayer));
      float specGain = mix(0.28, 1.0, smoothstep(0.2, 1.0, uLayer));
      float specTerm = mix(specCyan, specRim, isRight) * specGain;

      col = baseBlue * (0.30 + 0.72 * diffWarm) * leafGrad * bladeContrast;
      col += cyanGlow * (diffCyan * 0.52 * specGain + specTerm * 1.05) * leafGrad;
      col += iceWhite * specTerm * tipBoost * 0.55;
      col += violetRim * fresnel * 0.42;
    } else {
      // Peony petals: crisp dark folds between petals, saturated hot-magenta center,
      // warm peach-cream highlights on upper-left crests, royal blue & cyan outer rims
      vec3 deltaCore = vWorldPos - uCoreWorld;
      float distCore = length(deltaCore);
      float coreGlow = exp(-distCore * 1.70);

      // Deep crevice occlusion at petal base and undersides carves individual petals clearly
      float baseAO = pow(smoothstep(0.05, 0.68, vUv.y), 1.35);
      float backShadow = mix(0.46, 1.0, step(0.0, side));
      float tipLip = smoothstep(0.54, 0.98, vUv.y);
      float edgeCurl = smoothstep(0.36, 0.94, abs(vUv.x - 0.5) * 2.0);

      // Per-petal brightness & hue jitter prevents neighboring petals from merging into one flat tone
      float petalShift = fract(sin(uSeed * 19.7) * 437.5);
      float petalAO = 0.64 + 0.40 * petalShift;
      float filmT = fresnel * 0.64 + uLayer * 0.32 + petalShift * 0.32 + vUv.y * 0.20 + sin(uTime * 0.25 + uSeed) * 0.05;
      vec3 irid = thinFilm(filmT);

      vec3 deepIndigo   = vec3(0.03, 0.04, 0.18);
      vec3 hotMagenta   = vec3(1.00, 0.12, 0.78);
      vec3 royalBlue    = vec3(0.14, 0.32, 0.90);
      vec3 electricCyan = vec3(0.18, 0.88, 1.00);
      vec3 peachPearl   = vec3(1.00, 0.86, 0.76);

      vec3 petalHue = mix(hotMagenta, mix(royalBlue, irid, 0.64), smoothstep(0.08, 0.82, uLayer));
      petalHue = mix(petalHue, hotMagenta, coreGlow * 0.88);

      float lightFactor = pow(diffWarm * 0.82 + 0.18, 1.28) * backShadow * petalAO;
      col = mix(deepIndigo, petalHue, 0.25 + 0.75 * lightFactor) * (0.18 + 0.92 * baseAO);

      // Warm peach / pearl crests on upper-left & mid-right petals, suppressed in heart so magenta stays vivid
      float sunlit = smoothstep(-0.45, 0.65, deltaCore.y + 0.25) * 0.75 + smoothstep(0.05, 0.90, deltaCore.x) * 0.55;
      float warmCrest = pow(diffWarm, 1.45) * (0.38 * baseAO + 0.62 * tipLip) * clamp(sunlit, 0.0, 1.0) * (1.0 - coreGlow * 0.70);
      col += peachPearl * warmCrest * 0.74;

      // Soft lavender-pearl fill on sunlit right-side petals
      col += vec3(0.96, 0.86, 1.00) * pow(diffRim, 1.8) * tipLip * 0.42;

      // Keep lower-left bloom quadrant slightly deeper royal indigo/cobalt for rich diagonal contrast
      float lowerLeftDip = smoothstep(0.15, -0.55, deltaCore.x) * smoothstep(0.10, -0.55, deltaCore.y);
      col *= mix(1.0, 0.72, lowerLeftDip * (1.0 - coreGlow));

      // Electric cyan / sky-blue rim highlights
      float cyanMask = (fresnel * 0.64 + edgeCurl * 0.36) * tipLip;
      col += electricCyan * cyanMask * (0.38 + 0.52 * diffCyan + 0.48 * diffRim) * (0.35 + 0.65 * uLayer);

      // Saturated hot-magenta center glow
      col += hotMagenta * coreGlow * (0.50 + 0.42 * ndv) * (1.0 - 0.22 * uLayer);

      // Crisp specular highlight on upturned petal edges
      float spec = pow(clamp(dot(reflect(-L_warm, N), V), 0.0, 1.0), 9.5);
      col += vec3(1.0, 0.94, 0.92) * spec * 0.38 * tipLip;
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.35), 1.0);
  }
`;

function createFlowerMaterial(partType, layer = 0, seed = 0, coreWorld = new THREE.Vector3()) {
  return new THREE.ShaderMaterial({
    vertexShader: flowerVert,
    fragmentShader: flowerFrag,
    side: THREE.DoubleSide,
    uniforms: {
      uPartType: { value: partType },
      uLayer: { value: layer },
      uSeed: { value: seed },
      uTime: { value: 0 },
      uCoreWorld: { value: coreWorld },
    },
  });
}

// --- 3. Post-processing Shaders (Separable Blur + ASCII Composite) ---
const quadVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const blurFrag = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection;
  uniform vec2 uResolution;
  varying vec2 vUv;

  void main() {
    vec2 stepUv = uDirection / uResolution;
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.1633;
    sum += texture2D(tDiffuse, vUv + stepUv * 1.45).rgb * 0.1531;
    sum += texture2D(tDiffuse, vUv - stepUv * 1.45).rgb * 0.1531;
    sum += texture2D(tDiffuse, vUv + stepUv * 3.10).rgb * 0.1224;
    sum += texture2D(tDiffuse, vUv - stepUv * 3.10).rgb * 0.1224;
    sum += texture2D(tDiffuse, vUv + stepUv * 5.00).rgb * 0.0816;
    sum += texture2D(tDiffuse, vUv - stepUv * 5.00).rgb * 0.0816;
    sum += texture2D(tDiffuse, vUv + stepUv * 7.20).rgb * 0.0612;
    sum += texture2D(tDiffuse, vUv - stepUv * 7.20).rgb * 0.0612;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const asciiFrag = /* glsl */ `
  uniform sampler2D uSceneTex;
  uniform sampler2D uBlurTex;
  uniform sampler2D uAtlasTex;
  uniform vec2 uResolution;
  uniform float uGlyphCount;
  varying vec2 vUv;

  void main() {
    float rows = 48.0;
    float cellH = uResolution.y / rows;
    float cellW = cellH * 0.59;
    vec2 cellSize = vec2(cellW, cellH);

    vec2 cellIdx = floor(gl_FragCoord.xy / cellSize);
    vec2 cellUV = fract(gl_FragCoord.xy / cellSize);
    vec2 centerUV = ((cellIdx + 0.5) * cellSize) / uResolution;

    vec2 off = (cellSize * 0.20) / uResolution;
    vec3 sharpCol = (
      texture2D(uSceneTex, centerUV).rgb * 2.0 +
      texture2D(uSceneTex, centerUV + vec2(off.x, 0.0)).rgb +
      texture2D(uSceneTex, centerUV - vec2(off.x, 0.0)).rgb +
      texture2D(uSceneTex, centerUV + vec2(0.0, off.y)).rgb +
      texture2D(uSceneTex, centerUV - vec2(0.0, off.y)).rgb
    ) / 6.0;

    vec3 glowCol = texture2D(uBlurTex, vUv).rgb;

    float luma = dot(sharpCol, vec3(0.299, 0.587, 0.114));
    float blurLuma = dot(glowCol, vec3(0.299, 0.587, 0.114));

    // Sweet-spot ramp mapping: @/# on true bright crests/cyan highlights, 8/0/S/X on midtones, x/+/-/= in folds
    float tone = clamp(pow(max(clamp(luma * 1.15, 0.0, 1.0), 1e-4), 0.84), 0.0, 0.999);
    float glyphIndex = floor(tone * uGlyphCount);

    vec2 atlasUV = vec2((glyphIndex + cellUV.x) / uGlyphCount, cellUV.y);
    float glyphAlpha = texture2D(uAtlasTex, atlasUV).r;

    float darkFactor = smoothstep(0.09, 0.42, luma);
    vec3 darkGlyph = sharpCol * 0.22;
    vec3 brightGlyph = clamp(sharpCol * (1.16 + 0.48 * tone), 0.0, 1.0);
    vec3 glyphCol = mix(darkGlyph, brightGlyph, darkFactor);

    float flowerMask = smoothstep(0.025, 0.08, max(luma, blurLuma));
    vec3 finalCol = mix(glowCol * 0.98, glyphCol, glyphAlpha * flowerMask);

    finalCol *= smoothstep(0.012, 0.045, max(blurLuma, luma));
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

// --- 4. Build Scene, Flower Assembly & Render Loop ---
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 50);
camera.position.set(0, -0.10, 7.35);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.enablePan = false;
controls.target.set(0, -0.22, 0);
const yawParam = parseFloat(new URLSearchParams(window.location.search).get('yaw'));
if (Number.isFinite(yawParam)) {
  const offset = camera.position.clone().sub(controls.target);
  offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yawParam);
  camera.position.copy(controls.target).add(offset);
}
controls.update();

const flowerRoot = new THREE.Group();
scene.add(flowerRoot);

const coreWorld2 = new THREE.Vector3();
const flower2 = buildFlower2(coreWorld2);
scene.add(flower2.root);

const urlParams = new URLSearchParams(window.location.search);
let activeFlower = urlParams.get('flower') === '2' ? 2 : 1;
const switchButtons = document.querySelectorAll('.switcher button[data-flower]');

function setActiveFlower(num) {
  activeFlower = num === 2 ? 2 : 1;
  flowerRoot.visible = activeFlower === 1;
  flower2.root.visible = activeFlower === 2;
  switchButtons.forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.flower) === activeFlower);
  });
  const nextParams = new URLSearchParams(window.location.search);
  nextParams.set('flower', String(activeFlower));
  history.replaceState(null, '', `${window.location.pathname}?${nextParams.toString()}`);
}

switchButtons.forEach((btn) => {
  btn.addEventListener('click', () => setActiveFlower(Number(btn.dataset.flower)));
});
setActiveFlower(activeFlower);

const bloomHead = new THREE.Group();
bloomHead.position.set(0, 0.50, 0.08);
flowerRoot.add(bloomHead);

const coreWorld = new THREE.Vector3();
const allMaterials = [];
const petalEntries = [];

// Glowing magenta inner heart
const coreMat = createFlowerMaterial(3, 0, 0, coreWorld);
allMaterials.push(coreMat);
const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), coreMat);
coreMesh.scale.set(1.0, 0.95, 1.0);
coreMesh.position.set(0, 0.24, 0.08);
bloomHead.add(coreMesh);

// 7 golden-angle peony rings including a narrow upper bud peak for the stepped peony crown
const layers = [
  { count: 5, r: 0.04, y: 0.44, tiltClosed: 0.06, tiltOpen: 0.22, w: 0.36, l: 0.78, cup: 0.24, curl: 0.10, ruffle: 0.04 },
  { count: 10, r: 0.08, y: 0.30, tiltClosed: 0.14, tiltOpen: 0.34, w: 0.46, l: 0.88, cup: 0.25, curl: 0.14, ruffle: 0.06 },
  { count: 14, r: 0.14, y: 0.20, tiltClosed: 0.26, tiltOpen: 0.50, w: 0.62, l: 1.04, cup: 0.26, curl: 0.20, ruffle: 0.08 },
  { count: 16, r: 0.21, y: 0.08, tiltClosed: 0.42, tiltOpen: 0.70, w: 0.80, l: 1.18, cup: 0.26, curl: 0.28, ruffle: 0.11 },
  { count: 16, r: 0.28, y: -0.05, tiltClosed: 0.60, tiltOpen: 0.80, w: 0.94, l: 1.28, cup: 0.24, curl: 0.34, ruffle: 0.13 },
  { count: 14, r: 0.33, y: -0.18, tiltClosed: 0.84, tiltOpen: 1.06, w: 1.02, l: 1.32, cup: 0.20, curl: 0.38, ruffle: 0.14 },
  { count: 10, r: 0.34, y: -0.32, tiltClosed: 1.15, tiltOpen: 1.36, w: 0.96, l: 1.20, cup: 0.16, curl: 0.30, ruffle: 0.11 },
];

const goldenAngle = 2.39996323;
let idx = 0;

layers.forEach((cfg, li) => {
  const layerNorm = li / (layers.length - 1);
  for (let k = 0; k < cfg.count; k++) {
    const seed = idx * 3.17 + 1.0;
    const angle = idx * goldenAngle + li * 0.52;
    const jitter = Math.sin(seed * 7.3) * 0.11;

    const geom = createPetalGeometry({
      width: cfg.w * (0.86 + 0.24 * Math.abs(Math.sin(seed))),
      length: cfg.l * (0.88 + 0.22 * Math.abs(Math.cos(seed * 1.3))),
      cup: cfg.cup,
      curl: cfg.curl,
      ruffle: cfg.ruffle,
      seed,
    });

    const mat = createFlowerMaterial(0, layerNorm, seed, coreWorld);
    allMaterials.push(mat);

    const pivot = new THREE.Group();
    pivot.rotation.y = angle;
    pivot.position.set(Math.sin(angle) * cfg.r, cfg.y, Math.cos(angle) * cfg.r);

    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.z = jitter * 0.7;
    pivot.add(mesh);
    bloomHead.add(pivot);

    petalEntries.push({
      mesh,
      tiltClosed: cfg.tiltClosed + jitter,
      tiltOpen: cfg.tiltOpen + jitter,
      phase: seed,
    });
    idx++;
  }
});

// Curved dark plum stem descending cleanly past bottom edge of viewport
const stemCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.0, 0.35, -0.18),
  new THREE.Vector3(-0.07, -0.55, -0.12),
  new THREE.Vector3(0.02, -1.55, -0.04),
  new THREE.Vector3(0.22, -3.55, 0.08),
]);
const stemMat = createFlowerMaterial(2, 0.5, 5.0, coreWorld);
allMaterials.push(stemMat);
const stemMesh = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 32, 0.056, 10, false), stemMat);
flowerRoot.add(stemMesh);

// Three sleek pointed leaves matching frame_01..05 positions, angles, and lighting
const leafSpecs = [
  // Upper-right leaf arching up-right below bloom
  {
    pos: new THREE.Vector3(0.01, -0.70, -0.04),
    rot: new THREE.Euler(0.28, 0.18, -0.78),
    w: 0.56,
    l: 1.24,
    arch: 0.22,
    layer: 0.72,
    seed: 11,
  },
  // Mid-left leaf (moody cobalt/indigo, subtle glint)
  {
    pos: new THREE.Vector3(-0.04, -0.72, 0.02),
    rot: new THREE.Euler(0.32, -0.20, 1.32),
    w: 0.58,
    l: 1.18,
    arch: 0.22,
    layer: 0.22,
    seed: 23,
  },
  // Lower-left prominent leaf pointing down-left with bright electric cyan highlight
  {
    pos: new THREE.Vector3(0.01, -1.42, 0.04),
    rot: new THREE.Euler(0.22, -0.15, 2.02),
    w: 0.64,
    l: 1.42,
    arch: 0.20,
    layer: 0.98,
    seed: 37,
  },
];

const leafEntries = leafSpecs.map((spec) => {
  const geom = createLeafGeometry({
    width: spec.w,
    length: spec.l,
    arch: spec.arch,
    cup: 0.14,
    seed: spec.seed,
  });
  const mat = createFlowerMaterial(1, spec.layer, spec.seed, coreWorld);
  allMaterials.push(mat);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(spec.pos);
  mesh.rotation.copy(spec.rot);
  flowerRoot.add(mesh);
  return { mesh, baseRotZ: spec.rot.z };
});

// --- 5. Post-Processing Render Targets & Quads ---
let sceneRT;
let blurA;
let blurB;

const quadScene = new THREE.Scene();
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quadGeo = new THREE.PlaneGeometry(2, 2);

const blurMat = new THREE.ShaderMaterial({
  vertexShader: quadVert,
  fragmentShader: blurFrag,
  uniforms: {
    tDiffuse: { value: null },
    uDirection: { value: new THREE.Vector2(1, 0) },
    uResolution: { value: new THREE.Vector2(1, 1) },
  },
  depthTest: false,
  depthWrite: false,
});

const asciiAtlas = createAsciiAtlasTexture();
const asciiMat = new THREE.ShaderMaterial({
  vertexShader: quadVert,
  fragmentShader: asciiFrag,
  uniforms: {
    uSceneTex: { value: null },
    uBlurTex: { value: null },
    uAtlasTex: { value: asciiAtlas },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uGlyphCount: { value: ASCII_RAMP.length },
  },
  depthTest: false,
  depthWrite: false,
});

const quadMesh = new THREE.Mesh(quadGeo, blurMat);
quadScene.add(quadMesh);

function rebuildTargets() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const w = Math.max(2, size.x);
  const h = Math.max(2, size.y);

  sceneRT?.dispose();
  blurA?.dispose();
  blurB?.dispose();

  const opts = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
  };
  sceneRT = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: true });
  blurA = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: false });
  blurB = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: false });

  blurMat.uniforms.uResolution.value.set(w, h);
  asciiMat.uniforms.uResolution.value.set(w, h);
}

rebuildTargets();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  rebuildTargets();
});

const fixedParam = urlParams.get('t');
const fixedTime = fixedParam !== null ? parseFloat(fixedParam) : null;
const clock = new THREE.Clock();

function renderFrame(elapsed) {
  if (activeFlower === 1) {
    const { bloom, sway, nod } = sampleBloomState(elapsed);

    flowerRoot.rotation.z = sway - 0.04;
    flowerRoot.rotation.y = sway * 1.4;
    bloomHead.rotation.x = 0.68 + nod + bloom * 0.16;
    flowerRoot.scale.setScalar(0.82 + bloom * 0.24);
    flowerRoot.position.y = -0.18 - bloom * 0.15;

    for (const p of petalEntries) {
      const breath = Math.sin(elapsed * 0.9 + p.phase) * 0.015;
      p.mesh.rotation.x = THREE.MathUtils.lerp(p.tiltClosed, p.tiltOpen, bloom) + breath;
    }

    leafEntries[0].mesh.rotation.z = leafEntries[0].baseRotZ - bloom * 0.07;
    leafEntries[1].mesh.rotation.z = leafEntries[1].baseRotZ + bloom * 0.05;
    leafEntries[2].mesh.rotation.z = leafEntries[2].baseRotZ + bloom * 0.08;

    flowerRoot.updateMatrixWorld(true);
    coreMesh.getWorldPosition(coreWorld);

    for (const m of allMaterials) {
      m.uniforms.uTime.value = elapsed;
      m.uniforms.uCoreWorld.value.copy(coreWorld);
    }
  } else {
    flower2.update(elapsed);
  }

  controls.update();

  // Render flower
  renderer.setRenderTarget(sceneRT);
  renderer.clear();
  renderer.render(scene, camera);

  // Soft wide separable Gaussian blur
  const resY = asciiMat.uniforms.uResolution.value.y;
  const scale = resY / 1056.0;
  quadMesh.material = blurMat;

  const passes = [3.6 * scale, 2.2 * scale];
  let readTex = sceneRT.texture;
  for (const stepScale of passes) {
    blurMat.uniforms.tDiffuse.value = readTex;
    blurMat.uniforms.uDirection.value.set(stepScale, 0);
    renderer.setRenderTarget(blurA);
    renderer.render(quadScene, quadCam);

    blurMat.uniforms.tDiffuse.value = blurA.texture;
    blurMat.uniforms.uDirection.value.set(0, stepScale);
    renderer.setRenderTarget(blurB);
    renderer.render(quadScene, quadCam);
    readTex = blurB.texture;
  }

  //ASCII composite over glow
  quadMesh.material = asciiMat;
  asciiMat.uniforms.uSceneTex.value = sceneRT.texture;
  asciiMat.uniforms.uBlurTex.value = blurB.texture;
  renderer.setRenderTarget(null);
  renderer.render(quadScene, quadCam);
}

function animate() {
  requestAnimationFrame(animate);
  const t = Number.isFinite(fixedTime) ? fixedTime : clock.getElapsedTime();
  renderFrame(t);
}

animate();
