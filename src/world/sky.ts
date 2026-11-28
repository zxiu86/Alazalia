import * as THREE from 'three';
import { WORLD_CONFIG } from './config';

export interface SkyDomeOptions {
  /** When true (used in Video Renderer), keeps horizon sharp without hazy mist. */
  clearHorizon?: boolean;
}

/**
 * Lightweight natural sky dome matching the Cozy Stylized Realism atmosphere.
 */
export class SkyDome {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.SphereGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor(options: SkyDomeOptions = {}) {
    this.geometry = new THREE.SphereGeometry(320, 32, 20);

    const sunDir = new THREE.Vector3(
      WORLD_CONFIG.sunPosition.x,
      WORLD_CONFIG.sunPosition.y,
      WORLD_CONFIG.sunPosition.z,
    ).normalize();

    const horizonColor = options.clearHorizon
      ? new THREE.Color('#c2dfef')
      : new THREE.Color(WORLD_CONFIG.fogColor);

    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: sunDir },
        uZenithColor: { value: new THREE.Color('#6f9ec9') },
        uMidSkyColor: { value: new THREE.Color('#a4cbe3') },
        uHorizonColor: { value: horizonColor },
        uSunColor: { value: new THREE.Color('#fff4d6') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldDir;
        uniform vec3 uSunDir;
        uniform vec3 uZenithColor;
        uniform vec3 uMidSkyColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
          sky = mix(sky, uZenithColor, smoothstep(0.24, 0.85, h));

          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 10.0) * 0.22;
          float disc = smoothstep(0.9965, 0.9992, sunDot) * 0.55;
          sky += uSunColor * (halo + disc);

          float band = sin(dir.x * 5.2 + dir.z * 3.1) * cos(dir.z * 4.4 - dir.x * 2.3);
          float cloudMask = smoothstep(0.14, 0.55, h) * (1.0 - smoothstep(0.55, 0.92, h));
          float wisp = smoothstep(0.15, 0.75, band) * cloudMask * 0.085;
          sky = mix(sky, vec3(0.97, 0.98, 0.96), wisp);

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'azalia-sky-dome';
    this.mesh.frustumCulled = false;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
