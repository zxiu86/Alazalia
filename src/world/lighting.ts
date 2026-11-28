import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WORLD_CONFIG } from './config';

export interface LightingOptions {
  enableShadows: boolean;
  shadowMapSize?: number;
  enableDistanceFog?: boolean;
}

/**
 * Balanced sunlit outdoor lighting rig for Cozy Stylized Realism:
 * warm golden sun key light + cool-sky/warm-earth hemisphere fill + PMREM environment.
 * Video rendering passes enableDistanceFog: false to guarantee zero distance haze.
 */
export class LightingSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  private readonly envTarget: THREE.WebGLRenderTarget;

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    optionsOrShadows: boolean | LightingOptions,
  ) {
    const opts: LightingOptions =
      typeof optionsOrShadows === 'boolean'
        ? { enableShadows: optionsOrShadows }
        : optionsOrShadows;

    const enableDistanceFog = opts.enableDistanceFog ?? true;
    if (enableDistanceFog) {
      scene.fog = new THREE.Fog(
        WORLD_CONFIG.fogColor,
        WORLD_CONFIG.fogNear,
        WORLD_CONFIG.fogFar,
      );
      scene.background = new THREE.Color(WORLD_CONFIG.fogColor);
    } else {
      scene.fog = null;
      scene.background = new THREE.Color('#c2dfef');
    }

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    this.envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = this.envTarget.texture;
    scene.environmentIntensity = 0.48;
    roomEnv.dispose();
    pmremGenerator.dispose();

    this.hemiLight = new THREE.HemisphereLight(0xd4e8fa, 0x6f7f54, 0.78);
    this.hemiLight.position.set(0, 60, 0);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0d2, 2.05);
    this.sunLight.position.set(
      WORLD_CONFIG.sunPosition.x,
      WORLD_CONFIG.sunPosition.y,
      WORLD_CONFIG.sunPosition.z,
    );
    this.sunLight.target.position.set(0, 0, 0);
    scene.add(this.sunLight.target);
    scene.add(this.sunLight);

    if (opts.enableShadows) {
      const mapSize = opts.shadowMapSize ?? 2048;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      const bound = 108;
      this.sunLight.shadow.camera.left = -bound;
      this.sunLight.shadow.camera.right = bound;
      this.sunLight.shadow.camera.top = bound;
      this.sunLight.shadow.camera.bottom = -bound;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 260;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.03;
      this.sunLight.shadow.radius = 2.5;
    }
  }

  public dispose(): void {
    this.envTarget.dispose();
  }
}
