import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Compass,
  Eye,
  Mountain,
  RotateCcw,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StudioDrawer, type StudioTabId } from './components/StudioDrawer';
import { TimelineBar } from './components/TimelineBar';
import {
  computeCameraPathDuration,
  createSampleVillageTourWaypoints,
  evaluateCameraPathAtTime,
  type CameraWaypoint,
} from './studio/cameraPath';
import {
  DEFAULT_VIDEO_RENDER_SETTINGS,
  StudioTaskCoordinator,
  type ActiveTaskKind,
  type RenderJobItem,
  type VideoRenderSettings,
} from './studio/renderQueue';
import { renderCameraPathToMp4 } from './studio/videoRenderer';
import { AzaliaWorld } from './world/AzaliaWorld';
import { type CameraControlMode, type CameraSnapshot } from './world/camera';
import { type CameraPresetId } from './world/config';
import {
  WorldStateStore,
  type AzaliaWorldStateData,
  type RoadTier,
} from './world/worldState';

interface PresetOption {
  id: CameraPresetId;
  label: string;
  ariaLabel: string;
}

const PRESET_OPTIONS: readonly PresetOption[] = [
  {
    id: 'overview',
    label: 'نظرة شاملة',
    ariaLabel: 'نظرة شاملة على القرية',
  },
  {
    id: 'plaza',
    label: 'الساحة المركزية',
    ariaLabel: 'التركيز على الساحة المركزية',
  },
  {
    id: 'horizon',
    label: 'زاوية منخفضة',
    ariaLabel: 'مشاهدة الأرض من زاوية منخفضة',
  },
];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<AzaliaWorld | null>(null);
  const worldStateStoreRef = useRef<WorldStateStore>(new WorldStateStore());
  const taskCoordinatorRef = useRef<StudioTaskCoordinator>(
    new StudioTaskCoordinator(),
  );
  const activeAbortRef = useRef<AbortController | null>(null);
  const queueProcessingRef = useRef(false);

  // Core Viewport State
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [worldReady, setWorldReady] = useState(false);

  // Studio Drawer & Task State
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTabId>('development');
  const [activeTask, setActiveTask] = useState<ActiveTaskKind>('idle');
  const [taskNotice, setTaskNotice] = useState<string | null>(null);

  // World State & Independent Development Animation Preview
  const [worldState, setWorldState] = useState<AzaliaWorldStateData>(() =>
    worldStateStoreRef.current.getSnapshot(),
  );
  const [devPreviewRoadId, setDevPreviewRoadId] = useState<string | null>(null);
  const [devPreviewProgress, setDevPreviewProgress] = useState(0);
  const [devPreviewDuration, setDevPreviewDuration] = useState(4.5);

  // Camera Studio State
  const [cameraMode, setCameraMode] = useState<CameraControlMode>('orbit');
  const [moveSpeed, setMoveSpeed] = useState(24);
  const [rotationSpeed, setRotationSpeed] = useState(0.68);
  const [precisionStop, setPrecisionStop] = useState(true);
  const [cameraSnapshot, setCameraSnapshot] = useState<CameraSnapshot>({
    position: { x: 0, y: 66, z: 102 },
    lookAt: { x: 0, y: 1.2, z: 0 },
    fov: 45,
  });

  // Camera Path & Timeline State
  const [waypoints, setWaypoints] = useState<CameraWaypoint[]>(() =>
    createSampleVillageTourWaypoints(),
  );
  const pathNaturalDuration = useMemo(
    () => computeCameraPathDuration(waypoints),
    [waypoints],
  );
  const [renderSettings, setRenderSettings] = useState<VideoRenderSettings>(() => ({
    ...DEFAULT_VIDEO_RENDER_SETTINGS,
    durationSeconds: Number(
      computeCameraPathDuration(createSampleVillageTourWaypoints()).toFixed(1),
    ),
  }));
  const [timelineTime, setTimelineTime] = useState(0);
  const [timelinePlaying, setTimelinePlaying] = useState(false);

  // Render Queue State
  const [renderQueue, setRenderQueue] = useState<RenderJobItem[]>([]);
  const renderQueueRef = useRef<RenderJobItem[]>([]);
  renderQueueRef.current = renderQueue;

  const waypointsRef = useRef(waypoints);
  waypointsRef.current = waypoints;

  const cameraFovRef = useRef(cameraSnapshot.fov);
  cameraFovRef.current = cameraSnapshot.fov;

  const renderSettingsRef = useRef(renderSettings);
  renderSettingsRef.current = renderSettings;

  // Mount Three.js World once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const store = worldStateStoreRef.current;
    const unsub = store.subscribe((snap) => {
      setWorldState(snap);
    });

    try {
      const world = new AzaliaWorld(container, store, {
        onReady: () => setWorldReady(true),
        onContextLost: () => setWebglError(true),
        onContextRestored: () => setWebglError(false),
        onCameraMove: (snap) => setCameraSnapshot(snap),
      });
      worldRef.current = world;

      return () => {
        unsub();
        world.dispose();
        worldRef.current = null;
      };
    } catch {
      unsub();
      setWebglError(true);
      return undefined;
    }
  }, []);

  // Keyboard shortcut H to toggle compact dock when studio is closed
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if ((event.key === 'h' || event.key === 'H') && !studioOpen) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioOpen]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const job of renderQueueRef.current) {
        if (job.mp4Url) {
          URL.revokeObjectURL(job.mp4Url);
        }
      }
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    setTaskNotice(msg);
    window.setTimeout(() => {
      setTaskNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  // --- Camera Preset & Studio Handlers ---

  const handleSelectPreset = (presetId: CameraPresetId) => {
    setTimelinePlaying(false);
    worldRef.current?.releaseTimelineControl();
    setActivePreset(presetId);
    worldRef.current?.setCameraPreset(presetId);
  };

  const handleResetView = () => {
    setTimelinePlaying(false);
    worldRef.current?.releaseTimelineControl();
    setActivePreset('overview');
    worldRef.current?.setCameraPreset('overview');
  };

  const handleCameraModeChange = (mode: CameraControlMode) => {
    setTimelinePlaying(false);
    worldRef.current?.releaseTimelineControl();
    setCameraMode(mode);
    worldRef.current?.setCameraControlMode(mode);
  };

  const handleMoveSpeedChange = (speed: number) => {
    setMoveSpeed(speed);
    worldRef.current?.setCameraMoveSpeed(speed);
  };

  const handleRotationSpeedChange = (speed: number) => {
    setRotationSpeed(speed);
    worldRef.current?.setCameraRotationSpeed(speed);
  };

  const handlePrecisionStopChange = (enabled: boolean) => {
    setPrecisionStop(enabled);
    worldRef.current?.setCameraPrecisionStop(enabled);
  };

  const handleCameraHeightChange = (y: number) => {
    worldRef.current?.setCameraHeight(y);
  };

  const handleFovChange = (fov: number) => {
    worldRef.current?.setCameraFov(fov);
  };

  const handleNudgeCamera = (dx: number, dy: number, dz: number) => {
    worldRef.current?.nudgeCamera(dx, dy, dz);
  };

  // --- Independent Development Animation Preview Handlers ---

  const handleStopRoadPreview = useCallback(() => {
    worldRef.current?.stopRoadUpgradePreview(true);
    setDevPreviewRoadId(null);
    setDevPreviewProgress(0);
    taskCoordinatorRef.current.releaseTask('dev-anim-preview');
    setActiveTask(taskCoordinatorRef.current.getActiveTask());
  }, []);

  const handlePlayRoadPreview = (roadId: string) => {
    const check = taskCoordinatorRef.current.canStartTask('dev-anim-preview');
    if (!check.allowed) {
      showNotice(check.reason ?? 'توجد مهمة فيديو قيد التنفيذ.');
      return;
    }

    setTimelinePlaying(false);
    worldRef.current?.releaseTimelineControl();
    taskCoordinatorRef.current.releaseTask('timeline-preview');

    taskCoordinatorRef.current.acquireTask('dev-anim-preview');
    setActiveTask('dev-anim-preview');
    setDevPreviewRoadId(roadId);
    setDevPreviewProgress(0);

    worldRef.current?.startRoadUpgradePreview(
      roadId,
      devPreviewDuration,
      (p) => setDevPreviewProgress(p),
      () => {
        setDevPreviewProgress(1);
        taskCoordinatorRef.current.releaseTask('dev-anim-preview');
        setActiveTask(taskCoordinatorRef.current.getActiveTask());
      },
    );
  };

  const handleSetRoadTier = (roadId: string, tier: RoadTier) => {
    if (taskCoordinatorRef.current.getActiveTask() === 'video-render') {
      showNotice('انتظر انتهاء رندر الفيديو قبل تعديل حالة العالم.');
      return;
    }
    if (devPreviewRoadId) {
      handleStopRoadPreview();
    }
    worldStateStoreRef.current.setRoadTier(roadId, tier);
  };

  // --- Camera Path Handlers ---

  const handleCaptureWaypoint = () => {
    const snap = worldRef.current?.getCameraSnapshot() ?? cameraSnapshot;
    const nextIdx = waypoints.length + 1;
    const newWp: CameraWaypoint = {
      id: `wp-${Date.now()}`,
      label: `نقطة تصوير ${nextIdx}`,
      position: { ...snap.position },
      lookAt: { ...snap.lookAt },
      transitionDuration: waypoints.length === 0 ? 0 : 3.0,
      pauseDuration: 0.5,
      easing: 'smooth',
    };
    setWaypoints((prev) => [...prev, newWp]);
  };

  const handleLoadSampleTour = () => {
    const tour = createSampleVillageTourWaypoints();
    setWaypoints(tour);
    const total = Number(computeCameraPathDuration(tour).toFixed(1));
    setRenderSettings((prev) => ({ ...prev, durationSeconds: total }));
    setTimelineTime(0);
  };

  const handleClearWaypoints = () => {
    setTimelinePlaying(false);
    worldRef.current?.releaseTimelineControl();
    setWaypoints([]);
    setTimelineTime(0);
  };

  const handleUpdateWaypoint = (
    id: string,
    patch: Partial<CameraWaypoint>,
  ) => {
    setWaypoints((prev) =>
      prev.map((wp) => (wp.id === id ? { ...wp, ...patch } : wp)),
    );
  };

  const handleOverwriteWaypointFromCamera = (id: string) => {
    const snap = worldRef.current?.getCameraSnapshot() ?? cameraSnapshot;
    handleUpdateWaypoint(id, {
      position: { ...snap.position },
      lookAt: { ...snap.lookAt },
    });
  };

  const handleJumpToWaypoint = (id: string) => {
    const wp = waypoints.find((w) => w.id === id);
    if (!wp) return;
    setTimelinePlaying(false);
    worldRef.current?.releaseTimelineControl();
    worldRef.current?.setCameraPose(wp.position, wp.lookAt);
  };

  const handleDeleteWaypoint = (id: string) => {
    setWaypoints((prev) => prev.filter((wp) => wp.id !== id));
  };

  // --- Timeline Preview Scrub & Playback ---

  const applyTimelineAt = useCallback(
    (timeSec: number, lockOrbit: boolean) => {
      const pose = evaluateCameraPathAtTime(
        waypointsRef.current,
        timeSec,
        renderSettingsRef.current.durationSeconds,
      );
      worldRef.current?.applyTimelineSample(
        pose,
        cameraFovRef.current,
        renderSettingsRef.current.devAnim,
        timeSec,
        lockOrbit,
      );
    },
    [],
  );

  useEffect(() => {
    if (!timelinePlaying) return;

    let rafId = 0;
    let prevMs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - prevMs) / 1000);
      prevMs = now;

      setTimelineTime((prev) => {
        const dur = Math.max(1, renderSettingsRef.current.durationSeconds);
        const next = prev + dt;
        if (next >= dur) {
          applyTimelineAt(dur, true);
          setTimelinePlaying(false);
          taskCoordinatorRef.current.releaseTask('timeline-preview');
          setActiveTask(taskCoordinatorRef.current.getActiveTask());
          return dur;
        }
        applyTimelineAt(next, true);
        return next;
      });

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [timelinePlaying, applyTimelineAt]);

  const handleToggleTimelinePlay = () => {
    if (timelinePlaying) {
      setTimelinePlaying(false);
      taskCoordinatorRef.current.releaseTask('timeline-preview');
      setActiveTask(taskCoordinatorRef.current.getActiveTask());
      return;
    }

    const check = taskCoordinatorRef.current.canStartTask('timeline-preview');
    if (!check.allowed) {
      showNotice(check.reason ?? 'لا يمكن المعاينة أثناء الرندر.');
      return;
    }

    if (devPreviewRoadId) {
      handleStopRoadPreview();
    }

    taskCoordinatorRef.current.acquireTask('timeline-preview');
    setActiveTask('timeline-preview');

    const startT =
      timelineTime >= renderSettings.durationSeconds ? 0 : timelineTime;
    setTimelineTime(startT);
    applyTimelineAt(startT, true);
    setTimelinePlaying(true);
  };

  const handleStopTimeline = () => {
    setTimelinePlaying(false);
    taskCoordinatorRef.current.releaseTask('timeline-preview');
    setActiveTask(taskCoordinatorRef.current.getActiveTask());
    worldRef.current?.releaseTimelineControl();
  };

  const handleScrubTimeline = (timeSec: number) => {
    if (activeTask === 'video-render') return;
    setTimelinePlaying(false);
    setTimelineTime(timeSec);
    applyTimelineAt(timeSec, true);
  };

  // --- Frame-by-Frame MP4 Render Queue Engine ---

  const updateJob = useCallback(
    (jobId: string, updater: (job: RenderJobItem) => RenderJobItem) => {
      setRenderQueue((prev) =>
        prev.map((j) => (j.id === jobId ? updater(j) : j)),
      );
    },
    [],
  );

  const processNextQueuedJob = useCallback(async () => {
    if (queueProcessingRef.current) return;
    const nextJob = renderQueueRef.current.find((j) => j.status === 'queued');
    if (!nextJob) return;

    queueProcessingRef.current = true;

    // Cleanly stop any running viewport preview before acquiring exclusive render lock
    setTimelinePlaying(false);
    worldRef.current?.stopRoadUpgradePreview(true);
    worldRef.current?.releaseTimelineControl();
    setDevPreviewRoadId(null);
    setDevPreviewProgress(0);
    taskCoordinatorRef.current.forceIdle();
    taskCoordinatorRef.current.acquireTask('video-render');
    setActiveTask('video-render');

    const abortController = new AbortController();
    activeAbortRef.current = abortController;

    updateJob(nextJob.id, (j) => ({
      ...j,
      status: 'rendering',
      progress: 0,
      currentFrame: 0,
    }));

    try {
      const result = await renderCameraPathToMp4({
        waypoints: waypointsRef.current,
        fov: cameraFovRef.current,
        settings: nextJob.settings,
        worldStateSnapshot: worldStateStoreRef.current.getSnapshot(),
        signal: abortController.signal,
        onProgress: (prog) => {
          updateJob(nextJob.id, (j) => ({
            ...j,
            currentFrame: prog.currentFrame,
            totalFrames: prog.totalFrames,
            progress: prog.progress,
            codecLabel: prog.codecLabel,
          }));
        },
      });

      updateJob(nextJob.id, (j) => ({
        ...j,
        status: 'completed',
        progress: 1,
        currentFrame: result.totalFrames,
        totalFrames: result.totalFrames,
        codecLabel: result.codecLabel,
        mp4Url: result.url,
        mp4SizeBytes: result.sizeBytes,
      }));
    } catch (err) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      updateJob(nextJob.id, (j) => ({
        ...j,
        status: isAbort ? 'cancelled' : 'error',
        errorMessage: isAbort
          ? 'تم إلغاء الرندر بأمان.'
          : err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء الرندر.',
      }));
    } finally {
      activeAbortRef.current = null;
      queueProcessingRef.current = false;
      taskCoordinatorRef.current.releaseTask('video-render');
      setActiveTask(taskCoordinatorRef.current.getActiveTask());

      // Continue to next queued render job if any
      const hasMore = renderQueueRef.current.some((j) => j.status === 'queued');
      if (hasMore) {
        void processNextQueuedJob();
      }
    }
  }, [updateJob]);

  const handleStartOrQueueRender = () => {
    if (waypoints.length < 2) {
      showNotice('أضف نقطتي مسار على الأقل قبل بدء الرندر.');
      return;
    }

    const totalFrames = Math.max(
      1,
      Math.round(renderSettings.durationSeconds * renderSettings.fps),
    );
    const newJob: RenderJobItem = {
      id: `job-${Date.now()}`,
      createdAt: Date.now(),
      settings: structuredClone(renderSettings),
      status: 'queued',
      progress: 0,
      currentFrame: 0,
      totalFrames,
    };

    setRenderQueue((prev) => [newJob, ...prev]);
    // Trigger processor on next microtask so renderQueueRef includes newJob
    window.setTimeout(() => {
      void processNextQueuedJob();
    }, 0);
  };

  const handleCancelRenderJob = (jobId: string) => {
    const job = renderQueueRef.current.find((j) => j.id === jobId);
    if (!job) return;
    if (job.status === 'rendering') {
      activeAbortRef.current?.abort();
    } else if (job.status === 'queued') {
      updateJob(jobId, (j) => ({
        ...j,
        status: 'cancelled',
        errorMessage: 'تمت إزالة المهمة من الانتظار.',
      }));
    }
  };

  const handleRemoveRenderJob = (jobId: string) => {
    setRenderQueue((prev) => {
      const target = prev.find((j) => j.id === jobId);
      if (target?.mp4Url) {
        URL.revokeObjectURL(target.mp4Url);
      }
      return prev.filter((j) => j.id !== jobId);
    });
  };

  return (
    <main
      className="relative w-full h-full overflow-hidden bg-[#d8e6d5]"
      data-state={webglError ? 'error' : worldReady ? 'ready' : 'loading'}
      data-preset={activePreset}
      data-studio-open={studioOpen ? 'true' : 'false'}
      data-active-task={activeTask}
    >
      {/* Dedicated isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="عالم قرية الأزلية ثلاثي الأبعاد"
      />

      {webglError && (
        <div
          role="alert"
          className="absolute inset-0 z-30 flex items-center justify-center p-6 bg-[#e6efe3] text-[#1f2b1e]"
        >
          <div className="max-w-md text-center space-y-2">
            <h1 className="text-xl font-bold">AZALIA — قرية الأزلية</h1>
            <p className="text-sm text-[#435340]">
              تعذر تشغيل العرض ثلاثي الأبعاد عبر WebGL في هذا المتصفح حالياً.
            </p>
          </div>
        </div>
      )}

      {/* Clean Top Bar: Brand Title + Single Studio Entry Button */}
      <header className="pointer-events-none absolute top-4 right-4 left-4 sm:top-5 sm:right-6 sm:left-6 z-20 flex items-center justify-between gap-4">
        <div className="pointer-events-auto rounded-lg border border-[#c9d6c3]/80 bg-[#f7faf5]/92 px-3 py-1.5 shadow-xs text-right">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#1e2c1c] whitespace-nowrap">
            قرية الأزلية
            <span className="font-latin text-xs sm:text-sm font-semibold text-[#455b40] mr-2">
              AZALIA
            </span>
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setStudioOpen((prev) => !prev)}
          aria-expanded={studioOpen}
          aria-label="فتح استوديو التصوير والتطوير"
          className={`pointer-events-auto inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 min-h-[40px] text-xs sm:text-sm font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143] ${
            studioOpen
              ? 'border-[#4f7245] bg-[#4f7245] text-white'
              : 'border-[#c9d6c3]/90 bg-[#f7faf5]/92 text-[#1e2c1c] hover:bg-white'
          }`}
        >
          <Clapperboard className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>استوديو التصوير والتطوير</span>
        </button>
      </header>

      {/* Studio Drawer & Timeline Bar when Studio Mode is open */}
      <StudioDrawer
        open={studioOpen}
        activeTab={studioTab}
        onTabChange={setStudioTab}
        onClose={() => setStudioOpen(false)}
        activeTask={activeTask}
        taskNotice={taskNotice}
        worldState={worldState}
        devPreviewRoadId={devPreviewRoadId}
        devPreviewProgress={devPreviewProgress}
        devPreviewDuration={devPreviewDuration}
        onDevPreviewDurationChange={setDevPreviewDuration}
        onPlayRoadPreview={handlePlayRoadPreview}
        onStopRoadPreview={handleStopRoadPreview}
        onSetRoadTier={handleSetRoadTier}
        cameraSnapshot={cameraSnapshot}
        cameraMode={cameraMode}
        moveSpeed={moveSpeed}
        rotationSpeed={rotationSpeed}
        precisionStop={precisionStop}
        onCameraModeChange={handleCameraModeChange}
        onMoveSpeedChange={handleMoveSpeedChange}
        onRotationSpeedChange={handleRotationSpeedChange}
        onPrecisionStopChange={handlePrecisionStopChange}
        onCameraHeightChange={handleCameraHeightChange}
        onFovChange={handleFovChange}
        onNudgeCamera={handleNudgeCamera}
        waypoints={waypoints}
        pathNaturalDuration={pathNaturalDuration}
        onCaptureWaypoint={handleCaptureWaypoint}
        onLoadSampleTour={handleLoadSampleTour}
        onClearWaypoints={handleClearWaypoints}
        onUpdateWaypoint={handleUpdateWaypoint}
        onOverwriteWaypointFromCamera={handleOverwriteWaypointFromCamera}
        onJumpToWaypoint={handleJumpToWaypoint}
        onDeleteWaypoint={handleDeleteWaypoint}
        renderSettings={renderSettings}
        onUpdateRenderSettings={(patch) =>
          setRenderSettings((prev) => ({ ...prev, ...patch }))
        }
        onSyncDurationToPath={() =>
          setRenderSettings((prev) => ({
            ...prev,
            durationSeconds: Math.max(1, Number(pathNaturalDuration.toFixed(1))),
          }))
        }
        renderQueue={renderQueue}
        onStartOrQueueRender={handleStartOrQueueRender}
        onCancelRenderJob={handleCancelRenderJob}
        onRemoveRenderJob={handleRemoveRenderJob}
      />

      <TimelineBar
        visible={studioOpen}
        waypoints={waypoints}
        durationSeconds={renderSettings.durationSeconds}
        fps={renderSettings.fps}
        currentTime={timelineTime}
        isPlaying={timelinePlaying}
        activeTask={activeTask}
        devAnimConfig={renderSettings.devAnim}
        onTogglePlay={handleToggleTimelinePlay}
        onStop={handleStopTimeline}
        onScrub={handleScrubTimeline}
      />

      {/* Standard Minimal Camera Bar (shown when Studio Mode is closed) */}
      {!studioOpen && (
        <div
          className={`absolute bottom-0 pb-3 sm:pb-5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center transition-transform duration-200 ease-out ${
            dockCollapsed ? 'translate-y-[calc(100%-32px)]' : 'translate-y-0'
          }`}
        >
          <button
            type="button"
            onClick={() => setDockCollapsed((prev) => !prev)}
            aria-expanded={!dockCollapsed}
            aria-label={dockCollapsed ? 'إظهار شريط الكاميرا' : 'إخفاء شريط الكاميرا'}
            className="mb-1 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#c9d6c3] bg-[#f7faf5]/95 px-3 py-1 text-[11px] sm:text-xs font-semibold text-[#2d3d2a] shadow-xs hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143] whitespace-nowrap cursor-pointer"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>إظهار التحكم</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>إخفاء التحكم</span>
              </>
            )}
          </button>

          <nav
            aria-label="التحكم بزاوية الكاميرا"
            className="flex flex-col items-center gap-1.5 rounded-xl border border-[#c9d6c3] bg-[#f7faf5]/95 px-2 sm:px-3 py-1.5 sm:py-2 shadow-[0_8px_24px_rgba(31,43,30,0.12)] max-w-[96vw]"
          >
            <div className="flex items-center justify-start sm:justify-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full">
              {PRESET_OPTIONS.map((option) => {
                const isActive = activePreset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleSelectPreset(option.id)}
                    aria-label={option.ariaLabel}
                    aria-pressed={isActive}
                    className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2 min-h-[40px] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143] ${
                      isActive
                        ? 'bg-[#4f7245] text-white shadow-xs'
                        : 'bg-[#ebf1e7] text-[#2a3927] hover:bg-[#dfe8d9]'
                    }`}
                  >
                    {option.id === 'overview' && (
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {option.id === 'plaza' && (
                      <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {option.id === 'horizon' && (
                      <Mountain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{option.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleResetView}
                aria-label="إعادة ضبط زاوية الكاميرا"
                className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 min-h-[40px] text-xs sm:text-sm font-semibold bg-transparent text-[#3d4f39] hover:bg-[#e5ede0] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143]"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">إعادة ضبط</span>
              </button>
            </div>

            <p className="hidden sm:block text-[11px] text-[#566852] whitespace-nowrap">
              السحب للدوران · التمرير للتقريب والابتعاد · الزر الأيمن لتحريك الخريطة · WASD للحركة الحرة
            </p>
          </nav>
        </div>
      )}
    </main>
  );
}
