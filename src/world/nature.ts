import * as THREE from 'three';
import {
  mergeGeometries,
  mergeVertices,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from './config';
import { createSeededRng, isPropClearanceValid } from './layout';
import { type GroundShadeSpot } from './terrain';
import { fbm2D, getGroundHeight, getGroundSlope } from './terrainMath';

interface PlacedInstance {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  color: THREE.Color;
}

export interface NaturePlacementPlan {
  broadleafTrees: PlacedInstance[];
  slenderTrees: PlacedInstance[];
  rocksA: PlacedInstance[];
  rocksB: PlacedInstance[];
  shadeSpots: GroundShadeSpot[];
}

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed.attributes.uv) {
    nonIndexed.deleteAttribute('uv');
  }
  return nonIndexed;
}

function createSmoothOrganicSphere(radius: number): THREE.BufferGeometry {
  // Weld shared vertices so computeVertexNormals produces smooth, non-faceted shading
  const raw = new THREE.IcosahedronGeometry(radius, 2);
  if (raw.attributes.uv) {
    raw.deleteAttribute('uv');
  }
  const welded = mergeVertices(raw, 1e-4);
  raw.dispose();
  return welded;
}

function deformOrganicBlob(
  geo: THREE.BufferGeometry,
  seed: number,
  amp: number,
  squashY = 1,
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 2.3 + seed) * Math.cos(y * 2.0 - seed * 0.7) * amp +
      Math.sin(z * 2.9 + y * 1.8 + seed * 1.3) * (amp * 0.5);
    const factor = 1 + n;
    pos.setXYZ(i, x * factor, y * factor * squashY, z * factor);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildBroadleafTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const rootBase = new THREE.CylinderGeometry(0.28, 0.44, 0.75, 10);
  rootBase.translate(0, 0.15, 0);
  parts.push(normalizeForMerge(rootBase));

  const mainTrunk = new THREE.CylinderGeometry(0.16, 0.29, 2.9, 10);
  mainTrunk.translate(0, 1.45, 0);
  parts.push(normalizeForMerge(mainTrunk));

  const branchA = new THREE.CylinderGeometry(0.08, 0.14, 1.55, 8);
  branchA.rotateZ(0.52);
  branchA.rotateY(0.4);
  branchA.translate(0.45, 2.55, 0.2);
  parts.push(normalizeForMerge(branchA));

  const branchB = new THREE.CylinderGeometry(0.07, 0.13, 1.4, 8);
  branchB.rotateZ(-0.48);
  branchB.rotateY(-0.9);
  branchB.translate(-0.36, 2.42, -0.25);
  parts.push(normalizeForMerge(branchB));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildBroadleafCanopyGeometry(): THREE.BufferGeometry {
  const clusters: Array<{ x: number; y: number; z: number; r: number; sy: number; seed: number }> = [
    { x: 0.0, y: 3.9, z: 0.0, r: 1.55, sy: 0.86, seed: 1.1 },
    { x: 0.82, y: 3.45, z: 0.35, r: 1.15, sy: 0.82, seed: 2.7 },
    { x: -0.78, y: 3.55, z: -0.32, r: 1.18, sy: 0.84, seed: 4.3 },
    { x: 0.18, y: 3.4, z: -0.82, r: 1.08, sy: 0.82, seed: 5.9 },
    { x: -0.22, y: 4.55, z: 0.28, r: 1.02, sy: 0.88, seed: 7.4 },
  ];

  const parts = clusters.map((c) => {
    const geo = createSmoothOrganicSphere(c.r);
    deformOrganicBlob(geo, c.seed, 0.11, c.sy);
    geo.translate(c.x, c.y, c.z);
    return normalizeForMerge(geo);
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildSlenderTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const rootBase = new THREE.CylinderGeometry(0.22, 0.36, 0.65, 10);
  rootBase.translate(0, 0.1, 0);
  parts.push(normalizeForMerge(rootBase));

  const trunk = new THREE.CylinderGeometry(0.11, 0.23, 2.4, 10);
  trunk.translate(0, 1.15, 0);
  parts.push(normalizeForMerge(trunk));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildSlenderCanopyGeometry(): THREE.BufferGeometry {
  const tiers: Array<{ x: number; y: number; z: number; rx: number; ry: number; seed: number }> = [
    { x: 0.0, y: 2.45, z: 0.0, rx: 1.15, ry: 1.25, seed: 3.2 },
    { x: 0.08, y: 3.5, z: -0.05, rx: 0.96, ry: 1.2, seed: 6.1 },
    { x: -0.06, y: 4.5, z: 0.06, rx: 0.75, ry: 1.1, seed: 8.8 },
    { x: 0.02, y: 5.35, z: 0.0, rx: 0.48, ry: 0.95, seed: 11.4 },
  ];

  const parts = tiers.map((t) => {
    const geo = createSmoothOrganicSphere(1);
    deformOrganicBlob(geo, t.seed, 0.1, 1);
    geo.scale(t.rx, t.ry, t.rx);
    geo.translate(t.x, t.y, t.z);
    return normalizeForMerge(geo);
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildRockGeometry(seed: number, sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const geo = createSmoothOrganicSphere(1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const n =
      Math.sin(x * 2.1 + seed) * Math.cos(z * 2.3 - seed) * 0.16 +
      Math.sin(y * 3.4 + x * 1.7 + seed * 1.9) * 0.08;

    x *= (1 + n) * sx;
    z *= (1 + n) * sz;
    y *= (1 + n * 0.7) * sy;

    if (y < -0.25 * sy) {
      y = -0.25 * sy + (y + 0.25 * sy) * 0.3;
    }
    pos.setXYZ(i, x, y + sy * 0.18, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates deterministic, balanced placement for trees and rocks,
 * leaving the Central Plaza, 4 Districts, and Roads completely open.
 */
export function createNaturePlacementPlan(): NaturePlacementPlan {
  const rng = createSeededRng(42077);

  const broadleafTrees: PlacedInstance[] = [];
  const slenderTrees: PlacedInstance[] = [];
  const rocksA: PlacedInstance[] = [];
  const rocksB: PlacedInstance[] = [];
  const shadeSpots: GroundShadeSpot[] = [];

  const treeBroadPalette = [
    new THREE.Color('#64884d'),
    new THREE.Color('#6f9354'),
    new THREE.Color('#5a7c45'),
    new THREE.Color('#7a9b5a'),
  ];
  const treeSlenderPalette = [
    new THREE.Color('#547748'),
    new THREE.Color('#4c6e42'),
    new THREE.Color('#5f834e'),
  ];
  const rockPalette = [
    new THREE.Color('#8e897f'),
    new THREE.Color('#7f7b73'),
    new THREE.Color('#9a9284'),
    new THREE.Color('#76786e'),
  ];

  const occupiedTrees: Array<{ x: number; z: number; minSep: number }> = [];

  // Place natural tree groves in outer valley & between districts
  const targetTrees = 96;
  let attempts = 0;
  while (occupiedTrees.length < targetTrees && attempts < 2600) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const radius = 28 + Math.pow(rng(), 0.72) * 126;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    if (Math.abs(x) > 165 || Math.abs(z) > 165) continue;
    if (!isPropClearanceValid(x, z, 3.2)) continue;

    // Encourage organic clumping into soft groves via noise mask
    const groveNoise = fbm2D(x * 0.032 + 5.1, z * 0.032 - 3.7, 2);
    if (groveNoise < -0.18 && rng() < 0.72) continue;

    const slope = getGroundSlope(x, z);
    if (slope > 0.34) continue;

    let tooClose = false;
    for (const prev of occupiedTrees) {
      const dx = x - prev.x;
      const dz = z - prev.z;
      if (dx * dx + dz * dz < prev.minSep * prev.minSep) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const y = getGroundHeight(x, z) - 0.12;
    const isSlender = rng() < 0.36;
    const scale = isSlender ? 0.82 + rng() * 0.44 : 0.8 + rng() * 0.42;

    const instance: PlacedInstance = {
      x,
      y,
      z,
      scale,
      rotY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.06,
      tiltZ: (rng() - 0.5) * 0.06,
      color: (isSlender
        ? treeSlenderPalette[Math.floor(rng() * treeSlenderPalette.length)]
        : treeBroadPalette[Math.floor(rng() * treeBroadPalette.length)]
      ).clone(),
    };

    if (isSlender) {
      slenderTrees.push(instance);
    } else {
      broadleafTrees.push(instance);
    }

    occupiedTrees.push({ x, z, minSep: 6.2 + rng() * 3.5 });
    shadeSpots.push({
      x,
      z,
      radius: (isSlender ? 2.6 : 3.4) * scale,
      strength: 0.24,
    });
  }

  // Place natural stone outcrops near groves, hillsides, and outer margins
  const targetRocks = 58;
  let rockAttempts = 0;
  let placedRocks = 0;

  while (placedRocks < targetRocks && rockAttempts < 1800) {
    rockAttempts++;
    const angle = rng() * Math.PI * 2;
    const radius = 32 + Math.pow(rng(), 0.75) * 124;
    const baseX = Math.cos(angle) * radius;
    const baseZ = Math.sin(angle) * radius;

    if (Math.abs(baseX) > 165 || Math.abs(baseZ) > 165) continue;
    if (!isPropClearanceValid(baseX, baseZ, 2.5)) continue;

    // Cluster 1-3 boulders naturally
    const clusterCount = 1 + Math.floor(rng() * 3);
    for (let c = 0; c < clusterCount && placedRocks < targetRocks; c++) {
      const rx = baseX + (c === 0 ? 0 : (rng() - 0.5) * 3.8);
      const rz = baseZ + (c === 0 ? 0 : (rng() - 0.5) * 3.8);
      if (!isPropClearanceValid(rx, rz, 2.0)) continue;

      const ry = getGroundHeight(rx, rz) - 0.14;
      const scale = c === 0 ? 0.75 + rng() * 0.85 : 0.42 + rng() * 0.55;
      const inst: PlacedInstance = {
        x: rx,
        y: ry,
        z: rz,
        scale,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.18,
        tiltZ: (rng() - 0.5) * 0.18,
        color: rockPalette[Math.floor(rng() * rockPalette.length)].clone(),
      };

      if (placedRocks % 2 === 0) {
        rocksA.push(inst);
      } else {
        rocksB.push(inst);
      }

      shadeSpots.push({
        x: rx,
        z: rz,
        radius: 1.5 * scale,
        strength: 0.18,
      });
      placedRocks++;
    }
  }

  return {
    broadleafTrees,
    slenderTrees,
    rocksA,
    rocksB,
    shadeSpots,
  };
}

function populateInstancedMesh(
  mesh: THREE.InstancedMesh,
  instances: readonly PlacedInstance[],
  applyColors: boolean,
): void {
  const dummy = new THREE.Object3D();
  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    dummy.position.set(inst.x, inst.y, inst.z);
    dummy.rotation.set(inst.tiltX, inst.rotY, inst.tiltZ);
    dummy.scale.setScalar(inst.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (applyColors) {
      mesh.setColorAt(i, inst.color);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (applyColors && mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  mesh.computeBoundingSphere();
}

export class NatureSystem {
  public readonly root = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(plan: NaturePlacementPlan, enableShadows: boolean) {
    this.root.name = 'azalia-nature';

    const barkMat = new THREE.MeshStandardMaterial({
      color: PALETTE.trunkLight,
      roughness: 0.92,
      metalness: 0.0,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.74,
      metalness: 0.0,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
    });

    this.materials.push(barkMat, canopyMat, rockMat);

    // 1. Broadleaf trees (instanced trunks + instanced canopies)
    if (plan.broadleafTrees.length > 0) {
      const trunkGeo = buildBroadleafTrunkGeometry();
      const canopyGeo = buildBroadleafCanopyGeometry();
      this.geometries.push(trunkGeo, canopyGeo);

      const trunkInst = new THREE.InstancedMesh(
        trunkGeo,
        barkMat,
        plan.broadleafTrees.length,
      );
      trunkInst.name = 'broadleaf-trunks';
      trunkInst.castShadow = enableShadows;
      trunkInst.receiveShadow = enableShadows;
      populateInstancedMesh(trunkInst, plan.broadleafTrees, false);

      const canopyInst = new THREE.InstancedMesh(
        canopyGeo,
        canopyMat,
        plan.broadleafTrees.length,
      );
      canopyInst.name = 'broadleaf-canopies';
      canopyInst.castShadow = enableShadows;
      canopyInst.receiveShadow = enableShadows;
      populateInstancedMesh(canopyInst, plan.broadleafTrees, true);

      this.root.add(trunkInst, canopyInst);
    }

    // 2. Slender meadow trees (instanced trunks + instanced canopies)
    if (plan.slenderTrees.length > 0) {
      const trunkGeo = buildSlenderTrunkGeometry();
      const canopyGeo = buildSlenderCanopyGeometry();
      this.geometries.push(trunkGeo, canopyGeo);

      const trunkInst = new THREE.InstancedMesh(
        trunkGeo,
        barkMat,
        plan.slenderTrees.length,
      );
      trunkInst.name = 'slender-trunks';
      trunkInst.castShadow = enableShadows;
      trunkInst.receiveShadow = enableShadows;
      populateInstancedMesh(trunkInst, plan.slenderTrees, false);

      const canopyInst = new THREE.InstancedMesh(
        canopyGeo,
        canopyMat,
        plan.slenderTrees.length,
      );
      canopyInst.name = 'slender-canopies';
      canopyInst.castShadow = enableShadows;
      canopyInst.receiveShadow = enableShadows;
      populateInstancedMesh(canopyInst, plan.slenderTrees, true);

      this.root.add(trunkInst, canopyInst);
    }

    // 3. Natural rocks / boulders (2 organic sculpted variants)
    if (plan.rocksA.length > 0) {
      const rockGeoA = buildRockGeometry(2.5, 1.25, 0.72, 1.0);
      this.geometries.push(rockGeoA);
      const rockInstA = new THREE.InstancedMesh(
        rockGeoA,
        rockMat,
        plan.rocksA.length,
      );
      rockInstA.name = 'meadow-rocks-a';
      rockInstA.castShadow = enableShadows;
      rockInstA.receiveShadow = enableShadows;
      populateInstancedMesh(rockInstA, plan.rocksA, true);
      this.root.add(rockInstA);
    }

    if (plan.rocksB.length > 0) {
      const rockGeoB = buildRockGeometry(7.9, 1.05, 0.85, 1.3);
      this.geometries.push(rockGeoB);
      const rockInstB = new THREE.InstancedMesh(
        rockGeoB,
        rockMat,
        plan.rocksB.length,
      );
      rockInstB.name = 'meadow-rocks-b';
      rockInstB.castShadow = enableShadows;
      rockInstB.receiveShadow = enableShadows;
      populateInstancedMesh(rockInstB, plan.rocksB, true);
      this.root.add(rockInstB);
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
