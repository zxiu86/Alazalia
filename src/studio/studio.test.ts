import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTimelineSegments,
  computeCameraPathDuration,
  createSampleVillageTourWaypoints,
  evaluateCameraPathAtTime,
  type CameraWaypoint,
} from './cameraPath';
import {
  DEFAULT_VIDEO_RENDER_SETTINGS,
  getResolutionSpec,
  RENDER_QUALITY_SPECS,
  StudioTaskCoordinator,
  VIDEO_RESOLUTIONS,
} from './renderQueue';
import { createDefaultWorldState, WorldStateStore } from '../world/worldState';

test('default video settings prioritize High quality and 1080p resolution while supporting down to 144p', () => {
  assert.equal(DEFAULT_VIDEO_RENDER_SETTINGS.resolution, '1080p');
  assert.equal(DEFAULT_VIDEO_RENDER_SETTINGS.quality, 'high');
  assert.equal(RENDER_QUALITY_SPECS.high.shadows, true);

  const ids = VIDEO_RESOLUTIONS.map((r) => r.id);
  assert.deepEqual(ids, ['144p', '240p', '360p', '480p', '720p', '1080p']);

  for (const res of VIDEO_RESOLUTIONS) {
    assert.equal(res.width % 2, 0, `${res.id} width must be even for MP4 codecs`);
    assert.equal(res.height % 2, 0, `${res.id} height must be even for MP4 codecs`);
  }

  const low = getResolutionSpec('144p');
  assert.equal(low.width, 256);
  assert.equal(low.height, 144);
});

test('camera path computes exact travel and stop durations and holds position during stops', () => {
  const waypoints: CameraWaypoint[] = [
    {
      id: 'a',
      label: 'Start',
      position: { x: 0, y: 20, z: 40 },
      lookAt: { x: 0, y: 0, z: 0 },
      transitionDuration: 0,
      pauseDuration: 1.0,
      easing: 'smooth',
    },
    {
      id: 'b',
      label: 'Middle Stop',
      position: { x: 20, y: 10, z: 10 },
      lookAt: { x: 5, y: 2, z: 0 },
      transitionDuration: 3.0,
      pauseDuration: 2.0,
      easing: 'smooth',
    },
    {
      id: 'c',
      label: 'End',
      position: { x: 40, y: 30, z: -20 },
      lookAt: { x: 0, y: 0, z: 0 },
      transitionDuration: 4.0,
      pauseDuration: 0,
      easing: 'linear',
    },
  ];

  const segments = buildTimelineSegments(waypoints);
  assert.equal(segments.length, 4); // pause(0), travel(0->1), pause(1), travel(1->2)
  assert.equal(computeCameraPathDuration(waypoints), 10.0);

  // During initial pause [0..1]
  const atStartPause = evaluateCameraPathAtTime(waypoints, 0.5);
  assert.equal(atStartPause.isPausedAtStop, true);
  assert.deepEqual(atStartPause.position, waypoints[0].position);

  // During middle stop [4..6]
  const atMidStop1 = evaluateCameraPathAtTime(waypoints, 4.2);
  const atMidStop2 = evaluateCameraPathAtTime(waypoints, 5.8);
  assert.equal(atMidStop1.isPausedAtStop, true);
  assert.equal(atMidStop2.isPausedAtStop, true);
  assert.deepEqual(atMidStop1.position, waypoints[1].position);
  assert.deepEqual(atMidStop2.position, waypoints[1].position);

  // Linear midpoint between B (t=6) and C (t=10) at t=8
  const atLinearMid = evaluateCameraPathAtTime(waypoints, 8.0);
  assert.equal(atLinearMid.isPausedAtStop, false);
  assert.ok(Math.abs(atLinearMid.position.x - 30) < 1e-5);
  assert.ok(Math.abs(atLinearMid.position.y - 20) < 1e-5);
  assert.ok(Math.abs(atLinearMid.position.z - -5) < 1e-5);
});

test('sample village tour waypoints evaluate smoothly without NaNs', () => {
  const tour = createSampleVillageTourWaypoints();
  const total = computeCameraPathDuration(tour);
  assert.ok(total > 10);

  for (let i = 0; i <= 20; i++) {
    const t = (i / 20) * total;
    const pose = evaluateCameraPathAtTime(tour, t);
    assert.ok(Number.isFinite(pose.position.x));
    assert.ok(Number.isFinite(pose.position.y));
    assert.ok(Number.isFinite(pose.position.z));
    assert.ok(Number.isFinite(pose.lookAt.x));
  }
});

test('task coordinator prevents dev animation preview during active video render', () => {
  const coordinator = new StudioTaskCoordinator();
  assert.equal(coordinator.acquireTask('dev-anim-preview'), true);
  coordinator.releaseTask('dev-anim-preview');

  assert.equal(coordinator.acquireTask('video-render'), true);
  const previewCheck = coordinator.canStartTask('dev-anim-preview');
  assert.equal(previewCheck.allowed, false);
  assert.equal(coordinator.acquireTask('timeline-preview'), false);

  coordinator.releaseTask('video-render');
  assert.equal(coordinator.acquireTask('dev-anim-preview'), true);
});

test('WorldStateStore saves road upgrades cleanly without external corruption', () => {
  const store = new WorldStateStore(createDefaultWorldState());
  assert.equal(store.getRoadTier('road-meadow-rise'), 'dirt');
  store.setRoadTier('road-meadow-rise', 'stone');
  assert.equal(store.getRoadTier('road-meadow-rise'), 'stone');
  assert.equal(store.getRoadTier('road-breeze-hollow'), 'dirt');
});
