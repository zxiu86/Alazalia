import * as THREE from 'three';
import { type StoneRoadSystem } from './stoneRoadBuilder';
import { getGroundHeight } from './terrainMath';
import { type RoadTier } from './worldState';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Extensible descriptor for any future development animation type.
 */
export interface DevelopmentAnimationClip {
  type: 'road-upgrade';
  targetId: string;
  durationSeconds: number;
}

const PUFF_COUNT = 42;

/**
 * Independent, deterministic development animation engine.
 * Animates directional dust traveling along the upgrade path followed by
 * gradual stone-road emergence — never mutates saved WorldState.
 */
export class DevelopmentAnimationSystem {
  public readonly root = new THREE.Group();

  private readonly stoneRoads: StoneRoadSystem;
  private readonly dustGeometry: THREE.SphereGeometry;
  private readonly dustMaterial: THREE.MeshStandardMaterial;
  private readonly dustInstanced: THREE.InstancedMesh;

  // Pre-allocated scratch helpers (zero GC inside frame loop)
  private readonly _dummy = new THREE.Object3D();
  private readonly _pt = new THREE.Vector3();
  private readonly _tan = new THREE.Vector3();
  private readonly _side = new THREE.Vector3();

  // Deterministic per-puff trail offsets
  private readonly puffSeeds: Array<{
    trailLag: number;
    lateralOffset: number;
    riseHeight: number;
    maxScale: number;
    phase: number;
  }> = [];

  constructor(stoneRoads: StoneRoadSystem) {
    this.root.name = 'azalia-dev-animations';
    this.stoneRoads = stoneRoads;

    this.dustGeometry = new THREE.SphereGeometry(0.55, 10, 8);
    this.dustMaterial = new THREE.MeshStandardMaterial({
      color: 0xe3d6be,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });

    this.dustInstanced = new THREE.InstancedMesh(
      this.dustGeometry,
      this.dustMaterial,
      PUFF_COUNT,
    );
    this.dustInstanced.name = 'directional-road-dust';
    this.dustInstanced.visible = false;
    this.dustInstanced.castShadow = false;
    this.dustInstanced.receiveShadow = false;
    this.dustInstanced.frustumCulled = false;
    this.root.add(this.dustInstanced);

    // Deterministic spread along the active dust front
    for (let i = 0; i < PUFF_COUNT; i++) {
      const f1 = Math.sin(i * 12.9898) * 43758.5453;
      const r1 = f1 - Math.floor(f1);
      const f2 = Math.sin(i * 78.233 + 1.7) * 21942.173;
      const r2 = f2 - Math.floor(f2);
      const f3 = Math.sin(i * 41.123 + 4.3) * 19283.41;
      const r3 = f3 - Math.floor(f3);

      this.puffSeeds.push({
        trailLag: (i / PUFF_COUNT) * 0.24,
        lateralOffset: (r1 - 0.5) * 2.5,
        riseHeight: 0.2 + r2 * 1.15,
        maxScale: 0.45 + r3 * 0.65,
        phase: r1 * Math.PI * 2,
      });
    }
  }

  public hideEffects(): void {
    this.dustInstanced.visible = false;
  }

  /**
   * Restores all roads to the saved WorldState and clears transient dust.
   */
  public restoreWorldState(roadTiers: Record<string, RoadTier>): void {
    this.hideEffects();
    this.stoneRoads.syncFromRoadTiers(roadTiers);
  }

  /**
   * Deterministic evaluation at normalized animation progress p in [0..1].
   * Works identically for interactive preview playback and frame-by-frame rendering.
   */
  public applyRoadUpgradeAtProgress(roadId: string, progress: number): void {
    const p = clamp(progress, 0, 1);
    const curve = this.stoneRoads.getRoadCurve(roadId);
    if (!curve) return;

    // 1. Stone road emerges progressively along the path behind the leading dust front
    const reveal =
      p <= 0 ? 0 : p >= 0.92 ? 1 : smoothstep(0.08, 0.88, p);
    this.stoneRoads.setRoadReveal(roadId, reveal);

    // 2. Directional dust travels smoothly along the path and fades cleanly at the end
    if (p <= 0.01 || p >= 0.995) {
      this.dustInstanced.visible = false;
      return;
    }

    const fadeIn = smoothstep(0.01, 0.12, p);
    const fadeOut = 1 - smoothstep(0.76, 0.995, p);
    const globalEnvelope = fadeIn * fadeOut;

    if (globalEnvelope <= 0.01) {
      this.dustInstanced.visible = false;
      return;
    }

    this.dustInstanced.visible = true;
    this.dustMaterial.opacity = 0.56 * globalEnvelope;

    const headU = clamp(p * 1.12, 0, 1.08);

    for (let i = 0; i < PUFF_COUNT; i++) {
      const seed = this.puffSeeds[i];
      const u = headU - seed.trailLag;

      if (u <= 0 || u >= 1) {
        this._dummy.scale.setScalar(0.0001);
        this._dummy.position.set(0, -50, 0);
        this._dummy.updateMatrix();
        this.dustInstanced.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      curve.getPointAt(u, this._pt);
      curve.getTangentAt(u, this._tan);
      this._side.set(-this._tan.z, 0, this._tan.x).normalize();

      // Age inside the traveling dust front [0 = front tip, 1 = tail]
      const age = clamp(seed.trailLag / 0.24, 0, 1);
      const puffEnvelope = Math.sin(age * Math.PI);
      const forwardDrift = Math.sin(p * 8 + seed.phase) * 0.22;

      const px =
        this._pt.x +
        this._side.x * seed.lateralOffset * (0.65 + age * 0.55) +
        this._tan.x * forwardDrift;
      const pz =
        this._pt.z +
        this._side.z * seed.lateralOffset * (0.65 + age * 0.55) +
        this._tan.z * forwardDrift;
      const py =
        getGroundHeight(px, pz) +
        0.18 +
        seed.riseHeight * age +
        Math.sin(p * 10 + seed.phase) * 0.08;

      const s = Math.max(0.001, seed.maxScale * puffEnvelope * globalEnvelope);
      this._dummy.position.set(px, py, pz);
      this._dummy.rotation.set(0, seed.phase + p * 1.2, 0);
      this._dummy.scale.set(s * 1.25, s * 0.72, s * 1.25);
      this._dummy.updateMatrix();
      this.dustInstanced.setMatrixAt(i, this._dummy.matrix);
    }

    this.dustInstanced.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.dustGeometry.dispose();
    this.dustMaterial.dispose();
  }
}
