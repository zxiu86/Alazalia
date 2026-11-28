import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WORLD_CONFIG, type CameraPresetId } from './config';
import { getGroundHeight } from './terrainMath';

interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  overview: {
    position: new THREE.Vector3(0, 66, 102),
    target: new THREE.Vector3(0, 1.2, 0),
  },
  plaza: {
    position: new THREE.Vector3(24, 18, 34),
    target: new THREE.Vector3(0, 1.5, 0),
  },
  horizon: {
    position: new THREE.Vector3(-34, 7.2, 52),
    target: new THREE.Vector3(8, 3.0, -10),
  },
};

export class WorldCameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  private activePreset: {
    position: THREE.Vector3;
    target: THREE.Vector3;
  } | null = null;

  private readonly onChangeCallback: () => void;

  constructor(
    domElement: HTMLElement,
    aspect: number,
    isSoftwareGl: boolean,
    onChange: () => void,
  ) {
    this.onChangeCallback = onChange;

    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 700);
    this.camera.position.copy(CAMERA_PRESETS.overview.position);

    this.controls = new OrbitControls(this.camera, domElement);
    this.controls.target.copy(CAMERA_PRESETS.overview.target);

    this.controls.enableDamping = !isSoftwareGl;
    this.controls.dampingFactor = 0.055;
    this.controls.screenSpacePanning = false;
    this.controls.enableRotate = true;
    this.controls.enableZoom = true;
    this.controls.enablePan = true;

    this.controls.rotateSpeed = 0.68;
    this.controls.zoomSpeed = 0.85;
    this.controls.panSpeed = 0.82;

    this.controls.minDistance = 12;
    this.controls.maxDistance = 178;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.045;

    this.controls.update();

    this.controls.addEventListener('start', () => {
      // Cancel any automated transition immediately when user interacts
      this.activePreset = null;
    });

    this.controls.addEventListener('change', () => {
      this.enforceWorldBounds();
      this.onChangeCallback();
    });
  }

  public setPreset(presetId: CameraPresetId): void {
    const preset = CAMERA_PRESETS[presetId];
    this.activePreset = {
      position: preset.position.clone(),
      target: preset.target.clone(),
    };
    this.onChangeCallback();
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Advances smooth preset transitions and OrbitControls damping.
   * Returns true if another frame should be rendered.
   */
  public update(deltaSeconds: number): boolean {
    let needsMoreFrames = false;

    if (this.activePreset) {
      const dt = Math.min(deltaSeconds, 0.05);
      const lambda = 5.5;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        this.activePreset.position.x,
        lambda,
        dt,
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        this.activePreset.position.y,
        lambda,
        dt,
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        this.activePreset.position.z,
        lambda,
        dt,
      );

      this.controls.target.x = THREE.MathUtils.damp(
        this.controls.target.x,
        this.activePreset.target.x,
        lambda,
        dt,
      );
      this.controls.target.y = THREE.MathUtils.damp(
        this.controls.target.y,
        this.activePreset.target.y,
        lambda,
        dt,
      );
      this.controls.target.z = THREE.MathUtils.damp(
        this.controls.target.z,
        this.activePreset.target.z,
        lambda,
        dt,
      );

      const posDist = this.camera.position.distanceTo(this.activePreset.position);
      const tgtDist = this.controls.target.distanceTo(this.activePreset.target);
      if (posDist < 0.08 && tgtDist < 0.08) {
        this.camera.position.copy(this.activePreset.position);
        this.controls.target.copy(this.activePreset.target);
        this.activePreset = null;
      } else {
        needsMoreFrames = true;
      }
    }

    const dampingChanged = this.controls.update();
    this.enforceWorldBounds();
    return needsMoreFrames || dampingChanged;
  }

  private enforceWorldBounds(): void {
    // Keep orbit target inside the playable village valley
    const maxTargetR = WORLD_CONFIG.playableRadius;
    const tLen = Math.hypot(this.controls.target.x, this.controls.target.z);
    if (tLen > maxTargetR) {
      const scale = maxTargetR / tLen;
      this.controls.target.x *= scale;
      this.controls.target.z *= scale;
    }

    const groundAtTarget = getGroundHeight(
      this.controls.target.x,
      this.controls.target.z,
    );
    this.controls.target.y = THREE.MathUtils.clamp(
      this.controls.target.y,
      groundAtTarget - 0.5,
      groundAtTarget + 14,
    );

    // Prevent camera from ever dipping beneath rolling terrain
    const groundAtCamera = getGroundHeight(
      this.camera.position.x,
      this.camera.position.z,
    );
    const minCameraY = groundAtCamera + 2.2;
    if (this.camera.position.y < minCameraY) {
      this.camera.position.y = minCameraY;
    }
    if (this.camera.position.y > 145) {
      this.camera.position.y = 145;
    }
  }

  public dispose(): void {
    this.controls.dispose();
  }
}
