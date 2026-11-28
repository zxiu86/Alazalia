export type VideoResolutionId =
  | '144p'
  | '240p'
  | '360p'
  | '480p'
  | '720p'
  | '1080p';

export interface VideoResolutionSpec {
  id: VideoResolutionId;
  label: string;
  width: number;
  height: number;
  bitrate: number;
}

export const VIDEO_RESOLUTIONS: readonly VideoResolutionSpec[] = [
  { id: '144p', label: '144p (256×144)', width: 256, height: 144, bitrate: 350_000 },
  { id: '240p', label: '240p (426×240)', width: 426, height: 240, bitrate: 650_000 },
  { id: '360p', label: '360p (640×360)', width: 640, height: 360, bitrate: 1_200_000 },
  { id: '480p', label: '480p (854×480)', width: 854, height: 480, bitrate: 2_200_000 },
  { id: '720p', label: '720p (1280×720)', width: 1280, height: 720, bitrate: 5_000_000 },
  { id: '1080p', label: '1080p (1920×1080)', width: 1920, height: 1080, bitrate: 10_000_000 },
];

export type RenderQualityId = 'high' | 'medium' | 'fast';

export interface RenderQualitySpec {
  id: RenderQualityId;
  labelAr: string;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  bitrateMultiplier: number;
}

export const RENDER_QUALITY_SPECS: Record<RenderQualityId, RenderQualitySpec> = {
  high: {
    id: 'high',
    labelAr: 'عالية (افتراضي)',
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    bitrateMultiplier: 1.0,
  },
  medium: {
    id: 'medium',
    labelAr: 'متوسطة',
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    bitrateMultiplier: 0.78,
  },
  fast: {
    id: 'fast',
    labelAr: 'سريعة',
    antialias: false,
    shadows: false,
    shadowMapSize: 512,
    bitrateMultiplier: 0.58,
  },
};

export interface DevAnimTimelineConfig {
  enabled: boolean;
  roadId: string;
  startTime: number;
  duration: number;
}

export interface VideoRenderSettings {
  resolution: VideoResolutionId;
  fps: 24 | 30 | 60;
  durationSeconds: number;
  quality: RenderQualityId;
  devAnim: DevAnimTimelineConfig;
}

export const DEFAULT_VIDEO_RENDER_SETTINGS: VideoRenderSettings = {
  resolution: '1080p',
  fps: 30,
  durationSeconds: 18,
  quality: 'high',
  devAnim: {
    enabled: false,
    roadId: 'road-dawn-meadow',
    startTime: 2.0,
    duration: 4.5,
  },
};

export type ActiveTaskKind =
  | 'idle'
  | 'dev-anim-preview'
  | 'timeline-preview'
  | 'video-render';

export type RenderJobStatus =
  | 'queued'
  | 'rendering'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface RenderJobItem {
  id: string;
  createdAt: number;
  settings: VideoRenderSettings;
  status: RenderJobStatus;
  progress: number;
  currentFrame: number;
  totalFrames: number;
  codecLabel?: string;
  mp4Url?: string;
  mp4SizeBytes?: number;
  errorMessage?: string;
}

export function getResolutionSpec(id: VideoResolutionId): VideoResolutionSpec {
  return (
    VIDEO_RESOLUTIONS.find((r) => r.id === id) ??
    VIDEO_RESOLUTIONS[VIDEO_RESOLUTIONS.length - 1]
  );
}

/**
 * Coordinates task exclusivity so independent development animation previews
 * never conflict with frame-by-frame video rendering.
 */
export class StudioTaskCoordinator {
  private activeTask: ActiveTaskKind = 'idle';

  public getActiveTask(): ActiveTaskKind {
    return this.activeTask;
  }

  public canStartTask(requested: Exclude<ActiveTaskKind, 'idle'>): {
    allowed: boolean;
    reason?: string;
  } {
    if (this.activeTask === 'video-render' && requested !== 'video-render') {
      return {
        allowed: false,
        reason: 'لا يمكن تشغيل المعاينة أثناء تنفيذ رندر الفيديو.',
      };
    }
    if (this.activeTask === 'video-render' && requested === 'video-render') {
      return {
        allowed: false,
        reason: 'يوجد رندر فيديو قيد التنفيذ حالياً.',
      };
    }
    return { allowed: true };
  }

  public acquireTask(task: Exclude<ActiveTaskKind, 'idle'>): boolean {
    const check = this.canStartTask(task);
    if (!check.allowed) return false;
    this.activeTask = task;
    return true;
  }

  public releaseTask(task: Exclude<ActiveTaskKind, 'idle'>): void {
    if (this.activeTask === task) {
      this.activeTask = 'idle';
    }
  }

  public forceIdle(): void {
    this.activeTask = 'idle';
  }
}
