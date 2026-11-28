import * as THREE from 'three';
import {
  CENTRAL_PLAZA,
  DISTRICTS,
  type DistrictDefinition,
  type DistrictId,
} from './config';
import { getDistrictInfluence, getPlazaFactor } from './layout';
import { getGroundHeight } from './terrainMath';

export interface WorldZoneSnapshot {
  id: string;
  nameAr: string;
  nameEn: string;
  center: THREE.Vector3;
  radius: number;
}

/**
 * Future-ready geographic registry for the empty Central Plaza and 4 empty Districts.
 * Intentionally creates NO buildings, walls, plots, or props in Phase 1.
 */
export class DistrictRegistry {
  public readonly root = new THREE.Group();

  constructor() {
    this.root.name = 'azalia-districts-registry';
  }

  public getCentralPlaza(): WorldZoneSnapshot {
    const { x, z } = CENTRAL_PLAZA.center;
    return {
      id: CENTRAL_PLAZA.id,
      nameAr: CENTRAL_PLAZA.nameAr,
      nameEn: CENTRAL_PLAZA.nameEn,
      center: new THREE.Vector3(x, getGroundHeight(x, z), z),
      radius: CENTRAL_PLAZA.radius,
    };
  }

  public getDistricts(): WorldZoneSnapshot[] {
    return DISTRICTS.map((d) => ({
      id: d.id,
      nameAr: d.nameAr,
      nameEn: d.nameEn,
      center: new THREE.Vector3(
        d.center.x,
        getGroundHeight(d.center.x, d.center.z),
        d.center.z,
      ),
      radius: d.radius,
    }));
  }

  public getDistrictById(id: DistrictId): DistrictDefinition | undefined {
    return DISTRICTS.find((d) => d.id === id);
  }

  public getZoneAt(x: number, z: number): string | null {
    if (getPlazaFactor(x, z, 2) > 0.5) {
      return CENTRAL_PLAZA.id;
    }
    const influence = getDistrictInfluence(x, z, 2);
    if (influence.factor > 0.5 && influence.district) {
      return influence.district.id;
    }
    return null;
  }

  public dispose(): void {
    // No geometries or materials owned in Phase 1 (pure geographic division).
  }
}
