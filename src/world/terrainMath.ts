import { CENTRAL_PLAZA } from './config';
import {
  getDistrictInfluence,
  getPlazaFactor,
  getRoadProximity,
  lerp,
  smoothstep,
} from './layout';

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * (valueNoise2D(x * frequency, z * frequency) * 2 - 1);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.04;
  }

  return value / norm;
}

/**
 * Deterministic terrain elevation at world coordinates (x, z).
 * Produces gentle rolling meadows, softly graded empty plaza & 4 districts,
 * smooth curved road grades, and soft low perimeter hills.
 */
export function getGroundHeight(x: number, z: number): number {
  const radialDist = Math.hypot(x, z);

  // Base gentle valley undulations
  const broadRoll = fbm2D(x * 0.011 + 4.2, z * 0.011 - 2.7, 3) * 2.1;
  const mediumSwell = fbm2D(x * 0.028 - 9.1, z * 0.028 + 6.4, 3) * 0.65;
  const fineVariation = fbm2D(x * 0.075 + 1.5, z * 0.075 - 3.3, 2) * 0.14;

  let height = 1.45 + broadRoll + mediumSwell + fineVariation;

  // Low, natural rolling hills framing the outer edge of the world
  const outerHillFactor = smoothstep(88, 174, radialDist);
  const hillRidge = 0.55 + 0.45 * fbm2D(x * 0.017 + 12.1, z * 0.017 + 5.8, 3);
  height += outerHillFactor * (4.5 + hillRidge * 9.5);

  // Softly grade the Central Village Square (still keeps tiny natural swell)
  const plazaFactor = getPlazaFactor(x, z, 9);
  if (plazaFactor > 0) {
    const plazaTarget = CENTRAL_PLAZA.targetHeight + fineVariation * 0.25;
    height = lerp(height, plazaTarget, plazaFactor * 0.94);
  }

  // Softly grade each of the 4 empty residential districts
  const districtInfo = getDistrictInfluence(x, z, 10);
  if (districtInfo.factor > 0 && districtInfo.district) {
    const districtTarget =
      districtInfo.district.targetHeight + fineVariation * 0.4 + mediumSwell * 0.12;
    height = lerp(height, districtTarget, districtInfo.factor * 0.88);
  }

  // Gently smooth along road corridors so paths never feel awkwardly tilted
  const roadInfo = getRoadProximity(x, z);
  if (roadInfo.shoulderFactor > 0) {
    const avgNeighbour =
      (getRawValleyHeight(x + 2.5, z) +
        getRawValleyHeight(x - 2.5, z) +
        getRawValleyHeight(x, z + 2.5) +
        getRawValleyHeight(x, z - 2.5)) *
      0.25;
    height = lerp(height, avgNeighbour, roadInfo.shoulderFactor * 0.35);
  }

  return height;
}

function getRawValleyHeight(x: number, z: number): number {
  const broadRoll = fbm2D(x * 0.011 + 4.2, z * 0.011 - 2.7, 3) * 2.1;
  const mediumSwell = fbm2D(x * 0.028 - 9.1, z * 0.028 + 6.4, 3) * 0.65;
  return 1.45 + broadRoll + mediumSwell;
}

export function getGroundSlope(x: number, z: number, step = 1.0): number {
  const hL = getGroundHeight(x - step, z);
  const hR = getGroundHeight(x + step, z);
  const hD = getGroundHeight(x, z - step);
  const hU = getGroundHeight(x, z + step);
  const dx = (hR - hL) / (2 * step);
  const dz = (hU - hD) / (2 * step);
  return Math.hypot(dx, dz);
}
