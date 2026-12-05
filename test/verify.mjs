import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import {
  ASCII_RAMP,
  LOOP_DURATION,
  createLeafGeometry,
  createPetalGeometry,
  sampleBloomState,
} from '../src/flower.js';

assert.equal(ASCII_RAMP, ' .-=+xX80S#@');
assert.equal(ASCII_RAMP.length, 12);

for (const geom of [createPetalGeometry(), createLeafGeometry()]) {
  const pos = geom.attributes.position.array;
  const norm = geom.attributes.normal.array;
  assert.ok(pos.length > 0 && norm.length === pos.length);
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), 'non-finite position');
    assert.ok(Number.isFinite(norm[i]), 'non-finite normal');
  }
  geom.computeBoundingBox();
  const size = geom.boundingBox.getSize(new Vector3());
  assert.ok(size.x > 0.2 && size.y > 0.5, 'geometry collapsed');
}

const s0 = sampleBloomState(0);
const sMid = sampleBloomState(LOOP_DURATION * 0.5);
const sLoop = sampleBloomState(LOOP_DURATION);
assert.ok(Math.abs(s0.bloom - 0) < 1e-6);
assert.ok(Math.abs(sMid.bloom - 1) < 1e-6);
assert.ok(Math.abs(sLoop.bloom - s0.bloom) < 1e-6);

console.log('verify.mjs passed');
