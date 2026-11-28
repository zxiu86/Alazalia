import assert from 'node:assert/strict';
import test from 'node:test';
import { CENTRAL_PLAZA, DISTRICTS, ROADS } from './config';
import {
  getDistrictInfluence,
  getPlazaFactor,
  getRoadProximity,
  getSampledRoads,
  isPropClearanceValid,
} from './layout';
import { getGroundHeight, getGroundSlope } from './terrainMath';

test('central plaza is gently graded, finite, and deterministic', () => {
  const centerH = getGroundHeight(CENTRAL_PLAZA.center.x, CENTRAL_PLAZA.center.z);
  assert.ok(Number.isFinite(centerH));
  assert.ok(Math.abs(centerH - CENTRAL_PLAZA.targetHeight) < 0.3);
  assert.equal(centerH, getGroundHeight(0, 0));

  const slope = getGroundSlope(0, 0);
  assert.ok(slope < 0.12, `expected gentle slope at plaza center, got ${slope}`);
});

test('all four residential districts are well-spaced and gently graded', () => {
  assert.equal(DISTRICTS.length, 4);

  for (const district of DISTRICTS) {
    const h = getGroundHeight(district.center.x, district.center.z);
    assert.ok(Number.isFinite(h));
    assert.ok(
      Math.abs(h - district.targetHeight) < 0.5,
      `district ${district.id} height ${h} too far from target ${district.targetHeight}`,
    );
    const slope = getGroundSlope(district.center.x, district.center.z);
    assert.ok(slope < 0.18, `district ${district.id} slope ${slope} too steep`);

    const influence = getDistrictInfluence(district.center.x, district.center.z);
    assert.equal(influence.district?.id, district.id);
    assert.ok(influence.factor > 0.9);
  }
});

test('outer perimeter rises softly into low surrounding hills', () => {
  const innerH = getGroundHeight(0, 0);
  const outerHeights = [
    getGroundHeight(145, 0),
    getGroundHeight(-145, 0),
    getGroundHeight(0, 145),
    getGroundHeight(0, -145),
  ];

  for (const h of outerHeights) {
    assert.ok(h > innerH + 2.5, `expected outer hill ${h} to rise above inner ${innerH}`);
    assert.ok(h < 20, `expected outer hill ${h} to stay low and gentle`);
  }
});

test('roads connect the central plaza perimeter to all four districts', () => {
  const sampledRoads = getSampledRoads();
  assert.equal(sampledRoads.length, ROADS.length);

  for (const sampled of sampledRoads) {
    const start = sampled.points[0];
    const end = sampled.points[sampled.points.length - 1];
    const district = DISTRICTS.find((d) => d.id === sampled.definition.districtId);
    assert.ok(district, 'road must match a district');

    const startDistFromPlaza = Math.hypot(start.x, start.z);
    assert.ok(
      startDistFromPlaza <= CENTRAL_PLAZA.radius,
      `road ${sampled.definition.id} start should meet central plaza`,
    );

    const endDistFromDistrict = Math.hypot(
      end.x - district.center.x,
      end.z - district.center.z,
    );
    assert.ok(
      endDistFromDistrict <= district.radius * 0.55,
      `road ${sampled.definition.id} end should reach district ${district.id}`,
    );

    const mid = sampled.points[Math.floor(sampled.points.length / 2)];
    const proximity = getRoadProximity(mid.x, mid.z);
    assert.ok(proximity.distance < 0.05);
    assert.ok(proximity.coreFactor > 0.95);
  }
});

test('prop clearance strictly protects empty plaza, 4 districts, and roads', () => {
  assert.equal(isPropClearanceValid(0, 0), false);
  assert.ok(getPlazaFactor(0, 0) > 0.95);

  for (const district of DISTRICTS) {
    assert.equal(
      isPropClearanceValid(district.center.x, district.center.z),
      false,
      `district ${district.id} center must forbid trees/rocks`,
    );
  }

  for (const sampled of getSampledRoads()) {
    const mid = sampled.points[Math.floor(sampled.points.length / 2)];
    assert.equal(
      isPropClearanceValid(mid.x, mid.z),
      false,
      `road ${sampled.definition.id} must forbid trees/rocks`,
    );
  }

  // Far natural meadow between districts should allow trees/rocks
  assert.equal(isPropClearanceValid(0, -68), true);
  assert.equal(isPropClearanceValid(88, 12), true);
});
