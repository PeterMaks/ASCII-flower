import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { Vector3 } from 'three';
import {
  ASCII_RAMP,
  LOOP_DURATION,
  createLeafGeometry,
  createPetalGeometry,
  sampleBloomState,
} from '../src/flower.js';
import {
  ATLAS_COLS,
  ATLAS_ROWS,
  FRAME_COUNT,
  ROSE_LOOP_DURATION,
  createPointedPetalGeometry,
  createSepalGeometry,
  sampleKeyframeInterpolation,
} from '../src/flower2.js';

assert.equal(ASCII_RAMP, ' .-=+xX80S#@');
assert.equal(ASCII_RAMP.length, 12);

for (const geom of [
  createPetalGeometry(),
  createLeafGeometry(),
  createPointedPetalGeometry(),
  createSepalGeometry(),
]) {
  const pos = geom.attributes.position.array;
  const norm = geom.attributes.normal.array;
  assert.ok(pos.length > 0 && norm.length === pos.length);
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), 'non-finite position');
    assert.ok(Number.isFinite(norm[i]), 'non-finite normal');
  }
  geom.computeBoundingBox();
  const size = geom.boundingBox.getSize(new Vector3());
  assert.ok(size.x > 0.15 && size.y > 0.4 && size.z > 0.05, '3D geometry collapsed');
}

const s0 = sampleBloomState(0);
const sMid = sampleBloomState(LOOP_DURATION * 0.5);
const sLoop = sampleBloomState(LOOP_DURATION);
assert.ok(Math.abs(s0.bloom - 0) < 1e-6);
assert.ok(Math.abs(sMid.bloom - 1) < 1e-6);
assert.ok(Math.abs(sLoop.bloom - s0.bloom) < 1e-6);

assert.equal(ATLAS_COLS, 6);
assert.equal(ATLAS_ROWS, 6);
assert.equal(FRAME_COUNT, 36);
assert.ok(existsSync('public/flower2-atlas.webp') && statSync('public/flower2-atlas.webp').size > 10000);

const k0 = sampleKeyframeInterpolation(0);
const kMid = sampleKeyframeInterpolation(2.6);
const kEnd = sampleKeyframeInterpolation(5.2);
const kLoop = sampleKeyframeInterpolation(ROSE_LOOP_DURATION);
assert.equal(k0.frameA, 0);
assert.equal(k0.blend, 0);
assert.ok(kMid.frameA >= 15 && kMid.frameA <= 19);
assert.equal(kEnd.frameA, 35);
assert.equal(kEnd.frameB, 35);
assert.ok(Math.abs(kLoop.progress - k0.progress) < 1e-6);

console.log('verify.mjs passed');
