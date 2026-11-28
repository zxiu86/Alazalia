export interface Point2D {
  x: number;
  z: number;
}

export type DistrictId =
  | 'meadow-rise'
  | 'breeze-hollow'
  | 'serenity-plain'
  | 'dawn-meadow';

export interface DistrictDefinition {
  id: DistrictId;
  nameAr: string;
  nameEn: string;
  center: Point2D;
  radius: number;
  targetHeight: number;
  edgeSeed: number;
}

export interface RoadDefinition {
  id: string;
  districtId: DistrictId;
  controlPoints: Point2D[];
  halfWidth: number;
  shoulderWidth: number;
}

export type CameraPresetId = 'overview' | 'plaza' | 'horizon';

export const WORLD_CONFIG = {
  size: 360,
  halfSize: 180,
  playableRadius: 112,
  terrainSegments: 160,
  textureResolution: 2048,
  detailTextureResolution: 512,
  sunPosition: { x: 78, y: 92, z: 54 },
  fogColor: 0xdce8da,
  fogNear: 155,
  fogFar: 305,
} as const;

export const CENTRAL_PLAZA = {
  id: 'central-plaza',
  nameAr: 'الساحة المركزية',
  nameEn: 'Central Village Square',
  center: { x: 0, z: 0 } as Point2D,
  radius: 19.5,
  targetHeight: 1.25,
  edgeSeed: 17.3,
} as const;

export const DISTRICTS: readonly DistrictDefinition[] = [
  {
    id: 'meadow-rise',
    nameAr: 'الربوة الهادئة',
    nameEn: 'Meadow Rise',
    center: { x: 44, z: -38 },
    radius: 23.5,
    targetHeight: 2.05,
    edgeSeed: 3.1,
  },
  {
    id: 'breeze-hollow',
    nameAr: 'وادي النسيم',
    nameEn: 'Breeze Hollow',
    center: { x: -46, z: -31 },
    radius: 22.5,
    targetHeight: 1.6,
    edgeSeed: 8.7,
  },
  {
    id: 'serenity-plain',
    nameAr: 'سهل السكينة',
    nameEn: 'Serenity Plain',
    center: { x: -38, z: 46 },
    radius: 23.5,
    targetHeight: 1.4,
    edgeSeed: 14.2,
  },
  {
    id: 'dawn-meadow',
    nameAr: 'مروج الفجر',
    nameEn: 'Dawn Meadow',
    center: { x: 46, z: 37 },
    radius: 24,
    targetHeight: 1.8,
    edgeSeed: 21.9,
  },
];

export const ROADS: readonly RoadDefinition[] = [
  {
    id: 'road-meadow-rise',
    districtId: 'meadow-rise',
    halfWidth: 1.65,
    shoulderWidth: 2.0,
    controlPoints: [
      { x: 6, z: -5 },
      { x: 16, z: -13 },
      { x: 24, z: -22 },
      { x: 32, z: -27 },
      { x: 38, z: -33 },
    ],
  },
  {
    id: 'road-breeze-hollow',
    districtId: 'breeze-hollow',
    halfWidth: 1.65,
    shoulderWidth: 2.0,
    controlPoints: [
      { x: -7, z: -4 },
      { x: -18, z: -11 },
      { x: -27, z: -14 },
      { x: -35, z: -21 },
      { x: -41, z: -27 },
    ],
  },
  {
    id: 'road-serenity-plain',
    districtId: 'serenity-plain',
    halfWidth: 1.65,
    shoulderWidth: 2.0,
    controlPoints: [
      { x: -5, z: 7 },
      { x: -13, z: 20 },
      { x: -22, z: 26 },
      { x: -27, z: 35 },
      { x: -34, z: 41 },
    ],
  },
  {
    id: 'road-dawn-meadow',
    districtId: 'dawn-meadow',
    halfWidth: 1.65,
    shoulderWidth: 2.0,
    controlPoints: [
      { x: 7, z: 5 },
      { x: 19, z: 15 },
      { x: 29, z: 19 },
      { x: 36, z: 28 },
      { x: 41, z: 33 },
    ],
  },
];

export const PALETTE = {
  grassBase: '#6f8f56',
  grassSunlit: '#82a265',
  grassDeep: '#587645',
  grassClearing: '#88a76b',
  plazaEarth: '#b5a382',
  plazaGrassBlend: '#92a56e',
  roadCore: '#b39b77',
  roadEdge: '#9b916a',
  hillSlope: '#627c4e',
  trunkLight: 0x7c624c,
  trunkDark: 0x67513f,
  rockBase: 0x8d887d,
} as const;
