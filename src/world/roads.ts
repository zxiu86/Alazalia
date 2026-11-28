import * as THREE from 'three';
import { type RoadDefinition } from './config';
import { getRoadProximity, getSampledRoads } from './layout';
import { getGroundHeight } from './terrainMath';

export interface RoadPath3D {
  definition: RoadDefinition;
  points: THREE.Vector3[];
}

/**
 * Future-ready road network registry exposing organic 3D spline paths
 * connecting the Central Plaza to the 4 Districts.
 * In Phase 1, roads are seamlessly blended into the terrain surface for
 * natural Cozy Stylized Realism without z-fighting or rigid geometry.
 */
export class RoadNetwork {
  public readonly root = new THREE.Group();

  constructor() {
    this.root.name = 'azalia-road-network';
  }

  public getPaths3D(): RoadPath3D[] {
    return getSampledRoads().map((road) => ({
      definition: road.definition,
      points: road.points.map(
        (pt) => new THREE.Vector3(pt.x, getGroundHeight(pt.x, pt.z), pt.z),
      ),
    }));
  }

  public isOnRoad(x: number, z: number): boolean {
    return getRoadProximity(x, z).coreFactor > 0.35;
  }

  public dispose(): void {
    // Visual surface is unified with terrain albedo/bump in Phase 1.
  }
}
