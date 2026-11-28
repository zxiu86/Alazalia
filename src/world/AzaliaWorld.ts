import * as THREE from 'three';
import { type CameraPose } from '../studio/cameraPath';
import { type DevAnimTimelineConfig } from '../studio/renderQueue';
import {
  WorldCameraController,
  type CameraControlMode,
  type CameraSnapshot,
} from './camera';
import { type CameraPresetId } from './config';
import { DevelopmentAnimationSystem } from './developmentAnimation';
import { DistrictRegistry, type WorldZoneSnapshot } from './districts';
import { LightingSystem } from './lighting';
import { createNaturePlacementPlan, NatureSystem } from './nature';
import { createWorldRenderer, waitAfterSoftwareDraw } from './renderer';
import { RoadNetwork } from './roads';
import { SkyDome } from './sky';
import { StoneRoadSystem } from './stoneRoadBuilder';
import { TerrainSystem } from './terrain';
import { getGroundHeight } from './terrainMath';
import { type AzaliaWorldStateData, type WorldStateStore } from './worldState';

export interface AzaliaWorldCallbacks {
  onReady?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onCameraMove?: (snapshot: CameraSnapshot) => void;
}

/**
 * AZALIA — World Orchestrator.
 * Composes terrain, empty districts, organic roads, upgraded stone roads,
 * independent development animations, nature, sky, lighting, and Camera Studio.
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
  private readonly stoneRoads: StoneRoadSystem;
  private readonly devAnim: DevelopmentAnimationSystem;
  private readonly nature: NatureSystem;
  private readonly cameraController: WorldCameraController;
  private readonly callbacks: AzaliaWorldCallbacks;
  private readonly worldStateStore: WorldStateStore;
  private readonly unsubscribeWorldState: () => void;

  private lastFrameTimeMs = performance.now();
  private lastCameraNotifyMs = 0;
  private frameId = 0;
  private timerIds = new Set<number>();
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;

  // Independent real-time development animation preview state
  private activeDevPreview: {
    roadId: string;
    duration: number;
    elapsed: number;
    onProgress?: (p: number) => void;
    onComplete?: () => void;
  } | null = null;

  constructor(
    container: HTMLElement,
    worldStateStore: WorldStateStore,
    callbacks: AzaliaWorldCallbacks = {},
  ) {
    this.container = container;
    this.worldStateStore = worldStateStore;
    this.callbacks = callbacks;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const rendererBundle = createWorldRenderer(container, width, height);
    this.renderer = rendererBundle.renderer;
    this.isSoftwareGl = rendererBundle.isSoftwareGl;

    this.scene = new THREE.Scene();

    // 1. Sky & Horizon Atmosphere
    this.sky = new SkyDome({ clearHorizon: false });
    this.scene.add(this.sky.mesh);

    // 2. Lighting & Environment
    this.lighting = new LightingSystem(this.scene, this.renderer, {
      enableShadows: !this.isSoftwareGl,
      enableDistanceFog: true,
    });

    // 3. Plan deterministic nature positions first so terrain can bake soft dappled shade
    const naturePlan = createNaturePlacementPlan();

    // 4. Rolling Meadow Terrain + Integrated Organic Dirt Roads & Clearings
    this.terrain = new TerrainSystem(
      rendererBundle.maxAnisotropy,
      naturePlan.shadeSpots,
    );
    this.scene.add(this.terrain.mesh);

    // 5. Empty Geographic Districts & Road Network Registries
    this.districts = new DistrictRegistry();
    this.roads = new RoadNetwork();
    this.scene.add(this.districts.root);
    this.scene.add(this.roads.root);

    // 6. Upgraded Stone Roads & Independent Development Animation System
    this.stoneRoads = new StoneRoadSystem(rendererBundle.maxAnisotropy);
    this.scene.add(this.stoneRoads.root);

    this.devAnim = new DevelopmentAnimationSystem(this.stoneRoads);
    this.scene.add(this.devAnim.root);

    // Sync initial saved WorldState
    this.syncSavedWorldState(this.worldStateStore.getSnapshot());
    this.unsubscribeWorldState = this.worldStateStore.subscribe((snap) => {
      if (!this.activeDevPreview) {
        this.syncSavedWorldState(snap);
      }
    });

    // 7. Natural Environment (Instanced composite trees & sculpted rocks)
    this.nature = new NatureSystem(naturePlan, !this.isSoftwareGl);
    this.scene.add(this.nature.root);

    // 8. Reserved empty container for future village structures
    this.futureBuildingsGroup = new THREE.Group();
    this.futureBuildingsGroup.name = 'azalia-future-buildings';
    this.scene.add(this.futureBuildingsGroup);

    // 9. Camera & Smooth Studio Controls
    this.cameraController = new WorldCameraController(
      this.renderer.domElement,
      width / height,
      this.isSoftwareGl,
      () => {
        this.notifyCameraMoved();
        this.requestRender();
      },
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraController.camera);
    }

    this.bindEvents();
    this.lastFrameTimeMs = performance.now();
    this.notifyCameraMoved(true);
    this.requestRender();
    this.callbacks.onReady?.();
  }

  public syncSavedWorldState(snapshot: AzaliaWorldStateData): void {
    this.devAnim.restoreWorldState(snapshot.roads);
    this.requestRender();
  }

  // --- Independent Development Animation Preview API ---

  public startRoadUpgradePreview(
    roadId: string,
    durationSeconds = 4.5,
    onProgress?: (progress: number) => void,
    onComplete?: () => void,
  ): void {
    // Restore base world first, then set target road to start of upgrade (0)
    this.devAnim.restoreWorldState(this.worldStateStore.getSnapshot().roads);
    this.devAnim.applyRoadUpgradeAtProgress(roadId, 0);

    this.activeDevPreview = {
      roadId,
      duration: Math.max(1, durationSeconds),
      elapsed: 0,
      onProgress,
      onComplete,
    };
    this.lastFrameTimeMs = performance.now();
    this.requestRender();
  }

  public stopRoadUpgradePreview(restoreSaved = true): void {
    this.activeDevPreview = null;
    this.devAnim.hideEffects();
    if (restoreSaved) {
      this.syncSavedWorldState(this.worldStateStore.getSnapshot());
    }
    this.requestRender();
  }

  // --- Timeline Scrubbing & Preview API ---

  public applyTimelineSample(
    pose: CameraPose,
    fov: number,
    devAnimConfig: DevAnimTimelineConfig,
    timeSeconds: number,
    lockOrbit = true,
  ): void {
    this.cameraController.setTimelineLock(lockOrbit);
    this.cameraController.setCameraPose(pose.position, pose.lookAt, fov);

    this.devAnim.restoreWorldState(this.worldStateStore.getSnapshot().roads);
    if (devAnimConfig.enabled) {
      const localT = timeSeconds - devAnimConfig.startTime;
      if (localT >= 0) {
        const normP = Math.min(1, localT / Math.max(0.5, devAnimConfig.duration));
        this.devAnim.applyRoadUpgradeAtProgress(devAnimConfig.roadId, normP);
      }
    }
    this.notifyCameraMoved(true);
    this.requestRender();
  }

  public releaseTimelineControl(): void {
    this.cameraController.setTimelineLock(false);
    this.syncSavedWorldState(this.worldStateStore.getSnapshot());
  }

  // --- Camera Studio API ---

  public setCameraPreset(presetId: CameraPresetId): void {
    this.cameraController.setPreset(presetId);
  }

  public setCameraControlMode(mode: CameraControlMode): void {
    this.cameraController.setControlMode(mode);
  }

  public setCameraMoveSpeed(speed: number): void {
    this.cameraController.setMoveSpeed(speed);
  }

  public setCameraRotationSpeed(speed: number): void {
    this.cameraController.setRotationSpeed(speed);
  }

  public setCameraPrecisionStop(enabled: boolean): void {
    this.cameraController.setPrecisionStop(enabled);
  }

  public setCameraFov(fov: number): void {
    this.cameraController.setFov(fov);
  }

  public setCameraHeight(heightY: number): void {
    this.cameraController.setCameraHeight(heightY);
  }

  public setCameraPose(
    pos: { x: number; y: number; z: number },
    lookAt: { x: number; y: number; z: number },
    fov?: number,
  ): void {
    this.cameraController.setCameraPose(pos, lookAt, fov);
    this.notifyCameraMoved(true);
  }

  public nudgeCamera(dxLocal: number, dyWorld: number, dzLocal: number): void {
    this.cameraController.nudgeCamera(dxLocal, dyWorld, dzLocal);
    this.notifyCameraMoved(true);
  }

  public getCameraSnapshot(): CameraSnapshot {
    return this.cameraController.getSnapshot();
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

  private notifyCameraMoved(force = false): void {
    if (!this.callbacks.onCameraMove) return;
    const now = performance.now();
    if (!force && now - this.lastCameraNotifyMs < 110) return;
    this.lastCameraNotifyMs = now;
    this.callbacks.onCameraMove(this.cameraController.getSnapshot());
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
      const delta = Math.max(0.001, Math.min(0.1, (now - this.lastFrameTimeMs) / 1000));
      this.lastFrameTimeMs = now;

      let needsMore = this.cameraController.update(delta);

      if (this.activeDevPreview) {
        this.activeDevPreview.elapsed += delta;
        const p = Math.min(
          1,
          this.activeDevPreview.elapsed / this.activeDevPreview.duration,
        );
        this.devAnim.applyRoadUpgradeAtProgress(this.activeDevPreview.roadId, p);
        this.activeDevPreview.onProgress?.(p);

        if (p >= 1) {
          const doneCb = this.activeDevPreview.onComplete;
          this.activeDevPreview = null;
          doneCb?.();
        } else {
          needsMore = true;
        }
      }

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
    this.unsubscribeWorldState();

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
    this.devAnim.dispose();
    this.stoneRoads.dispose();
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
