import * as THREE from 'three';
import { WorldCameraController } from './camera';
import { type CameraPresetId } from './config';
import { DistrictRegistry, type WorldZoneSnapshot } from './districts';
import { LightingSystem } from './lighting';
import { createNaturePlacementPlan, NatureSystem } from './nature';
import { createWorldRenderer, waitAfterSoftwareDraw } from './renderer';
import { RoadNetwork } from './roads';
import { SkyDome } from './sky';
import { TerrainSystem } from './terrain';
import { getGroundHeight } from './terrainMath';

export interface AzaliaWorldCallbacks {
  onReady?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

/**
 * AZALIA — Phase 1 World Orchestrator.
 * Composes the base terrain, empty central square, 4 empty districts,
 * organic curved roads, natural trees/rocks, sky, lighting, and camera.
 * Designed for seamless future expansion (buildings, props, follower milestones).
 */
export class AzaliaWorld {
  public readonly scene: THREE.Scene;
  public readonly futureBuildingsGroup: THREE.Group;

  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly isSoftwareGl: boolean;
  private readonly sky: SkyDome;
  private readonly lighting: LightingSystem;
  private readonly terrain: TerrainSystem;
  private readonly districts: DistrictRegistry;
  private readonly roads: RoadNetwork;
  private readonly nature: NatureSystem;
  private readonly cameraController: WorldCameraController;
  private readonly callbacks: AzaliaWorldCallbacks;

  private lastFrameTimeMs = performance.now();
  private frameId = 0;
  private timerIds = new Set<number>();
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: AzaliaWorldCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const rendererBundle = createWorldRenderer(container, width, height);
    this.renderer = rendererBundle.renderer;
    this.isSoftwareGl = rendererBundle.isSoftwareGl;

    this.scene = new THREE.Scene();

    // 1. Sky & Horizon Atmosphere
    this.sky = new SkyDome();
    this.scene.add(this.sky.mesh);

    // 2. Lighting & Environment
    this.lighting = new LightingSystem(
      this.scene,
      this.renderer,
      !this.isSoftwareGl,
    );

    // 3. Plan deterministic nature positions first so terrain can bake soft dappled shade
    const naturePlan = createNaturePlacementPlan();

    // 4. Rolling Meadow Terrain + Integrated Organic Roads & Clearings
    this.terrain = new TerrainSystem(
      rendererBundle.maxAnisotropy,
      naturePlan.shadeSpots,
    );
    this.scene.add(this.terrain.mesh);

    // 5. Empty Geographic Districts & Road Network Registries (Phase 2 extension points)
    this.districts = new DistrictRegistry();
    this.roads = new RoadNetwork();
    this.scene.add(this.districts.root);
    this.scene.add(this.roads.root);

    // 6. Natural Environment (Instanced composite trees & sculpted rocks)
    this.nature = new NatureSystem(naturePlan, !this.isSoftwareGl);
    this.scene.add(this.nature.root);

    // 7. Reserved empty container for future village structures
    this.futureBuildingsGroup = new THREE.Group();
    this.futureBuildingsGroup.name = 'azalia-future-buildings';
    this.scene.add(this.futureBuildingsGroup);

    // 8. Camera & Smooth Orbit Controls
    this.cameraController = new WorldCameraController(
      this.renderer.domElement,
      width / height,
      this.isSoftwareGl,
      () => this.requestRender(),
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraController.camera);
    }

    this.bindEvents();
    this.lastFrameTimeMs = performance.now();
    this.requestRender();
    this.callbacks.onReady?.();
  }

  public setCameraPreset(presetId: CameraPresetId): void {
    this.cameraController.setPreset(presetId);
  }

  public getCentralPlaza(): WorldZoneSnapshot {
    return this.districts.getCentralPlaza();
  }

  public getDistricts(): WorldZoneSnapshot[] {
    return this.districts.getDistricts();
  }

  public getGroundHeightAt(x: number, z: number): number {
    return getGroundHeight(x, z);
  }

  public requestRender = (): void => {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }

    this.renderBusy = true;
    this.frameId = window.requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;

      const now = performance.now();
      const delta = Math.max(0.001, (now - this.lastFrameTimeMs) / 1000);
      this.lastFrameTimeMs = now;
      const needsMore = this.cameraController.update(delta);

      this.renderer.render(this.scene, this.cameraController.camera);

      const finishFrame = () => {
        this.renderBusy = false;
        if (this.disposed) return;
        if (needsMore || this.renderDirty) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        waitAfterSoftwareDraw(
          this.renderer,
          (id) => this.timerIds.add(id),
          finishFrame,
        );
      } else {
        finishFrame();
      }
    });
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.cameraController.setAspect(width / height);
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.requestRender();
  };

  private handleContextLost = (event: Event): void => {
    event.preventDefault();
    window.cancelAnimationFrame(this.frameId);
    this.callbacks.onContextLost?.();
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextRestored?.();
    this.requestRender();
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.handleContextLost,
    );
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    window.cancelAnimationFrame(this.frameId);
    for (const id of this.timerIds) {
      window.clearTimeout(id);
    }
    this.timerIds.clear();

    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.handleContextLost,
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );

    this.cameraController.dispose();
    this.nature.dispose();
    this.roads.dispose();
    this.districts.dispose();
    this.terrain.dispose();
    this.lighting.dispose();
    this.sky.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
