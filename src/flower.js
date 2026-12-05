import * as THREE from 'three';

export const ASCII_RAMP = ' .-=+xX80S#@';
export const LOOP_DURATION = 10.4;

// Smoothbloom + breath factor over LOOP_DURATION
export function sampleBloomState(timeSec) {
  const phase = ((timeSec % LOOP_DURATION) + LOOP_DURATION) % LOOP_DURATION;
  const u = (phase / LOOP_DURATION) * Math.PI * 2;

  const bloom = 0.5 - 0.5 * Math.cos(u);
  return {
    bloom,
    sway: Math.sin(u) * 0.032,
    nod: Math.sin(u * 2.0 + 0.4) * 0.016,
    shimmer: u,
  };
}

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}


export function createPetalGeometry({
  width = 0.9,
  length = 1.25,
  cup = 0.26,
  curl = 0.28,
  ruffle = 0.11,
  seed = 1,
  segX = 12,
  segY = 16,
} = {}) {
  const geom = new THREE.PlaneGeometry(1, 1, segX, segY);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;

  const p1 = hash(seed) * Math.PI * 2;
  const p2 = hash(seed + 17.3) * Math.PI * 2;
  const asym = (hash(seed + 41.1) - 0.5) * 0.18;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    const sx = (u - 0.5) * 2.0;

    // Peony petal silhouette
    const baseTaper = Math.pow(Math.sin(Math.min(v * 0.88 + 0.12, 1.0) * Math.PI * 0.5), 0.72);
    const topRound = Math.sqrt(Math.max(0.0, 1.0 - Math.pow(Math.max(0, v - 0.56) / 0.46, 2.2) * 0.45));
    const scallop = 1.0 + 0.095 * Math.cos(sx * Math.PI * 2.5 + p1) * Math.pow(v, 1.25);
    const widthProfile = (0.12 + 0.88 * baseTaper * topRound) * scallop;

    const x = sx * width * 0.5 * widthProfile + asym * v * width * 0.36;

    const notch = -0.06 * Math.exp(-sx * sx * 8.0) * Math.pow(v, 2.5);
    const y = (v + notch) * length;

    const transverseCup = (1.0 - sx * sx) * cup * Math.sin(v * Math.PI * 0.92);
    const tipCurl = -curl * Math.pow(Math.max(0, v - 0.36) / 0.64, 2.0);
    const flutter = ruffle * Math.sin(sx * 4.0 + v * 5.4 + p2) * Math.pow(v, 1.35);
    const z = transverseCup + tipCurl + flutter;

    pos.setXYZ(i, x, y, z);
  }

  geom.computeVertexNormals();
  return geom;
}


export function createLeafGeometry({
  width = 0.58,
  length = 1.38,
  arch = 0.24,
  cup = 0.13,
  seed = 3,
  segX = 10,
  segY = 14,
} = {}) {
  const geom = new THREE.PlaneGeometry(1, 1, segX, segY);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const twist = (hash(seed) - 0.5) * 0.22;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    const sx = (u - 0.5) * 2.0;

    // Elongated pointed leaf with slight wider belly  and sharp tip
    const profile = Math.sin(Math.pow(v, 0.64) * Math.PI);
    const serration = 1.0 + 0.035 * Math.sin(v * 24.0) * Math.sin(v * Math.PI);
    const x = sx * width * 0.5 * (0.03 + 0.97 * profile) * serration;
    const y = v * length;

    const midribV = Math.abs(sx) * cup * profile;
    const z = midribV - arch * Math.pow(v, 1.8) + twist * sx * v;

    pos.setXYZ(i, x, y, z);
  }

  geom.computeVertexNormals();
  return geom;
}
