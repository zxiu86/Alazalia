export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type WaypointEasing = 'smooth' | 'linear';

export interface CameraWaypoint {
  id: string;
  label: string;
  position: Vec3;
  lookAt: Vec3;
  /** Duration (seconds) to travel from the previous waypoint to this one. Ignored for index 0. */
  transitionDuration: number;
  /** Stop/dwell duration (seconds) held at this waypoint. */
  pauseDuration: number;
  easing: WaypointEasing;
}

export interface TimelineSegment {
  kind: 'travel' | 'pause';
  waypointIndex: number;
  fromIndex: number;
  toIndex: number;
  startTime: number;
  endTime: number;
  duration: number;
}

export interface CameraPose {
  position: Vec3;
  lookAt: Vec3;
  activeSegment: TimelineSegment | null;
  isPausedAtStop: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function smootherstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function catmullRomVec3(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  t: number,
): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const evalAxis = (a: number, b: number, c: number, d: number) =>
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t2 +
      (-a + 3 * b - 3 * c + d) * t3);
  return {
    x: evalAxis(p0.x, p1.x, p2.x, p3.x),
    y: evalAxis(p0.y, p1.y, p2.y, p3.y),
    z: evalAxis(p0.z, p1.z, p2.z, p3.z),
  };
}

export function buildTimelineSegments(
  waypoints: readonly CameraWaypoint[],
): TimelineSegment[] {
  if (waypoints.length === 0) return [];

  const segments: TimelineSegment[] = [];
  let cursor = 0;

  // Initial stop at waypoint 0 if pauseDuration > 0
  if (waypoints[0].pauseDuration > 0) {
    const dur = Math.max(0, waypoints[0].pauseDuration);
    segments.push({
      kind: 'pause',
      waypointIndex: 0,
      fromIndex: 0,
      toIndex: 0,
      startTime: cursor,
      endTime: cursor + dur,
      duration: dur,
    });
    cursor += dur;
  }

  for (let i = 1; i < waypoints.length; i++) {
    const wp = waypoints[i];
    const travelDur = Math.max(0.2, wp.transitionDuration);
    segments.push({
      kind: 'travel',
      waypointIndex: i,
      fromIndex: i - 1,
      toIndex: i,
      startTime: cursor,
      endTime: cursor + travelDur,
      duration: travelDur,
    });
    cursor += travelDur;

    if (wp.pauseDuration > 0) {
      const pauseDur = Math.max(0, wp.pauseDuration);
      segments.push({
        kind: 'pause',
        waypointIndex: i,
        fromIndex: i,
        toIndex: i,
        startTime: cursor,
        endTime: cursor + pauseDur,
        duration: pauseDur,
      });
      cursor += pauseDur;
    }
  }

  return segments;
}

export function computeCameraPathDuration(
  waypoints: readonly CameraWaypoint[],
): number {
  const segments = buildTimelineSegments(waypoints);
  if (segments.length === 0) return 0;
  return segments[segments.length - 1].endTime;
}

export function evaluateCameraPathAtTime(
  waypoints: readonly CameraWaypoint[],
  timeSeconds: number,
  overrideTotalDuration?: number,
): CameraPose {
  if (waypoints.length === 0) {
    return {
      position: { x: 0, y: 66, z: 102 },
      lookAt: { x: 0, y: 1.2, z: 0 },
      activeSegment: null,
      isPausedAtStop: false,
    };
  }

  if (waypoints.length === 1) {
    return {
      position: { ...waypoints[0].position },
      lookAt: { ...waypoints[0].lookAt },
      activeSegment: null,
      isPausedAtStop: true,
    };
  }

  const segments = buildTimelineSegments(waypoints);
  const naturalDuration =
    segments.length > 0 ? segments[segments.length - 1].endTime : 0;

  if (naturalDuration <= 0) {
    const last = waypoints[waypoints.length - 1];
    return {
      position: { ...last.position },
      lookAt: { ...last.lookAt },
      activeSegment: null,
      isPausedAtStop: true,
    };
  }

  const targetTotal =
    overrideTotalDuration && overrideTotalDuration > 0
      ? overrideTotalDuration
      : naturalDuration;
  const normalizedGlobal = clamp(timeSeconds / targetTotal, 0, 1);
  const mappedTime = normalizedGlobal * naturalDuration;

  let active = segments[segments.length - 1];
  for (const seg of segments) {
    if (mappedTime <= seg.endTime + 1e-6) {
      active = seg;
      break;
    }
  }

  if (active.kind === 'pause') {
    const wp = waypoints[active.waypointIndex];
    return {
      position: { ...wp.position },
      lookAt: { ...wp.lookAt },
      activeSegment: active,
      isPausedAtStop: true,
    };
  }

  const rawT =
    active.duration > 0
      ? clamp((mappedTime - active.startTime) / active.duration, 0, 1)
      : 1;

  const fromWp = waypoints[active.fromIndex];
  const toWp = waypoints[active.toIndex];
  const prevHasPause = fromWp.pauseDuration > 0;
  const nextHasPause = toWp.pauseDuration > 0;

  let t = rawT;
  if (toWp.easing === 'smooth') {
    if (prevHasPause || nextHasPause) {
      // Smooth ease-in-out when entering or leaving a stop
      t = smootherstep01(rawT);
    } else {
      t = smoothstep01(rawT);
    }
  }

  if (toWp.easing === 'linear') {
    return {
      position: {
        x: lerp(fromWp.position.x, toWp.position.x, t),
        y: lerp(fromWp.position.y, toWp.position.y, t),
        z: lerp(fromWp.position.z, toWp.position.z, t),
      },
      lookAt: {
        x: lerp(fromWp.lookAt.x, toWp.lookAt.x, t),
        y: lerp(fromWp.lookAt.y, toWp.lookAt.y, t),
        z: lerp(fromWp.lookAt.z, toWp.lookAt.z, t),
      },
      activeSegment: active,
      isPausedAtStop: false,
    };
  }

  // Smooth spline across multi-point positions & lookAt targets
  const p0 = waypoints[Math.max(0, active.fromIndex - 1)];
  const p1 = fromWp;
  const p2 = toWp;
  const p3 = waypoints[Math.min(waypoints.length - 1, active.toIndex + 1)];

  return {
    position: catmullRomVec3(p0.position, p1.position, p2.position, p3.position, t),
    lookAt: catmullRomVec3(p0.lookAt, p1.lookAt, p2.lookAt, p3.lookAt, t),
    activeSegment: active,
    isPausedAtStop: false,
  };
}

export function createSampleVillageTourWaypoints(): CameraWaypoint[] {
  return [
    {
      id: 'wp-1',
      label: 'إطلالة مرتفعة على القرية',
      position: { x: 0, y: 58, z: 96 },
      lookAt: { x: 0, y: 1.5, z: 0 },
      transitionDuration: 0,
      pauseDuration: 1.2,
      easing: 'smooth',
    },
    {
      id: 'wp-2',
      label: 'الهبوط نحو مدخل الطريق',
      position: { x: 42, y: 12, z: 42 },
      lookAt: { x: 12, y: 2.0, z: 10 },
      transitionDuration: 3.5,
      pauseDuration: 0.5,
      easing: 'smooth',
    },
    {
      id: 'wp-3',
      label: 'توقف في الساحة المركزية',
      position: { x: 14, y: 9.5, z: 16 },
      lookAt: { x: -4, y: 2.0, z: -4 },
      transitionDuration: 3.2,
      pauseDuration: 1.8,
      easing: 'smooth',
    },
    {
      id: 'wp-4',
      label: 'عبور نحو الحي الشمالي الشرقي',
      position: { x: 34, y: 15, z: -24 },
      lookAt: { x: 44, y: 2.2, z: -38 },
      transitionDuration: 3.0,
      pauseDuration: 1.0,
      easing: 'smooth',
    },
    {
      id: 'wp-5',
      label: 'لقطة ختامية شاملة',
      position: { x: -24, y: 64, z: -92 },
      lookAt: { x: 0, y: 1.5, z: 0 },
      transitionDuration: 3.8,
      pauseDuration: 1.2,
      easing: 'smooth',
    },
  ];
}
