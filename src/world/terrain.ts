import * as THREE from 'three';
import {
  CENTRAL_PLAZA,
  DISTRICTS,
  PALETTE,
  WORLD_CONFIG,
  type Point2D,
} from './config';
import { createSeededRng, getSampledRoads } from './layout';
import { fbm2D, getGroundHeight, getGroundSlope } from './terrainMath';

export interface GroundShadeSpot {
  x: number;
  z: number;
  radius: number;
  strength: number;
}

function worldToCanvas(x: number, z: number, texSize: number): Point2D {
  const u = (x + WORLD_CONFIG.halfSize) / WORLD_CONFIG.size;
  const v = (z + WORLD_CONFIG.halfSize) / WORLD_CONFIG.size;
  return {
    x: u * texSize,
    z: v * texSize,
  };
}

function createTerrainAlbedoTexture(
  maxAnisotropy: number,
  shadeSpots: readonly GroundShadeSpot[],
): THREE.CanvasTexture {
  const size = WORLD_CONFIG.textureResolution;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for terrain texture');
  }

  // 1. Base meadow grass field
  ctx.fillStyle = PALETTE.grassBase;
  ctx.fillRect(0, 0, size, size);

  // 2. Smooth biome & elevation/slope shading grid (256x256 -> upscaled smoothly)
  const grid = 256;
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = grid;
  gridCanvas.height = grid;
  const gctx = gridCanvas.getContext('2d');
  if (gctx) {
    const img = gctx.createImageData(grid, grid);
    const data = img.data;

    for (let py = 0; py < grid; py++) {
      const wz = ((py + 0.5) / grid - 0.5) * WORLD_CONFIG.size;
      for (let px = 0; px < grid; px++) {
        const wx = ((px + 0.5) / grid - 0.5) * WORLD_CONFIG.size;
        const h = getGroundHeight(wx, wz);
        const slope = getGroundSlope(wx, wz, 1.4);
        const macroNoise = fbm2D(wx * 0.025 + 3.1, wz * 0.025 - 4.7, 3);
        const microNoise = fbm2D(wx * 0.09 - 7.3, wz * 0.09 + 2.2, 2);

        // Calm sage/olive meadow palette with subtle sunlit warmth
        let r = 112 + macroNoise * 14 + microNoise * 6;
        let g = 144 + macroNoise * 16 + microNoise * 7;
        let b = 86 + macroNoise * 8 + microNoise * 4;

        // Higher outer hills become slightly cooler/deeper tranquil forest green
        const hillBlend = Math.max(0, Math.min(1, (h - 3.2) / 9.0));
        r = r * (1 - hillBlend * 0.16) + 86 * (hillBlend * 0.16);
        g = g * (1 - hillBlend * 0.12) + 118 * (hillBlend * 0.12);
        b = b * (1 - hillBlend * 0.1) + 72 * (hillBlend * 0.1);

        // Gentle warm earth peek on steeper slopes
        const slopeBlend = Math.max(0, Math.min(1, (slope - 0.22) * 2.2));
        r = r * (1 - slopeBlend * 0.45) + 148 * (slopeBlend * 0.45);
        g = g * (1 - slopeBlend * 0.45) + 132 * (slopeBlend * 0.45);
        b = b * (1 - slopeBlend * 0.45) + 98 * (slopeBlend * 0.45);

        const idx = (py * grid + px) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(r)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[idx + 3] = 255;
      }
    }
    gctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(gridCanvas, 0, 0, size, size);
  }

  // 3. Soft organic clearings for the 4 empty residential districts
  const pxPerMeter = size / WORLD_CONFIG.size;
  for (const district of DISTRICTS) {
    const pos = worldToCanvas(district.center.x, district.center.z, size);
    const radiusPx = (district.radius + 7) * pxPerMeter;
    const grad = ctx.createRadialGradient(
      pos.x,
      pos.z,
      radiusPx * 0.12,
      pos.x,
      pos.z,
      radiusPx,
    );
    grad.addColorStop(0, 'rgba(146, 174, 108, 0.56)');
    grad.addColorStop(0.55, 'rgba(136, 166, 102, 0.36)');
    grad.addColorStop(1, 'rgba(136, 166, 102, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pos.x, pos.z, radiusPx, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Curved organic dirt paths connecting the Central Plaza to the 4 Districts
  const sampledRoads = getSampledRoads();
  const rng = createSeededRng(20261128);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const road of sampledRoads) {
    const pts = road.points.map((pt) => worldToCanvas(pt.x, pt.z, size));

    const traceRoad = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].z);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].z);
      }
    };

    // Soft mossy-earth shoulder
    ctx.strokeStyle = 'rgba(148, 152, 102, 0.45)';
    ctx.lineWidth = (road.definition.halfWidth * 2 + road.definition.shoulderWidth * 1.9) * pxPerMeter;
    traceRoad();
    ctx.stroke();

    // Warm soil border
    ctx.strokeStyle = 'rgba(169, 149, 114, 0.72)';
    ctx.lineWidth = (road.definition.halfWidth * 2 + 0.9) * pxPerMeter;
    traceRoad();
    ctx.stroke();

    // Packed earth trail core
    ctx.strokeStyle = PALETTE.roadCore;
    ctx.lineWidth = road.definition.halfWidth * 1.78 * pxPerMeter;
    traceRoad();
    ctx.stroke();

    // Organic dappled earth & grass-encroachment flecks along path borders
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let s = 0; s < 5; s++) {
        const t = rng();
        const px = a.x + (b.x - a.x) * t + (rng() - 0.5) * road.definition.halfWidth * 2.4 * pxPerMeter;
        const pz = a.z + (b.z - a.z) * t + (rng() - 0.5) * road.definition.halfWidth * 2.4 * pxPerMeter;
        const rad = (0.35 + rng() * 0.75) * pxPerMeter;
        ctx.fillStyle =
          rng() < 0.5 ? 'rgba(136, 154, 98, 0.34)' : 'rgba(186, 166, 132, 0.36)';
        ctx.beginPath();
        ctx.arc(px, pz, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Softly feather the district arrival end into the open meadow clearing
    const endPt = pts[pts.length - 1];
    const endGrad = ctx.createRadialGradient(
      endPt.x,
      endPt.z,
      0,
      endPt.x,
      endPt.z,
      road.definition.halfWidth * 3.4 * pxPerMeter,
    );
    endGrad.addColorStop(0, 'rgba(179, 155, 119, 0.42)');
    endGrad.addColorStop(0.65, 'rgba(148, 166, 108, 0.28)');
    endGrad.addColorStop(1, 'rgba(148, 166, 108, 0)');
    ctx.fillStyle = endGrad;
    ctx.beginPath();
    ctx.arc(endPt.x, endPt.z, road.definition.halfWidth * 3.4 * pxPerMeter, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Organic Central Village Square clearing layered cleanly over road starts
  {
    const pos = worldToCanvas(
      CENTRAL_PLAZA.center.x,
      CENTRAL_PLAZA.center.z,
      size,
    );
    const outerPx = (CENTRAL_PLAZA.radius + 7.5) * pxPerMeter;
    const grad = ctx.createRadialGradient(
      pos.x,
      pos.z,
      outerPx * 0.16,
      pos.x,
      pos.z,
      outerPx,
    );
    grad.addColorStop(0, 'rgba(183, 163, 126, 0.96)');
    grad.addColorStop(0.46, 'rgba(176, 160, 124, 0.82)');
    grad.addColorStop(0.74, 'rgba(146, 164, 108, 0.42)');
    grad.addColorStop(1, 'rgba(146, 164, 108, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pos.x, pos.z, outerPx, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Crisp organic meadow specks (clover, sunlit turf, subtle wildflower flecks)
  for (let i = 0; i < 8000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 0.55 + rng() * 1.15;
    const roll = rng();
    if (roll < 0.48) {
      ctx.fillStyle = 'rgba(145, 174, 106, 0.2)';
    } else if (roll < 0.88) {
      ctx.fillStyle = 'rgba(82, 110, 62, 0.16)';
    } else {
      ctx.fillStyle = 'rgba(240, 232, 194, 0.22)';
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 7. Soft ambient dappled shade under trees and boulder outcrops
  for (const spot of shadeSpots) {
    const pos = worldToCanvas(spot.x, spot.z, size);
    const radPx = spot.radius * pxPerMeter;
    const grad = ctx.createRadialGradient(pos.x, pos.z, 0, pos.x, pos.z, radPx);
    grad.addColorStop(0, `rgba(45, 62, 36, ${spot.strength})`);
    grad.addColorStop(0.6, `rgba(52, 70, 40, ${spot.strength * 0.45})`);
    grad.addColorStop(1, 'rgba(52, 70, 40, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pos.x, pos.z, radPx, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

function createTerrainDetailBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = WORLD_CONFIG.detailTextureResolution;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for terrain detail texture');
  }

  const img = ctx.createImageData(size, size);
  const rng = createSeededRng(9901);

  for (let i = 0; i < size * size; i++) {
    const base = 124 + (rng() - 0.5) * 42;
    const idx = i * 4;
    img.data[idx] = base;
    img.data[idx + 1] = base;
    img.data[idx + 2] = base;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Add soft organic grass-tuft strokes seamlessly wrapped
  ctx.strokeStyle = 'rgba(175, 175, 175, 0.25)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 900; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 3 + rng() * 5;
    const angle = (rng() - 0.5) * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(angle) * len, y - Math.cos(angle) * len);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(52, 52);
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

export class TerrainSystem {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly albedoTexture: THREE.CanvasTexture;
  private readonly bumpTexture: THREE.CanvasTexture;

  constructor(
    maxAnisotropy: number,
    shadeSpots: readonly GroundShadeSpot[],
  ) {
    const segs = WORLD_CONFIG.terrainSegments;
    this.geometry = new THREE.PlaneGeometry(
      WORLD_CONFIG.size,
      WORLD_CONFIG.size,
      segs,
      segs,
    );
    this.geometry.rotateX(-Math.PI / 2);

    const positions = this.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      positions.setY(i, getGroundHeight(x, z));
    }
    positions.needsUpdate = true;
    this.geometry.computeVertexNormals();

    this.albedoTexture = createTerrainAlbedoTexture(maxAnisotropy, shadeSpots);
    this.bumpTexture = createTerrainDetailBumpTexture(maxAnisotropy);

    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.albedoTexture,
      bumpMap: this.bumpTexture,
      bumpScale: 0.16,
      roughness: 0.92,
      metalness: 0.0,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'azalia-terrain';
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.albedoTexture.dispose();
    this.bumpTexture.dispose();
    this.material.dispose();
  }
}
