import {
  CENTRAL_PLAZA,
  DISTRICTS,
  ROADS,
  type DistrictDefinition,
  type Point2D,
  type RoadDefinition,
} from './config';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export function sampleRoadSpline(
  road: RoadDefinition,
  samplesPerSegment = 14,
): Point2D[] {
  const pts = road.controlPoints;
  if (pts.length < 2) {
    return [...pts];
  }

  const sampled: Point2D[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const steps = i === pts.length - 2 ? samplesPerSegment : samplesPerSegment;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      sampled.push({
        x: catmullRom1D(p0.x, p1.x, p2.x, p3.x, t),
        z: catmullRom1D(p0.z, p1.z, p2.z, p3.z, t),
      });
    }
  }
  sampled.push({ ...pts[pts.length - 1] });
  return sampled;
}

interface SampledRoad {
  definition: RoadDefinition;
  points: Point2D[];
}

const SAMPLED_ROADS: SampledRoad[] = ROADS.map((road) => ({
  definition: road,
  points: sampleRoadSpline(road, 16),
}));

export function getSampledRoads(): readonly SampledRoad[] {
  return SAMPLED_ROADS;
}

function distanceToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-8) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

export interface RoadProximity {
  distance: number;
  coreFactor: number;
  shoulderFactor: number;
  road: RoadDefinition | null;
}

export function getRoadProximity(x: number, z: number): RoadProximity {
  let minDistSq = Infinity;
  let closestRoad: RoadDefinition | null = null;

  for (const sampled of SAMPLED_ROADS) {
    const pts = sampled.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const dSq = distanceToSegmentSq(
        x,
        z,
        pts[i].x,
        pts[i].z,
        pts[i + 1].x,
        pts[i + 1].z,
      );
      if (dSq < minDistSq) {
        minDistSq = dSq;
        closestRoad = sampled.definition;
      }
    }
  }

  const distance = Math.sqrt(minDistSq);
  if (!closestRoad) {
    return { distance, coreFactor: 0, shoulderFactor: 0, road: null };
  }

  const coreFactor =
    1 - smoothstep(closestRoad.halfWidth * 0.55, closestRoad.halfWidth + 0.85, distance);
  const shoulderFactor =
    1 -
    smoothstep(
      closestRoad.halfWidth,
      closestRoad.halfWidth + closestRoad.shoulderWidth,
      distance,
    );

  return {
    distance,
    coreFactor,
    shoulderFactor,
    road: closestRoad,
  };
}

function organicRadiusOffset(dx: number, dz: number, seed: number, amplitude: number): number {
  const angle = Math.atan2(dz, dx);
  return (
    Math.sin(angle * 3 + seed) * amplitude +
    Math.cos(angle * 5 - seed * 1.7) * (amplitude * 0.55)
  );
}

export function getPlazaFactor(x: number, z: number, feather = 7): number {
  const dx = x - CENTRAL_PLAZA.center.x;
  const dz = z - CENTRAL_PLAZA.center.z;
  const dist = Math.hypot(dx, dz);
  const organicRadius =
    CENTRAL_PLAZA.radius + organicRadiusOffset(dx, dz, CENTRAL_PLAZA.edgeSeed, 1.8);
  return 1 - smoothstep(organicRadius - feather * 0.45, organicRadius + feather, dist);
}

export interface DistrictInfluence {
  factor: number;
  district: DistrictDefinition | null;
}

export function getDistrictInfluence(
  x: number,
  z: number,
  feather = 8,
): DistrictInfluence {
  let bestFactor = 0;
  let bestDistrict: DistrictDefinition | null = null;

  for (const district of DISTRICTS) {
    const dx = x - district.center.x;
    const dz = z - district.center.z;
    const dist = Math.hypot(dx, dz);
    const organicRadius =
      district.radius + organicRadiusOffset(dx, dz, district.edgeSeed, 2.2);
    const factor =
      1 - smoothstep(organicRadius - feather * 0.35, organicRadius + feather, dist);

    if (factor > bestFactor) {
      bestFactor = factor;
      bestDistrict = district;
    }
  }

  return {
    factor: bestFactor,
    district: bestDistrict,
  };
}

/**
 * Checks whether a world position (x, z) is safe for natural props (trees/rocks),
 * strictly preserving the central square, all four empty districts, and road corridors.
 */
export function isPropClearanceValid(
  x: number,
  z: number,
  propBuffer = 2.5,
): boolean {
  const plazaDist = Math.hypot(
    x - CENTRAL_PLAZA.center.x,
    z - CENTRAL_PLAZA.center.z,
  );
  if (plazaDist < CENTRAL_PLAZA.radius + propBuffer + 3.0) {
    return false;
  }

  for (const district of DISTRICTS) {
    const dDist = Math.hypot(x - district.center.x, z - district.center.z);
    if (dDist < district.radius + propBuffer + 2.5) {
      return false;
    }
  }

  const roadInfo = getRoadProximity(x, z);
  if (roadInfo.distance < (roadInfo.road?.halfWidth ?? 1.7) + propBuffer + 2.6) {
    return false;
  }

  return true;
}
