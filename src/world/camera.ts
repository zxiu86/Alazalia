import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WORLD_CONFIG, type CameraPresetId } from './config';
import { getGroundHeight } from './terrainMath';
import { type Vec3 } from '../studio/cameraPath';

export type CameraControlMode = 'orbit' | 'free';

export interface CameraSnapshot {
  position: Vec3;
  lookAt: Vec3;
  fov: number;
}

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

  private readonly domElement: HTMLElement;
  private readonly isSoftwareGl: boolean;
  private readonly onChangeCallback: () => void;

  private mode: CameraControlMode = 'orbit';
  private moveSpeed = 24;
  private rotationSpeed = 0.68;
  private precisionStop = true;
  private lockedByTimeline = false;

  private activePreset: {
    position: THREE.Vector3;
    target: THREE.Vector3;
  } | null = null;

  private readonly keysDown = new Set<string>();
  private isFreeDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private yaw = 0;
  private pitch = -0.4;

  // Scratch vectors (zero GC in loop)
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _move = new THREE.Vector3();
  private readonly _lookDir = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);

  constructor(
    domElement: HTMLElement,
    aspect: number,
    isSoftwareGl: boolean,
    onChange: () => void,
  ) {
    this.domElement = domElement;
    this.isSoftwareGl = isSoftwareGl;
    this.onChangeCallback = onChange;

    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 700);
    this.camera.position.copy(CAMERA_PRESETS.overview.position);

    this.controls = new OrbitControls(this.camera, domElement);
    this.controls.target.copy(CAMERA_PRESETS.overview.target);

    this.applyPrecisionDamping();
    this.controls.screenSpacePanning = false;
    this.controls.enableRotate = true;
    this.controls.enableZoom = true;
    this.controls.enablePan = true;

    this.controls.rotateSpeed = this.rotationSpeed;
    this.controls.zoomSpeed = 0.85;
    this.controls.panSpeed = 0.82;

    this.controls.minDistance = 6;
    this.controls.maxDistance = 190;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;

    this.controls.update();
    this.syncEulerFromCamera();

    this.controls.addEventListener('start', () => {
      this.activePreset = null;
    });

    this.controls.addEventListener('change', () => {
      this.enforceWorldBounds();
      this.onChangeCallback();
    });

    this.bindInputEvents();
  }

  public getMode(): CameraControlMode {
    return this.mode;
  }

  public setControlMode(mode: CameraControlMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.activePreset = null;

    if (mode === 'free') {
      this.controls.enabled = false;
      this.syncEulerFromCamera();
    } else {
      // Place orbit target smoothly 22m ahead along current look vector
      this.camera.getWorldDirection(this._lookDir);
      this.controls.target
        .copy(this.camera.position)
        .addScaledVector(this._lookDir, 22);
      this.enforceWorldBounds();
      this.controls.enabled = !this.lockedByTimeline;
      this.controls.update();
    }
    this.onChangeCallback();
  }

  public setTimelineLock(locked: boolean): void {
    this.lockedByTimeline = locked;
    this.controls.enabled = !locked && this.mode === 'orbit';
  }

  public setMoveSpeed(speed: number): void {
    this.moveSpeed = THREE.MathUtils.clamp(speed, 4, 70);
  }

  public setRotationSpeed(speed: number): void {
    this.rotationSpeed = THREE.MathUtils.clamp(speed, 0.15, 1.5);
    this.controls.rotateSpeed = this.rotationSpeed;
  }

  public setPrecisionStop(enabled: boolean): void {
    this.precisionStop = enabled;
    this.applyPrecisionDamping();
  }

  public setFov(fov: number): void {
    this.camera.fov = THREE.MathUtils.clamp(fov, 24, 75);
    this.camera.updateProjectionMatrix();
    this.onChangeCallback();
  }

  public setCameraHeight(y: number): void {
    this.activePreset = null;
    const groundY = getGroundHeight(
      this.camera.position.x,
      this.camera.position.z,
    );
    const clampedY = THREE.MathUtils.clamp(y, groundY + 1.5, 145);
    const dy = clampedY - this.camera.position.y;
    this.camera.position.y = clampedY;
    if (this.mode === 'orbit') {
      this.controls.target.y += dy * 0.45;
      this.controls.update();
    }
    this.enforceWorldBounds();
    this.onChangeCallback();
  }

  public setCameraPose(position: Vec3, lookAt: Vec3, fov?: number): void {
    this.activePreset = null;
    this.camera.position.set(position.x, position.y, position.z);
    if (typeof fov === 'number') {
      this.camera.fov = THREE.MathUtils.clamp(fov, 24, 75);
      this.camera.updateProjectionMatrix();
    }
    this.controls.target.set(lookAt.x, lookAt.y, lookAt.z);
    this.camera.lookAt(this.controls.target);
    this.syncEulerFromCamera();
    this.onChangeCallback();
  }

  public getSnapshot(): CameraSnapshot {
    if (this.mode === 'free') {
      this.camera.getWorldDirection(this._lookDir);
      const tgtX = this.camera.position.x + this._lookDir.x * 22;
      const tgtY = this.camera.position.y + this._lookDir.y * 22;
      const tgtZ = this.camera.position.z + this._lookDir.z * 22;
      return {
        position: {
          x: Number(this.camera.position.x.toFixed(2)),
          y: Number(this.camera.position.y.toFixed(2)),
          z: Number(this.camera.position.z.toFixed(2)),
        },
        lookAt: {
          x: Number(tgtX.toFixed(2)),
          y: Number(tgtY.toFixed(2)),
          z: Number(tgtZ.toFixed(2)),
        },
        fov: Math.round(this.camera.fov),
      };
    }

    return {
      position: {
        x: Number(this.camera.position.x.toFixed(2)),
        y: Number(this.camera.position.y.toFixed(2)),
        z: Number(this.camera.position.z.toFixed(2)),
      },
      lookAt: {
        x: Number(this.controls.target.x.toFixed(2)),
        y: Number(this.controls.target.y.toFixed(2)),
        z: Number(this.controls.target.z.toFixed(2)),
      },
      fov: Math.round(this.camera.fov),
    };
  }

  public nudgeCamera(dxLocal: number, dyWorld: number, dzLocal: number): void {
    this.activePreset = null;
    this.camera.getWorldDirection(this._forward);
    this._forward.y = 0;
    if (this._forward.lengthSq() < 1e-5) {
      this._forward.set(0, 0, -1);
    }
    this._forward.normalize();
    this._right.crossVectors(this._forward, this._worldUp).normalize();

    this._move
      .set(0, 0, 0)
      .addScaledVector(this._right, dxLocal)
      .addScaledVector(this._forward, dzLocal);
    this._move.y = dyWorld;

    this.camera.position.add(this._move);
    if (this.mode === 'orbit') {
      this.controls.target.add(this._move);
      this.controls.update();
    }
    this.enforceWorldBounds();
    this.onChangeCallback();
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

  public update(deltaSeconds: number): boolean {
    if (this.lockedByTimeline) {
      return false;
    }

    let needsMoreFrames = false;
    const dt = Math.min(deltaSeconds, 0.05);

    // 1. Direct WASD / Arrow / Q-E studio movement (stops immediately on release)
    if (this.keysDown.size > 0) {
      this.activePreset = null;
      let moveForward = 0;
      let moveRight = 0;
      let moveUp = 0;

      if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) moveForward += 1;
      if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) moveForward -= 1;
      if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) moveRight += 1;
      if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) moveRight -= 1;
      if (this.keysDown.has('KeyE')) moveUp += 1;
      if (this.keysDown.has('KeyQ')) moveUp -= 1;

      if (moveForward !== 0 || moveRight !== 0 || moveUp !== 0) {
        this.camera.getWorldDirection(this._forward);
        this._forward.y = 0;
        if (this._forward.lengthSq() < 1e-5) this._forward.set(0, 0, -1);
        this._forward.normalize();
        this._right.crossVectors(this._forward, this._worldUp).normalize();

        this._move.set(0, 0, 0);
        this._move.addScaledVector(this._forward, moveForward);
        this._move.addScaledVector(this._right, moveRight);
        if (this._move.lengthSq() > 0) {
          this._move.normalize();
        }
        this._move.multiplyScalar(this.moveSpeed * dt);
        this._move.y += moveUp * (this.moveSpeed * 0.72) * dt;

        this.camera.position.add(this._move);
        if (this.mode === 'orbit') {
          this.controls.target.add(this._move);
        }
        needsMoreFrames = true;
      }
    }

    // 2. Smooth preset interpolation
    if (this.activePreset) {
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

      if (this.mode === 'free') {
        this.camera.lookAt(this.controls.target);
        this.syncEulerFromCamera();
      }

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

    if (this.mode === 'orbit') {
      const dampingChanged = this.controls.update();
      this.enforceWorldBounds();
      return needsMoreFrames || dampingChanged;
    }

    this.enforceWorldBounds();
    return needsMoreFrames;
  }

  private applyPrecisionDamping(): void {
    if (this.isSoftwareGl) {
      this.controls.enableDamping = false;
      return;
    }
    // Tighter damping when precisionStop is enabled prevents slippery drifting after release
    this.controls.enableDamping = !this.precisionStop ? true : true;
    this.controls.dampingFactor = this.precisionStop ? 0.18 : 0.06;
  }

  private syncEulerFromCamera(): void {
    this.camera.getWorldDirection(this._lookDir);
    this.yaw = Math.atan2(-this._lookDir.x, -this._lookDir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(this._lookDir.y, -0.98, 0.98));
  }

  private applyFreeLook(): void {
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
  }

  private enforceWorldBounds(): void {
    const maxR = WORLD_CONFIG.halfSize - 12;
    const camR = Math.hypot(this.camera.position.x, this.camera.position.z);
    if (camR > maxR) {
      const scale = maxR / camR;
      this.camera.position.x *= scale;
      this.camera.position.z *= scale;
    }

    const maxTargetR = WORLD_CONFIG.playableRadius + 24;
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
      groundAtTarget + 24,
    );

    const groundAtCamera = getGroundHeight(
      this.camera.position.x,
      this.camera.position.z,
    );
    this.camera.position.y = THREE.MathUtils.clamp(
      this.camera.position.y,
      groundAtCamera + 1.5,
      145,
    );
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT')
    ) {
      return;
    }
    const navKeys = [
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'KeyQ',
      'KeyE',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ];
    if (navKeys.includes(event.code)) {
      this.keysDown.add(event.code);
      this.onChangeCallback();
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.code);
  };

  private handlePointerDown = (event: PointerEvent): void => {
    if (this.mode !== 'free' || this.lockedByTimeline) return;
    this.isFreeDragging = true;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.domElement.setPointerCapture?.(event.pointerId);
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (this.mode !== 'free' || !this.isFreeDragging || this.lockedByTimeline) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    const sensitivity = 0.0028 * this.rotationSpeed;
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * sensitivity,
      -Math.PI / 2 + 0.08,
      Math.PI / 2 - 0.08,
    );
    this.applyFreeLook();
    this.onChangeCallback();
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.isFreeDragging) return;
    this.isFreeDragging = false;
    this.domElement.releasePointerCapture?.(event.pointerId);
  };

  private handleWheel = (event: WheelEvent): void => {
    if (this.mode !== 'free' || this.lockedByTimeline) return;
    event.preventDefault();
    this.camera.getWorldDirection(this._forward);
    const step = -Math.sign(event.deltaY) * (this.moveSpeed * 0.14);
    this.camera.position.addScaledVector(this._forward, step);
    this.enforceWorldBounds();
    this.onChangeCallback();
  };

  private bindInputEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    this.controls.dispose();
  }
}
