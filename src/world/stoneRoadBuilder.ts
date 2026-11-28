import * as THREE from 'three';
import { ROADS, type RoadDefinition } from './config';
import { createSeededRng, getSampledRoads } from './layout';
import { getGroundHeight } from './terrainMath';
import { type RoadTier } from './worldState';

function createCobbleTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const width = 512;
  const height = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const cctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bctx = bumpCanvas.getContext('2d');

  if (!cctx || !bctx) {
    throw new Error('Failed to create 2D canvas context for stone road textures');
  }

  // Transparent background so road edges feather naturally onto grass
  cctx.clearRect(0, 0, width, height);
  bctx.fillStyle = '#404040';
  bctx.fillRect(0, 0, width, height);

  // Soft mortar base band across the center 82% of width (V axis = Y)
  const mortarGrad = cctx.createLinearGradient(0, 0, 0, height);
  mortarGrad.addColorStop(0.0, 'rgba(126, 118, 96, 0.0)');
  mortarGrad.addColorStop(0.1, 'rgba(126, 118, 96, 0.72)');
  mortarGrad.addColorStop(0.22, 'rgba(130, 121, 99, 0.96)');
  mortarGrad.addColorStop(0.78, 'rgba(130, 121, 99, 0.96)');
  mortarGrad.addColorStop(0.9, 'rgba(126, 118, 96, 0.72)');
  mortarGrad.addColorStop(1.0, 'rgba(126, 118, 96, 0.0)');
  cctx.fillStyle = mortarGrad;
  cctx.fillRect(0, 0, width, height);

  const rng = createSeededRng(77123);
  const stoneColors = [
    '#bfb6a4',
    '#b2a996',
    '#c7beac',
    '#a79f8d',
    '#b8b1a0',
  ];

  const cols = 10;
  const rows = 8;
  const cellW = width / cols;
  const cellH = (height * 0.76) / rows;
  const yOffset = height * 0.12;

  for (let row = 0; row < rows; row++) {
    const rowShift = (row % 2) * (cellW * 0.45);
    for (let col = -1; col <= cols; col++) {
      const cx = col * cellW + rowShift + (rng() - 0.5) * 6;
      const cy = yOffset + (row + 0.5) * cellH + (rng() - 0.5) * 4;
      const rw = cellW * (0.41 + rng() * 0.07);
      const rh = cellH * (0.39 + rng() * 0.07);
      const tone = stoneColors[Math.floor(rng() * stoneColors.length)];

      // Alpha fades slightly on outermost stone rows for organic integration
      const edgeFade =
        row === 0 || row === rows - 1 ? 0.82 : 0.98;

      const drawStone = (
        ctx: CanvasRenderingContext2D,
        fill: string,
        alpha: number,
        extraShrink = 0,
      ) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, cy);
        ctx.rotate((rng() - 0.5) * 0.14);
        ctx.fillStyle = fill;
        ctx.beginPath();
        const rx = Math.max(4, rw - extraShrink);
        const ry = Math.max(4, rh - extraShrink);
        ctx.roundRect(-rx, -ry, rx * 2, ry * 2, Math.min(rx, ry) * 0.45);
        ctx.fill();
        ctx.restore();
      };

      drawStone(cctx, tone, edgeFade, 0);
      drawStone(bctx, '#dadada', edgeFade, 1);

      // Subtle top-left stone bevel highlight
      drawStone(cctx, 'rgba(244, 238, 224, 0.22)', edgeFade, 3);
    }
  }

  // Subtle weathered stone curb stones along top/bottom borders
  for (let i = 0; i < 14; i++) {
    const x = (i + 0.5) * (width / 14);
    for (const borderY of [height * 0.1, height * 0.9]) {
      cctx.fillStyle = stoneColors[(i * 3) % stoneColors.length];
      cctx.globalAlpha = 0.88;
      cctx.beginPath();
      cctx.roundRect(x - 14, borderY - 10, 28, 20, 7);
      cctx.fill();

      bctx.fillStyle = '#e4e4e4';
      bctx.globalAlpha = 0.9;
      bctx.beginPath();
      bctx.roundRect(x - 14, borderY - 10, 28, 20, 7);
      bctx.fill();
    }
  }
  cctx.globalAlpha = 1;
  bctx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = Math.min(8, maxAnisotropy);
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

function buildRoadRibbonGeometry(
  road: RoadDefinition,
  curve: THREE.CatmullRomCurve3,
): THREE.BufferGeometry {
  const lengthSegments = 72;
  const widthSegments = 6;
  const halfW = road.halfWidth * 1.18;

  const positions: number[] = [];
  const uvs: number[] = [];
  const roadUAttr: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();

  const totalLength = curve.getLength();
  const repeatU = Math.max(2, totalLength / 4.2);

  for (let i = 0; i <= lengthSegments; i++) {
    const u = i / lengthSegments;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tan);
    side.set(-tan.z, 0, tan.x).normalize();

    for (let j = 0; j <= widthSegments; j++) {
      const v = j / widthSegments;
      const offset = (v - 0.5) * 2 * halfW;
      const wx = pt.x + side.x * offset;
      const wz = pt.z + side.z * offset;
      const wy = getGroundHeight(wx, wz) + 0.045;

      positions.push(wx, wy, wz);
      uvs.push(u * repeatU, v);
      roadUAttr.push(u);
    }
  }

  const rowStride = widthSegments + 1;
  for (let i = 0; i < lengthSegments; i++) {
    for (let j = 0; j < widthSegments; j++) {
      const a = i * rowStride + j;
      const b = (i + 1) * rowStride + j;
      const c = (i + 1) * rowStride + (j + 1);
      const d = i * rowStride + (j + 1);

      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aRoadU', new THREE.Float32BufferAttribute(roadUAttr, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface StoneRoadEntry {
  roadId: string;
  curve: THREE.CatmullRomCurve3;
  mesh: THREE.Mesh;
  uniforms: {
    uRevealProgress: { value: number };
  };
}

/**
 * Manages the upgraded stone cobblestone road meshes for all village roads,
 * supporting deterministic progressive reveal [0..1] along each road spline.
 */
export class StoneRoadSystem {
  public readonly root = new THREE.Group();
  private readonly entries = new Map<string, StoneRoadEntry>();
  private readonly textures: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture };
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(maxAnisotropy: number) {
    this.root.name = 'azalia-stone-roads';
    this.textures = createCobbleTextures(maxAnisotropy);

    const sampledRoads = getSampledRoads();
    for (const sampled of sampledRoads) {
      const points3D = sampled.points.map(
        (p) => new THREE.Vector3(p.x, getGroundHeight(p.x, p.z) + 0.04, p.z),
      );
      const curve = new THREE.CatmullRomCurve3(points3D, false, 'centripetal', 0.5);
      const geometry = buildRoadRibbonGeometry(sampled.definition, curve);
      this.geometries.push(geometry);

      const uniforms = {
        uRevealProgress: { value: 0 },
      };

      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.map,
        bumpMap: this.textures.bumpMap,
        bumpScale: 0.14,
        roughness: 0.84,
        metalness: 0.02,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });

      material.onBeforeCompile = (shader) => {
        shader.uniforms.uRevealProgress = uniforms.uRevealProgress;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute float aRoadU;
            varying float vRoadU;
            uniform float uRevealProgress;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vRoadU = aRoadU;
            float settleZone = smoothstep(uRevealProgress - 0.08, uRevealProgress, aRoadU);
            transformed.y -= settleZone * 0.07;`,
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            varying float vRoadU;
            uniform float uRevealProgress;`,
          )
          .replace(
            '#include <dithering_fragment>',
            `float revealMask = 1.0 - smoothstep(max(0.0, uRevealProgress - 0.05), max(0.001, uRevealProgress), vRoadU);
            float endFade = smoothstep(0.0, 0.04, vRoadU) * (1.0 - smoothstep(0.95, 1.0, vRoadU));
            gl_FragColor.a *= revealMask * endFade;
            if (gl_FragColor.a < 0.01) discard;
            #include <dithering_fragment>`,
          );
      };

      this.materials.push(material);

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `stone-${sampled.definition.id}`;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.visible = false;
      mesh.renderOrder = 2;

      this.root.add(mesh);
      this.entries.set(sampled.definition.id, {
        roadId: sampled.definition.id,
        curve,
        mesh,
        uniforms,
      });
    }
  }

  public getRoadCurve(roadId: string): THREE.CatmullRomCurve3 | undefined {
    return this.entries.get(roadId)?.curve;
  }

  public setRoadReveal(roadId: string, progress: number): void {
    const entry = this.entries.get(roadId);
    if (!entry) return;
    const clamped = Math.max(0, Math.min(1, progress));
    entry.uniforms.uRevealProgress.value = clamped;
    entry.mesh.visible = clamped > 0.002;
  }

  public syncFromRoadTiers(tiers: Record<string, RoadTier>): void {
    for (const road of ROADS) {
      const tier = tiers[road.id] ?? 'dirt';
      this.setRoadReveal(road.id, tier === 'stone' ? 1 : 0);
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.map.dispose();
    this.textures.bumpMap.dispose();
  }
}
