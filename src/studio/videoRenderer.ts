import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import * as THREE from 'three';
import { DevelopmentAnimationSystem } from '../world/developmentAnimation';
import { LightingSystem } from '../world/lighting';
import { createNaturePlacementPlan, NatureSystem } from '../world/nature';
import { SkyDome } from '../world/sky';
import { StoneRoadSystem } from '../world/stoneRoadBuilder';
import { TerrainSystem } from '../world/terrain';
import { type AzaliaWorldStateData } from '../world/worldState';
import {
  evaluateCameraPathAtTime,
  type CameraWaypoint,
} from './cameraPath';
import {
  getResolutionSpec,
  RENDER_QUALITY_SPECS,
  type VideoRenderSettings,
} from './renderQueue';

export interface RenderProgressUpdate {
  currentFrame: number;
  totalFrames: number;
  progress: number;
  codecLabel: string;
}

export interface VideoRenderResult {
  blob: Blob;
  url: string;
  codecLabel: string;
  totalFrames: number;
  sizeBytes: number;
}

interface SupportedCodecChoice {
  muxerCodec: 'avc' | 'vp9' | 'av1';
  webCodec: string;
  label: string;
}

async function selectSupportedMp4Codec(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<SupportedCodecChoice> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error(
      'متصفحك الحالي لا يدعم WebCodecs VideoEncoder المطلوب لتشفير فيديو MP4.',
    );
  }

  const candidates: SupportedCodecChoice[] = [
    { muxerCodec: 'avc', webCodec: 'avc1.640028', label: 'H.264 High (MP4)' },
    { muxerCodec: 'avc', webCodec: 'avc1.4d002a', label: 'H.264 Main (MP4)' },
    { muxerCodec: 'avc', webCodec: 'avc1.42002a', label: 'H.264 Baseline (MP4)' },
    { muxerCodec: 'avc', webCodec: 'avc1.42001f', label: 'H.264 Baseline 3.1 (MP4)' },
    { muxerCodec: 'vp9', webCodec: 'vp09.00.10.08', label: 'VP9 (MP4)' },
    { muxerCodec: 'av1', webCodec: 'av01.0.04M.08', label: 'AV1 (MP4)' },
  ];

  for (const candidate of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: candidate.webCodec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (support.supported) {
        return candidate;
      }
    } catch {
      // Try next codec candidate
    }
  }

  throw new Error(
    'لم يتم العثور على ترميز MP4 مدعوم في هذا المتصفح لهذه الدقة.',
  );
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

/**
 * Independent, offscreen Frame-by-Frame MP4 Video Renderer.
 * - Completely isolated from the live viewport canvas & framerate.
 * - Never applies Distance Fog / Depth Fog (scene.fog = null).
 * - Never mutates saved WorldState.
 */
export async function renderCameraPathToMp4(params: {
  waypoints: readonly CameraWaypoint[];
  fov: number;
  settings: VideoRenderSettings;
  worldStateSnapshot: AzaliaWorldStateData;
  signal: AbortSignal;
  onProgress: (update: RenderProgressUpdate) => void;
}): Promise<VideoRenderResult> {
  const { waypoints, fov, settings, worldStateSnapshot, signal, onProgress } = params;

  const resSpec = getResolutionSpec(settings.resolution);
  const qualitySpec = RENDER_QUALITY_SPECS[settings.quality];
  const width = resSpec.width;
  const height = resSpec.height;
  const fps = settings.fps;
  const durationSec = Math.max(1, settings.durationSeconds);
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const bitrate = Math.round(resSpec.bitrate * qualitySpec.bitrateMultiplier);

  const codecChoice = await selectSupportedMp4Codec(width, height, fps, bitrate);

  if (signal.aborted) {
    throw new DOMException('Render cancelled', 'AbortError');
  }

  // Dedicated offscreen canvas & WebGLRenderer isolated from the viewport
  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = width;
  offscreenCanvas.height = height;

  const renderer = new THREE.WebGLRenderer({
    canvas: offscreenCanvas,
    antialias: qualitySpec.antialias,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = qualitySpec.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();

  // Clear sky with zero horizon fog/haze
  const sky = new SkyDome({ clearHorizon: true });
  scene.add(sky.mesh);

  // Explicit ZERO Distance Fog / Depth Fog for crisp distant details in video
  const lighting = new LightingSystem(scene, renderer, {
    enableShadows: qualitySpec.shadows,
    shadowMapSize: qualitySpec.shadowMapSize,
    enableDistanceFog: false,
  });
  scene.fog = null;

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const naturePlan = createNaturePlacementPlan();
  const terrain = new TerrainSystem(maxAnisotropy, naturePlan.shadeSpots);
  scene.add(terrain.mesh);

  const stoneRoads = new StoneRoadSystem(maxAnisotropy);
  scene.add(stoneRoads.root);

  const devAnim = new DevelopmentAnimationSystem(stoneRoads);
  scene.add(devAnim.root);

  const nature = new NatureSystem(naturePlan, qualitySpec.shadows);
  scene.add(nature.root);

  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.5, 900);
  const lookTarget = new THREE.Vector3();

  // Setup MP4 Muxer & WebCodecs VideoEncoder
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: codecChoice.muxerCodec,
      width,
      height,
      frameRate: fps,
    },
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec: codecChoice.webCodec,
    width,
    height,
    bitrate,
    framerate: fps,
  });

  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(1, Math.round(fps * 2));

  try {
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal.aborted) {
        throw new DOMException('Render cancelled', 'AbortError');
      }
      if (encoderError) {
        throw encoderError;
      }

      const timeSec = frameIdx / fps;

      // 1. Evaluate deterministic Camera Path at exact frame timestamp
      const pose = evaluateCameraPathAtTime(waypoints, timeSec, durationSec);
      camera.position.set(pose.position.x, pose.position.y, pose.position.z);
      lookTarget.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
      camera.lookAt(lookTarget);

      // 2. Restore base WorldState and evaluate Development Animation if included in video
      devAnim.restoreWorldState(worldStateSnapshot.roads);
      if (settings.devAnim.enabled) {
        const localT = timeSec - settings.devAnim.startTime;
        if (localT >= 0) {
          const normP = Math.min(
            1,
            localT / Math.max(0.5, settings.devAnim.duration),
          );
          devAnim.applyRoadUpgradeAtProgress(settings.devAnim.roadId, normP);
        }
      }

      // 3. Render exact frame independently
      renderer.render(scene, camera);

      // 4. Capture WebGL frame into VideoFrame with exact deterministic timestamp
      const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
      const videoFrame = new VideoFrame(offscreenCanvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });

      // Backpressure guard so encoder queue never grows unbounded
      while (encoder.encodeQueueSize > 5 && !signal.aborted && !encoderError) {
        await yieldToUi();
      }

      encoder.encode(videoFrame, {
        keyFrame: frameIdx % keyFrameInterval === 0,
      });
      videoFrame.close();

      onProgress({
        currentFrame: frameIdx + 1,
        totalFrames,
        progress: (frameIdx + 1) / totalFrames,
        codecLabel: codecChoice.label,
      });

      // Yield to UI event loop so Cancel button & progress stay responsive
      await yieldToUi();
    }

    if (signal.aborted) {
      throw new DOMException('Render cancelled', 'AbortError');
    }
    if (encoderError) {
      throw encoderError;
    }

    await encoder.flush();
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);

    return {
      blob,
      url,
      codecLabel: codecChoice.label,
      totalFrames,
      sizeBytes: blob.size,
    };
  } finally {
    try {
      if (encoder.state !== 'closed') {
        encoder.close();
      }
    } catch {
      // Ignore close errors on abort
    }
    nature.dispose();
    devAnim.dispose();
    stoneRoads.dispose();
    terrain.dispose();
    lighting.dispose();
    sky.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
